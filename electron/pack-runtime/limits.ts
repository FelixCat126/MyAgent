import type { PackRuntimeDeclaration } from '../../src/features/packs/types';
import { PackEngineError } from './errors';

/** Host limits are ceilings, even when a signed manifest requests more. */
export const PACK_ENGINE_HOST_LIMITS = Object.freeze({
  memoryBytes: 64 * 1024 * 1024,
  timeoutMs: 5_000,
  maxOutputBytes: 1024 * 1024,
  maxInputBytes: 1024 * 1024,
  maxCodeBytes: 1024 * 1024,
  maxJsonDepth: 100,
  maxJsonNodes: 100_000,
  maxStackBytes: 1024 * 1024,
});

export interface EffectivePackEngineLimits {
  memoryBytes: number;
  timeoutMs: number;
  maxOutputBytes: number;
}

function positiveInteger(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new PackEngineError('INVALID_MANIFEST', `runtime.${field} must be a positive safe integer`);
  }
  return value;
}

export function resolvePackEngineLimits(runtime: PackRuntimeDeclaration): EffectivePackEngineLimits {
  if (runtime.kind !== 'quickjs') {
    throw new PackEngineError('UNSUPPORTED_RUNTIME', `Unsupported pack runtime: ${String(runtime.kind)}`);
  }

  return {
    memoryBytes: Math.min(
      positiveInteger(runtime.memoryBytes, 'memoryBytes'),
      PACK_ENGINE_HOST_LIMITS.memoryBytes,
    ),
    timeoutMs: Math.min(
      positiveInteger(runtime.timeoutMs, 'timeoutMs'),
      PACK_ENGINE_HOST_LIMITS.timeoutMs,
    ),
    maxOutputBytes: Math.min(
      positiveInteger(runtime.maxOutputBytes, 'maxOutputBytes'),
      PACK_ENGINE_HOST_LIMITS.maxOutputBytes,
    ),
  };
}
