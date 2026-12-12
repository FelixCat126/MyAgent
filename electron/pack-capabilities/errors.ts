export type PackCapabilityErrorCode =
  | 'ABORTED'
  | 'INVALID_INPUT'
  | 'INVALID_MODEL'
  | 'ROOT_INVALID'
  | 'PATH_ESCAPE'
  | 'PATH_SYMLINK'
  | 'NOT_A_FILE'
  | 'NOT_A_DIRECTORY'
  | 'ALREADY_EXISTS'
  | 'SIZE_LIMIT'
  | 'SOURCE_CHANGED'
  | 'HASH_MISMATCH';

export class PackCapabilityError extends Error {
  constructor(readonly code: PackCapabilityErrorCode, message: string) {
    super(message);
    this.name = 'PackCapabilityError';
  }
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new PackCapabilityError('ABORTED', 'Pack capability was aborted');
}

export function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as NodeJS.ErrnoException).code)
    : undefined;
}
