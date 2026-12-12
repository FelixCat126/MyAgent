import packJson from './pack.json';
import type { ProfessionalPackBundleManifest } from './pack-types';

/** Typed view of the exact JSON shipped to the host; build.mjs refreshes file hashes. */
export const FINANCE_CN_PACK_MANIFEST = packJson as ProfessionalPackBundleManifest;
export const financeCnPackManifest = FINANCE_CN_PACK_MANIFEST;

export { FINANCE_CN_ROLE_PACK, FINANCE_CN_MANIFEST } from './role-pack-source';
export type { ProfessionalPackBundleManifest } from './pack-types';
