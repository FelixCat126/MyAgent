export type PackEngineErrorCode =
  | 'UNSUPPORTED_RUNTIME'
  | 'INVALID_MANIFEST'
  | 'INVALID_INPUT'
  | 'CODE_TOO_LARGE'
  | 'ABORTED'
  | 'TIMED_OUT'
  | 'MEMORY_LIMIT_EXCEEDED'
  | 'OUTPUT_LIMIT_EXCEEDED'
  | 'UNHANDLED_PROMISE'
  | 'INVALID_OUTPUT'
  | 'EXECUTION_FAILED';

/** A stable, host-side error. Guest objects and prototypes never cross this boundary. */
export class PackEngineError extends Error {
  readonly code: PackEngineErrorCode;

  constructor(code: PackEngineErrorCode, message: string) {
    super(message);
    this.name = 'PackEngineError';
    this.code = code;
  }
}
