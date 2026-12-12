import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import WebSocket from 'ws';

const root = process.cwd();
const binary = process.env.MYAGENT_SMOKE_BINARY || path.join(root, 'release', 'mac-arm64', 'MyAgent.app', 'Contents', 'MacOS', 'MyAgent');
const port = Number(process.env.MYAGENT_SMOKE_PORT || 9276);
const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-release-smoke-'));
const documentsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-release-docs-'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const server = http.createServer(async (request, response) => {
  if (request.method === 'GET' && request.url?.startsWith('/research')) {
    const second = request.url.startsWith('/research-b');
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><html lang="zh-CN"><head><title>${second ? 'Alpha 技术规范' : 'Alpha 研究首页'}</title></head><body><main><h1>${second ? 'Alpha 技术规范' : 'Alpha 研究首页'}</h1><p>${second ? 'Alpha 技术规范保留来源记录并支持离线复核，本句是用于发布验证的完整证据。' : 'Alpha 研究首页提供真实页面正文、来源链接和可抓取的 DOM 证据。'}</p>${second ? '' : '<a href="/research-b">Alpha 技术规范</a>'}<script>window.__researchScript = true;</script></main></body></html>`);
    return;
  }
  if (request.method !== 'POST') { response.writeHead(404); response.end(); return; }
  for await (const _ of request) { /* drain */ }
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ choices: [{ message: { content: 'SMOKE_WORKFLOW_OUTPUT' } }], usage: { prompt_tokens: 1, completion_tokens: 2 } }));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const modelBase = `http://127.0.0.1:${server.address().port}/v1`;
const researchBase = `http://127.0.0.1:${server.address().port}`;
const child = spawn(binary, [`--remote-debugging-port=${port}`], {
  env: { ...process.env, MYAGENT_TEST_MODE: '1', MYAGENT_TEST_DATA_DIR: dataDir, MYAGENT_TEST_DOCUMENTS_DIR: documentsDir },
  stdio: 'ignore',
});
let ws;
try {
  let target;
  for (let i = 0; i < 120; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((item) => item.type === 'page' && !item.url.startsWith('devtools://'));
      if (target) break;
    } catch { /* wait for app */ }
    await sleep(250);
  }
  if (!target) throw new Error('未找到应用 CDP 页面');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  let sequence = 0;
  const pending = new Map();
  ws.on('message', (raw) => {
    const message = JSON.parse(String(raw));
    if (!message.id || !pending.has(message.id)) return;
    const item = pending.get(message.id);
    pending.delete(message.id);
    message.error ? item.reject(new Error(JSON.stringify(message.error))) : item.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const check = (name, value, detail) => {
    results.push({ name, ok: Boolean(value), detail });
    if (!value) throw new Error(`${name} 失败：${detail || '未通过'}`);
  };
  for (let i = 0; i < 80; i += 1) {
    if (await evaluate(`!!document.querySelector('[data-testid="app-titlebar-actions"]')`)) break;
    await sleep(250);
  }
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='跳过')?.click();true`);
  await sleep(150);
  await evaluate(`document.querySelector('button[aria-label="关闭"]')?.click();true`);
  await sleep(150);
  await evaluate(`document.querySelector('button[aria-label="新对话"]')?.click();true`);
  await sleep(250);

  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='多模型对比')?.click();true`);
  await sleep(200);
  check('多模型对比', await evaluate(`!!document.querySelector('[role="dialog"][aria-label="多模型对比"]')`));
  await evaluate(`document.querySelector('[role="dialog"][aria-label="多模型对比"] button[aria-label="关闭"]')?.click();true`);
  check('基础安装包不内置律师事实工作台', await evaluate(`![...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='事实整理')`));

  check('模板与编排由 Agent 内部处理', await evaluate(`!document.querySelector('button[aria-label="选择提示词模板"]')`));

  const artifact = await evaluate(`window.electron.createDocumentArtifact({format:'md',content:'# Smoke',defaultBaseName:'smoke'})`);
  check('文档任务', artifact?.ok && artifact.taskId, artifact);

  const fallback = await evaluate(`(async()=>{const base={provider:'openai',apiUrl:'http://127.0.0.1:1/v1',isLocal:false,maxTokens:8};const primary={...base,id:'smoke-primary',name:'primary',modelName:'primary'};const backup={...base,id:'smoke-backup',name:'backup',modelName:'backup'};try{await window.electron.callModel([{id:'u',role:'user',content:'test',model:'',timestamp:1}],primary,{requestId:'smoke-fallback',fallbackModels:[backup]})}catch{}const records=await window.electron.getModelExecutions();return records.filter(r=>r.requestId==='smoke-fallback').map(r=>r.modelId)})()`);
  check('备用模型与分别记账', fallback.length === 2 && fallback.includes('smoke-primary') && fallback.includes('smoke-backup'), fallback);

  const workflow = await evaluate(`window.electron.startWorkflow({templateId:'smoke',title:'发布冒烟',variables:{案件:'测试案'},models:[{id:'smoke-model',name:'smoke',provider:'openai',apiUrl:'${modelBase}',modelName:'smoke',isLocal:false,maxTokens:64}],steps:[{id:'a',title:'分支 A',kind:'model',modelId:'smoke-model',prompt:'A'},{id:'b',title:'分支 B',kind:'model',modelId:'smoke-model',prompt:'B'},{id:'conditional',title:'条件跳过',kind:'model',modelId:'smoke-model',prompt:'C',dependsOn:['a'],condition:{sourceStepId:'a',equals:'NOT_MATCH'}},{id:'review',title:'人工审核',kind:'review',dependsOn:['a','b']},{id:'export',title:'导出',kind:'export',sourceStepId:'a',dependsOn:['review'],formats:['md']}]})`);
  check('工作流启动', workflow?.ok && workflow.taskId, workflow);
  let task;
  for (let i = 0; i < 80; i += 1) {
    const snapshot = await evaluate(`window.electron.runtimeGetState()`);
    task = snapshot.tasks.find((item) => item.id === workflow.taskId);
    if (task?.status === 'awaiting_action') break;
    await sleep(100);
  }
  check('工作流人工审核', task?.status === 'awaiting_action', task?.status);
  await evaluate(`window.electron.runtimeRetryTask('${workflow.taskId}')`);
  for (let i = 0; i < 80; i += 1) {
    const snapshot = await evaluate(`window.electron.runtimeGetState()`);
    task = snapshot.tasks.find((item) => item.id === workflow.taskId);
    if (task?.status === 'completed') break;
    if (task?.status === 'failed') throw new Error(`工作流失败：${task.error}`);
    await sleep(100);
  }
  check('工作流恢复与导出', task?.status === 'completed' && task.result?.files?.length === 1, task?.error || task?.status);
  const output = await fs.readFile(task.result.files[0].path, 'utf8');
  check('工作流真实文件', output.includes('SMOKE_WORKFLOW_OUTPUT'));
  check('DAG 条件跳过', task.checkpoint?.skippedStepIds?.includes('conditional'), task.checkpoint?.skippedStepIds);

  const analysisFile = path.join(documentsDir, 'analysis.csv');
  await fs.writeFile(analysisFile, 'region,amount\nEast,10\nWest,20\nEast,5\n');
  await fs.writeFile(path.join(dataDir, 'a.md'), '# A');
  const analysis = await evaluate(`window.electron.analysisRun({path:${JSON.stringify(analysisFile)},groupBy:'region',metric:'amount',operation:'sum'})`);
  check('可复现数据分析', analysis?.ok && analysis.result?.groups?.find((group) => group.group === 'East')?.sum === 15, analysis);

  const transaction = await evaluate(`(async()=>{const source=${JSON.stringify(path.join(dataDir, 'a.md'))};const planResult=await window.electron.automationPlan({root:${JSON.stringify(dataDir)},operations:[{id:'copy',type:'copy',source:'a.md',target:'b.md'}]});if(!planResult.ok)return planResult;const executed=await window.electron.automationExecute({plan:planResult.plan});if(!executed.ok)return executed;const undone=await window.electron.automationUndo({id:planResult.plan.id});return{ok:true,status:undone.transaction.status}})()`);
  check('本机事务撤销', transaction?.ok && transaction.status === 'undone', transaction);

  const tool = await evaluate(`(async()=>{const spec={name:'sum',description:'sum',inputSchema:{type:'object',properties:{a:{type:'number'},b:{type:'number'}},required:['a','b']},code:'return args.a + args.b;',tests:[{name:'sum',args:{a:2,b:3},expect:{equals:5}}]};const validation=await window.electron.customToolsValidate(spec);const installed=await window.electron.customToolsInstall(spec);return{validationPassed:validation.passed,installed}})()`);
  check('不可信自定义工具默认拒绝安装和执行', tool?.validationPassed === false && tool?.installed?.ok === false && tool?.installed?.error?.includes('可信的隔离代码运行时'), tool);

  const team = await evaluate(`window.electron.teamRun({goal:'Smoke team',models:{fallback:{id:'smoke-model',name:'smoke',provider:'openai',apiUrl:'${modelBase}',modelName:'smoke',isLocal:false,maxTokens:64}}})`);
  check('团队启动', team?.ok && team.taskId, team);
  let teamTask;
  for (let i = 0; i < 80; i += 1) {
    const snapshot = await evaluate(`window.electron.runtimeGetState()`);
    teamTask = snapshot.tasks.find((item) => item.id === team.taskId);
    if (teamTask?.status === 'completed') break;
    if (teamTask?.status === 'failed') throw new Error(`团队失败：${teamTask.error}`);
    await sleep(100);
  }
  check('团队五角色', teamTask?.status === 'completed' && teamTask.result?.roles?.length === 5 && teamTask.result?.finalContent === 'SMOKE_WORKFLOW_OUTPUT', teamTask?.error || teamTask?.status);

  await evaluate(`document.querySelector('button[aria-label="案件与项目"]')?.click();true`);
  await sleep(400);
  check('案件工作台入口', await evaluate(`!!document.querySelector('[data-view="generic-home"]')`));
  check('默认显示通用扁平案件首页', await evaluate(`!!document.querySelector('[data-view="generic-home"]')`));
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='高级工作台')?.click();true`);
  for (let i = 0; i < 40; i += 1) {
    if (await evaluate(`[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='新建工作台')`)) break;
    await sleep(100);
  }
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='新建工作台')?.click();true`);
  await evaluate(`(()=>{const el=document.querySelector('input[aria-label="事项名称"]');const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set;setter.call(el,'冒烟案件');el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='创建工作台')?.click();true`);
  await sleep(150);
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='新建关联会话')?.click();true`);
  let matterId = '';
  for (let i = 0; i < 40; i += 1) {
    matterId = await evaluate(`(()=>{try{return JSON.parse(window.electron.persistGetSync('matter-storage')||'{}').state?.activeMatterId||''}catch{return ''}})()`);
    if (matterId) break;
    await sleep(100);
  }
  let matterClosed = false;
  for (let i = 0; i < 40; i += 1) {
    matterClosed = await evaluate(`!document.querySelector('[data-testid="matter-workbench"]')`);
    if (matterClosed) break;
    await sleep(100);
  }
  check('事项关联会话', Boolean(matterId) && matterClosed, matterId);

  const research = await evaluate(`window.electron.researchRun({goal:'Alpha 技术',seedUrls:['${researchBase}/research-a','${researchBase}/research-b'],maxPages:2,workspaceId:'${matterId}',search:{provider:'duckduckgo'}})`);
  check('网页研究启动', research?.ok && research.taskId, research);
  let researchTask;
  for (let i = 0; i < 160; i += 1) {
    const snapshot = await evaluate(`window.electron.runtimeGetState()`);
    researchTask = snapshot.tasks.find((item) => item.id === research.taskId);
    if (researchTask?.status === 'completed') break;
    if (researchTask?.status === 'failed') throw new Error(`网页研究失败：${researchTask.error}`);
    await sleep(150);
  }
  check('网页研究双页面证据', researchTask?.status === 'completed' && researchTask.result?.sources?.length === 2 && researchTask.workspaceId === matterId, researchTask?.error || researchTask?.status);
  for (const source of researchTask.result.sources) {
    const [dom, png, text] = await Promise.all([fs.readFile(source.domPath, 'utf8'), fs.readFile(source.screenshotPath), fs.readFile(source.textPath, 'utf8')]);
    check(`${source.ref} DOM 与正文`, dom.includes('Alpha') && !dom.includes('__researchScript') && text.includes(source.url), source.domPath);
    check(`${source.ref} 真实 PNG 截图`, png.length > 1000 && png.subarray(1, 4).toString() === 'PNG', `${source.screenshotPath} (${png.length} bytes)`);
  }

  const runbook = await evaluate(`window.electron.runbookRun({templateId:'release-runbook',title:'冒烟 Runbook',workspaceId:'${matterId}',variables:{},models:[{id:'smoke-model',name:'smoke',provider:'openai',apiUrl:'${modelBase}',modelName:'smoke',isLocal:false,maxTokens:64}],steps:[{id:'a',title:'模型节点',kind:'model',modelId:'smoke-model',prompt:'A'},{id:'review',title:'人工复核',kind:'review',dependsOn:['a'],review:{instructions:'确认后继续'}},{id:'export',title:'导出节点',kind:'export',dependsOn:['review'],export:{sourceStepId:'a',formats:['md'],baseName:'runbook-smoke'}}]})`);
  check('Runbook 启动', runbook?.ok && runbook.taskId, runbook);
  let runbookTask;
  for (let i = 0; i < 100; i += 1) {
    const snapshot = await evaluate(`window.electron.runtimeGetState()`);
    runbookTask = snapshot.tasks.find((item) => item.id === runbook.taskId);
    if (runbookTask?.status === 'awaiting_action') break;
    if (runbookTask?.status === 'failed') throw new Error(`Runbook 失败：${runbookTask.error}`);
    await sleep(100);
  }
  check('Runbook 人工审核', runbookTask?.status === 'awaiting_action' && runbookTask.workspaceId === matterId, runbookTask?.status);
  await evaluate(`window.electron.runtimeRetryTask('${runbook.taskId}')`);
  for (let i = 0; i < 100; i += 1) {
    const snapshot = await evaluate(`window.electron.runtimeGetState()`);
    runbookTask = snapshot.tasks.find((item) => item.id === runbook.taskId);
    if (runbookTask?.status === 'completed') break;
    if (runbookTask?.status === 'failed') throw new Error(`Runbook 恢复失败：${runbookTask.error}`);
    await sleep(100);
  }
  check('Runbook 恢复与真实导出', runbookTask?.status === 'completed' && runbookTask.result?.files?.length === 1, runbookTask?.error || runbookTask?.status);
  check('Runbook 文件内容', (await fs.readFile(runbookTask.result.files[0].path, 'utf8')).includes('SMOKE_WORKFLOW_OUTPUT'));

  const oldContract = path.join(documentsDir, 'contract-old.md');
  const newContract = path.join(documentsDir, 'contract-new.md');
  await fs.writeFile(oldContract, '第一条 付款方式\n甲方应在10日内支付100元。\n第二条 交付期限\n乙方应在2026年1月2日前交付货物。\n附件：验收单.pdf\n');
  await fs.writeFile(newContract, '第一条 保密条款\n双方应在30日内保密。\n第二条 付款方式\n甲方应在15日内支付120元。\n第三条 交付期限\n乙方应在2026年1月3日前交付货物。\n附件：验收单.pdf、质保书.docx\n');
  const semantic = await evaluate(`window.electron.semanticDiffCompare({leftPath:${JSON.stringify(oldContract)},rightPath:${JSON.stringify(newContract)},requestId:'release-semantic'})`);
  check('文档语义比较执行', semantic?.ok && semantic.result?.summary?.semanticChanges > 0, semantic?.error || semantic?.result?.summary);
  check('条款插入不错位', semantic.result.clauses.some((clause) => clause.title === '付款方式' && clause.left?.number === '1' && clause.right?.number === '2'), semantic.result.clauses);
  check('金额日期责任变化与来源', semantic.result.changes.some((change) => change.category === 'amount' && change.normalizedLeft === '100' && change.normalizedRight === '120' && change.left?.anchor?.line > 0) && semantic.result.changes.some((change) => change.category === 'date'), semantic.result.changes);
  check('附件引用变化', semantic.result.files.some((file) => file.name === '质保书.docx' && file.changeType === 'added'), semantic.result.files);

  const restoredContract = path.join(documentsDir, 'contract-restored.md');
  await fs.copyFile(oldContract, restoredContract);
  const redline = await evaluate(`window.electron.redlineRun(${JSON.stringify([oldContract, newContract, restoredContract])})`);
  check('三版本红线与改回识别', redline?.ok && redline.report?.comparisons?.length === 2 && redline.report.reversions.length > 0, redline?.error || JSON.stringify({ summary: redline.report?.summary, reversions: redline.report?.reversions }));

  await evaluate(`window.electron.runtimeSaveEventRule({id:'release-web-research',name:'持续研究规则',trigger:'web-changed',root:'',workspaceId:'${matterId}',cooldownMinutes:0,maxRunsPerDay:3,approval:'never',enabled:true,action:{kind:'create-task',title:'持续研究 Alpha',prompt:'持续研究 Alpha 实质变化',taskKind:'research',maxPages:1}})`);
  await evaluate(`window.electron.runtimeEmitEvent({type:'web-changed',path:'${researchBase}/research-a',text:'Alpha 正文已变化',fingerprint:'release-content-v1'})`);
  let continuousTask;
  for (let i = 0; i < 160; i += 1) {
    const snapshot = await evaluate(`window.electron.runtimeGetState()`);
    continuousTask = snapshot.tasks.find((item) => item.kind === 'research' && item.title === '持续研究 Alpha');
    if (continuousTask?.status === 'completed') break;
    if (continuousTask?.status === 'failed') throw new Error(`持续研究失败：${continuousTask.error}`);
    await sleep(150);
  }
  check('事件触发持续研究', continuousTask?.status === 'completed' && continuousTask.workspaceId === matterId && continuousTask.result?.sources?.length === 1 && !continuousTask.result.modelName, continuousTask?.error || continuousTask?.status);

  await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-settings'));true`);
  await sleep(400);
  check('设置仅保留五个必要分区', await evaluate(`document.querySelectorAll('[data-gesture-drawer="settings"] [data-testid^="config-section-"]').length === 5`));
  check('模板与 Agent 工作区不再要求用户配置', await evaluate(`!document.querySelector('[data-testid="agent-capabilities-panel"]') && !document.body.innerText.includes('提示词模板') && !document.body.innerText.includes('Agent 工作区')`));
  check('定位设置时模型默认折叠', await evaluate(`document.querySelector('#models-content')?.hidden === true`));
  await evaluate(`document.querySelector('button[aria-label="模型与服务连接"]')?.click();true`);
  await sleep(80);
  check('模型配置可手动展开', await evaluate(`document.querySelector('#models-content')?.hidden === false`));
  await evaluate(`document.querySelector('button[aria-label="模型与服务连接"]')?.click();true`);
  await sleep(80);
  check('模型配置可重新折叠', await evaluate(`document.querySelector('#models-content')?.hidden === true`));
  await evaluate(`document.querySelector('button[aria-label="职业能力"]')?.click();true`);
  await sleep(180);
  check('职业能力组件位于设置抽屉', await evaluate(`!!document.querySelector('[role="dialog"][aria-labelledby="settings-drawer-title"] [data-testid="entitlement-center"]')`));
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='使用统计')?.click();true`);
  await sleep(300);
  check('订阅使用统计进入真实模型计量', await evaluate(`!!document.querySelector('[data-testid="routing-policy-panel"]')`));
  await evaluate(`document.querySelector('[data-testid="task-center-entry"]')?.click();true`);
  await sleep(200);
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='任务与计划')?.click();true`);
  await sleep(100);
  check('工作流与 Runbook 不再需要用户编排', await evaluate(`![...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='工作流') && !document.querySelector('[data-testid="runbook-studio"]')`));
  check('历史工作流与 Runbook 结果仍可查看', await evaluate(`!!document.querySelector('[data-testid="workflow-task-details"]') && !!document.querySelector('[data-testid="runbook-task-details"]')`));

  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='模型计量')?.click();true`);
  await sleep(400);
  check('隐私路由与评测门禁面板', await evaluate(`!!document.querySelector('[data-testid="routing-policy-panel"]')`));
  await evaluate(`(()=>{const select=document.querySelector('select[aria-label="路由隐私策略"]');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(select),'value').set.call(select,'local-only');select.dispatchEvent(new Event('change',{bubbles:true}));const input=document.querySelector('input[aria-label="评测最低通过率"]');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value').set.call(input,'80');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  check('本地隐私与门禁可配置', await evaluate(`document.querySelector('select[aria-label="路由隐私策略"]').value==='local-only' && Number(document.querySelector('input[aria-label="评测最低通过率"]').value)===80`));
  await evaluate(`(()=>{const select=document.querySelector('select[aria-label="路由隐私策略"]');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(select),'value').set.call(select,'allow-cloud');select.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);

  await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-diagnostics'));true`);
  await sleep(300);
  check('诊断中心', await evaluate(`!!document.querySelector('[data-testid="diagnostics-panel"]')`));
  await send('Performance.enable');
  const metrics = await send('Performance.getMetrics').catch(() => null);
  results.push({ name: '性能指标', ok: true, detail: metrics?.metrics?.filter((item) => ['JSHeapUsedSize', 'Nodes', 'Documents'].includes(item.name)) });
  const heap = metrics?.metrics?.find((item) => item.name === 'JSHeapUsedSize')?.value;
  if (heap) check('渲染进程内存预算', heap < 200 * 1024 * 1024, `${Math.round(heap / 1024 / 1024)} MB`);
  console.log(JSON.stringify({ ok: true, results }, null, 2));
} finally {
  if (ws) ws.close();
  child.kill('SIGTERM');
  await sleep(500);
  if (!child.killed) child.kill('SIGKILL');
  await new Promise((resolve) => server.close(resolve));
}
