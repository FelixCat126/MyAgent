import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { ProfessionalPackChooseSourcesInput, ProfessionalPackSourceSelection } from '../../src/features/packs/api';
import type { ProfessionalPackOrigin } from '../../src/features/packs/types';
import type { FileInfo } from '../../src/types/message';
import { resolveSelectedFile } from '../pack-host';
import { ProfessionalPackServiceError } from './errors';
import type { MutableCapabilityGrantStore } from './grants';
import type { CheckProfessionalPackEntitlement, ProfessionalPackRepositoryReader } from './types';

const ACCEPTED = new Set(['xlsx', 'csv', 'docx', 'pdf', 'txt', 'md', 'png', 'jpg', 'jpeg']);
const PACK_ID = /^[a-z][a-z0-9._-]{0,63}$/;
const CONTROL_ID = /^[A-Za-z][A-Za-z0-9_-]{0,127}$/;
const MIME: Readonly<Record<string, string>> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pdf: 'application/pdf',
  txt: 'text/plain', md: 'text/markdown', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
};

export interface ProfessionalPackFileSelection { canceled: boolean; paths: readonly string[] }
export type ChooseProfessionalPackFiles = (input: Readonly<{ packId: string; accept: string[]; multiple: boolean; controlId?: string }>) => Promise<ProfessionalPackFileSelection>;

export interface ProfessionalPackSourceServiceOptions {
  repository: ProfessionalPackRepositoryReader;
  checkEntitlement: CheckProfessionalPackEntitlement;
  grants: MutableCapabilityGrantStore;
  chooseFiles: ChooseProfessionalPackFiles;
  now?: () => number;
  createGrantId?: () => string;
  outputRootFor?: (packId: string, releaseDigest: string) => string;
}

/** Historical source selection is valid only for the complete origin chosen by the workspace. */
function normalizeExpectedOrigin(value: ProfessionalPackOrigin | undefined, packId: string): ProfessionalPackOrigin | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some((key) => !['packId', 'version', 'releaseDigest', 'checkpointVersion'].includes(key))
    || value.packId !== packId || typeof value.version !== 'string' || !value.version.trim()
    || typeof value.releaseDigest !== 'string' || !/^[a-f0-9]{64}$/.test(value.releaseDigest)
    || !Number.isSafeInteger(value.checkpointVersion) || value.checkpointVersion < 1) {
    throw new ProfessionalPackServiceError('INVALID_INPUT', 'expectedOrigin 必须匹配所选历史任务的完整职业包版本');
  }
  return { packId: value.packId, version: value.version, releaseDigest: value.releaseDigest, checkpointVersion: value.checkpointVersion };
}

/** Turns explicit native selections or existing chat attachments into release-bound grants. */
export class ProfessionalPackSourceService {
  constructor(private readonly options: ProfessionalPackSourceServiceOptions) {}

  private async verifiedRelease(packId: string, expectedOrigin?: ProfessionalPackOrigin) {
    const release = expectedOrigin
      ? await this.options.repository.readInstalledRelease(expectedOrigin)
      : await this.options.repository.readUsableActive(packId);
    if (!release) {
      if (expectedOrigin) throw new ProfessionalPackServiceError('ACTIVE_RELEASE_MISMATCH', '所选历史职业包版本已不可用，不能新增来源授权；请保留旧任务并明确创建可使用的新 revision');
      throw new ProfessionalPackServiceError('ACTIVE_RELEASE_NOT_FOUND', '职业包没有已验证的活动版本，不能授权来源');
    }
    if (expectedOrigin && (release.origin.packId !== expectedOrigin.packId || release.origin.version !== expectedOrigin.version
      || release.origin.releaseDigest !== expectedOrigin.releaseDigest || release.origin.checkpointVersion !== expectedOrigin.checkpointVersion)) {
      throw new ProfessionalPackServiceError('ACTIVE_RELEASE_MISMATCH', '来源读取返回的职业包版本与历史任务不一致，未创建授权');
    }
    return release;
  }

