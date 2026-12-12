import type { Message, FileInfo } from '../types';
import type { ChatSession } from '../types/session';
import type { ProfessionalPackActiveDetails, ProfessionalPackRunInput, ProfessionalPackWorkbookCandidate } from '../features/packs/api';
import { packEntitledSync, useEntitlementStore } from '../features/entitlement/store';
import { useChatStore } from '../store/chatStore';
import { runProfessionalPackChatTask } from './professionalPackAssist';

const MODEL_NAME = '财务包 · 会计分录差错检查';
const TABLE_EXTENSIONS = /\.(?:xlsx|csv)$/i;
/** Only an explicit audit request starts the run; plain attachments keep the ordinary model path. */
const AUDIT_REQUEST = /(?:分录|凭证|记账凭证|会计分录|记账|流水账|序时账)[^。！？]{0,16}(?:差错|错误|查错|错账|检查|核对|体检|找错)|(?:差错|错账|查错)[^。！？]{0,10}(?:分录|凭证|检查)/;
const NEGATION = /(?:不要|不需要|不用|无需|别|暂停|先不)[^。！？]{0,16}(?:检查|差错|查错|核对)/;

export function hasJournalAuditIntent(content: string): boolean {
  const compact = content.replace(/\s+/g, '');
  if (!AUDIT_REQUEST.test(compact)) return false;
  return !NEGATION.test(compact);
}

export function shouldRunFinanceJournalAudit(session: ChatSession | undefined, message: Message): boolean {
  if (!session?.rolePackIds?.includes('finance-cn') || !packEntitledSync('finance-cn')) return false;
  const tables = (message.files ?? []).filter((file) => TABLE_EXTENSIONS.test(file.name));
  if (!tables.length) return false;
  return hasJournalAuditIntent(message.content);
}

export interface JournalAuditPlan {
  vouchers: ProfessionalPackWorkbookCandidate;
  optional: ProfessionalPackWorkbookCandidate[];
  grantIds: string[];
}

/** Deterministic header-alias adoption: every adopted sheet must be fully mapped and hash-bound. */
export function planJournalAudit(discovery: { candidates: readonly ProfessionalPackWorkbookCandidate[] }): {
  vouchers: ProfessionalPackWorkbookCandidate;
  optional: ProfessionalPackWorkbookCandidate[];
} | string {
  const eligible = discovery.candidates.filter((candidate) => !candidate.missingFields.length);
  const voucherCandidates = eligible.filter((candidate) => candidate.kind === 'vouchers');
  if (!voucherCandidates.length) return '附件中没有识别出完整可读的凭证表（需要凭证号、日期、科目和借贷金额或金额方向列）。请先在工作区“会计分录差错检查”里手动选择 Sheet 并确认列映射，再运行检查。';
  if (voucherCandidates.length > 1) return `识别出 ${voucherCandidates.length} 张可能的凭证表，无法自动确定哪一张是本次要检查的序时账。请打开工作区确认列映射后再运行检查。`;
  const optionalKinds = new Set(['accounts', 'opening-balances']);
  const byKind = new Map(eligible
    .filter((candidate) => candidate.kind !== null && optionalKinds.has(candidate.kind))
    .map((candidate) => [candidate.kind, candidate]));
  return { vouchers: voucherCandidates[0]!, optional: [...byKind.values()] };
}

function auditSourceOf(candidate: ProfessionalPackWorkbookCandidate): Record<string, unknown> {
  return {
    id: candidate.sourceId, kind: candidate.kind, path: candidate.path, sheet: candidate.sheet, range: candidate.range,
    hasHeader: candidate.hasHeader, mapping: { columns: candidate.mapping.columns },
    discoverySha256: candidate.discoverySha256, discoverySize: candidate.discoverySize,
  };
}

function addPreflightReply(sessionId: string, userMessage: Message, content: string, failed = false): void {
  const chat = useChatStore.getState();
  chat.addMessage(sessionId, {
    id: `${userMessage.id}-finance-journal`,
    role: 'assistant',
    content,
    timestamp: Date.now(),
    model: MODEL_NAME,
    ...(failed ? { meta: { taskError: content } } : {}),
  });
  chat.clearLoadingForSession(sessionId);
}

/**
 * Chat entry for the finance journal audit: explicit intent plus spreadsheet attachments only.
 * Column mappings come from the signed discovery engine; chat text stays at aggregate level because
 * the finding list carries voucher numbers and amounts and is only viewable in the sealed workspace.
 */
