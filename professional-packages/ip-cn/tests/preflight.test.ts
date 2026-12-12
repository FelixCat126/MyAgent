import { describe, expect, it } from 'vitest';
import {
  IP_CN_TRADEMARK_PREFLIGHT_ACTION,
  type IpCnEngineOutput,
  type IpCnTrademarkPreflightOutput,
  type IpCnTrademarkPreflightRequest,
  run,
} from '../index';
import { trademarkInput } from './fixtures';

const INVOKE = run as unknown as (input: unknown, checkpoint?: unknown) => IpCnTrademarkPreflightOutput;

function preflightRequest(): IpCnTrademarkPreflightRequest {
  const input = trademarkInput();
  for (const sign of [input.left, input.right]) sign.image!.source.sha256 = sign.image!.sha256;
  input.right.image!.mimeType = 'image/jpeg';
  input.right.image!.source.mimeType = 'image/jpeg';
  return {
    action: IP_CN_TRADEMARK_PREFLIGHT_ACTION,
    engineRequest: { schemaVersion: 1, kind: 'trademark', operation: 'run', input },
    frozenMaterials: [
      { sourceId: 'left-image', path: '/snapshots/left.png', originalPath: '/authorized/left-secret.png', size: 68, sha256: 'b'.repeat(64) },
      { sourceId: 'right-image', path: '/snapshots/right.jpg', originalPath: '/authorized/right-secret.jpg', size: 68, sha256: 'b'.repeat(64) },
    ],
  };
}

describe('trademark-only real material preflight', () => {
  it('reuses comparison and QA while returning only redacted statuses, aggregates and real image metadata', () => {
    const request = preflightRequest();
    const before = JSON.stringify(request);
    const result = run(request);

    expect(result.output).toMatchObject({
      currentStep: 'preflight', preflightOnly: true, kind: 'trademark', revision: 1,
      text: { status: 'same' },
      goods: { status: 'exact-description', leftItemCount: 1, rightItemCount: 1, comparisonRowCount: 1, exactDescriptionCount: 1 },
      images: {
        left: { mimeType: 'image/png', width: 1, height: 1, byteLength: 68, sha256: 'b'.repeat(64) },
        right: { mimeType: 'image/jpeg', width: 1, height: 1, byteLength: 68, sha256: 'b'.repeat(64) },
      },
      sourceQuality: { left: { 'verified-copy': 3 }, right: { 'verified-copy': 3 } },
      boundary: {
        imageSimilarity: 'not-performed', confusionAssessment: 'not-performed', legalConclusion: 'not-provided',
        checkpointCreated: false, reportCreated: false, deliveryCreated: false, publicationCreated: false, externalSubmission: false,
      },
    });
    expect(Object.keys(result.output).sort()).toEqual([
      'boundary', 'counts', 'currentStep', 'goods', 'images', 'issues', 'kind', 'preflightOnly', 'revision', 'sourceQuality', 'text', 'warnings',
    ].sort());
    expect(result).not.toHaveProperty('checkpoint');
    expect(result.checkpoint).toBeUndefined();
    for (const key of ['input', 'result', 'qa', 'sources', 'report', 'workbook', 'documentModel', 'delivery', 'publications', 'publication']) {
      expect(result.output).not.toHaveProperty(key);
    }
    expect(result.warnings).toContain('TRADEMARK_PREFLIGHT_ONLY');
    expect(JSON.stringify(request)).toBe(before);

    const serialized = JSON.stringify(result);
    for (const forbidden of [
      '云 岭Ａ', '云岭a', 'leftOriginal', 'rightOriginal', 'leftNormalized', 'rightNormalized',
      '广告宣传', '核验副本', '原材料文字', 'file://', '/authorized/', '/snapshots/', 'originalPath', 'snapshotPath',
      'left-image', 'right-image', 'SOURCE-1', 'uri', 'locator', 'excerpt', 'published', 'similarityScore', 'confusionLikelihood',
    ]) expect(serialized).not.toContain(forbidden);
  });

  it('requires both real host-decoded PNG/JPEG images and rejects a missing side', () => {
    const missing = preflightRequest();
    delete missing.engineRequest.input.right.image;
    expect(() => run(missing)).toThrow(/左右 PNG\/JPEG|缺少 right/);

    const wrongMime = preflightRequest();
    wrongMime.engineRequest.input.left.image!.mimeType = 'image/gif' as 'image/png';
    expect(() => run(wrongMime)).toThrow(/真实 PNG\/JPEG/);

    const mismatch = preflightRequest();
    mismatch.engineRequest.input.left.image!.sha256 = 'c'.repeat(64);
    mismatch.engineRequest.input.left.image!.source.sha256 = 'c'.repeat(64);
    expect(() => run(mismatch)).toThrow(/冻结字节不一致/);
  });

  it('does not fall back to structured JSON or image metadata without the freeze envelope', () => {
    const request = preflightRequest() as Partial<IpCnTrademarkPreflightRequest>;
    delete request.frozenMaterials;
    expect(() => INVOKE(request)).toThrow(/host\.material\.freeze|结构化 JSON 不能冒充/);

    const noMaterials = preflightRequest();
    noMaterials.frozenMaterials = [];
    expect(() => run(noMaterials)).toThrow(/真实材料|结构化 JSON/);

    const unbound = preflightRequest();
    unbound.frozenMaterials = unbound.frozenMaterials.filter((material) => material.sourceId === 'left-image');
    expect(() => run(unbound)).toThrow(/真实材料|冻结材料/);
  });

  it('rejects non-run and every checkpoint before ordinary lineage creation', () => {
    const ordinary = run({
      schemaVersion: 1, kind: 'trademark', operation: 'run', input: trademarkInput(),
    }) as IpCnEngineOutput;
    expect(() => INVOKE(preflightRequest(), ordinary.checkpoint)).toThrow(/不接受 checkpoint/);

    const revise = preflightRequest();
    revise.engineRequest.operation = 'revise' as 'run';
    expect(() => run(revise)).toThrow(/全新的 run|非 run/);

    const patent = preflightRequest();
    patent.engineRequest.kind = 'patent' as 'trademark';
    expect(() => run(patent)).toThrow(/trademark/);
  });

  it('projects source warning codes and quality states without warning messages or source locators', () => {
    const request = preflightRequest();
    request.engineRequest.input.left.sources = [{
      ...request.engineRequest.input.left.sources[0]!, quality: 'ocr', ocr: true, truncated: true,
    }];
    const result = run(request);
    expect(result.output.warnings).toEqual(expect.arrayContaining([{ code: 'ocr' }, { code: 'truncation' }]));
    expect(result.output.sourceQuality.left).toMatchObject({ ocr: 1 });
    expect(result.warnings).toEqual(expect.arrayContaining(['SOURCE_WARNING:ocr', 'SOURCE_WARNING:truncation']));
    expect(JSON.stringify(result)).not.toContain('来源包含 OCR');
  });
});
