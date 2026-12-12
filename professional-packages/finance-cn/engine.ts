import { runFinanceEngine } from './src/engine';
import type { FinanceEngineCheckpoint, FinanceEngineInput, FinanceEngineOutput } from './src/engine-types';

export * from './src/engine';
export * from './src/engine-types';
export * from './src/table';
export * from './src/types';

declare global {
  // The professional-pack host evaluates the bundled file, then calls this
  // synchronous function with bounded plain JSON input and an optional checkpoint.
  // eslint-disable-next-line no-var
  var run: ((input: FinanceEngineInput, checkpoint?: FinanceEngineCheckpoint) => FinanceEngineOutput) | undefined;
}

globalThis.run = runFinanceEngine;
