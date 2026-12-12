import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function closePreviousTourApp(port) {
  try {
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    if (!version.webSocketDebuggerUrl) return;
    const socket = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((resolve) => { socket.once('open', resolve); socket.once('error', resolve); });
    socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    await sleep(500);
    socket.close();
    await sleep(500);
  } catch { /* No previous tour instance on this dedicated port. */ }
}

export async function launchPackagedTour({ port = 9288, outputDir, extraEnv = {}, prepareDocuments } = {}) {
  await closePreviousTourApp(port);
  const root = REPO_ROOT;
  const binary = process.env.MYAGENT_TOUR_BINARY || path.join(root, 'release', 'mac-arm64', 'MyAgent.app', 'Contents', 'MacOS', 'MyAgent');
  const dataDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-iteration-data-')));
  const documentsDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-iteration-documents-')));
  const preparedEnv = prepareDocuments ? await prepareDocuments(documentsDir) : {};
  const child = spawn(binary, [
    ...(process.env.MYAGENT_TOUR_APP_PATH ? [process.env.MYAGENT_TOUR_APP_PATH] : []),
    `--remote-debugging-port=${port}`,
  ], {
    env: { ...process.env, MYAGENT_TEST_MODE: '1', MYAGENT_TEST_DATA_DIR: dataDir, MYAGENT_TEST_DOCUMENTS_DIR: documentsDir, ...extraEnv, ...preparedEnv },
    stdio: 'ignore',
  });
  let ws;
  try {
    let target;
    for (let index = 0; index < 160; index += 1) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = list.find((item) => item.type === 'page' && !item.url.startsWith('devtools://'));
        if (target) break;
      } catch { /* Wait for the application window. */ }
      await sleep(250);
    }
    if (!target) throw new Error('未找到安装包 CDP 页面');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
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
    const screenshot = async (name) => {
      const result = await Promise.race([
        send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }),
        sleep(30_000).then(() => { throw new Error(`截图超时：${name}；请检查后台页面渲染状态`); }),
      ]);
      const file = path.join(outputDir, `${name}.png`);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, Buffer.from(result.data, 'base64'));
      return file;
    };
    const close = async () => {
      if (ws) ws.close();
      child.kill('SIGTERM');
      await sleep(500);
      if (!child.killed) child.kill('SIGKILL');
    };
    const detach = () => { if (ws) ws.close(); child.unref(); };
    return { child, dataDir, documentsDir, send, evaluate, screenshot, close, detach };
  } catch (error) {
    if (ws) ws.close();
    child.kill('SIGTERM');
    throw error;
  }
}

export function tourCheck(results, name, value, detail) {
  results.push({ name, ok: Boolean(value), detail: detail ?? null });
  if (!value) throw new Error(`${name} 失败：${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
}

export async function clickText(evaluate, text) {
  return evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(item=>item.innerText.trim()===${JSON.stringify(text)});if(!button)return false;button.click();return true})()`);
}

export async function selectProfessionalPack(evaluate, id) {
  const optionId = id || 'general';
  let availabilityEnsured = false;
  const openSelector = () => evaluate(`(()=>{const button=document.querySelector('button[aria-label="对话角色包"]');if(button&&button.getAttribute('aria-expanded')!=='true')button.click();return true})()`);
  await openSelector();
  for (let index = 0; index < 50; index += 1) {
    const state = await evaluate(`(()=>{const option=document.querySelector('[data-testid="role-option-${optionId}"]');return option?{disabled:option.disabled,text:option.innerText}:null})()`);
    if (state && !state.disabled) {
      const selectedName = state.text.split('\n')[0].trim();
      await evaluate(`document.querySelector('[data-testid="role-option-${optionId}"]').click();true`);
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const confirmed = await evaluate(`(()=>{const option=document.querySelector('[data-testid="role-option-${optionId}"]');if(option?.getAttribute('aria-checked')==='true')return true;const button=document.querySelector('button[aria-label="对话角色包"]');return Boolean(button&&!button.disabled&&button.getAttribute('aria-expanded')!=='true'&&button.title.startsWith(${JSON.stringify(selectedName)}))})()`);
        if (confirmed) return true;
        await sleep(100);
      }
      return false;
    }
    if (id === 'lawyer-cn' && state?.text.includes('未启用') && !availabilityEnsured) {
      availabilityEnsured = true;
      await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'entitlement'}}));true`);
      const lawyerToggle = '[data-testid="pack-catalog-lawyer-cn"] input[type="checkbox"]';
      let checkboxReady = false;
      for (let attempt = 0; attempt < 50; attempt += 1) {
        checkboxReady = await evaluate(`!!document.querySelector(${JSON.stringify(lawyerToggle)})`);
        if (checkboxReady) break;
        await sleep(100);
      }
      if (checkboxReady) {
        await evaluate(`(()=>{const checkbox=document.querySelector(${JSON.stringify(lawyerToggle)});if(checkbox&&!checkbox.checked)checkbox.click();return true})()`);
        for (let attempt = 0; attempt < 50; attempt += 1) {
          if (await evaluate(`document.querySelector(${JSON.stringify(lawyerToggle)})?.checked === true`)) break;
          await sleep(100);
        }
      }
      await evaluate(`document.querySelector('[data-gesture-drawer="settings"] button[aria-label="关闭"]')?.click();true`);
      for (let attempt = 0; attempt < 50; attempt += 1) {
        if (await evaluate(`document.querySelector('[data-gesture-drawer="settings"]')?.getAttribute('data-gesture-drawer-open') !== 'true'`)) break;
        await sleep(100);
      }
      await openSelector();
    } else if (state?.text.includes('未订阅')) return false;
    await sleep(100);
  }
  return false;
}

export async function setNativeValue(evaluate, selector, value, eventType = 'input') {
  return evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set;setter.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(${JSON.stringify(eventType)},{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
}
