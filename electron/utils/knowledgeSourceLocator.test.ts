// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { locateKnowledgeSource } from './knowledgeSourceLocator';

let fixture = '';
beforeEach(async () => { fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-source-locate-')); });
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('knowledge source locator', () => {
  it('returns exact line and offsets in the current source file', async () => {
    await fs.writeFile(path.join(fixture, 'a.md'), '第一段\n第二段事实\n第三段');
    const result = await locateKnowledgeSource(fixture, 'a.md', '第二段事实');
    expect(result).toMatchObject({ lineStart: 2, lineEnd: 2, match: 'exact', excerpt: '第二段事实' });
  });

  it('locates a snapshot across changed whitespace and reports missing snapshots honestly', async () => {
    await fs.writeFile(path.join(fixture, 'a.md'), '事实  之间\n换行继续');
    expect(await locateKnowledgeSource(fixture, 'a.md', '事实 之间')).toMatchObject({ match: 'normalized', lineStart: 1 });
    expect(await locateKnowledgeSource(fixture, 'a.md', '已经被删除的内容')).toBeNull();
  });
});
