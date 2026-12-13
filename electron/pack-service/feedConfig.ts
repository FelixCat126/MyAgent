import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { app } from 'electron';

interface PackFeedConfigFile {
  schemaVersion: 1;
  feedUrl: string;
  updatedAt: number;
}

function feedConfigPath(): string {
  return path.join(app.getPath('userData'), 'MyAgent', 'pack-feed.json');
}

/** Validates an optional HTTPS online pack feed base URL (localhost HTTP allowed only in test mode). */
export function validatePackFeedUrl(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') throw new Error('职业包在线更新源地址必须是字符串');
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.length > 512) throw new Error('职业包在线更新源地址过长');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('请输入有效的 HTTPS 在线更新源地址（例如 https://packs.example.com）');
  }
  const isLocalTest = process.env.MYAGENT_TEST_MODE === '1'
    && parsed.protocol === 'http:'
    && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (parsed.protocol !== 'https:' && !isLocalTest) {
    throw new Error('职业包在线更新源必须使用 HTTPS 协议');
  }
  if (parsed.username || parsed.password) {
    throw new Error('职业包在线更新源地址不能包含内嵌凭证');
  }
  return parsed.href.replace(/\/+$/, '');
}

let cachedFeedUrl: string | undefined;

export async function readPackFeedUrl(): Promise<string> {
  if (cachedFeedUrl !== undefined) return cachedFeedUrl;
  try {
    const raw = await fs.readFile(feedConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<PackFeedConfigFile>;
    if (typeof parsed.feedUrl === 'string') {
      cachedFeedUrl = validatePackFeedUrl(parsed.feedUrl);
      return cachedFeedUrl;
    }
  } catch {
    // No saved feed config yet; fall back to env var if configured.
  }
  const envUrl = process.env.MYAGENT_PACK_FEED_URL?.trim();
  cachedFeedUrl = envUrl ? validatePackFeedUrl(envUrl) : '';
  return cachedFeedUrl;
}

export function getCachedPackFeedUrl(): string {
  if (cachedFeedUrl !== undefined) return cachedFeedUrl;
  const envUrl = process.env.MYAGENT_PACK_FEED_URL?.trim();
  if (!envUrl) return '';
  try { return validatePackFeedUrl(envUrl); } catch { return ''; }
}

export async function savePackFeedUrl(raw: unknown): Promise<string> {
  const normalized = validatePackFeedUrl(raw);
  const target = feedConfigPath();
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const payload: PackFeedConfigFile = { schemaVersion: 1, feedUrl: normalized, updatedAt: Date.now() };
  const tmp = `${target}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmp, target);
  } finally {
    await fs.unlink(tmp).catch(() => undefined);
  }
  cachedFeedUrl = normalized;
  return normalized;
}
