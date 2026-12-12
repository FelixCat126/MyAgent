// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { ProfessionalPackWorkbookCandidate, ProfessionalPackWorkbookRejectedSource } from '../../src/features/packs/api';
import type { PackCapabilityBroker, PackQuickJSExecutor } from '../pack-execution';
import type { ProfessionalPackRepositoryReader } from './types';
import { ProfessionalPackWorkbookDiscoveryService } from './workbookDiscoveryService';

const origin = { packId: 'finance-cn', version: '1.7.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 };
const declaration = {
  id: 'finance-preflight-identify-sources', operation: 'run' as const, purpose: 'preflight' as const,
  steps: [
    { id: 'discover-workbooks', title: 'discover', kind: 'capability' as const, capabilityId: 'workbook.discover', input: { kind: 'reference' as const, source: 'input' as const, path: '$' }, outputKey: 'discovered' },
    { id: 'identify-sources', title: 'identify', kind: 'engine' as const, operation: 'run' as const, input: { kind: 'step' as const, stepId: 'discover-workbooks', path: '$' }, outputKey: 'identified' },
  ],
};

function candidate(): ProfessionalPackWorkbookCandidate {
  return {
    candidateId: 'DISCOVERY-1-1', sourceId: 'SOURCE-1-1', fileId: 'SOURCE-FILE-1',
    path: '/tmp/close.xlsx', fileName: 'close.xlsx', discoverySize: 42, discoverySha256: 'b'.repeat(64),
    sheet: '科目', range: 'A1:E2', hasHeader: true, headerRow: 1,
    headers: ['科目编码', '科目名称', '科目类别', '余额方向', '辅助核算'],
    kind: 'accounts', confidence: 1, mapping: { columns: { accountCode: 'a' } }, missingFields: [],
    reason: '命中必需字段', verification: 'unverified', requiresConfirmation: true,
  };
}

function rejection(): ProfessionalPackWorkbookRejectedSource {
  return {
    rejectionId: 'REJECTION-1-2', code: 'missing-fields', fileId: 'SOURCE-FILE-1',
    path: '/tmp/close.xlsx', fileName: 'close.xlsx', discoverySize: 42, discoverySha256: 'b'.repeat(64),
    sheet: '凭证', range: 'A1:D2', kind: 'vouchers', missingFields: ['lineId', 'date'], reason: '运行前需补全',
  };
}

function fixture(overrides: { declaration?: typeof declaration; checkpoint?: unknown; rejectedSources?: unknown } = {}) {
  const manifest = {
    runtime: { entry: 'dist/engine.js' },
    executions: [overrides.declaration ?? declaration],
    capabilities: [{ id: 'workbook.discover', apiVersion: '1.0.0', permission: 'files.read' }],
  };
  const release = { origin, manifest, files: [{ path: 'dist/engine.js', data: new TextEncoder().encode('globalThis.run=()=>{}') }] };
  const repository: ProfessionalPackRepositoryReader = {
    readActive: vi.fn(), readUsableActive: vi.fn().mockResolvedValue(release as never), readInstalledRelease: vi.fn().mockResolvedValue(release as never),
  };
  const capabilityBroker: PackCapabilityBroker = {
    execute: vi.fn().mockResolvedValue({ requestId: 'discovery-fixed', files: [{ id: 'SOURCE-FILE-1' }] }),
  };
  const quickJSExecutor: PackQuickJSExecutor = vi.fn().mockResolvedValue({
    output: {
      schemaVersion: 1, currentStep: 'source-discovery', discoveryOnly: true,
      requestId: 'discovery-fixed', boundary: '未验真草稿建议', candidates: [candidate()],
      ...(overrides.rejectedSources !== undefined ? { rejectedSources: overrides.rejectedSources } : {}),
      ...(overrides.checkpoint !== undefined ? { ignored: true } : {}),
    },
    ...(overrides.checkpoint !== undefined ? { checkpoint: overrides.checkpoint } : {}),
    warnings: ['未验真草稿建议'],
  });
  const service = new ProfessionalPackWorkbookDiscoveryService({
    repository, checkEntitlement: vi.fn().mockResolvedValue(undefined), capabilityBroker, quickJSExecutor,
    createRequestId: () => 'discovery-fixed',
  });
  return { service, capabilityBroker, quickJSExecutor, repository };
}

const request = {
  packId: 'finance-cn', executionId: 'finance-preflight-identify-sources',
  files: [{ path: '/tmp/close.xlsx', name: 'close.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 42 }],
  grantIds: ['grant-workbook'], expectedOrigin: origin,
};

describe('ProfessionalPackWorkbookDiscoveryService', () => {
  it('executes only the signed two-step preflight with exact origin and grant IDs', async () => {
    const { service, capabilityBroker, quickJSExecutor, repository } = fixture();
    const result = await service.discover(request);
    expect(result).toMatchObject({ requestId: 'discovery-fixed', boundary: '未验真草稿建议', rejectedSources: [], warnings: ['未验真草稿建议'] });
    expect(result.candidates[0].mapping.columns.accountCode).toBe('A');
    expect(repository.readInstalledRelease).toHaveBeenCalledWith(origin);
    expect(vi.mocked(capabilityBroker.execute).mock.calls[0][0]).toMatchObject({
      origin, executionId: 'discovery-fixed', declarationId: 'finance-preflight-identify-sources', stepId: 'discover-workbooks',
      executionPurpose: 'preflight', grantIds: ['grant-workbook'],
      call: { capabilityId: 'workbook.discover', input: { requestId: 'discovery-fixed', sources: [{ id: 'SOURCE-FILE-1', path: '/tmp/close.xlsx' }] } },
    });
    expect(vi.mocked(quickJSExecutor).mock.calls[0][0].invocation).toMatchObject({
      origin, operation: 'run',
      input: { requestId: 'discovery-fixed', operation: 'run', revision: 1, action: 'identify-sources' },
    });
  });

  it('rejects altered signed data flow before reading a source', async () => {
    const altered = structuredClone(declaration);
    altered.steps[1].input = { kind: 'reference', source: 'input', path: '$' } as never;
    const { service, capabilityBroker } = fixture({ declaration: altered });
    await expect(service.discover(request)).rejects.toThrow(/数据流声明不安全/);
    expect(capabilityBroker.execute).not.toHaveBeenCalled();
  });

  it('refuses business checkpoints or malformed candidate boundaries', async () => {
    const { service } = fixture({ checkpoint: { business: true } });
    await expect(service.discover(request)).rejects.toThrow(/非预期 checkpoint/);
  });

  it('projects valid rejected sources without mixing them into candidates', async () => {
    const { service } = fixture({ rejectedSources: [rejection()] });
    const result = await service.discover(request);
    expect(result.candidates).toHaveLength(1);
    expect(result.rejectedSources).toEqual([rejection()]);
  });

  it('fails closed on forged rejection codes and malformed file-level duplicates', async () => {
    const invalidCode = fixture({ rejectedSources: [{ ...rejection(), code: 'invented' }] });
    await expect(invalidCode.service.discover(request)).rejects.toThrow(/排除项结构无效/);
    const invalidDuplicate = fixture({ rejectedSources: [{ ...rejection(), code: 'duplicate-file', duplicateOfFileId: 'SOURCE-FILE-0' }] });
    await expect(invalidDuplicate.service.discover(request)).rejects.toThrow(/重复文件排除项/);
  });
});
