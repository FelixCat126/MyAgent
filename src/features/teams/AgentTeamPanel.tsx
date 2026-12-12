import React, { useEffect, useState } from 'react';
import { FiPlay, FiSquare, FiDownload } from 'react-icons/fi';
import { useModelStore } from '../../store/modelStore';
import { resolveModelConnection } from '../../store/connectionStore';
import { useSettingStore } from '../../store/settingStore';
import { showError } from '../../store/errorStore';
import MarkdownContent from '../../components/MarkdownContent';
import { TEAM_ROLES, type TeamModelMap, type TeamResult, type TeamRole } from './types';
import type { RuntimeTask } from '../runtime/api';

const roleNames: Record<TeamRole, string> = {
  investigator: '调查员',
  analyst: '分析员',
  critic: '质疑者',
  reviewer: '复核员',
  editor: '整理者',
};

export const AgentTeamPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const models = useModelStore((state) => state.models);
  const [goal, setGoal] = useState('');
  const [roleModels, setRoleModels] = useState<Record<string, string>>({});
  const [task, setTask] = useState<RuntimeTask | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const chatModels = models.filter((model) => model.isChatModel !== false);

  useEffect(() => {
    void window.electron.runtimeGetState().then((snapshot) => {
      const latest = [...snapshot.tasks].reverse().find((item) => item.kind === 'team');
      if (latest) setTask(latest);
    });
  }, []);

  useEffect(() => {
    if (!task || !['running', 'queued'].includes(task.status)) return;
    const timer = window.setInterval(() => {
      void window.electron.runtimeGetState().then((snapshot) => {
        const next = snapshot.tasks.find((item) => item.id === task.id);
        if (next) setTask(next);
      });
    }, 500);
    return () => window.clearInterval(timer);
  }, [task]);

  const start = async () => {
    if (!goal.trim()) { setError(zh ? '请输入团队任务目标' : 'Enter a goal'); return; }
    setError('');
    const fallbackId = roleModels.fallback || chatModels[0]?.id;
    const modelMap: TeamModelMap = { fallback: chatModels.find((model) => model.id === fallbackId) };
    for (const role of TEAM_ROLES) {
      const id = roleModels[role] || fallbackId;
      const model = chatModels.find((item) => item.id === id);
      if (model) modelMap[role] = resolveModelConnection(model);
    }
    if (modelMap.fallback) modelMap.fallback = resolveModelConnection(modelMap.fallback);
    setBusy(true);
    try {
      const result = await window.electron.teamRun({ goal: goal.trim(), models: modelMap });
      const snapshot = await window.electron.runtimeGetState();
      setTask(snapshot.tasks.find((item) => item.id === result.taskId) ?? null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const result = task?.result as TeamResult | undefined;
  const finalContent = result?.finalContent ?? '';

  return (
    <div className="space-y-4" data-testid="agent-team-panel">
      <div><h3 className="text-sm font-medium">{zh ? '专业角色协作 Agent' : 'Professional role-based agent team'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '调查、分析、质疑、复核、整理各自使用独立上下文；失败保留已完成产物。' : 'Independent contexts for investigation, analysis, critique, review and editing. Completed work is preserved on failure.'}</p></div>
      <textarea aria-label={zh ? '团队任务目标' : 'Team goal'} className="min-h-20 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900" value={goal} onChange={(event) => setGoal(event.target.value)} placeholder={zh ? '例如：整理这批材料并生成带来源的调查报告' : 'e.g. Investigate these materials and produce a sourced report'} />
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{TEAM_ROLES.map((role) => <label key={role} className="text-xs">{roleNames[role]}<select aria-label={roleNames[role]} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-900" value={roleModels[role] ?? roleModels.fallback ?? chatModels[0]?.id ?? ''} onChange={(event) => setRoleModels((current) => ({ ...current, [role]: event.target.value }))}><option value="">{zh ? '默认模型' : 'Default model'}</option>{chatModels.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select></label>)}</div>
      <div className="flex gap-2"><button type="button" disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-4 py-2 text-xs text-white disabled:opacity-45" onClick={() => void start()}><FiPlay />{busy ? (zh ? '启动中…' : 'Starting…') : (zh ? '启动团队' : 'Start team')}</button>{task && ['running', 'queued'].includes(task.status) ? <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-2 text-xs dark:border-slate-600" onClick={() => void window.electron.runtimeCancelTask(task.id)}><FiSquare />{zh ? '停止' : 'Stop'}</button> : null}{finalContent ? <><button type="button" className="rounded-lg border border-stone-300 px-3 py-2 text-xs dark:border-slate-600" onClick={() => void exportFinal('docx')}><FiDownload className="mr-1 inline" />Word</button><button type="button" className="rounded-lg border border-stone-300 px-3 py-2 text-xs dark:border-slate-600" onClick={() => void exportFinal('pdf')}><FiDownload className="mr-1 inline" />PDF</button></> : null}</div>
      {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}
      {task ? <section className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><div className="flex items-center gap-2 text-xs text-stone-500 dark:text-slate-400"><span>{task.title}</span><span>· {task.status}</span></div>{(result?.roles ?? (task.checkpoint as unknown as { roles?: TeamResult['roles'] }).roles ?? []).map((role) => <details key={role.role} className="rounded-lg border border-stone-100 p-2 dark:border-slate-800"><summary className="cursor-pointer text-xs">{roleNames[role.role]} · {role.modelName} · {role.status}</summary><div className="mt-2 text-xs"><MarkdownContent text={role.content || role.error || (zh ? '未完成' : 'Incomplete')} copyCodeLabel="Copy" /></div></details>)}</section> : null}
      {finalContent ? <section className="rounded-xl border border-primary-200 bg-primary-50/50 p-3 dark:border-primary-900/50 dark:bg-primary-950/20"><h4 className="mb-2 text-sm font-medium">{zh ? '最终交付' : 'Final deliverable'}</h4><MarkdownContent text={finalContent} copyCodeLabel="Copy" /></section> : null}
    </div>
  );

  async function exportFinal(format: 'docx' | 'pdf') {
    const response = await window.electron.saveAssistantExport({ format, content: finalContent, defaultBaseName: zh ? '团队协作报告' : 'Agent team report' });
    if (!response.ok && response.error) showError('common.operationFailed', { detail: response.error });
  }
};
