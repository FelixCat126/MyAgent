import type { ProfessionalPackResultEnvelope } from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isProfessionalPackResultEnvelope(value: unknown): value is ProfessionalPackResultEnvelope {
  return isRecord(value) && value.schemaVersion === 1
    && Object.prototype.hasOwnProperty.call(value, 'result');
}

/**
 * Finds the newest explicit public result envelope. Sealed checkpoints and task
 * input are deliberately not searched; legacy output shapes remain the caller's
 * compatibility concern when no envelope exists.
 */
export function professionalPackResultEnvelope(result: unknown): ProfessionalPackResultEnvelope | undefined {
  const candidates: unknown[] = [];
  if (isRecord(result) && isRecord(result.outputs)) {
    for (const output of Object.values(result.outputs).reverse()) {
      candidates.push(output);
      if (isRecord(output)) candidates.push(output.output, output.result);
    }
  } else {
    candidates.push(result);
    if (isRecord(result)) candidates.push(result.output, result.result);
  }
  return candidates.find(isProfessionalPackResultEnvelope);
}
