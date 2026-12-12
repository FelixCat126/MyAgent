// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveKnowledgeSourcePath } from './knowledgeSourceAccess';

let fixture = '';
let root = '';
let outside = '';

beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-source-access-'));
  root = path.join(fixture, 'root');
  outside = path.join(fixture, 'outside');
  await fs.mkdir(root);
  await fs.mkdir(outside);
  await fs.writeFile(path.join(root, 'evidence.md'), '# evidence');
  await fs.writeFile(path.join(outside, 'secret.md'), 'outside');
});

afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('knowledge source access', () => {
  it('resolves an ordinary document inside the real knowledge root', async () => {
    expect(await resolveKnowledgeSourcePath(root, 'evidence.md')).toBe(await fs.realpath(path.join(root, 'evidence.md')));
  });

  it.each(['../outside/secret.md', '/etc/passwd', 'missing.md', ''])('rejects traversal, absolute or missing sources: %s', async (candidate) => {
    await expect(resolveKnowledgeSourcePath(root, candidate)).rejects.toThrow();
  });

  it('rejects a symlink that escapes the root', async () => {
    await fs.symlink(path.join(outside, 'secret.md'), path.join(root, 'linked.md'));
    await expect(resolveKnowledgeSourcePath(root, 'linked.md')).rejects.toThrow('越界');
  });

  it('rejects executable content even when it is inside the root', async () => {
    await fs.writeFile(path.join(root, 'run.sh'), 'exit 0');
    await expect(resolveKnowledgeSourcePath(root, 'run.sh')).rejects.toThrow('不允许');
  });
});
