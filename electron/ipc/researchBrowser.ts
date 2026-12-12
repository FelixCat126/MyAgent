import { BrowserWindow, type WebContents } from 'electron';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import type { ResearchCandidate, WebResearchSource } from '../../src/features/research/types';
import { normalizeResearchUrl } from '../../src/features/research/report';
import { isPrivateAddress } from './agent-web';
import net from 'node:net';
import path from 'node:path';

const PAGE_TEXT_LIMIT = 120_000;
const DOM_LIMIT = 2_000_000;

export async function assertPublicResearchUrl(raw: string): Promise<string> {
  const normalized = normalizeResearchUrl(raw);
  const url = new URL(normalized);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (process.env.MYAGENT_TEST_MODE === '1') return normalized;
  if (/^localhost$/i.test(host) || /\.localhost$/i.test(host)) throw new Error('网页研究不允许访问本机地址');
  const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addresses.length || addresses.some((item) => isPrivateAddress(item.address))) throw new Error('网页研究不允许访问内网或本机地址');
  return normalized;
}

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error('网页研究已取消');
}

async function withDeadline<T>(operation: Promise<T>, signal: AbortSignal, timeoutMs: number, onAbort?: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectAbort: () => void = () => undefined;
  const cancel = new Promise<never>((_resolve, reject) => {
    rejectAbort = () => { onAbort?.(); reject(abortError(signal)); };
    if (signal.aborted) rejectAbort();
    else signal.addEventListener('abort', rejectAbort, { once: true });
    timer = setTimeout(() => { onAbort?.(); reject(new Error('网页操作超时')); }, timeoutMs);
  });
  try { return await Promise.race([operation, cancel]); }
  finally { if (timer) clearTimeout(timer); signal.removeEventListener('abort', rejectAbort); }
}

interface PageSnapshot {
  text: string;
  html: string;
  links: Array<{ text: string; url: string }>;
  domTruncated: boolean;
}

export const RESEARCH_SNAPSHOT_SCRIPT = `(() => {
  const bodyText = document.body?.innerText || document.documentElement?.innerText || '';
  const links = Array.from(document.querySelectorAll('a[href]')).slice(0, 300).map((anchor) => ({
    text: String(anchor.innerText || anchor.textContent || '').trim().slice(0, 300),
    url: anchor.href,
  })).filter((link) => /^https?:/.test(link.url));
  const clone = document.documentElement.cloneNode(true);
  clone.querySelectorAll('script,iframe,object,embed,noscript').forEach((node) => node.remove());
  clone.querySelectorAll('*').forEach((node) => {
    for (const attribute of Array.from(node.attributes)) {
      if (/^on/i.test(attribute.name) || (/^(href|src)$/i.test(attribute.name) && /^\s*javascript:/i.test(attribute.value))) node.removeAttribute(attribute.name);
    }
  });
  const rawHtml = '<!doctype html>\\n' + clone.outerHTML;
  return {
    text: bodyText.slice(0, ${PAGE_TEXT_LIMIT}),
    html: rawHtml.slice(0, ${DOM_LIMIT}),
    links,
    domTruncated: rawHtml.length > ${DOM_LIMIT},
  };
})()`;

async function loadPage(contents: WebContents, url: string, signal: AbortSignal): Promise<void> {
  await withDeadline(contents.loadURL(url), signal, 35_000, () => { if (!contents.isDestroyed()) contents.stop(); });
  if (signal.aborted) throw abortError(signal);
}

export const MAX_RESEARCH_BROWSER_CONCURRENCY = 2;
let activeBrowserCaptures = 0;
const browserWaiters: Array<() => void> = [];

export async function acquireResearchBrowserSlot(signal: AbortSignal): Promise<() => void> {
  if (signal.aborted) throw abortError(signal);
  if (activeBrowserCaptures >= MAX_RESEARCH_BROWSER_CONCURRENCY) {
    await new Promise<void>((resolve, reject) => {
      const start = () => { signal.removeEventListener('abort', abort); resolve(); };
      const abort = () => {
        const index = browserWaiters.indexOf(start);
        if (index >= 0) browserWaiters.splice(index, 1);
        signal.removeEventListener('abort', abort);
        reject(abortError(signal));
      };
      browserWaiters.push(start);
      signal.addEventListener('abort', abort, { once: true });
    });
  }
  activeBrowserCaptures += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeBrowserCaptures = Math.max(0, activeBrowserCaptures - 1);
    browserWaiters.shift()?.();
  };
}

interface PooledResearchWindow { window: BrowserWindow; busy: boolean }
const researchWindowPool: PooledResearchWindow[] = [];
const researchWindowWaiters: Array<() => void> = [];

