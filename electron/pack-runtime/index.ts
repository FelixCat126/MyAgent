import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type {
  PackEngineInvocation,
  PackEngineOutput,
  ProfessionalPackBundleManifest,
} from '../../src/features/packs/types';
import { PackEngineError, type PackEngineErrorCode } from './errors';
import {
  PACK_ENGINE_HOST_LIMITS,
  resolvePackEngineLimits,
  type EffectivePackEngineLimits,
} from './limits';

export interface ExecutePackEngineRequest {
  /** JavaScript source supplied directly by the verified caller, never a pack-directory path. */
  code: string;
  manifest: ProfessionalPackBundleManifest;
  invocation: PackEngineInvocation;
  signal?: AbortSignal;
}

type WorkerMessage =
  | { type: 'ready' }
  | { type: 'result'; serialized: string }
  | { type: 'error'; error: { code: PackEngineErrorCode; message: string } };

const textEncoder = new TextEncoder();
const STARTUP_TIMEOUT_MS = 5_000;
const TERMINATION_TIMEOUT_MS = 5_000;
const workerErrorCodes = new Set<PackEngineErrorCode>([
  'ABORTED',
  'TIMED_OUT',
  'MEMORY_LIMIT_EXCEEDED',
  'OUTPUT_LIMIT_EXCEEDED',
  'UNHANDLED_PROMISE',
  'INVALID_OUTPUT',
  'EXECUTION_FAILED',
]);

function byteLength(value: string): number {
  return textEncoder.encode(value).byteLength;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new PackEngineError('ABORTED', 'Pack execution was aborted');
  }
}

function invalidInput(message: string): never {
  throw new PackEngineError('INVALID_INPUT', `Invocation input is not bounded JSON: ${message}`);
}

/**
 * Make a plain JSON copy before entering the worker/WASM boundary. Besides
 * enforcing the input budget, this excludes accessors, class instances and
 * host prototypes from the guest.
 */
function serializeInput(value: unknown): string {
  const ancestors = new Set<object>();
  let nodes = 0;

  const copy = (current: unknown, depth: number): unknown => {
    nodes += 1;
    if (nodes > PACK_ENGINE_HOST_LIMITS.maxJsonNodes) invalidInput('too many values');
    if (depth > PACK_ENGINE_HOST_LIMITS.maxJsonDepth) invalidInput('nested too deeply');

    if (current === null || typeof current === 'string' || typeof current === 'boolean') return current;
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) invalidInput('numbers must be finite');
      return current;
    }
    if (typeof current !== 'object') invalidInput(`unsupported type ${typeof current}`);
    if (ancestors.has(current)) invalidInput('cyclic reference');

    const isArray = Array.isArray(current);
    const prototype = Object.getPrototypeOf(current) as object | null;
    if (!isArray && prototype !== Object.prototype && prototype !== null) {
      invalidInput('only plain objects and arrays are allowed');
    }

    ancestors.add(current);
    try {
      if (isArray) {
        const result: unknown[] = [];
        for (let index = 0; index < current.length; index += 1) {
          const descriptor = Object.getOwnPropertyDescriptor(current, String(index));
          if (!descriptor || !('value' in descriptor)) invalidInput('array holes and accessors are not allowed');
          result.push(copy(descriptor.value, depth + 1));
        }
        return result;
      }

      const result = Object.create(null) as Record<string, unknown>;
      for (const key of Object.keys(current)) {
        const descriptor = Object.getOwnPropertyDescriptor(current, key);
        if (!descriptor || !('value' in descriptor)) invalidInput('accessors are not allowed');
        result[key] = copy(descriptor.value, depth + 1);
      }
      return result;
    } finally {
      ancestors.delete(current);
    }
  };

  const serialized = JSON.stringify(copy(value, 0));
  if (serialized === undefined) invalidInput('a root JSON value is required');
  if (byteLength(serialized) > PACK_ENGINE_HOST_LIMITS.maxInputBytes) {
    invalidInput(`exceeds ${PACK_ENGINE_HOST_LIMITS.maxInputBytes} UTF-8 bytes`);
  }
  return serialized;
}

function parseOutput(serialized: string, limits: EffectivePackEngineLimits): PackEngineOutput {
  if (byteLength(serialized) > limits.maxOutputBytes) {
    throw new PackEngineError('OUTPUT_LIMIT_EXCEEDED', `Pack output exceeds runtime.maxOutputBytes (${byteLength(serialized)} bytes)`);
  }

  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new PackEngineError('INVALID_OUTPUT', 'Pack returned malformed JSON');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value) || !('output' in value)) {
    throw new PackEngineError('INVALID_OUTPUT', 'Pack returned an invalid PackEngineOutput');
  }

  // JSON.parse is the final deep copy and prototype boundary. Only protocol
  // fields are returned even if a future worker adds internal metadata.
  const record = value as Record<string, unknown>;
  return {
    output: record.output,
    ...(Object.prototype.hasOwnProperty.call(record, 'checkpoint') ? { checkpoint: record.checkpoint } : {}),
    ...(Object.prototype.hasOwnProperty.call(record, 'warnings') ? { warnings: record.warnings as string[] } : {}),
  };
}

function normalizeWorkerError(error: { code: PackEngineErrorCode; message: string }): PackEngineError {
  if (!workerErrorCodes.has(error.code) || typeof error.message !== 'string') {
    return new PackEngineError('EXECUTION_FAILED', 'Pack worker returned an invalid error');
  }
  return new PackEngineError(error.code, error.message.slice(0, 2_000));
}

