import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { launchPackagedTour, sleep, tourCheck, clickText, setNativeValue, selectProfessionalPack } from './tour-helpers.mjs';

const outputDir = process.env.MYAGENT_ROLE_TOUR_OUTPUT || path.join(os.homedir(), 'Downloads', 'MyAgent-Role-Pack-Tour');
await fs.mkdir(outputDir, { recursive: true });
const requests = [];
const server = http.createServer(async (request, response) => {
  if (request.method !== 'POST') { response.writeHead(404); response.end(); return; }
  let body = '';
  for await (const chunk of request) body += chunk;
  requests.push(JSON.parse(body));
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ choices: [{ message: { content: '角色演示回答' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const modelBase = `http://127.0.0.1:${server.address().port}/v1`;
const results = [];
let tour;
try {
  tour = await launchPackagedTour({
    outputDir,
    port: 9288,
    extraEnv: {
      MYAGENT_PACK_TEST_IMPORT_FILE: path.resolve('release-packs/lawyer-cn/1.8.1.myagentpack'),
      MYAGENT_PACK_TEST_IMPORT_CONFIRM: '1',
    },
  });
  const { evaluate, screenshot } = tour;
  const check = (name, value, detail) => tourCheck(results, name, value, detail);
  const waitFor = async (expression, label, attempts = 120) => {
    for (let index = 0; index < attempts; index += 1) {
      if (await evaluate(expression)) return;
      await sleep(150);
    }
    throw new Error(`${label}超时`);
  };
  const waitTask = async (taskId, wanted = ['completed']) => {
    let task;
    for (let index = 0; index < 240; index += 1) {
      task = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.id===${JSON.stringify(taskId)}))`);
      if (wanted.includes(task?.status)) return task;
      if (['failed', 'cancelled', 'interrupted'].includes(task?.status)) throw new Error(task.error || `任务 ${taskId} ${task.status}`);
      await sleep(125);
    }
    throw new Error(`任务 ${taskId} 未进入 ${wanted.join('/')}：${task?.status}`);
  };

  await waitFor(`!!document.querySelector('[data-testid="app-titlebar-actions"]')`, '应用启动');
  await clickText(evaluate, '跳过');
  await evaluate(`(()=>{const raw=JSON.parse(window.electron.persistGetSync('model-storage')||'{}');raw.version=4;raw.state={...(raw.state||{}),models:[{id:'general-model',name:'通用模型',provider:'openai',apiUrl:'${modelBase}',modelName:'general-model',isLocal:false,maxTokens:128},{id:'law-model',name:'法律模型',provider:'openai',apiUrl:'${modelBase}',modelName:'law-model',isLocal:false,maxTokens:128}],activeModelId:'general-model',routingRules:[{id:'evaluation:legal',description:'角色法律路由',enabled:true,match:{kind:'legal'},preferModelId:'law-model'}],routingPrivacyMode:'allow-cloud',evaluationMinPassRate:0};window.electron.persistSetSync('model-storage',JSON.stringify(raw));location.reload();return true})()`);
  await sleep(1200);
  await waitFor(`!!document.querySelector('button[aria-label="新对话"]')`, '模型配置重载');
  await evaluate(`document.querySelector('button[aria-label="新对话"]')?.click();true`);
  await sleep(250);
  const imported = await evaluate(`window.electron.professionalPackImportLocal()`);
  check('律师签名职业包在巡游前真实安装', imported?.ok && imported.state?.active?.packId === 'lawyer-cn', imported);
  check('律师角色在对话中实际选择', await selectProfessionalPack(evaluate, 'lawyer-cn'));
  await setNativeValue(evaluate, 'textarea', '请整理合同证据并分析质量异议和违约责任');
  await clickText(evaluate, '发送');
  for (let index = 0; index < 100 && requests.length < 1; index += 1) await sleep(100);
  check('律师角色按法律路由选择模型', requests.at(-1)?.model === 'law-model', requests.at(-1)?.model);
  const lawyerText = JSON.stringify(requests.at(-1)?.messages ?? []);
  check('律师上下文包含证据和法律边界', lawyerText.includes('已挂载角色包：中国律师工作助手') && lawyerText.includes('构成要件') && lawyerText.includes('证明责任'), lawyerText.slice(0, 500));
  await screenshot('01-lawyer-chat');

  await selectProfessionalPack(evaluate, '');
  await setNativeValue(evaluate, 'textarea', '请帮我写一份普通周报');
  await clickText(evaluate, '发送');
  for (let index = 0; index < 100 && requests.length < 2; index += 1) await sleep(100);
  check('关闭角色恢复通用模型', requests.at(-1)?.model === 'general-model', requests.at(-1)?.model);
  const generalText = JSON.stringify(requests.at(-1)?.messages ?? []);
  check('关闭后不再注入律师上下文', !generalText.includes('已挂载角色包：中国律师工作助手'), generalText.slice(0, 300));
  await screenshot('02-general-chat');

  const packs = await evaluate(`window.electron.rolePacksList()`);
  const lawyerPack = packs.find((pack) => pack.id === 'lawyer-cn');
  check('角色包列表加载完成', Boolean(lawyerPack?.manifest && lawyerPack.activeVersion), lawyerPack && { version: lawyerPack.activeVersion, source: lawyerPack.source });
  const tested = await evaluate(`window.electron.rolePacksTest({id:'lawyer-cn'})`);
  check('角色包测试 IPC 可用', tested?.ok === true && Array.isArray(tested.result?.cases), tested);
  check('律师角色评测通过', tested?.result?.passed === true && tested.result.passedCount === tested.result.total && tested.result.total > 0 && tested.result.cases.every((item) => item.passed), tested?.result);
  await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'entitlement'}}));true`);
  await waitFor(`!!document.querySelector('[data-testid="entitlement-center"]')`, '职业能力设置');
  await screenshot('03-professional-capabilities');

  const leftPath = path.join(tour.documentsDir, 'role-contract-v1.md');
  const rightPath = path.join(tour.documentsDir, 'role-contract-v2.md');
  await fs.writeFile(leftPath, '第一条 付款方式\n甲方应在10日内支付100元。\n第二条 质量异议\n买方应在3日内提出质量异议。\n');
  await fs.writeFile(rightPath, '第一条 付款方式\n甲方应在15日内支付120元。\n第二条 质量异议\n买方应在15日内提出质量异议。\n');
  const models = await evaluate(`JSON.parse(window.electron.persistGetSync('model-storage')||'{}').state?.models`);
  check('Runbook 使用已配置的法律模型', models?.some((model) => model.id === 'law-model' && model.apiUrl === modelBase), models?.map((model) => model.id));
  const runbookRequest = {
    templateId: 'contract-review', title: '合同复核', variables: { leftPath, rightPath, reportTitle: '角色合同语义差异复核' }, models, maxParallel: 2,
    steps: [
      { id: 'diff', title: '计算语义差异', kind: 'semantic-diff', semanticDiff: { leftPath: '{{leftPath}}', rightPath: '{{rightPath}}' } },
      { id: 'legal-review', title: '整理复核重点', kind: 'model', dependsOn: ['diff'], modelId: 'law-model', outputFormat: 'markdown', prompt: '你是合同复核助手，不提供法律意见。只依据以下 SemanticDiffResult 报告，按明确冲突、主体/金额/日期/责任/期限变化、附件与解析警告整理复核清单。每项保留来源锚点，未识别不等于不存在。\n\n{{steps.diff.output}}' },
      { id: 'approve', title: '人工复核差异', kind: 'review', dependsOn: ['legal-review'], condition: { sourceStepId: 'diff', path: 'data.summary', operator: 'exists' }, review: { instructions: '请对照两份原合同确认差异与风险；继续即表示完成人工复核，不构成法律意见。' } },
      { id: 'report', title: '导出复核报告', kind: 'export', dependsOn: ['approve'], export: { sourceStepId: 'legal-review', formats: ['docx', 'md'], baseName: '{{reportTitle}}' } },
    ],
  };
  const runbook = await evaluate(`window.electron.runbookRun(${JSON.stringify(runbookRequest)})`);
  check('律师合同复核 Runbook 通过直接 IPC 启动', runbook?.ok && runbook.taskId, runbook);
  const awaiting = await waitTask(runbook.taskId, ['awaiting_action']);
  check('语义差异和法律复核先于人工批准完成', awaiting.checkpoint?.awaitingReviewStepId === 'approve' && awaiting.checkpoint.outputs.diff?.data?.summary?.semanticChanges > 0 && awaiting.checkpoint.outputs['legal-review']?.text === '角色演示回答', awaiting.checkpoint?.outputs);
  await evaluate(`window.electron.runtimeRetryTask(${JSON.stringify(runbook.taskId)})`);
  const runbookTask = await waitTask(runbook.taskId);
  check('人工复核后 Runbook 真实完成', runbookTask.result?.outputs?.approve?.data?.approved === true && runbookTask.result.outputs['legal-review']?.text === '角色演示回答', runbookTask.result?.outputs?.approve);
  const runbookArtifacts = runbookTask.result?.artifacts ?? [];
  check('合同复核生成 DOCX 与 Markdown 产物', ['docx', 'md'].every((format) => runbookArtifacts.some((file) => file.format === format && file.bytes > 0)), runbookArtifacts);
  for (const artifact of runbookArtifacts) {
    const bytes = await fs.readFile(artifact.path);
    check(`合同复核 ${artifact.format} 产物真实落盘`, bytes.length > 0 && (artifact.format !== 'md' || bytes.toString('utf8').includes('角色演示回答')), artifact.path);
  }

  await evaluate(`document.querySelector('[data-gesture-drawer="settings"] button[aria-label="关闭"]')?.click();document.querySelector('[data-testid="task-center-entry"]')?.click();true`);
  await waitFor(`!!document.querySelector('[role="dialog"][aria-label="任务中心"]')`, '任务中心');
  const detailsOpened = await evaluate(`(()=>{const details=[...document.querySelectorAll('details')].find(item=>item.innerText.includes('Runbook：合同复核'));if(!details)return false;details.open=true;details.scrollIntoView({block:'start'});return true})()`);
  check('合同复核任务详情可打开', detailsOpened, detailsOpened);
  await sleep(200);
  check('任务详情展示语义差异与人工复核', await evaluate(`document.body.innerText.includes('计算语义差异') && document.body.innerText.includes('人工复核差异') && document.body.innerText.includes('角色演示回答')`));
  await screenshot('04-contract-review-runbook-task');

  const summary = { ok: true, outputDir, models: requests.map((request) => request.model), runbookTaskId: runbook.taskId, runbookArtifacts, results };
  await fs.writeFile(path.join(outputDir, 'ROLE_TOUR_SUMMARY.json'), JSON.stringify(summary, null, 2));
  await fs.writeFile(path.join(outputDir, 'ROLE_TOUR_SUMMARY.md'), ['# 角色包体验结果', '', `- 律师路由模型：${requests[0]?.model}`, `- 通用路由模型：${requests[1]?.model}`, `- 合同复核任务：${runbook.taskId}`, '', ...results.map((item) => `- ${item.ok ? '✅' : '❌'} ${item.name}`)].join('\n'));
  console.log(JSON.stringify(summary, null, 2));
  tour.detach();
} catch (error) {
  console.error(error);
  if (tour) await tour.close();
  throw error;
} finally {
  await new Promise((resolve) => server.close(resolve));
}
