import type { PackUiControl } from '../packs/types';
import { professionalPackResultEnvelope } from '../packs/resultEnvelope';
import type { ProfessionalPackResultEnvelope } from '../packs/types';
import { getWorkspaceValue } from './workspaceData';
import { isRecord, isResultControl, type ResultLookup } from './workspaceModel';

const CONTROLLED_CHECKPOINT_RESULT_PATHS: Readonly<Record<string, string>> = {
  'checkpoint.publications': 'result.publications',
  'checkpoint.deliveryPreparations': 'result.deliveryPreparations',
};

const EXPLICIT_ENVELOPE_FIELDS = new Set(['revision', 'currentStep', 'issues', 'reviewSummary', 'deliveryPreparations', 'publications']);

export function containsResultControl(controls: PackUiControl[]): boolean {
  return controls.some((control) => isResultControl(control)
    || (control.kind === 'array' && containsResultControl(control.itemFields)));
}

function resultOutputPathCandidates(path: string): string[] {
  const candidates = [path];
  for (const prefix of ['output.', 'delivery.', 'latest.']) {
    if (path.startsWith(prefix) && path.length > prefix.length) candidates.push(path.slice(prefix.length));
  }
  const controlledCheckpointField = CONTROLLED_CHECKPOINT_RESULT_PATHS[path];
  if (controlledCheckpointField) candidates.push(controlledCheckpointField);
  return [...new Set(candidates)];
}

function publicationAwareValue(container: unknown, path: string, value: unknown, preserve: boolean): unknown {
  if (!preserve || !isRecord(container)) return value;
  const segments = path.split('.');
  const isArtifactCollection = segments.at(-1) === 'artifacts' || segments.at(-1) === 'files';
  if (!isArtifactCollection) return value;
  const parent = segments.length > 1 ? getWorkspaceValue(container, segments.slice(0, -1).join('.')) : container;
  return isRecord(parent) && parent.published === true ? parent : value;
}

function readEnvelopeCandidate(
  envelope: ProfessionalPackResultEnvelope,
  candidate: string,
  preservePublicationReceipt: boolean,
): ResultLookup {
  const lookups: Array<{ container: unknown; path: string }> = [];
  if (candidate === 'result') lookups.push({ container: envelope, path: 'result' });
  else if (candidate.startsWith('result.')) {
    const nestedPath = candidate.slice('result.'.length);
    if (EXPLICIT_ENVELOPE_FIELDS.has(nestedPath.split('.')[0])) lookups.push({ container: envelope, path: nestedPath });
    lookups.push({ container: envelope.result, path: nestedPath });
  } else {
    lookups.push({ container: envelope, path: candidate }, { container: envelope.result, path: candidate });
  }
  for (const lookup of lookups) {
    const value = getWorkspaceValue(lookup.container, lookup.path);
    if (value === undefined) continue;
    return { found: true, value: publicationAwareValue(lookup.container, lookup.path, value, preservePublicationReceipt) };
  }
  return { found: false };
}

function readExplicitEnvelopeResult(result: unknown, path: string, preservePublicationReceipt: boolean): ResultLookup {
  const envelope = professionalPackResultEnvelope(result);
  if (!envelope) return { found: false };
  for (const candidate of resultOutputPathCandidates(path)) {
    if (candidate === 'checkpoint' || candidate.startsWith('checkpoint.')) continue;
    const match = readEnvelopeCandidate(envelope, candidate, preservePublicationReceipt);
    if (match.found) return match;
  }
  return { found: false };
}

/**
 * Prefer the explicit public envelope, then read legacy result shapes and
 * task.result.outputs. Only two controlled checkpoint projections are
 * addressable; full or nested execution checkpoints are never searched.
 */
