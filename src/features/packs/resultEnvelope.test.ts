// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isProfessionalPackResultEnvelope, professionalPackResultEnvelope } from './resultEnvelope';

const envelope = {
  schemaVersion: 1 as const,
  revision: 4,
  issues: [{ id: 'current', fingerprint: 'a'.repeat(64), status: 'pending' as const, resolution: 'review' as const, message: '当前问题' }],
  result: { rows: [{ amount: '10.00' }] },
};

describe('professional result envelope projection', () => {
  it('uses the newest explicit public envelope, including a nested engine output', () => {
    expect(professionalPackResultEnvelope({ outputs: {
      older: { schemaVersion: 1, revision: 3, result: { rows: [] } },
      latest: { output: envelope },
    } })).toEqual(envelope);
    expect(professionalPackResultEnvelope({ result: envelope })).toEqual(envelope);
  });

  it('does not mistake legacy results for envelopes or inspect sealed checkpoints', () => {
    expect(isProfessionalPackResultEnvelope({ result: { legacy: true } })).toBe(false);
    expect(professionalPackResultEnvelope({ outputs: { legacy: { result: { revision: 9 } } } })).toBeUndefined();
    expect(professionalPackResultEnvelope({ checkpoint: { result: envelope } })).toBeUndefined();
    expect(professionalPackResultEnvelope({ input: envelope })).toBeUndefined();
  });
});
