import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPackagedTour, sleep, tourCheck, selectProfessionalPack, clickText } from './tour-helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK_IDS = [
  'finance-cn', 'ip-cn', 'lawyer-cn', 'tax-cn', 'bid-cn', 'construction-cost-cn',
  'hr-payroll-cn', 'insurance-claims-cn', 'compliance-cn', 'audit-assurance-cn',
  'forensic-accounting-cn', 'customs-trade-cn',
];

async function catalogRelease(packId) {
  const catalog = JSON.parse(await fs.readFile(path.join(ROOT, 'release-packs', 'catalog.json'), 'utf8'));
  const entry = catalog.packs.find((candidate) => candidate.packId === packId);
  if (!entry?.latest?.version || !entry.latest.releaseId || !/^[a-f0-9]{64}$/.test(entry.archiveSha256 ?? '') || !Number.isSafeInteger(entry.archiveBytes)) {
    throw new Error(`catalog 缺少 ${packId} 的 latest、releaseId 或归档哈希`);
  }
  return entry;
}

export async function runOfflineProfessionalPackImportTour({ packIds = ['lawyer-cn'], outputDir } = {}) {
  const results = [];
  const destination = outputDir ?? path.join(ROOT, 'release', 'offline-import-tour');
  await fs.mkdir(destination, { recursive: true });
  for (const packId of packIds) {
    const release = await catalogRelease(packId);
    const filePath = path.join(ROOT, 'release-packs', packId, `${release.latest.version}.myagentpack`);
    const bytes = await fs.readFile(filePath);
    const archiveSha256 = createHash('sha256').update(bytes).digest('hex');
    tourCheck(results, `${packId} 离线文件精确匹配 catalog latest、releaseId 与 SHA-256`, archiveSha256 === release.archiveSha256 && bytes.length === release.archiveBytes, {
      version: release.latest.version, releaseId: release.latest.releaseId, archiveSha256, expectedSha256: release.archiveSha256, bytes: bytes.length,
    });
    const stat = { size: bytes.length };
    let tour;
    try {
      tour = await launchPackagedTour({
        outputDir: destination,
        port: 9299,
        extraEnv: { MYAGENT_PACK_TEST_IMPORT_FILE: filePath, MYAGENT_PACK_TEST_IMPORT_CONFIRM: '1' },
      });
      const { evaluate } = tour;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await evaluate(`!!document.querySelector('[data-testid="app-titlebar-actions"]')`)) break;
        await sleep(150);
      }
      await clickText(evaluate, '跳过');
      await sleep(150);
      await evaluate(`document.querySelector('button[aria-label="关闭"]')?.click();document.querySelector('button[aria-label="新对话"]')?.click();true`);
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await evaluate(`!!document.querySelector('button[aria-label="对话角色包"]')`)) break;
        await sleep(100);
      }
      const currentRoleBefore = await evaluate(`document.querySelector('button[aria-label="对话角色包"]')?.title ?? ''`);
      await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'entitlement'}}));true`);
      let importButtonReady = false;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        importButtonReady = await evaluate(`[...document.querySelectorAll('button')].some(button=>button.innerText.trim()==='安装本地职业包')`);
        if (importButtonReady) break;
        await sleep(100);
      }
      tourCheck(results, `${packId} 真实本地安装按钮可用`, importButtonReady);
      await clickText(evaluate, '安装本地职业包');
      let importState;
      for (let attempt = 0; attempt < 200; attempt += 1) {
        importState = await evaluate(`(()=>{const card=document.querySelector('[data-testid="pack-catalog-${packId}"]');const center=document.querySelector('[data-testid="pack-catalog-center"]');return {card:card?.getAttribute('data-status'),text:center?.innerText??'',cards:document.querySelectorAll('[data-testid="pack-catalog-${packId}"]').length}})()`);
        if (importState?.card === 'installed' && importState.text.includes('职业包已安装')) break;
        await sleep(100);
      }
      tourCheck(results, `${packId} 点击真实按钮导入签名文件并显示成功提示`, importState?.card === 'installed'
        && importState.text.includes('职业包已安装') && stat.size > 0, importState);
      tourCheck(results, `${packId} 在同一设置页只显示一张管理卡`, importState?.cards === 1, importState?.cards);
      const roles = await evaluate(`window.electron.rolePacksList().then(items=>items.map(item=>item.id))`);
      tourCheck(results, `${packId} 导入后出现在本机角色列表`, roles.includes(packId), roles);
      const currentRoleAfter = await evaluate(`document.querySelector('button[aria-label="对话角色包"]')?.title ?? ''`);
      tourCheck(results, `${packId} 安装不会自动切换当前对话角色`, currentRoleAfter === currentRoleBefore, { currentRoleBefore, currentRoleAfter });
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await evaluate(`(()=>{const checkbox=document.querySelector('[data-testid="pack-catalog-${packId}"] input[type="checkbox"]');return Boolean(checkbox&&!checkbox.disabled)})()`)) break;
        await sleep(100);
      }
      await evaluate(`(()=>{const checkbox=document.querySelector('[data-testid="pack-catalog-${packId}"] input[type="checkbox"]');if(checkbox&&!checkbox.checked)checkbox.click();return true})()`);
      await sleep(150);
      await evaluate(`document.querySelector('[data-gesture-drawer="settings"] button[aria-label="关闭"]')?.click();true`);
      const selected = await selectProfessionalPack(evaluate, packId);
      const selectionDetail = selected ? { packId, selected } : await evaluate(`(async()=>{const option=document.querySelector('[data-testid="role-option-${packId}"]');return {packId:${JSON.stringify(packId)},selected:false,option:option?{text:option.innerText,title:option.title,disabled:option.disabled}:null,entitlement:await window.electron.entitlementGet(${JSON.stringify(packId)}),lawyerPreference:window.electron.persistGetSync('lawyer-preference-storage'),professionalPreference:window.electron.persistGetSync('professional-preference-storage'),body:document.body.innerText.slice(-3000)}})()`);
      tourCheck(results, `${packId} 本地导入后可在对话中实际选择`, selected, selectionDetail);
      results.push({ packId, filePath, bytes: stat.size, version: release.latest.version, releaseId: release.latest.releaseId, sha256: archiveSha256, ok: true });
    } finally {
      if (tour) await tour.close();
    }
  }
  const summary = { ok: true, selectedPacks: packIds, results };
  await fs.writeFile(path.join(destination, 'OFFLINE_IMPORT_TOUR.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === pathToFileURL(fileURLToPath(import.meta.url)).href;
if (isMain) {
  const all = process.argv.includes('--all');
  const selected = all ? PACK_IDS : process.argv.slice(2).filter((value) => !value.startsWith('--'));
  await runOfflineProfessionalPackImportTour({ packIds: selected.length ? selected : ['lawyer-cn'] });
}
