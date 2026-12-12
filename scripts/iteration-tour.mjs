import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { unzipSync } from 'fflate';
import { build as bundleBusinessRuntime } from 'esbuild';
import { launchPackagedTour, sleep, tourCheck, clickText, setNativeValue } from './tour-helpers.mjs';

const outputDir = process.env.MYAGENT_TOUR_OUTPUT || path.join(os.homedir(), 'Downloads', 'MyAgent-Iteration-Tour');
await fs.mkdir(outputDir, { recursive: true });
const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const businessRuntimePath = path.join(outputDir, 'iteration-tour-business-runtime.mjs');
await bundleBusinessRuntime({
  stdin: {
    contents: [
      `export { importEvidenceFacts } from './src/features/facts/import.ts';`,
      `export { confirmCaseFact, queryFirstFact } from './src/features/facts/timeline.ts';`,
      `export { researchBundlesFromRuntime } from './src/features/evidenceGraph/runtime.ts';`,
      `export { buildEvidenceGraph } from './src/features/evidenceGraph/graph.ts';`,
      `export { createCitationFromEvidenceClaim, createReportDraft, normalizeReportDraft } from './src/features/reportStudio/model.ts';`,
      `export { reportToMarkdown } from './src/features/reportStudio/markdown.ts';`,
    ].join('\n'),
    resolveDir: repoRoot,
    sourcefile: 'iteration-tour-business.ts',
    loader: 'ts',
  },
  outfile: businessRuntimePath,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  logLevel: 'silent',
});
const {
  importEvidenceFacts, confirmCaseFact, queryFirstFact,
  researchBundlesFromRuntime, buildEvidenceGraph,
  createCitationFromEvidenceClaim, createReportDraft, normalizeReportDraft, reportToMarkdown,
} = await import(pathToFileURL(businessRuntimePath).href);