function createResearchWindow(): BrowserWindow {
  const window = new BrowserWindow({
    show: false, width: 1280, height: 900,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
      allowRunningInsecureContent: false, backgroundThrottling: false, offscreen: true,
      partition: `research-${randomUUID()}`,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return window;
}

async function acquirePooledWindow(signal: AbortSignal): Promise<BrowserWindow> {
  if (signal.aborted) throw abortError(signal);
  for (let index = researchWindowPool.length - 1; index >= 0; index -= 1) if (researchWindowPool[index].window.isDestroyed()) researchWindowPool.splice(index, 1);
  const free = researchWindowPool.find((entry) => !entry.busy && !entry.window.isDestroyed());
  if (free) { free.busy = true; return free.window; }
  if (researchWindowPool.length < MAX_RESEARCH_BROWSER_CONCURRENCY) {
    const entry: PooledResearchWindow = { window: createResearchWindow(), busy: true };
    researchWindowPool.push(entry);
    return entry.window;
  }
  await new Promise<void>((resolve, reject) => {
    const ready = () => { signal.removeEventListener('abort', abort); resolve(); };
    const abort = () => {
      const index = researchWindowWaiters.indexOf(ready);
      if (index >= 0) researchWindowWaiters.splice(index, 1);
      signal.removeEventListener('abort', abort);
      reject(abortError(signal));
    };
    researchWindowWaiters.push(ready);
    signal.addEventListener('abort', abort, { once: true });
  });
  return acquirePooledWindow(signal);
}

async function releasePooledWindow(window: BrowserWindow): Promise<void> {
  const entry = researchWindowPool.find((item) => item.window === window);
  if (!entry) { if (!window.isDestroyed()) window.destroy(); return; }
  if (!window.isDestroyed()) {
    window.webContents.stop();
    await window.webContents.loadURL('about:blank').catch(() => undefined);
    await Promise.allSettled([window.webContents.session.clearStorageData(), window.webContents.session.clearCache()]);
  }
  entry.busy = false;
  researchWindowWaiters.shift()?.();
}

export function researchBrowserPoolStats(): { created: number; busy: number } {
  return { created: researchWindowPool.filter((entry) => !entry.window.isDestroyed()).length, busy: researchWindowPool.filter((entry) => entry.busy && !entry.window.isDestroyed()).length };
}

export class ResearchBrowserSession {
  private window: BrowserWindow | undefined;

  constructor(private readonly outputDirectory: string) {}

  private async ensureWindow(signal: AbortSignal): Promise<BrowserWindow> {
    if (this.window && !this.window.isDestroyed()) return this.window;
    this.window = await acquirePooledWindow(signal);
    return this.window;
  }

  async capture(candidate: ResearchCandidate, ref: string, signal: AbortSignal): Promise<WebResearchSource> {
    const release = await acquireResearchBrowserSlot(signal);
    try {
      const requestedUrl = await assertPublicResearchUrl(candidate.url);
    const window = await this.ensureWindow(signal);
    const contents = window.webContents;
    await loadPage(contents, requestedUrl, signal);
    await withDeadline(new Promise<void>((resolve) => setTimeout(resolve, 700)), signal, 2_000);
    const finalUrl = await assertPublicResearchUrl(contents.getURL());
    const snapshot = await withDeadline(contents.executeJavaScript(RESEARCH_SNAPSHOT_SCRIPT, true) as Promise<PageSnapshot>, signal, 20_000);
    if (!snapshot.text.trim()) throw new Error('页面没有可提取的正文');
    const image = await withDeadline(contents.capturePage(), signal, 20_000);
    const png = image.toPNG();
    if (!png.length) throw new Error('页面截图失败');
    await fs.mkdir(this.outputDirectory, { recursive: true });
    const base = `${ref}`;
    const domPath = path.join(this.outputDirectory, `${base}.html`);
    const textPath = path.join(this.outputDirectory, `${base}.txt`);
    const screenshotPath = path.join(this.outputDirectory, `${base}.png`);
    const capturedAt = Date.now();
    const metadata = `<!-- MyAgent research source\n${JSON.stringify({ requestedUrl, finalUrl, capturedAt, title: contents.getTitle() })}\n-->\n`;
    const text = snapshot.text.trim();
    await Promise.all([
      fs.writeFile(domPath, metadata + snapshot.html, { mode: 0o600 }),
      fs.writeFile(textPath, `Source: ${finalUrl}\nRequested: ${requestedUrl}\nCaptured: ${new Date(capturedAt).toISOString()}\n\n${text}`, { mode: 0o600 }),
      fs.writeFile(screenshotPath, png, { mode: 0o600 }),
    ]);
    const sentences = text.split(/(?<=[。！？!?])\s*|\n+/).map((item) => item.trim()).filter((item) => item.length > 20);
    return {
      ref, requestedUrl, url: finalUrl, title: contents.getTitle().trim() || candidate.title || finalUrl,
      text, excerpt: (sentences[0] || text).slice(0, 1600),
      contentHash: createHash('sha256').update(text).digest('hex'), capturedAt,
      screenshotPath, domPath, textPath, links: snapshot.links.slice(0, 100),
      depth: candidate.depth, origin: candidate.origin,
      warnings: [
        ...(text.length >= PAGE_TEXT_LIMIT ? ['正文已达到采集上限'] : []),
        ...(snapshot.domTruncated ? ['DOM 快照已截断'] : []),
      ],
    };
    } finally {
      release();
    }
  }

  async close(): Promise<void> {
    if (this.window) await releasePooledWindow(this.window);
    this.window = undefined;
  }
}
