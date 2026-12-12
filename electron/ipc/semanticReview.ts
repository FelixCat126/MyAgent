import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { dialog, ipcMain } from 'electron';
import type { Message } from '../../src/types';
import {
  SEMANTIC_REVIEW_IPC_CHANNELS,
  type HybridSemanticReview,
  type SemanticReviewCandidate,
  type SemanticReviewDecisionRequest,
  type SemanticReviewExportResponse,
  type SemanticReviewResponse,
  type SemanticReviewRunRequest,
} from '../../src/features/semanticReview/types';
import { semanticReviewAuditToMarkdown } from '../../src/features/semanticReview/audit';
import {
  createHybridSemanticReview,
  createSemanticReviewPrompt,
  decideSemanticReviewSuggestion,
  parseSemanticReviewModelOutput,
} from '../../src/features/semanticReview/review';
import { executeModelRequest } from './modelExecution';
import { callModelRequest } from './model';

const reviews = new Map<string, HybridSemanticReview>();
const MAX_REVIEWS = 32;

function validInput(arg: SemanticReviewRunRequest): boolean {
  return Boolean(arg && arg.diff && Array.isArray(arg.diff.clauses) && Array.isArray(arg.diff.changes)
    && arg.left && Array.isArray(arg.left.segments) && arg.right && Array.isArray(arg.right.segments));
}

function remember(review: HybridSemanticReview): void {
  reviews.delete(review.id);
  reviews.set(review.id, review);
  while (reviews.size > MAX_REVIEWS) reviews.delete(reviews.keys().next().value!);
}

function response(review: HybridSemanticReview): SemanticReviewResponse {
  return { ok: true, review };
}

export async function runHybridSemanticReview(arg: SemanticReviewRunRequest): Promise<HybridSemanticReview> {
  if (!validInput(arg)) throw new Error('混合语义复核需要 SemanticDiffResult 和左右 SemanticDocument');
  const input = { diff: arg.diff, left: arg.left, right: arg.right };
  let modelCandidates: SemanticReviewCandidate[] = [];
  let modelWarning = '';
  if (arg.model) {
    const startedAt = Date.now();
    const messages: Message[] = [{ id: `semantic-review-${startedAt}`, role: 'user', content: createSemanticReviewPrompt(input), timestamp: startedAt, model: '' }];
    const result = await executeModelRequest(callModelRequest, messages, arg.model, {
      kind: 'judge',
      requestId: `semantic-review-${randomUUID()}`,
      temperature: 0,
    });
    try {
      modelCandidates = parseSemanticReviewModelOutput(result.content);
    } catch (error) {
      modelWarning = `模型结构化结果无法解析，仅保留可验证的确定性建议：${error instanceof Error ? error.message : String(error)}`;
    }
  }
  const review = createHybridSemanticReview(input, modelCandidates, {
    id: randomUUID(),
    createId: randomUUID,
    ...(arg.model ? { model: { id: arg.model.id, name: arg.model.name, provider: arg.model.provider, isLocal: arg.model.isLocal } } : {}),
  });
  if (modelWarning) review.warnings.push(modelWarning);
  remember(review);
  return review;
}

export function getHybridSemanticReview(reviewId: string): HybridSemanticReview {
  const review = reviews.get(String(reviewId || ''));
  if (!review) throw new Error('语义复核记录不存在或已过期');
  return review;
}

export function decideHybridSemanticReview(arg: SemanticReviewDecisionRequest): HybridSemanticReview {
  const current = getHybridSemanticReview(arg?.reviewId);
  if (!arg || (arg.status !== 'accepted' && arg.status !== 'rejected')) throw new Error('人工决定只能是 accepted 或 rejected');
  const updated = decideSemanticReviewSuggestion(current, {
    suggestionId: String(arg.suggestionId || ''),
    status: arg.status,
    note: typeof arg.note === 'string' ? arg.note : '',
  });
  remember(updated);
  return updated;
}

export async function exportHybridSemanticReview(arg: { reviewId: string; format?: 'md' | 'json' }): Promise<SemanticReviewExportResponse> {
  const review = getHybridSemanticReview(arg?.reviewId);
  const format = arg.format === 'json' ? 'json' : 'md';
  const result = await dialog.showSaveDialog({
    defaultPath: `semantic-review-audit.${format}`,
    filters: [{ name: format === 'json' ? 'JSON' : 'Markdown', extensions: [format] }],
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  const content = format === 'json' ? JSON.stringify(review, null, 2) : semanticReviewAuditToMarkdown(review);
  await fs.writeFile(result.filePath, content, { encoding: 'utf8', mode: 0o600 });
  return { ok: true, path: result.filePath };
}

ipcMain.handle(SEMANTIC_REVIEW_IPC_CHANNELS.run, async (_event, arg: SemanticReviewRunRequest): Promise<SemanticReviewResponse> => {
  try { return response(await runHybridSemanticReview(arg)); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
});

ipcMain.handle(SEMANTIC_REVIEW_IPC_CHANNELS.get, async (_event, reviewId: string): Promise<SemanticReviewResponse> => {
  try { return response(getHybridSemanticReview(reviewId)); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
});

ipcMain.handle(SEMANTIC_REVIEW_IPC_CHANNELS.decide, async (_event, arg: SemanticReviewDecisionRequest): Promise<SemanticReviewResponse> => {
  try { return response(decideHybridSemanticReview(arg)); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
});

ipcMain.handle(SEMANTIC_REVIEW_IPC_CHANNELS.export, async (_event, arg: { reviewId: string; format?: 'md' | 'json' }): Promise<SemanticReviewExportResponse> => {
  try { return await exportHybridSemanticReview(arg); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
});
