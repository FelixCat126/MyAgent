import { dialog, ipcMain } from 'electron';
import fs from 'fs/promises';
import path from 'node:path';
import type { ModelConfig } from '../../src/types';
import { transcribeAudioOpenAI } from './speech-transcribe';

function audioMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.m4a' || ext === '.mp4') return 'audio/mp4';
  if (ext === '.mp3' || ext === '.mpeg') return 'audio/mpeg';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.ogg' || ext === '.oga') return 'audio/ogg';
  if (ext === '.flac') return 'audio/flac';
  return 'audio/webm';
}

ipcMain.handle('meeting:choose-audio', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '音频或视频', extensions: ['m4a', 'mp3', 'wav', 'webm', 'mp4', 'mpeg', 'ogg', 'oga', 'flac'] }] });
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
});

ipcMain.handle('meeting:transcribe', async (_event, arg: { path: string; config: { provider: ModelConfig['provider']; apiUrl: string; apiKey: string; whisperModel?: string; language?: string } }) => {
  try {
    const filePath = path.resolve(String(arg?.path || ''));
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size > 200 * 1024 * 1024) throw new Error('音频文件过大或不存在（上限 200 MB）');
    const buffer = await fs.readFile(filePath);
    const result = await transcribeAudioOpenAI({
      audio: [...buffer],
      mimeType: audioMime(filePath),
      apiUrl: arg.config.apiUrl,
      apiKey: arg.config.apiKey,
      provider: arg.config.provider,
      whisperModel: arg.config.whisperModel,
      language: arg.config.language,
    });
    return { ...result, path: filePath };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
  }
});
