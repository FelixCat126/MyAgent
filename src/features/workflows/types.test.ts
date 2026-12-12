import { describe, expect, it } from 'vitest';
import type { ModelConfig } from '../../types';
import { estimateWorkflow, latestWorkflowText, renderWorkflowPrompt, validateWorkflowSteps, validateWorkflowDag, workflowConditionAllows, type WorkflowStep } from './types';

const model = (id: string, perRequest?: number): ModelConfig => ({ id, name: id, provider: 'openai', apiUrl: 'https://example.test', modelName: id, isLocal: false, maxTokens: 100, pricing: { currency: 'USD', perRequest, inputPerMillion: 1 } });
const steps: WorkflowStep[] = [
  { id: 'retrieve', title: '检索分析', kind: 'model', modelId: 'a', prompt: '分析{案件}' },
  { id: 'compare', title: '对比', kind: 'compare', candidateModelIds: ['a', 'b'], prompt: '{{steps.retrieve.output}}' },
  { id: 'review', title: '人工审核', kind: 'review' },
  { id: 'export', title: '导出', kind: 'export', sourceStepId: 'compare', formats: ['docx', 'pdf'] },
];

describe('workflow primitives', () => {
  it('renders variables and previous step outputs without deleting unresolved placeholders', () => {
    const outputs = { retrieve: { kind: 'model' as const, text: '事实 A' }, review: { kind: 'review' as const, text: '已人工确认' } };
    expect(renderWorkflowPrompt(steps[1], { 案件: '某案' }, outputs)).toBe('事实 A');
    expect(renderWorkflowPrompt({ ...steps[0], prompt: '{案件}/{missing}' }, { 案件: '某案' }, {})).toBe('某案/{missing}');
    expect(latestWorkflowText(outputs)).toBe('事实 A');
  });

  it('estimates actual model call count and only known per-request minimums', () => {
    const estimate = estimateWorkflow(steps, [model('a', 0.1), model('b', 0.2)]);
    expect(estimate.modelCalls).toBe(3);
    expect(estimate.perRequestCosts.USD).toBeCloseTo(0.4);
    expect(estimate.usesUsageBasedPricing).toBe(true);
  });

  it('validates dependencies and candidate counts', () => {
    expect(validateWorkflowSteps(steps, [model('a'), model('b')])).toBeNull();
    expect(validateWorkflowSteps([{ ...steps[0], modelId: 'missing' }], [model('a')])).toContain('缺少模型');
    expect(validateWorkflowSteps([{ ...steps[1], candidateModelIds: ['a'] }], [model('a')])).toContain('2–4');
  });

  it('detects cyclic dependencies and evaluates conditions without executing skipped steps', () => {
    const cycle: WorkflowStep[] = [
      { id: 'a', title: 'A', kind: 'model', modelId: 'a', dependsOn: ['b'] },
      { id: 'b', title: 'B', kind: 'model', modelId: 'a', dependsOn: ['a'] },
    ];
    expect(validateWorkflowDag(cycle)).toContain('循环依赖');
    const step: WorkflowStep = { id: 'c', title: 'C', kind: 'model', modelId: 'a', condition: { sourceStepId: 'a', equals: 'yes' } };
    expect(workflowConditionAllows(step, { a: { kind: 'model', text: 'yes' } })).toBe(true);
    expect(workflowConditionAllows(step, { a: { kind: 'model', text: 'no' } })).toBe(false);
    expect(estimateWorkflow([{ ...steps[0], enabled: false }], [model('a')]).modelCalls).toBe(0);
  });
});
