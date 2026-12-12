import React from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PackWorkspaceDeclaration } from '../packs/types';
import { DeclarativePackWorkspace } from './DeclarativePackWorkspace';
// @ts-expect-error The packaged Electron tour is a plain JavaScript module.
import { runWorkspaceObjectSmoke } from '../../../scripts/professional-pack-tour-ui.mjs';

describe('object workspace tour integration', () => {
  it('submits nested scalar evidence entered through the same DOM filling helper', async () => {
    const declaration: PackWorkspaceDeclaration = {
      schemaVersion: 1,
      views: [{
        id: 'activities', label: '处理活动', controls: [{
          kind: 'array', id: 'activities', label: '处理活动', path: 'activities', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'activity-id', label: '活动 ID', path: 'id', required: true },
            { kind: 'select', id: 'general-status', label: '同意状态', path: 'consent.general.status', required: true, options: [{ value: 'obtained', label: '已取得' }] },
            { kind: 'array', id: 'general-evidence', label: '同意证据', path: 'consent.general.evidenceIds', minItems: 0, itemFields: [{ kind: 'text', id: 'evidence-id', label: '证据 ID', path: '$', required: true }] },
            { kind: 'select', id: 'cross-status', label: '同意状态', path: 'consent.separate.cross-border.status', required: true, options: [{ value: 'unknown', label: '未知' }] },
          ],
        }],
      }],
      actions: [{ id: 'run-activities', label: '运行活动', operation: 'run', viewId: 'activities' }],
    };
    const tasks: Array<Record<string, unknown>> = [];
    Object.defineProperty(HTMLElement.prototype, 'innerText', { configurable: true, get() { return this.textContent ?? ''; } });
    let submitted: Record<string, unknown> | undefined;
    vi.spyOn(window.electron, 'runtimeGetState').mockImplementation(async () => ({ tasks, schedules: [], connections: [] }) as never);
    render(<DeclarativePackWorkspace
      declaration={declaration}
      active
      onAction={(_operation, input) => {
        submitted = input;
        tasks.push({ id: 'task-ui', kind: 'professional-pack', origin: { packId: 'test-pack' }, status: 'completed', createdAt: 1, updatedAt: 1 });
      }}
    />);
    const evaluate = async (expression: string): Promise<unknown> => {
      let value: unknown;
      await act(async () => {
        value = await new Function('document', 'window', `return eval(${JSON.stringify(expression)})`)(document, window);
      });
      return value;
    };
    await runWorkspaceObjectSmoke({
      evaluate,
      waitTask: async (id: string) => tasks.find((task) => task.id === id),
      check: (name: string, value: unknown) => { if (!value) throw new Error(name); },
      packId: 'test-pack', actionId: 'run-activities', source: { manifest: { workspace: declaration } },
      input: {
        activities: [{
          id: 'ACT-1',
          consent: {
            general: { status: 'obtained', evidenceIds: ['EV-1'] },
            separate: { 'cross-border': { status: 'unknown', evidenceIds: [] } },
          },
        }],
      },
      expectedTexts: [],
    });
    expect(submitted).toEqual({
      activities: [{
        id: 'ACT-1',
        consent: {
          general: { status: 'obtained', evidenceIds: ['EV-1'] },
          separate: { 'cross-border': { status: 'unknown' } },
        },
      }],
    });
  });
});
