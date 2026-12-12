/**
 * 模型连接测试 + 模型列表拉取。
 *
 * - chat:test-connection：向 chat completions 发最小请求（max_tokens=1），按 HTTP 状态
 *   与响应体归类错误（401/403=Key 无效、402/429=余额或限流、404=地址错），给用户可读结论。
 * - chat:list-models：GET /v1/models（openai 兼容），返回 id 列表；不支持时返回明确错误让 UI 回退手填。
 *
 * 两者都不落盘、不改 store——只做即时的网络探测。
 */
import { ipcMain } from 'electron';
import axios from 'axios';
import { chatTestUrl, modelListUrl } from '../shared/chatProviderPresets';

const PROBE_TIMEOUT_MS = 15_000;

function classifyAxiosError(e: unknown, host: string): { ok: false; error: string; kind: string } {
  const ax = e as { response?: { status?: number; data?: unknown }; code?: string; message?: string } | undefined;
  const status = ax?.response?.status;
  if (status === 401 || status === 403) {
    return { ok: false, error: `鉴权失败（HTTP ${status}）：API Key 无效或无权限`, kind: 'auth' };
  }
  if (status === 402) {
    return { ok: false, error: '账户余额不足（HTTP 402）', kind: 'billing' };
  }
  if (status === 429) {
    return { ok: false, error: '触发限流（HTTP 429）：地址与 Key 基本可用，稍后重试', kind: 'rate-limit' };
  }
  if (status === 404) {
    return { ok: false, error: `地址不存在（HTTP 404）：请检查 API 地址是否指向 ${host} 的模型接口`, kind: 'not-found' };
  }
  if (status && status >= 500) {
    return { ok: false, error: `服务端错误（HTTP ${status}）：厂商服务暂不可用`, kind: 'server' };
  }
  if (ax?.code === 'ECONNREFUSED' || ax?.code === 'ENOTFOUND' || ax?.code === 'ETIMEDOUT') {
    return { ok: false, error: `无法连接（${ax.code}）：请检查地址与网络`, kind: 'network' };
  }
  return { ok: false, error: ax?.message || String(e), kind: 'unknown' };
}

ipcMain.handle(
  'chat:test-connection',
  async (
    _e,
    arg: { apiUrl: string; apiKey?: string; modelName?: string; chatApiMode?: 'openai' | 'anthropic' | 'auto' }
  ) => {
    const apiUrl = String(arg?.apiUrl || '').trim();
    if (!apiUrl) return { ok: false as const, error: '请先填写 API 地址', kind: 'input' };
    let host = apiUrl;
    try {
      host = new URL(apiUrl).host;
    } catch {
      return { ok: false as const, error: 'API 地址格式无效', kind: 'input' };
    }

    const model = String(arg?.modelName || '').trim() || 'gpt-4o-mini';
    const isAnthropic = arg?.chatApiMode === 'anthropic' || /anthropic\.com/i.test(apiUrl);

    try {
      if (isAnthropic) {
        const base = apiUrl.replace(/\/+$/, '').replace(/\/v1$/i, '');
        await axios.post(
          `${base}/v1/messages`,
          { model, max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] },
          {
            timeout: PROBE_TIMEOUT_MS,
            headers: {
              'x-api-key': String(arg?.apiKey || ''),
              'anthropic-version': '2023-06-01',
              'Content-Type': 'application/json',
            },
          }
        );
      } else {
        await axios.post(
          chatTestUrl(apiUrl),
          { model, max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] },
          {
            timeout: PROBE_TIMEOUT_MS,
            headers: {
              Authorization: `Bearer ${String(arg?.apiKey || '')}`,
              'Content-Type': 'application/json',
            },
          }
        );
      }
      return { ok: true as const, message: '连接成功，配置可用' };
    } catch (e) {
      const ax = e as { response?: { status?: number; data?: unknown } };
      /** 400 且提示 model 相关：地址/Key 其实通了，只是模型名不对——按「半成功」归类 */
      if (ax?.response?.status === 400) {
        const data = ax?.response?.data as { error?: { message?: string }; message?: string } | undefined;
        const msg = String(data?.error?.message || data?.message || '');
        if (/model/i.test(msg)) {
          return {
            ok: true as const,
            message: `连接正常，但模型名可能不对：${msg.slice(0, 160)}`,
            warn: true,
          };
        }
      }
      return classifyAxiosError(e, host);
    }
  }
);

ipcMain.handle('chat:list-models', async (_e, arg: { apiUrl: string; apiKey?: string }) => {
  const apiUrl = String(arg?.apiUrl || '').trim();
  if (!apiUrl) return { ok: false as const, error: '请先填写 API 地址', kind: 'input' };
  try {
    const { data } = await axios.get(modelListUrl(apiUrl), {
      timeout: PROBE_TIMEOUT_MS,
      headers: { Authorization: `Bearer ${String(arg?.apiKey || '')}` },
    });
    const raw = (data as { data?: unknown; models?: unknown })?.data ?? (data as { models?: unknown })?.models;
    const ids = Array.isArray(raw)
      ? raw
          .map((m) => {
            const rec = m as { id?: unknown; name?: unknown };
            return typeof rec?.id === 'string' ? rec.id : typeof rec?.name === 'string' ? rec.name : '';
          })
          .filter(Boolean)
      : [];
    return { ok: true as const, models: ids };
  } catch (e) {
    return classifyAxiosError(e, apiUrl);
  }
});
