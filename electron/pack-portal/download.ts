import { createHash } from 'node:crypto';
import { professionalPackLimits } from '../../src/features/packs/limits';

export interface DownloadArchiveOptions {
  downloadUrl: string;
  archiveBytes: number;
  archiveSha256: string;
  allowedDownloadHosts: ReadonlySet<string>;
  fetchImpl: typeof fetch;
  timeoutMs?: number;
}

export function normalizeAllowedDownloadHosts(hosts: readonly string[]): ReadonlySet<string> {
  const normalized = new Set<string>();
  for (const host of hosts) {
    if (typeof host !== 'string' || host.trim() !== host || !host.length || host.length > 253) throw new Error('Download host allowlist entries must be exact host names');
    const value = host.toLowerCase();
    if (!/^[a-z0-9][a-z0-9.-]*$/.test(value) || value.endsWith('.') || value.includes('..')) {
      throw new Error(`Invalid exact download host: ${host}`);
    }
    normalized.add(value);
  }
  return normalized;
}

export function assertAllowedDownloadUrl(value: string, allowedDownloadHosts: ReadonlySet<string>): URL {
  let url: URL;
  try { url = new URL(value); }
  catch { throw new Error('Pack download URL is invalid'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || value.length > 4096 || value.trim() !== value) {
    throw new Error('Pack download URL must be credential-free HTTPS without a fragment');
  }
  // DNS names are case-insensitive, but no wildcard, suffix, subdomain, or URL-based matching is allowed.
  if (!allowedDownloadHosts.has(url.hostname.toLowerCase())) throw new Error(`Download host is not allowed: ${url.hostname}`);
  return url;
}

async function readStream(response: Response, expectedBytes: number): Promise<{ archive: Buffer; sha256: string }> {
  if (!response.body) throw new Error('Pack download response has no body');
  const maximumBytes = professionalPackLimits().maxArchiveBytes;
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes <= 0 || expectedBytes > maximumBytes) throw new Error('Pack download size exceeds the archive limit');
  const contentLength = response.headers.get('content-length');
  if (contentLength !== null && (!/^\d+$/.test(contentLength) || Number(contentLength) !== expectedBytes)) {
    await response.body.cancel().catch(() => undefined);
    throw new Error('Pack download Content-Length does not match the ticket');
  }
  const reader = response.body.getReader();
  const hash = createHash('sha256');
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      size += chunk.length;
      if (size > expectedBytes || size > maximumBytes) throw new Error('Pack download exceeds the ticket size');
      hash.update(chunk);
      chunks.push(chunk);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (size !== expectedBytes) throw new Error('Pack download size does not match the ticket');
  return { archive: Buffer.concat(chunks, size), sha256: hash.digest('hex') };
}

/** Never follows redirects; the final URL is checked again for fetch implementations that ignore redirect:error. */
export async function downloadArchive(options: DownloadArchiveOptions): Promise<Buffer> {
  const requested = assertAllowedDownloadUrl(options.downloadUrl, options.allowedDownloadHosts);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 30_000);
  let response: Response | undefined;
  try {
    response = await options.fetchImpl(requested.href, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: { Accept: 'application/zip, application/octet-stream' },
    });
    if (response.redirected || response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('Pack download redirects are not allowed');
    }
    const finalUrl = assertAllowedDownloadUrl(response.url || requested.href, options.allowedDownloadHosts);
    if (finalUrl.href !== requested.href) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('Pack download changed URL without an explicit redirect rejection');
    }
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`Pack download returned HTTP ${response.status}`);
    }
    const downloaded = await readStream(response, options.archiveBytes);
    if (downloaded.sha256 !== options.archiveSha256) throw new Error('Pack download SHA-256 does not match the ticket/catalog');
    return downloaded.archive;
  } finally {
    clearTimeout(timer);
  }
}
