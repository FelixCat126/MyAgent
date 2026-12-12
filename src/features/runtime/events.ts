export type EventTriggerType = 'file-added' | 'file-changed' | 'task-completed' | 'knowledge-updated' | 'web-changed' | 'manual';
export type EventApproval = 'always' | 'never' | 'write-only';

export interface AgentEvent {
  type: EventTriggerType;
  path?: string;
  text?: string;
  taskKind?: string;
  root?: string;
  /** Source version used to distinguish a repeated notification from a real new change. */
  fingerprint?: string;
}

export interface EventRuleAction {
  kind: 'notify' | 'create-task';
  title: string;
  prompt: string;
  taskKind?: 'agent' | 'reminder' | 'research';
  maxPages?: number;
}

export interface EventRule {
  id: string;
  workspaceId?: string;
  name: string;
  trigger: EventTriggerType;
  root?: string;
  pathContains?: string;
  textContains?: string;
  extensions?: string[];
  cooldownMinutes: number;
  maxRunsPerDay: number;
  quietStartHour?: number;
  quietEndHour?: number;
  approval: EventApproval;
  enabled: boolean;
  action: EventRuleAction;
}

export interface EventLog {
  id: string;
  at: number;
  type: EventTriggerType;
  ruleId?: string;
  status: 'received' | 'matched' | 'deduped' | 'started' | 'approval' | 'error';
  message?: string;
}

function normalizedPath(value: string): string {
  const input = value.replace(/\\/g, '/');
  const absolute = input.startsWith('/') || /^[A-Za-z]:/.test(input);
  const parts = input.split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') { if (stack.length && stack.at(-1) !== '..') stack.pop(); else if (!absolute) stack.push(part); }
    else stack.push(part);
  }
  return `${input.startsWith('/') ? '/' : ''}${stack.join('/')}` || (absolute ? '/' : '.');
}

export function eventPathWithin(root: string, candidate: string): boolean {
  const parent = normalizedPath(root).replace(/\/$/, '');
  const child = normalizedPath(candidate);
  return child === parent || child.startsWith(`${parent}/`) || (parent === '' && child.startsWith('/'));
}

export function eventMatchesRule(rule: EventRule, event: AgentEvent): boolean {
  if (!rule.enabled || rule.trigger !== event.type) return false;
  if (rule.root && event.root && !eventPathWithin(rule.root, event.root) && !(event.path && eventPathWithin(rule.root, event.path))) return false;
  if (rule.root && event.path && !eventPathWithin(rule.root, event.path)) return false;
  if (rule.pathContains && !(event.path ?? '').includes(rule.pathContains)) return false;
  if (rule.textContains && rule.trigger !== 'task-completed' && !(event.text ?? '').toLowerCase().includes(rule.textContains.toLowerCase())) return false;
  if (rule.extensions?.length && !rule.extensions.some((ext) => (event.path ?? '').toLowerCase().endsWith(ext.toLowerCase()))) return false;
  if (rule.trigger === 'task-completed' && rule.textContains && !(event.taskKind ?? '').includes(rule.textContains)) return false;
  return true;
}

export function isQuietHour(now: number, startHour?: number, endHour?: number): boolean {
  if (startHour === undefined || endHour === undefined || startHour === endHour) return false;
  const hour = new Date(now).getHours() + new Date(now).getMinutes() / 60;
  if (startHour < endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

export function eventDedupKey(rule: EventRule, event: AgentEvent): string {
  return `${rule.id}:${event.type}:${event.root ?? ''}:${event.path ?? ''}:${event.taskKind ?? ''}:${event.fingerprint ?? ''}`;
}

export function canStartRule(rule: EventRule, event: AgentEvent, history: readonly EventLog[], now = Date.now()): { ok: boolean; reason?: string } {
  if (isQuietHour(now, rule.quietStartHour, rule.quietEndHour)) return { ok: false, reason: 'quiet-hours' };
  const key = eventDedupKey(rule, event);
  if (history.some((log) => log.ruleId === rule.id && ['started', 'approval'].includes(log.status) && log.message === key)) return { ok: false, reason: 'duplicate' };
  const latestStart = history.filter((log) => log.ruleId === rule.id && ['started', 'approval'].includes(log.status)).at(-1)?.at ?? 0;
  if (latestStart && now - latestStart < rule.cooldownMinutes * 60_000) return { ok: false, reason: 'cooldown' };
  const dayStart = new Date(now).setHours(0, 0, 0, 0);
  const todayStarts = history.filter((log) => log.ruleId === rule.id && ['started', 'approval'].includes(log.status) && log.at >= dayStart).length;
  if (todayStarts >= rule.maxRunsPerDay) return { ok: false, reason: 'daily-limit' };
  return { ok: true };
}
