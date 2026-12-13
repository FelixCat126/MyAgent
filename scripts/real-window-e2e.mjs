import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const root = process.cwd();
const binary = process.env.MYAGENT_SMOKE_BINARY || path.join(root, 'release', 'mac-arm64', 'MyAgent.app', 'Contents', 'MacOS', 'MyAgent');
const port = Number(process.env.MYAGENT_E2E_PORT || 9288);
const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-real-window-e2e-'));
const documentsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-real-window-docs-'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];

const child = spawn(binary, [`--remote-debugging-port=${port}`], {
  env: {
    ...process.env,
    MYAGENT_TEST_MODE: '1',
    MYAGENT_TEST_DATA_DIR: dataDir,
    MYAGENT_TEST_DOCUMENTS_DIR: documentsDir,
  },
  stdio: 'ignore',
});

let ws;
try {
  let target;
  for (let i = 0; i < 120; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((item) => item.type === 'page' && !item.url.startsWith('devtools://'));
      if (target) break;
    } catch {
      // waiting for Electron CDP endpoint
    }
    await sleep(250);
  }
  if (!target) throw new Error('未找到应用 CDP 页面，Electron 窗口未成功拉起');

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

  let sequence = 0;
  const pending = new Map();
  ws.on('message', (raw) => {
    const message = JSON.parse(String(raw));
    if (!message.id || !pending.has(message.id)) return;
    const item = pending.get(message.id);
    pending.delete(message.id);
    message.error ? item.reject(new Error(JSON.stringify(message.error))) : item.resolve(message.result);
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };

  const check = (name, value, detail) => {
    results.push({ name, ok: Boolean(value), detail });
    if (!value) throw new Error(`${name} 失败：${JSON.stringify(detail ?? '未通过')}`);
  };

  // 1. Wait for main titlebar to mount (no white screen)
  let mounted = false;
  for (let i = 0; i < 80; i += 1) {
    if (await evaluate(`!!document.querySelector('[data-testid="app-titlebar-actions"]')`)) {
      mounted = true;
      break;
    }
    await sleep(250);
  }
  check('Electron实窗渲染与标题栏挂载', mounted);

  // Dismiss onboarding if present
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='跳过')?.click();true`);
  await sleep(150);
  await evaluate(`document.querySelector('button[aria-label="关闭"]')?.click();true`);
  await sleep(150);
  await evaluate(`document.querySelector('button[aria-label="新对话"]')?.click();true`);
  await sleep(250);

  // 2. Verify Cmd+K CommandPalette & 4 2.0 packs + health report action
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));true`);
  await sleep(150);
  const paletteOk = await evaluate(`!!document.querySelector('[role="dialog"][aria-label="命令面板"]') && document.body.innerText.includes('知识产权全生命周期专家 2.0') && document.body.innerText.includes('复制环境运行体检报告')`);
  check('⌘K命令面板与四大2.0职业包入口', paletteOk);
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));true`);
  await sleep(100);

  // 3. Verify Cmd+/ ShortcutsModal
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', metaKey: true, bubbles: true }));true`);
  await sleep(150);
  const shortcutsOk = await evaluate(`!!document.querySelector('[data-testid="shortcuts-modal"]')`);
  check('⌘/桌面快捷键速查浮窗', shortcutsOk);
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));true`);
  await sleep(100);

  // 4. Verify "/" slash command menu in real ChatComposer
  await evaluate(`(() => {
    const ta = document.querySelector('textarea');
    if (!ta) return false;
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ta), 'value').set;
    setter.call(ta, '/');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(150);
  const slashOk = await evaluate(`!!document.querySelector('[data-testid="slash-command-menu"]') && document.querySelectorAll('[data-testid="slash-command-menu"] [role="option"]').length >= 13`);
  check('输入框斜杠指令菜单(>=13项)', slashOk);

  // 5. Verify all 4 bundled 2.0.0 professional packs seeded AND rolePacks:list succeeds in real Electron main process
  const packCheck = await evaluate(`(async () => {
    const state = await window.electron.professionalPackStates();
    const list = Array.isArray(state) ? state : (state?.states ?? state?.packs ?? []);
    const rolePacks = await window.electron.rolePacksList();
    return {
      states: list.map(p => ({ id: p.packId || p.id, version: p.active?.version || p.version })),
      rolePacks: Array.isArray(rolePacks) ? rolePacks.map(r => ({ id: r.id, activeVersion: r.activeVersion })) : [],
    };
  })()`);
  const expectedIds = ['finance-cn', 'ip-cn', 'lawyer-cn', 'medical-research-cn'];
  const all20 = expectedIds.every((id) =>
    packCheck.states.some((p) => p.id === id && p.version === '2.0.0')
    && packCheck.rolePacks.some((r) => r.id === id && r.activeVersion === '2.0.0'),
  );
  check('四大职业包实机自动播种2.0.0及rolePacks:list验签', all20, packCheck);

  // 6. Verify Settings -> Privacy Gateway toggle + Independent per-pack subscription panels -> Global Model & Token Metrics panel
  await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-settings'));true`);
  await sleep(300);
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.includes('应用与隐私'))?.click();true`);
  await sleep(200);
  await evaluate(`document.querySelector('section[aria-labelledby="settings-app-heading"] button[aria-expanded="false"]')?.click();true`);
  await sleep(150);
  const privacyToggleOk = await evaluate(`!!document.querySelector('[data-testid="privacy-gateway-toggle"]') && !!document.querySelector('[data-testid="hybrid-routing-toggle"]')`);
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.innerText.includes('职业能力'))?.click();true`);
  await sleep(450);
  const settingsPackOk = await evaluate(`(() => {
    const cards = ['finance-cn', 'ip-cn', 'lawyer-cn', 'medical-research-cn'].every((id) => !!document.querySelector('[data-testid="pack-catalog-' + id + '"]'));
    const financeCard = document.querySelector('[data-testid="pack-catalog-finance-cn"]');
    const btn = financeCard && [...financeCard.querySelectorAll('button')].find((b) => b.innerText.includes('订阅与许可证管理'));
    btn?.click();
    return { cards, clickedFinanceSub: Boolean(btn) };
  })()`);
  await sleep(150);
  const financeInlineSubOk = await evaluate(`!!document.querySelector('[data-testid="pack-subscription-panel-finance-cn"]')`);
  await evaluate(`[...document.querySelectorAll('button')].find((b) => b.innerText.includes('全局模型与 Token 计量'))?.click();true`);
  await sleep(350);
  const metricsCardOk = await evaluate(`!!document.querySelector('[data-testid="metrics-total-tokens"]')`);
  check('设置页隐私网关、各职业包独立订阅面板及全局Token计量', privacyToggleOk && settingsPackOk.cards && settingsPackOk.clickedFinanceSub && financeInlineSubOk && metricsCardOk, {
    privacyToggleOk,
    ...settingsPackOk,
    financeInlineSubOk,
    metricsCardOk,
  });

  // 7. Verify renderer heap memory stays well under 250 MB
  await send('Performance.enable');
  const metrics = await send('Performance.getMetrics');
  const heap = metrics?.metrics?.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0;
  const heapMb = Math.round(heap / (1024 * 1024));
  check('实窗渲染进程内存预算(<250MB)', heap > 0 && heap < 250 * 1024 * 1024, `${heapMb} MB`);

  console.log(JSON.stringify({ ok: true, checkedCount: results.length, results }, null, 2));
} finally {
  if (ws) ws.close();
  child.kill('SIGTERM');
  await sleep(500);
  if (!child.killed) child.kill('SIGKILL');
  await fs.rm(dataDir, { recursive: true, force: true }).catch(() => undefined);
  await fs.rm(documentsDir, { recursive: true, force: true }).catch(() => undefined);
}
