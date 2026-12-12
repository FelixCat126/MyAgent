import { app } from 'electron';
import fs from 'fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FileOperation, FileTransaction } from '../../src/features/automation/types';
import { readTextFileDecoded } from './documentText';

function inside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function exists(candidate: string): Promise<boolean> {
  return fs.stat(candidate).then((stat) => stat.isFile()).catch(() => false);
}

async function resolveOperation(root: string, operation: FileOperation): Promise<FileOperation> {
  if (!['copy', 'move', 'convert'].includes(operation.type)) throw new Error('不支持的操作类型');
  const sourceInput = path.isAbsolute(operation.source) ? operation.source : path.join(root, operation.source);
  const source = await fs.realpath(sourceInput);
  if (!inside(root, source) || !(await fs.stat(source)).isFile()) throw new Error(`源文件越界或不存在：${operation.source}`);
  const targetInput = path.isAbsolute(operation.target) ? operation.target : path.join(root, operation.target);
  const parent = await fs.realpath(path.dirname(targetInput));
  if (!inside(root, parent)) throw new Error(`目标目录越界：${operation.target}`);
  const target = path.resolve(targetInput);
  if (source === target) throw new Error('源文件与目标文件不能相同');
  if (!operation.overwrite && await exists(target)) throw new Error(`目标文件已存在：${operation.target}`);
  if (operation.type === 'convert' && !operation.format) throw new Error('格式转换缺少目标格式');
  return { ...operation, source, target };
}

export async function planFileTransaction(rootInput: string, operations: FileOperation[]): Promise<FileTransaction> {
  const root = await fs.realpath(path.resolve(rootInput));
  if (!(await fs.stat(root)).isDirectory()) throw new Error('授权目录不存在');
  if (!operations.length || operations.length > 100) throw new Error('每笔事务需要 1–100 个操作');
  const normalized: FileOperation[] = [];
  const targets = new Set<string>();
  for (const operation of operations) {
    const resolved = await resolveOperation(root, operation);
    if (targets.has(resolved.target)) throw new Error(`多个操作写入同一目标：${resolved.target}`);
    targets.add(resolved.target);
    normalized.push(resolved);
  }
  return {
    id: randomUUID(),
    root,
    operations: normalized,
    createdAt: Date.now(),
    status: 'preview',
    journal: normalized.map((operation) => ({ operationId: operation.id, status: 'pending' as const })),
  };
}

function transactionDir(id: string): string {
  if (!/^[a-z0-9-]+$/i.test(id)) throw new Error('事务 ID 无效');
  return path.join(app.getPath('userData'), 'file-transactions', id);
}

async function writeJournal(transaction: FileTransaction): Promise<void> {
  const dir = transactionDir(transaction.id);
  await fs.mkdir(dir, { recursive: true });
  const target = path.join(dir, 'journal.json');
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify(transaction, null, 2), { mode: 0o600 });
    await fs.rename(temporary, target);
  } finally {
    await fs.unlink(temporary).catch(() => {});
  }
}

async function backupFile(source: string, backup: string): Promise<string | undefined> {
  if (!(await exists(source))) return undefined;
  await fs.copyFile(source, backup);
  return backup;
}

async function restoreBackup(backup: string | undefined, target: string): Promise<void> {
  if (backup) await fs.copyFile(backup, target);
  else await fs.unlink(target).catch(() => {});
}

export async function executeFileTransaction(transaction: FileTransaction): Promise<FileTransaction> {
  const plan = await planFileTransaction(transaction.root, transaction.operations);
  plan.id = transaction.id;
  plan.createdAt = transaction.createdAt;
  plan.status = 'running';
  plan.journal = transaction.journal;
  const dir = transactionDir(plan.id);
  await fs.mkdir(dir, { recursive: true });
  await writeJournal(plan);
  try {
    for (const operation of plan.operations) {
      const entry = plan.journal.find((item) => item.operationId === operation.id)!;
      if (entry.status === 'completed') continue;
      const backup = path.join(dir, `${operation.id}.backup`);
      entry.backupPath = await backupFile(operation.type === 'move' ? operation.source : operation.target, backup);
      const temporary = `${operation.target}.${randomUUID()}.tmp`;
      try {
        if (operation.type === 'convert') {
          const { documentBuffer } = await import('../ipc/documents');
          const buffer = await documentBuffer({ format: operation.format!, content: await readTextFileDecoded(operation.source), defaultBaseName: path.basename(operation.source) });
          await fs.writeFile(temporary, buffer, { mode: 0o600 });
        } else {
          await fs.copyFile(operation.source, temporary);
        }
        if (operation.overwrite) await fs.rm(operation.target, { force: true });
        await fs.chmod(temporary, 0o644).catch(() => {});
        await fs.rename(temporary, operation.target);
        if (operation.type === 'move') await fs.unlink(operation.source);
        entry.status = 'completed';
        await writeJournal(plan);
      } finally {
        await fs.unlink(temporary).catch(() => {});
      }
    }
    plan.status = 'completed';
    await writeJournal(plan);
    return plan;
  } catch (error) {
    for (const entry of [...plan.journal].reverse()) {
      if (entry.status !== 'completed') continue;
      const operation = plan.operations.find((item) => item.id === entry.operationId)!;
      if (operation.type === 'move') {
        await restoreBackup(entry.backupPath, operation.source);
        await fs.unlink(operation.target).catch(() => {});
      } else {
        await restoreBackup(entry.backupPath, operation.target);
      }
      entry.status = 'undone';
    }
    plan.status = 'failed';
    const entry = plan.journal.find((item) => item.status !== 'undone' && item.status !== 'completed');
    if (entry) entry.error = error instanceof Error ? error.message : String(error);
    await writeJournal(plan);
    throw error;
  }
}

async function readJournal(id: string): Promise<FileTransaction> {
  return JSON.parse(await fs.readFile(path.join(transactionDir(id), 'journal.json'), 'utf8')) as FileTransaction;
}

export async function undoFileTransaction(id: string): Promise<FileTransaction> {
  const transaction = await readJournal(id);
  if (transaction.status !== 'completed' && transaction.status !== 'failed') throw new Error('该事务当前不能撤销');
  for (const entry of [...transaction.journal].reverse()) {
    if (entry.status !== 'completed') continue;
    const operation = transaction.operations.find((item) => item.id === entry.operationId)!;
    if (operation.type === 'move') {
      await restoreBackup(entry.backupPath, operation.source);
      await fs.unlink(operation.target).catch(() => {});
    } else {
      await restoreBackup(entry.backupPath, operation.target);
    }
    entry.status = 'undone';
  }
  transaction.status = 'undone';
  await writeJournal(transaction);
  return transaction;
}

export async function listFileTransactions(): Promise<Array<Pick<FileTransaction, 'id' | 'createdAt' | 'status' | 'operations'>>> {
  const root = path.join(app.getPath('userData'), 'file-transactions');
  const names = await fs.readdir(root).catch(() => [] as string[]);
  const output: Array<Pick<FileTransaction, 'id' | 'createdAt' | 'status' | 'operations'>> = [];
  for (const name of names.slice(-20)) {
    try {
      const journal = await readJournal(name);
      output.push({ id: journal.id, createdAt: journal.createdAt, status: journal.status, operations: journal.operations });
    } catch { /* Ignore incomplete journal directories. */ }
  }
  return output.sort((a, b) => b.createdAt - a.createdAt).slice(0, 10);
}
