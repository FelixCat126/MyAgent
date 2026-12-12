/**
 * 持久化存储 key 集中管理。
 *
 * 所有 zustand persist + 部分 localStorage flag 的存储 key 都应从这里取，
 * 避免 SettingsPanel「清空所有数据」时硬编码遗漏新加的 store。
 */

export const PERSIST_KEYS = {
  chat: 'chat-storage',
  setting: 'setting-storage',
  workspace: 'workspace-storage',
  webSearch: 'web-search-storage',
  model: 'model-storage',
  knowledge: 'knowledge-storage',
  connection: 'connection-storage',
  promptTemplate: 'prompt-template-storage',
  memory: 'memory-storage',
  globalMemory: 'global-memory-storage',
  evaluation: 'evaluation-storage',
  matter: 'matter-storage',
  evidence: 'evidence-graph-storage',
  redline: 'redline-storage',
  redlineReview: 'redline-review-storage',
  redlineReports: 'redline-reports-storage',
  runbook: 'runbook-storage',
  reviewCenter: 'review-center-decisions-storage',
  reviewAudit: 'review-center-audit-storage',
  reportStudio: 'report-studio-storage',
  evidenceRepository: 'evidence-repository-storage',
  factTimeline: 'fact-timeline-storage',
  semanticReview: 'semantic-review-storage',
  runbookPlugins: 'runbook-plugin-storage',
  matterSecurity: 'matter-security-storage',
  onboarding: 'myagent-onboarding-dismissed',
  lawyerPreference: 'lawyer-preference-storage',
  professionalPreference: 'professional-preference-storage',
} as const;

export type PersistKey = (typeof PERSIST_KEYS)[keyof typeof PERSIST_KEYS];
