import type {
  GoodsComparisonRow,
  GoodsServiceItem,
  IpQaIssue,
  TrademarkClassificationRecord,
  TrademarkComparisonResult,
  TrademarkImageMetadata,
  TrademarkNormalizationStep,
  TrademarkSign,
} from './types';

export const TRADEMARK_NORMALIZATION_STEPS: readonly TrademarkNormalizationStep[] = [
  'nfkc',
  'remove-unicode-whitespace',
  'latin-lower-case',
];

/** Punctuation and every non-whitespace symbol are deliberately preserved. */
export function normalizeTrademarkText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/\s+/gu, '')
    .replace(/\p{Script=Latin}/gu, (character) => character.toLowerCase());
}

function issue(
  id: string,
  code: string,
  severity: IpQaIssue['severity'],
  message: string,
  relatedIds: readonly string[] = [],
): IpQaIssue {
  return { id, code, severity, message, ...(relatedIds.length ? { relatedIds } : {}) };
}

function validateImage(
  side: 'left' | 'right',
  image: TrademarkImageMetadata | undefined,
  issues: IpQaIssue[],
): void {
  if (!image) {
    issues.push(issue(
      `image-missing:${side}`,
      'IMAGE_NOT_PROVIDED',
      'info',
      `${side === 'left' ? '左' : '右'}侧未提供图样；不进行图样内容比较。`,
    ));
    return;
  }
  const problems: string[] = [];
  if (!image.uri.trim()) problems.push('缺少图样地址');
  if (!Number.isInteger(image.width) || image.width <= 0) problems.push('宽度无效');
  if (!Number.isInteger(image.height) || image.height <= 0) problems.push('高度无效');
  if (!Number.isSafeInteger(image.byteLength) || image.byteLength <= 0) problems.push('字节数无效');
  if (!/^[a-f0-9]{64}$/i.test(image.sha256)) problems.push('SHA-256 格式无效');
  if (problems.length) {
    issues.push(issue(
      `image-metadata:${side}`,
      'INVALID_IMAGE_METADATA',
      'error',
      `${side === 'left' ? '左' : '右'}侧图样元数据：${problems.join('、')}。`,
      [image.source.id],
    ));
  }
}

function validateGoods(
  side: 'left' | 'right',
  items: readonly GoodsServiceItem[],
  issues: IpQaIssue[],
): void {
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) {
      issues.push(issue(
        `goods-duplicate:${side}:${item.id}`,
        'DUPLICATE_GOODS_ITEM_ID',
        'error',
        '商品/服务标识重复；对应比较行仍需人工复核。',
        [item.id],
      ));
    }
    ids.add(item.id);
    if (!Number.isInteger(item.classNumber) || item.classNumber < 1 || item.classNumber > 45) {
      issues.push(issue(
        `goods-class:${side}:${item.id}`,
        'INVALID_CLASS_NUMBER',
        'error',
        '类别必须是 1 至 45 的整数；该项不参与同类交集。',
        [item.id],
      ));
    }
    if (!item.classificationVersion.trim()) {
      issues.push(issue(
        `goods-version:${side}:${item.id}`,
        'CLASSIFICATION_VERSION_REQUIRED',
        'error',
        '分类版本为空；该项不参与精确描述或同类交集。',
        [item.id],
      ));
    }
    if (!item.description.trim()) {
      issues.push(issue(
        `goods-description:${side}:${item.id}`,
        'EMPTY_GOODS_DESCRIPTION',
        'warning',
        '商品/服务描述为空；空白描述不形成精确匹配。',
        [item.id],
      ));
    }
  }
}

function classificationsFor(side: 'left' | 'right', sign: TrademarkSign): TrademarkClassificationRecord[] {
  return sign.goods.map((item) => ({
    side,
    itemId: item.id,
    classNumber: item.classNumber,
    classificationVersion: item.classificationVersion,
  }));
}

function validForComparison(item: GoodsServiceItem): boolean {
  return Number.isInteger(item.classNumber)
    && item.classNumber >= 1
    && item.classNumber <= 45
    && Boolean(item.classificationVersion.trim());
}

