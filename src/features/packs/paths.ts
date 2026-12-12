const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
const INTERNAL_NAMES = new Set(['active.json', 'envelope.json', 'ready.json', 'state.json']);
const BLOCKED_SEGMENTS = new Set(['.git', '.myagent', '.staging', '__macosx', '.ds_store']);
const BLOCKED_EXTENSIONS = new Set([
  '.7z', '.a', '.app', '.apk', '.bat', '.bin', '.c', '.cc', '.cmd', '.com', '.cpp',
  '.cjs', '.cts', '.dll', '.dmg', '.dylib', '.elf', '.exe', '.htm', '.html', '.jar',
  '.jsx', '.lib', '.mjs', '.msi', '.mts', '.node', '.o', '.pkg', '.ps1', '.py', '.rb',
  '.rpm', '.scpt', '.sh', '.so', '.svgz', '.ts', '.tsx', '.vbs', '.wasm', '.xhtml',
]);

export function isProfessionalPackId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z][a-z0-9._-]{0,63}$/.test(value)
    && !value.includes('..') && !/[._-]$/.test(value);
}

export function isProfessionalPackReleaseId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)
    && !value.includes('..') && !/[._-]$/.test(value);
}

export function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function foldedPackPath(value: string): string {
  return value.normalize('NFC').toLocaleLowerCase('en-US');
}

/**
 * ZIP and repository paths share one strict, platform-independent dialect.
 * Only forward-slash relative paths are accepted; the returned value is unchanged.
 */
export function assertProfessionalPackPath(value: unknown, runtimeEntry?: string): asserts value is string {
  if (typeof value !== 'string' || !value || value.length > 240 || value !== value.normalize('NFC')) {
    throw new Error(`Invalid pack file path: ${String(value)}`);
  }
  if (value.startsWith('/') || value.startsWith('\\') || value.includes('\\') || value.includes('\0')
    || /^[a-z]:/i.test(value) || value.startsWith('//') || value.includes('\u2028') || value.includes('\u2029')) {
    throw new Error(`Absolute or ambiguous pack file path: ${value}`);
  }
  const segments = value.split('/');
  if (!segments.length || segments.length > 12 || segments.some((segment) => !segment || segment.length > 96)) {
    throw new Error(`Pack file path has invalid segments: ${value}`);
  }
  for (const segment of segments) {
    if (segment === '.' || segment === '..' || /[\x00-\x1f\x7f:]/.test(segment)
      || /[. ]$/.test(segment) || /^[. ]/.test(segment) || WINDOWS_RESERVED.test(segment)
      || BLOCKED_SEGMENTS.has(segment.toLowerCase())) {
      throw new Error(`Reserved or unsafe pack path segment: ${value}`);
    }
  }
  const basename = segments[segments.length - 1].toLowerCase();
  if (INTERNAL_NAMES.has(basename) || basename.includes('preload')) {
    throw new Error(`Reserved pack file name: ${value}`);
  }
  const dot = basename.lastIndexOf('.');
  const extension = dot >= 0 ? basename.slice(dot) : '';
  if (extension === '.js') {
    if (value !== runtimeEntry) throw new Error(`Only the declared QuickJS entry may be JavaScript: ${value}`);
  } else if (!extension || BLOCKED_EXTENSIONS.has(extension)) {
    throw new Error(`Native, executable, HTML, or unsupported pack file type: ${value}`);
  }
}

export function assertNoPackPathCollisions(paths: readonly string[]): void {
  const exact = new Set<string>();
  const folded = new Map<string, string>();
  for (const filePath of paths) {
    if (exact.has(filePath)) throw new Error(`Duplicate pack file path: ${filePath}`);
    exact.add(filePath);
    const fold = foldedPackPath(filePath);
    const previous = folded.get(fold);
    if (previous !== undefined) throw new Error(`Case/Unicode pack path collision: ${previous} and ${filePath}`);
    folded.set(fold, filePath);
  }
  for (const fold of folded.keys()) {
    let slash = fold.indexOf('/');
    while (slash >= 0) {
      const parent = fold.slice(0, slash);
      if (folded.has(parent)) throw new Error(`Pack file/directory prefix collision: ${parent}`);
      slash = fold.indexOf('/', slash + 1);
    }
  }
}