export function readResultValue(result: unknown, path: string, preservePublicationReceipt = false): ResultLookup {
  const controlledCheckpoint = Object.prototype.hasOwnProperty.call(CONTROLLED_CHECKPOINT_RESULT_PATHS, path);
  if (path.split('.').includes('checkpoint') && !controlledCheckpoint) return { found: false };
  if (isRecord(result) && isRecord(result.outputs) && path.startsWith('output.')) {
    const outputPath = path.slice('output.'.length);
    const [outputKey, ...segments] = outputPath.split('.');
    if (Object.prototype.hasOwnProperty.call(result.outputs, outputKey)) {
      const output = result.outputs[outputKey];
      if (!segments.length) return { found: true, value: output };
      const nestedPath = segments.join('.');
      const direct = getWorkspaceValue(output, nestedPath);
      if (direct !== undefined) return { found: true, value: publicationAwareValue(output, nestedPath, direct, preservePublicationReceipt) };
      if (isRecord(output) && Object.prototype.hasOwnProperty.call(output, 'output')) {
        const nested = getWorkspaceValue(output.output, nestedPath);
        if (nested !== undefined) return { found: true, value: publicationAwareValue(output.output, nestedPath, nested, preservePublicationReceipt) };
      }
    }
  }
  const explicit = readExplicitEnvelopeResult(result, path, preservePublicationReceipt);
  if (professionalPackResultEnvelope(result)) return explicit;
  const direct = getWorkspaceValue(result, path);
  if (direct !== undefined) {
    return { found: true, value: publicationAwareValue(result, path, direct, preservePublicationReceipt) };
  }
  if (isRecord(result) && Object.prototype.hasOwnProperty.call(result, 'output')) {
    const legacyOutput = getWorkspaceValue(result.output, path);
    if (legacyOutput !== undefined) {
      return { found: true, value: publicationAwareValue(result.output, path, legacyOutput, preservePublicationReceipt) };
    }
  }
  if (!isRecord(result) || !isRecord(result.outputs)) return { found: false };

  const candidates = resultOutputPathCandidates(path);
  const outputs = Object.entries(result.outputs);
  const resolved = (output: unknown, candidate: string): ResultLookup => {
    const value = getWorkspaceValue(output, candidate);
    if (value !== undefined) {
      return { found: true, value: publicationAwareValue(output, candidate, value, preservePublicationReceipt) };
    }
    if (isRecord(output) && Object.prototype.hasOwnProperty.call(output, 'output')) {
      const nested = getWorkspaceValue(output.output, candidate);
      if (nested !== undefined) {
        return { found: true, value: publicationAwareValue(output.output, candidate, nested, preservePublicationReceipt) };
      }
    }
    return { found: false };
  };

  for (let index = outputs.length - 1; index >= 0; index -= 1) {
    const [outputKey, output] = outputs[index];
    for (const candidate of candidates) {
      if (candidate === outputKey) return { found: true, value: output };
      if (!candidate.startsWith(`${outputKey}.`)) continue;
      const match = resolved(output, candidate.slice(outputKey.length + 1));
      if (match.found) return match;
    }
  }

  for (let index = outputs.length - 1; index >= 0; index -= 1) {
    const output = outputs[index][1];
    for (const candidate of candidates) {
      const match = resolved(output, candidate);
      if (match.found) return match;
    }
  }
  return { found: false };
}

/** Generic diagnostics must not become a side channel for sealed execution state. */
export function publicResultData(value: unknown, depth = 0, ancestors = new WeakSet<object>()): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth > 64 || ancestors.has(value)) return undefined;
  if (!Array.isArray(value) && !isRecord(value)) return undefined;
  ancestors.add(value);
  if (Array.isArray(value)) {
    const result = value.map((item) => publicResultData(item, depth + 1, ancestors) ?? null);
    ancestors.delete(value);
    return result;
  }
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'checkpoint') continue;
    const publicChild = publicResultData(child, depth + 1, ancestors);
    if (publicChild !== undefined) result[key] = publicChild;
  }
  ancestors.delete(value);
  return result;
}
