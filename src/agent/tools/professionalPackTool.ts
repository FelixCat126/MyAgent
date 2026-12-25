import type { FileInfo } from '../../types';
import type { RuntimeTask } from '../../features/runtime/api';
import { useMatterStore } from '../../features/matters/store';
import { useChatStore } from '../../store/chatStore';
import { createAgentCancelledError } from '../browser/agentBrowserController';
import { evaluateRulepackFreshness, type RulepackFreshnessReport } from '../../features/packs/rulepackFreshness';
import { unpackPackRichArtifacts } from './packArtifactUnpacker';
import { hydratePackLineage, recordPackLineage } from './packCheckpointStore';
import { buildPackSchemaRepairHint, normalizePackExecutionInput } from './packInputNormalizer';

export const ALLOWED_AGENT_PACK_IDS = new Set([
  'finance-cn',
  'ip-cn',
  'lawyer-cn',
  'medical-research-cn',
] as const);

export type AllowedAgentPackId = 'finance-cn' | 'ip-cn' | 'lawyer-cn' | 'medical-research-cn';

export interface ProfessionalPackToolCall {
  packId: string;
  executionId?: string;
  input: Record<string, unknown>;
}

const DEFAULT_TASK_TIMEOUT_MS = 45_000;

async function waitForPackTask(
  taskId: string,
  shouldCancel?: () => boolean,
  timeoutMs = DEFAULT_TASK_TIMEOUT_MS,
): Promise<RuntimeTask | undefined> {
  const isTerminal = (task?: RuntimeTask): boolean =>
    Boolean(task && ['completed', 'failed', 'cancelled', 'awaiting_action'].includes(task.status));

  const initial = await window.electron.runtimeGetState();
  const existing = initial.tasks.find((task) => task.id === taskId);
  if (isTerminal(existing)) return existing;

  return new Promise<RuntimeTask | undefined>((resolve, reject) => {
    let settled = false;
    let unsubscribe = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      if (timer) clearTimeout(timer);
      if (poll) clearInterval(poll);
      fn();
    };

    if (typeof window.electron.onRuntimeChanged === 'function') {
      unsubscribe = window.electron.onRuntimeChanged((snapshot) => {
        const found = snapshot.tasks.find((task) => task.id === taskId);
        if (isTerminal(found)) finish(() => resolve(found));
      });
    }

    poll = setInterval(() => {
      if (shouldCancel?.()) {
        void window.electron.runtimeCancelTask?.(taskId);
        finish(() => reject(createAgentCancelledError()));
        return;
      }
      void window.electron.runtimeGetState().then((snapshot) => {
        const found = snapshot.tasks.find((task) => task.id === taskId);
        if (isTerminal(found)) finish(() => resolve(found));
      }).catch(() => undefined);
    }, 180);

    timer = setTimeout(() => {
      finish(() => resolve(undefined));
    }, timeoutMs);
  });
}

/**
 * Extract audit metadata (fingerprint, disclaimer, unresolved issues count) from
 * heterogeneous signed-pack QuickJS output envelopes without coupling to pack source code.
 */
function extractVerificationEnvelope(rawResult: unknown): {
  fingerprint?: string;
  disclaimer?: string;
  issuesCount?: number;
  freshness?: RulepackFreshnessReport;
} {
  if (!rawResult || typeof rawResult !== 'object') return {};
  const candidates: Array<Record<string, unknown>> = [];
  const visit = (node: unknown, depth: number) => {
    if (!node || typeof node !== 'object' || Array.isArray(node) || depth > 3) return;
    const rec = node as Record<string, unknown>;
    candidates.push(rec);
    for (const key of ['output', 'result', 'workbench', 'audit', 'drafted', 'calculated', 'reviewed']) {
      if (rec[key] && typeof rec[key] === 'object') visit(rec[key], depth + 1);
    }
  };
  visit(rawResult, 0);

  let fingerprint: string | undefined;
  let disclaimer: string | undefined;
  let issuesCount: number | undefined;
  let freshness: RulepackFreshnessReport | undefined;
  for (const rec of candidates) {
    if (!fingerprint) {
      for (const k of ['resultFingerprint', 'sourceFingerprint', 'fingerprint']) {
        const v = rec[k];
        if (typeof v === 'string' && v.trim().length >= 8) { fingerprint = v.trim(); break; }
      }
    }
    if (!disclaimer) {
      const v = rec.disclaimer ?? rec.boundary;
      if (typeof v === 'string' && v.trim()) disclaimer = v.trim();
    }
    if (issuesCount === undefined) {
      for (const k of ['issues', 'qaIssues', 'alerts']) {
        if (Array.isArray(rec[k])) { issuesCount = (rec[k] as unknown[]).length; break; }
      }
    }
    if (!freshness) {
      const report = evaluateRulepackFreshness(rec);
      if (report) freshness = report;
    }
  }
  return {
    ...(fingerprint ? { fingerprint } : {}),
    ...(disclaimer ? { disclaimer } : {}),
    ...(issuesCount !== undefined ? { issuesCount } : {}),
    ...(freshness ? { freshness } : {}),
  };
}

