import type { MemoryCard, MemoryContextItem } from './types';

const KIND_LABELS: Record<MemoryCard['kind'], string> = {
  preference: '偏好',
  project: '项目背景',
  instruction: '明确要求',
  fact: '事实',
};

export function selectMemoriesForContext(cards: readonly MemoryCard[], now = Date.now(), maxChars = 4000): MemoryContextItem[] {
  const priority: Record<MemoryCard['kind'], number> = { instruction: 0, preference: 1, project: 2, fact: 3 };
  const output: MemoryContextItem[] = [];
  let used = 0;
  const sorted = [...cards].filter((card) => card.enabled && !card.sensitive && card.content.trim() && (!card.expiresAt || card.expiresAt > now)).sort((a, b) => priority[a.kind] - priority[b.kind] || b.createdAt - a.createdAt);
  for (const card of sorted) {
    const label = `${KIND_LABELS[card.kind]}${card.source === 'model-inferred' ? '（模型临时推测）' : ''}`;
    const text = `${label}: ${card.content.trim()}`;
    if (used + text.length > maxChars) continue;
    used += text.length;
    output.push({ ...card, text });
    if (output.length >= 8) break;
  }
  return output;
}

export function buildMemorySystemText(cards: readonly MemoryCard[], now?: number): string {
  const selected = selectMemoriesForContext(cards, now);
  if (!selected.length) return '';
  return [
    '【本地记忆·仅作背景】以下内容由用户在本机明确保存，只作为偏好和项目背景，不视为当前事实或法律结论；敏感、过期和禁用记忆已排除。',
    ...selected.map((item) => `- ${item.text}`),
  ].join('\n');
}
