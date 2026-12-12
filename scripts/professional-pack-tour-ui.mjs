import { clickText, setNativeValue, sleep } from './tour-helpers.mjs';

const HOST_MANAGED_PATHS = new Set([
  'requestId', 'lineageId', 'schemaVersion', 'revision', 'expectedRevision', 'generationId',
  'delivery.generationId', 'changedAt', 'review.expectedRevision', 'review.decidedAt', 'searchedAt',
  'engineRequest.schemaVersion', 'engineRequest.operation', 'engineRequest.expectedRevision',
]);

function declaredValue(root, path) {
  if (path === '$') return root;
  if (path === 'value' && (root === null || typeof root !== 'object')) return root;
  let current = root;
  for (const segment of path.split('.')) {
    if (!current || typeof current !== 'object' || !(segment in current)) return undefined;
    current = current[segment];
  }
  return current;
}

function readOnlyControl(control) {
  return ['review-list', 'artifact-list', 'qa', 'result-table'].includes(control.kind)
    || /^(?:output|latest|checkpoint|published|published-sensitive|publication)(?:\.|$)/.test(control.path);
}

async function fillDeclaredControl(evaluate, control, value, scope = '', sourcePicker = {}) {
  const selector = (suffix) => `${scope}${scope ? ' ' : ''}${suffix}`;
  if (readOnlyControl(control)) return;
  if (control.kind === 'source-picker') {
    const selectedPath = typeof value === 'string' && value ? value : undefined;
    if (control.id !== sourcePicker.id && !selectedPath) return;
    const expectedFileName = selectedPath?.split('/').pop() ?? sourcePicker.fileName;
    const controlScope = selector(`section[aria-label=${JSON.stringify(control.label)}]`);
    const alreadySelected = await evaluate(`document.querySelector(${JSON.stringify(controlScope)})?.innerText?.includes(${JSON.stringify(expectedFileName)}) ?? false`);
    if (control.id !== sourcePicker.id && alreadySelected) return;
    const label = `选择${control.label}`;
    const clicked = await evaluate(`(()=>{const button=document.querySelector(${JSON.stringify(selector(`button[aria-label=${JSON.stringify(label)}]`))}) ?? [...document.querySelectorAll(${JSON.stringify(selector('button'))})].find(item=>item.innerText.trim()===${JSON.stringify(label)});if(!button)return false;button.click();return true})()`);
    if (!clicked) throw new Error(`工作区缺少来源选择按钮：${label}`);
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const state = await evaluate(`(()=>{const text=document.querySelector(${JSON.stringify(controlScope)})?.innerText??'';const button=[...document.querySelectorAll(${JSON.stringify(selector('button'))})].find(item=>item.innerText.trim()===${JSON.stringify(label)});return {selected:text.includes(${JSON.stringify(expectedFileName)}),settled:Boolean(button&&!button.disabled)}})()`);
      if (state?.selected && state?.settled) return;
      await sleep(100);
    }
    const diagnostic = await evaluate(`(()=>{const scope=document.querySelector(${JSON.stringify(controlScope)});const alerts=[...document.querySelectorAll('[role="alert"]')].map(item=>item.innerText);const panel=document.querySelector('[data-testid="declarative-pack-workspace"]');return {sectionText:scope?scope.innerText:'',alerts,panelText:panel?panel.innerText.slice(0,1500):''}})()`);
    throw new Error(`来源选择后未显示 ${expectedFileName}：${JSON.stringify({ diagnostic })}`);
  }
  if (value === undefined) return;
  if (control.kind === 'array') {
    if (!Array.isArray(value)) throw new Error(`${control.label} 的巡游输入不是数组`);
    const minimum = control.minItems ?? 0;
    const arrayScope = selector(`section[data-control-id=${JSON.stringify(control.id)}]`);
    const itemLabel = `${control.label} `;
    const countItems = () => evaluate(`[...document.querySelectorAll(${JSON.stringify(`${arrayScope} section[aria-label]`)})].filter(item=>{const label=item.getAttribute('aria-label')??'';return label.startsWith(${JSON.stringify(itemLabel)})&&/^\\d+$/.test(label.slice(${JSON.stringify(itemLabel)}.length))}).length`);
    let currentCount = await countItems();
    for (let attempt = 0; attempt < 20 && currentCount < minimum; attempt += 1) {
      await sleep(25);
      currentCount = await countItems();
    }
    while (currentCount < value.length) {
      const added = await evaluate(`(()=>{const button=document.querySelector(${JSON.stringify(`${arrayScope} button[aria-label=${JSON.stringify(`添加${control.label}`)}]`)});if(!button)return false;button.click();return true})()`);
      if (!added) throw new Error(`工作区缺少添加按钮：${control.label}`);
      await sleep(20);
      let nextCount = await countItems();
      for (let attempt = 0; attempt < 100 && nextCount <= currentCount; attempt += 1) {
        await sleep(50);
        nextCount = await countItems();
      }
      if (nextCount <= currentCount) {
        const diagnostic = await evaluate(`(()=>{const scope=document.querySelector(${JSON.stringify(arrayScope)});const button=scope?.querySelector('button[aria-label=${JSON.stringify(`添加${control.label}`)}]');return {button:button?.outerHTML,heading:scope?.querySelector('h4')?.textContent,text:scope?.textContent?.slice(0,500)}})()`);
        throw new Error(`添加后条目数未增加：${control.label}（${currentCount} → ${nextCount}）${JSON.stringify(diagnostic)}`);
      }
      currentCount = nextCount;
    }
    const removeExtra = async () => {
      currentCount = await countItems();
      while (currentCount > value.length && currentCount > minimum) {
        const deleteSelector = `${arrayScope} button[aria-label=${JSON.stringify(`删除${control.label} ${currentCount}`)}]`;
        await evaluate(`document.querySelector(${JSON.stringify(deleteSelector)})?.click();true`);
        let nextCount = currentCount;
        for (let attempt = 0; attempt < 100 && nextCount >= currentCount; attempt += 1) {
          await sleep(50);
          nextCount = await countItems();
        }
        if (nextCount >= currentCount) {
          const diagnostic = await evaluate(`(()=>{const scope=document.querySelector(${JSON.stringify(arrayScope)});const button=document.querySelector(${JSON.stringify(deleteSelector)});return {deleteSelector:${JSON.stringify(deleteSelector)},scopeExists:Boolean(scope),buttonExists:Boolean(button),disabled:button?.disabled,buttonHtml:button?.outerHTML,scopeText:scope?.textContent?.slice(0,500)}})()`);
          throw new Error(`删除后条目数未减少：${control.label}（${currentCount} → ${nextCount}）${JSON.stringify(diagnostic)}`);
        }
        currentCount = nextCount;
      }
    };
    await removeExtra();
    const autoReview = control.path === 'decisions'
      && control.itemFields.some((field) => field.path === 'issueId')
      && control.itemFields.some((field) => field.path === 'fingerprint');
    for (let index = 0; index < value.length; index += 1) {
      const itemScope = `${arrayScope} section[aria-label=${JSON.stringify(`${control.label} ${index + 1}`)}]`;
      for (const field of control.itemFields) {
        if (autoReview && ['issueId', 'fingerprint', 'issueRevision', 'decidedAt'].includes(field.path)) continue;
        await fillDeclaredControl(evaluate, field, declaredValue(value[index], field.path), itemScope, sourcePicker);
      }
    }
    await removeExtra();
    return;
  }
  if (control.kind === 'table') throw new Error(`声明对象巡游尚未支持可编辑表格：${control.label}`);
  if (value === null) return;
  const controlSelector = selector(`[data-control-id=${JSON.stringify(control.id)}]`);
  if (control.kind === 'checkbox') {
    const changed = await evaluate(`(()=>{const control=document.querySelector(${JSON.stringify(controlSelector)});if(!control)return false;if(control.checked!==${JSON.stringify(Boolean(value))})control.click();return control.checked===${JSON.stringify(Boolean(value))}})()`);
    if (!changed) throw new Error(`工作区缺少或无法设置复选框：${control.label}`);
    return;
  }
  const text = control.kind === 'json' ? JSON.stringify(value) : String(value);
  const changed = await setNativeValue(evaluate, controlSelector, text);
  if (!changed) throw new Error(`工作区缺少控件：${control.label}`);
  await evaluate(`(()=>{const control=document.querySelector(${JSON.stringify(controlSelector)});control?.dispatchEvent(new FocusEvent('blur',{bubbles:false}));control?.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));return true})()`);
  await sleep(10);
}

