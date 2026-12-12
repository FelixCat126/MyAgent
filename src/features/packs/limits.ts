export interface ProfessionalPackLimits {
  maxEnvelopeBytes: number;
  maxManifestBytes: number;
  maxArchiveBytes: number;
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
  maxDepth: number;
  maxNodes: number;
}

/** Hard upper bounds. Callers may lower these limits, never raise them. */
export const PROFESSIONAL_PACK_LIMITS: Readonly<ProfessionalPackLimits> = Object.freeze({
  maxEnvelopeBytes: 6 * 1024 * 1024,
  maxManifestBytes: 4 * 1024 * 1024,
  maxArchiveBytes: 64 * 1024 * 1024,
  maxFiles: 256,
  maxFileBytes: 16 * 1024 * 1024,
  maxTotalBytes: 64 * 1024 * 1024,
  maxDepth: 24,
  maxNodes: 30_000,
});

export function professionalPackLimits(overrides: Partial<ProfessionalPackLimits> = {}): ProfessionalPackLimits {
  const result = { ...PROFESSIONAL_PACK_LIMITS };
  for (const key of Object.keys(result) as Array<keyof ProfessionalPackLimits>) {
    const requested = overrides[key];
    if (requested === undefined) continue;
    if (!Number.isSafeInteger(requested) || requested <= 0) throw new Error(`Invalid professional pack limit: ${key}`);
    result[key] = Math.min(result[key], requested);
  }
  return result;
}
