import { extractLegalFacts, type LegalFact, type LegalReviewIssue } from '../legal/evidence';

export interface MeetingTurn {
  id: string;
  start?: number;
  end?: number;
  speaker: string;
  text: string;
}

export interface MeetingActionItem {
  id: string;
  text: string;
  speaker: string;
  start?: number;
}

export function formatMeetingTime(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return '时间待定';
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secondsPart = total % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secondsPart).padStart(2, '0')}` : `${minutes}:${String(secondsPart).padStart(2, '0')}`;
}

export function turnsFromTranscript(input: { text: string; segments?: Array<{ start: number; end: number; text: string }> }): MeetingTurn[] {
  if (input.segments?.length) {
    return input.segments.flatMap((segment, index) => {
      const text = segment.text.trim();
      if (!text) return [];
      const explicit = text.match(/^([\p{L}·]{1,12}(?:公司|原告|被告|甲方|乙方|律师|法官|客户|供应商)?)[:：]/u)?.[1];
      return [{
        id: `turn-${index + 1}`,
        start: segment.start,
        end: segment.end,
        speaker: explicit || '待确认',
        text,
      }];
    });
  }
  return input.text.split(/\r?\n+/).map((text) => text.trim()).filter(Boolean).map((text, index) => ({
    id: `turn-${index + 1}`,
    speaker: text.match(/^([\p{L}·]{1,12}(?:公司|原告|被告|甲方|乙方|律师|法官|客户|供应商)?)[:：]/u)?.[1] || '待确认',
    text,
  }));
}

export function extractMeetingActionItems(turns: readonly MeetingTurn[]): MeetingActionItem[] {
  const actionPattern = /待办|需要|应当|必须|请|下周|明天|期限|完成|提交|检查|核对|联系|提供|跟进|安排|发送|整理|补充|确认/;
  return turns.filter((turn) => actionPattern.test(turn.text)).map((turn) => ({
    id: `action-${turn.id}`,
    text: turn.text,
    speaker: turn.speaker,
    start: turn.start,
  }));
}

export function turnsToLegalFacts(turns: readonly MeetingTurn[], audioPath: string): LegalFact[] {
  return turns.flatMap((turn) => extractLegalFacts(turn.text, { path: audioPath, ref: formatMeetingTime(turn.start) }).map((fact) => ({ ...fact, id: `${turn.id}-${fact.id}` })));
}

export function meetingToMarkdown(turns: readonly MeetingTurn[], facts: readonly LegalFact[], issues: readonly LegalReviewIssue[], audioPath: string): string {
  const lines = ['# 会议纪要与证据时间轴', '', `> 音频：\`${audioPath}\``, '> 说话人及内容均需人工复核，本文件不构成法律意见。', '', '## 分段转写', ''];
  for (const turn of turns) lines.push(`### ${formatMeetingTime(turn.start)} · ${turn.speaker}`, '', turn.text, '');
  lines.push('## 待办事项', '');
  const actions = extractMeetingActionItems(turns);
  if (!actions.length) lines.push('- 未识别到明确待办，请人工补充');
  for (const action of actions) lines.push(`- [ ] ${action.text}（${action.speaker} · ${formatMeetingTime(action.start)}）`);
  lines.push('', '## 待核查项', '');
  if (!issues.length) lines.push('- 无');
  for (const issue of issues) lines.push(`- [ ] ${issue.message}（${issue.factId}）`);
  if (facts.length) {
    lines.push('', '## 事实来源', '');
    for (const fact of facts) lines.push(`- ${fact.text}（${fact.source.ref ?? '时间待定'} · ${fact.source.path}）`);
  }
  return lines.join('\n');
}
