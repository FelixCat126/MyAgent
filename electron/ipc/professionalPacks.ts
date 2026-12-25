import { ipcMain } from 'electron';
import {
  PROFESSIONAL_PACK_IPC_CHANNELS,
  type PackPinRequest,
  type PackReleaseRequest,
  type PackRollbackRequest,
  type ProfessionalPackChooseSourcesInput,
  type ProfessionalPackDiscoverWorkbooksInput,
  type ProfessionalPackDraftKey,
  type ProfessionalPackDraftSaveInput,
  type ProfessionalPackReviewInput,
  type ProfessionalPackRunInput,
} from '../../src/features/packs/api';
import { professionalPackErrorMessage } from '../pack-service/errors';
import { loadEffectiveRulepackOverlay } from './rulepackOverlayIpc';
import type { ProfessionalPackCatalogService } from '../pack-service/catalogService';
import type { ProfessionalPackSourceService } from '../pack-service/sourceService';
import type { ProfessionalPackWorkbookDiscoveryService } from '../pack-service/workbookDiscoveryService';
import type { ProfessionalPackLocalImportService } from '../pack-service/localImport';
import type { ProfessionalPackDraftService } from '../pack-service/draftService';
import type { ProfessionalPackTaskService } from '../pack-service/taskService';
import type {
  ProfessionalPackReviewRequest,
  ProfessionalPackRunRequest,
} from '../pack-service/types';

export interface ProfessionalPackIpcMain {
  handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
}

export interface RegisterProfessionalPacksIpcOptions {
  taskService: ProfessionalPackTaskService;
  catalogService: ProfessionalPackCatalogService;
  sourceService?: ProfessionalPackSourceService;
  workbookDiscoveryService?: ProfessionalPackWorkbookDiscoveryService;
  localImportService?: Pick<ProfessionalPackLocalImportService, 'importLocal'>;
  feedConfigService?: {
    getFeedUrl: () => Promise<string>;
    setFeedUrl: (url: string) => Promise<string>;
  };
  draftService?: ProfessionalPackDraftService;
  /** Injectable for focused tests; production defaults to Electron ipcMain. */
  ipc?: ProfessionalPackIpcMain;
  /** Main may broadcast PROFESSIONAL_PACK_IPC_CHANNELS.changed after repository/grant changes. */
  notifyChanged?: () => void;
}

function failure(error: unknown): { ok: false; error: string } {
  return { ok: false, error: professionalPackErrorMessage(error) };
}

function chineseError(error: unknown): Error {
  const normalized = new Error(professionalPackErrorMessage(error));
  const code = error && typeof error === 'object' && 'code' in error
    ? (error as { code?: unknown }).code : undefined;
  if (typeof code === 'string') Object.assign(normalized, { code });
  return normalized;
}

