/**
 * CJK + Latin hybrid token estimator for desktop composer & context hints.
 * Chinese/Japanese/Korean ideographs average ~0.7 tokens/char in modern BPE tokenizers,
 * while ASCII/Latin words average ~0.28 tokens/char.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf) || (code >= 0x3000 && code <= 0x303f)) {
      cjk += 1;
    } else {
      other += 1;
    }
  }
  return Math.max(1, Math.round(cjk * 0.72 + other * 0.28));
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
