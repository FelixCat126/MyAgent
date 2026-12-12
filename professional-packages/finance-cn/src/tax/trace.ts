import type { RoundingMode } from './decimal';
import type { TraceStep } from './types';

/** Per-line deterministic trace. Sequence numbers are metadata, never money. */
export class TraceRecorder {
  private readonly steps: TraceStep[];

  constructor(initial: readonly TraceStep[] = []) {
    this.steps = initial.map((step) => ({ ...step, inputs: [...step.inputs] }));
  }

  record(
    operation: TraceStep['operation'],
    inputs: readonly string[],
    output: string,
    note: string,
    options?: { scale?: number; roundingMode?: RoundingMode },
  ): string {
    this.steps.push({
      sequence: this.steps.length + 1,
      operation,
      inputs: [...inputs],
      output,
      ...(options?.scale !== undefined ? { scale: options.scale } : {}),
      ...(options?.roundingMode ? { roundingMode: options.roundingMode } : {}),
      note,
    });
    return output;
  }

  finish(): TraceStep[] {
    return this.steps.map((step) => ({ ...step, inputs: [...step.inputs] }));
  }
}
