import React, { useEffect, useState } from 'react';
import { FiBarChart2, FiBookOpen, FiCheckSquare, FiCpu, FiFileText, FiGitBranch, FiTool, FiUsers, FiZap, FiGlobe, FiGitMerge, FiEdit3, FiLink, FiDatabase, FiShield, FiClock } from 'react-icons/fi';
import { EventsPanel } from '../events/EventsPanel';
import { EvaluationLabPanel } from '../evaluation/EvaluationLabPanel';
import { InvestigationPanel } from '../investigation/InvestigationPanel';
import { ResearchPanel } from '../research/ResearchPanel';
import { SemanticDiffPanel } from '../semanticDiff/SemanticDiffPanel';
import { RedlinePanel } from '../redline/RedlinePanel';
import { ReportStudioPanel } from '../reportStudio/ReportStudioPanel';
import { EvidenceRepositoryPanel } from '../evidenceRepository/EvidenceRepositoryPanel';
import { FactTimelineWorkspace } from '../facts/FactTimelineWorkspace';
import { SemanticReviewWorkspace } from '../semanticReview/SemanticReviewWorkspace';
import { RunbookPluginsPanel } from '../runbookPlugins/RunbookPluginsPanel';
import { ProtectedMatterPanel } from '../matterSecurity/ProtectedMatterPanel';
import { RolePackManager } from '../rolePacks/RolePackManager';
import { RoleQuickActions } from '../../components/RoleQuickActions';
import { useChatStore } from '../../store/chatStore';
import { RunbookStudio } from '../runbooks/RunbookStudio';
import { EvidenceGraphPanel } from '../evidenceGraph/EvidenceGraphPanel';
import { useMatterStore } from '../matters/store';
import { useEvidenceStore } from '../evidenceGraph/store';
import { DataAnalysisPanel } from '../analysis/DataAnalysisPanel';
import { LocalAutomationPanel } from '../automation/LocalAutomationPanel';
import { MeetingPanel } from '../meeting/MeetingPanel';
import { MemoryPanel } from '../memory/MemoryPanel';
import { ToolBuilderPanel } from '../toolBuilder/ToolBuilderPanel';
import { AgentTeamPanel } from '../teams/AgentTeamPanel';
import { useSettingStore } from '../../store/settingStore';
import { packEntitledSync, useEntitlementStore } from '../entitlement/store';
import { ProfessionalPackWorkspaceHost } from '../packWorkspace/ProfessionalPackWorkspaceHost';
import type { ProfessionalPackActiveDetails } from '../packs/api';

export type AgentCapabilityTab = 'evaluation' | 'runbook' | 'events' | 'investigation' | 'research' | 'evidence' | 'repository' | 'facts' | 'semantic-review' | 'plugins' | 'role-packs' | 'signed-pack' | 'security' | 'semantic-diff' | 'redline' | 'report-studio' | 'analysis' | 'automation' | 'meeting' | 'memory' | 'tools' | 'team';
type CapabilityGroup = 'work' | 'automation' | 'advanced';
type CapabilityTab = { id: AgentCapabilityTab; group: CapabilityGroup; label: string; labelEn: string; icon: React.ComponentType<{ size?: number }> };

const groups: Array<{ id: CapabilityGroup; label: string; labelEn: string }> = [
  { id: 'work', label: '工作区', labelEn: 'Workspace' },
  { id: 'automation', label: '自动化', labelEn: 'Automation' },
  { id: 'advanced', label: '高级工作区', labelEn: 'Advanced workspace' },
];

const tabs: CapabilityTab[] = [
  { id: 'evaluation', group: 'advanced', label: '评测实验室', labelEn: 'Evaluation lab', icon: FiCheckSquare },
  { id: 'runbook', group: 'automation', label: 'Runbook 编排', labelEn: 'Runbook studio', icon: FiGitBranch },
  { id: 'events', group: 'automation', label: '事件驱动', labelEn: 'Event rules', icon: FiZap },
  { id: 'investigation', group: 'automation', label: '证据调查', labelEn: 'Investigation', icon: FiBookOpen },
  { id: 'research', group: 'work', label: '网页研究', labelEn: 'Web research', icon: FiGlobe },
  { id: 'evidence', group: 'work', label: '证据图谱', labelEn: 'Evidence graph', icon: FiLink },
  { id: 'repository', group: 'advanced', label: '产物数据底座', labelEn: 'Artifact repository', icon: FiDatabase },
  { id: 'facts', group: 'work', label: '事实时间线', labelEn: 'Fact timeline', icon: FiClock },
  { id: 'semantic-review', group: 'advanced', label: '混合语义复核', labelEn: 'Hybrid semantic review', icon: FiCheckSquare },
  { id: 'plugins', group: 'advanced', label: '节点插件', labelEn: 'Runbook plugins', icon: FiTool },
  { id: 'role-packs', group: 'advanced', label: '角色包', labelEn: 'Role packs', icon: FiUsers },
  { id: 'signed-pack', group: 'work', label: '职业包', labelEn: 'Professional pack', icon: FiTool },
  { id: 'security', group: 'advanced', label: '案件安全', labelEn: 'Matter security', icon: FiShield },
  { id: 'semantic-diff', group: 'work', label: '文档差异', labelEn: 'Document diff', icon: FiGitMerge },
  { id: 'redline', group: 'work', label: '多版本红线', labelEn: 'Version redline', icon: FiEdit3 },
  { id: 'report-studio', group: 'work', label: '报告工作室', labelEn: 'Report studio', icon: FiFileText },
  { id: 'analysis', group: 'automation', label: '数据分析', labelEn: 'Data analysis', icon: FiBarChart2 },
  { id: 'automation', group: 'automation', label: '本机操作', labelEn: 'Local automation', icon: FiGitBranch },
  { id: 'meeting', group: 'automation', label: '会议接入', labelEn: 'Meetings', icon: FiFileText },
  { id: 'memory', group: 'advanced', label: '个人记忆', labelEn: 'Memory', icon: FiCpu },
  { id: 'tools', group: 'advanced', label: '工具构建', labelEn: 'Tool builder', icon: FiTool },
  { id: 'team', group: 'advanced', label: '角色团队', labelEn: 'Agent team', icon: FiUsers },
];

