import { describe, expect, it } from 'vitest';
import {
  buildEvidenceTimeline,
  parseIpEvidenceDate,
  resolveIpEvidenceDate,
} from './evidenceTimeline';
import { confirmEvidenceEvent, reviseEvidenceEvent } from './review';
import type {
  IpEvidenceEvent,
  IpEvidenceEventKind,
  IpSourceRef,
} from './types';

const source: IpSourceRef = { id: 'work-source', quality: 'original', locator: '第1页' };

function event(patch: Partial<IpEvidenceEvent> = {}): IpEvidenceEvent {
  return {
    id: 'event-1',
    workId: 'work-1',
    kind: 'creation-claim',
    occurredAt: '2020-01-01',
    capturedAt: '2026-01-02T00:00:00Z',
    recordedAt: '2026-01-03T00:00:00Z',
    sources: [source],
    revision: 1,
    ...patch,
  };
}

describe('evidence date precision', () => {
  it('keeps year and month precision without inventing a month or day', () => {
    expect(parseIpEvidenceDate('2020')).toEqual({ kind: 'year', raw: '2020', year: 2020 });
    expect(parseIpEvidenceDate('2020-05')).toEqual({ kind: 'month', raw: '2020-05', year: 2020, month: 5 });
    expect(parseIpEvidenceDate('2020')).not.toHaveProperty('month');
    expect(parseIpEvidenceDate('2020-05')).not.toHaveProperty('day');
    expect(resolveIpEvidenceDate('2020-05')).toMatchObject({ precision: 'month', orderable: true });
  });

  it('keeps a date-time without timezone unknown and never converts it to an instant', () => {
    for (const raw of ['2020-01-01T12:00:00', '2020-01-01 12:00:00']) {
      expect(parseIpEvidenceDate(raw)).toEqual({ kind: 'unknown', raw, reason: 'missing-timezone' });
      expect(resolveIpEvidenceDate(raw)).toMatchObject({ precision: 'unknown', orderable: false });
    }
  });

  it('parses only a real calendar day and an explicitly zoned instant', () => {
    expect(parseIpEvidenceDate('2021-02-29').kind).toBe('unknown');
    expect(parseIpEvidenceDate('2020-02-29')).toMatchObject({ kind: 'day', year: 2020, month: 2, day: 29 });
    const instant = parseIpEvidenceDate('2020-01-01T12:00:00+08:00');
    expect(instant).toMatchObject({ kind: 'instant', timezone: '+08:00' });
    if (instant.kind === 'instant') expect(instant.timestamp).toBe(Date.parse('2020-01-01T04:00:00Z'));
  });

  it('distinguishes event time, capture time and record time', () => {
    const timeline = buildEvidenceTimeline([event({
      occurredAt: '2020-05',
      capturedAt: '2026-02-01',
      recordedAt: '2026-02-02T03:04:05Z',
    })]);
    expect(timeline.entries[0].occurredAt).toMatchObject({ precision: 'month' });
    expect(timeline.entries[0].capturedAt).toMatchObject({ precision: 'day' });
    expect(timeline.entries[0].recordedAt).toMatchObject({ precision: 'instant' });
  });

  it('retains all seven event semantics and can filter without conflating them', () => {
    const kinds: IpEvidenceEventKind[] = [
      'creation-claim',
      'fixation',
      'publication',
      'registration',
      'license',
      'capture',
      'record',
    ];
    const events = kinds.map((kind, index) => event({
      id: kind,
      kind,
      occurredAt: `202${index}-01-01`,
    }));
    const all = buildEvidenceTimeline(events);
    expect(new Set(all.entries.map((entry) => entry.event.kind))).toEqual(new Set(kinds));
    const captures = buildEvidenceTimeline(events, { kind: 'capture' });
    expect(captures.entries.map((entry) => entry.event.kind)).toEqual(['capture']);
  });
});