/**
 * Brokered bridge allowing the Chat Agent to invoke any of the 4 signed QuickJS professional packs
 * strictly through `window.electron.professionalPackRun` (read-only / deterministic `run` operation only).
 * Automatically binds the active Matter (`workspaceId`) so artifacts and results stay linked to the project.
 */
export async function executeProfessionalPackTool(
  call: ProfessionalPackToolCall,
  shouldCancel?: () => boolean,
  targetSessionId?: string,
): Promise<{ text: string; files: FileInfo[]; notExecuted?: boolean }> {
  if (!ALLOWED_AGENT_PACK_IDS.has(call.packId as AllowedAgentPackId)) {
    return {
      text: `错误：仅允许通过受控沙箱调用四大官方职业包（finance-cn / ip-cn / lawyer-cn / medical-research-cn），拒绝 ${call.packId}`,
      files: [],
      notExecuted: true,
    };
  }
  if (!window.electron.professionalPackActive || !window.electron.professionalPackRun) {
    return { text: '错误：当前环境未启用职业包沙箱运行桥', files: [], notExecuted: true };
  }

  const active = await window.electron.professionalPackActive(call.packId);
  if (!active) {
    return { text: `错误：职业包 ${call.packId} 尚未安装或未启用`, files: [], notExecuted: true };
  }

  const runExecutions = active.manifest.executions.filter((item) => item.operation === 'run');
  const selected = call.executionId
    ? runExecutions.find((item) => item.id === call.executionId)
    : runExecutions[0];
  if (!selected) {
    const available = runExecutions.map((item) => item.id).join(', ');
    return {
      text: `错误：职业包 ${call.packId}@${active.origin.version} 不存在只读确定性执行入口 ${call.executionId ?? '(default)'}；可用入口：${available || '无'}`,
      files: [],
      notExecuted: true,
    };
  }

  if (shouldCancel?.()) throw createAgentCancelledError();
  const activeMatterId = useMatterStore.getState().activeMatterId ?? undefined;
  const normalized = normalizePackExecutionInput(selected.id, call.input);
  const started = await window.electron.professionalPackRun({
    requestId: `agent-pack:${crypto.randomUUID()}`,
    packId: call.packId,
    executionId: selected.id,
    operation: 'run',
    input: normalized.input,
    workspaceId: activeMatterId,
    expectedOrigin: active.origin,
  });

  if (!started.ok) {
    const hint = buildPackSchemaRepairHint(selected.id);
    return { text: `错误：${started.error}${hint ? `\n${hint}` : ''}`, files: [], notExecuted: true };
  }

  const attachPackCardToActiveMessage = (
    status: 'running' | 'awaiting_action' | 'completed' | 'failed' | 'cancelled' | 'interrupted',
    currentStep?: string,
    extra?: {
      deterministic?: boolean;
      fingerprint?: string;
      revision?: number;
      parentTaskId?: string;
      freshnessWarning?: string;
      overlayPolicyVersion?: string;
      artifactCount?: number;
      artifactNames?: string[];
      artifactWarnings?: string[];
    },
  ) => {
    const chatState = useChatStore.getState();
    const sid = targetSessionId ?? chatState.currentSessionId;
    const session = chatState.sessions.find((s) => s.id === sid);
    const lastAssistant = session?.messages.slice().reverse().find((m) => m.role === 'assistant');
    if (session && lastAssistant) {
      chatState.updateMessage(session.id, lastAssistant.id, {
        meta: {
          ...lastAssistant.meta,
          professionalPack: {
            packId: call.packId,
            packName: active.manifest.rolePack.name,
            executionId: selected.id,
            taskId: started.taskId,
            status,
            ...(extra?.deterministic ? { deterministic: true } : {}),
            ...(extra?.fingerprint ? { fingerprint: extra.fingerprint } : {}),
            ...(extra?.revision ? { revision: extra.revision } : {}),
            ...(extra?.parentTaskId ? { parentTaskId: extra.parentTaskId } : {}),
            ...(extra?.freshnessWarning ? { freshnessWarning: extra.freshnessWarning } : {}),
            ...(extra?.overlayPolicyVersion ? { overlayPolicyVersion: extra.overlayPolicyVersion } : {}),
            ...(extra?.artifactCount ? { artifactCount: extra.artifactCount } : {}),
            ...(extra?.artifactNames?.length ? { artifactNames: extra.artifactNames } : {}),
            ...(extra?.artifactWarnings?.length ? { artifactWarnings: extra.artifactWarnings } : {}),
            ...(currentStep ? { currentStep } : {}),
          },
        },
      });
    }
  };

  attachPackCardToActiveMessage('running', selected.id);
  const settled = await waitForPackTask(started.taskId, shouldCancel);
  if (!settled) {
    return {
      text: JSON.stringify({
        packId: call.packId,
        version: active.origin.version,
        executionId: selected.id,
        taskId: started.taskId,
        status: 'running',
        note: '职业包任务仍在后台沙箱执行中，可在职业工作区查看完整进度与底稿。',
      }),
      files: [],
    };
  }

  if (settled.status === 'failed' || settled.status === 'cancelled') {
    attachPackCardToActiveMessage(settled.status, settled.error || selected.id);
    const hint = buildPackSchemaRepairHint(selected.id);
    return {
      text: `错误：职业包 ${call.packId} 执行${settled.status === 'cancelled' ? '已取消' : '失败'}：${settled.error || '未知错误'}${hint && settled.status === 'failed' ? `\n${hint}` : ''}`,
      files: [],
    };
  }

  const verification = extractVerificationEnvelope(settled.result);
  const scopeKey = activeMatterId ?? targetSessionId ?? 'default';
  await hydratePackLineage(scopeKey);
  const overlayPolicyVersion = verification.freshness?.policyVersion;
  const lineage = recordPackLineage({
    scopeKey,
    packId: call.packId,
    taskId: settled.id,
    executionId: selected.id,
    fingerprint: verification.fingerprint,
    overlayPolicyVersion,
  });
  const unpacked = await unpackPackRichArtifacts({
    packId: call.packId,
    executionId: selected.id,
    rawResult: settled.result,
  });
  const freshnessWarning = verification.freshness && verification.freshness.status !== 'fresh'
    ? verification.freshness.message
    : undefined;

  attachPackCardToActiveMessage(
    settled.status === 'awaiting_action' ? 'awaiting_action' : 'completed',
    `${active.manifest.rolePack.name} v${active.origin.version} · ${selected.id}`,
    {
      deterministic: true,
      fingerprint: verification.fingerprint,
      revision: lineage.revision,
      parentTaskId: lineage.parentTaskId,
      freshnessWarning,
      overlayPolicyVersion,
      artifactCount: unpacked.files.length || undefined,
      artifactNames: unpacked.files.map((f) => f.name),
      artifactWarnings: unpacked.warnings,
    },
  );

  const resultPayload = {
    packId: call.packId,
    packName: active.manifest.rolePack.name,
    version: active.origin.version,
    executionId: selected.id,
    taskId: settled.id,
    matterId: activeMatterId ?? null,
    status: settled.status,
    deterministic: true,
    inputNormalized: normalized.normalized,
    lineage: {
      revision: lineage.revision,
      ...(lineage.parentTaskId ? { parentTaskId: lineage.parentTaskId } : {}),
      ...(lineage.previousFingerprint ? { previousFingerprint: lineage.previousFingerprint } : {}),
      ...(overlayPolicyVersion ? { overlayPolicyVersion } : {}),
    },
    verification,
    ...(unpacked.files.length ? { generatedArtifacts: unpacked.files.map((f) => ({ name: f.name, type: f.type, size: f.size })) } : {}),
    ...(unpacked.warnings.length ? { artifactWarnings: unpacked.warnings } : {}),
    result: unpacked.compactedResult ?? null,
  };
  return {
    text: JSON.stringify(resultPayload).slice(0, 24_000),
    files: unpacked.files,
  };
}
