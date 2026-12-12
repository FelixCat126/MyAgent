import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FiDownload, FiPlay, FiPlus } from 'react-icons/fi';
import { useModelStore } from '../../store/modelStore';
import { resolveModelConnection } from '../../store/connectionStore';
import { useSettingStore } from '../../store/settingStore';
import { showError } from '../../store/errorStore';
import { localFileProtocolUrl } from '../../utils/localFileUrl';
import { buildLegalReviewIssues } from '../legal/evidence';
import { extractMeetingActionItems, formatMeetingTime, meetingToMarkdown, turnsFromTranscript, turnsToLegalFacts, type MeetingTurn } from './transcript';
import { registerEvidenceBundle } from '../evidenceGraph/store';
import { useMatterStore } from '../matters/store';

export const MeetingPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const workspaceId = useMatterStore((state) => state.activeMatterId) ?? undefined;
  const models = useModelStore((state) => state.models);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [path, setPath] = useState('');
  const [modelId, setModelId] = useState('');
  const [turns, setTurns] = useState<MeetingTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const facts = useMemo(() => turnsToLegalFacts(turns, path), [turns, path]);
  const issues = useMemo(() => buildLegalReviewIssues(facts), [facts]);
  const actions = useMemo(() => extractMeetingActionItems(turns), [turns]);
  useEffect(() => {
    if (path && turns.length) registerEvidenceBundle({ audioPath: path, turns, actions, createdAt: Date.now() }, { matterId: workspaceId, bundleId: `meeting:${path}` });
  }, [path, turns, actions, workspaceId]);
  const transcriptionModels = models.filter((model) => (model.provider === 'openai' || model.provider === 'custom') && model.isChatModel !== false);

  const transcribe = async () => {
    const model = transcriptionModels.find((item) => item.id === modelId) ?? transcriptionModels[0];
    if (!path) { setError(zh ? '请选择音频文件' : 'Choose an audio file'); return; }
    if (!model) { setError(zh ? '请选择支持转写的 OpenAI 兼容服务' : 'Choose an OpenAI-compatible transcription service'); return; }
    const config = resolveModelConnection(model);
    if (!config.apiKey?.trim()) { setError(zh ? '转写服务缺少 API Key' : 'Missing transcription API key'); return; }
    setBusy(true); setError('');
    try {
      const result = await window.electron.meetingTranscribe({ path, config: { provider: config.provider, apiUrl: config.apiUrl, apiKey: config.apiKey, language: locale } });
      if (!result.ok) { setError(result.error || 'Transcription failed'); return; }
      const nextTurns = turnsFromTranscript({ text: result.text ?? '', segments: result.segments });
      setTurns(nextTurns);
      setNotice(zh ? `已完成 ${nextTurns.length} 段转写，请复核说话人和内容` : `${nextTurns.length} turns transcribed; review speakers and text`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const createTasks = async () => {
    for (const action of actions) {
      await window.electron.runtimeCreateTask({ title: action.text.slice(0, 80), kind: 'reminder', prompt: action.text, ...(workspaceId?{workspaceId}:{}), checkpoint: { audioPath: path, start: action.start, speaker: action.speaker, ...(workspaceId?{workspaceId}:{}) } });
    }
    setNotice(zh ? `已把 ${actions.length} 条待办加入任务中心` : `${actions.length} action items added to the task center`);
  };

  const exportNotes = async (format: 'docx' | 'pdf') => {
    const result = await window.electron.saveAssistantExport({ format, content: meetingToMarkdown(turns, facts, issues, path), defaultBaseName: zh ? '会议纪要与证据时间轴' : 'Meeting notes' });
    if (!result.ok && result.error) showError('common.operationFailed', { detail: result.error });
  };

  const seek = (start?: number) => {
    if (start === undefined || !audioRef.current) return;
    audioRef.current.currentTime = start;
    void audioRef.current.play().catch(() => {});
  };

  return (
    <div className="space-y-4" data-testid="meeting-panel">
      <div><h3 className="text-sm font-medium">{zh ? '会议与证据接入 Agent' : 'Meeting & evidence intake agent'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '转写、时间轴、说话人复核、待办和原文回跳；不确定的说话人标为待确认。' : 'Transcription, timeline, speaker review, actions and audio seek. Unknown speakers stay unconfirmed.'}</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" className="rounded-lg border border-stone-300 px-3 py-2 text-xs dark:border-slate-600" onClick={() => void window.electron.meetingChooseAudio().then((value) => { if (value) setPath(value); })}>{zh ? '选择音频' : 'Choose audio'}</button><span className="min-w-0 flex-1 truncate text-xs text-stone-500 dark:text-slate-400">{path || (zh ? '尚未选择文件' : 'No file selected')}</span><select aria-label={zh ? '转写服务' : 'Transcription service'} className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900" value={modelId} onChange={(event) => setModelId(event.target.value)}><option value="">{zh ? '默认转写服务' : 'Default transcription service'}</option>{transcriptionModels.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select><button type="button" disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-3 py-2 text-xs text-white disabled:opacity-45" onClick={() => void transcribe()}><FiPlay />{busy ? (zh ? '转写中…' : 'Transcribing…') : (zh ? '开始转写' : 'Transcribe')}</button></div>
      {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}{notice ? <p role="status" className="text-xs text-emerald-600">{notice}</p> : null}
      {path ? <audio ref={audioRef} className="w-full" src={localFileProtocolUrl(path)} controls preload="none" /> : null}
      {turns.length ? <>
        <div className="flex flex-wrap gap-2"><button type="button" disabled={!actions.length} className="inline-flex items-center gap-1 rounded-lg border border-primary-300 px-3 py-1.5 text-xs text-primary-700 disabled:opacity-45 dark:border-primary-700 dark:text-primary-300" onClick={() => void createTasks()}><FiPlus />{zh ? `待办入任务 (${actions.length})` : `Add actions (${actions.length})`}</button><button type="button" className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-slate-600" onClick={() => void exportNotes('docx')}><FiDownload className="mr-1 inline" />Word</button><button type="button" className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-slate-600" onClick={() => void exportNotes('pdf')}><FiDownload className="mr-1 inline" />PDF</button></div>
        <div className="overflow-auto rounded-xl border border-stone-200 dark:border-slate-700"><table className="w-full min-w-[760px] text-left text-xs"><thead className="bg-stone-100 dark:bg-slate-900"><tr><th className="p-2">{zh ? '时间' : 'Time'}</th><th className="p-2">{zh ? '说话人' : 'Speaker'}</th><th className="p-2">{zh ? '内容' : 'Text'}</th></tr></thead><tbody>{turns.map((turn) => <tr key={turn.id} className="border-t border-stone-100 align-top dark:border-slate-800"><td className="p-1"><button type="button" className="rounded px-1.5 py-1 text-primary-600 hover:bg-primary-50 dark:text-primary-300 dark:hover:bg-primary-950/40" onClick={() => seek(turn.start)}>{formatMeetingTime(turn.start)}</button></td><td className="p-1"><input aria-label={`${turn.id} speaker`} className="w-28 rounded border border-stone-300 bg-white px-1.5 py-1 dark:border-slate-600 dark:bg-slate-900" value={turn.speaker} onChange={(event) => setTurns((current) => current.map((item) => item.id === turn.id ? { ...item, speaker: event.target.value } : item))} /></td><td className="p-1"><textarea aria-label={`${turn.id} text`} className="w-full min-w-80 rounded border border-stone-300 bg-white px-1.5 py-1 dark:border-slate-600 dark:bg-slate-900" value={turn.text} onChange={(event) => setTurns((current) => current.map((item) => item.id === turn.id ? { ...item, text: event.target.value } : item))} /></td></tr>)}</tbody></table></div>
        <p className="text-xs text-amber-600">{zh ? `待核查 ${issues.length} 项；点击时间可回跳音频。` : `${issues.length} review items; click a timestamp to seek audio.`}</p>
      </> : null}
    </div>
  );
};