  private async registerPaths(packId: string, paths: readonly string[], expectedOrigin?: ProfessionalPackOrigin): Promise<ProfessionalPackSourceSelection> {
    if (!PACK_ID.test(packId) || !Array.isArray(paths) || paths.length > 64) throw new ProfessionalPackServiceError('INVALID_INPUT', '来源授权请求无效');
    const release = await this.verifiedRelease(packId, expectedOrigin);
    await this.options.checkEntitlement(packId);
    const files: FileInfo[] = [];
    const sourcePaths: string[] = [];
    const seen = new Set<string>();
    for (const candidate of paths) {
      if (typeof candidate !== 'string') throw new ProfessionalPackServiceError('INVALID_INPUT', '宿主返回了无效来源路径');
      const resolved = await resolveSelectedFile(candidate);
      if (seen.has(resolved.path)) continue;
      const extension = path.extname(resolved.path).slice(1).toLowerCase();
      if (!ACCEPTED.has(extension)) throw new ProfessionalPackServiceError('INVALID_INPUT', `不支持的来源文件类型：${path.basename(resolved.path)}`);
      seen.add(resolved.path);
      sourcePaths.push(resolved.path);
      files.push({ path: resolved.path, name: path.basename(resolved.path), type: MIME[extension], size: resolved.size });
    }
    if (!files.length) return { files: [], grantIds: [] };
    const grantIds: string[] = [];
    const capabilities = release.manifest.capabilities.filter((capability) => capability.permission === 'files.read');
    for (const capability of capabilities) {
      const grant = await this.options.grants.grant({
        id: (this.options.createGrantId ?? randomUUID)(), packId: release.origin.packId,
        releaseDigest: release.origin.releaseDigest, capabilityId: capability.id,
        createdAt: (this.options.now ?? Date.now)(), sourcePaths: [...sourcePaths],
        ...(this.options.outputRootFor ? { outputRoot: this.options.outputRootFor(release.origin.packId, release.origin.releaseDigest) } : {}),
      });
      grantIds.push(grant.id);
    }
    return { files, grantIds };
  }

  async chooseSources(input: ProfessionalPackChooseSourcesInput): Promise<ProfessionalPackSourceSelection> {
    if (!input || typeof input !== 'object' || typeof input.packId !== 'string' || !PACK_ID.test(input.packId)
      || !Array.isArray(input.accept) || input.accept.length > ACCEPTED.size
      || input.accept.some((extension) => typeof extension !== 'string' || !ACCEPTED.has(extension))
      || new Set(input.accept).size !== input.accept.length || typeof input.multiple !== 'boolean'
      || (input.controlId !== undefined && (typeof input.controlId !== 'string' || !CONTROL_ID.test(input.controlId)))) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '来源选择请求的 packId、accept 或 multiple 无效');
    }
    const expectedOrigin = normalizeExpectedOrigin(input.expectedOrigin, input.packId);
    await this.verifiedRelease(input.packId, expectedOrigin);
    await this.options.checkEntitlement(input.packId);
    // One explicit user selection, never an automatic dialog retry.
    const selected = await this.options.chooseFiles({ packId: input.packId, accept: [...input.accept], multiple: input.multiple, ...(input.controlId ? { controlId: input.controlId } : {}) });
    if (selected.canceled || !selected.paths.length) return { files: [], grantIds: [] };
    if (!Array.isArray(selected.paths) || (!input.multiple && selected.paths.length !== 1)) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '宿主返回的来源文件数量与选择请求不一致');
    }
    return this.registerPaths(input.packId, selected.paths, expectedOrigin);
  }

  async grantExistingSources(input: { packId: string; files: FileInfo[] }): Promise<ProfessionalPackSourceSelection> {
    if (!input || typeof input !== 'object' || !Array.isArray(input.files) || input.files.length > 64) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '现有附件授权请求无效');
    }
    const paths = input.files.map((file) => {
      if (!file || typeof file.path !== 'string') throw new ProfessionalPackServiceError('INVALID_INPUT', '附件缺少真实本地路径');
      return file.path;
    });
    return this.registerPaths(input.packId, paths);
  }
}
