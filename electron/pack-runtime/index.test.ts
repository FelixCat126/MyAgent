// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type {
  PackEngineInvocation,
  PackRuntimeDeclaration,
  ProfessionalPackBundleManifest,
} from '../../src/features/packs/types';
import {
  executePackEngine,
  awaitWorkerTermination,
  PACK_ENGINE_HOST_LIMITS,
  PackEngineError,
} from './index';
import { resolvePackEngineLimits } from './limits';

const baseRuntime: PackRuntimeDeclaration = {
  kind: 'quickjs',
  apiVersion: '1.0.0',
  entry: 'this-file-must-never-be-loaded.js',
  memoryBytes: 8 * 1024 * 1024,
  timeoutMs: 500,
  maxOutputBytes: 16 * 1024,
};

function manifest(runtime: Partial<PackRuntimeDeclaration> = {}): ProfessionalPackBundleManifest {
  return { runtime: { ...baseRuntime, ...runtime } } as ProfessionalPackBundleManifest;
}

function invocation(input: unknown, checkpoint?: unknown): PackEngineInvocation {
  return {
    origin: {
      packId: 'finance-test',
      version: '1.0.0',
      releaseDigest: 'verified-by-caller',
      checkpointVersion: 1,
    },
    operation: 'run',
    input,
    ...(checkpoint === undefined ? {} : { checkpoint }),
  };
}

function run(
  code: string,
  options: {
    input?: unknown;
    checkpoint?: unknown;
    runtime?: Partial<PackRuntimeDeclaration>;
    signal?: AbortSignal;
  } = {},
) {
  return executePackEngine({
    code,
    manifest: manifest(options.runtime),
    invocation: invocation(options.input ?? {}, options.checkpoint),
    signal: options.signal,
  });
}

