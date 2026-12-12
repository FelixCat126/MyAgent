import fs from 'node:fs/promises';
import path from 'node:path';

export async function legalPackResourcePath(root: string, relative: string): Promise<string | undefined> {
  try {
    const pointer = JSON.parse(await fs.readFile(path.join(root, 'active.json'), 'utf8')) as { root?: string };
    if (!pointer.root) return undefined;
    const candidate = path.join(pointer.root, relative);
    const relativePath = path.relative(pointer.root, candidate);
    if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) return undefined;
    await fs.stat(candidate);
    return candidate;
  } catch { return undefined; }
}
