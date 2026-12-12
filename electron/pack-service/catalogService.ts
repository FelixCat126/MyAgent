import type {
  PackPinRequest,
  PackReleaseRequest,
  PackRollbackRequest,
  ProfessionalPackActiveDetails,
} from '../../src/features/packs/api';
import type { PackCatalogResponse, PackInstallState, ProfessionalPackOrigin } from '../../src/features/packs/types';
import { clonePackJson } from '../pack-execution';
import { ProfessionalPackServiceError } from './errors';
import type {
  ProfessionalPackDownloadedBundle,
  ProfessionalPackPortalManager,
  ProfessionalPackRepositoryCatalog,
} from './types';

const PACK_ID = /^[a-z][a-z0-9._-]{0,63}$/;
const RELEASE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const DIGEST = /^[a-f0-9]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function releaseRequest(input: PackReleaseRequest): PackReleaseRequest {
  if (!isRecord(input) || typeof input.packId !== 'string' || !PACK_ID.test(input.packId)
    || (input.releaseId !== undefined && (typeof input.releaseId !== 'string' || !RELEASE_ID.test(input.releaseId)))) {
    throw new ProfessionalPackServiceError('INVALID_INPUT', '职业包安装请求的 packId 或 releaseId 无效');
  }
  return { packId: input.packId, ...(input.releaseId ? { releaseId: input.releaseId } : {}) };
}

export class ProfessionalPackCatalogService {
  constructor(
    private readonly repository: ProfessionalPackRepositoryCatalog,
    private readonly portalManager?: ProfessionalPackPortalManager,
  ) {}

  private portal(): ProfessionalPackPortalManager {
    if (!this.portalManager) {
      throw new ProfessionalPackServiceError('PORTAL_UNAVAILABLE', '职业包门户管理器尚未注入，不能访问目录或下载服务');
    }
    return this.portalManager;
  }

  async catalog(): Promise<PackCatalogResponse> {
    // Exactly one portal attempt. Signature checks still occur during installation.
    return this.portal().catalog();
  }

  async listStates(): Promise<PackInstallState[]> {
    return this.repository.listStates();
  }

  private async installDownload(
    input: PackReleaseRequest,
    options: { ignorePin?: boolean } = {},
  ): Promise<PackInstallState> {
    const request = releaseRequest(input);
    // Exactly one download attempt. A timeout/unknown remote result is never retried here.
    const portal = this.portal();
    if (!portal.download) throw new ProfessionalPackServiceError('PORTAL_UNAVAILABLE', '职业包门户没有提供下载事务');
    const downloaded: ProfessionalPackDownloadedBundle = await portal.download(request);
    if (!isRecord(downloaded) || !(downloaded.archive instanceof Uint8Array) || !isRecord(downloaded.envelope)
      || !isRecord(downloaded.envelope.manifest)) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '门户返回的职业包包络或归档无效');
    }
    const manifest = downloaded.envelope.manifest;
    if (manifest.packId !== request.packId
      || (request.releaseId && manifest.releaseId !== request.releaseId)) {
      throw new ProfessionalPackServiceError('ACTIVE_RELEASE_MISMATCH', '门户下载内容与请求的 packId 或 releaseId 不一致');
    }
    return this.repository.install(downloaded.envelope, downloaded.archive, {
      activate: true,
      ...(options.ignorePin ? { ignorePin: true } : {}),
    });
  }

  async install(input: PackReleaseRequest): Promise<PackInstallState> {
    const portal = this.portal();
    if (portal.install) return portal.install(input.packId, input.releaseId);
    return this.installDownload(input);
  }

  async update(input: PackReleaseRequest): Promise<PackInstallState> {
    const portal = this.portal();
    if (portal.update) return portal.update(input.packId, input.releaseId);
    return this.installDownload(input);
  }

  async approveUpdate(input: PackReleaseRequest): Promise<PackInstallState> {
    const portal = this.portal();
    if (portal.approveExpandedUpdate) return portal.approveExpandedUpdate(input.packId, input.releaseId);
    return this.installDownload(input, { ignorePin: true });
  }

  async rollback(input: PackRollbackRequest): Promise<PackInstallState> {
    if (!isRecord(input) || typeof input.packId !== 'string' || !PACK_ID.test(input.packId)
      || typeof input.version !== 'string' || !input.version || input.version.length > 64
      || (input.releaseDigest !== undefined && (typeof input.releaseDigest !== 'string' || !DIGEST.test(input.releaseDigest)))) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '职业包回滚请求无效');
    }
    return this.repository.rollback(input.packId, input.version, input.releaseDigest);
  }

  async setPinned(input: PackPinRequest): Promise<PackInstallState> {
    if (!isRecord(input) || typeof input.packId !== 'string' || !PACK_ID.test(input.packId) || typeof input.pinned !== 'boolean') {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '职业包版本锁定请求无效');
    }
    return this.repository.setPinned(input.packId, input.pinned);
  }

  async active(packId: string): Promise<ProfessionalPackActiveDetails | null> {
    if (typeof packId !== 'string' || !PACK_ID.test(packId)) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '职业包 packId 无效');
    }
    const active = await this.repository.readUsableActive(packId);
    if (!active) return null;
    return {
      origin: clonePackJson(active.origin),
      manifest: clonePackJson(active.manifest),
    };
  }

  async details(origin: ProfessionalPackOrigin): Promise<ProfessionalPackActiveDetails | null> {
    if (!isRecord(origin) || typeof origin.packId !== 'string' || !PACK_ID.test(origin.packId)
      || typeof origin.version !== 'string' || !origin.version || origin.version.length > 64
      || typeof origin.releaseDigest !== 'string' || !DIGEST.test(origin.releaseDigest)
      || !Number.isSafeInteger(origin.checkpointVersion) || origin.checkpointVersion < 1) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '职业包历史 origin 无效');
    }
    const release = await this.repository.readInstalledReleaseForDisplay(clonePackJson(origin));
    if (!release) return null;
    if (release.origin.packId !== origin.packId || release.origin.version !== origin.version
      || release.origin.releaseDigest !== origin.releaseDigest
      || release.origin.checkpointVersion !== origin.checkpointVersion
      || release.manifest.packId !== origin.packId || release.manifest.version !== origin.version
      || release.releaseDigest !== origin.releaseDigest) {
      throw new ProfessionalPackServiceError('ACTIVE_RELEASE_MISMATCH', '已验证职业包与请求的历史 origin 不一致');
    }
    return {
      origin: clonePackJson(release.origin),
      manifest: clonePackJson(release.manifest),
    };
  }
}
