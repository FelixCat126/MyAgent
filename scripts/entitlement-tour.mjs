import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, sign } from 'node:crypto';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import { launchPackagedTour, sleep, tourCheck, clickText, setNativeValue, selectProfessionalPack } from './tour-helpers.mjs';

const outputDir = process.env.MYAGENT_ENTITLEMENT_TOUR_OUTPUT || path.join(os.homedir(), 'Downloads', 'MyAgent-Entitlement-v1.6-Tour');
await fs.mkdir(outputDir, { recursive: true });
const { privateKey, publicKey } = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const contractPath = path.join(outputDir, '设备采购合同.docx');
const lines = ['设备采购合同', '买方：远山制造有限公司', '买方统一社会信用代码：91640000MA76TEST01', '买方地址：宁夏银川市金凤区工业园1号', '卖方：华辰设备有限公司', '卖方统一社会信用代码：91320000MA27TEST02', '卖方地址：山东省济南市高新区科创路8号', '签订日期：2026年3月1日', '标的物：X-200连续运行环保处理设备2套', '合同总价：100000元', '付款方式：合同签订后支付预付款，验收合格后支付验收款。', '交付方式：卖方应于2026年3月20日前运送至买方工厂并安装调试。', '验收方式：设备应进行连续运行性能测试并出具双方签署的验收记录。', '质量异议：设备不符合额定功率或连续运行技术标准时，买方应在发现后15日内提出质量异议。', '违约责任：卖方交付设备不符合约定的，应承担维修、更换、减价或赔偿实际损失等违约责任。', '争议解决与管辖：双方因合同发生争议，应依法向有管辖权的人民法院起诉。'];
await fs.writeFile(contractPath, await Packer.toBuffer(new Document({ sections: [{ children: lines.map((line, index) => new Paragraph({ children: [new TextRun({ text: line, font: 'SimSun', size: 24, bold: index === 0 })] })) }] })));

function normalize(value) {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, normalize(item)]));
  return value;
}
function license(deviceId, status, plan = 'yearly') {
  const expired = status === 'expired';
  const document = {
    schemaVersion: 1, licenseId: `tour-${status}-${plan}`, product: 'myagent', customerId: 'tour-customer', deviceId,
    entitlements: [{ code: 'lawyer-cn', plan, status, validFrom: '2026-01-01T00:00:00Z', ...(expired ? { expiresAt: '2026-02-01T00:00:00Z', offlineGraceUntil: '2026-02-07T00:00:00Z' } : { expiresAt: '2027-12-31T23:59:59Z', offlineGraceUntil: '2028-01-07T23:59:59Z' }), features: ['lawyer-cn', 'legal.intake', 'legal.pleading', 'legal.case-law', 'legal.pro'] }],
    issuedAt: '2026-01-01T00:00:00Z', serverTime: '2026-01-01T00:00:00Z', nonce: `tour-${status}-${plan}`,
    signature: { algorithm: 'Ed25519', keyId: 'myagent-license-2026', value: '' },
  };
  const { signature, ...payload } = document;
  document.signature.value = sign(null, Buffer.from(JSON.stringify(normalize(payload))), privateKey).toString('base64');
  return document;
}

