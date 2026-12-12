// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FileOperation } from '../../src/features/automation/types';

const state = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({ app: { getPath: () => state.userData }, ipcMain: { handle: vi.fn(), on: vi.fn() } }));
import { executeFileTransaction, listFileTransactions, planFileTransaction, undoFileTransaction } from './fileTransactions';

let fixture = '';
let root = '';
beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-file-tx-'));
  root = path.join(fixture, 'root');
  state.userData = path.join(fixture, 'userdata');
  await fs.mkdir(root);
  await fs.writeFile(path.join(root, 'a.md'), '# A');
  await fs.writeFile(path.join(root, 'b.md'), '# B');
});
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

const operation = (patch: Partial<FileOperation>): FileOperation => ({ id: 'op', type: 'copy', source: 'a.md', target: 'out.md', ...patch });

describe('file transactions', () => {
  it('moves a file atomically and restores it on undo', async () => {
    await fs.mkdir(path.join(root, 'nested'));
    const plan = await planFileTransaction(root, [operation({ type: 'move', target: 'nested/out.md' })]);
    const result = await executeFileTransaction(plan);
    expect(result.status).toBe('completed');
    expect(await fs.stat(path.join(root, 'nested/out.md')).then(() => true)).toBe(true);
    expect(await fs.stat(path.join(root, 'a.md')).then(() => true).catch(() => false)).toBe(false);
    await undoFileTransaction(plan.id);
    expect(await fs.readFile(path.join(root, 'a.md'), 'utf8')).toBe('# A');
    expect(await fs.stat(path.join(root, 'nested/out.md')).then(() => true).catch(() => false)).toBe(false);
    expect(plan).toBeDefined();
  });

  it('converts Markdown to a real docx and removes the artifact on undo', async () => {
    const plan = await planFileTransaction(root, [operation({ type: 'convert', target: 'out.docx', format: 'docx' })]);
    await executeFileTransaction(plan);
    expect((await fs.stat(path.join(root, 'out.docx'))).size).toBeGreaterThan(100);
    await undoFileTransaction(plan.id);
    expect(await fs.stat(path.join(root, 'out.docx')).then(() => true).catch(() => false)).toBe(false);
    expect((await listFileTransactions())[0].status).toBe('undone');
  });

  it('rolls back completed operations when a later operation fails', async () => {
    await fs.mkdir(path.join(root, 'target-dir'));
    const plan = await planFileTransaction(root, [
      operation({ id: 'first', target: 'completed.md' }),
      operation({ id: 'second', source: 'b.md', target: 'target-dir' }),
    ]);
    await expect(executeFileTransaction(plan)).rejects.toThrow();
    expect(await fs.stat(path.join(root, 'completed.md')).then(() => true).catch(() => false)).toBe(false);
    expect(await fs.readFile(path.join(root, 'a.md'), 'utf8')).toBe('# A');
    expect((await listFileTransactions())[0].status).toBe('failed');
  });
});
