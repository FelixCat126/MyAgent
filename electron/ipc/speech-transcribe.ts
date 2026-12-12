import { ipcMain } from 'electron';
import axios from 'axios';
import FormData from 'form-data';
import type { ModelConfig } from '../../src/types';
import { resolveOpenAiCompatibleBaseUrl } from '../../src/utils/openAiCompatBase';

export type TranscribePayload = {
  audio: number[];
  mimeType?: string;
  apiUrl: string;
  apiKey: string;
  provider: ModelConfig['provider'];
  whisperModel?: string;
  language?: string;
};

export type TranscribeSegment = { start: number; end: number; text: string };
export type TranscribeResult = { ok: true; text: string; segments?: TranscribeSegment[] } | { ok: false; error: string };

export async function transcribeAudioOpenAI(payload: TranscribePayload): Promise<TranscribeResult> {
  try {
    const key = String(payload.apiKey ?? '').trim();
    if (!key) return { ok: false, error: 'missing_api_key' };
    const buf = Buffer.from(payload.audio ?? []);
    if (buf.length < 64) return { ok: false, error: 'audio_too_short' };
    const mt = (payload.mimeType || 'audio/webm').split(';')[0]?.trim() || 'audio/webm';
    const ext = mt.includes('webm') ? 'webm' : mt.includes('mp4') || mt.includes('m4a') ? 'm4a' : mt.includes('wav') ? 'wav' : 'webm';
    const base = resolveOpenAiCompatibleBaseUrl(String(payload.apiUrl ?? '').trim(), payload.provider);
    const model = String(payload.whisperModel ?? '').trim() || 'whisper-1';
    const lang = String(payload.language ?? '').trim();
    const post = async (verbose: boolean) => {
      const form = new FormData();
      form.append('file', buf, { filename: `speech.${ext}`, contentType: mt });
      form.append('model', model);
      if (lang === 'zh' || lang === 'en') form.append('language', lang);
      if (verbose) form.append('response_format', 'verbose_json');
      const { data, status } = await axios.post(`${base}/audio/transcriptions`, form, {
        headers: { ...form.getHeaders(), Authorization: `Bearer ${key}` },
        timeout: 180_000,
        validateStatus: () => true,
      });
      return { data, status };
    };
    let { data, status } = await post(true);
    if ((status === 400 || status === 422) && data) {
      const fallback = await post(false);
      data = fallback.data;
      status = fallback.status;
    }
    if (status >= 200 && status < 300 && data && typeof (data as { text?: unknown }).text === 'string') {
      const segments = Array.isArray((data as { segments?: unknown }).segments)
        ? (data as { segments: Array<Record<string, unknown>> }).segments.flatMap((segment) => {
            const start = Number(segment.start);
            const end = Number(segment.end);
            const text = String(segment.text ?? '').trim();
            return Number.isFinite(start) && Number.isFinite(end) && end >= start && text ? [{ start, end, text }] : [];
          })
        : undefined;
      return { ok: true, text: String((data as { text: string }).text), ...(segments?.length ? { segments } : {}) };
    }
    let detail = '';
    if (typeof data === 'object' && data !== null && 'error' in data) {
      const er = (data as { error?: { message?: string } }).error?.message;
      if (typeof er === 'string') detail = er;
    }
    if (!detail && typeof data === 'string') detail = data;
    return { ok: false, error: detail || `http_${status}` };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: msg.slice(0, 400) };
  }
}

ipcMain.handle('transcribe-audio-openai', async (_e, payload: TranscribePayload) => transcribeAudioOpenAI(payload));
