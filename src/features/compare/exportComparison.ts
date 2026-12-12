import type { ComparisonCandidateResult, ComparisonRun } from './types';

function serializeJson(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? String(value);
}

function fenced(value: string, language = ''): string {
  const longestRun = value.match(/`{3,}/g)?.reduce((max, run) => Math.max(max, run.length), 0) ?? 0;
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return `${fence}${language}\n${value}\n${fence}`;
}

function jsonFence(value: unknown): string {
  return fenced(serializeJson(value), 'json');
}

function display(value: number | string | undefined): string {
  return value === undefined ? '未提供' : String(value);
}

function appendCandidate(lines: string[], result: ComparisonCandidateResult, index: number): void {
  const { candidate } = result;
  lines.push(
    `### ${index + 1}. ${candidate.name} (${candidate.id})`,
    '',
    '| 字段 | 值 |',
    '| --- | --- |',
    `| Candidate ID | ${candidate.id} |`,
    `| Candidate name | ${candidate.name} |`,
    `| Status | ${result.status} |`,
    `| elapsedMs | ${result.elapsedMs} |`,
    `| estimatedCost | ${display(result.estimatedCost)} |`,
    `| currency | ${display(result.currency)} |`,
    '',
    '#### Pricing',
    ''
  );
  if (candidate.pricing === undefined) lines.push('_未配置_', '');
  else lines.push(jsonFence(candidate.pricing), '');

  lines.push('#### Usage', '');
  if (result.usage === undefined) lines.push('_未提供_', '');
  else lines.push(jsonFence(result.usage), '');

  lines.push('#### Content', '', fenced(result.content, 'text'), '');
  lines.push('#### Reasoning', '');
  if (result.reasoning === undefined) lines.push('_未提供_', '');
  else lines.push(fenced(result.reasoning, 'text'), '');
  lines.push('#### Error', '');
  if (result.error === undefined) lines.push('_无_', '');
  else lines.push(fenced(result.error, 'text'), '');
}

export function comparisonToJson<TMessages, TPayload>(
  comparison: ComparisonRun<TMessages, TPayload>
): string {
  return serializeJson(comparison);
}

export function comparisonToMarkdown<TMessages, TPayload>(
  comparison: ComparisonRun<TMessages, TPayload>
): string {
  const lines: string[] = [
    '# 多模型对比',
    '',
    '## 运行信息',
    '',
    '| startedAt | completedAt | elapsedMs | candidateCount |',
    '| ---: | ---: | ---: | ---: |',
    `| ${comparison.startedAt} | ${display(comparison.completedAt)} | ${comparison.elapsedMs} | ${comparison.candidates.length} |`,
    '',
    '| id | status | sourceUserMessageId | savedUserMessageId | savedAt |',
    '| --- | --- | --- | --- | ---: |',
    `| ${comparison.id} | ${comparison.status} | ${display(comparison.sourceUserMessageId)} | ${display(comparison.savedUserMessageId)} | ${display(comparison.savedAt)} |`,
    '',
    `- savedAssistantMessageIds: ${comparison.savedAssistantMessageIds ? serializeJson(comparison.savedAssistantMessageIds) : '未提供'}`,
    '',
    '## 输入 Messages',
    '',
    jsonFence(comparison.messages),
    '',
    '## 输入 Payload',
    '',
  ];

  if (comparison.payload === undefined) lines.push('_未提供_', '');
  else lines.push(jsonFence(comparison.payload), '');

  lines.push('## 候选结果', '');
  comparison.candidates.forEach((candidate, index) => appendCandidate(lines, candidate, index));

  lines.push('## 人工最佳', '');
  if (comparison.manualBestCandidateId === undefined) {
    lines.push('_未选择_', '');
  } else {
    const selected = comparison.candidates.find(
      result => result.candidate.id === comparison.manualBestCandidateId
    );
    lines.push(
      selected
        ? `${selected.candidate.name} (${selected.candidate.id})`
        : comparison.manualBestCandidateId,
      ''
    );
  }

  lines.push('## Judge 结果', '');
  if (comparison.judge === undefined) lines.push('_未评估_');
  else lines.push(jsonFence(comparison.judge));
  return lines.join('\n');
}
