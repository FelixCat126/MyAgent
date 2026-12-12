import { normalizeTrademarkText } from './trademarkComparison';

export interface TrademarkTextMetrics {
  leftNormalized: string;
  rightNormalized: string;
  levenshteinDistance: number;
  normalizedSimilarity: number;
  longestCommonSubstring: string;
  jaccardCharSimilarity: number;
  reviewHint: 'identical-normalized' | 'high-lexical-overlap' | 'moderate-lexical-overlap' | 'low-lexical-overlap';
}

function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function levenshteinDistance(a: string, b: string): number {
  const left = Array.from(a);
  const right = Array.from(b);
  const m = left.length;
  const n = right.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

export function longestCommonSubstring(a: string, b: string): string {
  const left = Array.from(a);
  const right = Array.from(b);
  let bestLen = 0;
  let bestEnd = 0;
  const dp = new Array<number>(right.length + 1).fill(0);
  for (let i = 1; i <= left.length; i += 1) {
    for (let j = right.length; j >= 1; j -= 1) {
      if (left[i - 1] === right[j - 1]) {
        dp[j] = dp[j - 1] + 1;
        if (dp[j] > bestLen) {
          bestLen = dp[j];
          bestEnd = i;
        }
      } else {
        dp[j] = 0;
      }
    }
  }
  return left.slice(bestEnd - bestLen, bestEnd).join('');
}

export function computeTrademarkTextMetrics(leftRaw: string, rightRaw: string): TrademarkTextMetrics {
  const leftNormalized = normalizeTrademarkText(leftRaw);
  const rightNormalized = normalizeTrademarkText(rightRaw);
  const maxLen = Math.max(Array.from(leftNormalized).length, Array.from(rightNormalized).length);
  const dist = levenshteinDistance(leftNormalized, rightNormalized);
  const normalizedSimilarity = maxLen === 0 ? 1 : round4(1 - dist / maxLen);
  const lcs = longestCommonSubstring(leftNormalized, rightNormalized);

  const leftSet = new Set(Array.from(leftNormalized));
  const rightSet = new Set(Array.from(rightNormalized));
  const union = new Set([...leftSet, ...rightSet]);
  let intersection = 0;
  for (const ch of leftSet) if (rightSet.has(ch)) intersection += 1;
  const jaccardCharSimilarity = union.size === 0 ? 1 : round4(intersection / union.size);

  const reviewHint: TrademarkTextMetrics['reviewHint'] =
    leftNormalized === rightNormalized ? 'identical-normalized'
      : normalizedSimilarity >= 0.7 || jaccardCharSimilarity >= 0.7 ? 'high-lexical-overlap'
        : normalizedSimilarity >= 0.4 ? 'moderate-lexical-overlap'
          : 'low-lexical-overlap';

  return {
    leftNormalized,
    rightNormalized,
    levenshteinDistance: dist,
    normalizedSimilarity,
    longestCommonSubstring: lcs,
    jaccardCharSimilarity,
    reviewHint,
  };
}
