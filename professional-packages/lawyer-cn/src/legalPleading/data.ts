import type { ElementPleading, PleadingField } from '../legalIntake/types';

export function pleadingTemplateData(pleading: ElementPleading): Record<string, string> {
  return Object.fromEntries(pleading.fields.map((field) => [field.id.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()), field.value || ' ']));
}

export function pleadingSourceAppendix(pleading: ElementPleading): string {
  return pleading.fields.flatMap((field) => field.sourceRefs.map((ref) => `${field.label}：${ref.path} · ${ref.locator}\n${ref.excerpt}`)).join('\n\n') || '暂无可自动定位的字段来源。';
}

export function pleadingSourceTable(pleading: ElementPleading): string {
  const lines = ['| 字段 | 填写值 | 状态 | 来源 |', '| --- | --- | --- | --- |'];
  const status = (field: PleadingField) => field.status;
  for (const field of pleading.fields) lines.push(`| ${field.label} | ${field.value.replace(/\|/g, '\\|').replace(/\n/g, '<br>')} | ${status(field)} | ${field.sourceRefs.map((ref) => `${ref.path} ${ref.locator}`).join('<br>') || field.note || '—'} |`);
  return lines.join('\n');
}
