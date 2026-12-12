import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FiAlertTriangle, FiPlay, FiShield } from 'react-icons/fi';
import type { PackUiAction, PackUiControl, PackUiView } from '../packs/types';
import type {
  DeclarativePackWorkspaceProps,
  PackSourcePickerControl,
} from './types';
import { validateWorkspaceDeclaration } from './validateWorkspaceDeclaration';
import type { ProfessionalPackSourceSelection } from '../packs/api';
import { WorkbookDiscoveryPanel } from './WorkbookDiscoveryPanel';
import {
  cloneWorkspaceData,
  cloneWorkspaceInput,
  getWorkspaceValue,
  setWorkspaceValue,
  stringifyWorkspaceValue,
} from './workspaceData';
import {
  actionInputForViews,
  errorText,
  initializeWorkspaceInput,
  isRecord,
  isResultControl,
  restoredDraftInput,
  restoredJsonDrafts,
  textValue,
  viewInputErrors,
  viewOwnsControlPath,
} from './workspaceModel';
import { ControlRenderer, DECLARATIVE_UI } from './DeclarativeControlRenderer';
import { containsResultControl, publicResultData, readResultValue } from './declarativeResultLookup';

const { buttonClass, primaryButtonClass } = DECLARATIVE_UI;

export const DeclarativePackWorkspace: React.FC<DeclarativePackWorkspaceProps> = ({
  declaration,
  active,
  initialInput,
  requestedViewId,
  running = false,
  operationUnavailableReason,
  result,
  onAction,
  onChooseSources,
  onDiscoverWorkbooks,
  onOpenArtifact,
  draftRestore,
  draftEditVersion = 0,
  onDraftChange,
  onDraftClear,
  onViewChange,
}) => {
  const validationErrors = useMemo(() => validateWorkspaceDeclaration(declaration), [declaration]);
  const candidateViews = (declaration as { views?: unknown } | null | undefined)?.views;
  const views: PackUiView[] = Array.isArray(candidateViews) ? candidateViews as PackUiView[] : [];
  const [input, setInput] = useState<Record<string, unknown>>(() => initializeWorkspaceInput(views, initialInput));
  const [selectedViewId, setSelectedViewId] = useState(() => views[0] && typeof views[0].id === 'string' ? views[0].id : '');
  const tabListId = React.useId();
  const tabButtons = useRef<Array<HTMLButtonElement | null>>([]);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [pendingSource, setPendingSource] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [jsonErrors, setJsonErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [formCheck, setFormCheck] = useState<{ errors: string[]; notes: string[] } | null>(null);
  const [jsonDrafts, setJsonDrafts] = useState<Record<string, string>>({});
  const latestDraftRef = useRef({ input, jsonDrafts });
  const dirtyRef = useRef(dirty);
  latestDraftRef.current = { input, jsonDrafts };
  dirtyRef.current = dirty;

  useEffect(() => {
    if (!draftRestore || draftEditVersion > 0) return;
    setInput((current) => restoredDraftInput(current, draftRestore, views));
    setJsonDrafts((current) => restoredJsonDrafts(current, draftRestore, views));
    setDirty((current) => draftRestore.mode === 'view' ? current || draftRestore.restored : draftRestore.restored);
    setFormCheck(null);
  }, [draftRestore, draftEditVersion]);

  useEffect(() => {
    if (dirty) onDraftChange?.(latestDraftRef.current, { flush: false });
  }, [dirty, input, jsonDrafts, onDraftChange]);

  useEffect(() => () => {
    if (dirtyRef.current) onDraftChange?.(latestDraftRef.current, { flush: true });
  }, [onDraftChange]);

  useEffect(() => {
    if (!requestedViewId || !views.some((view) => view.id === requestedViewId)) return;
    setSelectedViewId(requestedViewId);
    setFormCheck(null);
    onViewChange?.(requestedViewId);
  }, [requestedViewId, views, onViewChange]);

  useEffect(() => {
    if (!dirty) {
      setInput(initializeWorkspaceInput(views, initialInput));
      setJsonDrafts({});
    }
  }, [declaration, dirty, initialInput]);

  if (validationErrors.length) {
    return <section role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200" data-testid="pack-workspace-invalid">
      <h3 className="flex items-center gap-2 font-semibold"><FiAlertTriangle />职业包工作区声明无效</h3>
      <p className="mt-1">已阻止渲染未通过安全校验的声明，不会执行任何操作。</p>
      <ul className="mt-2 max-h-48 list-disc space-y-1 overflow-auto pl-5">{validationErrors.map((issue) => <li key={issue}>{issue}</li>)}</ul>
    </section>;
  }

  const currentView = views.find((view) => view.id === selectedViewId) ?? views[0];
  const selectView = (viewId: string): void => {
    setSelectedViewId(viewId);
    setFormCheck(null);
    onViewChange?.(viewId);
  };
  const actions = declaration.actions.filter((action) => action.viewId === currentView.id);
  const discoveryDeclaration = declaration.sourceDiscovery;
  const discoverySourceControl = discoveryDeclaration
    ? views.flatMap((view) => view.controls).find((control): control is PackSourcePickerControl => control.kind === 'source-picker' && control.id === discoveryDeclaration.sourceControlId)
    : undefined;
  const discoveryTarget = discoveryDeclaration
    ? views.flatMap((view) => view.controls).find((control): control is Extract<PackUiControl, { kind: 'array' }> => control.kind === 'array' && control.path === discoveryDeclaration.targetPath)
    : undefined;
  const discoveryKindControl = discoveryTarget?.itemFields.find((control): control is Extract<PackUiControl, { kind: 'select' }> => control.kind === 'select' && control.path === 'kind');
  const discoveryFilesValue = discoverySourceControl ? getWorkspaceValue(input, discoverySourceControl.path) : undefined;
  const discoveryFiles = Array.isArray(discoveryFilesValue)
    ? discoveryFilesValue.filter((file): file is ProfessionalPackSourceSelection['files'][number] => isRecord(file) && typeof file.path === 'string') : [];
  const writeDisabled = !active || running || pendingAction !== null;
  const hasResultControls = containsResultControl(currentView.controls);

  const updateControl = (path: string, value: unknown): void => {
    if (writeDisabled) return;
    let nextInput: Record<string, unknown> | undefined;
    setInput((current) => {
      let next = setWorkspaceValue(current, path, value) as Record<string, unknown>;
      // Replacing a source file through a source-picker clears the stale discovery hash binding;
      // the new file must be re-identified and confirmed before hash binding applies again.
      const recordPath = path.endsWith('.path') ? path.slice(0, path.length - '.path'.length) : '';
      if (recordPath && getWorkspaceValue(current, path) !== value) {
        next = setWorkspaceValue(next, `${recordPath}.discoverySha256`, undefined) as Record<string, unknown>;
        next = setWorkspaceValue(next, `${recordPath}.discoverySize`, undefined) as Record<string, unknown>;
      }
      nextInput = next;
      return next;
    });
    if (nextInput) onDraftChange?.({ ...latestDraftRef.current, input: nextInput }, { flush: false });
    setDirty(true);
    setFormCheck(null);
  };

  const confirmDiscoveredSources = (records: Record<string, unknown>[]): void => {
    if (!discoveryDeclaration || writeDisabled) return;
    let nextInput: Record<string, unknown> | undefined;
    setInput((current) => {
      const next = setWorkspaceValue(current, discoveryDeclaration.targetPath, records) as Record<string, unknown>;
      nextInput = next;
      return next;
    });
    if (nextInput) onDraftChange?.({ ...latestDraftRef.current, input: nextInput }, { flush: false });
    setDirty(true);
    setFormCheck(null);
    setError('');
  };

  const requestSources = async (control: PackSourcePickerControl, current: unknown): Promise<unknown> => {
    if (!active || running || pendingAction !== null || pendingSource !== null || !onChooseSources) return undefined;
    setPendingSource(control.id);
    setError('');
    try {
      const selected = await onChooseSources(control, current, input);
      if (selected === undefined) return undefined;
      const safeSelection = cloneWorkspaceData(selected);
      if (safeSelection === undefined) throw new Error('文件选择结果必须是可序列化的路径或来源记录');
      if (isRecord(safeSelection) && Object.prototype.hasOwnProperty.call(safeSelection, 'selection')) {
        if (Array.isArray(safeSelection.sourceRecords)) {
          setInput((currentInput) => setWorkspaceValue(currentInput, 'sources', safeSelection.sourceRecords) as Record<string, unknown>);
          setDirty(true);
        }
        return safeSelection.selection;
      }
      return safeSelection;
    } catch (reason) {
      setError(`选择文件失败：${errorText(reason)}`);
      return undefined;
    } finally {
      setPendingSource(null);
    }
  };

  const updateJsonDraft = (path: string, text: string): void => {
    if (writeDisabled) return;
    const next = { ...jsonDrafts, [path]: text };
    setJsonDrafts(next);
    onDraftChange?.({ ...latestDraftRef.current, jsonDrafts: next }, { flush: false });
    setDirty(true);
    setFormCheck(null);
  };

  const updateJsonError = (path: string, message: string): void => {
    setJsonErrors((current) => {
      if ((current[path] ?? '') === message) return current;
      const next = { ...current };
      if (message) next[path] = message;
      else delete next[path];
      return next;
    });
  };

  const checkForm = (): void => {
    const jsonMessages = Object.entries(jsonErrors)
      .filter(([path, message]) => viewOwnsControlPath(currentView, path) && message)
      .map(([, message]) => `JSON：${message}`);
    const actionInput = actionInputForViews(views, input);
    const notes: string[] = [];
    for (const control of currentView.controls) {
      if (control.kind === 'source-picker') {
        const value = getWorkspaceValue(actionInput, control.path);
        const count = Array.isArray(value) ? value.length : textValue(value).trim() ? 1 : 0;
        notes.push(`${control.label}：已选择 ${count} 份文件`);
      }
      if (control.kind === 'array' && control.path === 'sources') {
        const value = getWorkspaceValue(actionInput, control.path);
        notes.push(`${control.label}：已配置 ${Array.isArray(value) ? value.length : 0} 条来源映射`);
      }
    }
    setFormCheck({ errors: [...jsonMessages, ...viewInputErrors(currentView, actionInput)], notes });
  };

  const runAction = async (action: PackUiAction): Promise<void> => {
    if (!active || running || pendingAction !== null || pendingSource !== null) return;
    const unavailableReason = operationUnavailableReason?.(action.operation);
    if (unavailableReason) { setError(unavailableReason); return; }
    const jsonError = Object.entries(jsonErrors).find(([path, message]) => viewOwnsControlPath(currentView, path) && message)?.[1];
    if (jsonError) { setError(`请先修正 JSON 输入：${jsonError}`); return; }
    const actionInput = actionInputForViews(views, input, currentView.id);
    const inputErrors = viewInputErrors(currentView, actionInput);
    if (inputErrors.length) {
      const suffix = inputErrors.length > 1 ? ` 等 ${inputErrors.length} 项` : '';
      setError(`请先完善输入：${inputErrors[0]}${suffix}`);
      return;
    }
    if (action.requiresConfirmation && !window.confirm(action.confirmationLabel || `确认执行“${action.label}”？`)) return;
    setPendingAction(action.id);
    setError('');
    setFormCheck(null);
    try {
      onDraftChange?.(latestDraftRef.current, { flush: true });
      await onAction(action.operation, cloneWorkspaceInput(actionInput), action.id);
      onDraftClear?.();
      setDirty(false);
    } catch (reason) {
      setError(`操作失败：${errorText(reason)}`);
    } finally {
      setPendingAction(null);
    }
  };

  return <div className="space-y-4" data-testid="declarative-pack-workspace" data-active={active}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-slate-100"><FiShield className="text-cyan-700 dark:text-cyan-400" />职业任务工作区</h3>
        <details className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
          <summary className="cursor-pointer">版本与技术信息</summary>
          <p className="mt-1">Schema v{declaration.schemaVersion} · 表单、操作与文件选择均由签名声明约束</p>
        </details>
      </div>
      <span className={`rounded-full px-2.5 py-1 text-[10px] ${active ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300'}`}>
        {active ? '可执行新工作' : '历史只读'}
      </span>
    </header>

    {!active ? <p role="note" className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
      当前职业包未激活、已停用或订阅已失效。历史结果和已交付文件仍可查看；编辑、文件选择及新任务已禁用。
    </p> : null}
    {running ? <p role="status" className="rounded-lg bg-cyan-50 p-2 text-xs text-cyan-800 dark:bg-cyan-950/30 dark:text-cyan-200">职业包正在运行，请等待当前任务完成。</p> : null}
    {dirty && result !== undefined ? <p role="note" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">草稿已修改；当前显示的是旧结果，请运行或创建修订后再使用。</p> : null}
    {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}

    {views.length > 1 ? <div className="sticky top-0 z-10 flex flex-wrap gap-2 bg-stone-50 py-2 dark:bg-slate-900" role="tablist" aria-label="职业包工作区视图" aria-orientation="horizontal">
      {views.map((view, index) => <button
        ref={(element) => { tabButtons.current[index] = element; }}
        key={view.id}
        id={`${tabListId}-tab-${view.id}`}
        type="button"
        role="tab"
        aria-selected={currentView.id === view.id}
        aria-controls={`${tabListId}-panel`}
        tabIndex={currentView.id === view.id ? 0 : -1}
        className={`${buttonClass} ${currentView.id === view.id ? 'border-cyan-800 bg-cyan-50 text-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-100' : ''}`}
        onClick={() => selectView(view.id)}
        onKeyDown={(event) => {
          let next = index;
          if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % views.length;
          else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index + views.length - 1) % views.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = views.length - 1;
          else return;
          event.preventDefault();
          selectView(views[next].id);
          tabButtons.current[next]?.focus();
        }}
      >{view.label}</button>)}
    </div> : null}

    <section role="tabpanel" id={`${tabListId}-panel`} aria-labelledby={`${tabListId}-tab-${currentView.id}`} className="space-y-4">
      <div>
        <h4 className="text-sm font-semibold text-stone-800 dark:text-slate-100">{currentView.label}</h4>
        {currentView.description ? <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-stone-500 dark:text-slate-400">{currentView.description}</p> : null}
      </div>
      {!currentView.controls.length ? <p className="rounded-lg border border-dashed border-stone-300 p-4 text-center text-xs text-stone-400 dark:border-slate-700">此视图没有声明控件</p> : null}
      {currentView.controls.map((control) => {
        const resultControl = isResultControl(control);
        const lookup = resultControl ? readResultValue(result, control.path, control.kind === 'artifact-list') : undefined;
        return <ControlRenderer
          key={control.id}
          control={control}
          value={lookup ? (lookup.found ? publicResultData(lookup.value) : undefined) : getWorkspaceValue(input, control.path)}
          disabled={writeDisabled || resultControl}
          choosingSource={pendingSource === control.id}
          sourceCallbackAvailable={Boolean(onChooseSources)}
          absolutePath={control.path}
          onAbsoluteChange={updateControl}
          onChange={(value) => { if (!resultControl) updateControl(control.path, value); }}
          onJsonError={updateJsonError}
          jsonDrafts={jsonDrafts}
          onJsonDraftChange={updateJsonDraft}
          onChooseSources={requestSources}
          onOpenArtifact={onOpenArtifact}
          resultFound={lookup?.found}
        />;
      })}
      {discoveryDeclaration && discoverySourceControl && onDiscoverWorkbooks
        && currentView.controls.some((control) => control.id === discoverySourceControl.id) ? <WorkbookDiscoveryPanel
          sourceControl={discoverySourceControl}
          files={discoveryFiles}
          kindOptions={discoveryKindControl?.options ?? []}
          disabled={writeDisabled || pendingSource !== null}
          onDiscover={onDiscoverWorkbooks}
          onConfirm={confirmDiscoveredSources}
        /> : null}
    </section>

    {formCheck ? <section
      className={`rounded-xl border p-3 text-xs ${formCheck.errors.length ? 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200' : 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-200'}`}
      role={formCheck.errors.length ? 'alert' : 'status'}
      data-testid="pack-form-preflight"
    >
      <h4 className="font-semibold">{formCheck.errors.length ? `表单检查发现 ${formCheck.errors.length} 项待完善` : '表单声明检查通过'}</h4>
      {formCheck.errors.length ? <ul className="mt-2 list-disc space-y-1 pl-5">{formCheck.errors.map((issue) => <li key={issue}>{issue}</li>)}</ul> : null}
      {formCheck.notes.length ? <ul className="mt-2 space-y-1">{formCheck.notes.map((note) => <li key={note}>{note}</li>)}</ul> : null}
      <p className="mt-2">仅检查当前声明、JSON 和来源配置完整性；不代表材料已验真、规则当前有效、业务已完成或可以交付。</p>
    </section> : null}

    {actions.length ? <footer className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t border-stone-200 bg-stone-50 pt-3 pb-2 dark:border-slate-700 dark:bg-slate-900">
      <button type="button" data-form-preflight="true" className={buttonClass} disabled={!active || running || pendingAction !== null || pendingSource !== null} onClick={checkForm}><FiShield />检查表单</button>
      {actions.map((action) => {
        const unavailableReason = operationUnavailableReason?.(action.operation);
        return <button
          key={action.id}
          type="button"
          data-action-id={action.id}
          className={action.operation === 'run' ? primaryButtonClass : buttonClass}
          disabled={!active || running || pendingAction !== null || pendingSource !== null || Boolean(unavailableReason)}
          title={unavailableReason}
          onClick={() => void runAction(action)}
        ><FiPlay />{pendingAction === action.id ? '处理中…' : action.label}</button>;
      })}
    </footer> : null}

    {result !== undefined && !hasResultControls ? <details className="rounded-xl border border-stone-200 bg-stone-50/60 p-3 text-xs dark:border-slate-700 dark:bg-slate-900/40">
      <summary className="cursor-pointer font-medium text-stone-600 dark:text-slate-300">查看历史结果数据</summary>
      <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-white p-3 font-mono text-[11px] leading-5 text-stone-700 dark:bg-slate-950/60 dark:text-slate-300" data-testid="pack-workspace-result">{stringifyWorkspaceValue(publicResultData(result))}</pre>
    </details> : null}
  </div>;
};

export default DeclarativePackWorkspace;
