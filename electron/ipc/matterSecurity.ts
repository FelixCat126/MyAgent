import { app, dialog, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as workbenchRuntime from '../workbench-runtime';
import type { PersistedMatterState } from '../../src/features/matters/types';
import type { ChatSession } from '../../src/types/session';
import type { EvidenceBundle } from '../../src/features/evidenceGraph/types';
import type {
  MatterExportInput,
  MatterPasswordInput,
  MatterPreviewInput,
} from '../../src/features/matterSecurity/types';
import { MATTER_PACKAGE_EXTENSION } from '../../src/features/matterSecurity/types';
import { MATTER_PACKAGE_LIMIT } from './matterSecurityCrypto';
import { readChatAssembledSync, writeChatFullTextSync } from './chatPersist';
import { MatterProtectionManager } from './matterSecurityProtection';
import {
  MatterSecurityService,
  type MatterRepositorySnapshot,
  type MatterSecurityStorage,
} from './matterSecurityService';

export const MATTER_SECURITY_CHANNELS = {
  status: 'matter-security:status',
  contents: 'matter-security:contents',
  setProtection: 'matter-security:set-protection',
  removeProtection: 'matter-security:remove-protection',
  lock: 'matter-security:lock',
  unlock: 'matter-security:unlock',
  export: 'matter-security:export',
  previewImport: 'matter-security:preview-import',
  mergeImport: 'matter-security:merge-import',
} as const;

type PersistDocument = { state?: Record<string, unknown>; version?: number; [key: string]: unknown };

async function readJson(file: string): Promise<PersistDocument> {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as PersistDocument : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error('本机案件仓库不可读，已停止操作');
  }
}

async function atomicJson(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
  }
}

function matterState(document: PersistDocument): PersistedMatterState {
  const state = document.state ?? {};
  return {
    matters: Array.isArray(state.matters) ? state.matters as PersistedMatterState['matters'] : [],
    notes: Array.isArray(state.notes) ? state.notes as PersistedMatterState['notes'] : [],
    todos: Array.isArray(state.todos) ? state.todos as PersistedMatterState['todos'] : [],
    activeMatterId: typeof state.activeMatterId === 'string' ? state.activeMatterId : null,
  };
}

/** The runtime ledger remains authoritative so an import cannot be overwritten by its in-memory state. */
async function runtimeModule(): Promise<typeof workbenchRuntime> {
  return workbenchRuntime;
}

export function createMatterSecurityStorage(userData: string): MatterSecurityStorage {
  const persist = path.join(userData, 'persist');
  const matterFile = path.join(persist, 'matter-storage.json');
  const evidenceFile = path.join(persist, 'evidence-graph-storage.json');
  return {
    async read(): Promise<MatterRepositorySnapshot> {
      const [matterDocument, evidenceDocument] = await Promise.all([
        readJson(matterFile),
        readJson(evidenceFile),
      ]);
      const chatText = readChatAssembledSync(persist);
      let chatDocument: PersistDocument = {};
      if (chatText) {
        try {
          chatDocument = JSON.parse(chatText) as PersistDocument;
        } catch {
          throw new Error('本机会话仓库不可读，已停止操作');
        }
      }
      const ledger = await (await runtimeModule()).getRuntimeLedger();
      return {
        matterState: matterState(matterDocument),
        sessions: Array.isArray(chatDocument.state?.sessions) ? chatDocument.state.sessions as ChatSession[] : [],
        tasks: structuredClone(ledger.state.tasks),
        evidenceBundles: Array.isArray(evidenceDocument.state?.bundles)
          ? evidenceDocument.state.bundles as EvidenceBundle[]
          : [],
      };
    },
    async write(snapshot: MatterRepositorySnapshot): Promise<void> {
      const [matterDocument, evidenceDocument] = await Promise.all([
        readJson(matterFile),
        readJson(evidenceFile),
      ]);
      const chatText = readChatAssembledSync(persist);
      let chatDocument: PersistDocument = {};
      if (chatText) {
        try { chatDocument = JSON.parse(chatText) as PersistDocument; } catch { chatDocument = {}; }
      }
      await atomicJson(matterFile, {
        ...matterDocument,
        state: { ...(matterDocument.state ?? {}), ...snapshot.matterState },
      });
      await atomicJson(evidenceFile, {
        ...evidenceDocument,
        state: { ...(evidenceDocument.state ?? {}), bundles: snapshot.evidenceBundles },
      });
      await fs.mkdir(persist, { recursive: true, mode: 0o700 });
      writeChatFullTextSync(persist, JSON.stringify({
        ...chatDocument,
        state: { ...(chatDocument.state ?? {}), sessions: snapshot.sessions },
      }));
      const runtime = await runtimeModule();
      const ledger = await runtime.getRuntimeLedger();
      ledger.state.tasks = structuredClone(snapshot.tasks);
      await ledger.save();
      runtime.notifyRuntimeChanged();
    },
  };
}

