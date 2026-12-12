import { ipcMain } from 'electron';
import type { CustomToolSpec } from '../utils/customTools';
import { deleteCustomTool, executeCustomTool, installCustomTool, isRunbookPluginMirrorName, listCustomTools, RUNBOOK_MIRROR_EXECUTION_MESSAGE, setCustomToolEnabled, validateCustomTool } from '../utils/customTools';

ipcMain.handle('custom-tools:validate', async (_event, arg: Omit<CustomToolSpec, 'id' | 'createdAt' | 'enabled'>) => validateCustomTool(arg));
ipcMain.handle('custom-tools:install', async (_event, arg: Omit<CustomToolSpec, 'id' | 'createdAt' | 'enabled'>) => {
  try { return { ok: true as const, tool: await installCustomTool(arg) }; }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});
ipcMain.handle('custom-tools:list', async () => listCustomTools());
ipcMain.handle('custom-tools:set-enabled', async (_event, arg: { id: string; enabled: boolean }) => {
  try { await setCustomToolEnabled(arg.id, arg.enabled); return { ok: true as const }; }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});
ipcMain.handle('custom-tools:delete', async (_event, arg: { id: string }) => {
  try { await deleteCustomTool(arg.id); return { ok: true as const }; }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});
ipcMain.handle('custom-tools:execute', async (_event, arg: { name: string; args: Record<string, unknown> }) => {
  if (isRunbookPluginMirrorName(arg?.name)) return { ok: false as const, error: RUNBOOK_MIRROR_EXECUTION_MESSAGE };
  try { return { ok: true as const, result: await executeCustomTool(arg.name, arg.args) }; }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : String(error) }; }
});
