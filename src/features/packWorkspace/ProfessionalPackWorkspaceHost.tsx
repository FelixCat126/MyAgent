import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FiAlertTriangle, FiPackage } from 'react-icons/fi';
import type {
  ProfessionalPackActiveDetails,
  ProfessionalPackDraftKey,
  ProfessionalPackDraftPayload,
  ProfessionalPackRendererAPI,
  ProfessionalPackRunInput,
  ProfessionalPackSourceSelection,
} from '../packs/api';
import {
  type PackUiAction,
  type ProfessionalPackOrigin,
} from '../packs/types';
import type { RuntimeAPI, RuntimeSnapshot } from '../runtime/api';
import { canonicalJson } from '../entitlement/canonical';
import { DeclarativePackWorkspace } from './DeclarativePackWorkspace';
import { PackTaskTimeline } from './PackTaskTimeline';
import { PackRevisionComparison } from './PackRevisionComparison';
import { professionalPackOperationUnavailableReason, professionalPackTimeline } from './professionalPackTaskProjection';
import type {
  PackSourcePickerControl,
  PackWorkspaceDraftRestore,
  PackWorkspaceInput,
  PackWorkspaceOperation,
} from './types';
import {
  STATUS_LABELS,
  compatibilityIssue,
  compareTasks,
  currentTaskRevision,
  draftNeedsSourceReauthorization,
  errorText,
  executionIdForAction,
  hostRequestId,
  presentedWorkspace,
  professionalPackOriginKey,
  professionalPackTaskGrantIds,
  professionalPackTaskInput,
  professionalPackTaskLineage,
  sameProfessionalPackOrigin,
  sourceRecordsForSelection,
  stringIds,
  taskMetadata,
  withExecutionIdentifiers,
  withReviewDecisionDrafts,
} from './packWorkspaceHostHelpers';

export { professionalPackTaskInput };

export interface ProfessionalPackWorkspaceHostProps {
  packId: string;
  active: boolean;
  initialTaskId?: string;
  workspaceId?: string;
}

type ProfessionalPackWorkspaceHostAPI = Pick<
  ProfessionalPackRendererAPI,
  'professionalPackActive' | 'professionalPackDetails' | 'professionalPackChooseSources' | 'professionalPackDiscoverWorkbooks' | 'professionalPackRun'
  | 'professionalPackDraftGet' | 'professionalPackDraftSave' | 'professionalPackDraftClear'
> & Pick<RuntimeAPI, 'runtimeGetState' | 'onRuntimeChanged'> & {
  openLocalFile(arg: { path: string }): Promise<{ ok: boolean; error?: string }>;
};

type LoadState = 'loading' | 'ready' | 'missing' | 'incompatible' | 'error' | 'task-missing';

interface PendingProfessionalPackRequest {
  fingerprint: string;
  request: ProfessionalPackRunInput;
  taskId?: string;
  draftKey?: ProfessionalPackDraftKey;
  draftScopeKey?: string;
}

interface HistoricalDetailsState {
  originKey: string;
  details: ProfessionalPackActiveDetails | null;
  loadState: LoadState;
  loadError: string;
}

const controlClass = 'mt-1 min-w-64 max-w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 outline-none focus:border-cyan-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

function api(): ProfessionalPackWorkspaceHostAPI {
  return window.electron as unknown as ProfessionalPackWorkspaceHostAPI;
}

