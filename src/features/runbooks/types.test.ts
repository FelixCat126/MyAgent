import { describe, expect, it } from 'vitest';
import type { ModelConfig } from '../../types';
import { RUNBOOK_TEMPLATES } from './templates';
import {
  renderRunbookTemplate,
  runbookConditionAllows,
  runbookStepDependencies,
  validateRunbookDag,
  validateRunbookSteps,
  type RunbookStep,
  type RunbookStepOutput,
} from './types';

const model: ModelConfig = { id: 'm', name: 'Model', provider: 'openai', apiUrl: 'https://example.test', modelName: 'm', isLocal: false, maxTokens: 100 };
const output = (text: string, data: unknown): RunbookStepOutput => ({ stepId: 'source', kind: 'model', text, data, artifacts: [], childTaskIds: [], startedAt: 1, completedAt: 2 });

describe('Runbook primitives', () => {
  it('interpolates variables, text aliases and structured output paths', () => {
    const outputs = { source: output('正文', { summary: { errors: 2 }, rows: [{ value: 15 }] }) };
    expect(renderRunbookTemplate('{{topic}} / {topic} / {{steps.source.output}} / {{steps.source.data.summary.errors}} / {{steps.source.data.rows.0.value}}', { topic: '合同' }, outputs))
      .toBe('合同 / 合同 / 正文 / 2 / 15');
    expect(() => renderRunbookTemplate('{{missing}}', {}, {})).toThrow('变量未定义');
  });

  it('evaluates structured conditions without executing code', () => {
    const outputs = { source: output('yes', { summary: { semanticChanges: 3 }, sources: [] }) };
    expect(runbookConditionAllows({ sourceStepId: 'source', path: 'data.summary.semanticChanges', operator: 'gte', value: '3' }, {}, outputs)).toBe(true);
    expect(runbookConditionAllows({ sourceStepId: 'source', path: 'data.sources', operator: 'exists' }, {}, outputs)).toBe(true);
    expect(runbookConditionAllows({ variable: 'mode', operator: 'equals', value: 'safe' }, { mode: 'fast' }, outputs)).toBe(false);
  });

  it('derives DAG edges from references and rejects cycles', () => {
    const steps: RunbookStep[] = [
      { id: 'a', title: 'A', kind: 'model', modelId: 'm', prompt: 'A' },
      { id: 'b', title: 'B', kind: 'model', modelId: 'm', prompt: '{{steps.a.output}}' },
    ];
    expect(runbookStepDependencies(steps[1])).toEqual(['a']);
    expect(validateRunbookDag(steps)).toBeNull();
    expect(validateRunbookDag([
      { ...steps[0], dependsOn: ['b'] },
      { ...steps[1], dependsOn: ['a'] },
    ])).toContain('循环依赖');
    expect(validateRunbookSteps([{ ...steps[0], modelId: 'missing' }], [model])).toContain('缺少模型');
  });

  it('ships three executable presets with all required dependencies', () => {
    expect(RUNBOOK_TEMPLATES.map((template) => template.name)).toEqual(['会议事实到报告', '网页研究到报告', '合同复核']);
    for (const template of RUNBOOK_TEMPLATES) {
      const steps = template.steps.map((step) => ['model', 'research', 'meeting', 'team'].includes(step.kind) ? { ...step, modelId: model.id } : step);
      expect(validateRunbookSteps(steps, [model]), template.id).toBeNull();
    }
  });
});
