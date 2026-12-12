import { describe, expect, it } from 'vitest';
import { extractMeetingActionItems, formatMeetingTime, meetingToMarkdown, turnsFromTranscript, turnsToLegalFacts } from './transcript';
import { buildLegalReviewIssues } from '../legal/evidence';

describe('meeting transcript', () => {
  it('preserves timestamps and explicit speakers while leaving unknown speakers unconfirmed', () => {
    const turns = turnsFromTranscript({ text: '', segments: [
      { start: 1.2, end: 3.4, text: '原告：请核对设备问题' },
      { start: 4.0, end: 6.0, text: '明天提供补充材料' },
    ] });
    expect(turns[0]).toMatchObject({ start: 1.2, speaker: '原告' });
    expect(turns[1].speaker).toBe('待确认');
    expect(formatMeetingTime(1.2)).toBe('0:01');
    expect(formatMeetingTime(undefined)).toBe('时间待定');
    expect(extractMeetingActionItems(turns)).toHaveLength(2);
    const facts = turnsToLegalFacts(turns, 'a.m4a');
    const markdown = meetingToMarkdown(turns, facts, buildLegalReviewIssues(facts), 'a.m4a');
    expect(markdown).toContain('待办事项');
    expect(markdown).toContain('不构成法律意见');
  });
});
