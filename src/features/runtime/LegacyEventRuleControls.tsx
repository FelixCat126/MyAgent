import React from 'react';
import { useSettingStore } from '../../store/settingStore';
import type { EventApproval, EventRule, EventTriggerType } from './events';

const triggerLabels: Record<EventTriggerType, { zh: string; en: string }> = {
  'file-added': { zh: '文件新增', en: 'File added' },
  'file-changed': { zh: '文件修改', en: 'File changed' },
  'task-completed': { zh: '任务完成', en: 'Task completed' },
  'knowledge-updated': { zh: '知识库更新', en: 'Knowledge updated' },
  'web-changed': { zh: '网页变化', en: 'Web changed' },
  manual: { zh: '手动事件', en: 'Manual event' },
};

const approvalLabels: Record<EventApproval, { zh: string; en: string }> = {
  never: { zh: '只读自动执行', en: 'Auto read-only' },
  'write-only': { zh: '写操作需审批', en: 'Approve writes' },
  always: { zh: '始终审批', en: 'Always approve' },
};

export const LegacyEventRuleControls: React.FC<{
  rules: EventRule[];
  disabled?: boolean;
  onToggle: (rule: EventRule, enabled: boolean) => void;
}> = ({ rules, disabled = false, onToggle }) => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const title = zh ? '已有自动化' : 'Existing automations';

  return (
    <section className="space-y-2" aria-label={title}>
      <h3 className="font-medium">{title}</h3>
      <div className="space-y-2">
        {rules.map((rule) => (
          <div key={rule.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700">
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-medium">{rule.name}</p>
              <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">
                {zh ? '触发' : 'Trigger'}: {triggerLabels[rule.trigger][locale]} · {zh ? '审批' : 'Approval'}: {approvalLabels[rule.approval][locale]}
              </p>
            </div>
            <label className="flex shrink-0 items-center gap-2 text-xs text-stone-600 dark:text-slate-300">
              <input
                type="checkbox"
                className="h-4 w-4 accent-cyan-600"
                aria-label={`${rule.name} · ${zh ? '启用' : 'Enabled'}`}
                checked={rule.enabled}
                disabled={disabled}
                onChange={(event) => onToggle(rule, event.target.checked)}
              />
              {zh ? '启用' : 'Enabled'}
            </label>
          </div>
        ))}
      </div>
    </section>
  );
};
