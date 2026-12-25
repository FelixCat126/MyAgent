export interface FactTimelineEvent {
  id?: string;
  date: string; // YYYY-MM-DD
  actor: string;
  summary: string;
  amount?: number;
  source?: string;
  conflictTag?: string;
}

export interface FactTimelineResult {
  schemaVersion: 1;
  title: string;
  eventCount: number;
  conflicts: Array<{ date: string; summary: string }>;
  events: FactTimelineEvent[];
  timelineSvg: string;
  reportMarkdown: string;
}

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildFactTimelineSvg(input: { title?: string; events: FactTimelineEvent[] }): FactTimelineResult {
  if (!Array.isArray(input.events) || input.events.length === 0) {
    throw new Error('案件事实时间轴至少需要 1 个事件节点');
  }
  const title = input.title?.trim() || '案件关键事实时间轴';
  const events = input.events
    .map((e, i) => ({
      ...e,
      id: e.id?.trim() || `E${i + 1}`,
      date: String(e.date ?? '').trim(),
      actor: String(e.actor ?? '').trim() || '未注明主体',
      summary: String(e.summary ?? '').trim(),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const conflicts: Array<{ date: string; summary: string }> = [];
  const byDate = new Map<string, FactTimelineEvent[]>();
  for (const ev of events) {
    const bucket = byDate.get(ev.date) ?? [];
    bucket.push(ev);
    byDate.set(ev.date, bucket);
    if (ev.conflictTag) {
      conflicts.push({ date: ev.date, summary: `${ev.id} 显式冲突标记：${ev.conflictTag}` });
    }
  }
  for (const [date, list] of byDate.entries()) {
    const amounts = new Set(list.filter((x) => typeof x.amount === 'number').map((x) => x.amount));
    if (amounts.size > 1) {
      conflicts.push({
        date,
        summary: `同日金额口径冲突（${[...amounts].join(' vs ')}）`,
      });
    }
  }

  const rowH = 68;
  const topPad = 56;
  const height = topPad + events.length * rowH + 28;
  const width = 760;
  const conflictDates = new Set(conflicts.map((c) => c.date));

  const nodes = events.map((ev, idx) => {
    const y = topPad + idx * rowH;
    const isConflict = Boolean(ev.conflictTag) || conflictDates.has(ev.date);
    const fill = isConflict ? '#dc2626' : '#0284c7';
    const boxStroke = isConflict ? '#fca5a5' : '#cbd5e1';
    const boxFill = isConflict ? '#fef2f2' : '#f8fafc';
    const label = `${ev.actor}${typeof ev.amount === 'number' ? ` · ¥${ev.amount.toLocaleString('en-US')}` : ''}${ev.source ? ` [${ev.source}]` : ''}`;
    return [
      `<text x="16" y="${y + 4}" font-size="11" font-family="system-ui, sans-serif" font-weight="600" fill="#334155">${escapeXml(ev.date)}</text>`,
      `<circle cx="118" cy="${y}" r="6" fill="${fill}"/>`,
      `<rect x="138" y="${y - 20}" width="600" height="48" rx="8" fill="${boxFill}" stroke="${boxStroke}" stroke-width="1"/>`,
      `<text x="150" y="${y - 3}" font-size="11" font-family="system-ui, sans-serif" font-weight="600" fill="#0f172a">${escapeXml(label.slice(0, 72))}</text>`,
      `<text x="150" y="${y + 16}" font-size="11" font-family="system-ui, sans-serif" fill="#475569">${escapeXml(ev.summary.slice(0, 68))}</text>`,
    ].join('');
  }).join('\n  ');

  const timelineSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `  <rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff" rx="12"/>`,
    `  <text x="16" y="28" font-size="15" font-family="system-ui, sans-serif" font-weight="700" fill="#0f172a">${escapeXml(title)}</text>`,
    `  <line x1="118" y1="${topPad - 12}" x2="118" y2="${topPad + (events.length - 1) * rowH + 12}" stroke="#cbd5e1" stroke-width="2"/>`,
    `  ${nodes}`,
    `</svg>`,
  ].join('\n');

  const reportMarkdown = [
    `## ${title}（共 ${events.length} 节点，冲突 ${conflicts.length} 处）`,
    '',
    ...(conflicts.length ? ['### 矛盾与口径冲突预警', ...conflicts.map((c) => `- ⚠️ **${c.date}**：${c.summary}`), ''] : []),
    '| 日期 | 主体 | 事实摘要 | 金额 | 来源 |',
    '|------|------|----------|-----:|------|',
    ...events.map((e) => `| ${e.date} | ${e.actor} | ${e.summary} | ${typeof e.amount === 'number' ? e.amount : '-'} | ${e.source ?? '-'} |`),
  ].join('\n');

  return {
    schemaVersion: 1,
    title,
    eventCount: events.length,
    conflicts,
    events,
    timelineSvg,
    reportMarkdown,
  };
}