const results = [];
let tour;
try {
  tour = await launchPackagedTour({ outputDir, port: 9296, extraEnv: { MYAGENT_ENTITLEMENT_MODE: 'subscription', MYAGENT_ENTITLEMENT_PUBLIC_KEY: publicKey, MYAGENT_ENTITLEMENT_SERVICE_URL: 'https://license.example.com' } });
  const { evaluate, screenshot, send } = tour;
  const check = (name, value, detail) => tourCheck(results, name, value, detail);
  for (let index = 0; index < 120 && !await evaluate(`!!document.querySelector('[data-testid="app-titlebar-actions"]')`); index += 1) await sleep(200);
  await clickText(evaluate, '跳过');
  await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'entitlement'}}));true`);
  for (let index = 0; index < 100 && !await evaluate(`!!document.querySelector('[data-testid="entitlement-center"]')`); index += 1) await sleep(150);
  check('未激活时律师包锁定但通用基础版可用', await evaluate(`document.querySelector('[data-testid="lawyer-entitlement-status"]').innerText.includes('尚未激活') && document.body.innerText.includes('通用基础版')`));
  await screenshot('01-subscription-missing');
  await evaluate(`document.querySelector('button[aria-label="新对话"]')?.click();true`);
  await sleep(200);
  await evaluate(`document.querySelector('[data-gesture-drawer="settings"] button[aria-label="关闭"]')?.click();true`);
  await sleep(400);
  await evaluate(`document.querySelector('button[aria-label="对话角色包"]')?.click();true`);
  for (let index = 0; index < 50 && !await evaluate(`!!document.querySelector('[data-testid="role-option-lawyer-cn"]')`); index += 1) await sleep(100);
  check('未订阅职业卡在对话选择中禁用', await evaluate(`document.querySelector('[data-testid="role-option-lawyer-cn"]')?.disabled === true && document.querySelector('[data-testid="role-option-researcher"]')?.disabled === false`));
  await screenshot('01b-role-selector-locked');
  await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'entitlement'}}));true`);
  await sleep(200);
  await clickText(evaluate, '导入许可证');

  const deviceId = await evaluate(`window.electron.entitlementDeviceId()`);
  await setNativeValue(evaluate, 'textarea[aria-label="许可证或激活码"]', JSON.stringify(license(deviceId, 'expired', 'monthly')));
  await clickText(evaluate, '验证并启用');
  await sleep(250);
  check('过期许可证不会激活律师包', (await evaluate(`window.electron.entitlementGet('lawyer-cn')`)).status === 'expired');
  await setNativeValue(evaluate, 'textarea[aria-label="许可证或激活码"]', JSON.stringify(license(deviceId, 'active', 'yearly')));
  await clickText(evaluate, '验证并启用');
  await sleep(300);
  check('有效签名许可证激活律师包', (await evaluate(`window.electron.entitlementGet('lawyer-cn')`)).active === true);
  check('有效授权允许挂载律师角色', (await evaluate(`window.electron.entitlementAuthorizeRolePack('lawyer-cn')`)).ok === true);
  await clickText(evaluate, '收起许可证');
  await screenshot('02-subscription-active');

  await evaluate(`document.querySelector('button[aria-label="新对话"]')?.click();document.querySelector('[data-gesture-drawer="settings"] button[aria-label="关闭"]')?.click();true`);
  await sleep(400);
  check('激活只开放可选而不替对话选择', await evaluate(`document.querySelector('button[aria-label="对话角色包"]')?.innerText.includes('通用') && !document.querySelector('[data-testid="lawyer-entitlement-badge"]')`));
  await selectProfessionalPack(evaluate, 'lawyer-cn');
  await evaluate(`document.querySelector('button[aria-label="对话角色包"]')?.click();true`);
  await sleep(150);
  await screenshot('02b-role-selector-active');
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
  const dom = await send('DOM.getDocument', { depth: 1 });
  const input = await send('DOM.querySelector', { nodeId: dom.root.nodeId, selector: 'input[type="file"]' });
  await send('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [contractPath] });
  await setNativeValue(evaluate, 'textarea', '请整理合同并生成律师工作包');
  await clickText(evaluate, '发送');
  let task;
  for (let index = 0; index < 400; index += 1) {
    const snapshot = await evaluate(`window.electron.runtimeGetState()`);
    task = snapshot.tasks.filter((item) => item.kind === 'professional-pack' && item.origin?.packId === 'lawyer-cn').at(-1);
    if (task && ['completed', 'failed'].includes(task.status)) break;
    await sleep(300);
  }
  const taskArtifacts = task?.result?.outputs?.completed?.artifacts ?? [];
  check('订阅有效期内律师工作流真实执行', task?.status === 'completed' && taskArtifacts.length === 7, task?.error || task?.status);
  const pleadingArtifact = taskArtifacts.find((file) => file.name.includes('起诉状'));
  check('律师签名任务成果包含起诉状', Boolean(pleadingArtifact?.path), taskArtifacts.map((file) => file.name));
  const artifactPath = pleadingArtifact.path;
  await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'signed-pack',packId:'lawyer-cn'}}));true`);
  for (let index = 0; index < 100 && !await evaluate(`document.querySelector('[data-testid="professional-task-workspace-dialog"]')?.innerText.includes('lawyer-cn') && document.querySelector('[data-testid="professional-pack-workspace-host"]')?.innerText.includes('已验证版本')`); index += 1) await sleep(150);
  check('签名职业任务工作区承接律师任务', await evaluate(`document.querySelector('[data-testid="professional-task-workspace-dialog"]')?.innerText.includes('lawyer-cn') && document.querySelector('[data-testid="professional-pack-workspace-host"]')?.innerText.includes('已验证版本')`));
  await clickText(evaluate, '成果与交付');
  await sleep(200);
  await screenshot('03-lawyer-professional-result');
  await evaluate(`document.querySelector('[data-testid="professional-task-workspace-dialog"] button[aria-label="关闭"]')?.click();true`);
  await sleep(200);

  const expiredActivation = await evaluate(`window.electron.entitlementActivate(${JSON.stringify(license(deviceId, 'expired', 'monthly'))})`);
  check('到期后律师授权立即失效', expiredActivation.active === false);
  const denied = await evaluate(`window.electron.legalIntakeRun({sessionId:'expired-session',userMessageId:'expired-message',text:'',files:[],urls:[]})`);
  check('到期后新法律任务被拒绝', denied.ok === false && denied.error.includes('律师包未授权'), denied);
  const proDenied = await evaluate(`(async()=>{try{await window.electron.legalProAnalyze({issues:[],evidence:[]});return {unexpected:true}}catch(error){return{error:String(error)}}})()`);
  check('到期后专业 IPC 同样拒绝', proDenied.error?.includes('律师包未授权'), proDenied);
  const configDenied = await evaluate(`window.electron.rolePacksTest({id:'lawyer-cn'})`);
  check('到期后职业包配置同样拒绝', configDenied.ok === false && configDenied.error?.includes('律师包未授权'), configDenied);
  check('历史起诉状和通用基础版仍可访问', (await fs.stat(artifactPath)).size > 5000 && (await evaluate(`window.electron.entitlementGet('base')`)).active === true && await evaluate(`document.body.innerText.includes('买卖合同纠纷要素式起诉状.docx')`));
  await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'entitlement'}}));true`);
  await sleep(200);
  await screenshot('04-subscription-expired-history-preserved');

  const renewed = await evaluate(`window.electron.entitlementActivate(${JSON.stringify(license(deviceId, 'active', 'yearly'))})`);
  check('续费后无需重装即可恢复律师授权', renewed.active === true && (await evaluate(`window.electron.entitlementAuthorizeRolePack('lawyer-cn')`)).ok === true);
  const summary = { ok: true, outputDir, artifactPath, results };
  await fs.writeFile(path.join(outputDir, 'ENTITLEMENT_TOUR_SUMMARY.json'), JSON.stringify(summary, null, 2));
  await fs.writeFile(path.join(outputDir, 'ENTITLEMENT_TOUR_SUMMARY.md'), ['# 律师增强订阅生命周期验收', '', `- 历史起诉状：${artifactPath}`, ...results.map((item) => `- ${item.ok ? '✅' : '❌'} ${item.name}`)].join('\n'));
  console.log(JSON.stringify(summary, null, 2));
  tour.detach();
} catch (error) {
  console.error(error);
  if (tour) await tour.close();
  throw error;
}
