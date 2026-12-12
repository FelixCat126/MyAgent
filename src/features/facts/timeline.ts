import type {
  CaseFact,
  CaseFactInput,
  CaseFactPatch,
  ExactFactDate,
  FactDate,
  FactDateField,
  FactEventType,
  FactSource,
  FactTimeline,
  FactTimelineIssue,
  FirstFactQuery,
  FirstFactQueryMode,
  FirstFactQueryResult,
  ResolvedFactDate,
} from './types';

const DATE_FIELDS: FactDateField[] = ['occurredAt', 'sourceCreatedAt', 'capturedAt', 'recordedAt'];
const EVENT_FOR_QUERY: Record<FirstFactQuery, FactEventType> = {
  'first-quality-objection': 'quality-objection',
  'first-payment': 'payment',
  'first-delivery': 'delivery',
  'first-demand': 'demand',
};
let idSequence = 0;

export const FIRST_FACT_QUERY_LABELS: Record<FirstFactQuery, string> = {
  'first-quality-objection': '首次质量异议',
  'first-payment': '首次付款',
  'first-delivery': '首次交付',
  'first-demand': '首次催告',
};

export function exactFactDate(value: string): ExactFactDate {
  return { kind: 'exact', value };
}

export function isoFactDate(timestamp: number): ExactFactDate {
  return { kind: 'exact', value: new Date(timestamp).toISOString() };
}

function nextFactId(now: number): string {
  idSequence += 1;
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ? `fact-${uuid}` : `fact-${now}-${idSequence}`;
}

function cleanSources(sources: FactSource[] | undefined): FactSource[] {
  return (sources ?? []).filter((source) => source && typeof source.ref === 'string' && Boolean(source.ref.trim())).map((source) => ({
    ...source,
    ref: source.ref.trim(),
    ...(source.excerpt?.trim() ? { excerpt: source.excerpt.trim() } : {}),
  }));
}

export function createCaseFact(input: CaseFactInput, options: { id?: string; now?: number } = {}): CaseFact {
  const now = options.now ?? Date.now();
  const workspaceId = input.workspaceId?.trim();
  const text = input.text?.trim();
  if (!workspaceId) throw new Error('workspaceId is required');
  if (!text) throw new Error('Fact text is required');
  return {
    id: options.id ?? nextFactId(now),
    workspaceId,
    eventType: input.eventType,
    ...(input.eventKey?.trim() ? { eventKey: input.eventKey.trim() } : {}),
    text,
    occurredAt: input.occurredAt,
    sourceCreatedAt: input.sourceCreatedAt ?? { kind: 'unknown', reason: 'Source creation date was not supplied' },
    capturedAt: input.capturedAt ?? isoFactDate(now),
    recordedAt: isoFactDate(now),
    sources: cleanSources(input.sources),
    status: 'unconfirmed',
    revision: 1,
  };
}

/** Editing a confirmed assertion deliberately revokes confirmation until a person reviews it again. */
export function updateCaseFact(fact: CaseFact, patch: CaseFactPatch, now = Date.now()): CaseFact {
  const changed = Object.entries(patch).some(([key, value]) => JSON.stringify(value) !== JSON.stringify(fact[key as keyof CaseFact]));
  if (!changed) return { ...fact, sources: cleanSources(fact.sources) };
  const next: CaseFact = {
    ...fact,
    ...patch,
    ...(patch.text ? { text: patch.text.trim() } : {}),
    ...(patch.eventKey?.trim() ? { eventKey: patch.eventKey.trim() } : patch.eventKey !== undefined ? { eventKey: undefined } : {}),
    sources: cleanSources(patch.sources ?? fact.sources),
    status: 'unconfirmed',
    revision: fact.revision + 1,
    recordedAt: isoFactDate(now),
  };
  delete next.confirmedAt;
  delete next.confirmedBy;
  if (!next.text) throw new Error('Fact text is required');
  return next;
}

export function confirmCaseFact(fact: CaseFact, options: { now?: number; by?: string } = {}): CaseFact {
  return {
    ...fact,
    sources: cleanSources(fact.sources),
    status: 'confirmed',
    confirmedAt: options.now ?? Date.now(),
    ...(options.by?.trim() ? { confirmedBy: options.by.trim() } : {}),
  };
}

function parseCalendarDay(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const result = Date.UTC(year, month - 1, day);
  const date = new Date(result);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return result;
}

function parseExact(value: string): Omit<ResolvedFactDate, 'derivation'> | null {
  const day = parseCalendarDay(value);
  if (day !== null) return { value, timestamp: day, precision: 'day' };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || parseCalendarDay(value.slice(0, 10)) === null) return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  return { value, timestamp, precision: 'instant' };
}

interface ResolveContext {
  facts: Map<string, CaseFact>;
  rootFactId: string;
  rootField: FactDateField;
  chain: string[];
  issues: FactTimelineIssue[];
}

