'use strict';

const { parentPort, workerData } = require('node:worker_threads');
const { newQuickJSWASMModule, Scope } = require('quickjs-emscripten');

const INVALID_OUTPUT_PREFIX = 'PACK_INVALID_OUTPUT:';
const OUTPUT_LIMIT_MESSAGE = 'PACK_OUTPUT_LIMIT';

class WorkerPackError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * Created before guest code runs. All intrinsics are captured and all inputs
 * are guest strings/values; no host callback or host object enters QuickJS.
 */
const GUEST_INVOKER_SOURCE = `((() => {
  const reflectApply = Reflect.apply;
  const jsonParse = JSON.parse;
  const jsonStringify = JSON.stringify;
  const objectCreate = Object.create;
  const objectKeys = Object.keys;
  const objectGetPrototypeOf = Object.getPrototypeOf;
  const objectHasOwn = Object.prototype.hasOwnProperty;
  const arrayIsArray = Array.isArray;
  const numberIsFinite = Number.isFinite;
  const objectPrototype = Object.prototype;
  const GuestError = Error;
  const stackIndexOf = Array.prototype.indexOf;
  const stackPush = Array.prototype.push;
  const stackPop = Array.prototype.pop;
  const arrayJoin = Array.prototype.join;

  const hasOwn = (value, key) => reflectApply(objectHasOwn, value, [key]);
  const invalid = (message) => { throw new GuestError(${JSON.stringify(INVALID_OUTPUT_PREFIX)} + message); };

  const serialize = (value, stack, depth, maxDepth) => {
    if (depth > maxDepth) invalid('nested too deeply');
    if (value === null) return 'null';
    const type = typeof value;
    if (type === 'string' || type === 'boolean') return jsonStringify(value);
    if (type === 'number') {
      if (!numberIsFinite(value)) invalid('numbers must be finite');
      return jsonStringify(value);
    }
    if (type !== 'object') invalid('unsupported type ' + type);
    if (reflectApply(stackIndexOf, stack, [value]) !== -1) invalid('cyclic reference');
    reflectApply(stackPush, stack, [value]);

    try {
      if (arrayIsArray(value)) {
        const parts = [];
        for (let index = 0; index < value.length; index += 1) {
          reflectApply(stackPush, parts, [serialize(value[index], stack, depth + 1, maxDepth)]);
        }
        return '[' + reflectApply(arrayJoin, parts, [',']) + ']';
      }

      const prototype = objectGetPrototypeOf(value);
      if (prototype !== objectPrototype && prototype !== null) {
        invalid('only plain objects and arrays are allowed');
      }
      const parts = [];
      const keys = objectKeys(value);
      for (let index = 0; index < keys.length; index += 1) {
        const key = keys[index];
        reflectApply(stackPush, parts, [
          jsonStringify(key) + ':' + serialize(value[key], stack, depth + 1, maxDepth),
        ]);
      }
      return '{' + reflectApply(arrayJoin, parts, [',']) + '}';
    } finally {
      reflectApply(stackPop, stack, []);
    }
  };

  return (run, inputJson, checkpointJson, maxOutputBytes, maxDepth) => {
    if (typeof run !== 'function') invalid('globalThis.run must be a function');
    const input = jsonParse(inputJson);
    const checkpoint = checkpointJson === undefined ? undefined : jsonParse(checkpointJson);
    const result = reflectApply(run, undefined, [input, checkpoint]);

    // Promises, including already-settled ones, are not plain JSON objects.
    if (result === null || typeof result !== 'object' || arrayIsArray(result)) {
      invalid('run must return a PackEngineOutput object');
    }
    const resultPrototype = objectGetPrototypeOf(result);
    if (resultPrototype !== objectPrototype && resultPrototype !== null) {
      invalid('run must return a plain, synchronous PackEngineOutput object');
    }
    if (!hasOwn(result, 'output')) invalid('PackEngineOutput.output is required');

    const normalized = objectCreate(null);
    normalized.output = result.output;
    if (hasOwn(result, 'checkpoint')) normalized.checkpoint = result.checkpoint;
    if (hasOwn(result, 'warnings')) {
      const warnings = result.warnings;
      if (!arrayIsArray(warnings)) invalid('PackEngineOutput.warnings must be an array');
      for (let index = 0; index < warnings.length; index += 1) {
        if (typeof warnings[index] !== 'string') invalid('every warning must be a string');
      }
      normalized.warnings = warnings;
    }

    const serialized = serialize(normalized, [], 0, maxDepth);
    // UTF-8 is at least one byte per UTF-16 code unit. Avoid copying obviously
    // excessive strings out of the guest, then check exact bytes in the host.
    if (serialized.length > maxOutputBytes) throw new GuestError(${JSON.stringify(OUTPUT_LIMIT_MESSAGE)} + ':' + serialized.length);
    return serialized;
  };
})())`;

