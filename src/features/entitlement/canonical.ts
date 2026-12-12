import type { ProductLicenseDocument } from './types';

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== undefined).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, normalize(item)]));
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalize(value));
}

export function licensePayload(document: ProductLicenseDocument): string {
  const { signature: _signature, ...payload } = document;
  return canonicalJson(payload);
}

export function assertIsoDate(value: unknown, field: string, optional = false): asserts value is string {
  if (optional && value === undefined) return;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new Error(`${field} 不是有效时间`);
}
