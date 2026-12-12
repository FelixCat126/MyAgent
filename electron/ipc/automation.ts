import { dialog, ipcMain } from 'electron';
import type { FileOperation } from '../../src/features/automation/types';
import { executeFileTransaction, listFileTransactions, planFileTransaction, undoFileTransaction } from '../utils/fileTransactions';

ipcMain.handle('automation:choose-root', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory'] });
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
});
ipcMain.handle('automation:plan', async (_event, arg: { root: string; operations: FileOperation[] }) => {
  try { return { ok: true as const, plan: await planFileTransaction(arg.root, arg.operations) }; }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});
ipcMain.handle('automation:execute', async (_event, arg: { plan: Parameters<typeof executeFileTransaction>[0] }) => {
  try { return { ok: true as const, transaction: await executeFileTransaction(arg.plan) }; }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});
ipcMain.handle('automation:undo', async (_event, arg: { id: string }) => {
  try { return { ok: true as const, transaction: await undoFileTransaction(arg.id) }; }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});
ipcMain.handle('automation:list', async () => listFileTransactions());