export async function runFinanceJournalAuditReply(sessionId: string, userMessage: Message): Promise<boolean> {
  const session = useChatStore.getState().sessions.find((item) => item.id === sessionId);
  if (!shouldRunFinanceJournalAudit(session, userMessage) || !session) return false;

  let details: ProfessionalPackActiveDetails | null;
  try {
    details = await window.electron.professionalPackActive('finance-cn');
  } catch (error) {
    addPreflightReply(sessionId, userMessage, `无法验证财务包：${error instanceof Error ? error.message : String(error)}。未运行分录检查。`, true);
    return true;
  }
  if (!details) {
    addPreflightReply(sessionId, userMessage, '财务包尚未安装或启用，无法运行会计分录差错检查。未运行检查。', true);
    return true;
  }
  await useEntitlementStore.getState().refresh(['finance-cn']);
  if (!packEntitledSync('finance-cn')) {
    addPreflightReply(sessionId, userMessage, '财务包当前不可用（未订阅或已停用），无法运行分录检查。', true);
    return true;
  }

  const tables = (userMessage.files ?? []).filter((file): file is FileInfo => TABLE_EXTENSIONS.test(file.name) && Boolean(file.path));
  if (!tables.length) return false;
  let granted;
  try {
    granted = await window.electron.professionalPackGrantSources({ packId: 'finance-cn', files: tables });
  } catch (error) {
    addPreflightReply(sessionId, userMessage, `无法授权附件读取：${error instanceof Error ? error.message : String(error)}。未运行分录检查。`, true);
    return true;
  }
  if (!granted.grantIds.length) {
    addPreflightReply(sessionId, userMessage, '附件授权失败，未运行分录检查。');
    return true;
  }
  let plan;
  try {
    const discovery = await window.electron.professionalPackDiscoverWorkbooks({
      packId: 'finance-cn', executionId: 'finance-preflight-identify-sources',
      files: granted.files, grantIds: granted.grantIds, expectedOrigin: details.origin,
    });
    const planned = planJournalAudit(discovery);
    if (typeof planned === 'string') {
      addPreflightReply(sessionId, userMessage, planned);
      return true;
    }
    plan = { ...planned, grantIds: granted.grantIds };
  } catch (error) {
    addPreflightReply(sessionId, userMessage, `工作簿识别失败：${error instanceof Error ? error.message : String(error)}。请到工作区手动配置后运行检查；未运行分录检查。`, true);
    return true;
  }

  const safeId = userMessage.id.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/\.{2,}/g, '-').slice(0, 96) || 'unknown';
  const requestId = `chat-journal-audit-${safeId}`;
  const sources = [auditSourceOf(plan.vouchers), ...plan.optional.map(auditSourceOf)];
  const input: ProfessionalPackRunInput['input'] = {
    requestId, operation: 'run', revision: 1, title: '会计分录差错检查',
    journalAudit: { title: '会计分录差错检查', sources },
  };
  await runProfessionalPackChatTask({
    sessionId,
    userMessage,
    details,
    assistantId: `${userMessage.id}-finance-journal`,
    model: MODEL_NAME,
    request: {
      requestId, packId: 'finance-cn', executionId: 'finance-journal-audit', actionId: 'audit-journal-entries',
      operation: 'run', input, grantIds: plan.grantIds,
      ...(session.workspaceId ? { workspaceId: session.workspaceId } : {}),
      expectedOrigin: details.origin,
    },
    messages: {
      initial: `正在检查会计分录：已按表头自动识别 ${sources.length} 张表（${[plan.vouchers, ...plan.optional].map((candidate) => String(candidate.sheet)).join('、')}）；列映射可在工作区调整。`,
      running: (currentStep) => currentStep ? `正在检查会计分录：${currentStep}` : '正在检查会计分录…',
      // Aggregate-level completion only: the finding list carries voucher numbers and amounts.
      completed: '会计分录差错检查已完成。差错清单含完整凭证号、科目和金额，只在密封的任务工作区显示；请在工作区“会计分录差错检查”页查看逐条发现、建议更正分录和规则执行状态。检查不自动更正或过账。',
      failed: '会计分录差错检查未完成，可从任务中心继续；未生成任何底稿文件。',
    },
  });
  return true;
}