function guestErrorMessage(error) {
  if (typeof error === 'object' && error !== null) {
    const name = typeof error.name === 'string' ? error.name : 'Error';
    const message = typeof error.message === 'string' ? error.message : String(error);
    return `${name}: ${message}`.slice(0, 2_000);
  }
  return String(error).slice(0, 2_000);
}

function executionError(error, interruptReason) {
  if (error instanceof WorkerPackError) return error;
  if (interruptReason === 'timeout') {
    return new WorkerPackError('TIMED_OUT', 'Pack execution exceeded runtime.timeoutMs');
  }

  const details = guestErrorMessage(error);
  let code = 'EXECUTION_FAILED';
  if (details.includes(OUTPUT_LIMIT_MESSAGE)) code = 'OUTPUT_LIMIT_EXCEEDED';
  else if (details.includes(INVALID_OUTPUT_PREFIX)) code = 'INVALID_OUTPUT';
  else if (/out of memory|memory limit|stack overflow/i.test(details)) code = 'MEMORY_LIMIT_EXCEEDED';

  const message = code === 'OUTPUT_LIMIT_EXCEEDED'
    ? `Pack output exceeds runtime.maxOutputBytes (${details})`
    : `Pack execution failed: ${details}`;
  return new WorkerPackError(code, message);
}

async function main() {
  const {
    code,
    inputJson,
    checkpointJson,
    limits,
    maxDepth,
    maxStackBytes,
  } = workerData;

  // A fresh WASM module per invocation gives stronger isolation than the
  // library singleton. No filesystem or module loader is ever configured.
  const quickJS = await newQuickJSWASMModule();
  let runtime;
  let context;
  let interruptReason;

  try {
    runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(limits.memoryBytes);
    runtime.setMaxStackSize(Math.min(limits.memoryBytes, maxStackBytes));
    context = runtime.newContext();

    const deadline = Date.now() + limits.timeoutMs;
    runtime.setInterruptHandler(() => {
      if (Date.now() >= deadline) {
        interruptReason = 'timeout';
        return true;
      }
      return false;
    });

    const serialized = Scope.withScope((scope) => {
      const invoker = scope.manage(context.unwrapResult(
        context.evalCode(GUEST_INVOKER_SOURCE, 'pack-runtime-invoker.js', { type: 'global' }),
      ));
      const inputHandle = scope.manage(context.newString(inputJson));
      const checkpointHandle = checkpointJson === undefined
        ? context.undefined
        : scope.manage(context.newString(checkpointJson));
      const maxOutputHandle = scope.manage(context.newNumber(limits.maxOutputBytes));
      const maxDepthHandle = scope.manage(context.newNumber(maxDepth));

      // The parent starts its wall-clock terminator only after this point, so
      // trusted WASM startup does not consume the manifest's execution budget.
      parentPort.postMessage({ type: 'ready' });

      // Source text is data supplied by the verified caller. The pack manifest
      // entry is never resolved or read and module loading remains disabled.
      scope.manage(context.unwrapResult(
        context.evalCode(code, 'verified-pack.js', { type: 'global' }),
      ));
      const runHandle = scope.manage(context.getProp(context.global, 'run'));
      const serializedHandle = scope.manage(context.unwrapResult(
        context.callFunction(invoker, context.undefined, [
          runHandle,
          inputHandle,
          checkpointHandle,
          maxOutputHandle,
          maxDepthHandle,
        ]),
      ));

      // Do not pump an unbounded microtask queue or ignore asynchronous work.
      if (runtime.hasPendingJob()) {
        throw new WorkerPackError('UNHANDLED_PROMISE', 'Pack left unhandled Promise jobs');
      }
      return context.getString(serializedHandle);
    });

    parentPort.postMessage({ type: 'result', serialized });
  } catch (error) {
    const normalized = executionError(error, interruptReason);
    parentPort.postMessage({
      type: 'error',
      error: { code: normalized.code, message: normalized.message },
    });
  } finally {
    context?.dispose();
    runtime?.dispose();
  }
}

void main().catch((error) => {
  const normalized = executionError(error, undefined);
  parentPort.postMessage({
    type: 'error',
    error: { code: normalized.code, message: normalized.message },
  });
});