/** Registers only IPC adapters. Construction and runtime executor registration remain explicit main-owned wiring. */
export function registerProfessionalPacksIpc(options: RegisterProfessionalPacksIpcOptions): () => void {
  const ipc = options.ipc ?? ipcMain as unknown as ProfessionalPackIpcMain;
  const registered: string[] = [];
  const changed = (): void => {
    try { options.notifyChanged?.(); } catch { /* Notification failures never alter completed repository operations. */ }
  };
  const handle = (channel: string, listener: (arg: never) => unknown): void => {
    ipc.handle(channel, async (_event, arg) => listener(arg as never));
    registered.push(channel);
  };
  const result = (listener: (arg: never) => unknown) => async (arg: never): Promise<unknown> => {
    try { return await listener(arg); }
    catch (error) { return failure(error); }
  };
  const raw = (listener: (arg: never) => unknown) => async (arg: never): Promise<unknown> => {
    try { return await listener(arg); }
    catch (error) { throw chineseError(error); }
  };

  handle(PROFESSIONAL_PACK_IPC_CHANNELS.catalog, result(async () => ({ ok: true, catalog: await options.catalogService.catalog() })));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.states, result(async () => ({ ok: true, states: await options.catalogService.listStates() })));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.importLocal, result(async (filePath?: string) => {
    if (!options.localImportService) throw new Error('本地职业包导入服务尚未就绪');
    const imported = typeof filePath === 'string' && filePath.trim()
      ? await options.localImportService.importLocal(filePath)
      : await options.localImportService.importLocal();
    if ('state' in imported) changed();
    return imported;
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.feedGet, result(async () => ({
    ok: true,
    feedUrl: options.feedConfigService ? await options.feedConfigService.getFeedUrl() : '',
  })));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.feedSet, result(async (url: string) => {
    if (!options.feedConfigService) throw new Error('职业包在线更新源配置服务尚未就绪');
    const feedUrl = await options.feedConfigService.setFeedUrl(url);
    changed();
    return { ok: true, feedUrl };
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.install, result(async (arg: PackReleaseRequest) => {
    const state = await options.catalogService.install(arg);
    changed();
    return { ok: true, state };
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.update, result(async (arg: PackReleaseRequest) => {
    const state = await options.catalogService.update(arg);
    changed();
    return { ok: true, state };
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.approveUpdate, result(async (arg: PackReleaseRequest) => {
    const state = await options.catalogService.approveUpdate(arg);
    changed();
    return { ok: true, state };
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.rollback, result(async (arg: PackRollbackRequest) => {
    const state = await options.catalogService.rollback(arg);
    changed();
    return { ok: true, state };
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.setPinned, result(async (arg: PackPinRequest) => {
    const state = await options.catalogService.setPinned(arg);
    changed();
    return { ok: true, state };
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.active, raw((packId: string) => options.catalogService.active(packId)));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.details, raw((origin: import('../../src/features/packs/types').ProfessionalPackOrigin) => options.catalogService.details(origin)));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.chooseSources, raw(async (arg: ProfessionalPackChooseSourcesInput) => {
    if (!options.sourceService) throw new Error('职业包来源选择服务尚未注入');
    const selection = await options.sourceService.chooseSources(arg);
    if (selection.grantIds.length) changed();
    return selection;
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.grantSources, raw(async (arg: { packId: string; files: import('../../src/types/message').FileInfo[] }) => {
    if (!options.sourceService) throw new Error('职业包来源授权服务尚未注入');
    const selection = await options.sourceService.grantExistingSources(arg);
    if (selection.grantIds.length) changed();
    return selection;
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.discoverWorkbooks, raw(async (arg: ProfessionalPackDiscoverWorkbooksInput) => {
    if (!options.workbookDiscoveryService) throw new Error('职业包工作簿发现服务尚未注入');
    return options.workbookDiscoveryService.discover(arg);
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.draftGet, raw(async (arg: ProfessionalPackDraftKey) => {
    if (!options.draftService) throw new Error('职业包草稿服务尚未注入');
    return options.draftService.get(arg);
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.draftSave, result(async (arg: ProfessionalPackDraftSaveInput) => {
    if (!options.draftService) throw new Error('职业包草稿服务尚未注入');
    return { ok: true, ...(await options.draftService.saveDraft(arg)) };
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.draftClear, result(async (arg: ProfessionalPackDraftKey) => {
    if (!options.draftService) throw new Error('职业包草稿服务尚未注入');
    await options.draftService.clear(arg);
    return { ok: true };
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.run, result(async (arg: ProfessionalPackRunInput) => {
    const rawInput = arg && typeof arg.input === 'object' && arg.input && !Array.isArray(arg.input)
      ? { ...(arg.input as Record<string, unknown>) }
      : arg?.input;
    if (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
      // Never trust a renderer-supplied rulepack overlay: always strip first, then
      // attach only a disk-persisted, Ed25519-reverified, currently effective overlay.
      delete (rawInput as Record<string, unknown>).__rulepackOverlay;
      const overlay = await loadEffectiveRulepackOverlay(String(arg.packId ?? ''));
      if (overlay) {
        (rawInput as Record<string, unknown>).__rulepackOverlay = overlay;
      }
    }
    const task = await options.taskService.run({ ...arg, input: rawInput } as ProfessionalPackRunRequest);
    return { ok: true, taskId: task.id };
  }));
  handle(PROFESSIONAL_PACK_IPC_CHANNELS.review, result(async (arg: ProfessionalPackReviewInput) => {
    await options.taskService.confirmReview(arg as ProfessionalPackReviewRequest);
    return { ok: true };
  }));

  return () => {
    for (const channel of registered.splice(0).reverse()) ipc.removeHandler(channel);
  };
}
