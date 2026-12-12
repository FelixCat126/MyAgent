// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TaskLedger } from '../workbench-runtime/taskStore';
import { legalIntakeDemoDocuments } from '../../src/features/legalIntake/fixtures';
import { synthesizeMatter } from '../../src/features/legalIntake/matterSynthesis';
import { fillElementPleading } from '../../src/features/legalPleading/fillPleading';
import { licensePayload } from '../../src/features/entitlement/canonical';
import type { ProductLicenseDocument } from '../../src/features/entitlement/types';
import type { LegalIntakeCheckpoint } from '../../src/features/legalIntake/types';

const { privateKey, publicKey } = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const state = vi.hoisted(() => ({ fixture: '', ledger: undefined as TaskLedger | undefined, handlers: new Map<string, (...args: any[]) => any>(), executor: undefined as ((task: any) => Promise<void>) | undefined }));
vi.mock('electron', () => ({ app: { getPath: () => state.fixture, isPackaged: false }, ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) } }));
vi.mock('../workbench-runtime', () => ({ getRuntimeLedger: async () => state.ledger, notifyRuntimeChanged: () => undefined, registerRuntimeTaskExecutor: (_kind: string, executor: (task: any) => Promise<void>) => { state.executor = executor; }, registerRuntimeTaskCanceller: () => undefined }));
vi.mock('./researchBrowser', () => ({ ResearchBrowserSession: class { async capture() { throw new Error('not used'); } async close() {} } }));
vi.mock('./legalPro', () => ({ verifyAuthorityOnline: async (authority: unknown) => authority }));
import './legalIntake';
import { entitlementDeviceId, resetEntitlementServiceForTests } from './entitlement';

beforeEach(async () => {
  state.fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-intake-entitlement-'));
  state.ledger = new TaskLedger(path.join(state.fixture, 'runtime.json'));
  await state.ledger.load();
  resetEntitlementServiceForTests();
  process.env.MYAGENT_ENTITLEMENT_MODE = 'subscription';
  process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEY = publicKey;
});
afterEach(async () => {
  delete process.env.MYAGENT_ENTITLEMENT_MODE;
  delete process.env.MYAGENT_ENTITLEMENT_PUBLIC_KEY;
  resetEntitlementServiceForTests();
  await state.ledger?.save();
  await fs.rm(state.fixture, { recursive: true, force: true });
});

async function activate(status: 'active' | 'expired'): Promise<void> {
  const document: ProductLicenseDocument = {
    schemaVersion: 1, licenseId: `license-${status}`, product: 'myagent', customerId: 'customer', deviceId: await entitlementDeviceId(),
    entitlements: [{ code: 'lawyer-cn', plan: 'monthly', status, validFrom: '2026-01-01', expiresAt: '2026-02-01', offlineGraceUntil: '2026-02-07', features: ['lawyer-cn', 'legal.intake', 'legal.pleading', 'legal.case-law', 'legal.pro'] }],
    issuedAt: '2026-01-01', serverTime: '2026-01-01', nonce: `nonce-${status}`, signature: { algorithm: 'Ed25519', keyId: 'myagent-license-2026', value: '' },
  };
  document.signature.value = sign(null, Buffer.from(licensePayload(document)), privateKey).toString('base64');
  await state.handlers.get('entitlement:activate')!({}, document);
}

describe('legal intake entitlement recovery', () => {
  it('pauses an existing task after expiry and preserves the matter checkpoint', async () => {
    await activate('active');
    const documents = legalIntakeDemoDocuments();
    const matter = { ...synthesizeMatter(documents), authorities: [] };
    const checkpoint: LegalIntakeCheckpoint = { version: 1, request: { sessionId: 's', userMessageId: 'm', text: '', files: [], urls: [], outputDirectory: path.join(state.fixture, 'output') }, outputDirectory: path.join(state.fixture, 'output'), documents, matter, pleading: fillElementPleading(matter), artifacts: [] };
    const task = await state.ledger!.create({ title: '受理', kind: 'legal-intake', checkpoint: checkpoint as unknown as Record<string, unknown> });
    await state.ledger!.start(task.id);
    await activate('expired');
    await state.executor!(task);
    expect(state.ledger!.task(task.id).status).toBe('awaiting_action');
    expect(state.ledger!.task(task.id).checkpoint).toMatchObject({ matter: expect.objectContaining({ title: matter.title }) });
    const response = await state.handlers.get('legal-intake:run')!({}, { sessionId: 's2', userMessageId: 'm2', text: '', files: [], urls: [] });
    expect(response.ok).toBe(false);
    expect(state.ledger!.state.tasks).toHaveLength(1);
  });
});
