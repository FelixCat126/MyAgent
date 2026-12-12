import { describe, expect, it } from 'vitest';
import { confirmTrademarkSign, reviseTrademarkSign } from './review';
import { compareTrademarkSigns, normalizeTrademarkText } from './trademarkComparison';
import type {
  GoodsServiceItem,
  IpSourceRef,
  TrademarkImageMetadata,
  TrademarkSign,
} from './types';

const source: IpSourceRef = { id: 'trademark-source', quality: 'original' };

function goods(patch: Partial<GoodsServiceItem> = {}): GoodsServiceItem {
  return {
    id: 'goods-1',
    description: '计算机软件',
    classNumber: 9,
    classificationVersion: 'NCL-12-2026',
    sources: [source],
    ...patch,
  };
}

function sign(patch: Partial<TrademarkSign> = {}): TrademarkSign {
  return {
    id: 'sign-1',
    text: '示例文字',
    goods: [goods()],
    sources: [source],
    revision: 1,
    ...patch,
  };
}

function image(patch: Partial<TrademarkImageMetadata> = {}): TrademarkImageMetadata {
  return {
    uri: 'file:///evidence/mark.png',
    mimeType: 'image/png',
    width: 640,
    height: 480,
    byteLength: 12345,
    sha256: 'a'.repeat(64),
    source: { id: 'image-source', quality: 'original', mimeType: 'image/png' },
    ...patch,
  };
}

describe('explicit trademark text normalization', () => {
  it('normalizes NFKC width, Unicode whitespace and Latin case', () => {
    const left = sign({ text: 'ＡＢＣ　１２３' });
    const right = sign({ id: 'sign-2', text: ' abc123\n' });
    const result = compareTrademarkSigns(left, right);
    expect(result.text).toMatchObject({
      status: 'same',
      leftNormalized: 'abc123',
      rightNormalized: 'abc123',
      normalization: ['nfkc', 'remove-unicode-whitespace', 'latin-lower-case'],
    });
  });

  it('normalizes Latin case beyond ASCII while leaving other scripts untouched', () => {
    const result = compareTrademarkSigns(
      sign({ text: 'ÉCOLE 中文' }),
      sign({ id: 'sign-2', text: 'école中文' }),
    );
    expect(result.text.status).toBe('same');
    expect(result.text.leftNormalized).toBe('école中文');
  });

  it('preserves punctuation instead of silently deleting it', () => {
    expect(normalizeTrademarkText('ＡＢ－Ｃ')).toBe('ab-c');
    const result = compareTrademarkSigns(
      sign({ text: 'AB-C' }),
      sign({ id: 'sign-2', text: 'abc' }),
    );
    expect(result.text.status).toBe('different');
    expect(result.text.leftNormalized).toBe('ab-c');
    expect(result.text.rightNormalized).toBe('abc');
  });

  it('keeps text comparison unknown when either sign has no non-empty text', () => {
    const result = compareTrademarkSigns(
      sign({ text: '  ' }),
      sign({ id: 'sign-2', text: undefined, image: image() }),
    );
    expect(result.text.status).toBe('unknown');
    expect(result.text.leftNormalized).toBeUndefined();
    expect(result.issues.map((item) => item.code)).toContain('TEXT_COMPARISON_UNAVAILABLE');
  });

  it('revokes sign confirmation after an edit', () => {
    const confirmed = confirmTrademarkSign(sign(), { reviewer: 'user' });
    const revised = reviseTrademarkSign(confirmed, { text: '新文字' });
    expect(revised.revision).toBe(2);
    expect(revised.review).toEqual({ status: 'pending', subjectRevision: 2 });
  });
});

