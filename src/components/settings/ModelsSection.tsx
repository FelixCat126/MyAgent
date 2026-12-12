import { useConnectionStore, resolveModelConnection, modelCapabilitySignature, type ServiceConnection } from '../../store/connectionStore';
import type { ModelDiagnosticReport } from '../../features/connections/api';
import { useSettingStore } from '../../store/settingStore';
/**
 * 模型配置区：模型列表（增删改）+ 编辑表单（基础信息 + 生图工具高级配置）+ 生图模型独立选择。
 *
 * 抽离自 SettingsPanel.tsx（aria-labelledby="settings-models-heading" 的 <section>），
 * 行为与拆分前完全一致。
 *
 * 状态拆分原则：
 *  - store 派生量（models / imageGenModelId 等）→ 本组件自己调 useModelStore
 *  - 折叠态、编辑表单 state（modelBlockExpanded / showForm / editingId / formData）→ 本组件内部 useState
 *  - 表单派生 handler（startAdd / startEdit / handleSave）→ 本组件内部 useCallback
 */

import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { HUB_INPUT as FORM_INPUT_LG, HUB_PRIMARY, HUB_SECONDARY, HUB_CARD, HUB_BADGE, HUB_HINT, HUB_ICON, HUB_LABEL } from '../../features/modelHub/styles';
import {
  FiCpu,
  FiChevronUp,
  FiChevronDown,
  FiSave,
  FiEdit2,
  FiTrash2,
  FiPlus,
  FiWifi,
  FiLoader,
  FiCheck,
  FiX,
  FiType,
} from 'react-icons/fi';
import { useModelStore, modelHasUsableImageGenerator } from '../../store/modelStore';
import { confirmDestructive } from '../../store/confirmStore';
import { showError, showInfo, showSuccess, showWarning } from '../../store/errorStore';
import { ModelConfig } from '../../types';
import {
  CHAT_PROVIDER_PRESETS,
  getChatProviderPreset,
  inferChatProviderFromUrl,
  type ChatProviderId,
} from '../../../electron/shared/chatProviderPresets';
import { buildVendorEntries } from '../ModelSelector';
import {
  IMAGE_PROVIDER_PRESETS,
  getImageProviderPreset,
  getPresetDefaults,
  resolveImageProviderId,
  type ImageProviderId,
} from '../../../electron/shared/imageProviderPresets';
import { resolveChatApiMode } from '../../utils/chatApiMode';
import {
  defaultFormData,
  optionalNonNegative,
  parseEnvMap,
  validateImageGeneratorForm,
  type EditingFormData,
} from './modelFormUtils';
export { defaultFormData, type EditingFormData };

export interface ModelsSectionProps {
  /** 卡片外壳 CSS（父组件常量） */
  cardShell: string;
  embedded?: boolean;
  onOpenConnections?: () => void;
  /** i18n 翻译函数 */
  t: (key: string, params?: Record<string, string | number>) => string;
}

