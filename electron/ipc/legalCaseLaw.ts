import { app, ipcMain } from 'electron';
import path from 'node:path';
import type { LegalMatterContext } from '../../src/features/legalIntake/types';
import type { CaseLawIndex } from '../../src/features/legalCaseLaw/types';
import { buildCaseResearchProfile } from '../../src/features/legalCaseLaw/caseProfile';
import { searchCaseLaw } from '../../src/features/legalCaseLaw/ranker';
import { loadCaseLawIndex, saveCaseLawIndex } from '../../src/features/legalCaseLaw/indexStore';
import { captureOfficialCase, mergeRefreshedIndex } from '../../src/features/legalCaseLaw/officialSources';
import { ResearchBrowserSession } from './researchBrowser';
import { assertEntitlementEnabled } from './entitlement';
import { legalPackResource } from './legalPackUpdates';

function paths() {
  return {
    index: path.join(app.getPath('userData'), 'MyAgent', 'CaseLaw', 'index-v1.json'),
    seed: app.isPackaged ? path.join(process.resourcesPath, 'legal-case-law', 'seed-v1.json') : path.join(process.cwd(), 'resources', 'legal-case-law', 'seed-v1.json'),
  };
}

async function currentSeedPath(): Promise<string> {
  return (await legalPackResource('legal-case-law/seed-v1.json')) ?? paths().seed;
}

export async function searchCaseLawWithIndex(matter: LegalMatterContext) {
  const profile = buildCaseResearchProfile(matter);
  try {
    const { index, warnings } = await loadCaseLawIndex(paths().index, await currentSeedPath());
    const result = searchCaseLaw(profile, index.cases, index.libraryVersion, Date.now(), matter);
    result.warnings.unshift(...warnings, '案例库为版本化索引，不代表已穷尽所有案例或所有法院裁判。');
    return result;
  } catch (error) {
    return {
      profile, libraryVersion: 'unavailable', searchedAt: Date.now(), guidingCases: [], extendedCases: [], excluded: [], argumentMatrix: [],
      warnings: [`案例库当前不可用，未完成类案检索：${error instanceof Error ? error.message : String(error)}`],
    };
  }
}

export async function refreshCaseLawIndex(): Promise<{ ok: boolean; index?: CaseLawIndex; warnings: string[]; error?: string }> {
  await assertEntitlementEnabled('legal.case-law');
  const warnings: string[] = [];
  try {
    const { index, warnings: loadWarnings } = await loadCaseLawIndex(paths().index, await currentSeedPath());
    warnings.push(...loadWarnings);
    if (index.cases.length > 30) throw new Error('单次官方更新最多处理 30 个案例，请分批更新');
    const session = new ResearchBrowserSession(path.join(app.getPath('userData'), 'MyAgent', 'CaseLaw', 'captures'));
    const refreshed = [];
    const controller = new AbortController();
    try {
      for (const item of index.cases) refreshed.push(await captureOfficialCase(session, item, controller.signal));
    } finally { await session.close(); }
    const merged = mergeRefreshedIndex(index, refreshed, new Date().toISOString().slice(0, 10), Date.now());
    await saveCaseLawIndex(paths().index, merged.index);
    return { ok: true, index: merged.index, warnings: [...warnings, ...merged.warnings] };
  } catch (error) {
    return { ok: false, warnings, error: error instanceof Error ? error.message : String(error) };
  }
}

ipcMain.handle('legal-case-law:search', async (_event, input: { matter: LegalMatterContext }) => {
  await assertEntitlementEnabled('legal.case-law');
  try { return { ok: true as const, result: await searchCaseLawWithIndex(input.matter) }; }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});

ipcMain.handle('legal-case-law:refresh', async () => refreshCaseLawIndex());