function compareGoods(
  left: readonly GoodsServiceItem[],
  right: readonly GoodsServiceItem[],
): { rows: GoodsComparisonRow[]; issues: IpQaIssue[] } {
  const rows: GoodsComparisonRow[] = [];
  const issues: IpQaIssue[] = [];
  for (const leftItem of left) {
    if (!validForComparison(leftItem)) continue;
    for (const rightItem of right) {
      if (!validForComparison(rightItem) || leftItem.classNumber !== rightItem.classNumber) continue;
      if (leftItem.classificationVersion !== rightItem.classificationVersion) {
        issues.push(issue(
          `goods-version-mismatch:${leftItem.id}:${rightItem.id}`,
          'CLASSIFICATION_VERSION_MISMATCH',
          'warning',
          `类别 ${leftItem.classNumber} 的分类版本不同（${leftItem.classificationVersion} / ${rightItem.classificationVersion}），未合并为同类或精确描述结果。`,
          [leftItem.id, rightItem.id],
        ));
        continue;
      }
      const leftNormalizedDescription = normalizeTrademarkText(leftItem.description);
      const rightNormalizedDescription = normalizeTrademarkText(rightItem.description);
      const exact = Boolean(leftNormalizedDescription)
        && leftNormalizedDescription === rightNormalizedDescription;
      rows.push({
        id: `goods:${leftItem.id}:${rightItem.id}`,
        kind: exact ? 'exact-description' : 'same-class-intersection',
        classNumber: leftItem.classNumber,
        classificationVersion: leftItem.classificationVersion,
        leftItemId: leftItem.id,
        rightItemId: rightItem.id,
        leftDescription: leftItem.description,
        rightDescription: rightItem.description,
        leftNormalizedDescription,
        rightNormalizedDescription,
        sources: [...leftItem.sources, ...rightItem.sources],
      });
    }
  }
  return { rows, issues };
}

/** Deterministic text/goods comparison only. Image bytes and metadata are never synthesized. */
export function compareTrademarkSigns(
  left: TrademarkSign,
  right: TrademarkSign,
): TrademarkComparisonResult {
  const issues: IpQaIssue[] = [];
  validateImage('left', left.image, issues);
  validateImage('right', right.image, issues);
  validateGoods('left', left.goods, issues);
  validateGoods('right', right.goods, issues);

  const hasLeftText = Boolean(left.text?.trim());
  const hasRightText = Boolean(right.text?.trim());
  if (!hasLeftText || !hasRightText) {
    issues.push(issue(
      'trademark-text-missing',
      'TEXT_COMPARISON_UNAVAILABLE',
      'info',
      '至少一侧未提供非空文字，文字比较状态保持未知。',
      [left.id, right.id],
    ));
  }
  const leftNormalized = hasLeftText ? normalizeTrademarkText(left.text!) : undefined;
  const rightNormalized = hasRightText ? normalizeTrademarkText(right.text!) : undefined;
  const text = {
    status: leftNormalized === undefined || rightNormalized === undefined
      ? 'unknown' as const
      : leftNormalized === rightNormalized ? 'same' as const : 'different' as const,
    ...(left.text !== undefined ? { leftOriginal: left.text } : {}),
    ...(right.text !== undefined ? { rightOriginal: right.text } : {}),
    ...(leftNormalized !== undefined ? { leftNormalized } : {}),
    ...(rightNormalized !== undefined ? { rightNormalized } : {}),
    normalization: TRADEMARK_NORMALIZATION_STEPS,
  };
  const goods = compareGoods(left.goods, right.goods);
  issues.push(...goods.issues);

  return {
    kind: 'trademark',
    left,
    right,
    text,
    goodsRows: goods.rows,
    classifications: [...classificationsFor('left', left), ...classificationsFor('right', right)],
    issues,
    disclaimer: '仅比较明确规范化文字、商品描述和同类交集；图样仅保留真实元数据。',
  };
}

export const compareTrademarkMaterials = compareTrademarkSigns;