export const ModelsSection: React.FC<ModelsSectionProps> = ({ cardShell, t, embedded = false, onOpenConnections }) => {
  const connections = useConnectionStore(state => state.connections);
  const [diagnostic, setDiagnostic] = useState<ModelDiagnosticReport | null>(null);
  const [diagnosticSignature,setDiagnosticSignature] = useState('');
  const [diagnosing,setDiagnosing] = useState(false);
  const locale = useSettingStore(state => state.locale);
  const label = (zh: string, en: string) => locale === 'zh' ? zh : en;
  // store 派生量本组件自己消费
  const {
    models,
    activeModelId,
    setActiveModel,
    addModel,
    updateModel,
    removeModel,
    imageGenModelId,
    setImageGenModel,
  } = useModelStore();

  // 本组件内部状态：折叠态 + 编辑表单
  const [modelBlockExpanded, setModelBlockExpanded] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [quickRenameId, setQuickRenameId] = useState<string | null>(null);
  const [quickRenameValue, setQuickRenameValue] = useState('');
  const quickRenameCancelRef = useRef(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<EditingFormData>(defaultFormData);
  const [testingConnection, setTestingConnection] = useState(false);
  const lastLinkedService = useRef<ServiceConnection | null>(null);

  /** 生图厂商解析：formData 三要素派生一次，表单内多处提示复用（曾每渲染重复调用 4 次） */
  const resolvedImageProvider = useMemo(
    () =>
      resolveImageProviderId(
        formData.imageGenProvider,
        formData.imageGenEndpoint,
        formData.imageGenHttpFormat
      ),
    [formData.imageGenProvider, formData.imageGenEndpoint, formData.imageGenHttpFormat]
  );
  const resolvedChatApiMode = useMemo(
    () => resolveChatApiMode(formData),
    [formData.apiUrl, formData.chatApiMode, formData.modelName, formData.provider]
  );
  const selectedConnection = connections.find(connection => connection.id === formData.connectionId);
  const isLocalChatConfig = selectedConnection?.isLocal ?? (
    formData.provider === 'ollama' ||
    /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(formData.apiUrl.trim()));
  const missingConnection = Boolean(formData.connectionId && !selectedConnection);
  const imageOnlyCli = formData.isChatModel === false && formData.isImageGenerator && formData.imageGenType === 'cli';
  const canTestRemoteChat = formData.isChatModel !== false && !isLocalChatConfig;

  useEffect(() => {
    if (!showForm) { lastLinkedService.current = null; return; }
    if (selectedConnection) {
      lastLinkedService.current = selectedConnection;
      setFormData(previous => previous.connectionId !== selectedConnection.id ? previous : { ...previous, provider: selectedConnection.provider, apiUrl: selectedConnection.apiUrl, apiKey: selectedConnection.apiKey, chatApiMode: selectedConnection.chatApiMode || 'auto' });
      return;
    }
    const removed = lastLinkedService.current;
    lastLinkedService.current = null;
    if (!removed || removed.id !== formData.connectionId) return;
    // Preserve fresh transport settings after deleting a service in another tab;
    // the user's model/image draft stays intact.
    const saved = models.find(model => model.id === editingId);
    const fallback = saved && saved.connectionId !== removed.id ? resolveModelConnection(saved) : removed;
    setFormData(previous => previous.connectionId !== removed.id ? previous : { ...previous, connectionId: saved?.connectionId !== removed.id ? saved?.connectionId : undefined, provider: fallback.provider, apiUrl: fallback.apiUrl, apiKey: fallback.apiKey || '', chatApiMode: fallback.chatApiMode || 'auto' });
  }, [selectedConnection, formData.connectionId, editingId, models, showForm]);

  /** 厂家预设/连接测试/模型列表（F1-F3） */
  const [chatPresetId, setChatPresetId] = useState<ChatProviderId | ''>('');
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  /** 「获取模型列表」的结果提示（成功拉到则直接填充 datalist，不弹提示） */
  const [fetchMsg, setFetchMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** S3: 发现模型勾选批量添加（挂靠当前选中连接；无连接时用表单独立字段） */
  const [pickedModels, setPickedModels] = useState<Set<string>>(new Set());

  const handleAddPickedModels = useCallback(() => {
    if (pickedModels.size === 0) return;
    const conn = connections.find((c) => c.id === formData.connectionId);
    let added = 0;
    for (const modelId of pickedModels) {
      const dup = models.find((m) =>
        m.connectionId === formData.connectionId &&
        m.modelName.trim().toLowerCase() === modelId.toLowerCase()
      );
      if (dup) continue;
      addModel({
        id: modelId.trim().toLowerCase().replace(/[^a-z0-9.-]+/g, '-').slice(0, 48) || 'model-' + Date.now(),
        name: modelId,
        provider: formData.provider,
        apiUrl: formData.apiUrl,
        apiKey: formData.apiKey,
        modelName: modelId,
        chatApiMode: formData.chatApiMode,
        isLocal: formData.isLocal,
        maxTokens: formData.maxTokens || 4096,
        isChatModel: true,
        ...(formData.connectionId ? { connectionId: formData.connectionId } : {}),
      } as ModelConfig);
      added++;
    }
    void conn;
    setPickedModels(new Set());
    if (added > 0) showInfo('settings.form.modelsAdded', { count: added });
    else showWarning('settings.form.duplicateModel', { name: [...pickedModels][0] ?? '' });
  }, [pickedModels, connections, formData, models, addModel]);


  const handleChatPresetPick = useCallback((id: ChatProviderId | '') => {
    setChatPresetId(id);
    setFetchMsg(null);
    setFetchedModels([]);
    const preset = getChatProviderPreset(id);
    if (!preset) {
      setFormData((prev) => ({ ...prev, apiUrl: '', chatApiMode: 'auto', provider: 'custom' }));
      return;
    }
    setFormData((prev) => ({
      ...prev,
      apiUrl: preset.defaultApiUrl,
      chatApiMode: preset.chatApiMode === 'anthropic' ? 'anthropic' : 'auto',
      provider: preset.id === 'ollama' ? 'ollama' : preset.id === 'anthropic' ? 'claude' : preset.id === 'openai' ? 'openai' : 'custom',
      isLocal: preset.id === 'ollama',
      modelName: prev.modelName || '',
    }));
  }, []);


  const handleFetchModels = useCallback(async () => {
    setFetchingModels(true);
    setFetchMsg(null);
    try {
      const r = await window.electron.chatListModels({ apiUrl: formData.apiUrl, apiKey: formData.apiKey });
      if (r.ok) {
        setFetchedModels(r.models);
        setPickedModels(new Set());
        if (!r.models.length) setFetchMsg({ ok: false, text: label('服务未返回模型列表', 'Service returned no models') });
      } else {
        setFetchMsg({ ok: false, text: r.error });
      }
    } catch (e) {
      setFetchMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setFetchingModels(false);
    }
  }, [formData.apiUrl, formData.apiKey, label]);

  const inferredProvider = inferChatProviderFromUrl(formData.apiUrl);

  const startAdd = useCallback(() => {
    setQuickRenameId(null);
    setEditingId(null);
    setFormData(defaultFormData);
    setShowForm(true);
  }, []);

  const startQuickRename = useCallback((model: ModelConfig) => {
    quickRenameCancelRef.current = false;
    setQuickRenameId(model.id);
    setQuickRenameValue(model.name);
  }, []);

  const commitQuickRename = useCallback((model: ModelConfig) => {
    if (quickRenameCancelRef.current) {
      quickRenameCancelRef.current = false;
      return;
    }
    const nextName = quickRenameValue.trim() || model.modelName.trim() || model.imageGeneratorConfig?.model || 'Image tool';
    if (nextName !== model.name) updateModel(model.id, { name: nextName });
    setQuickRenameId(null);
  }, [quickRenameValue, updateModel]);

  const startEdit = useCallback((raw: ModelConfig) => {
    setQuickRenameId(null);
    const model = resolveModelConnection(raw);
    setEditingId(model.id);
    setFormData({
      name: model.name,
      connectionId: model.connectionId,
      isChatModel: model.isChatModel !== false,
      contextWindowTokens: model.contextWindowTokens,
      contextWindowTokensText: model.contextWindowTokens !== undefined ? String(model.contextWindowTokens) : '',
      imageKeySource: model.imageGeneratorConfig?.apiKeySource ?? (model.imageGeneratorConfig?.apiKey || (model.isChatModel === false && !model.connectionId) ? 'independent' : 'connection'),
      imageQuality: model.imageGeneratorConfig?.quality || 'auto',
      promptLanguage: model.imageGeneratorConfig?.promptLanguage,
      provider: model.provider,
      apiUrl: model.apiUrl,
      apiKey: model.apiKey || '',
      modelName: model.modelName,
      chatApiMode: model.chatApiMode || 'auto',
      isLocal: model.isLocal,
      maxTokens: model.maxTokens,
      maxTokensText: String(model.maxTokens || 4096),
      pricingCurrency: model.pricing?.currency ?? model.budget?.currency ?? 'CNY',
      inputPrice: model.pricing?.inputPerMillion?.toString() ?? '',
      outputPrice: model.pricing?.outputPerMillion?.toString() ?? '',
      perImagePrice: model.pricing?.perImage?.toString() ?? '',
      perVideoPrice: model.pricing?.perVideo?.toString() ?? '',
      monthlyBudget: model.budget?.monthly.toString() ?? '',
      hardBudget: model.budget?.hard ?? false,
      fallbackModelIds: model.fallbackModelIds ?? [],
      isImageGenerator: model.isImageGenerator || false,
      imageGenType: model.imageGeneratorConfig?.type || 'http',
      imageGenCommand: model.imageGeneratorConfig?.command || '',
      imageGenEndpoint: model.imageGeneratorConfig?.endpoint || '',
      imageGenEnv: model.imageGeneratorConfig?.env
        ? Object.entries(model.imageGeneratorConfig.env).map(([k, v]) => `${k}=${v}`).join('\n')
        : '',
      imageGenHttpFormat: model.imageGeneratorConfig?.httpFormat || 'auto',
      imageGenCliArgLines: model.imageGeneratorConfig?.cliArgLines || '',
      imageGenProvider:
        (model.imageGeneratorConfig?.provider as ImageProviderId | undefined) || '',
      imageGenApiKey: model.imageGeneratorConfig?.apiKey || '',
      imageGenModel: model.imageGeneratorConfig?.model || '',
    });
    setShowForm(true);
  }, []);

  const handleSave = useCallback(() => {
    if (formData.isChatModel !== false && (!formData.apiUrl.trim() || !formData.modelName.trim())) {
      showWarning('settings.form.required');
      return;
    }

    /** 重复配置检测：同地址+同模型名（编辑时排除自身） */
    const dup = models.find(m =>
      m.id !== editingId &&
      m.apiUrl.trim().toLowerCase() === formData.apiUrl.trim().toLowerCase() &&
      m.modelName.trim() === formData.modelName.trim() &&
      formData.apiUrl.trim() && formData.modelName.trim()
    );
    if (dup) {
      showWarning('settings.form.duplicateModel', { name: dup.name });
      return;
    }

    const envMap = parseEnvMap(formData.imageGenEnv);
    const imageGenError = validateImageGeneratorForm(formData, envMap);
    if (imageGenError) {
      showError('common.operationFailed', { detail: imageGenError });
      return;
    }

    const resolvedImageApiKey = formData.imageKeySource === 'connection' ? '' : formData.imageGenApiKey.trim();

    /** 显式厂商（非 custom）优先；否则按 Endpoint 推断后写入，便于列表展示与老逻辑兼容 */
    const resolvedImageProvider =
      formData.imageGenProvider && formData.imageGenProvider !== 'custom'
        ? formData.imageGenProvider
        : resolveImageProviderId(
            formData.imageGenProvider,
            formData.imageGenEndpoint,
            formData.imageGenHttpFormat
          );

    const parsedMaxTokens = (() => {
      const rawText = (formData.maxTokensText ?? String(formData.maxTokens || '')).trim();
      const num = Number.parseInt(rawText, 10);
      return Number.isFinite(num) && num >= 1 ? num : 4096;
    })();
    const parsedContextWindowTokens = (() => {
      const rawText = (formData.contextWindowTokensText ?? (formData.contextWindowTokens !== undefined ? String(formData.contextWindowTokens) : '')).trim();
      if (!rawText) return undefined;
      const num = Number.parseInt(rawText, 10);
      return Number.isFinite(num) && num > 0 ? Math.max(1024, num) : undefined;
    })();

    const payload: ModelConfig = {
      ...(editingId ? models.find(m => m.id === editingId) : {}),
      id: editingId || crypto.randomUUID(),
      name: formData.name.trim() || formData.modelName.trim() || formData.imageGenModel.trim() || 'Image tool',
      isChatModel: formData.isChatModel !== false,
      contextWindowTokens: parsedContextWindowTokens,
      connectionId: formData.connectionId,
      provider: formData.provider,
      apiUrl: formData.apiUrl,
      apiKey: formData.apiKey,
      modelName: formData.modelName,
      chatApiMode: formData.chatApiMode,
      isLocal: imageOnlyCli || isLocalChatConfig,
      maxTokens: parsedMaxTokens,
      pricing: [formData.inputPrice, formData.outputPrice, formData.perImagePrice, formData.perVideoPrice].some(value => value.trim()) ? {
        currency: formData.pricingCurrency,
        inputPerMillion: optionalNonNegative(formData.inputPrice),
        outputPerMillion: optionalNonNegative(formData.outputPrice),
        perImage: optionalNonNegative(formData.perImagePrice),
        perVideo: optionalNonNegative(formData.perVideoPrice),
      } : undefined,
      budget: optionalNonNegative(formData.monthlyBudget) ? {
        monthly: optionalNonNegative(formData.monthlyBudget)!,
        hard: formData.hardBudget,
        currency: formData.pricingCurrency,
      } : undefined,
      fallbackModelIds: formData.fallbackModelIds.filter(id => id !== editingId),
      isImageGenerator: formData.isImageGenerator,
      imageGeneratorConfig: undefined,
      ...(formData.isImageGenerator
        ? {
            imageGeneratorConfig: {
              ...(editingId ? models.find(m => m.id === editingId)?.imageGeneratorConfig : {}),
              promptLanguage: formData.promptLanguage,
              type: formData.imageGenType as 'cli' | 'http',
              apiKeySource: formData.imageKeySource,
              quality: formData.imageQuality,
              ...(resolvedImageProvider ? { provider: resolvedImageProvider } : {}),
              apiKey: resolvedImageApiKey || undefined,
              model: formData.imageGenModel.trim() || undefined,
              command: formData.imageGenCommand,
              endpoint: formData.imageGenEndpoint,
              env: envMap,
              ...(formData.imageGenType === 'http'
                ? { httpFormat: formData.imageGenHttpFormat }
                : {}),
              ...(formData.imageGenType === 'cli'
                ? { cliArgLines: formData.imageGenCliArgLines.trim() ? formData.imageGenCliArgLines : undefined }
                : {}),
            },
          }
        : {}),
    };

    if (diagnostic && diagnosticSignature === modelCapabilitySignature(payload)) {
      payload.capabilities = {...(payload.capabilities?.signature===diagnosticSignature?payload.capabilities:{}),checkedAt:diagnostic.checkedAt,signature:diagnosticSignature};
      for (const check of diagnostic.checks) if(check.status !== 'unverified') payload.capabilities[check.kind]=check.status;
    }
    if (editingId) {
      updateModel(editingId, payload);
    } else {
      addModel(payload);
    }

    setShowForm(false);
    setEditingId(null);
    setFormData(defaultFormData);
  }, [editingId, formData, models, addModel, updateModel, diagnostic, diagnosticSignature, imageOnlyCli, isLocalChatConfig]);

  const handleTestConnection = useCallback(async () => {
    if (!formData.apiUrl.trim() || !formData.modelName.trim()) {
      showWarning('settings.form.required');
      return;
    }
    setTestingConnection(true);
    try {
      const testModel: ModelConfig = {
        id: editingId || 'connection-test',
        name: formData.name.trim() || formData.modelName.trim(),
        provider: formData.provider,
        apiUrl: formData.apiUrl.trim(),
        apiKey: formData.apiKey.trim(),
        modelName: formData.modelName.trim(),
        chatApiMode: formData.chatApiMode,
        isLocal: false,
        maxTokens: 32,
        isChatModel: true,
      };
      await window.electron.callModel(
        [
          {
            id: `connection-test-${Date.now()}`,
            role: 'user',
            content: 'Reply with OK.',
            timestamp: Date.now(),
            model: testModel.modelName,
          },
        ],
        testModel,
        { locale: locale === 'en' ? 'en' : 'zh', connectionTest: true }
      );
      showSuccess('settings.form.connectionTestSuccess', { model: testModel.modelName });
    } catch (error) {
      showError('settings.form.connectionTestFailed', {
        detail: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setTestingConnection(false);
    }
  }, [editingId, formData, locale]);

  const handleDiagnostics = async (vision = false) => {
    const config:ModelConfig={id:editingId||'diagnostic',name:formData.name,modelName:formData.modelName,provider:formData.provider,apiUrl:formData.apiUrl,apiKey:formData.apiKey,chatApiMode:formData.chatApiMode,connectionId:formData.connectionId,isLocal:isLocalChatConfig,maxTokens:formData.maxTokens};
    const resolved=resolveModelConnection(config); const signature=modelCapabilitySignature(resolved);
    setDiagnosing(true);setDiagnostic(null);
    try { const report=await window.electron.diagnoseModel(resolved,vision?['vision']:['chat','history','stream','tools']);setDiagnostic(report);setDiagnosticSignature(signature); }
    catch(error){showError('common.operationFailed',{detail:error instanceof Error?error.message:String(error)});}finally{setDiagnosing(false);}
  };

  return (
    <section className={`${cardShell} shrink-0`} aria-labelledby="settings-models-heading">
      {!embedded && <div className="flex items-center justify-between gap-2 border-b border-stone-300/38 px-3 py-2.5 dark:border-white/10">
        <div className="flex min-w-0 items-center gap-2">
          <FiCpu className="shrink-0 text-primary-600 dark:text-primary-400" size={16} aria-hidden />
          <h2 id="settings-models-heading" className="text-sm font-semibold text-stone-800 dark:text-white">
            {t('settings.modelConfig')}
          </h2>
        </div>
        <button
          type="button"
          aria-expanded={modelBlockExpanded}
          aria-controls="settings-models-panel"
          aria-label={modelBlockExpanded ? t('settings.aria.collapseModel') : t('settings.aria.expandModel')}
          title={modelBlockExpanded ? t('settings.action.collapse') : t('settings.action.expand')}
          onClick={() => setModelBlockExpanded((v) => !v)}
          className="rounded-lg p-1.5 text-stone-500 dark:text-slate-400 transition-colors hover:bg-stone-200/65 hover:text-stone-800 dark:text-slate-100 dark:hover:bg-white/10 dark:hover:text-white"
        >
          {modelBlockExpanded ? <FiChevronUp size={18} /> : <FiChevronDown size={18} />}
        </button>
      </div>}
      {embedded && <div className="mb-4 flex items-center justify-between gap-3"><div className="min-w-0"><h3 id="settings-models-heading" className="text-sm font-semibold text-stone-800 dark:text-white">{showForm ? editingId ? t('settings.form.editTitle') : t('settings.form.addTitle') : label('对话与图片', 'Chat & images')}</h3><p className={`${HUB_HINT} mt-1`}>{label('对话模型与生图工具可独立选择。', 'Select chat models and image tools independently.')}</p></div>{!showForm && <button className={HUB_PRIMARY} onClick={startAdd}><FiPlus size={14} />{t('settings.list.add')}</button>}</div>}

      {(embedded || modelBlockExpanded) && (
        <div id="settings-models-panel" className="min-h-0">
          {showForm ? (
            <div className={`${HUB_CARD} space-y-4 text-stone-700 dark:text-slate-200`}>
              {!embedded && <h3 className="text-sm font-bold text-stone-800 dark:text-white">
                {editingId ? t('settings.form.editTitle') : t('settings.form.addTitle')}
              </h3>}

              <label className={HUB_LABEL}>
                <span>{label('显示名称（留空自动命名）', 'Display name (optional)')}</span>
                <input aria-label={label('显示名称（留空自动命名）', 'Display name (optional)')} className={FORM_INPUT_LG} value={formData.name} placeholder="My GPT-4" onChange={e => setFormData({...formData, name:e.target.value})}/>
              </label>
              <label className={HUB_LABEL}>
                <span>{label('用途', 'Use for')}</span>
                <select aria-label={label('用途', 'Use for')} className={FORM_INPUT_LG} value={formData.isChatModel === false ? 'image' : formData.isImageGenerator ? 'both' : 'chat'} onChange={e => setFormData({ ...formData, isChatModel: e.target.value !== 'image', isImageGenerator: e.target.value !== 'chat' })}>
                  <option value="chat">{label('对话', 'Chat')}</option><option value="image">{label('生成图片', 'Images')}</option><option value="both">{label('对话和图片', 'Chat and images')}</option>
                </select>
              </label>
              {!imageOnlyCli && <div className="space-y-2">
                <label className={HUB_LABEL}><span>{label('服务连接', 'Service connection')}</span><select className={FORM_INPUT_LG} value={formData.connectionId || ''} onChange={e => { const connection = connections.find(c => c.id === e.target.value); setDiagnostic(null); setFormData({ ...formData, connectionId: connection?.id, ...(connection ? { provider: connection.provider, apiUrl: connection.apiUrl, apiKey: connection.apiKey, chatApiMode: connection.chatApiMode || 'auto' } : {}) }); }}><option value="">{label('独立配置（兼容原有配置）', 'Independent settings')}</option>{missingConnection && <option value={formData.connectionId}>{label('原服务连接已移除', 'Original service is unavailable')}</option>}{connections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                {selectedConnection && <div className="flex items-start gap-2 rounded-lg bg-stone-100 p-2.5 dark:bg-slate-950/60"><div className="min-w-0 flex-1"><p className={`${HUB_HINT} break-all`}>{selectedConnection.apiUrl}</p><p className={`${HUB_HINT} mt-1`}>{selectedConnection.chatApiMode === 'anthropic' ? 'Anthropic Messages · A' : selectedConnection.chatApiMode === 'openai' ? 'OpenAI Chat Completions · O' : label('自动识别协议', 'Automatic protocol')}</p></div>{onOpenConnections && <button type="button" className={`${HUB_SECONDARY} shrink-0 !min-h-8 !px-2 !py-1`} onClick={onOpenConnections}>{label('管理服务', 'Manage service')}</button>}</div>}
                {missingConnection && <p role="status" className="text-xs leading-5 text-amber-700 dark:text-amber-300">{label('原服务连接已移除，可编辑保留的独立配置。选择“独立配置”后保存即可解除旧关联。', 'The service was removed. Edit the retained settings, or choose Independent settings and save to detach.')}</p>}
              </div>}
              {formData.isChatModel !== false && <div className="space-y-3">
                {!selectedConnection && <>
                <label className={HUB_LABEL}><span>{t('settings.form.chatPreset.pick')}</span>
                  <select className={FORM_INPUT_LG} value={chatPresetId} onChange={e => handleChatPresetPick(e.target.value as ChatProviderId || '')}>
                    <option value="">{t('settings.form.chatPreset.pickPh')}</option>
                    {CHAT_PROVIDER_PRESETS.map(p => <option key={p.id} value={p.id}>{t(p.labelKey)}</option>)}
                  </select>
                </label>
                {chatPresetId && <p role="status" className={HUB_HINT}>{t(getChatProviderPreset(chatPresetId)!.descKey)}</p>}
                <label className={HUB_LABEL}><span>{t('settings.form.provider')}</span>
                  <select className={FORM_INPUT_LG} value={formData.provider} onChange={e => {
                    const provider = e.target.value as ModelConfig['provider'];
                    setFormData({ ...formData, provider, chatApiMode: 'auto', apiKey: '', apiUrl: provider === 'ollama' ? 'http://127.0.0.1:11434' : provider === 'claude' ? 'https://api.anthropic.com' : provider === 'openai' ? 'https://api.openai.com/v1' : '' });
                  }}>
                    <option value="openai">OpenAI</option><option value="claude">Claude / Anthropic</option><option value="ollama">Ollama</option><option value="custom">{t('settings.provider.compatible')}</option>
                  </select>
                </label>
                <label className={HUB_LABEL}><span>{t('settings.form.apiUrl')}</span><input className={FORM_INPUT_LG} value={formData.apiUrl} placeholder="https://api.openai.com/v1" onChange={e => setFormData({...formData, apiUrl:e.target.value})}/></label>
                {inferredProvider && !selectedConnection && <p role="status" className={HUB_HINT}>{t('settings.form.chatPreset.inferred', { name: t(inferredProvider.labelKey) })}</p>}
                <label className={HUB_LABEL}><span>{t('settings.form.apiKey')}</span><input type="password" autoComplete="off" className={FORM_INPUT_LG} value={formData.apiKey} onChange={e => setFormData({...formData, apiKey:e.target.value})}/></label>
                </>}
                <label className={HUB_LABEL}><span>{t('settings.form.modelName')}</span>
                  <input className={FORM_INPUT_LG} value={formData.modelName} list="fetched-chat-models" placeholder={label('服务提供的模型名称', 'Model ID from your provider')} onChange={e => setFormData({...formData, modelName:e.target.value})}/>
                  <datalist id="fetched-chat-models">
                    {(fetchedModels.length ? fetchedModels : (chatPresetId && getChatProviderPreset(chatPresetId) && getChatProviderPreset(chatPresetId)!.suggestedModel ? [getChatProviderPreset(chatPresetId)!.suggestedModel] : [])).map(m => <option key={m} value={m} />)}
                  </datalist>
                </label>
                {!selectedConnection && <div className="flex items-center gap-2">
                  <button type="button" className={HUB_SECONDARY} disabled={fetchingModels || !formData.apiUrl.trim()} onClick={() => void handleFetchModels()}>
                    {fetchingModels ? t('settings.form.chatTest.fetching') : t('settings.form.chatTest.fetchModels')}
                  </button>
                  {fetchMsg && <span role="status" className={"min-w-0 flex-1 truncate text-xs " + (fetchMsg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400")}>{fetchMsg.text}</span>}
                </div>}
                {fetchedModels.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-stone-300/40 p-2 dark:border-white/10">
                    <p className={HUB_HINT}>{t('settings.form.pickModelsHint', { total: fetchedModels.length })}</p>
                    <div className="max-h-40 overflow-y-auto space-y-0.5">
                      {fetchedModels.map((mid) => (
                        <label key={mid} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs text-stone-700 dark:text-slate-200 hover:bg-stone-100 dark:text-slate-200 dark:hover:bg-slate-800">
                          <input
                            type="checkbox"
                            checked={pickedModels.has(mid)}
                            onChange={(e) => setPickedModels((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(mid); else next.delete(mid);
                              return next;
                            })}
                          />
                          <span className="min-w-0 truncate">{mid}</span>
                          {models.some((m) => m.connectionId === formData.connectionId && m.modelName === mid) && (
                            <span className="ml-auto shrink-0 text-[9px] text-stone-400 dark:text-slate-500">{t('settings.form.alreadyAdded')}</span>
                          )}
                        </label>
                      ))}
                    </div>
                    <button type="button" className={HUB_PRIMARY} disabled={pickedModels.size === 0} onClick={handleAddPickedModels}>
                      {t('settings.form.addPickedModels', { count: pickedModels.size })}
                    </button>
                  </div>
                )}
              </div>}
              {formData.isImageGenerator && <div className="space-y-3 rounded-lg border border-stone-300/40 p-3 dark:border-white/10">
                <label className={HUB_LABEL}><span>{label('图片服务', 'Image service')}</span>
                  <select className={FORM_INPUT_LG} value={formData.imageGenType === 'cli' ? 'cli' : formData.imageGenProvider} onChange={e => {
                    if (e.target.value === 'cli') { setFormData({...formData, imageGenType:'cli'}); return; }
                    const id = e.target.value as ImageProviderId;
                    const defaults = getPresetDefaults(id);
                    setFormData({...formData, imageGenType:'http', imageGenProvider:id, imageGenEndpoint:defaults.endpoint || '', imageGenModel:defaults.model || '', imageGenHttpFormat:defaults.httpFormat || 'auto', imageGenApiKey:'', imageKeySource:'independent'});
                  }}>
                    <option value="">{label('自动识别地址', 'Detect from URL')}</option>
                    {IMAGE_PROVIDER_PRESETS.map(p => <option key={p.id} value={p.id}>{t(p.labelKey)}</option>)}
                    <option value="cli">{label('本地脚本（CLI）', 'Local script (CLI)')}</option>
                  </select>
                </label>
                {formData.imageGenType === 'http' ? <>
                  <label className={HUB_LABEL}><span>{t('settings.form.httpEndpoint')}</span><input className={FORM_INPUT_LG} value={formData.imageGenEndpoint} placeholder="https://…/images/generations" onChange={e => setFormData({...formData, imageGenEndpoint:e.target.value, imageGenProvider:'', imageGenHttpFormat:'auto'})}/></label>
                  <label className={HUB_LABEL}><span>{t('settings.form.imageModel')}</span><input className={FORM_INPUT_LG} value={formData.imageGenModel} placeholder={getImageProviderPreset(resolvedImageProvider || undefined)?.defaultModel || label('模型名称', 'Model ID')} onChange={e => setFormData({...formData, imageGenModel:e.target.value})}/></label>
                  {(formData.isChatModel !== false || formData.connectionId) && <label className="flex gap-2 text-xs"><input type="checkbox" checked={formData.imageKeySource === 'connection'} onChange={e => setFormData({...formData, imageKeySource:e.target.checked ? 'connection' : 'independent'})}/>{selectedConnection ? label('使用所选服务的密钥', 'Use the selected service key') : label('使用上面的对话密钥', 'Use the chat API key above')}</label>}
                  {formData.imageKeySource !== 'connection' && <label className={HUB_LABEL}><span>{t('settings.form.imageApiKey')}</span><input type="password" autoComplete="off" className={FORM_INPUT_LG} value={formData.imageGenApiKey} onChange={e => setFormData({...formData, imageGenApiKey:e.target.value, imageKeySource:'independent'})}/></label>}
                </> : <label className={HUB_LABEL}><span>{t('settings.form.cliCommand')}</span><input className={FORM_INPUT_LG} value={formData.imageGenCommand} onChange={e => setFormData({...formData, imageGenCommand:e.target.value})}/></label>}
              </div>}
              <details className="rounded-lg border border-stone-300/40 p-3 dark:border-white/10">
                <summary className="cursor-pointer text-xs font-medium text-stone-700 dark:text-slate-300">{label('高级设置（可选）', 'Advanced settings (optional)')}</summary>
                <div className="mt-3 space-y-3">
                  {formData.isChatModel !== false && <>
                    {!selectedConnection && <label className={HUB_LABEL}>
                      <span>{t('settings.form.chatApiMode')}</span>
                      <select aria-label={t('settings.form.chatApiMode')} className={FORM_INPUT_LG} value={formData.chatApiMode} onChange={e => setFormData({...formData, chatApiMode:e.target.value as EditingFormData['chatApiMode']})}>
                        <option value="auto">{t('settings.form.chatApiMode.auto')}</option>
                        <option value="anthropic">{t('settings.form.chatApiMode.anthropic')}</option>
                        <option value="openai">{t('settings.form.chatApiMode.openai')}</option>
                      </select>
                      <span className="block leading-relaxed text-stone-500 dark:text-slate-400">
                        {formData.chatApiMode === 'auto'
                          ? t('settings.form.chatApiModeDetected', { mode: resolvedChatApiMode === 'anthropic' ? 'Anthropic Messages (A)' : 'OpenAI Chat Completions (O)' })
                          : t('settings.form.chatApiModeHint')}
                      </span>
                    </label>}
                    <label className={HUB_LABEL}>
                      <span>{label('最大输出长度（token）', 'Maximum output tokens')}</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        className={FORM_INPUT_LG}
                        value={formData.maxTokensText ?? String(formData.maxTokens)}
                        onChange={e => {
                          const digits = e.target.value.replace(/[^\d]/g, '');
                          const parsed = Number.parseInt(digits, 10);
                          setFormData({
                            ...formData,
                            maxTokensText: digits,
                            maxTokens: Number.isFinite(parsed) && parsed >= 1 ? parsed : formData.maxTokens,
                          });
                        }}
                        onBlur={() => {
                          const parsed = Number.parseInt((formData.maxTokensText ?? '').trim(), 10);
                          const normalized = Number.isFinite(parsed) && parsed >= 1 ? parsed : 4096;
                          setFormData(prev => ({ ...prev, maxTokens: normalized, maxTokensText: String(normalized) }));
                        }}
                      />
                    </label>
                    <label className={HUB_LABEL}>
                      <span>{label('上下文容量（token，留空自动识别）', 'Context tokens (blank: auto detect)')}</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder={label('例如 128000', 'e.g. 128000')}
                        className={FORM_INPUT_LG}
                        value={formData.contextWindowTokensText ?? (formData.contextWindowTokens !== undefined ? String(formData.contextWindowTokens) : '')}
                        onChange={e => {
                          const digits = e.target.value.replace(/[^\d]/g, '');
                          const parsed = Number.parseInt(digits, 10);
                          setFormData({
                            ...formData,
                            contextWindowTokensText: digits,
                            contextWindowTokens: digits && Number.isFinite(parsed) ? parsed : undefined,
                          });
                        }}
                        onBlur={() => {
                          const raw = (formData.contextWindowTokensText ?? '').trim();
                          if (!raw) {
                            setFormData(prev => ({ ...prev, contextWindowTokens: undefined, contextWindowTokensText: '' }));
                            return;
                          }
                          const parsed = Number.parseInt(raw, 10);
                          const normalized = Number.isFinite(parsed) && parsed > 0 ? Math.max(1024, parsed) : undefined;
                          setFormData(prev => ({
                            ...prev,
                            contextWindowTokens: normalized,
                            contextWindowTokensText: normalized !== undefined ? String(normalized) : '',
                          }));
                        }}
                      />
                    </label>
                    <details className="rounded-lg border border-stone-200 p-3 dark:border-slate-700">
                      <summary className="cursor-pointer text-xs font-medium text-stone-700 dark:text-slate-300">{label('价格、预算与安全降级', 'Pricing, budget & safe fallback')}</summary>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className={HUB_LABEL}><span>{label('币种', 'Currency')}</span><select className={FORM_INPUT_LG} value={formData.pricingCurrency} onChange={e => setFormData({...formData, pricingCurrency:e.target.value})}>{['CNY','USD','EUR','JPY'].map(currency => <option key={currency}>{currency}</option>)}</select></label>
                        <label className={HUB_LABEL}><span>{label('月度预算（留空不限）', 'Monthly budget (blank: unlimited)')}</span><input aria-label={label('月度预算', 'Monthly budget')} type="number" min="0" step="0.01" className={FORM_INPUT_LG} value={formData.monthlyBudget} onChange={e => setFormData({...formData, monthlyBudget:e.target.value})}/></label>
                        <label className={HUB_LABEL}><span>{label('输入价格 / 百万 token', 'Input price / million tokens')}</span><input type="number" min="0" step="any" className={FORM_INPUT_LG} value={formData.inputPrice} onChange={e => setFormData({...formData, inputPrice:e.target.value})}/></label>
                        <label className={HUB_LABEL}><span>{label('输出价格 / 百万 token', 'Output price / million tokens')}</span><input type="number" min="0" step="any" className={FORM_INPUT_LG} value={formData.outputPrice} onChange={e => setFormData({...formData, outputPrice:e.target.value})}/></label>
                        {formData.isImageGenerator ? <label className={HUB_LABEL}><span>{label('每张图片估算价格', 'Estimated price per image')}</span><input type="number" min="0" step="any" className={FORM_INPUT_LG} value={formData.perImagePrice} onChange={e => setFormData({...formData, perImagePrice:e.target.value})}/></label> : null}
                      </div>
                      <label className="mt-3 flex items-center gap-2 text-xs text-stone-600 dark:text-slate-300"><input type="checkbox" checked={formData.hardBudget} onChange={e => setFormData({...formData, hardBudget:e.target.checked})}/>{label('达到月度估算预算后停止提交（硬预算）', 'Stop submissions at the estimated monthly budget (hard limit)')}</label>
                      <p className="mt-2 text-[11px] leading-relaxed text-stone-500 dark:text-slate-400">{label('费用仅为估算。硬预算下，未配置价格的远端模型不会按零成本放行。', 'Costs are estimates. Remote models without pricing are not treated as free under a hard budget.')}</p>
                      <div className="mt-3">
                        <p className="text-xs font-medium">{label('备用模型（按勾选顺序尝试）', 'Fallback models (try in selection order)')}</p>
                        <div className="mt-2 max-h-36 space-y-1 overflow-auto rounded-lg border border-stone-200 p-2 dark:border-slate-700">
                          {models.filter(model => model.id !== editingId && model.isChatModel !== false).map(model => <label key={model.id} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={formData.fallbackModelIds.includes(model.id)} onChange={e => setFormData({...formData, fallbackModelIds:e.target.checked ? [...formData.fallbackModelIds, model.id] : formData.fallbackModelIds.filter(id => id !== model.id)})}/><span className="truncate">{model.name}</span></label>)}
                        </div>
                        {formData.fallbackModelIds.length ? <p className="mt-1 break-words text-[11px] text-stone-500 dark:text-slate-400">{formData.fallbackModelIds.map((id, index) => `${index + 1}. ${models.find(model => model.id === id)?.name ?? id}`).join(' → ')}</p> : null}
                        <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">{label('仅在尚未输出任何内容且遇到限流、明确网关故障或无法连接时切换；认证、参数、超时和已输出断流不自动重发。', 'Fallback only before any output for rate limits, explicit gateway failures or unreachable services; never for auth, parameters, timeouts or interrupted output.')}</p>
                      </div>
                    </details>
                  </>}
                  {formData.isImageGenerator && <>
                    {formData.imageGenType === 'cli' && <label className={HUB_LABEL}><span>{label('脚本提示词语言', 'Script prompt language')}</span><select className={FORM_INPUT_LG} value={formData.promptLanguage || ''} onChange={e => setFormData({...formData, promptLanguage:(e.target.value || undefined) as EditingFormData['promptLanguage']})}><option value="">{label('自动识别 SD 脚本', 'Detect SD scripts')}</option><option value="auto">{label('保留原始语言', 'Keep original language')}</option><option value="en">{label('转换为英文', 'Translate to English')}</option></select></label>}
                    {formData.imageGenType === 'http' ? <label className={HUB_LABEL}><span>{t('settings.form.responseFormat')}</span><select className={FORM_INPUT_LG} value={formData.imageGenHttpFormat} onChange={e => setFormData({...formData, imageGenHttpFormat:e.target.value as EditingFormData['imageGenHttpFormat']})}>{['auto','sdwebui','ollama','openai_images','raw'].map(value => <option key={value} value={value}>{value}</option>)}</select></label> : <label className={HUB_LABEL}><span>{t('settings.form.cliArgs')}</span><textarea rows={4} className={FORM_INPUT_LG} value={formData.imageGenCliArgLines} onChange={e => setFormData({...formData, imageGenCliArgLines:e.target.value})}/><span className="text-stone-500 dark:text-slate-400">{label('每行一个参数；留空时脚本通过 MYAGENT_PROMPT 和 MYAGENT_OUTPUT_PATH 环境变量读写。', 'One argument per line; scripts may instead use MYAGENT_PROMPT and MYAGENT_OUTPUT_PATH.')}</span></label>}
                    {resolvedImageProvider === 'openai-images' && <label className={HUB_LABEL}><span>{label('画质', 'Quality')}</span><select className={FORM_INPUT_LG} value={formData.imageQuality} onChange={e => setFormData({...formData, imageQuality:e.target.value as EditingFormData['imageQuality']})}>{['auto','low','medium','high'].map(value => <option key={value}>{value}</option>)}</select></label>}
                    <label className={HUB_LABEL}><span>{label('自定义环境变量 / 请求头', 'Custom environment / headers')}</span><textarea rows={4} className={FORM_INPUT_LG} value={formData.imageGenEnv} onChange={e => setFormData({...formData, imageGenEnv:e.target.value})}/></label>
                  </>}
                </div>
              </details>

              {formData.isChatModel !== false && <div className="space-y-2 rounded-xl border border-stone-300 p-3 dark:border-slate-700"><p className="text-xs text-stone-500 dark:text-slate-400">{label('连接成功只代表一次简单请求。完整诊断会分别检查多轮历史、流式结束和原生工具；图片理解单独测试。','A simple request cannot verify the full chat path. Diagnose history, stream completion and native tools separately.')}</p><div className="flex gap-2"><button type="button" disabled={diagnosing||!formData.modelName} className="rounded-lg bg-primary-500/10 px-3 py-2 text-xs text-primary-600 disabled:opacity-40" onClick={()=>void handleDiagnostics()}>{diagnosing?label('诊断中…','Diagnosing…'):label('诊断对话链路','Diagnose chat')}</button><button type="button" disabled={diagnosing||!formData.modelName} className="rounded-lg px-3 py-2 text-xs disabled:opacity-40" onClick={()=>void handleDiagnostics(true)}>{label('测试图片理解','Test vision')}</button></div>{diagnostic&&diagnostic.checks.map(check=><div key={check.kind} className="text-xs"><span className={check.status==='verified'?'text-emerald-600':'text-amber-600'}>{check.kind}: {check.status==='verified'?label('通过','Passed'):label('未通过','Failed')}</span>{check.detail&&<p className="mt-1 break-words text-stone-500 dark:text-slate-400">{check.detail}</p>}</div>)}</div>}
              <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-stone-200 bg-stone-50 py-3 dark:border-slate-700 dark:bg-slate-900">
                {canTestRemoteChat && (
                  <button
                    type="button"
                    onClick={() => void handleTestConnection()}
                    disabled={testingConnection || !formData.apiUrl.trim() || !formData.modelName.trim()}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-primary-500/35 bg-primary-50 px-4 py-2 text-primary-700 transition-colors hover:bg-primary-100 disabled:cursor-not-allowed disabled:opacity-55 dark:bg-primary-500/10 dark:text-primary-300 dark:hover:bg-primary-500/15"
                  >
                    {testingConnection ? <FiLoader className="animate-spin" size={14} /> : <FiWifi size={14} />}
                    <span className="text-xs font-medium">
                      {t(testingConnection ? 'settings.form.testingConnection' : 'settings.form.testConnection')}
                    </span>
                  </button>
                )}
                <button
                  onClick={handleSave}
                  className={`${HUB_PRIMARY} flex-1`}
                >
                  <FiSave size={14} />
                  <span className="text-xs font-medium">{t('settings.form.save')}</span>
                </button>
                <button
                  onClick={() => {
                    setShowForm(false);
                    setEditingId(null);
                    setFormData(defaultFormData);
                  }}
                  className={HUB_SECONDARY}
                >
                  {t('settings.form.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                {models.filter(model => model.isChatModel !== false || model.isImageGenerator).length === 0 ? (
                  <div className={`${HUB_CARD} py-7 text-center text-xs text-stone-500 dark:text-slate-400`}>
                    {t('settings.list.empty')}
                  </div>
                ) : (
                  models.filter(model => model.isChatModel !== false || model.isImageGenerator).map((model) => (
                    <div
                      key={model.id}
                      className={`${HUB_CARD} flex flex-wrap items-start gap-2`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {quickRenameId === model.id ? (
                            <div className="flex min-w-0 flex-1 items-center gap-1">
                              <input
                                autoFocus
                                aria-label={`${label('快速重命名', 'Quick rename')} ${model.name}`}
                                className="h-7 min-w-0 flex-1 rounded-md border border-primary-400 bg-white px-2 text-xs text-stone-800 outline-none focus:ring-2 focus:ring-primary-500/30 dark:bg-slate-950 dark:text-slate-100"
                                value={quickRenameValue}
                                onChange={(event) => setQuickRenameValue(event.target.value)}
                                onBlur={() => commitQuickRename(model)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') {
                                    event.preventDefault();
                                    commitQuickRename(model);
                                  } else if (event.key === 'Escape') {
                                    event.preventDefault();
                                    quickRenameCancelRef.current = true;
                                    setQuickRenameId(null);
                                  }
                                }}
                              />
                              <button type="button" className={`${HUB_ICON} !h-7 !w-7 text-emerald-600`} title={label('保存名称', 'Save name')} aria-label={label('保存名称', 'Save name')} onMouseDown={(event) => event.preventDefault()} onClick={() => commitQuickRename(model)}><FiCheck size={12} /></button>
                              <button type="button" className={`${HUB_ICON} !h-7 !w-7`} title={label('取消重命名', 'Cancel rename')} aria-label={label('取消重命名', 'Cancel rename')} onMouseDown={(event) => event.preventDefault()} onClick={() => { quickRenameCancelRef.current = true; setQuickRenameId(null); }}><FiX size={12} /></button>
                            </div>
                          ) : (
                            <>
                              <button type="button" className="max-w-full truncate rounded px-0.5 text-left text-xs font-semibold text-stone-800 hover:text-primary-700 dark:text-white dark:hover:text-primary-300" title={label('点击名称快速重命名', 'Click name to rename')} onClick={() => startQuickRename(model)}>
                                {model.name}
                              </button>
                              <button type="button" className={`${HUB_ICON} !h-6 !w-6 shrink-0`} title={label('快速重命名', 'Quick rename')} aria-label={label('快速重命名', 'Quick rename')} onClick={() => startQuickRename(model)}><FiType size={11} /></button>
                            </>
                          )}
                          {model.isChatModel !== false && <span className={HUB_BADGE}>{label('对话', 'Chat')}</span>}
                          {model.id === activeModelId && <span className="rounded-md bg-primary-500/10 px-1.5 py-0.5 text-[10px] text-primary-700 dark:text-primary-300">{label('当前', 'Current')}</span>}
                          {model.isImageGenerator && (
                            <span className={HUB_BADGE}>
                              {t('settings.badge.imageGen')}
                            </span>
                          )}
                          {model.isVideoGenerator && (
                            <span className={HUB_BADGE}>
                              {t('settings.badge.video')}
                            </span>
                          )}
                          {model.isLocal && (
                            <span className={HUB_BADGE}>
                              {t('settings.badge.local')}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-[10px] text-stone-500 dark:text-slate-500">
                          {model.isChatModel === false ? model.imageGeneratorConfig?.model || model.imageGeneratorConfig?.command : model.modelName}
                        </div>
                      </div>

                      {embedded && model.isChatModel !== false && model.id !== activeModelId && <button className={`${HUB_SECONDARY} !min-h-8 !px-2 !py-1 text-[10px]`} onClick={() => setActiveModel(model.id)}>{label('使用', 'Use')}</button>}
                      <button
                        type="button"
                        onClick={() => startEdit(model)}
                        className={HUB_ICON}
                        title={t('settings.list.edit')}
                      >
                        <FiEdit2 size={13} />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          void confirmDestructive(
                            t('settings.list.confirmDelete', { name: model.name })
                          ).then((ok) => {
                            if (ok) removeModel(model.id);
                          });
                        }}
                        className={`${HUB_ICON} hover:!text-rose-600`}
                        title={t('settings.list.delete')}
                      >
                        <FiTrash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
              {!embedded && <div className="border-t border-stone-300/38 px-3 pb-3 pt-2.5 dark:border-white/10">
                <button
                  type="button"
                  onClick={startAdd}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-700"
                >
                  <FiPlus size={16} />
                  {t('settings.list.add')}
                </button>
              </div>}
              {(() => {
                /** 生图模型独立选择：从所有勾选了「生图工具」且配置可用的模型中选一个 */
                const imageGenCandidates = models.filter((m) => modelHasUsableImageGenerator(m));
                if (imageGenCandidates.length === 0) return null;
                return (
                  <div data-testid="image-model-selection" className="min-w-0 px-3 pb-4 pt-4">
                    <div data-testid="image-model-selection-content" className="min-w-0 space-y-2 border-t border-stone-300/38 pt-4 dark:border-white/10">
                      <label className={`${HUB_LABEL} break-words`}>
                        {t('settings.imageGenModel')}
                      </label>
                      <select
                        aria-label={t('settings.imageGenModel')}
                        value={imageGenModelId ?? ''}
                        onChange={(e) => setImageGenModel(e.target.value || null)}
                        className={FORM_INPUT_LG}
                      >
                        <option value="">{t('settings.imageGenModelAuto')}</option>
                        {buildVendorEntries(imageGenCandidates, connections, (k) => t(k)).map((v) => (
                          <optgroup key={v.key} label={v.label}>
                            {v.models.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}{m.modelName ? `（${m.modelName}）` : ''}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      <p className={`${HUB_HINT} break-words`}>
                        {t('settings.imageGenModelHint')}
                      </p>
                    </div>
                  </div>
                );
              })()}
            </>
          )}
        </div>
      )}
    </section>
  );
};

export default ModelsSection;
