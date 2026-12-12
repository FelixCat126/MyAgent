import type {
  EvidenceTimelineOptions,
  IpEarliestAssertion,
  IpEarliestAssertionResult,
  IpEvidenceConflict,
  IpEvidenceDate,
  IpEvidenceEvent,
  IpEvidenceTimeline,
  IpQaIssue,
  IpResolvedEvidenceDate,
  IpTimelineEntry,
} from './types';

interface OrderingBounds {
  start: number;
  end: number;
}

interface InternalResolution {
  value: IpResolvedEvidenceDate;
  bounds?: OrderingBounds;
}

const UNZONED_DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/;
const ZONED_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})$/;

function issue(
  id: string,
  code: string,
  severity: IpQaIssue['severity'],
  message: string,
  relatedIds: readonly string[] = [],
): IpQaIssue {
  return { id, code, severity, message, ...(relatedIds.length ? { relatedIds } : {}) };
}

function validYear(year: number): boolean {
  return Number.isInteger(year) && year >= 1 && year <= 9999;
}

function leapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return leapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function validDay(year: number, month: number, day: number): boolean {
  return validYear(year) && Number.isInteger(month) && month >= 1 && month <= 12
    && Number.isInteger(day) && day >= 1 && day <= daysInMonth(year, month);
}

function unknown(raw: string | undefined, reason: string): IpEvidenceDate {
  return { kind: 'unknown', ...(raw !== undefined ? { raw } : {}), reason };
}

/** Parse only explicit ISO-shaped values; never fill a missing month, day or timezone. */
export function parseIpEvidenceDate(input: string): IpEvidenceDate {
  const trimmed = input.trim();
  if (!trimmed) return unknown(input, 'not-provided');
  const yearMatch = /^(\d{4})$/.exec(trimmed);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    return validYear(year) ? { kind: 'year', raw: input, year } : unknown(input, 'invalid-date');
  }
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (monthMatch) {
    const year = Number(monthMatch[1]);
    const month = Number(monthMatch[2]);
    return validYear(year) && month >= 1 && month <= 12
      ? { kind: 'month', raw: input, year, month }
      : unknown(input, 'invalid-date');
  }
  const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dayMatch) {
    const year = Number(dayMatch[1]);
    const month = Number(dayMatch[2]);
    const day = Number(dayMatch[3]);
    return validDay(year, month, day)
      ? { kind: 'day', raw: input, year, month, day }
      : unknown(input, 'invalid-date');
  }
  const instantMatch = ZONED_DATETIME.exec(trimmed);
  if (instantMatch) {
    const year = Number(instantMatch[1]);
    const month = Number(instantMatch[2]);
    const day = Number(instantMatch[3]);
    const timestamp = Date.parse(trimmed);
    return validDay(year, month, day) && Number.isFinite(timestamp)
      ? { kind: 'instant', raw: input, timestamp, timezone: instantMatch[8] }
      : unknown(input, 'invalid-date');
  }
  if (UNZONED_DATETIME.test(trimmed)) return unknown(input, 'missing-timezone');
  return unknown(input, 'invalid-date');
}

function utcStart(year: number, month = 1, day = 1): number {
  const value = new Date(0);
  value.setUTCFullYear(year, month - 1, day);
  value.setUTCHours(0, 0, 0, 0);
  return value.getTime();
}

function boundsFor(date: IpEvidenceDate): OrderingBounds | undefined {
  switch (date.kind) {
    case 'year':
      return { start: utcStart(date.year), end: utcStart(date.year + 1) - 1 };
    case 'month': {
      const nextYear = date.month === 12 ? date.year + 1 : date.year;
      const nextMonth = date.month === 12 ? 1 : date.month + 1;
      return { start: utcStart(date.year, date.month), end: utcStart(nextYear, nextMonth) - 1 };
    }
    case 'day': {
      const start = utcStart(date.year, date.month, date.day);
      return { start, end: start + 86_400_000 - 1 };
    }
    case 'instant':
      return { start: date.timestamp, end: date.timestamp };
    case 'unknown':
      return undefined;
  }
}