export const ProfessionalPackWorkspaceHost: React.FC<ProfessionalPackWorkspaceHostProps> = ({
  packId,
  active,
  initialTaskId,
  workspaceId,
}) => {
  const hostApi = useMemo(api, []);
  const mounted = useRef(true);
  const [activeDetails, setActiveDetails] = useState<ProfessionalPackActiveDetails | null>(null);
  const [activeLoadState, setActiveLoadState] = useState<LoadState>('loading');
  const [activeLoadError, setActiveLoadError] = useState('');
  const [historical, setHistorical] = useState<HistoricalDetailsState>({ originKey: '', details: null, loadState: 'loading', loadError: '' });
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>({ tasks: [], schedules: [], connections: [] });
  const [runtimeError, setRuntimeError] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState(initialTaskId ?? '');
  const pendingSelectedTaskId = useRef('');
  const pendingActionRequest = useRef<PendingProfessionalPackRequest | undefined>(undefined);
  const [sourceGrants, setSourceGrants] = useState<Readonly<Record<string, string[]>>>({});
  const [hostError, setHostError] = useState('');
  const [requestedViewId, setRequestedViewId] = useState<string | undefined>(undefined);
  const [draftViewId, setDraftViewId] = useState('');
  const [draftRestore, setDraftRestore] = useState<PackWorkspaceDraftRestore | undefined>(undefined);
  const [draftNotice, setDraftNotice] = useState('');
  const draftEdited = useRef(false);
  const draftRestoreMode = useRef<'task' | 'view'>('task');
  const draftClearRequested = useRef(false);
  const [draftEditVersion, setDraftEditVersion] = useState(0);
  const draftSaveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    let disposed = false;
    setActiveDetails(null);
    setActiveLoadState('loading');
    setActiveLoadError('');
    setSelectedTaskId(initialTaskId ?? '');
    pendingSelectedTaskId.current = '';
    pendingActionRequest.current = undefined;
    setSourceGrants({});
    setHostError('');
    setRequestedViewId(undefined);
    void hostApi.professionalPackActive(packId).then((next) => {
      if (disposed) return;
      if (!next) {
        setActiveLoadState('missing');
        return;
      }
      const issue = compatibilityIssue(packId, next);
      setActiveDetails(next);
      setActiveLoadError(issue);
      setActiveLoadState(issue ? 'incompatible' : 'ready');
    }).catch((reason: unknown) => {
      if (disposed) return;
      const message = errorText(reason);
      setActiveLoadError(message);
      setActiveLoadState(/hostApiVersion|minHostVersion|schemaVersion|版本.*兼容|incompatible/i.test(message) ? 'incompatible' : 'error');
    });
    return () => { disposed = true; };
  }, [hostApi, packId, initialTaskId]);

  const refreshRuntime = useCallback(async (): Promise<void> => {
    try {
      const next = await hostApi.runtimeGetState();
      if (!mounted.current) return;
      setSnapshot(next);
      setRuntimeError('');
    } catch (reason) {
      if (mounted.current) setRuntimeError(`任务历史读取失败：${errorText(reason)}`);
    }
  }, [hostApi]);

  useEffect(() => {
    void refreshRuntime();
    const unsubscribe = hostApi.onRuntimeChanged((next) => {
      if (mounted.current) {
        setSnapshot(next);
        setRuntimeError('');
      }
    });
    return unsubscribe;
  }, [hostApi, refreshRuntime]);

  const tasks = useMemo(() => snapshot.tasks
    .filter((task) => task.kind === 'professional-pack' && task.origin?.packId === packId
      && (initialTaskId || !workspaceId || !task.workspaceId || task.workspaceId === workspaceId))
    .sort(compareTasks), [packId, initialTaskId, workspaceId, snapshot.tasks]);
  const selectedTask = selectedTaskId ? tasks.find((task) => task.id === selectedTaskId) : tasks[0];
  const selectedId = selectedTask?.id ?? selectedTaskId;
  const selectedOriginKey = professionalPackOriginKey(selectedTask?.origin);
  const historicalSelected = Boolean(selectedTask && historical.originKey === selectedOriginKey);
  const missingRequestedTask = Boolean(initialTaskId && !selectedTask);
  const details = selectedTask
    ? historicalSelected ? historical.details : null
    : missingRequestedTask ? null : activeDetails;
  const loadState: LoadState = missingRequestedTask ? 'task-missing' : selectedTask
    ? historicalSelected ? historical.loadState : 'loading'
    : activeLoadState;
  const loadError = selectedTask
    ? historicalSelected ? historical.loadError : ''
    : activeLoadError;

  useEffect(() => {
    let disposed = false;
    const taskOrigin = selectedTask?.origin;
    if (!selectedTask || !taskOrigin) return () => { disposed = true; };
    const originKey = professionalPackOriginKey(taskOrigin);
    setHistorical({ originKey, details: null, loadState: 'loading', loadError: '' });
    void hostApi.professionalPackDetails({ ...taskOrigin }).then((next) => {
      if (disposed) return;
      if (!next) {
        setHistorical({ originKey, details: null, loadState: 'missing', loadError: '' });
        return;
      }
      const issue = compatibilityIssue(packId, next)
        || (!sameProfessionalPackOrigin(next.origin, taskOrigin) ? '返回的职业包 origin 与所选历史任务不一致' : '');
      setHistorical({
        originKey,
        details: next,
        loadState: issue ? 'incompatible' : 'ready',
        loadError: issue,
      });
    }).catch((reason: unknown) => {
      if (disposed) return;
      const message = errorText(reason);
      setHistorical({
        originKey,
        details: null,
        loadState: /hostApiVersion|minHostVersion|schemaVersion|版本.*兼容|incompatible/i.test(message) ? 'incompatible' : 'error',
        loadError: message,
      });
    });
    return () => { disposed = true; };
  }, [hostApi, packId, selectedTask?.id, selectedOriginKey]);

  useEffect(() => {
    const pendingRequest = pendingActionRequest.current;
    const reconciled = pendingRequest ? tasks.find((task) => task.id === pendingRequest.taskId
      || taskMetadata(task)?.requestId === pendingRequest.request.requestId) : undefined;
    if (pendingRequest && reconciled) {
      pendingActionRequest.current = undefined;
      pendingSelectedTaskId.current = '';
      setSelectedTaskId(reconciled.id);
      return;
    }
    const pendingTaskId = pendingSelectedTaskId.current;
    if (!pendingTaskId || !tasks.some((task) => task.id === pendingTaskId)) return;
    pendingSelectedTaskId.current = '';
    setSelectedTaskId(pendingTaskId);
  }, [tasks]);

  useEffect(() => {
    setSourceGrants({});
    setHostError('');
    setRequestedViewId(undefined);
    setDraftRestore(undefined);
    setDraftNotice('');
    setDraftViewId('');
    draftRestoreMode.current = 'task';
    draftEdited.current = false;
    setDraftEditVersion(0);
  }, [packId, selectedId, workspaceId]);

  const selectedLineage = useMemo(() => professionalPackTaskLineage(selectedTask, tasks), [selectedTask, tasks]);
  const timeline = useMemo(() => professionalPackTimeline(selectedTask, tasks), [selectedTask, tasks]);
  const navigateAction = useCallback((action: PackUiAction) => {
    setRequestedViewId(action.viewId);
  }, []);
  const openReview = useCallback((taskId: string, reviewId: string) => {
    window.dispatchEvent(new CustomEvent('myagent-open-review', { detail: { packId, taskId, reviewId } }));
  }, [packId]);
  const initialInput = useMemo(() => {
    const inherited = selectedLineage.reduce<PackWorkspaceInput>((input, task) => ({
      ...input,
      ...professionalPackTaskInput(task),
    }), {});
    return withReviewDecisionDrafts(inherited, details?.manifest.workspace, selectedTask);
  }, [details, selectedLineage, selectedTask]);
  const restoredGrantIds = useMemo(() => [...new Set(selectedLineage.flatMap(professionalPackTaskGrantIds))], [selectedLineage]);
  const grantIds = useMemo(() => [...new Set([
    ...restoredGrantIds,
    ...Object.values(sourceGrants).flat(),
  ])], [restoredGrantIds, sourceGrants]);

  const chooseSources = useCallback(async (control: PackSourcePickerControl, _current: unknown, currentInput: PackWorkspaceInput): Promise<unknown> => {
    if (!active || loadState !== 'ready' || !details) return undefined;
    const selection = await hostApi.professionalPackChooseSources({
      packId,
      accept: [...control.accept],
      multiple: control.multiple ?? false,
      controlId: control.id,
      expectedOrigin: { ...(selectedTask?.origin ?? details.origin) },
    });
    if (!selection || !Array.isArray(selection.files) || !Array.isArray(selection.grantIds)) {
      throw new Error('职业包来源选择结果无效');
    }
    if (!selection.files.length) return undefined;
    setSourceGrants((current) => ({ ...current, [control.id]: stringIds(selection.grantIds) }));
    // Single-value controls are path drafts; multi-value controls retain the complete host file records.
    // Auto-populating source rows only records which files the user explicitly selected;
    // it never adopts any identified kind, so discovery confirmation still governs the draft.
    return {
      selection: control.multiple ? selection.files : selection.files[0].path,
      sourceRecords: sourceRecordsForSelection(details.manifest.workspace, currentInput, selection.files),
    };
  }, [active, details, hostApi, loadState, packId, selectedTask]);

  const discoverWorkbooks = useCallback(async (
    control: PackSourcePickerControl,
    files: ProfessionalPackSourceSelection['files'],
  ) => {
    if (!active || loadState !== 'ready' || !details) throw new Error('当前职业包不可执行工作簿发现');
    const discovery = details.manifest.workspace.sourceDiscovery;
    if (!discovery || discovery.sourceControlId !== control.id) throw new Error('工作簿发现未绑定签名来源控件');
    const selectedGrantIds = stringIds(sourceGrants[control.id]);
    if (!selectedGrantIds.length || !files.length) throw new Error('请先明确选择并授权 XLSX/CSV 文件');
    return hostApi.professionalPackDiscoverWorkbooks({
      packId,
      executionId: discovery.executionId,
      files,
      grantIds: selectedGrantIds,
      expectedOrigin: { ...(selectedTask?.origin ?? details.origin) },
    });
  }, [active, details, hostApi, loadState, packId, selectedTask, sourceGrants]);

  const runAction = useCallback(async (
    operation: PackWorkspaceOperation,
    input: PackWorkspaceInput,
    actionId: string,
  ): Promise<void> => {
    if (!active || loadState !== 'ready' || !details) return;
    const unavailableReason = professionalPackOperationUnavailableReason(selectedTask, operation);
    if (unavailableReason) throw new Error(unavailableReason);
    const executionId = executionIdForAction(details.manifest, operation, actionId);
    const requestWorkspaceId = operation === 'run' ? workspaceId : selectedTask?.workspaceId ?? workspaceId;
    const expectedOrigin = { ...(operation === 'run' ? details.origin : selectedTask?.origin ?? details.origin) };
    const fingerprint = canonicalJson({
      packId, executionId, actionId, operation, input, grantIds,
      ...(requestWorkspaceId ? { workspaceId: requestWorkspaceId } : {}),
      ...(operation !== 'run' && selectedTask ? { parentTaskId: selectedTask.id } : {}),
      expectedOrigin,
    });
    let pending = pendingActionRequest.current?.fingerprint === fingerprint ? pendingActionRequest.current : undefined;
    if (!pending) {
      const requestId = hostRequestId();
      const actionInput = withExecutionIdentifiers(
        input,
        operation,
        requestId,
        currentTaskRevision(selectedTask),
        details.manifest.workspace,
        selectedLineage[0],
        selectedTask,
        actionId,
      );
      pending = {
        fingerprint,
        request: {
          requestId,
          packId,
          executionId,
          actionId,
          operation,
          input: actionInput,
          grantIds,
          ...(requestWorkspaceId ? { workspaceId: requestWorkspaceId } : {}),
          ...(operation !== 'run' && selectedTask ? { parentTaskId: selectedTask.id } : {}),
          expectedOrigin,
        },
      };
      pendingActionRequest.current = { ...pending, draftKey: draftKey ?? undefined, draftScopeKey };
    }
    const response = await hostApi.professionalPackRun(pending.request);
    if (!response.ok) throw new Error(response.error || '职业包任务启动失败');
    pendingActionRequest.current = { ...pending, taskId: response.taskId };
    pendingSelectedTaskId.current = response.taskId;
    await refreshRuntime();
  }, [active, details, grantIds, hostApi, loadState, packId, refreshRuntime, selectedLineage, selectedTask, workspaceId]);

  const openArtifact = useCallback(async (path: string): Promise<void> => {
    try {
      const response = await hostApi.openLocalFile({ path });
      if (!response.ok) setHostError(response.error || '无法打开成果文件');
      else setHostError('');
    } catch (reason) {
      setHostError(`无法打开成果文件：${errorText(reason)}`);
    }
  }, [hostApi]);

  const running = selectedTask?.status === 'queued' || selectedTask?.status === 'running';
  const operationUnavailableReason = useCallback((operation: PackWorkspaceOperation) => (
    professionalPackOperationUnavailableReason(selectedTask, operation)
  ), [selectedTask]);
  const title = details?.manifest.rolePack.name || packId;
  const origin: ProfessionalPackOrigin | undefined = details?.origin;
  const resultOrigin = selectedTask?.origin ?? origin;
  const currentStep = selectedTask?.steps.find((step) => step.status === 'running') ?? selectedTask?.steps.at(-1);
  const visibleWorkspace = useMemo(() => details ? presentedWorkspace(details.manifest.workspace) : undefined, [details]);
  const effectiveDraftViewId = draftViewId || requestedViewId || visibleWorkspace?.views[0]?.id || '';
  const draftKey = useMemo<ProfessionalPackDraftKey | null>(() => {
    if (!details || !effectiveDraftViewId) return null;
    return {
      packId,
      origin: selectedTask?.origin ?? details.origin,
      ...(selectedTask?.workspaceId ?? workspaceId ? { workspaceId: selectedTask?.workspaceId ?? workspaceId } : {}),
      taskScope: selectedTask?.id ?? 'new',
      viewId: effectiveDraftViewId,
    };
  }, [details, effectiveDraftViewId, packId, selectedTask, workspaceId]);
  const draftScopeKey = useMemo(() => draftKey ? canonicalJson(draftKey) : '', [draftKey]);
  const draftKeyRef = useRef<ProfessionalPackDraftKey | null>(null);
  const draftScopeKeyRef = useRef('');
  if (draftKey) {
    draftKeyRef.current = draftKey;
    draftScopeKeyRef.current = draftScopeKey;
  }
  const initialInputRef = useRef(initialInput);
  initialInputRef.current = initialInput;

  useEffect(() => {
    if (!draftKey) return;
    let disposed = false;
    draftEdited.current = false;
    setDraftEditVersion(0);
    setDraftRestore(undefined);
    setDraftNotice('');
    void hostApi.professionalPackDraftGet(draftKey).then((snapshot) => {
      if (disposed || draftEdited.current) return;
      if (snapshot) {
        const reauthorize = visibleWorkspace ? draftNeedsSourceReauthorization(visibleWorkspace, snapshot.payload.input, draftKey.viewId) : false;
        setDraftRestore({ key: draftScopeKey, viewId: draftKey.viewId, mode: draftRestoreMode.current, input: snapshot.payload.input, jsonDrafts: snapshot.payload.jsonDrafts, restored: true, reauthorize });
        if (reauthorize) setDraftNotice('已恢复加密草稿；新选择的来源需重新选择授权，未自动恢复 grantIds。');
      } else {
        setDraftRestore({ key: draftScopeKey, viewId: draftKey.viewId, mode: draftRestoreMode.current, input: initialInputRef.current, jsonDrafts: {}, restored: false, reauthorize: false });
      }
    }).catch((reason: unknown) => {
      if (disposed || draftEdited.current) return;
      setDraftRestore({ key: draftScopeKey, viewId: draftKey.viewId, mode: draftRestoreMode.current, input: initialInputRef.current, jsonDrafts: {}, restored: false, reauthorize: false });
      setHostError(`草稿恢复失败：${errorText(reason)}`);
    });
    return () => { disposed = true; };
  }, [draftScopeKey, hostApi]);

  const changeDraft = useCallback((payload: ProfessionalPackDraftPayload, options: { flush: boolean }): void => {
    if (!draftKey || draftClearRequested.current) return;
    draftEdited.current = true;
    setDraftEditVersion((current) => current + 1);
    const save = async (): Promise<void> => {
      try {
        const result = await hostApi.professionalPackDraftSave({ ...draftKey, payload });
        if (!result.ok && mounted.current) setHostError(`草稿保存失败：${result.error}`);
      } catch (reason) {
        if (mounted.current) setHostError(`草稿保存失败：${errorText(reason)}`);
      }
    };
    if (options.flush) {
      clearTimeout(draftSaveTimers.current.get(draftScopeKey));
      draftSaveTimers.current.delete(draftScopeKey);
      void save();
      return;
    }
    clearTimeout(draftSaveTimers.current.get(draftScopeKey));
    draftSaveTimers.current.set(draftScopeKey, setTimeout(() => {
      draftSaveTimers.current.delete(draftScopeKey);
      void save();
    }, 300));
  }, [draftKey, draftScopeKey, hostApi]);

  const clearDraft = useCallback((): void => {
    const key = pendingActionRequest.current?.draftKey ?? draftKeyRef.current;
    const scopeKey = pendingActionRequest.current?.draftScopeKey ?? draftScopeKeyRef.current;
    draftClearRequested.current = true;
    setTimeout(() => { draftClearRequested.current = false; }, 0);
    if (!key) return;
    clearTimeout(draftSaveTimers.current.get(scopeKey));
    draftSaveTimers.current.delete(scopeKey);
    setDraftRestore(undefined);
    setDraftNotice('');
    setDraftEditVersion(0);
    void hostApi.professionalPackDraftClear(key).then((result) => {
      if (!result.ok && mounted.current) setHostError(`草稿清理失败：${result.error}`);
    }).catch((reason: unknown) => {
      if (mounted.current) setHostError(`草稿清理失败：${errorText(reason)}`);
    });
  }, [hostApi]);

  const changeDraftView = useCallback((viewId: string): void => {
    draftRestoreMode.current = 'view';
    setDraftViewId(viewId);
  }, []);

  return <section className="space-y-4" data-testid="professional-pack-workspace-host" aria-label={`${title}工作区`}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-slate-100"><FiPackage className="text-cyan-700 dark:text-cyan-400" />{title}</h2>
        <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">{origin ? selectedTask ? `任务声明 v${origin.version}` : `新任务使用 v${origin.version}` : `职业包 ${packId}`}{selectedTask && resultOrigin ? ` · 当前结果 v${resultOrigin.version} / revision ${currentTaskRevision(selectedTask) || 1}` : ''}{currentStep ? ` · ${currentStep.title}` : ''}</p>
      </div>
      <label className="text-[11px] font-medium text-stone-600 dark:text-slate-400">当前任务
        <select aria-label="职业包历史任务" className={controlClass} value={selectedId} onChange={(event) => setSelectedTaskId(event.target.value)}>
          {!tasks.length ? <option value="">暂无历史任务</option> : null}
          {missingRequestedTask ? <option value={selectedTaskId}>指定任务不可用</option> : null}
          {tasks.map((task) => <option key={task.id} value={task.id}>{task.title} · {STATUS_LABELS[task.status]} · {new Date(task.updatedAt).toLocaleString()}</option>)}
        </select>
      </label>
    </header>

    {initialTaskId && !selectedTask ? <p role="alert" className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">指定任务不存在、已不可用或不属于当前职业包；没有自动切换到其他任务。</p> : null}
    {runtimeError ? <p role="alert" className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{runtimeError}</p> : null}
    {hostError ? <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{hostError}</p> : null}
    {draftNotice ? <p role="note" className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{draftNotice}</p> : null}
    {selectedTask?.error ? <p role="alert" className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">当前任务：{selectedTask.error}</p> : null}

    {loadState === 'loading' ? <p role="status" className="rounded-xl border border-stone-200 p-4 text-xs text-stone-500 dark:border-slate-700">正在读取已验证的职业包版本…</p> : null}
    {loadState === 'missing' ? <div role="status" className="rounded-xl border border-dashed border-stone-300 p-5 text-xs text-stone-600 dark:border-slate-700 dark:text-slate-300">
      <h3 className="font-semibold">{selectedTask ? '未找到任务对应的职业包版本' : '未找到可用的职业包'}</h3><p className="mt-1">{selectedTask ? `职业包 ${packId}@${selectedTask.origin?.version ?? '未知版本'} 的原始安装已不可用，未改用活动版本。` : `职业包 ${packId} 没有已安装并验证的活动版本，请先在职业包目录中安装或启用。`}</p>
    </div> : null}
    {loadState === 'incompatible' ? <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      <h3 className="flex items-center gap-2 font-semibold"><FiAlertTriangle />职业包版本不兼容</h3><p className="mt-1">{loadError || '当前职业包声明不受此宿主支持'}。已阻止执行，请安装兼容版本。</p>
    </div> : null}
    {loadState === 'error' ? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
      <h3 className="flex items-center gap-2 font-semibold"><FiAlertTriangle />职业包读取失败</h3><p className="mt-1">{loadError}</p>
    </div> : null}

    {loadState === 'ready' && details && visibleWorkspace ? <>
      <PackTaskTimeline
        nodes={timeline}
        selectedTaskId={selectedId}
        actions={details.manifest.workspace.actions}
        onSelectTask={setSelectedTaskId}
        onNavigateAction={navigateAction}
        onOpenReview={openReview}
      />
      <PackRevisionComparison nodes={timeline} />
      <DeclarativePackWorkspace
      key={`${packId}:${workspaceId ?? ''}:${selectedId || 'new'}:${resultOrigin?.releaseDigest ?? details.origin.releaseDigest}`}
      declaration={visibleWorkspace}
      active={active}
      initialInput={initialInput}
      requestedViewId={requestedViewId}
      running={running}
      operationUnavailableReason={operationUnavailableReason}
      result={selectedTask?.result}
      onAction={runAction}
      onChooseSources={chooseSources}
      onDiscoverWorkbooks={discoverWorkbooks}
      onOpenArtifact={openArtifact}
      draftRestore={draftRestore}
      draftEditVersion={draftEditVersion}
      onDraftChange={changeDraft}
      onDraftClear={clearDraft}
      onViewChange={changeDraftView}
    />
    </> : null}
  </section>;
};

export default ProfessionalPackWorkspaceHost;
