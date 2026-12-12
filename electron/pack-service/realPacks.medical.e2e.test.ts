// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createFixtureDir, createPackService, settleTask, writeTable } from './realPacks.helpers';

vi.mock('../ipc/researchBrowser', () => ({ ResearchBrowserSession: class { async close() {} } }));
vi.mock('../ipc/documentAnalysisWorker', async () => {
  const { compareSemanticDocuments } = await import('../../src/features/semanticDiff/engine');
  return { compareSemanticDocumentsInWorker: async (left: any, right: any) => compareSemanticDocuments(left, right) };
});
vi.mock('../utils/documentBuffer', () => ({
  documentBuffer: async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595.28, 841.89]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText('Medical research real-file integration', { x: 36, y: 780, size: 12, font });
    return Buffer.from(await pdf.save());
  },
}));
vi.mock('../ipc/evidenceRepository', () => ({ registerEvidenceArtifactNow: async () => ({ id: 'evidence-test' }) }));

let fixture = '';
beforeEach(async () => { fixture = await createFixtureDir(); });
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('real signed medical-research-cn pack through shared task service', () => {
  it('runs cohort & binary outcome analysis, review and draft delivery', async () => {
    const sourceFile = await writeTable(fixture, 'cohort.xlsx', [['group', 'sbp'], ['treatment', 148], ['control', 140]]);
    const host = await createPackService(fixture, 'medical-research-cn', [sourceFile]);
    await host.grantSources('source.read');

    const runTask = await host.service.run({
      requestId: 'med-e2e-task-1',
      packId: 'medical-research-cn',
      executionId: 'medical-run',
      operation: 'run',
      grantIds: ['selected-source.read'],
      actionId: 'run-medical',
      expectedOrigin: host.origin,
      input: {
        operation: 'run',
        requestId: 'med-e2e-1',
        revision: 1,
        sources: [{ id: 's1', path: sourceFile, name: 'cohort.xlsx' }],
        research: {
          studyTitle: 'E2E 医学队列研究',
          cohortVariables: [{ name: 'SBP', unit: 'mmHg', treatmentValues: [150, 152], controlValues: [140, 142] }],
          binaryOutcomes: [{ outcomeName: '达标率', treatmentEvents: 40, treatmentTotal: 50, controlEvents: 25, controlTotal: 50 }],
        },
      },
    });
    const completed = await settleTask(host.ledger, host.service, runTask);
    const result = (completed.result as { outputs: { calculated: { result: { clinicalAdvice: boolean; binaryOutcomes: Array<{ riskRatio: number }> } } } }).outputs.calculated.result;
    expect(result.clinicalAdvice).toBe(false);
    expect(result.binaryOutcomes[0].riskRatio).toBe(1.6);
  });
});