function resolveInternal(input: IpEvidenceDate | string | undefined): InternalResolution {
  const date = typeof input === 'string'
    ? parseIpEvidenceDate(input)
    : input?.kind === 'unknown'
      ? input
      : input
        ? parseIpEvidenceDate(input.raw)
        : unknown(undefined, 'not-provided');
  const bounds = boundsFor(date);
  return {
    value: {
      date,
      precision: date.kind,
      orderable: bounds !== undefined,
    },
    ...(bounds ? { bounds } : {}),
  };
}

export function resolveIpEvidenceDate(input: IpEvidenceDate | string | undefined): IpResolvedEvidenceDate {
  return resolveInternal(input).value;
}

/** Inclusive UTC bounds for explicit date precision; unknown dates have no bounds. */
export function ipEvidenceDateBounds(
  input: IpEvidenceDate | string | undefined,
): { resolved: IpResolvedEvidenceDate; start?: number; end?: number } {
  const internal = resolveInternal(input);
  return {
    resolved: internal.value,
    ...(internal.bounds ? { start: internal.bounds.start, end: internal.bounds.end } : {}),
  };
}

function hasSource(event: IpEvidenceEvent): boolean {
  return event.sources.some((source) => Boolean(source.id.trim()));
}

function assertionFor(entry: IpTimelineEntry): IpEarliestAssertion {
  return {
    eventId: entry.event.id,
    workId: entry.event.workId,
    kind: entry.event.kind,
    date: entry.occurredAt.date,
    sources: entry.event.sources,
  };
}

function earliestAssertion(
  entries: readonly IpTimelineEntry[],
  resolutions: ReadonlyMap<string, InternalResolution>,
): IpEarliestAssertionResult {
  const excludedUnsourcedEventIds = entries.filter((entry) => !hasSource(entry.event)).map((entry) => entry.event.id).sort();
  const sourced = entries.filter((entry) => hasSource(entry.event));
  const excludedUnknownDateEventIds = sourced
    .filter((entry) => !resolutions.get(entry.event.id)?.bounds)
    .map((entry) => entry.event.id)
    .sort();
  const candidates = sourced
    .filter((entry) => resolutions.get(entry.event.id)?.bounds)
    .sort((left, right) => {
      const a = resolutions.get(left.event.id)!.bounds!;
      const b = resolutions.get(right.event.id)!.bounds!;
      return a.start - b.start || a.end - b.end || left.event.id.localeCompare(right.event.id);
    });
  if (candidates.length === 0) {
    return {
      status: 'no-sourced-date',
      candidates: [],
      excludedUnsourcedEventIds,
      excludedUnknownDateEventIds,
    };
  }

  // Include the complete overlapping interval cluster: any member could be earliest.
  const cluster: IpTimelineEntry[] = [];
  let clusterEnd = -Infinity;
  for (const entry of candidates) {
    const bounds = resolutions.get(entry.event.id)!.bounds!;
    if (cluster.length > 0 && bounds.start > clusterEnd) break;
    cluster.push(entry);
    clusterEnd = Math.max(clusterEnd, bounds.end);
  }
  const assertions = cluster.map(assertionFor);
  if (assertions.length > 1) {
    return {
      status: 'ambiguous',
      candidates: assertions,
      excludedUnsourcedEventIds,
      excludedUnknownDateEventIds,
    };
  }
  return {
    status: 'answered',
    assertion: assertions[0],
    candidates: assertions,
    excludedUnsourcedEventIds,
    excludedUnknownDateEventIds,
  };
}

