import React, { useEffect, useState } from 'react';
import { FiPlus, FiPlay, FiTrash2 } from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import type { EventRule, EventTriggerType, EventApproval } from '../runtime/events';
import type { RuntimeSnapshot } from '../runtime/api';
import { useMatterStore } from '../matters/store';

const emptyRule = (): EventRule => ({
  id: '', name: '', trigger: 'file-added', root: '', pathContains: '', textContains: '', extensions: [],
  cooldownMinutes: 5, maxRunsPerDay: 3, approval: 'never', enabled: true,
  action: { kind: 'notify', title: '', prompt: '', taskKind: 'reminder' },
});
const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';

export const EventsPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const workspaceId = useMatterStore((state) => state.activeMatterId) ?? undefined;
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>({ tasks: [], schedules: [], connections: [] });
  const [draft, setDraft] = useState<EventRule>(() => ({ ...emptyRule(), workspaceId }));
  const [error, setError] = useState('');
  useEffect(() => {
    void window.electron.runtimeGetState().then(setSnapshot);
    return window.electron.onRuntimeChanged(setSnapshot);
  }, []);
  const rules = snapshot.eventRules ?? [];
  const logs = snapshot.eventLogs ?? [];
  const update = (patch: Partial<EventRule>) => setDraft((current) => ({ ...current, ...patch }));
  const updateAction = (patch: Partial<EventRule['action']>) => setDraft((current) => ({ ...current, action: { ...current.action, ...patch } }));

  const save = async () => {
    setError('');
    try {
      const rule = await window.electron.runtimeSaveEventRule({ ...draft, workspaceId: draft.workspaceId ?? workspaceId, name: draft.name.trim() || draft.action.title });
      setDraft(rule);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  const emit = async () => {
    const type: EventTriggerType = draft.trigger;
    await window.electron.runtimeEmitEvent({ type, root: draft.root || undefined, path: draft.root ? `${draft.root}/demo.md` : undefined, text: draft.textContains || draft.action.prompt });
  };

  return (
    <div className="space-y-4" data-testid="events-panel">
      <div>
        <h3 className="text-sm font-medium">{zh ? '主动式事件驱动 Agent' : 'Proactive event-driven agent'}</h3>
        <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '命中才执行；冷却、去重、静默和审批独立控制。' : 'Run only on matches with independent cooldown, dedup, quiet hours and approvals.'}</p>
      </div>
      <section className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700">
        <div className="grid gap-2 sm:grid-cols-2">
          <input aria-label={zh ? '规则名称' : 'Rule name'} className={inputClass} value={draft.name} placeholder={zh ? '规则名称' : 'Rule name'} onChange={(event) => update({ name: event.target.value })} />
          <select aria-label={zh ? '事件类型' : 'Event type'} className={inputClass} value={draft.trigger} onChange={(event) => update({ trigger: event.target.value as EventTriggerType })}>
            <option value="file-added">{zh ? '文件新增' : 'File added'}</option>
            <option value="file-changed">{zh ? '文件修改' : 'File changed'}</option>
            <option value="task-completed">{zh ? '任务完成' : 'Task completed'}</option>
            <option value="knowledge-updated">{zh ? '知识库更新' : 'Knowledge updated'}</option>
            <option value="web-changed">{zh ? '网页变化' : 'Web changed'}</option>
            <option value="manual">{zh ? '手动模拟' : 'Manual event'}</option>
          </select>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex gap-1"><input aria-label={zh ? '授权目录' : 'Authorized directory'} className={inputClass} value={draft.root ?? ''} placeholder={zh ? '授权目录（文件事件必填）' : 'Authorized directory (required for files)'} onChange={(event) => update({ root: event.target.value })} /><button type="button" aria-label={zh ? '选择事件目录' : 'Choose event directory'} className="shrink-0 rounded-lg border border-stone-300 px-2 text-xs dark:border-slate-600" onClick={() => void window.electron.runtimeChooseDirectory().then((root) => { if (root) update({ root }); })}>{zh ? '选择' : 'Choose'}</button></div>
          <input aria-label={zh ? '路径过滤' : 'Path filter'} className={inputClass} value={draft.pathContains ?? ''} placeholder={zh ? '路径包含（可选）' : 'Path contains (optional)'} onChange={(event) => update({ pathContains: event.target.value })} />
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <input aria-label={zh ? '文本过滤' : 'Text filter'} className={inputClass} value={draft.textContains ?? ''} placeholder={zh ? '文本包含（可选）' : 'Text contains (optional)'} onChange={(event) => update({ textContains: event.target.value })} />
          <input aria-label={zh ? '扩展名过滤' : 'Extensions'} className={inputClass} value={(draft.extensions ?? []).join(',')} placeholder=".docx,.pdf" onChange={(event) => update({ extensions: event.target.value.split(',').map((item) => item.trim()).filter(Boolean) })} />
          <select aria-label={zh ? '审批方式' : 'Approval'} className={inputClass} value={draft.approval} onChange={(event) => update({ approval: event.target.value as EventApproval })}>
            <option value="never">{zh ? '只读自动执行' : 'Auto read-only'}</option>
            <option value="write-only">{zh ? '写操作需审批' : 'Approve writes'}</option>
            <option value="always">{zh ? '始终审批' : 'Always approve'}</option>
          </select>
        </div>
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="text-xs">{zh ? '冷却（分钟）' : 'Cooldown (min)'}<input aria-label={zh ? '冷却分钟' : 'Cooldown minutes'} type="number" min="0" className={inputClass} value={draft.cooldownMinutes} onChange={(event) => update({ cooldownMinutes: Math.max(0, Number(event.target.value) || 0) })} /></label>
          <label className="text-xs">{zh ? '每日上限' : 'Daily limit'}<input aria-label={zh ? '每日上限' : 'Daily limit'} type="number" min="1" className={inputClass} value={draft.maxRunsPerDay} onChange={(event) => update({ maxRunsPerDay: Math.max(1, Number(event.target.value) || 1) })} /></label>
          <label className="text-xs">{zh ? '静默开始' : 'Quiet start'}<input aria-label={zh ? '静默开始小时' : 'Quiet start hour'} type="number" min="0" max="23" className={inputClass} value={draft.quietStartHour ?? ''} onChange={(event) => update({ quietStartHour: event.target.value === '' ? undefined : Number(event.target.value) })} /></label>
          <label className="text-xs">{zh ? '静默结束' : 'Quiet end'}<input aria-label={zh ? '静默结束小时' : 'Quiet end hour'} type="number" min="0" max="23" className={inputClass} value={draft.quietEndHour ?? ''} onChange={(event) => update({ quietEndHour: event.target.value === '' ? undefined : Number(event.target.value) })} /></label>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <select aria-label={zh ? '动作类型' : 'Action type'} className={inputClass} value={draft.action.kind} onChange={(event) => updateAction({ kind: event.target.value as EventRule['action']['kind'] })}>
            <option value="notify">{zh ? '系统通知' : 'Notify'}</option>
            <option value="create-task">{zh ? '创建后续任务' : 'Create task'}</option>
          </select>
          <select aria-label={zh ? '后续任务类型' : 'Follow-up task kind'} className={inputClass} value={draft.action.taskKind ?? 'reminder'} onChange={(event) => updateAction({ taskKind: event.target.value as EventRule['action']['taskKind'] })}>
            <option value="reminder">{zh ? '提醒' : 'Reminder'}</option>
            <option value="agent">{zh ? 'Agent 任务' : 'Agent task'}</option>
            <option value="agent">{zh ? 'Agent 任务（可能写操作）' : 'Agent task (may write)'}</option>
            <option value="research">{zh ? '网页研究（仅证据）' : 'Web research (evidence only)'}</option>
          </select>
        </div>
        {draft.action.taskKind === 'research' ? <label className="block text-xs">{zh ? '每次研究最多页数' : 'Maximum research pages'}<input aria-label={zh ? '事件研究页数' : 'Event research pages'} type="number" min="1" max="6" className={`${inputClass} mt-1`} value={draft.action.maxPages ?? 3} onChange={(event) => updateAction({ maxPages: Math.min(6, Math.max(1, Number(event.target.value) || 1)) })} /></label> : null}
        <input aria-label={zh ? '动作标题' : 'Action title'} className={inputClass} value={draft.action.title} placeholder={zh ? '动作标题' : 'Action title'} onChange={(event) => updateAction({ title: event.target.value })} />
        <textarea aria-label={zh ? '动作内容' : 'Action prompt'} className={`${inputClass} min-h-16`} value={draft.action.prompt} placeholder={zh ? '通知或后续任务内容' : 'Notification or follow-up prompt'} onChange={(event) => updateAction({ prompt: event.target.value })} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-3 py-1.5 text-xs text-white" onClick={() => void save()}><FiPlus />{zh ? '保存规则' : 'Save rule'}</button>
          <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-slate-600" onClick={() => void emit()}><FiPlay />{zh ? '模拟一次事件' : 'Emit test event'}</button>
        </div>
        {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}
      </section>
      <section className="space-y-2">
        <h4 className="text-sm font-medium">{zh ? '规则' : 'Rules'}</h4>
        {rules.map((rule) => (
          <div key={rule.id} className="flex items-center gap-2 rounded-lg border border-stone-200 p-2 text-xs dark:border-slate-700">
            <input aria-label={`${rule.name} enabled`} type="checkbox" checked={rule.enabled} onChange={(event) => void window.electron.runtimeSaveEventRule({ ...rule, enabled: event.target.checked })} />
            <span className="min-w-0 flex-1 truncate">{rule.name} · {rule.trigger} · {rule.approval}</span>
            <button type="button" className="rounded-lg border border-stone-300 px-2 py-1 dark:border-slate-600" onClick={() => setDraft(rule)}>{zh ? '编辑' : 'Edit'}</button>
            <button type="button" aria-label={`${zh ? '删除规则' : 'Delete rule'} ${rule.name}`} className="rounded p-1 text-rose-500" onClick={() => void window.electron.runtimeDeleteEventRule(rule.id)}><FiTrash2 /></button>
          </div>
        ))}
      </section>
      <section className="space-y-1">
        <h4 className="text-sm font-medium">{zh ? '最近事件' : 'Recent events'}</h4>
        {[...logs].reverse().slice(0, 12).map((log) => <p key={log.id} className="text-xs text-stone-500 dark:text-slate-400">{new Date(log.at).toLocaleTimeString()} · {log.type} · {log.status}{log.message ? ` · ${log.message}` : ''}</p>)}
      </section>
    </div>
  );
};
