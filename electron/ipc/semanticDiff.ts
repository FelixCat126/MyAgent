import { dialog, ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import { compareSemanticDocumentsInWorker } from './documentAnalysisWorker';
import { readSemanticDocument } from './semanticDocument';

const controllers = new Map<string, AbortController>();

ipcMain.handle('semantic-diff:choose', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: '可比较文档', extensions: ['md', 'markdown', 'txt', 'docx', 'pdf', 'xlsx', 'xlsm', 'csv'] }],
  });
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
});

ipcMain.handle('semantic-diff:compare', async (_event, arg: { leftPath: string; rightPath: string; requestId?: string }) => {
  const leftPath = String(arg?.leftPath || '').trim();
  const rightPath = String(arg?.rightPath || '').trim();
  if (!leftPath || !rightPath) return { ok: false as const, error: '请选择新旧两份文档' };
  const requestId = String(arg.requestId || randomUUID());
  if (controllers.has(requestId)) return { ok: false as const, error: '相同比较请求正在运行' };
  const controller = new AbortController();
  controllers.set(requestId, controller);
  try {
    const left = await readSemanticDocument(leftPath, 'left', controller.signal);
    if (controller.signal.aborted) throw new Error('DOCUMENT_CANCELED');
    const right = await readSemanticDocument(rightPath, 'right', controller.signal);
    if (controller.signal.aborted) throw new Error('DOCUMENT_CANCELED');
    const result = await compareSemanticDocumentsInWorker(left, right, controller.signal);
    if (controller.signal.aborted) throw new Error('DOCUMENT_CANCELED');
    return { ok: true as const, result, left, right };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false as const, error: message === 'DOCUMENT_CANCELED' || controller.signal.aborted ? '语义比较已取消' : message };
  } finally {
    controllers.delete(requestId);
  }
});

ipcMain.handle('semantic-diff:cancel', async (_event, requestId: string) => {
  const controller = controllers.get(String(requestId || ''));
  if (!controller) return { ok: false as const };
  controller.abort(new Error('语义比较已取消'));
  return { ok: true as const };
});
