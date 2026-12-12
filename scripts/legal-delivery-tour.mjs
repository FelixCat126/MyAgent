import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { unzipSync } from 'fflate';
import { launchPackagedTour, sleep, tourCheck, clickText, setNativeValue } from './tour-helpers.mjs';

const outputDir = process.env.MYAGENT_DELIVERY_TOUR_OUTPUT || path.join(os.homedir(), 'Downloads', 'MyAgent-Legal-Delivery-v1.8-Tour');
await fs.mkdir(outputDir, { recursive: true });
const results = [];
let tour;
try {
  tour = await launchPackagedTour({ outputDir, port: 9297 });
  const { evaluate, screenshot, documentsDir } = tour;
  const check = (name, value, detail) => tourCheck(results, name, value, detail);
  const waitFor = async (expression, label, attempts = 200) => {
    for (let index = 0; index < attempts; index += 1) {
      if (await evaluate(expression)) return;
      await sleep(150);
    }
    throw new Error(`等待超时：${label}`);
  };
  const openHome = async () => {
    await evaluate(`document.querySelector('button[aria-label="案件与项目"]')?.click();true`);
    await waitFor(`!!document.querySelector('[data-view="lawyer-home"]')`, '案件日常首页');
  };
  const waitTask = async (id, kind) => {
    let task;
    for (let index = 0; index < 300; index += 1) {
      task = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.id===${JSON.stringify(id)}))`);
      if (task?.status === 'completed') return task;
      if (task?.status === 'failed') throw new Error(task.error || `${kind}失败`);
      await sleep(150);
    }
    throw new Error(`${kind}未完成：${task?.status}`);
  };

  await waitFor(`!!document.querySelector('[data-testid="app-titlebar-actions"]')`, '应用启动');
  await clickText(evaluate, '跳过');
  await openHome();
  await clickText(evaluate, '新建案件');
  await setNativeValue(evaluate, 'input[aria-label="新案件名称"]', 'v1.7 设备采购质量争议');
  await clickText(evaluate, '创建');
  check('默认案件/待办/成果三视图', await evaluate(`['案件','待办','成果'].every(label=>[...document.querySelectorAll('button')].some(button=>button.innerText.trim().startsWith(label)))`));
  await clickText(evaluate, '进入案件对话');
  await sleep(300);
  const ids = await evaluate(`(()=>{const matter=JSON.parse(window.electron.persistGetSync('matter-storage')||'{}').state;const chat=JSON.parse(window.electron.persistGetSync('chat-storage')||'{}').state;return{matterId:matter.activeMatterId,sessionId:chat.currentSessionId}})()`);
  check('案件与会话保持 workspace 关联', Boolean(ids?.matterId && ids?.sessionId), ids);

  const contractPath = path.join(documentsDir, '设备采购合同.txt');
  const invoicePath = path.join(documentsDir, '维修发票.txt');
  const pdfPath = path.join(documentsDir, '补充材料.pdf');
  await fs.writeFile(contractPath, '设备采购合同\n买方：远山制造有限公司\n卖方：华辰设备有限公司\n签订日期：2026年3月1日\n标的物：X-200设备2套\n合同总价：100000元\n付款方式：验收后支付\n交付方式：卖方安装调试\n验收方式：性能测试后验收\n质量异议：发现后15日内提出\n违约责任：卖方承担实际损失\n争议解决与管辖：依法向有管辖权的人民法院起诉');
  await fs.writeFile(invoicePath, '维修发票\n发票号码：INV-2026-001\n开票日期：2026年4月6日\n购买方：远山制造有限公司\n销售方：迅捷维修有限公司\n维修费：设备维修\n不含税金额：4500元\n税额：500元\n价税合计：5000元');
  const pdf = await PDFDocument.create();
  const pdfPage = pdf.addPage([420, 240]);
  const pdfFont = await pdf.embedFont(StandardFonts.Helvetica);
  pdfPage.drawText('Supplementary evidence - original PDF', { x: 36, y: 130, font: pdfFont, size: 16 });
  await fs.writeFile(pdfPath, await pdf.save());
  const files = await Promise.all([[contractPath, '设备采购合同.txt'], [invoicePath, '维修发票.txt'], [pdfPath, '补充材料.pdf']].map(async ([filePath, name]) => ({ name, path: filePath, type: name.endsWith('.pdf') ? 'application/pdf' : 'text/plain', size: (await fs.stat(filePath)).size })));
  const started = await evaluate(`window.electron.legalIntakeRun(${JSON.stringify({ sessionId: ids.sessionId, userMessageId: 'v17-batch', text: '批量整理三份材料', files, urls: [], workspaceId: ids.matterId, matterName: 'v1.7 设备采购质量争议' })})`);
  check('批量材料任务启动', started?.ok && started.taskId, started);
  const intake = await waitTask(started.taskId, '材料受理');
  check('三份材料形成七份原始成果', intake.result.matter.sources.length === 3 && intake.result.artifacts.length === 7, intake.result.summary);
  const oldComplaint = intake.result.artifacts.find((file) => file.name.includes('起诉状'));
  const oldHash = createHash('sha256').update(await fs.readFile(oldComplaint.path)).digest('hex');
  await openHome();
  check('案件首页显示当前版本和材料数', await evaluate(`document.body.innerText.includes('当前 v1') && document.body.innerText.includes('3 份材料')`));
  await screenshot('01-case-home-v1');

  await evaluate(`[...document.querySelectorAll('button')].find(button=>button.innerText.trim().startsWith('待办'))?.click();true`);
  await clickText(evaluate, '打开统一复核');
  await waitFor(`document.body.innerText.includes('待补充或确认') || document.body.innerText.includes('起诉状质检')`, '法律复核项加载');
  check('法律缺口进入统一复核', await evaluate(`document.body.innerText.includes('待补充或确认') || document.body.innerText.includes('起诉状质检')`));
  await screenshot('02-unified-legal-review');
  await evaluate(`document.querySelector('[role="dialog"][aria-label="任务中心"] button[aria-label="关闭"]')?.click();true`);

  await openHome();
  await evaluate(`[...document.querySelectorAll('summary')].find(item=>item.innerText.includes('修订事实并生成更新版本'))?.click();true`);
  const invoice = intake.result.matter.sources.find((source) => source.kind === 'invoice');
  await setNativeValue(evaluate, 'select[aria-label="修订字段"]', `${invoice.id}:invoice-total`, 'change');
  await setNativeValue(evaluate, 'input[aria-label="修订后的值"]', '6000');
  await setNativeValue(evaluate, 'input[aria-label="修订理由"]', '律师对照票据原件确认金额');
  await clickText(evaluate, '生成 v2 更新版本');
  let revisionId = '';
  for (let index = 0; index < 100; index += 1) {
    revisionId = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.kind==='legal-intake-revision'&&t.parentTaskId===${JSON.stringify(intake.id)})?.id||'')`);
    if (revisionId) break;
    await sleep(150);
  }
  const revision = await waitTask(revisionId, '事实修订');
  check('修订生成独立 v2 并联动起诉状', revision.result.revision === 2 && revision.result.pleading.claimedAmount === '6000.00', revision.result.summary);
  check('v1 原始成果未被覆盖', createHash('sha256').update(await fs.readFile(oldComplaint.path)).digest('hex') === oldHash);

  await clickText(evaluate, '生成工作包');
  let deliveryId = '';
  for (let index = 0; index < 100; index += 1) {
    deliveryId = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.kind==='legal-delivery'&&t.parentTaskId===${JSON.stringify(revision.id)})?.id||'')`);
    if (deliveryId) break;
    await sleep(150);
  }
  const delivery = await waitTask(deliveryId, '一键交付');
  const firstRecord = delivery.result.record;

  await clickText(evaluate, '开庭准备');
  let hearingId = '';
  for (let index = 0; index < 100; index += 1) {
    hearingId = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.kind==='legal-hearing'&&t.parentTaskId===${JSON.stringify(revision.id)})?.id||'')`);
    if (hearingId) break;
    await sleep(150);
  }
  const hearing = await waitTask(hearingId, '开庭准备');
  check('开庭准备生成策略与双方代理稿', hearing.result.files.length === 5 && hearing.result.sourceFingerprint === revision.result.sourceFingerprint, hearing.result.summary);
  const claimantFile = hearing.result.files.find((file) => file.name === '原告代理词（工作稿）.docx');
  const respondentFile = hearing.result.files.find((file) => file.name === '被告代理词（工作稿）.docx');
  const claimantXml = new TextDecoder().decode(unzipSync(await fs.readFile(claimantFile.path))['word/document.xml']);
  const respondentXml = new TextDecoder().decode(unzipSync(await fs.readFile(respondentFile.path))['word/document.xml']);
  check('双方代理词角色正确且不含刑事辩护称谓', claimantXml.includes('原告方代理词') && respondentXml.includes('被告方代理词') && !/辩护人|辩护律师|刑事辩护词/.test(`${claimantXml}${respondentXml}`));

  await clickText(evaluate, '生成更新工作包');
  let finalDeliveryId = '';
  for (let index = 0; index < 100; index += 1) {
    finalDeliveryId = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.kind==='legal-delivery'&&t.parentTaskId===${JSON.stringify(revision.id)}&&t.id!==${JSON.stringify(delivery.id)})?.id||'')`);
    if (finalDeliveryId) break;
    await sleep(150);
  }
  const finalDelivery = await waitTask(finalDeliveryId, '开庭后交付');
  check('先交付后开庭会生成新工作包', finalDelivery.result.record.generationId !== firstRecord.generationId, `${firstRecord.generationId} → ${finalDelivery.result.record.generationId}`);
  const record = finalDelivery.result.record;
  const archiveBytes = await fs.readFile(record.archive.path);
  const entries = unzipSync(archiveBytes);
  const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
  check('交付包含真实 manifest/汇编/阅读版/规范材料', Boolean(manifest && entries['04-汇编/案件材料汇编.pdf'] && entries['03-阅读版/案件工作底稿（阅读版）.pdf'] && entries['01-材料/03-补充材料.pdf']), Object.keys(entries));
  check('新交付包含开庭策略与双方代理稿', manifest.hearingTaskId === hearing.id && entries['05-开庭准备/开庭策略.docx'] && entries['05-开庭准备/原告代理词（工作稿）.docx'] && entries['05-开庭准备/被告代理词（工作稿）.docx'], manifest.hearingTaskId);
  check('交付指纹严格对应当前 v2', manifest.sourceFingerprint === revision.result.sourceFingerprint && manifest.revision === 2, manifest.sourceFingerprint);
  const assembly = await PDFDocument.load(entries['04-汇编/案件材料汇编.pdf']);
  check('汇编 PDF 真实可读且包含阅读版与补充 PDF', assembly.getPageCount() >= 2, assembly.getPageCount());
  const readable = await getDocument({ data: entries['04-汇编/案件材料汇编.pdf'].slice(), disableWorker: true, standardFontDataUrl: path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'standard_fonts') + path.sep }).promise;
  let visibleText = '';
  for (let page = 1; page <= readable.numPages; page += 1) {
    const content = await (await readable.getPage(page)).getTextContent();
    visibleText += content.items.map((item) => 'str' in item ? item.str : '').join('');
  }
  await readable.destroy();
  check('阅读版不暴露原始 br 标记且补充 PDF 内容可见', !visibleText.includes('<br>') && visibleText.includes('Supplementary evidence'), visibleText.slice(-300));
  await fs.copyFile(record.archive.path, path.join(outputDir, '案件交付工作包.zip'));
  await fs.copyFile(record.assembly.path, path.join(outputDir, '案件材料汇编.pdf'));
  await screenshot('03-revision-v2-delivery');
  const versions = await evaluate(`window.electron.rolePacksListVersions({id:'lawyer-cn'})`);
  check('律师包 v1.8 与 v1.7 回滚并存', versions.some((version) => version.version === '1.8.0' && version.active) && versions.some((version) => version.version === '1.7.0'), versions.map((version) => version.version));

  const summary = { ok: true, outputDir, intakeTaskId: intake.id, revisionTaskId: revision.id, hearingTaskId: hearing.id, deliveryTaskId: finalDelivery.id, archive: path.join(outputDir, '案件交付工作包.zip'), results };
  await fs.writeFile(path.join(outputDir, 'LEGAL_DELIVERY_TOUR_SUMMARY.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  await tour.close();
} catch (error) {
  console.error(error);
  if (tour) await tour.close();
  throw error;
}