describe('executePackEngine QuickJS isolation', () => {
  it('performs arbitrary-precision financial calculations with strings', async () => {
    const code = String.raw`
      const parseMoney = (text) => {
        if (!/^-?\d+(\.\d{1,2})?$/.test(text)) throw new Error('invalid money');
        const negative = text.startsWith('-');
        const unsigned = negative ? text.slice(1) : text;
        const [yuan, fraction = ''] = unsigned.split('.');
        const cents = BigInt(yuan) * 100n + BigInt((fraction + '00').slice(0, 2));
        return negative ? -cents : cents;
      };
      const formatMoney = (cents) => {
        const negative = cents < 0n;
        const absolute = negative ? -cents : cents;
        return (negative ? '-' : '') + String(absolute / 100n) + '.' + String(absolute % 100n).padStart(2, '0');
      };
      globalThis.run = (input, checkpoint) => {
        const total = input.amounts.reduce((sum, amount) => sum + parseMoney(amount), 0n);
        const previous = checkpoint ? parseMoney(checkpoint.previousTotal) : 0n;
        return {
          output: { total: formatMoney(total), delta: formatMoney(total - previous), currency: input.currency },
          checkpoint: { previousTotal: formatMoney(total) },
          warnings: ['金额全程使用十进制字符串边界'],
        };
      };
    `;

    await expect(run(code, {
      input: { amounts: ['9007199254740993.01', '0.09', '-0.10'], currency: 'CNY' },
      checkpoint: { previousTotal: '100.00' },
    })).resolves.toEqual({
      output: {
        total: '9007199254740993.00',
        delta: '9007199254740893.00',
        currency: 'CNY',
      },
      checkpoint: { previousTotal: '9007199254740993.00' },
      warnings: ['金额全程使用十进制字符串边界'],
    });
  });

  it('does not expose process, require, fetch, or other Node globals', async () => {
    const result = await run(`
      globalThis.run = () => ({
        output: {
          types: [typeof process, typeof require, typeof fetch, typeof module, typeof Buffer],
          processVersion: (() => { try { return process.versions.node; } catch (error) { return error.name; } })(),
          requireHost: (() => { try { return require('node:fs'); } catch (error) { return error.name; } })(),
          fetchHost: (() => { try { return fetch('https://example.com'); } catch (error) { return error.name; } })(),
        },
      });
    `);

    expect(result.output).toEqual({
      types: ['undefined', 'undefined', 'undefined', 'undefined', 'undefined'],
      processVersion: 'ReferenceError',
      requireHost: 'ReferenceError',
      fetchHost: 'ReferenceError',
    });
  });

  it('contains prototype and Function-constructor host escape attempts', async () => {
    const result = await run(`
      globalThis.run = () => {
        const attempts = [
          () => ({}).constructor.constructor('return process')(),
          () => globalThis.constructor.constructor('return require("node:fs")')(),
          () => Object.getPrototypeOf(globalThis).constructor.constructor('return fetch')(),
          () => (async () => {}).constructor.constructor('return process')(),
        ];
        return { output: attempts.map((attempt) => {
          try { return { escaped: true, value: String(attempt()) }; }
          catch (error) { return { escaped: false, error: error.name }; }
        }) };
      };
    `);

    expect(result.output).toEqual(Array.from({ length: 4 }, () => ({
      escaped: false,
      error: 'ReferenceError',
    })));
  });

  it('deep-copies JSON input and cannot mutate host objects or prototypes', async () => {
    const input = { nested: { value: 'host-original' } };
    const result = await run(`
      globalThis.run = (input) => {
        input.nested.value = 'guest-mutated';
        Object.prototype.__packHostPollution = 'guest-only';
        return { output: { seen: input.nested.value, pollution: ({}).__packHostPollution } };
      };
    `, { input });

    expect(result.output).toEqual({ seen: 'guest-mutated', pollution: 'guest-only' });
    expect(input.nested.value).toBe('host-original');
    expect(({} as Record<string, unknown>).__packHostPollution).toBeUndefined();
  });

  it('interrupts an infinite loop and disposes the failed runtime', async () => {
    await expect(run(`globalThis.run = () => { while (true) {} };`, {
      runtime: { timeoutMs: 50 },
    })).rejects.toMatchObject({ code: 'TIMED_OUT' });

    await expect(run(`globalThis.run = () => ({ output: 'next-runtime-ok' });`))
      .resolves.toEqual({ output: 'next-runtime-ok' });
  });

  it('enforces the guest memory limit', async () => {
    await expect(run(`
      globalThis.run = () => {
        const values = [];
        while (true) values.push(new Array(1_000).fill('x'));
      };
    `, { runtime: { memoryBytes: 2 * 1024 * 1024, timeoutMs: 2_000 } }))
      .rejects.toMatchObject({ code: 'MEMORY_LIMIT_EXCEEDED' });
  });

  it('rejects output over the declared byte limit, including UTF-8 expansion', async () => {
    await expect(run(`globalThis.run = () => ({ output: '财'.repeat(200) });`, {
      runtime: { maxOutputBytes: 256 },
    })).rejects.toMatchObject({ code: 'OUTPUT_LIMIT_EXCEEDED' });

    await expect(run(`globalThis.run = () => ({ output: 'x'.repeat(2_000) });`, {
      runtime: { maxOutputBytes: 512 },
    })).rejects.toMatchObject({ code: 'OUTPUT_LIMIT_EXCEEDED' });
  });

  it('honors an aborted AbortSignal without evaluating guest code', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(run(`globalThis.run = () => { while (true) {} };`, { signal: controller.signal }))
      .rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('terminates a running infinite loop when AbortSignal fires', async () => {
    const controller = new AbortController();
    const startedAt = Date.now();
    const timer = setTimeout(() => controller.abort(), 100);
    try {
      await expect(run(`globalThis.run = () => { while (true) {} };`, {
        runtime: { timeoutMs: 2_000 },
        signal: controller.signal,
      })).rejects.toMatchObject({ code: 'ABORTED' });
      expect(Date.now() - startedAt).toBeLessThan(1_500);
    } finally {
      clearTimeout(timer);
    }
  });

  it('rejects Promise results and unhandled Promise jobs', async () => {
    await expect(run(`globalThis.run = () => Promise.resolve({ output: 1 });`))
      .rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
    await expect(run(`
      globalThis.run = () => {
        Promise.resolve().then(() => { globalThis.later = true; });
        return { output: 1 };
      };
    `)).rejects.toMatchObject({ code: 'UNHANDLED_PROMISE' });
  });

  it.each([
    ['BigInt', `globalThis.run = () => ({ output: 1n });`],
    ['non-finite number', `globalThis.run = () => ({ output: NaN });`],
    ['function', `globalThis.run = () => ({ output: { fn() {} } });`],
    ['undefined', `globalThis.run = () => ({ output: undefined });`],
    ['cycle', `globalThis.run = () => { const value = {}; value.self = value; return { output: value }; };`],
  ])('rejects non-JSON output: %s', async (_label, code) => {
    await expect(run(code)).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
  });

  it('rejects oversized input before creating a runtime', async () => {
    await expect(run(`globalThis.run = () => ({ output: true });`, {
      input: { value: 'x'.repeat(PACK_ENGINE_HOST_LIMITS.maxInputBytes + 1) },
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('rejects non-QuickJS runtimes and clamps declared limits to host ceilings', async () => {
    const unsupported = { ...baseRuntime, kind: 'javascript' } as unknown as PackRuntimeDeclaration;
    await expect(executePackEngine({
      code: `globalThis.run = () => ({ output: true });`,
      manifest: manifest(unsupported),
      invocation: invocation({}),
    })).rejects.toMatchObject({ code: 'UNSUPPORTED_RUNTIME' });

    expect(resolvePackEngineLimits({
      ...baseRuntime,
      memoryBytes: Number.MAX_SAFE_INTEGER,
      timeoutMs: Number.MAX_SAFE_INTEGER,
      maxOutputBytes: Number.MAX_SAFE_INTEGER,
    })).toEqual({
      memoryBytes: PACK_ENGINE_HOST_LIMITS.memoryBytes,
      timeoutMs: PACK_ENGINE_HOST_LIMITS.timeoutMs,
      maxOutputBytes: PACK_ENGINE_HOST_LIMITS.maxOutputBytes,
    });
  });

  it('fails explicitly instead of hanging when worker termination never settles', async () => {
    let unref = false;
    const worker = {
      terminate: () => new Promise<number>(() => undefined),
      unref: () => { unref = true; },
    };
    await expect(awaitWorkerTermination(worker, 10)).rejects.toMatchObject({
      code: 'TIMED_OUT',
      message: expect.stringContaining('termination was not confirmed'),
    });
    expect(unref).toBe(true);
  });

  it('returns stable PackEngineError instances for guest failures', async () => {
    const failure = run(`globalThis.run = () => { throw new Error('guest failure'); };`);
    await expect(failure).rejects.toBeInstanceOf(PackEngineError);
    await expect(failure).rejects.toMatchObject({ code: 'EXECUTION_FAILED' });
  });
});
