import { describe, expect, it } from 'vitest';
import {
  buildFactTimeline,
  confirmCaseFact,
  createCaseFact,
  exactFactDate,
  queryFirstFact,
  resolveFactDate,
  updateCaseFact,
} from './timeline';
import type { CaseFact, FactEventType } from './types';

function fact(id: string, eventType: FactEventType, occurredAt: CaseFact['occurredAt'], options: Partial<CaseFact> = {}): CaseFact {
  return {
    ...createCaseFact({
      workspaceId: 'matter', eventType, eventKey: 'same-event', text: id, occurredAt,
      sourceCreatedAt: exactFactDate('2026-01-01'), capturedAt: exactFactDate('2026-02-01'), sources: [{ ref: `E-${id}` }],
    }, { id, now: 1_000 }),
    ...options,
  };
}

describe('fact date semantics', () => {
  it('keeps occurred/source-created/captured/recorded dates distinct and resolves exact, relative, inherited and unknown dates', () => {
    const base = fact('base', 'delivery', exactFactDate('2026-03-10'));
    const relative = fact('relative', 'payment', { kind: 'relative', anchorFactId: 'base', offsetDays: 3 });
    const inherited = fact('inherited', 'demand', { kind: 'inherited', factId: 'relative' });
    const unknown = fact('unknown', 'other', { kind: 'unknown', reason: 'Not in source' });
    const timeline = buildFactTimeline([unknown, inherited, relative, base]);

    expect(timeline.resolutions.base.value).toBe('2026-03-10');
    expect(timeline.resolutions.relative).toMatchObject({ value: '2026-03-13', derivation: 'relative' });
    expect(timeline.resolutions.inherited).toMatchObject({ value: '2026-03-13', derivation: 'inherited' });
    expect(timeline.resolutions.unknown).toBeNull();
    expect(timeline.issues).toHaveLength(0);
    expect(base.sourceCreatedAt).toEqual(exactFactDate('2026-01-01'));
    expect(base.capturedAt).toEqual(exactFactDate('2026-02-01'));
    expect(resolveFactDate(base.recordedAt, [base], base.id, 'recordedAt')?.value).toBe('1970-01-01T00:00:01.000Z');
  });

  it('supports exact-date relative anchors and rejects invalid dates, missing anchors and cycles without guessing', () => {
    const relative = fact('relative', 'payment', { kind: 'relative', anchorDate: '2026-04-01', offsetDays: -1 });
    const invalid = fact('invalid', 'payment', exactFactDate('2026-02-30'));
    const localDateTime = fact('local-datetime', 'payment', exactFactDate('2026-04-01T08:00:00'));
    const missing = fact('missing', 'payment', { kind: 'inherited', factId: 'absent' });
    const first = fact('cycle-a', 'payment', { kind: 'inherited', factId: 'cycle-b' });
    const second = fact('cycle-b', 'payment', { kind: 'inherited', factId: 'cycle-a' });
    const timeline = buildFactTimeline([relative, invalid, localDateTime, missing, first, second]);
    expect(timeline.resolutions.relative.value).toBe('2026-03-31');
    expect(timeline.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ factId: 'invalid', code: 'invalid-date' }),
      expect.objectContaining({ factId: 'local-datetime', code: 'invalid-date' }),
      expect.objectContaining({ factId: 'missing', code: 'missing-anchor' }),
      expect.objectContaining({ factId: 'cycle-a', code: 'date-cycle' }),
    ]));
  });

  it('detects contradictory occurred dates for the same event, not differences between the four date fields', () => {
    const first = fact('first', 'delivery', exactFactDate('2026-05-01'));
    const second = fact('second', 'delivery', exactFactDate('2026-05-03'));
    const sameDay = fact('same-day', 'payment', exactFactDate('2026-05-01T08:00:00Z'), { eventKey: 'payment-1' });
    const sameDayAgain = fact('same-day-again', 'payment', exactFactDate('2026-05-01'), { eventKey: 'payment-1' });
    const timeline = buildFactTimeline([first, second, sameDay, sameDayAgain]);
    expect(timeline.conflicts).toHaveLength(1);
    expect(timeline.conflicts[0]).toMatchObject({ kind: 'occurred-at-mismatch', factIds: ['first', 'second'] });
  });
});

describe('deterministic first-event queries', () => {
  it('answers all four first queries from the earliest sourced, resolvable fact only', () => {
    const facts = [
      fact('objection-late', 'quality-objection', exactFactDate('2026-02-02')),
      fact('objection-early', 'quality-objection', exactFactDate('2026-01-01')),
      fact('objection-unsourced', 'quality-objection', exactFactDate('2025-01-01'), { sources: [] }),
      fact('objection-unknown', 'quality-objection', { kind: 'unknown' }),
      fact('payment', 'payment', exactFactDate('2026-03-01')),
      fact('delivery', 'delivery', exactFactDate('2026-04-01')),
      fact('demand', 'demand', exactFactDate('2026-05-01')),
    ];
    expect(queryFirstFact(facts, 'first-quality-objection')).toMatchObject({ status: 'answered', occurredAt: { value: '2026-01-01' }, sources: [{ ref: 'E-objection-early' }], excludedUnsourced: 1, excludedUnresolved: 1 });
    expect(queryFirstFact(facts, 'first-payment').occurredAt?.value).toBe('2026-03-01');
    expect(queryFirstFact(facts, 'first-delivery').occurredAt?.value).toBe('2026-04-01');
    expect(queryFirstFact(facts, 'first-demand').occurredAt?.value).toBe('2026-05-01');
    expect(queryFirstFact(facts, 'first-payment', { workspaceId: 'other' }).status).toBe('no-source-backed-fact');
  });

  it('uses human-confirmed candidates as a stable set until another candidate is confirmed', () => {
    const later = confirmCaseFact(fact('later', 'payment', exactFactDate('2026-06-10')), { now: 20_000 });
    const earlier = fact('earlier', 'payment', exactFactDate('2026-06-01'));
    const stable = queryFirstFact([later, earlier], 'first-payment');
    expect(stable).toMatchObject({ occurredAt: { value: '2026-06-10' }, stable: true, certainty: 'confirmed' });
    expect(queryFirstFact([later, earlier], 'first-payment', { mode: 'all' }).occurredAt?.value).toBe('2026-06-01');

    const confirmedEarlier = confirmCaseFact(earlier, { now: 30_000 });
    expect(queryFirstFact([later, confirmedEarlier], 'first-payment').occurredAt?.value).toBe('2026-06-01');
    const edited = updateCaseFact(confirmedEarlier, { text: 'edited payment' }, 40_000);
    expect(edited).toMatchObject({ status: 'unconfirmed', revision: 2 });
    expect(edited.confirmedAt).toBeUndefined();
    expect(queryFirstFact([later, edited], 'first-payment').occurredAt?.value).toBe('2026-06-10');
  });

  it('breaks equal-date ties by recorded time and id regardless of input order', () => {
    const second = fact('b', 'demand', exactFactDate('2026-01-01'));
    const first = fact('a', 'demand', exactFactDate('2026-01-01'));
    expect(queryFirstFact([second, first], 'first-demand').fact?.id).toBe('a');
    expect(queryFirstFact([first, second], 'first-demand').fact?.id).toBe('a');
  });
});
