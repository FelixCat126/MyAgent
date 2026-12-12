import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { unzipSync } from 'fflate';
import ExcelJS from 'exceljs';
import { launchPackagedTour, sleep, tourCheck, clickText, setNativeValue, selectProfessionalPack } from './tour-helpers.mjs';

const outputDir = process.env.MYAGENT_LEGAL_INTAKE_TOUR_OUTPUT || path.join(os.homedir(), 'Downloads', 'MyAgent-Legal-Intake-v1.4-Tour');
const fixtureDir = path.join(outputDir, 'fixtures');
await fs.mkdir(fixtureDir, { recursive: true });
const npcUrl = 'https://flk.npc.gov.cn/detail?id=ff808081729d1efe01729d50b5c500bf&title=%E4%B8%AD%E5%8D%8E%E4%BA%BA%E6%B0%91%E5%85%B1%E5%92%8C%E5%9B%BD%E6%B0%91%E6%B3%95%E5%85%B8';
const contractLines = [
  '设备采购合同',
  '买方：远山制造有限公司', '买方统一社会信用代码：91640000MA76TEST01', '买方地址：宁夏银川市金凤区工业园1号', '买方法定代表人：王宁', '买方联系电话：0951-6000001',
  '卖方：华辰设备有限公司', '卖方统一社会信用代码：91320000MA27TEST02', '卖方地址：山东省济南市高新区科创路8号', '卖方法定代表人：赵辰', '卖方联系电话：0531-8000002',
  '签订日期：2026年3月1日', '标的物：X-200连续运行环保处理设备2套', '合同总价：100000元',
  '付款方式：合同签订后支付预付款，验收合格后支付验收款。',
  '交付方式：卖方应于2026年3月20日前运送至买方工厂并安装调试。',
  '验收方式：设备应进行连续运行性能测试并出具双方签署的验收记录。',
  '质量异议：设备不符合额定功率或连续运行技术标准时，买方应在发现后15日内提出质量异议。',
  '违约责任：卖方交付设备不符合约定的，应承担维修、更换、减价或赔偿实际损失等违约责任。',
  '争议解决与管辖：双方因合同发生争议，应依法向有管辖权的人民法院起诉。',
];
const contractPath = path.join(fixtureDir, '设备采购合同.docx');
const invoicePath = path.join(fixtureDir, '维修发票.png');
const contract = new Document({
  creator: 'MyAgent legal intake acceptance fixture',
  sections: [{ children: contractLines.map((line, index) => new Paragraph({ children: [new TextRun({ text: line, font: 'SimSun', size: 24, bold: index === 0 })] })) }],
});
await fs.writeFile(contractPath, await Packer.toBuffer(contract));
const canvas = createCanvas(1600, 1100);
GlobalFonts.registerFromPath('/Users/Felix/Library/Fonts/NotoSansSC.ttf', 'LegalSans');
const context = canvas.getContext('2d');
context.fillStyle = '#ffffff';
context.fillRect(0, 0, canvas.width, canvas.height);
context.fillStyle = '#111827';
context.textBaseline = 'top';
context.font = 'bold 44px "LegalSans"';
context.fillText('增值税电子普通发票', 520, 55);
context.font = '30px "LegalSans"';
const invoiceLines = [
  '发票号码：268310000001', '开票日期：2026年4月12日',
  '购买方名称：远山制造有限公司', '销售方名称：安泰设备维修有限公司',
  '设备维修费：X-200设备故障修复', '金额：4500.00元', '税额：500.00元', '价税合计：5000.00元',
];
for (const [index, line] of invoiceLines.entries()) context.fillText(line, 130, 180 + index * 92);
await fs.writeFile(invoicePath, canvas.toBuffer('image/png'));

