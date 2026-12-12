import { describe, expect, it } from 'vitest';
import { canStartRule, eventDedupKey, eventMatchesRule, isQuietHour, type EventLog, type EventRule } from './events';

const rule: EventRule = { id: 'r', name: 'r', trigger: 'file-added', root: '/tmp/root', pathContains: '证据', textContains: '质量', extensions: ['.md'], cooldownMinutes: 5, maxRunsPerDay: 2, approval: 'never', enabled: true, action: { kind: 'notify', title: '通知', prompt: '提醒' } };
const event = { type: 'file-added' as const, path: '/tmp/root/证据/a.md', root: '/tmp/root', text: '质量异议' };

describe('event rules', () => {
  it('matches trigger, root, path, text and extension filters', () => {
    expect(eventMatchesRule(rule, event)).toBe(true);
    expect(eventMatchesRule(rule, { ...event, path: '/tmp/root/other/a.md' })).toBe(false);
    expect(eventMatchesRule(rule, { ...event, text: '无关内容' })).toBe(false);
    expect(eventMatchesRule(rule, { ...event, path: '/tmp/root/证据/a.txt' })).toBe(false);
    expect(eventMatchesRule(rule, { ...event, root: '/tmp/root-other', path: '/tmp/root-other/证据/a.md' })).toBe(false);
    expect(eventMatchesRule(rule, { ...event, path: '/tmp/root/../secret/证据/a.md' })).toBe(false);
  });

  it('enforces dedup, cooldown and daily limits', () => {
    const now = Date.parse('2026-01-01T12:00:00Z');
    const key = eventDedupKey(rule, event);
    expect(eventDedupKey(rule, { ...event, fingerprint: 'v2' })).not.toBe(key);
    const logs: EventLog[] = [{ id: '1', at: now - 60_000, type: 'file-added', ruleId: 'r', status: 'started', message: key }];
    expect(canStartRule(rule, event, logs, now)).toMatchObject({ ok: false, reason: 'duplicate' });
    expect(canStartRule(rule, event, logs, now + 6 * 60_000)).toMatchObject({ ok: false, reason: 'duplicate' });
    const otherEvent = { ...event, path: '/tmp/root/证据/b.md' };
    expect(canStartRule(rule, otherEvent, logs, now)).toMatchObject({ ok: false, reason: 'cooldown' });
    const oldLogs = [
      { id: '1', at: now - 60 * 60_000, type: 'file-added' as const, ruleId: 'r', status: 'started' as const, message: 'other-a' },
      { id: '2', at: now - 50 * 60_000, type: 'file-added' as const, ruleId: 'r', status: 'approval' as const, message: 'other-b' },
    ];
    expect(canStartRule(rule, event, oldLogs, now)).toMatchObject({ ok: false, reason: 'daily-limit' });
  });

  it('supports overnight quiet hours', () => {
    const atNight = new Date(2026, 0, 1, 23, 30).getTime();
    expect(isQuietHour(atNight, 22, 6)).toBe(true);
    expect(isQuietHour(new Date(2026, 0, 1, 12, 0).getTime(), 22, 6)).toBe(false);
  });
});