const primaryTabs: Record<CapabilityGroup, AgentCapabilityTab[]> = {
  work: ['research', 'semantic-diff', 'facts', 'report-studio', 'signed-pack'],
  automation: ['runbook', 'analysis'],
  advanced: [],
};
const EMPTY_ROLE_PACK_IDS: readonly string[] = [];

export const AgentCapabilitiesPanel: React.FC<{ initialTab?: AgentCapabilityTab }> = ({ initialTab = 'research' }) => {
  const locale = useSettingStore((state) => state.locale);
  const activeMatterId = useMatterStore((state) => state.activeMatterId) ?? undefined;
  const setActiveEvidenceMatter = useEvidenceStore((state) => state.setActiveMatter);
  const activeRolePackIds = useChatStore((state) => state.sessions.find((session) => session.id === state.currentSessionId)?.rolePackIds ?? EMPTY_ROLE_PACK_IDS);
  const [signedPack, setSignedPack] = useState<ProfessionalPackActiveDetails | null>(null);
  const refreshEntitlement = useEntitlementStore((state) => state.refresh);
  const [roleError, setRoleError] = useState('');
  useEffect(() => { void refreshEntitlement().catch((error) => setRoleError(error instanceof Error ? error.message : String(error))); }, [refreshEntitlement]);
  useEffect(() => {
    let disposed = false;
    const load = async () => {
      let next: ProfessionalPackActiveDetails | null = null;
      for (const id of activeRolePackIds) {
        try { next = await window.electron.professionalPackActive(id); } catch { next = null; }
        if (next) break;
      }
      if (!disposed) setSignedPack(next);
    };
    void load();
    const unsubscribe = window.electron.onProfessionalPackChanged(() => { void load(); });
    return () => { disposed = true; unsubscribe(); };
  }, [activeRolePackIds]);
  const [tab, setTab] = useState<AgentCapabilityTab>(initialTab);
  const [group, setGroup] = useState<CapabilityGroup>(() => tabs.find((item) => item.id === initialTab)?.group ?? 'work');
  const needsMore = (tabId: AgentCapabilityTab) => {
    const group = tabs.find((item) => item.id === tabId)?.group ?? 'work';
    return group === 'advanced' || !primaryTabs[group].includes(tabId);
  };
  const [showMore, setShowMore] = useState(() => needsMore(initialTab));
  useEffect(() => { setTab(initialTab); setGroup(tabs.find((item) => item.id === initialTab)?.group ?? 'work'); setShowMore(needsMore(initialTab)); }, [initialTab]);
  useEffect(() => { setActiveEvidenceMatter(activeMatterId); }, [activeMatterId, setActiveEvidenceMatter]);
  const roleWorkspaceAvailable = (tabId: AgentCapabilityTab) => tabId !== 'signed-pack'
    || Boolean(signedPack && activeRolePackIds.includes(signedPack.origin.packId));
  useEffect(() => {
    if (!roleWorkspaceAvailable(tab)) { setTab('research'); setGroup('work'); }
  }, [activeRolePackIds, signedPack, tab]);
  useEffect(() => {
    const listener = (event: Event) => {
      const nextTab = (event as CustomEvent<{ tab?: AgentCapabilityTab }>).detail?.tab;
      if (!nextTab || !tabs.some((item) => item.id === nextTab) || !roleWorkspaceAvailable(nextTab)) return;
      setTab(nextTab);
      setGroup(tabs.find((item) => item.id === nextTab)?.group ?? 'work');
    };
    window.addEventListener('myagent-open-agent-tab', listener);
    return () => window.removeEventListener('myagent-open-agent-tab', listener);
  }, [activeRolePackIds, signedPack]);
  const visibleGroups = showMore ? groups : groups.filter((item) => item.id !== 'advanced');
  const visibleTabs = tabs.filter((item) => item.group === group && roleWorkspaceAvailable(item.id) && (showMore || primaryTabs[group].includes(item.id)));
  const toggleMore = () => {
    if (!showMore) { setShowMore(true); return; }
    const nextGroup = group === 'advanced' ? 'work' : group;
    if (group === 'advanced') setGroup(nextGroup);
    if (!primaryTabs[nextGroup].includes(tab)) setTab(primaryTabs[nextGroup][0]);
    setShowMore(false);
  };
  return (
    <div className="min-w-0 space-y-4 [container-type:inline-size]" data-testid="agent-capabilities-panel">
      {roleError ? <p role="alert" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">{roleError}</p> : null}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="inline-flex min-w-0 max-w-full flex-wrap rounded-lg bg-stone-100 p-0.5 dark:bg-slate-800/70" role="tablist" aria-label={locale === 'en' ? 'Capability groups' : '能力分组'}>{visibleGroups.map((item) => <button key={item.id} type="button" role="tab" aria-selected={group === item.id} className={`rounded-md px-2.5 py-1 text-xs font-medium ${group === item.id ? 'bg-white text-stone-800 shadow-sm dark:bg-slate-700 dark:text-slate-100' : 'text-stone-500 hover:bg-stone-50 dark:text-slate-400 dark:hover:bg-slate-700'}`} onClick={() => { setGroup(item.id); const firstTab = tabs.find((candidate) => candidate.group === item.id); if (firstTab) setTab(firstTab.id); }}>{locale === 'en' ? item.labelEn : item.label}</button>)}</div>
        <button type="button" aria-expanded={showMore} className="shrink-0 text-xs text-cyan-700 hover:underline dark:text-cyan-300" onClick={toggleMore}>{showMore ? '收起' : '更多工具'}</button>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-1.5 [@container(min-width:20rem)]:grid-cols-2" role="tablist" aria-label={locale === 'en' ? 'Capabilities' : '能力列表'}>{visibleTabs.map(({ id, label, labelEn, icon: Icon }) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`inline-flex min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs ${tab === id ? 'border-primary-400 bg-primary-50 text-primary-700 dark:border-primary-700 dark:bg-primary-950/40 dark:text-primary-300' : 'border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800'}`} onClick={() => setTab(id)}><Icon size={13} /><span className="truncate">{id === 'signed-pack' && signedPack ? signedPack.manifest.rolePack.name : locale === 'en' ? labelEn : label}</span></button>)}</div>
      <div className="min-h-0 min-w-0">
        {tab === 'evaluation' ? <EvaluationLabPanel /> : null}
        {tab === 'runbook' ? <RunbookStudio /> : null}
        {tab === 'events' ? <EventsPanel /> : null}
        {tab === 'investigation' ? <InvestigationPanel /> : null}
        {tab === 'research' ? <ResearchPanel /> : null}
        {tab === 'evidence' ? <EvidenceGraphPanel matterId={activeMatterId} /> : null}
        {tab === 'repository' ? <EvidenceRepositoryPanel workspaceId={activeMatterId} /> : null}
        {tab === 'facts' ? <FactTimelineWorkspace workspaceId={activeMatterId} /> : null}
        {tab === 'semantic-review' ? <SemanticReviewWorkspace /> : null}
        {tab === 'plugins' ? <RunbookPluginsPanel /> : null}
        {tab === 'role-packs' ? <><RoleQuickActions activeIds={activeRolePackIds} /><RolePackManager activeIds={activeRolePackIds} /></> : null}
        {tab === 'signed-pack' && signedPack ? <ProfessionalPackWorkspaceHost packId={signedPack.origin.packId} workspaceId={activeMatterId} active={packEntitledSync(signedPack.origin.packId)} /> : null}
        {tab === 'security' ? (activeMatterId ? <ProtectedMatterPanel matterId={activeMatterId} onImported={() => window.location.reload()} /> : <p className="text-xs text-stone-500 dark:text-slate-400">请先选择或创建一个案件工作台。</p>) : null}
        {tab === 'semantic-diff' ? <SemanticDiffPanel /> : null}
        {tab === 'redline' ? <RedlinePanel /> : null}
        {tab === 'report-studio' ? <ReportStudioPanel matterId={activeMatterId} /> : null}
        {tab === 'analysis' ? <DataAnalysisPanel /> : null}
        {tab === 'automation' ? <LocalAutomationPanel /> : null}
        {tab === 'meeting' ? <MeetingPanel /> : null}
        {tab === 'memory' ? <MemoryPanel /> : null}
        {tab === 'tools' ? <ToolBuilderPanel /> : null}
        {tab === 'team' ? <AgentTeamPanel /> : null}
      </div>
    </div>
  );
};