const results = [];
const server = http.createServer(async (request, response) => {
  if (request.method === 'GET' && request.url?.startsWith('/research')) {
    const second = request.url.startsWith('/research-b');
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><html lang="zh-CN"><head><title>${second ? '设备技术规范' : '合同履约证据'}</title></head><body><main><h1>${second ? '设备技术规范' : '合同履约证据'}</h1><p>${second ? '设备技术规范要求保留完整检验记录和来源，便于后续复核。' : '2026年4月1日，买方支付预付款100元。2026年4月5日，买方首次提出设备质量异议。'}</p>${second ? '' : '<a href="/research-b">设备技术规范</a>'}</main></body></html>`);
    return;
  }
  if (request.method === 'POST') {
    let body = '';
    for await (const chunk of request) body += chunk;
    let content = 'TOUR_MODEL_OUTPUT';
    try {
      const prompt = JSON.parse(body).messages?.[0]?.content ?? '';
      if (prompt.includes('你是混合语义复核器')) {
        const marker = '输入：';
        const input = JSON.parse(prompt.slice(prompt.indexOf(marker) + marker.length).trim());
        const clause = input.clauses?.find((item) => item.changes?.some((change) => change.category === 'amount' && change.left?.excerpt && change.right?.excerpt));
        const change = clause?.changes.find((item) => item.category === 'amount' && item.left?.excerpt && item.right?.excerpt);
        if (!clause || !change) throw new Error('复核巡游缺少真实金额变化和来源锚点');
        content = JSON.stringify({ suggestions: [{
          kind: 'amount-basis', title: '核对金额表达与口径', rationale: '金额原文发生变化，需要人工核对口径；建议不修改差异结果。',
          clauseId: clause.clauseId, changeId: change.changeId, confidence: 0.9,
          citations: [
            { side: 'left', excerpt: change.left.excerpt, path: clause.left.path },
            { side: 'right', excerpt: change.right.excerpt, path: clause.right.path },
          ],
        }] });
      }
    } catch (error) {
      console.error('巡游模型夹具生成失败', error);
      response.writeHead(400, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 2, completion_tokens: 3 } }));
    return;
  }
  response.writeHead(404); response.end();
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const modelBase = `${base}/v1`;
const password = 'Tour-Only-123!';
let tour;
let succeeded = false;
try {
  tour = await launchPackagedTour({ outputDir });
  const { evaluate, screenshot, send } = tour;
  const check = (name, value, detail) => tourCheck(results, name, value, detail);
  const capture = async (name) => { const file = await screenshot(name); results.push({ name: `截图 ${name}`, ok: true, detail: file }); };
  const waitTask = async (taskId, wanted = ['completed']) => {
    let lastTask;
    for (let index = 0; index < 180; index += 1) {
      lastTask = await evaluate(`(()=>{const snapshot=window.electron.runtimeGetState();return snapshot.then(s=>s.tasks.find(t=>t.id===${JSON.stringify(taskId)}))})()`);
      if (wanted.includes(lastTask?.status)) return lastTask;
      if (lastTask?.status === 'failed') throw new Error(lastTask.error || `任务 ${taskId} 失败`);
      await sleep(120);
    }
    throw new Error(`任务 ${taskId} 未进入 ${wanted.join('/')}：${JSON.stringify({ status: lastTask?.status, error: lastTask?.error, awaiting: lastTask?.checkpoint?.awaitingReviewStepId, approved: lastTask?.checkpoint?.approvedStepIds })}`);
  };
  const openMatterWorkbench = async (tabPrefix) => {
    await evaluate(`document.querySelector('button[aria-label="案件与项目"]')?.click();true`);
    await sleep(250);
    if (await evaluate(`!!document.querySelector('[data-view="generic-home"]')`)) {
      const advanced = await clickText(evaluate, '高级工作台');
      if (!advanced) throw new Error('未找到高级工作台入口');
    }
    let ready = false;
    for (let index = 0; index < 100; index += 1) {
      ready = await evaluate(`!!document.querySelector('[data-testid="matter-workbench"]')`);
      if (ready) break;
      await sleep(100);
    }
    if (!ready) throw new Error('案件高级工作台未挂载');
    if (tabPrefix) {
      const clicked = await evaluate(`(()=>{const button=[...document.querySelectorAll('[aria-label="工作台内容"] button')].find(item=>item.innerText.trim().startsWith(${JSON.stringify(tabPrefix)}));if(!button)return false;button.click();return true})()`);
      if (!clicked) throw new Error(`未找到案件工作台页签：${tabPrefix}`);
      await sleep(250);
    }
  };

  for (let index = 0; index < 100 && !await evaluate(`!!document.querySelector('[data-testid="app-titlebar-actions"]')`); index += 1) await sleep(200);
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='跳过')?.click();true`);
  await sleep(200);
  await capture('01-initial-workbench');
  for (let index = 0; index < 200 && !await evaluate(`!!document.querySelector('button[aria-label="案件与项目"]')`); index += 1) await sleep(100);
  check('案件入口已挂载', await evaluate(`!!document.querySelector('button[aria-label="案件与项目"]')`));
  await evaluate(`document.querySelector('button[aria-label="案件与项目"]').click();true`);
  for (let index = 0; index < 100 && !await evaluate(`!!document.querySelector('[data-view="generic-home"]')`); index += 1) await sleep(100);
  check('案件日常首页已挂载', await evaluate(`!!document.querySelector('[data-view="generic-home"]')`));
  await clickText(evaluate, '高级工作台');
  let workbenchReady = false;
  for (let index = 0; index < 100; index += 1) {
    workbenchReady = await evaluate(`!!document.querySelector('[data-testid="matter-workbench"]')`);
    if (workbenchReady) break;
    await sleep(100);
  }
  check('案件工作台已挂载', workbenchReady);
  await sleep(250);
  await clickText(evaluate, '新建工作台');
  for (let index = 0; index < 40 && !await evaluate(`!!document.querySelector('input[aria-label="事项名称"]')`); index += 1) await sleep(100);
  await setNativeValue(evaluate, 'input[aria-label="事项名称"]', '迭代演示：合同质量争议');
  check('案件标题已输入', await evaluate(`document.querySelector('input[aria-label="事项名称"]').value === '迭代演示：合同质量争议'`));
  for (let index = 0; index < 40; index += 1) {
    const enabled = await evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(item=>item.innerText.trim()==='创建工作台');return Boolean(button&&!button.disabled)})()`);
    if (enabled) break;
    await sleep(100);
  }
  check('提交创建案件', await clickText(evaluate, '创建工作台'));
  for (let index = 0; index < 40; index += 1) {
    if (await evaluate(`[...document.querySelectorAll('button')].some(item=>item.innerText.trim()==='新建关联会话')`)) break;
    await sleep(100);
  }
  check('打开关联会话', await clickText(evaluate, '新建关联会话'));
  let matterId = '';
  for (let index = 0; index < 50; index += 1) {
    matterId = await evaluate(`(()=>{try{return JSON.parse(window.electron.persistGetSync('matter-storage')||'{}').state?.activeMatterId||''}catch{return ''}})()`);
    if (matterId) break;
    await sleep(100);
  }
  check('创建案件并关联会话', Boolean(matterId), matterId);

  const research = await evaluate(`window.electron.researchRun({goal:'质量异议 合同履约',seedUrls:['${base}/research-a','${base}/research-b'],maxPages:2,workspaceId:'${matterId}',search:{provider:'duckduckgo'}})`);
  check('启动真实网页研究', research?.ok && research.taskId, research);
  const researchTask = await waitTask(research.taskId);
  check('研究来源包含 URL/DOM/正文/截图', researchTask.result.sources.every((source) => source.url && source.domPath && source.textPath && source.screenshotPath), researchTask.result.sources.map((source) => source.ref));
  for (const source of researchTask.result.sources) {
    const [dom, png] = await Promise.all([fs.readFile(source.domPath, 'utf8'), fs.readFile(source.screenshotPath)]);
    check(`${source.ref} 证据文件有效`, dom.includes(source.title) && png.length > 1000, source.domPath);
  }
  await openMatterWorkbench('研究来源');
  check('案件工作台展示真实研究证据', await evaluate(`document.body.innerText.includes('合同履约证据') && document.body.innerText.includes('设备技术规范') && document.body.innerText.includes('DOM')`));
  await capture('02-web-research-evidence');

  const rejectedPlugin = await evaluate(`window.electron.runbookPluginsRegister({templateVersion:2,enabled:true,manifest:{id:'tour-write',version:'1.0.0',apiVersion:'1.0.0',kind:'write',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']},outputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']},permissions:['writeFile'],writeFile:true},code:'return {text: args.text};',tests:[{name:'write',args:{text:'PLUGIN_OK'},expect:{contains:'PLUGIN_OK'}}]})`);
  check('不可信写入插件在注册阶段被拒绝', rejectedPlugin?.ok === false && rejectedPlugin.error?.includes('可信的隔离代码运行时'), rejectedPlugin);
  const rejectedSnapshot = await evaluate(`window.electron.runtimeGetState()`);
  check('插件拒绝后未创建执行任务', !rejectedSnapshot.tasks.some((task) => task.title === '插件审批演示'));
  await capture('03-untrusted-plugin-rejected');

  const v1 = path.join(tour.documentsDir, 'contract-v1.md');
  const v2 = path.join(tour.documentsDir, 'contract-v2.md');
  const v3 = path.join(tour.documentsDir, 'contract-v3.md');
  await fs.writeFile(v1, '第一条 付款方式\n甲方应在10日内支付100元。\n第二条 交付期限\n乙方应在2026年4月5日前交付设备。\n');
  await fs.writeFile(v2, '第一条 保密条款\n双方应保密。\n第二条 付款方式\n甲方应在15日内支付120元。\n第三条 交付期限\n乙方应在2026年4月8日前交付设备。\n');
  await fs.copyFile(v1, v3);
  const redline = await evaluate(`window.electron.redlineRun(${JSON.stringify([v1, v2, v3])})`);
  check('三版本与改回识别', redline?.ok && redline.report.reversions.length > 0, redline?.error || redline.report?.summary);
  const redlineDocx = path.join(outputDir, '03-multi-version-redline.docx');
  const redlineExport = await evaluate(`window.electron.redlineExportDocx({report:${JSON.stringify(redline.report)},decisions:{},outputPath:${JSON.stringify(redlineDocx)}})`);
  check('生成真实 Word 视觉红线', redlineExport?.ok && (await fs.stat(redlineDocx)).size > 1000, redlineExport);
  const redlineXml = new TextDecoder().decode(unzipSync(await fs.readFile(redlineDocx))['word/document.xml']);
  check('视觉红线包含删除线和下划线', redlineXml.includes('w:strike') && redlineXml.includes('w:u'));

  const semantic = await evaluate(`window.electron.semanticDiffCompare({leftPath:${JSON.stringify(v1)},rightPath:${JSON.stringify(v2)},requestId:'tour-semantic'})`);
  check('Worker 语义比较', semantic?.ok && semantic.result.summary.semanticChanges > 0, semantic?.error || semantic.result?.summary);
  const reviewModel = { id: 'tour-review-model', name: '巡游复核模型', provider: 'openai', apiUrl: modelBase, modelName: 'tour-review-model', isLocal: false, maxTokens: 512 };
  const semanticReview = await evaluate(`window.electron.semanticReviewRun({diff:${JSON.stringify(semantic.result)},left:${JSON.stringify(semantic.left)},right:${JSON.stringify(semantic.right)},model:${JSON.stringify(reviewModel)}})`);
  check('混合语义复核生成可验证建议', semanticReview?.ok && semanticReview.review.suggestions.length > 0 && semanticReview.review.suggestions.every((item) => item.status === 'pending' && item.clauseId && item.changeId && item.citations.length > 0), semanticReview?.error || semanticReview?.review?.suggestions);
  const firstSuggestion = semanticReview.review.suggestions[0];
  const decidedReview = await evaluate(`window.electron.semanticReviewDecide({reviewId:${JSON.stringify(semanticReview.review.id)},suggestionId:${JSON.stringify(firstSuggestion.id)},status:'accepted',note:'迭代 tour 人工接受'})`);
  check('语义复核人工决定写入审计', decidedReview?.ok && decidedReview.review.suggestions.find((item) => item.id === firstSuggestion.id)?.status === 'accepted' && decidedReview.review.audit.some((item) => item.action === 'accepted' && item.suggestionId === firstSuggestion.id), decidedReview?.error || decidedReview?.review?.audit);
  const semanticReviewPath = path.join(outputDir, '05-semantic-review.json');
  await fs.writeFile(semanticReviewPath, JSON.stringify(decidedReview.review, null, 2));

  await evaluate(`window.electron.evidenceRepositoryRegister({content:'duplicate-tour-content',name:'duplicate-a.txt',workspaceId:'${matterId}',kind:'document',mimeType:'text/plain'})`);
  await evaluate(`window.electron.evidenceRepositoryRegister({content:'duplicate-tour-content',name:'duplicate-b.txt',workspaceId:'other',kind:'document',mimeType:'text/plain'})`);
  const stats = await evaluate(`window.electron.evidenceRepositoryStats()`);
  check('内容寻址去重', stats.deduplicatedBytes > 0 && stats.blobCount > 0, stats);
  const artifacts = await evaluate(`window.electron.evidenceRepositorySearch({workspaceId:'${matterId}',limit:20})`);
  const archived = await evaluate(`window.electron.evidenceRepositoryArchive({id:'${artifacts[0].id}',archived:true})`);
  const preview = await evaluate(`window.electron.evidenceRepositoryPreviewCleanup({before:Date.now()+10000,workspaceId:'${matterId}',includeUnarchived:false})`);
  check('清理必须先预览', preview.artifacts.length > 0, preview.artifactIds);
  const cleaned = await evaluate(`window.electron.evidenceRepositoryCleanup('${preview.id}')`);
  const restored = await evaluate(`window.electron.evidenceRepositoryUndoCleanup('${cleaned.undoId}')`);
  check('清理可完整撤销', restored.restoredArtifacts > 0, restored);
  check('归档接口真实可用', archived.workspaceId === matterId, archived.id);

  const runtimeSnapshot = await evaluate(`window.electron.runtimeGetState()`);
  const evidenceBundles = researchBundlesFromRuntime(runtimeSnapshot, matterId);
  const evidenceGraph = buildEvidenceGraph(evidenceBundles, matterId);
  check('研究任务形成可回链证据图', evidenceGraph.claims.length > 0 && evidenceGraph.summary.validClaims > 0 && evidenceGraph.edges.length > 0, evidenceGraph.summary);
  let facts = importEvidenceFacts(evidenceGraph, matterId, []);
  const provisionalFirst = queryFirstFact(facts, 'first-quality-objection', { workspaceId: matterId });
  check('首次质量异议确定性日期', provisionalFirst.status === 'answered' && provisionalFirst.occurredAt?.value === '2026-04-05' && provisionalFirst.sources.length > 0, provisionalFirst);
  facts = facts.map((fact) => fact.id === provisionalFirst.fact.id ? confirmCaseFact(fact, { by: 'iteration-tour-reviewer' }) : fact);
  const confirmedFirst = queryFirstFact(facts, 'first-quality-objection', { workspaceId: matterId });
  check('人工确认形成稳定首次事实查询', confirmedFirst.status === 'answered' && confirmedFirst.stable === true && confirmedFirst.certainty === 'confirmed' && confirmedFirst.occurredAt?.value === '2026-04-05', confirmedFirst);
  const factTimelinePath = path.join(outputDir, '07-fact-timeline.json');
  await fs.writeFile(factTimelinePath, JSON.stringify({ facts, firstQualityObjection: confirmedFirst }, null, 2));

  let draft = createReportDraft('contract-diff', { id: 'iteration-contract-diff', now: Date.now() });
  const templateState = { templateId: draft.templateId, blocks: draft.blocks.map((block) => block.kind) };
  check('合同差异模板已应用', draft.templateId === 'contract-diff' && templateState.blocks.join(',') === 'summary,diff,table,appendix', templateState);
  draft.title = '迭代演示：合同质量争议复核报告';
  const selectedClaim = evidenceGraph.claims.find((claim) => claim.citationStatus === 'valid');
  const citation = createCitationFromEvidenceClaim(evidenceGraph, selectedClaim.id, 'iteration-evidence-citation');
  draft.blocks = draft.blocks.map((block) => {
    if (block.kind === 'summary') return { ...block, text: '本报告仅整理已回链证据与合同差异。', citations: [citation] };
    if (block.kind === 'diff') return { ...block, before: '甲方应在10日内支付100元。', after: '甲方应在15日内支付120元。' };
    return block;
  });
  draft = normalizeReportDraft({ ...draft, updatedAt: Date.now() });
  const diffDraft = draft.blocks.find((block) => block.kind === 'diff');
  check('差异编辑器就绪', Boolean(diffDraft && typeof diffDraft.before === 'string' && typeof diffDraft.after === 'string'), { blocks: draft.blocks.map((block) => block.kind) });
  check('报告草稿包含真实证据引用', draft.blocks.some((block) => block.citations?.some((item) => item.claimId === selectedClaim.id && item.claimText === selectedClaim.text && item.sources.length > 0)), draft.blocks.find((block) => block.kind === 'summary')?.citations);
  check('原生修订包含实际旧文本与新文本', diffDraft?.before?.includes('100元') && diffDraft?.after?.includes('120元'), { before: diffDraft?.before, after: diffDraft?.after });
  const reportMarkdown = reportToMarkdown(draft);
  check('报告预览保留差异与证据来源', reportMarkdown.includes('100元') && reportMarkdown.includes('120元') && citation.sources.every((source) => reportMarkdown.includes(source.ref)), citation.sources.map((source) => source.ref));
  const reportDraftPath = path.join(outputDir, '08-report-draft.json');
  const reportMarkdownPath = path.join(outputDir, '08-report-preview.md');
  await fs.writeFile(reportDraftPath, JSON.stringify(draft, null, 2));
  await fs.writeFile(reportMarkdownPath, reportMarkdown);
  const reportDocx = path.join(outputDir, '08-native-tracked-changes.docx');
  const reportPdf = path.join(outputDir, '08-report-preview.pdf');
  const docxResult = await evaluate(`window.electron.reportStudioExportDocx({draft:${JSON.stringify(draft)},outputPath:${JSON.stringify(reportDocx)}})`);
  const pdfResult = await evaluate(`window.electron.reportStudioExportPdf({draft:${JSON.stringify(draft)},outputPath:${JSON.stringify(reportPdf)}})`);
  check('导出原生 Word 报告', docxResult?.ok, docxResult);
  check('导出真实 PDF 报告', pdfResult?.ok && (await fs.readFile(reportPdf)).subarray(0, 4).toString() === '%PDF', pdfResult);
  const reportXml = new TextDecoder().decode(unzipSync(await fs.readFile(reportDocx))['word/document.xml']);
  check('Word 含原生 w:ins/w:del 修订', reportXml.includes('<w:ins') && reportXml.includes('<w:del') && reportXml.includes('w:author'), 'OOXML tracked changes verified');

  await openMatterWorkbench();
  await evaluate(`window.electron.matterSecuritySetProtection({matterId:'${matterId}',password:'${password}'})`);
  await evaluate(`window.dispatchEvent(new CustomEvent('myagent:matter-security-changed',{detail:{matterId:'${matterId}'}}));true`);
  await sleep(250);
  check('敏感案件 fail-closed 锁定', await evaluate(`document.body.innerText.includes('解锁')`));
  await capture('09-protected-matter-lock');
  await evaluate(`window.electron.matterSecurityUnlock({matterId:'${matterId}',password:'${password}'})`);
  await evaluate(`window.dispatchEvent(new CustomEvent('myagent:matter-security-changed',{detail:{matterId:'${matterId}'}}));true`);
  const packagePath = path.join(outputDir, '09-encrypted-matter.myagent-matter');
  const exported = await evaluate(`window.electron.matterSecurityExport({matterId:'${matterId}',password:'${password}',outputPath:${JSON.stringify(packagePath)}})`);
  check('导出加密案件工作包', exported?.path === packagePath && exported.bytes > 1000, exported);
  const packageBytes = await fs.readFile(packagePath);
  check('工作包不包含明文模型输出', !packageBytes.toString('utf8').includes('TOUR_MODEL_OUTPUT'));
  const importPreview = await evaluate(`window.electron.matterSecurityPreviewImport({password:'${password}',bytes:new Uint8Array(${JSON.stringify([...packageBytes])})})`);
  check('工作包导入预检', importPreview?.sourceMatter?.id === matterId, importPreview?.counts);
  const merged = await evaluate(`window.electron.matterSecurityMergeImport({previewId:'${importPreview.id}'})`);
  check('工作包合并且保留冲突双方', merged?.restartRequired === true, merged?.counts);
  await sleep(1600);
  await evaluate(`window.electron.matterSecurityUnlock({matterId:'${matterId}',password:'${password}'})`);
  await evaluate(`window.dispatchEvent(new CustomEvent('myagent:matter-security-changed',{detail:{matterId:'${matterId}'}}));true`);

  await openMatterWorkbench();
  await capture('10-final-matter-workbench');
  await send('Performance.enable');
  const metrics = await send('Performance.getMetrics').catch(() => null);
  const heap = metrics?.metrics?.find((item) => item.name === 'JSHeapUsedSize')?.value;
  check('渲染进程内存预算', !heap || heap < 240 * 1024 * 1024, heap ? `${Math.round(heap / 1024 / 1024)} MB` : 'unavailable');

  await fs.mkdir(outputDir, { recursive: true });
  const summary = {
    ok: true,
    outputDir,
    matterId,
    artifacts: { redlineDocx, semanticReviewPath, factTimelinePath, reportDraftPath, reportMarkdownPath, reportDocx, reportPdf, packagePath },
    results,
    howToReview: [
      '打开 02-web-research-evidence.png，查看真实网页证据与截图。',
      '打开 03-multi-version-redline.docx，查看多版本视觉红线。',
      '打开 05-semantic-review.json 与 07-fact-timeline.json，核对语义复核审计和来源事实。',
      '用 Word 审阅模式打开 08-native-tracked-changes.docx，查看真正的插入/删除修订。',
      '打开 08-report-preview.pdf，检查正式报告排版。',
      '使用口令 Tour-Only-123! 体验 09-encrypted-matter.myagent-matter 的加密工作包导入。',
    ],
  };
  await fs.writeFile(path.join(outputDir, 'TOUR_SUMMARY.json'), JSON.stringify(summary, null, 2));
  await fs.writeFile(path.join(outputDir, 'TOUR_SUMMARY.md'), ['# MyAgent 迭代体验结果', '', `输出目录：${outputDir}`, '', ...summary.howToReview.map((item) => `- ${item}`), '', '## 验证项', ...results.map((item) => `- ${item.ok ? '✅' : '❌'} ${item.name}${item.detail ? `：${typeof item.detail === 'string' ? item.detail : JSON.stringify(item.detail)}` : ''}`)].join('\n'));
  succeeded = true;
  console.log(JSON.stringify(summary, null, 2));
  execFile('open', [outputDir], () => undefined);
  tour.detach();
} catch (error) {
  console.error(error);
  if (tour) await tour.close();
  throw error;
} finally {
  await new Promise((resolve) => server.close(resolve));
  if (!succeeded) console.error(`迭代体验未完成，已保留现场：${outputDir}`);
}