describe('conflicts and earliest source-backed assertion', () => {
  it('keeps conflicting dates side by side with both sources', () => {
    const first = event({
      id: 'creation-a',
      occurredAt: '2020-01-01',
      sources: [{ id: 'source-a', quality: 'original' }],
    });
    const second = event({
      id: 'creation-b',
      occurredAt: '2020-02-01',
      sources: [{ id: 'source-b', quality: 'verified-copy' }],
    });
    const timeline = buildEvidenceTimeline([second, first]);
    expect(timeline.entries).toHaveLength(2);
    expect(timeline.conflicts).toHaveLength(1);
    expect(timeline.conflicts[0].dates).toEqual([
      { eventId: 'creation-a', raw: '2020-01-01' },
      { eventId: 'creation-b', raw: '2020-02-01' },
    ]);
    expect(timeline.earliest.assertion?.eventId).toBe('creation-a');
    expect(timeline.entries.flatMap((entry) => entry.event.sources.map((item) => item.id))).toEqual([
      'source-a',
      'source-b',
    ]);
  });

  it('keeps overlapping year/month assertions as ambiguous instead of choosing a fabricated exact date', () => {
    const timeline = buildEvidenceTimeline([
      event({ id: 'year-claim', occurredAt: '2020' }),
      event({ id: 'month-claim', occurredAt: '2020-06' }),
    ]);
    expect(timeline.conflicts).toEqual([]);
    expect(timeline.earliest.status).toBe('ambiguous');
    expect(timeline.earliest.assertion).toBeUndefined();
    expect(timeline.earliest.candidates.map((candidate) => candidate.eventId)).toEqual([
      'year-claim',
      'month-claim',
    ]);
    expect(timeline.earliest.candidates[0].date).toEqual({ kind: 'year', raw: '2020', year: 2020 });
  });

  it('does not let an earlier unsourced date win', () => {
    const timeline = buildEvidenceTimeline([
      event({ id: 'unsourced-early', occurredAt: '2018-01-01', sources: [] }),
      event({ id: 'sourced-later', occurredAt: '2021-01-01', sources: [source] }),
    ]);
    expect(timeline.entries.map((entry) => entry.event.id)).toEqual(['unsourced-early', 'sourced-later']);
    expect(timeline.earliest.status).toBe('answered');
    expect(timeline.earliest.assertion?.eventId).toBe('sourced-later');
    expect(timeline.earliest.excludedUnsourcedEventIds).toEqual(['unsourced-early']);
    expect(timeline.issues.map((item) => item.code)).toContain('EVIDENCE_SOURCE_REQUIRED');
  });

  it('does not let an unzoned date-time compete as an exact instant', () => {
    const timeline = buildEvidenceTimeline([
      event({ id: 'unzoned', occurredAt: '2019-01-01T01:00:00' }),
      event({ id: 'known-day', occurredAt: '2021-01-01' }),
    ]);
    expect(timeline.earliest.assertion?.eventId).toBe('known-day');
    expect(timeline.earliest.excludedUnknownDateEventIds).toEqual(['unzoned']);
    expect(timeline.issues.map((item) => item.code)).toContain('EVIDENCE_TIMEZONE_UNKNOWN');
  });

  it('returns no earliest assertion when no sourced orderable claim exists', () => {
    const timeline = buildEvidenceTimeline([
      event({ id: 'unsourced', occurredAt: '2018-01-01', sources: [] }),
      event({ id: 'unknown', occurredAt: 'unknown text', sources: [source] }),
    ]);
    expect(timeline.earliest.status).toBe('no-sourced-date');
    expect(timeline.earliest.assertion).toBeUndefined();
    expect(timeline.entries).toHaveLength(2);
  });

  it('does not arbitrarily choose between equal source-backed dates', () => {
    const timeline = buildEvidenceTimeline([
      event({ id: 'same-a', occurredAt: '2020-01-01' }),
      event({ id: 'same-b', occurredAt: '2020-01-01', sources: [{ id: 'source-b', quality: 'original' }] }),
    ]);
    expect(timeline.earliest.status).toBe('ambiguous');
    expect(timeline.earliest.candidates.map((candidate) => candidate.eventId)).toEqual(['same-a', 'same-b']);
  });

  it('revokes a prior event confirmation after editing', () => {
    const confirmed = confirmEvidenceEvent(event(), { reviewer: 'user' });
    const revised = reviseEvidenceEvent(confirmed, { occurredAt: '2019-01-01' });
    expect(revised.revision).toBe(2);
    expect(revised.review).toEqual({ status: 'pending', subjectRevision: 2 });
    expect(revised.occurredAt).toBe('2019-01-01');
  });

  it('emits no ownership, originality, access or substantial-similarity conclusion fields', () => {
    const timeline = buildEvidenceTimeline([event()]);
    expect(timeline).not.toHaveProperty('ownership');
    expect(timeline).not.toHaveProperty('originality');
    expect(timeline).not.toHaveProperty('access');
    expect(timeline).not.toHaveProperty('substantialSimilarity');
  });
});
