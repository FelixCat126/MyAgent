import { ipcMain, shell } from 'electron';
import { resolveKnowledgeSourcePath } from '../utils/knowledgeSourceAccess';
import { locateKnowledgeSource } from '../utils/knowledgeSourceLocator';
import path from 'path';
import { expandUserPath } from '../utils/expandUserPath';
import {
  performFullKnowledgeIndex,
  performIncrementalKnowledgeIndex,
  type KnowledgeEmbedPayload,
} from '../utils/knowledgeIndexOperations';
import { readVectorIndex, searchIndex } from '../utils/vectorIndexPersistence';
import { emitAgentEvent } from '../workbench-runtime/eventBus';

function emitKnowledgeUpdated(root: string, fileCount: number, chunkCount: number): void {
  emitAgentEvent({ type: 'knowledge-updated', root, text: `知识索引已更新：${fileCount} 个文件，${chunkCount} 个片段`, fingerprint: `${Date.now()}:${fileCount}:${chunkCount}` });
}

/** 与 ipc 载荷对齐；实际校验在 incremental 模块 */
function coerceEmbedPayload(p: unknown): KnowledgeEmbedPayload | null {
  if (!p || typeof p !== 'object') return null;
  const o = p as Record<string, unknown>;
  const pr = o.provider;
  if (pr !== 'openai' && pr !== 'ollama') return null;
  const baseUrl = String(o.baseUrl || '').trim();
  const model = String(o.model || '').trim();
  if (!baseUrl || !model) return null;
  return {
    provider: pr,
    baseUrl,
    apiKey: typeof o.apiKey === 'string' ? o.apiKey : undefined,
    model,
    volcMultimodal: typeof o.volcMultimodal === 'boolean' ? o.volcMultimodal : undefined,
  };
}

ipcMain.handle(
  'knowledge-index-workspace',
  async (
    _e,
    arg: { root?: string; embed?: unknown; mode?: 'full' | 'incremental' }
  ) => {
    const rawRoot = String((arg as { root?: string })?.root || '').trim();
    if (!rawRoot) return { ok: false as const, error: '工作区根路径为空' };
    const embed = coerceEmbedPayload((arg as { embed?: unknown }).embed);
    if (!embed) return { ok: false as const, error: '嵌入配置无效：请检查提供商、服务地址与模型名' };
    /** 省略或 incremental：能复用时只处理变更/新文件并嵌入，否则内部退化为全文；full 强制全文重建（一般无需） */
    const mode = (arg as { mode?: unknown }).mode === 'full' ? 'full' : 'incremental';

    if (mode === 'incremental') {
      const r = await performIncrementalKnowledgeIndex(rawRoot, embed);
      if (!r.ok) return r;
      emitKnowledgeUpdated(r.root, r.fileCount, r.chunkCount);
      return {
        ok: true as const,
        fileCount: r.fileCount,
        chunkCount: r.chunkCount,
        truncated: r.truncated,
        root: r.root,
        reusedChunks: r.reusedChunks,
        rebuiltFiles: r.rebuiltFiles,
      };
    }

    const r = await performFullKnowledgeIndex(rawRoot, embed);
    if (!r.ok) return r;
    emitKnowledgeUpdated(r.root, r.fileCount, r.chunkCount);
    return {
      ok: true as const,
      fileCount: r.fileCount,
      chunkCount: r.chunkCount,
      truncated: r.truncated,
      root: r.root,
    };
  }
);

ipcMain.handle(
  'knowledge-search',
  async (
    _e,
    arg: {
      root: string;
      query: string;
      topK: number;
      maxChars: number;
      embed: unknown;
    }
  ) => {
    const rawRoot = String(arg?.root || '').trim();
    if (!rawRoot) return { ok: false as const, error: '工作区根路径为空' };
    const root = path.resolve(expandUserPath(rawRoot));
    const query = String(arg?.query || '');
    const topK = Math.max(1, Math.min(20, Number(arg?.topK) || 5));
    const maxChars = Math.max(500, Math.min(50_000, Number(arg?.maxChars) || 8000));
    const embed = coerceEmbedPayload(arg?.embed);
    if (!embed) return { ok: false as const, error: '嵌入配置无效' };
    return searchIndex({ root, query, topK, maxChars, embed });
  }
);

ipcMain.handle('knowledge-index-status', async (_event, arg?: { root?: string }) => {
  const rawRoot = typeof arg?.root === 'string' ? arg.root.trim() : undefined;
  const idx = arg && !rawRoot ? null : await readVectorIndex(rawRoot);
  if (!idx) {
    return {
      ok: true as const,
      chunkCount: 0,
      root: null as string | null,
      model: null as string | null,
      updatedAt: 0,
    };
  }
  return {
    ok: true as const,
    chunkCount: idx.chunks.length,
    root: idx.root,
    model: idx.model,
    updatedAt: idx.updatedAt,
  };
});

ipcMain.handle('knowledge-open-source', async (_event, arg: { root?: string; path?: string; action?: 'open' | 'reveal' }) => {
  try {
    const resolved = await resolveKnowledgeSourcePath(String(arg?.root || ''), String(arg?.path || ''));
    if (arg?.action === 'reveal') {
      shell.showItemInFolder(resolved);
      return { ok: true as const };
    }
    const error = await shell.openPath(resolved);
    return error ? { ok: false as const, error } : { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle('knowledge-locate-source', async (_event, arg: { root?: string; path?: string; snapshot?: string }) => {
  try {
    const location = await locateKnowledgeSource(String(arg?.root || ''), String(arg?.path || ''), String(arg?.snapshot || ''));
    return location ? { ok: true as const, location } : { ok: false as const, error: '原文件已变化，未找到该来源快照；请仅依据快照复核' };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
  }
});

console.log('✅ 向量知识库 IPC 已注册');
