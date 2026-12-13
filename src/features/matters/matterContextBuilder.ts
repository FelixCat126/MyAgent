import type { RuntimeTask } from '../runtime/api';
import type { RedlineReport } from '../redline/types';
import type { Matter } from './types';
import { collectMatterArtifacts, filterMatterTasks } from './selectors';

export interface MatterConflictAlert {
  id: string;
  source: 'redline' | 'professional-pack';
  severity: 'high' | 'medium' | 'info';
  title: string;
  detail: string;
  timestamp: number;
}

export interface MatterContextSummary {
  matterId: string;
  matterName: string;
  markdown: string;
  artifactCount: number;
  alertCount: number;
  truncated: boolean;
}

/**
 * Aggregates unresolved cross-document redline findings and professional-pack review alerts
 * for a single Matter into a unified chronological alert feed.
 */
export function collectCrossDocumentAlerts(input: {
  matterId: string;
  tasks: readonly RuntimeTask[];
  redlineReports?: readonly RedlineReport[];
}): MatterConflictAlert[] {
  const alerts: MatterConflictAlert[] = [];
  const matterTasks = filterMatterTasks(input.tasks, input.matterId);

  for (const task of matterTasks) {
    if (task.status === 'awaiting_action' || task.status === 'failed') {
      alerts.push({
        id: `task:${task.id}`,
        source: 'professional-pack',
        severity: task.status === 'failed' ? 'high' : 'medium',
        title: `${task.title}（${task.status === 'failed' ? '执行异常' : '待人工复核'}）`,
        detail: task.error || '职业包任务存在待确认审阅项，请前往复核中心或职业工作区处理。',
        timestamp: task.updatedAt,
      });
    }
  }

  for (const report of input.redlineReports ?? []) {
    const reportTs = Date.now();
    for (const change of report.changes) {
      const severity: MatterConflictAlert['severity'] = change.reverted || change.changeType === 'deleted'
        ? 'high'
        : change.changeType === 'modified'
          ? 'medium'
          : 'info';
      if (severity === 'high' || severity === 'medium') {
        alerts.push({
          id: `redline:${report.id}:${change.id}`,
          source: 'redline',
          severity,
          title: `跨版本条款差异：${change.clauseTitle || change.label}`,
          detail: `${change.left?.value ?? ''} -> ${change.right?.value ?? ''}`.trim() || change.label,
          timestamp: reportTs,
        });
      }
    }
  }

  return alerts.sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * Builds a token-budget-bounded Markdown project context snapshot for the active Matter,
 * ready to inject into Chat/Agent prompts without overflowing context limits.
 */
export function buildMatterPromptContext(input: {
  matter: Matter;
  tasks: readonly RuntimeTask[];
  redlineReports?: readonly RedlineReport[];
  maxChars?: number;
}): MatterContextSummary {
  const maxChars = Math.max(400, input.maxChars ?? 3600);
  const matterTasks = filterMatterTasks(input.tasks, input.matter.id);
  const artifacts = collectMatterArtifacts(matterTasks);
  const alerts = collectCrossDocumentAlerts({
    matterId: input.matter.id,
    tasks: matterTasks,
    redlineReports: input.redlineReports,
  });

  const lines: string[] = [
    `## 当前案件/项目上下文：${input.matter.title}`,
    ...(input.matter.description ? [`- **项目说明**：${input.matter.description}`] : []),
    `- **关联任务**：${matterTasks.length} 个 · **交付产物**：${artifacts.length} 个 · **待关注预警**：${alerts.length} 项`,
  ];

  const completedPackTasks = matterTasks
    .filter((task) => task.kind === 'professional-pack' && task.status === 'completed')
    .slice(-5);
  if (completedPackTasks.length) {
    lines.push('', '### 近期职业包确定性核验记录');
    for (const task of completedPackTasks) {
      const originLabel = task.origin ? `${task.origin.packId}@${task.origin.version}` : '职业包';
      lines.push(`- [${originLabel}] ${task.title}`);
    }
  }

  if (alerts.length) {
    lines.push('', '### 跨文档冲突与待复核预警');
    for (const alert of alerts.slice(0, 8)) {
      lines.push(`- [${alert.severity.toUpperCase()}] ${alert.title}：${alert.detail}`);
    }
  }

  if (artifacts.length) {
    lines.push('', '### 已生成底稿与交付文件');
    for (const file of artifacts.slice(0, 8)) {
      lines.push(`- ${file.name}（${file.taskTitle}）`);
    }
  }

  const raw = lines.join('\n');
  const truncated = raw.length > maxChars;
  const markdown = truncated ? `${raw.slice(0, maxChars - 18)}\n…（上下文已按预算截断）` : raw;

  return {
    matterId: input.matter.id,
    matterName: input.matter.title,
    markdown,
    artifactCount: artifacts.length,
    alertCount: alerts.length,
    truncated,
  };
}