function issue(context: ResolveContext, code: FactTimelineIssue['code'], message: string): null {
  context.issues.push({ factId: context.rootFactId, field: context.rootField, code, message });
  return null;
}

function resolveInternal(date: FactDate, context: ResolveContext): ResolvedFactDate | null {
  if (!date || typeof date !== 'object') return issue(context, 'invalid-date', 'Date value is missing');
  if (date.kind === 'unknown') return null;
  if (date.kind === 'exact') {
    const exact = parseExact(date.value);
    return exact ? { ...exact, derivation: 'exact' } : issue(context, 'invalid-date', `Invalid exact date: ${String(date.value)}`);
  }
  if (date.kind === 'inherited') {
    const target = context.facts.get(date.factId);
    if (!target) return issue(context, 'missing-anchor', `Inherited date anchor is missing: ${date.factId}`);
    const field = date.field ?? 'occurredAt';
    if (!DATE_FIELDS.includes(field)) return issue(context, 'invalid-date', 'Inherited date field is invalid');
    const key = `${target.id}:${field}`;
    if (context.chain.includes(key)) return issue(context, 'date-cycle', `Date inheritance cycle at ${key}`);
    const inherited = resolveInternal(target[field], { ...context, chain: [...context.chain, key] });
    return inherited ? { ...inherited, derivation: 'inherited' } : null;
  }
  if (date.kind === 'relative') {
    if (!Number.isSafeInteger(date.offsetDays) || Math.abs(date.offsetDays) > 365_000) return issue(context, 'invalid-date', 'Relative offset must be a bounded whole number of days');
    if (Boolean(date.anchorFactId) === Boolean(date.anchorDate)) return issue(context, 'missing-anchor', 'Relative date requires exactly one fact or exact-date anchor');
    let anchor: ResolvedFactDate | null;
    if (date.anchorFactId) {
      const target = context.facts.get(date.anchorFactId);
      if (!target) return issue(context, 'missing-anchor', `Relative date anchor is missing: ${date.anchorFactId}`);
      const field = date.anchorField ?? 'occurredAt';
      if (!DATE_FIELDS.includes(field)) return issue(context, 'invalid-date', 'Relative anchor field is invalid');
      const key = `${target.id}:${field}`;
      if (context.chain.includes(key)) return issue(context, 'date-cycle', `Relative date cycle at ${key}`);
      anchor = resolveInternal(target[field], { ...context, chain: [...context.chain, key] });
    } else {
      const exact = parseExact(String(date.anchorDate));
      anchor = exact ? { ...exact, derivation: 'exact' } : issue(context, 'invalid-date', 'Relative anchor date is invalid');
    }
    if (!anchor) return null;
    const timestamp = anchor.timestamp + date.offsetDays * 86_400_000;
    if (!Number.isFinite(timestamp)) return issue(context, 'invalid-date', 'Relative date is outside the supported range');
    return {
      timestamp,
      precision: anchor.precision,
      value: anchor.precision === 'day' ? new Date(timestamp).toISOString().slice(0, 10) : new Date(timestamp).toISOString(),
      derivation: 'relative',
    };
  }
  return issue(context, 'invalid-date', 'Date kind is invalid');
}

export function resolveFactDate(date: FactDate, facts: CaseFact[], rootFactId = '', rootField: FactDateField = 'occurredAt'): ResolvedFactDate | null {
  return resolveInternal(date, { facts: new Map(facts.map((fact) => [fact.id, fact])), rootFactId, rootField, chain: [`${rootFactId}:${rootField}`], issues: [] });
}

function eventGroup(fact: CaseFact): string {
  return (fact.eventKey?.trim() || `text:${fact.text.trim().toLocaleLowerCase()}`).toLocaleLowerCase();
}