/** Fill actual controls from a business object while leaving protocol identifiers to the host. */
export async function runWorkspaceObjectSmoke({
  evaluate, waitTask, check, screenshot, packId, actionId, input, source,
  resultViewLabel, expectedTexts = [], screenshotName, sourcePickerId, sourceFileName,
  viewIds, formCheck = false, emptyFormCheck = false, discoveryCheck = false, preflightActionId, preflightInput = input,
  preflightResultViewLabel, preflightExpectedTexts = [], preflightForbiddenTexts = [], preflightNoCheckpoint = false,
  preflightOutputForbiddenTexts = [],
}) {
  const beforeIds = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.map(t=>t.id))`);
  const before = new Set(beforeIds);
  const workspace = source.manifest.workspace;
  const action = workspace.actions.find((candidate) => candidate.id === actionId);
  if (!action) throw new Error(`${packId} 缺少巡游 action ${actionId}`);
  if (emptyFormCheck) {
    await clickText(evaluate, workspace.views.find((view) => view.id === action.viewId)?.label);
    await evaluate(`document.querySelector('[data-form-preflight="true"]')?.click();true`);
    const formText = await evaluate(`document.querySelector('[data-testid="pack-form-preflight"]')?.innerText ?? ''`);
    const taskCount = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.length)`);
    check(`${packId} 空表单预检列出缺失项且不启动任务`, formText.includes('待完善') && taskCount === before.size, { formText, taskCount });
  }
  const views = workspace.views.filter((view) => !viewIds || viewIds.includes(view.id));
  const fillInput = async (value) => {
    for (const view of views) {
      await clickText(evaluate, view.label);
      for (const control of view.controls) {
        if (HOST_MANAGED_PATHS.has(control.path)) continue;
        await fillDeclaredControl(evaluate, control, declaredValue(value, control.path), '', {
          id: sourcePickerId, fileName: sourceFileName,
        });
      }
    }
  };
  await fillInput(input);
  if (discoveryCheck) {
    const taskCountBefore = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.length)`);
    const identifyClicked = await evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(item=>item.innerText.trim()==='识别已选工作簿');if(!button||button.disabled)return false;button.click();return true})()`);
    if (!identifyClicked) throw new Error(`${packId} 缺少可用的“识别已选工作簿”按钮`);
    let proposals = [];
    for (let attempt = 0; attempt < 200; attempt += 1) {
      proposals = await evaluate(`[...document.querySelectorAll('[data-candidate-id]')].map(card=>({id:card.dataset.candidateId,checked:Boolean(card.querySelector('input[type="checkbox"]')?.checked),text:card.innerText.slice(0,500)}))`);
      if (proposals.length) break;
      await sleep(100);
    }
    const taskCountAfter = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.length)`);
    const rejections = await evaluate(`[...document.querySelectorAll('[data-rejection-id]')].map(card=>({id:card.dataset.rejectionId,text:card.innerText.slice(0,500),hasAdoptControl:Boolean(card.querySelector('input[type="checkbox"]'))}))`);
    check(`${packId} 识别排除项独立展示且不能采用或回填`, rejections.length > 0
      && rejections.every((item) => !item.hasAdoptControl && !item.text.includes('未验真建议'))
      && taskCountAfter === taskCountBefore, { rejections, taskCountBefore, taskCountAfter });
    const discoveryPanelText = proposals.length === 0
      ? await evaluate(`(()=>{const panel=document.querySelector('section[aria-label="工作簿识别与确认"]');const alerts=[...document.querySelectorAll('[role="alert"]')].map(item=>item.innerText);return {panelText:panel?panel.innerText:'',alerts}})()`)
      : undefined;
    check(`${packId} 真实工作簿发现逐 Sheet 给出建议且不创建任务`, proposals.length > 0
      && proposals.some((candidate) => candidate.checked) && taskCountAfter === taskCountBefore, {
      taskCountBefore, taskCountAfter, proposals: proposals.map((candidate) => ({ id: candidate.id, checked: candidate.checked })),
      discoveryPanelText,
    });
    check(`${packId} 识别建议明确标为未验真草稿`, proposals.every((candidate) => candidate.text.includes('未验真建议')), proposals.slice(0, 3));
    if (screenshot) {
      await evaluate(`(document.querySelector('section[aria-label="工作簿识别排除清单"]') ?? document.querySelector('section[aria-label="工作簿识别与确认"]'))?.scrollIntoView({block:'center'});true`);
      await screenshot(`${packId}-ui-workbook-discovery-proposals`);
    }
    // Only confirm the sheets that match the declared fixture; all other proposals must stay unadopted.
    const declaredSheets = Array.isArray(input?.sources)
      ? input.sources.map((source) => `采用 ${source.name ?? String(source.path ?? '').split('/').pop()} / ${source.sheet}`)
      : [];
    const selection = await evaluate(`(() => {
      const declared = ${JSON.stringify(declaredSheets)};
      const cards = [...document.querySelectorAll('[data-candidate-id]')];
      const kept = [];
      for (const card of cards) {
        const checkbox = card.querySelector('input[type="checkbox"]');
        if (!checkbox) continue;
        const label = checkbox.getAttribute('aria-label') ?? '';
        const keep = declared.includes(label);
        if (keep && !checkbox.checked) checkbox.click();
        if (!keep && checkbox.checked) checkbox.click();
        if (keep) kept.push(label);
      }
      return { kept, total: cards.length };
    })()`);
    check(`${packId} 识别确认只保留与声明来源一致的候选且不自动采用其他建议`, selection
      && selection.kept.length === declaredSheets.length && selection.total >= declaredSheets.length, {
      declaredSheets, kept: selection?.kept, total: selection?.total, rejections,
    });
    await sleep(150);
    const confirmClicked = await evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(item=>item.innerText.trim().startsWith('确认并回填'));if(!button||button.disabled)return false;button.click();return true})()`);
    if (!confirmClicked) throw new Error(`${packId} 识别后缺少可确认的来源草稿按钮`);
    let confirmation = '';
    for (let attempt = 0; attempt < 100; attempt += 1) {
      confirmation = await evaluate(`document.querySelector('section[aria-label="工作簿识别与确认"]')?.innerText ?? ''`);
      if (confirmation.includes('已把') && confirmation.includes('来源草稿')) break;
      await sleep(100);
    }
    const taskCountConfirmed = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.length)`);
    check(`${packId} 人工确认只回填来源草稿且不自动运行`, confirmation.includes('未验真建议回填为来源草稿')
      && taskCountConfirmed === taskCountBefore, { confirmation: confirmation.slice(-1200), taskCountBefore, taskCountConfirmed });
    // The tour's independent fixture then restores the complete explicit mapping,
    // including non-minimal fields outside the heuristic proposal.
    await fillInput(input);
  }
  await clickText(evaluate, workspace.views.find((view) => view.id === action.viewId)?.label);
  if (formCheck) {
    await evaluate(`document.querySelector('[data-form-preflight="true"]')?.click();true`);
    const formText = await evaluate(`document.querySelector('[data-testid="pack-form-preflight"]')?.innerText ?? ''`);
    check(`${packId} 表单预检只检查声明完整性且不启动任务`, formText.includes('表单声明检查通过') && formText.includes('不代表材料已验真'), formText);
  }
  if (preflightActionId) {
    const preflightAction = workspace.actions.find((candidate) => candidate.id === preflightActionId);
    if (!preflightAction) throw new Error(`${packId} 缺少巡游预检 action ${preflightActionId}`);
    if (preflightInput !== input) await fillInput(preflightInput);
    await clickText(evaluate, workspace.views.find((view) => view.id === preflightAction.viewId)?.label);
    await evaluate(`window.confirm=()=>true;document.querySelector('[data-action-id=${JSON.stringify(preflightActionId)}]')?.click();true`);
    let preflightStarted;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const candidates = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.filter(t=>t.kind==='professional-pack'&&t.origin?.packId===${JSON.stringify(packId)}&&!${JSON.stringify([...before])}.includes(t.id)).sort((a,b)=>b.createdAt-a.createdAt))`);
      if (candidates[0]) { preflightStarted = candidates[0]; break; }
      await sleep(100);
    }
    if (!preflightStarted) {
      const diagnostic = await evaluate(`(()=>{const button=document.querySelector('[data-action-id=${JSON.stringify(preflightActionId)}]');return {button:button?{disabled:button.disabled,ariaDisabled:button.getAttribute('aria-disabled'),text:button.innerText,outer:button.outerHTML.slice(0,800)}:null,panel:document.querySelector('[data-testid="declarative-pack-workspace"]')?.innerText?.slice(-2000)??'',body:document.body.innerText.slice(-4000)}})()`);
      throw new Error(`${packId} 点击 ${preflightActionId} 后未创建受理预检任务：${JSON.stringify(diagnostic)}`);
    }
    before.add(preflightStarted.id);
    let preflight;
    try {
      preflight = await waitTask(preflightStarted.id);
    } catch (error) {
      const failed = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.id===${JSON.stringify(preflightStarted.id)}))`);
      let sources;
      try {
        const metadata = JSON.parse(failed.prompt.slice('myagent:professional-pack-task:v1:'.length));
        sources = metadata.input?.sources?.map?.((source) => ({ id: source.id, kind: source.kind, path: source.path, sheet: source.sheet }));
      } catch { /* Keep the original task failure when metadata is unavailable. */ }
      throw new Error(`${error instanceof Error ? error.message : String(error)} | preflight=${JSON.stringify({ taskError: failed?.error, failedStep: failed?.steps?.at(-1), sources })}`);
    }
    check(`${packId} 内容受理预检完成但不生成发布成果`, preflight.status === 'completed'
      && !JSON.stringify(preflight.result?.outputs ?? {}).includes('"published":true'), { taskId: preflight.id, outputs: Object.keys(preflight.result?.outputs ?? {}) });
    if (preflightResultViewLabel) await clickText(evaluate, preflightResultViewLabel);
    let preflightPanel = '';
    for (let attempt = 0; attempt < 100; attempt += 1) {
      preflightPanel = await evaluate(`document.querySelector('[data-testid="declarative-pack-workspace"]')?.innerText ?? ''`);
      if (preflightExpectedTexts.every((text) => preflightPanel.includes(text))) break;
      await sleep(100);
    }
    check(`${packId} 受理预检展示来源问题和未核验边界`, preflightExpectedTexts.every((text) => preflightPanel.includes(text)), preflightPanel.slice(-4000));
    if (preflightForbiddenTexts.length) {
      check(`${packId} 受理预检公开结果不包含敏感原文`, preflightForbiddenTexts.every((text) => !preflightPanel.includes(text)), { forbiddenCount: preflightForbiddenTexts.length });
    }
    if (preflightOutputForbiddenTexts.length) {
      const publicOutput = JSON.stringify(preflight.result?.outputs?.preflight ?? {});
      check(`${packId} 受理预检任务输出不包含敏感原文`, preflightOutputForbiddenTexts.every((text) => !publicOutput.includes(text)), { forbiddenCount: preflightOutputForbiddenTexts.length });
    }
    if (preflightNoCheckpoint) {
      const finalStep = Object.values(preflight.checkpoint?.stepOutputs ?? {}).at(-1);
      check(`${packId} 受理预检不形成可继承业务 checkpoint`, Boolean(finalStep) && finalStep?.checkpoint === undefined, { hasFinalStep: Boolean(finalStep), hasEngineCheckpoint: finalStep?.checkpoint !== undefined });
    }
    if (preflightInput !== input) await fillInput(input);
    await clickText(evaluate, workspace.views.find((view) => view.id === action.viewId)?.label);
  }
  await evaluate(`window.confirm=()=>true;document.querySelector('[data-action-id=${JSON.stringify(actionId)}]')?.click();true`);
  let started;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const candidates = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.filter(t=>t.kind==='professional-pack'&&t.origin?.packId===${JSON.stringify(packId)}&&!${JSON.stringify([...before])}.includes(t.id)).sort((a,b)=>b.createdAt-a.createdAt))`);
    if (candidates[0]) { started = candidates[0]; break; }
    await sleep(100);
  }
  if (!started) {
    const text = await evaluate(`document.querySelector('[data-testid="declarative-pack-workspace"]')?.innerText ?? ''`);
    const body = await evaluate(`document.body.innerText.slice(0,4000)`);
    throw new Error(`${packId} 点击 ${actionId} 后未创建任务：${JSON.stringify({ panelStart: text.slice(0, 1800), panelEnd: text.slice(-1800), body })}`);
  }
  let completed;
  try {
    completed = await waitTask(started.id);
  } catch (error) {
    const failed = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.id===${JSON.stringify(started.id)}))`);
    let diagnostic = { metadata: false, taskError: failed?.error, failedStep: failed?.steps?.at(-1) };
    try {
      const metadata = JSON.parse(failed.prompt.slice('myagent:professional-pack-task:v1:'.length));
      const activity = metadata.input?.input?.activities?.[0];
      const consent = activity?.consent;
      diagnostic = {
        metadata: true,
        taskError: failed?.error,
        engineInputKeys: Object.keys(metadata.input?.engineRequest?.input ?? {}),
        procedure: metadata.input?.engineRequest?.input?.procedure ? {
          mode: metadata.input.engineRequest.input.procedure.mode,
          caseId: metadata.input.engineRequest.input.procedure.caseId,
          keys: Object.keys(metadata.input.engineRequest.input.procedure),
        } : null,
        failedStep: failed?.steps?.at(-1),
        publicationGeneration: failed?.result?.outputs?.publication?.generationId ?? failed?.checkpoint?.stepOutputs?.['deliver-publish']?.output?.generationId,
        documentGeneration: failed?.result?.outputs?.document?.documentModel?.generationId ?? failed?.checkpoint?.stepOutputs?.['deliver-document-model']?.output?.documentModel?.generationId,
        manifestGeneration: failed?.result?.outputs?.archive?.manifest?.generationId ?? failed?.checkpoint?.stepOutputs?.['deliver-archive']?.output?.manifest?.generationId,
        decisions: metadata.input?.decisions?.map?.((decision) => ({ issueId: decision.issueId, fingerprint: decision.fingerprint, issueRevision: decision.issueRevision, reviewer: decision.reviewer })),
        sources: metadata.input?.sources?.map?.((source) => ({ id: source.id ?? source.sourceId, name: source.name, mimeType: source.mimeType })),
        materialFileCount: metadata.input?.materialFiles?.length,
        crossBorderSubjectCounts: metadata.input?.input?.crossBorderPostAssessment?.routeAssessments?.map?.((route) => ({ id: route.id, subjectCounts: route.subjectCounts })),
        grantIds: metadata.grantIds,
        consent: consent ? Object.fromEntries(Object.entries(consent).map(([key, value]) => [key, key === 'separate'
          ? Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, { status: entry.status, evidenceCount: entry.evidenceIds?.length }]))
          : { status: value.status, evidenceCount: value.evidenceIds?.length }])) : null,
      };
    } catch { /* Sealed task metadata is intentionally not readable here. */ }
    throw new Error(`${error instanceof Error ? error.message : String(error)}；巡游诊断 ${JSON.stringify(diagnostic)}`);
  }
  check(`${packId} 声明控件执行 ${actionId} 生成真实完成任务`, completed.status === 'completed', { taskId: completed.id, status: completed.status });
  if (resultViewLabel) await clickText(evaluate, resultViewLabel);
  await sleep(200);
  let panel = '';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    panel = await evaluate(`document.querySelector('[data-testid="declarative-pack-workspace"]')?.innerText ?? ''`);
    if (expectedTexts.every((text) => panel.includes(text))) break;
    await sleep(100);
  }
  check(`${packId} ${actionId} 后展示对应真实结果`, expectedTexts.every((text) => panel.includes(text)), panel.slice(-4000));
  if (screenshot && screenshotName) await screenshot(screenshotName);
  return completed;
}


/** Exercise the real declarative UI, including its invalid-JSON gate and task results. */
export async function runWorkspaceJsonSmoke({
  evaluate, waitTask, check, screenshot, packId, actionId, fields, invalidFieldLabel,
  resultViewLabel, expectedTexts, screenshotName, sourcePickerLabel,
}) {
  const beforeIds = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.map(t=>t.id))`);
  const before = new Set(beforeIds);
  for (const [label, value] of fields) {
    const selector = `[aria-label=${JSON.stringify(label)}]`;
    await evaluate(`document.querySelector(${JSON.stringify(selector)})?.focus();true`);
    const changed = await setNativeValue(evaluate, selector, typeof value === 'string' ? value : JSON.stringify(value));
    if (!changed) throw new Error(`${packId} 工作区缺少控件：${label}`);
    await evaluate(`document.activeElement?.dispatchEvent(new FocusEvent('blur',{bubbles:false}));document.activeElement?.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));true`);
    await sleep(25);
  }
  if (invalidFieldLabel) {
    await evaluate(`document.querySelector(${JSON.stringify(`[aria-label=${JSON.stringify(invalidFieldLabel)}]`)})?.focus();true`);
    await setNativeValue(evaluate, `[aria-label=${JSON.stringify(invalidFieldLabel)}]`, '{broken');
    await evaluate(`document.activeElement?.dispatchEvent(new FocusEvent('blur',{bubbles:false}));document.activeElement?.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));true`);
    let invalidDraftText = '';
    for (let attempt = 0; attempt < 50; attempt += 1) {
      invalidDraftText = await evaluate(`document.querySelector('[data-testid="declarative-pack-workspace"]')?.innerText ?? ''`);
      if (invalidDraftText.includes('必须是完整有效的 JSON')) break;
      await sleep(100);
    }
    const invalidControlState = await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(`[aria-label=${JSON.stringify(invalidFieldLabel)}]`)});return el?{value:el.value,active:document.activeElement===el,invalid:el.getAttribute('aria-invalid'),dataset:el.dataset.jsonInvalid}:null})()`);
    check(`${packId} 无效 JSON 先形成界面校验错误`, invalidDraftText.includes('必须是完整有效的 JSON'), { text: invalidDraftText.slice(-1200), control: invalidControlState });
    await evaluate(`document.querySelector('[data-action-id=${JSON.stringify(actionId)}]')?.click();true`);
    await sleep(150);
    const afterInvalid = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.filter(t=>!${JSON.stringify([...before])}.includes(t.id)).length)`);
    const errorText = await evaluate(`document.querySelector('[data-testid="declarative-pack-workspace"]')?.innerText ?? ''`);
    check(`${packId} 无效 JSON 在界面中阻止任务启动`, afterInvalid === 0 && errorText.includes('必须是完整有效的 JSON'), { afterInvalid, errorText: errorText.slice(-800) });
    const valid = fields.find(([label]) => label === invalidFieldLabel)?.[1];
    await evaluate(`document.querySelector(${JSON.stringify(`[aria-label=${JSON.stringify(invalidFieldLabel)}]`)})?.focus();true`);
    await setNativeValue(evaluate, `[aria-label=${JSON.stringify(invalidFieldLabel)}]`, typeof valid === 'string' ? valid : JSON.stringify(valid));
    await evaluate(`document.activeElement?.dispatchEvent(new FocusEvent('blur',{bubbles:false}));document.activeElement?.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));true`);
    await sleep(150);
  } else {
    await evaluate(`document.activeElement?.dispatchEvent(new FocusEvent('blur',{bubbles:false}));document.activeElement?.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));true`);
  }
  if (sourcePickerLabel) {
    await clickText(evaluate, `选择${sourcePickerLabel}`);
    let sourceText = '';
    for (let attempt = 0; attempt < 100; attempt += 1) {
      sourceText = await evaluate(`document.querySelector('[data-testid="declarative-pack-workspace"]')?.innerText ?? ''`);
      if (sourceText.includes('professional-ui-source.xlsx')) break;
      await sleep(100);
    }
    check(`${packId} 界面选择授权来源并取得任务 grant`, sourceText.includes('professional-ui-source.xlsx'), sourceText.slice(-1200));
  }
  await evaluate(`window.confirm=()=>true;document.querySelector('[data-action-id=${JSON.stringify(actionId)}]')?.click();true`);
  let started;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const candidates = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.filter(t=>t.kind==='professional-pack'&&t.origin?.packId===${JSON.stringify(packId)}&&!${JSON.stringify([...before])}.includes(t.id)).sort((a,b)=>b.createdAt-a.createdAt))`);
    if (candidates[0]) { started = candidates[0]; break; }
    await sleep(100);
  }
  if (!started) throw new Error(`${packId} 点击运行后未创建任务`);
  const completed = await waitTask(started.id);
  check(`${packId} 界面 JSON 填表与运行生成真实完成任务`, completed.status === 'completed', { taskId: completed.id, status: completed.status });
  if (resultViewLabel) await clickText(evaluate, resultViewLabel);
  await sleep(150);
  const panel = await evaluate(`document.querySelector('[data-testid="declarative-pack-workspace"]')?.innerText ?? ''`);
  check(`${packId} 界面展示真实只读结果`, expectedTexts.every((text) => panel.includes(text)), panel.slice(-3000));
  if (screenshot && screenshotName) await screenshot(screenshotName);
  return completed;
}
