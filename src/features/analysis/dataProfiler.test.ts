import { describe, expect, it } from 'vitest';
import { parseAnalysisNumber, profileAnalysisRows, runAnalysis } from './dataProfiler';

describe('data profiler', () => {
  it('normalizes numeric formats and computes reproducible groups and outliers', () => {
    const rows = [
      { region: 'East', amount: '1,000', date: '2026-01-01' },
      { region: 'West', amount: '20', date: '2026-01-02' },
      { region: 'East', amount: '(5)', date: '2026-01-03' },
      { region: 'East', amount: '(5)', date: '2026-01-03' },
      { region: 'North', amount: '10000', date: 'invalid' },
    ];
    expect(parseAnalysisNumber('1,000')).toBe(1000);
    expect(parseAnalysisNumber('(5)')).toBe(-5);
    const { profiles, duplicates } = profileAnalysisRows(rows);
    expect(duplicates).toBe(1);
    expect(profiles.find((profile) => profile.name === 'amount')?.type).toBe('number');
    expect(profiles.find((profile) => profile.name === 'amount')?.outliers).toContain(10000);
    const result = runAnalysis(rows, { groupBy: 'region', metric: 'amount', operation: 'sum' });
    expect(result.groups.find((group) => group.group === 'East')).toMatchObject({ count: 3, sum: 990 });
    expect(result.chartData.labels).toContain('East');
  });
});
