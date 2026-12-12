import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import { launchPackagedTour, sleep, tourCheck, clickText, setNativeValue, selectProfessionalPack } from './tour-helpers.mjs';

const outputDir = process.env.MYAGENT_PACK_UPDATE_TOUR_OUTPUT || path.join(os.homedir(), 'Downloads', 'MyAgent-LegalPack-Update-Tour');
await fs.mkdir(outputDir, { recursive: true });
const { privateKey, publicKey } = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const manifestBundleDir = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-pack-manifest-'));
await build({ entryPoints: [path.join(process.cwd(), 'src/features/rolePacks/builtins/lawyerCn.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: path.join(manifestBundleDir, 'lawyer.cjs'), logLevel: 'silent' });
const { LAWYER_CN_ROLE_PACK } = createRequire(import.meta.url)(path.join(manifestBundleDir, 'lawyer.cjs'));
await fs.rm(manifestBundleDir, { recursive: true, force: true });
function normalize(value) {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, normalize(item)]));
  return value;
}
const resources = [];
for (const relative of ['legal-forms/sale-contract/complaint-template.docx', 'legal-case-law/seed-v1.json']) {
  const bytes = await fs.readFile(path.join(process.cwd(), 'resources', relative));
  resources.push({ path: relative, sha256: createHash('sha256').update(bytes).digest('hex'), contentBase64: bytes.toString('base64') });
}
const bundle = {
  schemaVersion: 1, packId: 'lawyer-cn', version: '1.8.1', apiVersion: '1.0.0',
  manifest: { ...LAWYER_CN_ROLE_PACK, version: '1.8.1' }, resources,
  signature: { algorithm: 'Ed25519', keyId: 'myagent-license-2026', value: '' },
};
const { signature, ...payload } = bundle;
bundle.signature.value = sign(null, Buffer.from(JSON.stringify(normalize(payload))), privateKey).toString('base64');
const server = http.createServer((request, response) => {
  if (request.url !== '/bundle.json') { response.writeHead(404); response.end(); return; }
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(bundle));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const updateUrl = `http://127.0.0.1:${server.address().port}/bundle.json`;
const contractPath = path.join(outputDir, '设备采购合同.docx');
await fs.writeFile(contractPath, await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun({ text: '设备采购合同', font: 'SimSun', size: 24 })] }), ...['买方：远山制造有限公司', '卖方：华辰设备有限公司', '签订日期：2026年3月1日', '标的物：X-200设备2套', '合同总价：100000元', '付款方式：验收后支付', '交付方式：卖方安装调试', '验收方式：性能测试后验收', '质量异议：发现后15日内提出', '违约责任：卖方承担实际损失', '争议解决与管辖：依法向有管辖权的人民法院起诉'].map((line) => new Paragraph({ children: [new TextRun({ text: line, font: 'SimSun', size: 24 })] }))] }] })));

const results = [];
let tour;
try {
  tour = await launchPackagedTour({ outputDir, port: 9298, extraEnv: { MYAGENT_LEGAL_PACK_UPDATE_URL: updateUrl, MYAGENT_LEGAL_PACK_PUBLIC_KEY: publicKey } });
  const { evaluate, screenshot, send } = tour;
  const check = (name, value, detail) => tourCheck(results, name, value, detail);
  for (let index = 0; index < 120 && !await evaluate(`!!document.querySelector('[data-testid="app-titlebar-actions"]')`); index += 1) await sleep(200);
  await clickText(evaluate, '跳过');
  let activeVersion = '';
  for (let index = 0; index < 80; index += 1) {
    const packs = await evaluate(`window.electron.rolePacksList()`);
    activeVersion = packs.find((pack) => pack.id === 'lawyer-cn')?.activeVersion ?? '';
    if (activeVersion === '1.8.1') break;
    await sleep(250);
  }
  check('启动后无需操作即完成签名包静默更新', activeVersion === '1.8.1', activeVersion);
  check('旧版本仍可回滚且未删除', (await evaluate(`window.electron.rolePacksListVersions({id:'lawyer-cn'})`)).some((version) => version.version === '1.6.0'));
  check('重复检查不会覆盖或重复安装', (await evaluate(`window.electron.legalPackUpdate()`)).updated === false);
  await screenshot('01-silent-update');

  await evaluate(`document.querySelector('button[aria-label="新对话"]')?.click();true`);
  await sleep(250);
  await selectProfessionalPack(evaluate, 'lawyer-cn');
  const dom = await send('DOM.getDocument', { depth: 1 });
  const input = await send('DOM.querySelector', { nodeId: dom.root.nodeId, selector: 'input[type="file"]' });
  await send('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [contractPath] });
  await setNativeValue(evaluate, 'textarea', '请生成律师工作包');
  await clickText(evaluate, '发送');
  let task;
  for (let index = 0; index < 400; index += 1) {
    const snapshot = await evaluate(`window.electron.runtimeGetState()`);
    task = snapshot.tasks.filter((item) => item.kind === 'legal-intake').at(-1);
    if (task && ['completed', 'failed'].includes(task.status)) break;
    await sleep(300);
  }
  check('更新后资源继续生成真实文书', task?.status === 'completed' && task.result.artifacts.length === 7, task?.error || task?.status);
  const summary = { ok: true, outputDir, activeVersion, results };
  await fs.writeFile(path.join(outputDir, 'PACK_UPDATE_TOUR_SUMMARY.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  tour.detach();
} catch (error) {
  console.error(error);
  if (tour) await tour.close();
  throw error;
} finally {
  await new Promise((resolve) => server.close(resolve));
}