export function buildFactTimeline(input: CaseFact[], workspaceId?: string): FactTimeline {
  const issues: FactTimelineIssue[] = [];
  const facts: CaseFact[] = [];
  const factMap = new Map<string, CaseFact>();
  for (const fact of input) {
    if (workspaceId !== undefined && fact.workspaceId !== workspaceId) continue;
    if (factMap.has(fact.id)) {
      issues.push({ factId: fact.id, field: 'recordedAt', code: 'duplicate-fact-id', message: `Duplicate fact id was ignored: ${fact.id}` });
      continue;
    }
    factMap.set(fact.id, fact);
    facts.push(fact);
  }
  const resolutions: Record<string, ResolvedFactDate | null> = {};
  for (const fact of facts) {
    for (const field of DATE_FIELDS) {
      const resolved = resolveInternal(fact[field], { facts: factMap, rootFactId: fact.id, rootField: field, chain: [`${fact.id}:${field}`], issues });
      if (field === 'occurredAt') resolutions[fact.id] = resolved;
    }
  }
  const groups = new Map<string, CaseFact[]>();
  for (const fact of facts) {
    const key = `${fact.workspaceId}:${fact.eventType}:${eventGroup(fact)}`;
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }
  const conflicts = [...groups.entries()].flatMap(([group, groupFacts]): FactTimeline['conflicts'] => {
    const dated = groupFacts.filter((fact) => resolutions[fact.id]);
    const distinctDays = new Set(dated.map((fact) => new Date(resolutions[fact.id]!.timestamp).toISOString().slice(0, 10)));
    if (dated.length < 2 || distinctDays.size < 2) return [];
    const sorted = [...dated].sort((a, b) => resolutions[a.id]!.timestamp - resolutions[b.id]!.timestamp || a.id.localeCompare(b.id));
    return [{
      id: `conflict:${group}`,
      workspaceId: sorted[0].workspaceId,
      eventType: sorted[0].eventType,
      eventKey: sorted[0].eventKey ?? sorted[0].text,
      kind: 'occurred-at-mismatch' as const,
      factIds: sorted.map((fact) => fact.id),
      dates: sorted.map((fact) => ({ factId: fact.id, value: resolutions[fact.id]!.value })),
    }];
  }).sort((a, b) => a.id.localeCompare(b.id));
  facts.sort((left, right) => {
    const leftDate = resolutions[left.id];
    const rightDate = resolutions[right.id];
    if (leftDate && rightDate && leftDate.timestamp !== rightDate.timestamp) return leftDate.timestamp - rightDate.timestamp;
    if (leftDate && !rightDate) return -1;
    if (!leftDate && rightDate) return 1;
    return left.id.localeCompare(right.id);
  });
  const uniqueIssues = issues.filter((item, index) => issues.findIndex((candidate) => candidate.factId === item.factId && candidate.field === item.field && candidate.code === item.code && candidate.message === item.message) === index);
  return { facts, resolutions, conflicts, issues: uniqueIssues };
}

function hasSource(fact: CaseFact): boolean {
  return cleanSources(fact.sources).length > 0;
}

export function queryFirstFact(
  input: CaseFact[],
  query: FirstFactQuery,
  options: { workspaceId?: string; mode?: FirstFactQueryMode } = {},
): FirstFactQueryResult {
  const timeline = buildFactTimeline(input, options.workspaceId);
  const eventType = EVENT_FOR_QUERY[query];
  const typed = timeline.facts.filter((fact) => fact.eventType === eventType);
  const sourced = typed.filter(hasSource);
  const candidates = sourced.filter((fact) => timeline.resolutions[fact.id]);
  const confirmed = candidates.filter((fact) => fact.status === 'confirmed');
  const mode: FirstFactQueryMode = options.mode ?? 'stable';
  const pool = mode === 'confirmed-only' ? confirmed : mode === 'all' ? candidates : confirmed.length ? confirmed : candidates;
  const base = {
    query, eventType,
    conflicts: timeline.conflicts.filter((conflict) => conflict.eventType === eventType),
    excludedUnsourced: typed.length - sourced.length,
    excludedUnresolved: sourced.length - candidates.length,
  };
  if (!pool.length) return { ...base, status: 'no-source-backed-fact', sources: [], certainty: 'unknown', stable: false };
  const sorted = [...pool].sort((left, right) => {
    const dateDifference = timeline.resolutions[left.id]!.timestamp - timeline.resolutions[right.id]!.timestamp;
    if (dateDifference) return dateDifference;
    const leftRecorded = resolveFactDate(left.recordedAt, timeline.facts, left.id, 'recordedAt')?.timestamp ?? 0;
    const rightRecorded = resolveFactDate(right.recordedAt, timeline.facts, right.id, 'recordedAt')?.timestamp ?? 0;
    return leftRecorded - rightRecorded || left.id.localeCompare(right.id);
  });
  const fact = sorted[0];
  return {
    ...base,
    status: 'answered',
    fact: { ...fact, sources: cleanSources(fact.sources) },
    occurredAt: { ...timeline.resolutions[fact.id]! },
    sources: cleanSources(fact.sources),
    certainty: fact.status === 'confirmed' ? 'confirmed' : 'provisional',
    stable: fact.status === 'confirmed' && mode !== 'all',
    conflicts: base.conflicts.filter((conflict) => conflict.factIds.includes(fact.id)),
  };
}

export const queryFirstQualityObjection = (facts: CaseFact[], workspaceId?: string) => queryFirstFact(facts, 'first-quality-objection', { workspaceId });
export const queryFirstPayment = (facts: CaseFact[], workspaceId?: string) => queryFirstFact(facts, 'first-payment', { workspaceId });
export const queryFirstDelivery = (facts: CaseFact[], workspaceId?: string) => queryFirstFact(facts, 'first-delivery', { workspaceId });
export const queryFirstDemand = (facts: CaseFact[], workspaceId?: string) => queryFirstFact(facts, 'first-demand', { workspaceId });