let defaultService: MatterSecurityService | undefined;

export function getDefaultMatterSecurityService(): MatterSecurityService {
  if (!defaultService) {
    const userData = app.getPath('userData');
    const root = path.join(userData, 'matter-security');
    defaultService = new MatterSecurityService({
      storage: createMatterSecurityStorage(userData),
      protection: new MatterProtectionManager(path.join(root, 'protection.json')),
      filesRoot: path.join(root, 'files'),
      conflictLogFile: path.join(root, 'conflicts.json'),
    });
  }
  return defaultService;
}

/** Main's other matter readers/exporters can fail closed with this same guard. */
export function assertMatterReadable(matterId: string): void {
  getDefaultMatterSecurityService().assertMatterReadable(matterId);
}

export function lockAllMatters(): void {
  defaultService?.lockAll();
}

export function registerMatterSecurityIpc(injected?: MatterSecurityService): void {
  const service = () => injected ?? getDefaultMatterSecurityService();
  ipcMain.handle(MATTER_SECURITY_CHANNELS.status, async (_event, matterId: string) => service().status(matterId));
  ipcMain.handle(MATTER_SECURITY_CHANNELS.contents, async (_event, matterId: string) => service().contents(matterId));
  ipcMain.handle(MATTER_SECURITY_CHANNELS.setProtection, async (_event, input: MatterPasswordInput) =>
    service().setProtection(input.matterId, input.password));
  ipcMain.handle(MATTER_SECURITY_CHANNELS.removeProtection, async (_event, input: MatterPasswordInput) =>
    service().removeProtection(input.matterId, input.password));
  ipcMain.handle(MATTER_SECURITY_CHANNELS.lock, async (_event, matterId: string) => service().lock(matterId));
  ipcMain.handle(MATTER_SECURITY_CHANNELS.unlock, async (_event, input: MatterPasswordInput) =>
    service().unlock(input.matterId, input.password));
  ipcMain.handle(MATTER_SECURITY_CHANNELS.export, async (_event, input: MatterExportInput) => {
    const built = await service().export(input.matterId, input.password, input.artifactPaths ?? []);
    const destination = process.env.MYAGENT_TEST_MODE === '1' && input.outputPath ? input.outputPath : await dialog.showSaveDialog({
      title: '导出加密案件工作包',
      defaultPath: `MyAgent-Matter-${new Date().toISOString().slice(0, 10)}.${MATTER_PACKAGE_EXTENSION}`,
      filters: [{ name: 'MyAgent 加密案件工作包', extensions: [MATTER_PACKAGE_EXTENSION] }],
    }).then((result) => result.canceled ? null : result.filePath);
    if (!destination) return { path: null };
    service().assertMatterReadable(input.matterId);
    // Only encrypted bytes cross the filesystem boundary; no temporary plaintext is created.
    await fs.writeFile(destination, built.bytes, { mode: 0o600 });
    return { path: destination, bytes: built.bytes.length, counts: built.manifest.counts };
  });
  ipcMain.handle(MATTER_SECURITY_CHANNELS.previewImport, async (_event, input: MatterPreviewInput) => {
    let bytes: Buffer;
    if (input.bytes !== undefined) {
      if (!(input.bytes instanceof Uint8Array)) throw new Error('工作包二进制内容无效');
      bytes = Buffer.from(input.bytes);
    } else {
      const result = await dialog.showOpenDialog({
        title: '选择加密案件工作包',
        properties: ['openFile'],
        filters: [{ name: 'MyAgent 加密案件工作包', extensions: [MATTER_PACKAGE_EXTENSION] }],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      const info = await fs.stat(result.filePaths[0]);
      if (!info.isFile() || info.size > MATTER_PACKAGE_LIMIT) throw new Error('工作包格式无效或超出体积限制');
      bytes = await fs.readFile(result.filePaths[0]);
    }
    return service().previewImport(bytes, input.password);
  });
  ipcMain.handle(MATTER_SECURITY_CHANNELS.mergeImport, async (_event, input: { previewId: string }) => {
    if (!input || typeof input.previewId !== 'string') throw new Error('导入预检标识无效');
    return service().mergeImport(input.previewId);
  });
}

registerMatterSecurityIpc();