export async function awaitWorkerTermination(
  worker: Pick<Worker, 'terminate' | 'unref'>,
  timeoutMs = TERMINATION_TIMEOUT_MS,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      // A pure guest has no host capabilities, but a stuck termination must never
      // be reported as a confirmed cleanup or keep the application alive forever.
      worker.unref();
      reject(new PackEngineError('TIMED_OUT', 'Pack worker termination was not confirmed before the host time limit'));
    }, timeoutMs);
  });
  try {
    await Promise.race([worker.terminate(), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function executeInWorker(
  code: string,
  inputJson: string,
  checkpointJson: string | undefined,
  limits: EffectivePackEngineLimits,
  signal: AbortSignal | undefined,
): Promise<PackEngineOutput> {
  // Resolve only the trusted host worker. Tests load the adjacent source; production builds copy it beside the bundle.
  const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
  const sourceWorker = path.join(moduleDirectory, 'worker.cjs');
  const bundledWorker = path.join(moduleDirectory, 'pack-runtime', 'worker.cjs');
  const workerPath = existsSync(sourceWorker) ? sourceWorker : bundledWorker;
  const worker = new Worker(workerPath, {
    workerData: {
      code,
      inputJson,
      checkpointJson,
      limits,
      maxDepth: PACK_ENGINE_HOST_LIMITS.maxJsonDepth,
      maxStackBytes: PACK_ENGINE_HOST_LIMITS.maxStackBytes,
    },
  });

  return new Promise<PackEngineOutput>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      worker.removeAllListeners();
    };

    const finish = (error?: PackEngineError, serialized?: string) => {
      if (settled) return;
      settled = true;
      cleanup();

      // Termination is awaited even after a result so no guest microtask or
      // WASM allocation can survive the execution boundary.
      void awaitWorkerTermination(worker).then(() => {
        if (error) {
          reject(error);
          return;
        }
        try {
          if (typeof serialized !== 'string') {
            throw new PackEngineError('INVALID_OUTPUT', 'Pack worker returned no JSON output');
          }
          resolve(parseOutput(serialized, limits));
        } catch (outputError) {
          reject(outputError);
        }
      }, (terminationError: unknown) => {
        reject(error ?? new PackEngineError(
          'EXECUTION_FAILED',
          `Failed to terminate pack worker: ${String(terminationError).slice(0, 500)}`,
        ));
      });
    };

    const terminateWith = (code: PackEngineErrorCode, message: string) => {
      finish(new PackEngineError(code, message));
    };
    const onAbort = () => terminateWith('ABORTED', 'Pack execution was aborted');
    const armStartupTimeout = () => {
      timer = setTimeout(
        () => terminateWith('TIMED_OUT', 'Pack worker startup exceeded the host time limit'),
        STARTUP_TIMEOUT_MS,
      );
    };

    const onReady = () => {
      if (settled || timer === undefined) return;
      clearTimeout(timer);
      timer = setTimeout(
        () => terminateWith('TIMED_OUT', 'Pack execution exceeded runtime.timeoutMs'),
        limits.timeoutMs,
      );
    };

    worker.on('message', (message: WorkerMessage) => {
      if (settled) return;
      if (message.type === 'ready') {
        onReady();
      } else if (message.type === 'result') {
        finish(undefined, message.serialized);
      } else if (message.type === 'error') {
        finish(normalizeWorkerError(message.error));
      } else {
        terminateWith('EXECUTION_FAILED', 'Pack worker returned an unknown message');
      }
    });
    worker.on('error', (error) => {
      finish(new PackEngineError('EXECUTION_FAILED', `Pack worker failed: ${error.message.slice(0, 1_000)}`));
    });
    worker.on('exit', (exitCode) => {
      if (!settled) {
        finish(new PackEngineError('EXECUTION_FAILED', `Pack worker exited before returning output (${exitCode})`));
      }
    });

    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();
    else armStartupTimeout();
  });
}

export async function executePackEngine({
  code,
  manifest,
  invocation,
  signal,
}: ExecutePackEngineRequest): Promise<PackEngineOutput> {
  throwIfAborted(signal);
  const limits = resolvePackEngineLimits(manifest.runtime);
  if (typeof code !== 'string') throw new PackEngineError('INVALID_INPUT', 'Pack code must be a string');
  if (byteLength(code) > PACK_ENGINE_HOST_LIMITS.maxCodeBytes) {
    throw new PackEngineError(
      'CODE_TOO_LARGE',
      `Pack code exceeds ${PACK_ENGINE_HOST_LIMITS.maxCodeBytes} UTF-8 bytes`,
    );
  }

  const inputJson = serializeInput(invocation.input);
  const checkpointJson = invocation.checkpoint === undefined ? undefined : serializeInput(invocation.checkpoint);
  throwIfAborted(signal);

  // QuickJS executes synchronously. A dedicated worker is required for an
  // AbortSignal fired by the Electron main thread to stop a running loop;
  // worker.terminate() also terminates WASM rather than merely rejecting a Promise.
  return executeInWorker(code, inputJson, checkpointJson, limits, signal);
}

export { PackEngineError } from './errors';
export type { PackEngineErrorCode } from './errors';
export { PACK_ENGINE_HOST_LIMITS } from './limits';
