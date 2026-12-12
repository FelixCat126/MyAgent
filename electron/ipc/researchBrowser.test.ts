// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, BrowserWindow: class {} }));
import { acquireResearchBrowserSlot, RESEARCH_SNAPSHOT_SCRIPT } from './researchBrowser';

describe('research browser snapshot script', () => {
  it('is valid JavaScript before being sent to Chromium', () => {
    expect(() => new Function(RESEARCH_SNAPSHOT_SCRIPT)).not.toThrow();
    expect(RESEARCH_SNAPSHOT_SCRIPT).toContain("'<!doctype html>\\n'");
  });

  it('caps concurrent browser captures and releases queued slots', async () => {
    const controller = new AbortController();
    const first = await acquireResearchBrowserSlot(controller.signal);
    const second = await acquireResearchBrowserSlot(controller.signal);
    let thirdStarted = false;
    const thirdPromise = acquireResearchBrowserSlot(controller.signal).then((release) => { thirdStarted = true; return release; });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(thirdStarted).toBe(false);
    first();
    const third = await thirdPromise;
    expect(thirdStarted).toBe(true);
    second();
    third();
  });
});
