import { ipcMain } from 'electron';
import type { KnowledgeEmbedConfig, KnowledgeSource, ModelConfig } from '../../src/types';
import { searchIndex } from '../utils/vectorIndexPersistence';
import { buildInvestigationQueries, buildFallbackInvestigationReport, normalizeInvestigationReport } from '../../src/features/investigation/report';
import { executeModelRequest } from './modelExecution';
import { callModelRequest } from './model';

function mergeSources(results: KnowledgeSource[][]): KnowledgeSource[] {
  const merged = new Map<string, KnowledgeSource>();
  for (const sources of results) {
    for (const source of sources) {
      if (merged.has(source.id)) continue;
      merged.set(source.id, { ...source, ref: `K${merged.size + 1}` });
    }
  }
  return [...merged.values()];
}

ipcMain.handle('investigation:run', async (_event, arg: { goal: string; root: string; embed: KnowledgeEmbedConfig; model?: ModelConfig }) => {
  const goal = String(arg?.goal || '').trim();
  if (!goal) return { ok: false as const, error: '请输入调查目标' };
  const queries = buildInvestigationQueries(goal);
  const warnings: string[] = [];
  const sourceGroups: KnowledgeSource[][] = [];
  for (const query of queries) {
    try {
      const result = await searchIndex({ root: arg.root, query, topK: 5, maxChars: 4500, embed: arg.embed });
      if (!result.ok) {
        warnings.push(result.error || `检索失败：${query}`);
        continue;
      }
      if (result.hits?.length) sourceGroups.push(result.hits);
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : String(error));
    }
  }
  const sources = mergeSources(sourceGroups);
  if (!sources.length) {
    const error = warnings[0] || '当前资料目录没有可用索引或没有检索到相关原文';
    return { ok: false as const, error };
  }
  try {
    if (!arg.model) return { ok: true as const, report: buildFallbackInvestigationReport(goal, sources), warnings };
    const sourceText = sources.map((source) => `[${source.ref}] 《${source.path}》\n${source.text.slice(0, 2200)}`).join('\n---\n');
    const prompt = `你是证据调查员。只根据给定原文回答，禁止创造来源编号。把调查目标拆成问题，标出已回答/部分回答/未覆盖、事实支持/冲突和未覆盖问题。只返回 JSON：{"questions":[{"id":"q1","question":"问题","query":"检索词","status":"answered|partial|uncovered","facts":[{"text":"事实","sourceRef":"K1","support":"support|contradict|context","excerpt":"原文"}]}]}\n调查目标：${goal}\n建议检索词：${queries.join('、')}\n\n${sourceText}`;
    const response = await executeModelRequest(callModelRequest, [{ id: `investigation-${Date.now()}`, role: 'user', content: prompt, timestamp: Date.now(), model: '' }], arg.model, { kind: 'agent', requestId: `investigation-${Date.now()}` });
    try {
      return { ok: true as const, report: normalizeInvestigationReport(goal, response.content, sources), warnings };
    } catch {
      return { ok: true as const, report: buildFallbackInvestigationReport(goal, sources), warnings: [...warnings, '模型结构化结果无法解析，已改为本地事实矩阵'] };
    }
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error), warnings };
  }
});