describe('goods descriptions and classification versions', () => {
  it('reports exact normalized descriptions only within the same class and version', () => {
    const left = sign({ goods: [goods({ description: 'ＣＯＭＰＵＴＥＲ 软件' })] });
    const right = sign({ id: 'sign-2', goods: [goods({ id: 'goods-r', description: 'computer软件' })] });
    const result = compareTrademarkSigns(left, right);
    expect(result.goodsRows).toHaveLength(1);
    expect(result.goodsRows[0]).toMatchObject({
      kind: 'exact-description',
      classNumber: 9,
      classificationVersion: 'NCL-12-2026',
    });
  });

  it('reports same-class intersection without pretending different goods are exact matches', () => {
    const left = sign({ goods: [goods({ description: '计算机软件' })] });
    const right = sign({ id: 'sign-2', goods: [goods({ id: 'goods-r', description: '集成电路' })] });
    const result = compareTrademarkSigns(left, right);
    expect(result.goodsRows[0].kind).toBe('same-class-intersection');
    expect(result.goodsRows[0].leftDescription).toBe('计算机软件');
    expect(result.goodsRows[0].rightDescription).toBe('集成电路');
  });

  it('does not create an intersection across different classes', () => {
    const left = sign({ goods: [goods({ classNumber: 9 })] });
    const right = sign({ id: 'sign-2', goods: [goods({ id: 'goods-r', classNumber: 42 })] });
    expect(compareTrademarkSigns(left, right).goodsRows).toEqual([]);
  });

  it('retains both classification versions and refuses to merge across them', () => {
    const left = sign({ goods: [goods({ classificationVersion: 'NCL-11-2025' })] });
    const right = sign({ id: 'sign-2', goods: [goods({ id: 'goods-r', classificationVersion: 'NCL-12-2026' })] });
    const result = compareTrademarkSigns(left, right);
    expect(result.goodsRows).toEqual([]);
    expect(result.classifications.map((item) => item.classificationVersion)).toEqual([
      'NCL-11-2025',
      'NCL-12-2026',
    ]);
    expect(result.issues.map((item) => item.code)).toContain('CLASSIFICATION_VERSION_MISMATCH');
  });

  it('does not form an exact match from two empty descriptions', () => {
    const left = sign({ goods: [goods({ description: ' ' })] });
    const right = sign({ id: 'sign-2', goods: [goods({ id: 'goods-r', description: '' })] });
    const result = compareTrademarkSigns(left, right);
    expect(result.goodsRows[0].kind).toBe('same-class-intersection');
    expect(result.issues.filter((item) => item.code === 'EMPTY_GOODS_DESCRIPTION')).toHaveLength(2);
  });
});

describe('real image metadata and output boundaries', () => {
  it('retains PNG/JPEG metadata without generating visual judgments', () => {
    const png = image();
    const jpeg = image({
      uri: 'file:///evidence/mark.jpg',
      mimeType: 'image/jpeg',
      width: 300,
      height: 300,
      sha256: 'b'.repeat(64),
      source: { id: 'jpeg-source', quality: 'verified-copy' },
    });
    const result = compareTrademarkSigns(
      sign({ image: png }),
      sign({ id: 'sign-2', image: jpeg }),
    );
    expect(result.left.image).toBe(png);
    expect(result.right.image).toBe(jpeg);
    expect(result.left.image?.width).toBe(640);
    expect(result.right.image?.mimeType).toBe('image/jpeg');
    expect(result).not.toHaveProperty('similarity');
    expect(result).not.toHaveProperty('confusion');
    expect(result).not.toHaveProperty('registrability');
    expect(result).not.toHaveProperty('registrationValidity');
  });

  it('flags missing or invalid image metadata instead of manufacturing a placeholder', () => {
    const missing = compareTrademarkSigns(sign(), sign({ id: 'sign-2' }));
    expect(missing.issues.filter((item) => item.code === 'IMAGE_NOT_PROVIDED')).toHaveLength(2);
    expect(missing.left.image).toBeUndefined();

    const invalid = compareTrademarkSigns(
      sign({ image: image({ width: 0, byteLength: -1, sha256: 'not-a-hash' }) }),
      sign({ id: 'sign-2', image: image() }),
    );
    expect(invalid.issues.map((item) => item.code)).toContain('INVALID_IMAGE_METADATA');
  });
});
