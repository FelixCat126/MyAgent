import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ExcelJS from 'exceljs';
import { launchPackagedTour, sleep, tourCheck, selectProfessionalPack, clickText, setNativeValue } from './tour-helpers.mjs';
import { runInput, tableDefinitions } from './professional-pack-tour-audit-assurance-cn.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK_ID = 'audit-assurance-cn';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function currentRelease() {
  const catalog = JSON.parse(await fs.readFile(path.join(ROOT, 'release-packs', 'catalog.json'), 'utf8'));
  const entry = catalog.packs.find((candidate) => candidate.packId === PACK_ID);
  if (!entry?.latest?.version) throw new Error(`${PACK_ID} 缺少最新签名版本`);
  return { version: entry.latest.version, filePath: path.join(ROOT, 'release-packs', PACK_ID, `${entry.latest.version}.myagentpack`) };
}

async function installSignedPack(evaluate, release) {
  await clickText(evaluate, '跳过');
  await sleep(150);
  await evaluate(`document.querySelector('button[aria-label="关闭"]')?.click();document.querySelector('button[aria-label="新对话"]')?.click();true`);
  await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'entitlement'}}));true`);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const ready = await evaluate(`[...document.querySelectorAll('button')].some(button=>button.innerText.trim()==='安装本地职业包')`);
    if (ready) break;
    await sleep(100);
  }
  await clickText(evaluate, '安装本地职业包');
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const state = await evaluate(`document.querySelector('[data-testid="pack-catalog-${PACK_ID}"]')?.getAttribute('data-status')`);
    if (state === 'installed') return;
    await sleep(100);
  }
  throw new Error(`未能安装 ${release.version}`);
}

export async function runProfessionalPackDraftTour({ outputDir = path.join(ROOT, 'artifacts', 'tours', 'professional-encrypted-draft') } = {}) {
  const results = [];
  await fs.mkdir(outputDir, { recursive: true });
  const release = await currentRelease();
  let tour;
  try {
    tour = await launchPackagedTour({
      outputDir,
      port: 9303,
      extraEnv: { MYAGENT_PACK_TEST_IMPORT_FILE: release.filePath, MYAGENT_PACK_TEST_IMPORT_CONFIRM: '1' },
      prepareDocuments: async (documentsDir) => {
        const sourcePath = path.join(documentsDir, 'audit-encrypted-draft-source.xlsx');
        const workbook = new ExcelJS.Workbook();
        for (const definition of tableDefinitions) workbook.addWorksheet(definition.sheet).addRows([definition.fields, ...definition.rows]);
        await workbook.xlsx.writeFile(sourcePath);
        return {
          MYAGENT_PROFESSIONAL_PACK_TEST_SOURCES: JSON.stringify([sourcePath]),
          MYAGENT_PROFESSIONAL_PACK_TEST_SOURCES_BY_PACK: JSON.stringify({ [PACK_ID]: [sourcePath] }),
          MYAGENT_PROFESSIONAL_PACK_TEST_SINGLE_SOURCES_BY_CONTROL: JSON.stringify({ [`${PACK_ID}:authorized-sources`]: sourcePath }),
        };
      },
    });
    const { evaluate, dataDir, documentsDir } = tour;
    await installSignedPack(evaluate, release);
    tourCheck(results, '签名审计包安装成功', true, release);
    tourCheck(results, '审计包可在对话中实际选择', await selectProfessionalPack(evaluate, PACK_ID));
    const openWorkspace = async () => {
      await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'signed-pack',packId:${JSON.stringify(PACK_ID)}}}));true`);
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await evaluate(`!!document.querySelector('[data-testid="declarative-pack-workspace"]')`)) return;
        await sleep(100);
      }
      throw new Error('职业包工作区未打开');
    };
    await openWorkspace();
    const sourcePath = path.join(documentsDir, 'audit-encrypted-draft-source.xlsx');
    const input = runInput(sourcePath);
    const blurJson = (selector) => evaluate(`(()=>{const control=document.querySelector(${JSON.stringify(selector)});control?.dispatchEvent(new FocusEvent('blur',{bubbles:false}));control?.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));return true})()`);
    await setNativeValue(evaluate, '[data-control-id="audit-json"]', JSON.stringify(input.audit));
    await blurJson('[data-control-id="audit-json"]');
    await setNativeValue(evaluate, '[data-control-id="source-mappings"]', JSON.stringify(input.sources));
    await blurJson('[data-control-id="source-mappings"]');
    await clickText(evaluate, '选择授权审计表格');
    await setNativeValue(evaluate, '[data-control-id="audit-json"]', '{"incomplete":');
    await sleep(600);
    const beforeCloseTasks = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.length)`);
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
    await sleep(500);
    const draftPath = path.join(dataDir, 'MyAgent', 'Packs', 'encrypted-drafts.json');
    const encrypted = await fs.readFile(draftPath, 'utf8');
    tourCheck(results, '关闭弹窗后草稿密文存在且不含原文或路径', !encrypted.includes('incomplete') && !encrypted.includes('audit-encrypted-draft-source') && !encrypted.includes('AUDIT-TOUR-CLIENT-SECRET'), { draftPath });
    await openWorkspace();
    const restored = await evaluate(`(()=>{const audit=document.querySelector('[data-control-id="audit-json"]');const sources=document.querySelector('[data-control-id="source-mappings"]');return {audit:audit?.value??'',sources:sources?.value??'',notice:document.querySelector('[data-testid="professional-pack-workspace-host"]')?.innerText??''}})()`);
    tourCheck(results, '重开恢复未解析 JSON 原文和来源描述', restored.audit === '{"incomplete":' && restored.sources.length > 100, restored);
    tourCheck(results, '恢复后提示重新选择来源授权', restored.notice.includes('新选择的来源需重新选择授权'), restored.notice.slice(-800));
    const afterRestoreTasks = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.length)`);
    tourCheck(results, '恢复过程不创建任务或自动执行', afterRestoreTasks === beforeCloseTasks, { beforeCloseTasks, afterRestoreTasks });
    const activeOrigin = await evaluate(`window.electron.professionalPackActive(${JSON.stringify(PACK_ID)}).then(details=>details?.origin)`);
    const wrongOrigin = await evaluate(`(async()=>{try{await window.electron.professionalPackDraftGet({packId:${JSON.stringify(PACK_ID)},origin:${JSON.stringify({ ...activeOrigin, releaseDigest: '0'.repeat(64) })},taskScope:'new',viewId:'audit-input'});return 'accepted'}catch(error){return String(error?.message??error)}})()`);
    tourCheck(results, '错误 origin 不能恢复执行入口', !wrongOrigin.includes('accepted') && /不匹配|失败|不存在|不能恢复|不一致/.test(wrongOrigin), wrongOrigin);
    await setNativeValue(evaluate, '[data-control-id="audit-json"]', JSON.stringify(input.audit));
    await blurJson('[data-control-id="audit-json"]');
    await clickText(evaluate, '选择授权审计表格');
    for (let attempt = 0; attempt < 150; attempt += 1) {
      const settled = await evaluate(`(()=>{const section=document.querySelector('section[aria-label="授权审计表格"]');const button=[...section?.querySelectorAll('button')??[]].find(item=>item.innerText.trim()==='选择授权审计表格');return section?.innerText.includes('audit-encrypted-draft-source.xlsx') && Boolean(button&&!button.disabled)})()`);
      if (settled) break;
      await sleep(100);
    }
    const preflightClicked = await clickText(evaluate, '真实内容预检（不生成 checkpoint、报告或成果）');
    if (!preflightClicked) throw new Error('未找到可用的真实内容预检按钮');
    let preflight;
    for (let attempt = 0; attempt < 300; attempt += 1) {
      preflight = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.filter(t=>t.kind==='professional-pack'&&t.origin?.packId===${JSON.stringify(PACK_ID)}).sort((a,b)=>b.createdAt-a.createdAt)[0])`);
      if (preflight?.status === 'completed') break;
      if (preflight?.status === 'failed') throw new Error(preflight.error || '草稿修正后预检失败');
      await sleep(100);
    }
    tourCheck(results, '修正 JSON 并重新选择来源后预检完成', preflight?.status === 'completed', {
      status: preflight?.status,
      error: preflight?.error,
      diagnostic: preflight ? undefined : await evaluate(`document.querySelector('[data-testid="professional-pack-workspace-host"]')?.innerText?.slice(-3000) ?? ''`),
    });
    let cleared;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      cleared = await evaluate(`window.electron.professionalPackDraftGet({packId:${JSON.stringify(PACK_ID)},origin:${JSON.stringify(activeOrigin)},taskScope:'new',viewId:'audit-input'})`);
      if (cleared === undefined) break;
      await sleep(100);
    }
    tourCheck(results, '接受任务后精确清除对应草稿', cleared === undefined, { cleared: cleared ?? null });
    const summary = { ok: true, results };
    await fs.writeFile(path.join(outputDir, 'PROFESSIONAL_PACK_DRAFT_TOUR.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
    return summary;
  } finally {
    if (tour) await tour.close();
  }
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === pathToFileURL(fileURLToPath(import.meta.url)).href;
if (isMain) await runProfessionalPackDraftTour();