function findConflicts(
  entries: readonly IpTimelineEntry[],
  resolutions: ReadonlyMap<string, InternalResolution>,
): IpEvidenceConflict[] {
  const groups = new Map<string, IpTimelineEntry[]>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.event.workId, entry.event.kind, entry.event.assertionKey ?? '']);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  const conflicts: IpEvidenceConflict[] = [];
  for (const group of groups.values()) {
    const dated = group.filter((entry) => resolutions.get(entry.event.id)?.bounds);
    if (dated.length < 2) continue;
    let disjointPair = false;
    for (let left = 0; left < dated.length && !disjointPair; left += 1) {
      for (let right = left + 1; right < dated.length; right += 1) {
        const a = resolutions.get(dated[left].event.id)!.bounds!;
        const b = resolutions.get(dated[right].event.id)!.bounds!;
        if (a.end < b.start || b.end < a.start) {
          disjointPair = true;
          break;
        }
      }
    }
    if (!disjointPair) continue;
    const first = group[0].event;
    const sorted = [...dated].sort((left, right) => left.event.id.localeCompare(right.event.id));
    conflicts.push({
      id: `conflict:${first.workId}:${first.kind}:${first.assertionKey ?? ''}`,
      workId: first.workId,
      kind: first.kind,
      ...(first.assertionKey !== undefined ? { assertionKey: first.assertionKey } : {}),
      eventIds: sorted.map((entry) => entry.event.id),
      dates: sorted.map((entry) => ({ eventId: entry.event.id, raw: entry.occurredAt.date.kind === 'unknown' ? entry.occurredAt.date.raw ?? '' : entry.occurredAt.date.raw })),
    });
  }
  return conflicts.sort((left, right) => left.id.localeCompare(right.id));
}

/** Build a lossless timeline. Conflicting and unsourced events remain in entries. */
export function buildEvidenceTimeline(
  events: readonly IpEvidenceEvent[],
  options: EvidenceTimelineOptions = {},
): IpEvidenceTimeline {
  const filtered = events.filter((event) =>
    (options.workId === undefined || event.workId === options.workId)
    && (options.kind === undefined || event.kind === options.kind));
  const resolutions = new Map<string, InternalResolution>();
  const issues: IpQaIssue[] = [];
  const entries: IpTimelineEntry[] = filtered.map((event) => {
    const occurredAt = resolveInternal(event.occurredAt);
    const capturedAt = resolveInternal(event.capturedAt);
    const recordedAt = resolveInternal(event.recordedAt);
    resolutions.set(event.id, occurredAt);
    if (!hasSource(event)) {
      issues.push(issue(
        `event-source:${event.id}`,
        'EVIDENCE_SOURCE_REQUIRED',
        'warning',
        '事件没有可用来源，不参与最早有来源主张。',
        [event.id],
      ));
    }
    for (const [field, resolution] of [
      ['occurredAt', occurredAt],
      ['capturedAt', capturedAt],
      ['recordedAt', recordedAt],
    ] as const) {
      if (resolution.value.date.kind === 'unknown' && (field === 'occurredAt' || resolution.value.date.raw !== undefined)) {
        issues.push(issue(
          `event-date:${event.id}:${field}`,
          resolution.value.date.reason === 'missing-timezone' ? 'EVIDENCE_TIMEZONE_UNKNOWN' : 'EVIDENCE_DATE_UNKNOWN',
          'warning',
          `${event.id} 的 ${field} 保持未知：${resolution.value.date.reason}。`,
          [event.id],
        ));
      }
    }
    return { event, occurredAt: occurredAt.value, capturedAt: capturedAt.value, recordedAt: recordedAt.value };
  });
  const conflicts = findConflicts(entries, resolutions);
  for (const conflict of conflicts) {
    issues.push(issue(
      conflict.id,
      'EVIDENCE_DATE_CONFLICT',
      'warning',
      '同一事件主张存在不相容日期；所有日期均并列保留。',
      conflict.eventIds,
    ));
  }
  entries.sort((left, right) => {
    const a = resolutions.get(left.event.id)?.bounds;
    const b = resolutions.get(right.event.id)?.bounds;
    if (a && b) return a.start - b.start || a.end - b.end || left.event.id.localeCompare(right.event.id);
    if (a) return -1;
    if (b) return 1;
    return left.event.id.localeCompare(right.event.id);
  });
  return {
    kind: 'work',
    entries,
    conflicts,
    issues,
    earliest: earliestAssertion(entries, resolutions),
    disclaimer: '仅按来源和已声明日期精度排列主张；冲突并列保留。',
  };
}

export const buildIpEvidenceTimeline = buildEvidenceTimeline;

export function getEarliestSourcedAssertion(timeline: IpEvidenceTimeline): IpEarliestAssertionResult {
  return timeline.earliest;
}