const results = [];
let tour;
try {
  tour = await launchPackagedTour({ outputDir, port: 9294 });
  const { evaluate, screenshot, send } = tour;
  const check = (name, value, detail) => tourCheck(results, name, value, detail);
  for (let index = 0; index < 120 && !await evaluate(`!!document.querySelector('[data-testid="app-titlebar-actions"]')`); index += 1) await sleep(200);
  await clickText(evaluate, '跳过');
  await evaluate(`(()=>{const raw=JSON.parse(window.electron.persistGetSync('model-storage')||'{}');raw.version=4;raw.state={...(raw.state||{}),models:[{id:'general-model',name:'通用模型',provider:'openai',apiUrl:'http://127.0.0.1:1/v1',modelName:'general-model',isLocal:false,maxTokens:128}],activeModelId:'general-model',routingRules:[],routingPrivacyMode:'allow-cloud',evaluationMinPassRate:0};window.electron.persistSetSync('model-storage',JSON.stringify(raw));location.reload();return true})()`);
  await sleep(1000);
  await evaluate(`document.querySelector('button[aria-label="新对话"]')?.click();true`);
  await sleep(250);
  check('启用律师角色', await selectProfessionalPack(evaluate, 'lawyer-cn'));
  const dom = await send('DOM.getDocument', { depth: 1 });
  const input = await send('DOM.querySelector', { nodeId: dom.root.nodeId, selector: 'input[type="file"]' });
  await send('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [contractPath, invoicePath] });
  await sleep(400);
  check('真实附件进入输入区', await evaluate(`document.body.innerText.includes('设备采购合同.docx') && document.body.innerText.includes('维修发票.png')`));
  await setNativeValue(evaluate, 'textarea', `请按法律人的方式整理合同和票据，并核验这个网页：${npcUrl}`);
  await clickText(evaluate, '发送');
  for (let index = 0; index < 120 && !await evaluate(`!!document.querySelector('[data-testid="legal-intake-card"]')`); index += 1) await sleep(250);
  check('法律受理卡片由真实发送触发', await evaluate(`!!document.querySelector('[data-testid="legal-intake-card"]')`));
  await sleep(1200);
  await screenshot('01-legal-intake-running');

  let task;
  for (let index = 0; index < 600; index += 1) {
    const snapshot = await evaluate(`window.electron.runtimeGetState()`);
    task = snapshot.tasks.filter((item) => item.kind === 'legal-intake').at(-1);
    if (task && ['completed', 'failed', 'cancelled', 'interrupted'].includes(task.status)) break;
    await sleep(500);
  }
  check('合同、OCR 票据和网页受理任务完成', task?.status === 'completed', task?.error || task?.status);
  const result = task.result;
  check('三类来源全部固化并保留哈希', result.matter.sources.length === 3 && result.matter.sources.every((source) => source.sha256.length === 64), result.matter.sources.map((source) => [source.kind, source.extractionKind]));
  check('维修票据 OCR 形成暂定损失', result.matter.loss?.total === '5000.00', result.matter.loss);
  check('两条官方法条在线核验', result.matter.authorities.length === 2 && result.matter.authorities.every((authority) => authority.status === 'official-verified'), result.matter.authorities);
  check('官方买卖合同示范文本自动填写', result.pleading.templateKind === 'official' && result.pleading.claimedAmount === '5000.00' && result.pleading.fields.length >= 45, { template: result.pleading.templateName, amount: result.pleading.claimedAmount, fields: result.pleading.fields.length });
  check('真实指导案例进入结果且官方来源可核验', ['guiding-107', 'guiding-17'].every((id) => result.caseLaw.guidingCases.some((match) => match.case.id === id && match.case.sourceVerified && match.excerpts.length > 0)), result.caseLaw.guidingCases.map((match) => [match.case.id, match.score.total]));
  check('设备典型案例与指导案例分组', result.caseLaw.extendedCases.some((match) => match.case.id === 'typical-sale-equipment' && match.case.kind === 'typical') && !result.caseLaw.guidingCases.some((match) => match.case.id === 'guiding-166'));
  check('类案适用边界和未查明事实保留', result.caseLaw.guidingCases.find((match) => match.case.id === 'guiding-107').cautions.join('\n').includes('CISG') && result.caseLaw.guidingCases.find((match) => match.case.id === 'guiding-17').cautions.join('\n').includes('生活消费购车'));
  check('管辖与权利处分未擅自填写', result.pleading.fields.find((field) => field.id === 'court').status === 'missing' && result.pleading.fields.find((field) => field.id === 'performance-remedy').status === 'missing');
  check('七份真实交付文件', result.artifacts.length === 7, result.artifacts.map((file) => file.name));
  for (let index = 0; index < 40 && !await evaluate(`document.querySelector('[data-testid="legal-intake-card"]')?.innerText.includes('法律材料整理与要素式起诉状')`); index += 1) await sleep(150);
  await screenshot('02-legal-intake-completed');
  await evaluate(`document.querySelector('[data-testid="legal-pleading-fields"] summary')?.click();true`);
  await sleep(200);
  await evaluate(`(()=>{const el=[...document.querySelectorAll('[data-testid="legal-pleading-fields"] article')].find(item=>item.innerText.includes('原告名称'));el?.scrollIntoView({block:'center'});return true})()`);
  await screenshot('03-pleading-fields-and-sources');
  await evaluate(`document.querySelector('[data-testid="case-law-panel"] summary')?.click();true`);
  await sleep(200);
  await evaluate(`document.querySelector('[data-testid="case-law-guiding"]')?.scrollIntoView({block:'start'});true`);
  check('类案卡片分组与官方原文链接可见', await evaluate(`!!document.querySelector('[data-testid="case-law-guiding"]') && document.body.innerText.includes('指导案例107号') && document.body.innerText.includes('指导案例17号')`));
  await screenshot('04-case-law-results');
  const refreshed = await evaluate(`window.electron.legalCaseLawRefresh()`);
  check('五个官方案例在线更新并保留有效索引', refreshed.ok && refreshed.index.cases.length === 5 && refreshed.index.cases.every((item) => item.sourceVerified), refreshed.error || refreshed.warnings);
  check('典型案例更新不混入同批次其他案件', refreshed.index.cases.find((item) => item.id === 'typical-sale-equipment').fullText.includes('游某') && !refreshed.index.cases.find((item) => item.id === 'typical-sale-equipment').fullText.includes('重庆重铁物流'));

  const complaint = result.artifacts.find((file) => file.name.includes('起诉状'));
  const complaintBytes = await fs.readFile(complaint.path);
  const entries = unzipSync(complaintBytes);
  const xml = new TextDecoder().decode(entries['word/document.xml']);
  check('官方起诉状正文与双方字段真实写入', xml.includes('民事起诉状') && xml.includes('远山制造有限公司') && xml.includes('华辰设备有限公司') && xml.includes('5000.00'), complaint.path);
  check('起诉状无答辩状、实例和残留占位符', !xml.includes('民事答辩状') && !xml.includes('实例') && !xml.includes('[['));
  const caseReport = result.artifacts.find((file) => file.name.includes('类案检索'));
  const caseReportXml = new TextDecoder().decode(unzipSync(await fs.readFile(caseReport.path))['word/document.xml']);
  check('类案报告包含真实案例、评分和排除原因', caseReportXml.includes('指导案例107号') && caseReportXml.includes('指导案例17号') && caseReportXml.includes('候选排除') && caseReportXml.includes('CISG'));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(result.artifacts.find((file) => file.name.endsWith('.xlsx')).path);
  check('损失计算 XLSX 含真实公式数据', workbook.worksheets.length > 0 && workbook.worksheets[0].rowCount >= 5, workbook.worksheets.map((sheet) => sheet.rowCount));
  const sourceMap = JSON.parse(await fs.readFile(result.artifacts.find((file) => file.name.endsWith('.json')).path, 'utf8'));
  check('起诉状字段来源可回溯', sourceMap.pleading.fields.find((field) => field.id === 'claimant-name').sourceRefs[0].excerpt.includes('远山制造有限公司'));
  const deliverableDir = path.join(outputDir, 'deliverables');
  await fs.mkdir(deliverableDir, { recursive: true });
  const deliveredArtifacts = [];
  for (const file of result.artifacts) {
    const destination = path.join(deliverableDir, file.name);
    await fs.copyFile(file.path, destination);
    deliveredArtifacts.push({ ...file, path: destination });
  }
  const deliveredComplaint = path.join(deliverableDir, path.basename(complaint.path));
  const summary = { ok: true, outputDir, taskId: task.id, complaintPath: deliveredComplaint, artifacts: deliveredArtifacts, results, result };
  await fs.writeFile(path.join(outputDir, 'LEGAL_INTAKE_TOUR_RESULT.json'), JSON.stringify(summary, null, 2));
  await fs.writeFile(path.join(outputDir, 'LEGAL_INTAKE_TOUR_SUMMARY.md'), ['# 律师包 v1.5 材料受理与类案检索验收', '', `- 起诉状：${deliveredComplaint}`, `- 材料：${result.matter.sources.map((source) => `${source.kind}/${source.extractionKind}`).join('、')}`, `- 暂定损失：${result.matter.loss.total} CNY`, `- 官方核验：${result.matter.authorities.map((authority) => authority.status).join('、')}`, `- 指导案例：${result.caseLaw.guidingCases.map((match) => match.case.id).join('、')}`, `- 扩展案例：${result.caseLaw.extendedCases.map((match) => match.case.id).join('、')}`, `- 字段数：${result.pleading.fields.length}`, `- 文件数：${result.artifacts.length}`, '', ...results.map((item) => `- ${item.ok ? '✅' : '❌'} ${item.name}`)].join('\n'));
  console.log(JSON.stringify({ ok: true, outputDir, complaintPath: deliveredComplaint, results }, null, 2));
  tour.detach();
} catch (error) {
  console.error(error);
  if (tour) await tour.close();
  throw error;
}
