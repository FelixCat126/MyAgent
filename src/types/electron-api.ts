import type { Message } from './message';
import type { FileInfo, ImageGenerationParams } from './message';
import type { ModelConfig } from './model';
import type { WebSearchRequest, WebSearchResponse } from './web-search';
import type { KnowledgeEmbedConfig, KnowledgeSource } from './knowledge';

import type { MediaWorkbenchAPI } from '../features/media/api';
import type { VoiceQuickAPI } from '../features/voiceQuick/api';
import type { ModelServiceAPI } from '../features/connections/api';
import type { RuntimeAPI } from '../features/runtime/api';
import type { DocumentWorkbenchAPI } from '../features/documents/types';
import type { RedlineRendererAPI } from '../features/redline/api';
import type { RunbookAPI } from '../features/runbooks/types';
import type { ReportStudioRendererAPI } from '../features/reportStudio/api';
import type { EvidenceRepositoryAPI } from '../features/evidenceRepository/api';
import type { RunbookPluginsAPI } from '../features/runbookPlugins/types';
import type { SemanticReviewAPI } from '../features/semanticReview/types';
import type { MatterSecurityAPI } from '../features/matterSecurity/types';
import type { RolePacksAPI } from '../features/rolePacks/types';
import type { LegalProAPI } from '../features/legalPro/types';
import type { LegalIntakeAPI } from '../features/legalIntake/types';
import type { CaseLawAPI } from '../features/legalCaseLaw/types';
import type { EntitlementAPI } from '../features/entitlement/types';
import type { FinanceCnRendererAPI } from '../features/financeCn/api';
import type { IpCnApi } from '../features/ipCn/api';
import type { ProfessionalPackRendererAPI } from '../features/packs/api';

// Electron API 类型定义
export interface ChatPersistWrite {
  index: string;
  ids: string[];
  sessions: Record<string, string>;
}

export type ModelStreamAbortSource = 'user-stop' | 'session-pruned' | 'chat-unmount';

export interface ElectronAPI extends ModelServiceAPI, RuntimeAPI, DocumentWorkbenchAPI, VoiceQuickAPI, MediaWorkbenchAPI, RedlineRendererAPI, RunbookAPI, ReportStudioRendererAPI, EvidenceRepositoryAPI, RunbookPluginsAPI, SemanticReviewAPI, MatterSecurityAPI, RolePacksAPI, EntitlementAPI, ProfessionalPackRendererAPI, LegalProAPI, LegalIntakeAPI, CaseLawAPI, FinanceCnRendererAPI, IpCnApi {
  /** @deprecated Legacy type-only compatibility; production preload exposes professionalPack* instead. */
  legalHearingRun(input: { taskId: string }): Promise<{ ok: boolean; taskId?: string; error?: string }>;
  authoritativeResearchSearch?: (params: {
    source: 'pubmed' | 'europepmc' | 'clinicaltrials' | 'openalex' | 'crossref' | 'arxiv';
    query: string;
    limit?: number;
  }) => Promise<
    | { ok: true; source: 'pubmed' | 'europepmc' | 'clinicaltrials' | 'openalex' | 'crossref' | 'arxiv'; query: string; fetchedAt: string; untrustedData: true; items: Array<{ id: string; source: string; title: string; authors?: string[]; year?: string; venue?: string; url: string; abstractOrSummary: string }> }
    | { ok: false; error: string }
  >;
  packArtifactSave?: (params: { name: string; content: string; kind: 'svg' | 'md' | 'txt' | 'json' }) => Promise<
    | { ok: true; file: { name: string; path: string; size: number; type: string } }
    | { ok: false; error: string }
  >;
  packTrackChangesDocx?: (params: {
    fileName: string;
    title: string;
    author?: string;
    introParagraphs?: string[];
    revisions: Array<{ id?: string; clauseTitle?: string; beforeText?: string; afterText?: string; comment?: string }>;
  }) => Promise<
    | { ok: true; file: { name: string; path: string; size: number; type: string } }
    | { ok: false; error: string }
  >;
  rulepackOverlaysList?: () => Promise<Array<{ packId: string; ruleSetId: string; policyVersion: string; effectiveFrom: string; effectiveTo?: string; payloadSha256: string; keyId: string; verified?: boolean; activeNow?: boolean }>>;
  rulepackOverlaysImport?: (env: Record<string, unknown>) => Promise<{ ok: true; ruleSetId: string; policyVersion: string; payloadSha256: string } | { ok: false; error: string }>;
  rulepackOverlaysRemove?: (arg: { packId: string; ruleSetId: string }) => Promise<{ ok: boolean; error?: string }>;
  rulepackOverlaysSync?: () => Promise<{ ok: boolean; synced: string[]; skipped: string[]; error?: string }>;
  packLineageList?: (scopeKey?: string) => Promise<Array<{ scopeKey: string; packId: string; revision: number; taskId: string; executionId: string; fingerprint?: string; parentTaskId?: string; previousFingerprint?: string; overlayPolicyVersion?: string; updatedAt: number }>>;
  packLineageRecord?: (record: { scopeKey: string; packId: string; revision: number; taskId: string; executionId: string; fingerprint?: string; parentTaskId?: string; previousFingerprint?: string; overlayPolicyVersion?: string; updatedAt: number }) => Promise<{ ok: boolean; error?: string }>;
  sendMessage: (channel: string, data: unknown) => void;
  /** 返回取消订阅函数，避免热重载或重复注册 */
  onMessage: (channel: string, func: (...args: unknown[]) => void) => () => void;
  callModel: (
    messages: Message[],
    config: ModelConfig,
    options?: {
      locale?: 'zh' | 'en';
      temperature?: number;
      connectionTest?: boolean;
      requestId?: string;
      taskId?: string;
      kind?: 'chat' | 'compare' | 'judge' | 'agent';
      fallbackModels?: ModelConfig[];
      rolePackId?: string;
      privacyRedaction?: boolean;
      privacyCustomTerms?: string[];
    }
  ) => Promise<{
    content: string;
    reasoning?: string;
    truncated?: boolean;
    usage?: import('./usage').TokenUsage;
    modelId?: string;
    modelName?: string;
    executionId?: string;
    fallbackFromModelId?: string;
    privacyProtectedCount?: number;
  }>;
  /** OpenAI / Anthropic 兼容与 Ollama：使用 subscribeModelStream 流式，须配合 closeModelStream 与事件监听 */
  subscribeModelStream: (
    messages: Message[],
    config: ModelConfig,
    handlers: {
      onDelta: (t: string) => void;
      onThinkingDelta?: (t: string) => void;
      onModelMeta?: (meta: {
        streamId: string;
        requestId?: string;
        executionId: string;
        modelId: string;
        modelName: string;
        fallbackFromModelId?: string;
        privacyProtectedCount?: number;
      }) => void;
      requestId?: string;
      taskId?: string;
      kind?: 'chat' | 'compare' | 'judge' | 'agent';
      rolePackId?: string;
      privacyRedaction?: boolean;
      privacyCustomTerms?: string[];
      fallbackModels?: ModelConfig[];
      onEnd: () => void;
      onError: (m: string) => void;
      locale?: 'zh' | 'en';
      temperature?: number;
    }
  ) => (reason?: ModelStreamAbortSource) => void;
  closeModelStream: (reason?: ModelStreamAbortSource) => void;
  saveTextFile: (arg: {
    defaultName: string;
    content: string;
    filters?: { name: string; extensions: string[] }[];
  }) => Promise<{ ok: boolean; path?: string; error?: string }>;
  /** 将本机已有文件拷贝到用户选择的路径（保存为…） */
  saveLocalFileCopy: (arg: {
    sourcePath: string;
    defaultFileName: string;
  }) => Promise<{
    ok: boolean;
    path?: string;
    error?: string;
    /** 用户在「另存为」中选取消；非失败 */
    canceled?: boolean;
  }>;
  importTextFile: () => Promise<{ ok: boolean; text?: string; name?: string }>;
  readTextFileAbsolute: (p: string) => Promise<{
    ok: boolean;
    text?: string;
    path?: string;
    error?: string;
  }>;
  readWorkspaceHint: (arg: { root: string; maxChars: number }) => Promise<{
    ok: boolean;
    fileName?: string;
    text?: string;
  }>;
  getClipboardText: () => Promise<string>;
  setClipboardText: (t: string) => Promise<boolean>;
  uploadFile: (fileData: {
    name: string;
    buffer: number[];
    type: string;
    size: number;
  }) => Promise<FileInfo & { preview?: string }>;
  /** 使用系统默认应用打开本地产物 */
  openLocalFile: (arg: { path: string }) => Promise<{
    ok: boolean;
    error?: string;
  }>;
  launchApp: (appName: string) => Promise<boolean>;
  getInstalledApps: () => Promise<string[]>;
  /** 返回 1 张或多张（如火山 sequential / 多 URL）；界面按顺序展示 */
  cancelImageGeneration: (requestId: string) => void;
  generateImage: (
    params: ImageGenerationParams,
    handlers?: {
      onImage?: (p: {
        requestId: string;
        image: { url: string; path: string; width: number; height: number; size?: number };
        index: number;
        total: number;
      }) => void;
    }
  ) => Promise<
    Array<{ url: string; path: string; width: number; height: number; size?: number }>
  >;
  webSearch: (params: WebSearchRequest) => Promise<WebSearchResponse>;
  /** 从本地已上传路径提取文档正文（xlsx / docx / md / txt 等） */
  extractDocumentText: (arg: { path: string; name?: string }) => Promise<{
    ok: boolean;
    text?: string;
    kind?: string;
    error?: string;
    /** 正文因上限被裁剪（仍可阅读部分） */
    truncated?: boolean;
  }>;
  /** 将助手消息全文导出为 md / xlsx(表格) / docx / pdf */
  saveAssistantExport: (arg: {
    format: import('./document').DocumentFormat;
    content: string;
    defaultBaseName: string;
  }) => Promise<{ ok: boolean; path?: string; error?: string }>;
  /** 后台生成一个文档产物并返回本地附件信息，不弹保存框 */
  createDocumentArtifact: (arg: {
    format: import('./document').DocumentFormat;
    content: string;
    defaultBaseName: string;
  }) => Promise<{ ok: boolean; file?: FileInfo; error?: string }>;
  agentLocalList: (arg: {
    /** Project directory; scoped with an empty root rejects access. */
    root?: string;
    scoped?: boolean;
    deniedPaths?: string[];
    subpath?: string;
    maxDepth?: number;
    extensions?: string[];
  }) => Promise<{
    ok: boolean;
    error?: string;
    entries?: { path: string; rel: string; kind: 'file' | 'dir'; size?: number }[];
  }>;
  agentLocalFindByName: (arg: {
    root?: string;
    scoped?: boolean;
    deniedPaths?: string[];
    pattern: string;
    limit?: number;
    extensions?: string[];
    fileKind?: 'document' | 'image';
  }) => Promise<{
    ok: boolean;
    error?: string;
    matches?: { path: string; rel: string; name: string; displayPath?: string; size?: number }[];
  }>;
  agentLocalRead: (arg: {
    root?: string;
    scoped?: boolean;
    deniedPaths?: string[];
    path: string;
    maxChars?: number;
  }) => Promise<{
    ok: boolean;
    error?: string;
    path?: string;
    rel?: string;
    text?: string;
    kind?: string;
    truncated?: boolean;
  }>;
  /** Agent 浏览器：打开 / 复用单实例独立窗口并导航 */
  agentWebOpen: (arg: { url: string }) => Promise<{
    ok: boolean;
    url?: string;
    title?: string;
    error?: string;
  }>;
  /** 抓取当前页 url / title / 可见文本快照；selector 可选 */
  agentWebRead: (arg?: { maxChars?: number; selector?: string }) => Promise<{
    ok: boolean;
    url?: string;
    title?: string;
    text?: string;
    matched?: boolean;
    error?: string;
  }>;
  /** 在页面 context 执行 async JS，返回值需可 JSON 序列化（否则降级为 String） */
  agentWebEval: (arg: { js: string }) => Promise<{
    ok: boolean;
    result?: unknown;
    error?: string;
  }>;
  agentWebClose: () => Promise<{ ok: boolean; closed?: boolean; error?: string }>;
  /** 将远程网页图片落盘为本机附件（可选 referer / 页内 base64） */
  agentWebSaveRemoteImage: (arg: {
    url?: string;
    referer?: string;
    fileName?: string;
    base64?: string;
    contentType?: string;
  }) => Promise<{
    ok: boolean;
    path?: string;
    name?: string;
    type?: string;
    size?: number;
    preview?: string;
    error?: string;
  }>;
  /** 为工作区构建向量索引（需先配置嵌入服务与模型）；省略 mode 或与 incremental 等效时：能复用指纹则仅处理变更/新文件，否则内部全文重建；mode: 'full' 强制全文 */
  knowledgeIndexWorkspace: (arg: {
    root: string;
    embed: KnowledgeEmbedConfig;
    mode?: 'full' | 'incremental';
  }) => Promise<{
    ok: boolean;
    fileCount?: number;
    chunkCount?: number;
    truncated?: boolean;
    root?: string;
    reusedChunks?: number;
    rebuiltFiles?: number;
    error?: string;
  }>;
  /** 按用户问题在索引中做向量检索，返回用于注入模型的文本 */
  knowledgeSearch: (arg: {
    root: string;
    query: string;
    topK: number;
    maxChars: number;
    embed: KnowledgeEmbedConfig;
  }) => Promise<{
    ok: boolean;
    text?: string;
    error?: string;
    root?: string;
    hits?: KnowledgeSource[];
    meta?: { chunkCount: number; usedChunks: number; retrievedChunks?: number; droppedChunks?: number };
  }>;
  knowledgeOpenSource: (arg: { root: string; path: string; action: 'open' | 'reveal' }) => Promise<{ ok: boolean; error?: string }>;
  knowledgeLocateSource: (arg: { root: string; path: string; snapshot: string }) => Promise<{
    ok: boolean;
    error?: string;
    location?: {
      page?: number;
      startOffset: number;
      endOffset: number;
      lineStart: number;
      lineEnd: number;
      excerpt: string;
      match: 'exact' | 'normalized';
    };
  }>;
  knowledgeGetIndexStatus: (arg?: {root?:string}) => Promise<{
    ok: boolean;
    chunkCount: number;
    root: string | null;
    model: string | null;
    updatedAt: number;
  }>;
  /** 渲染进程 zustand 持久化：写入 ~/Library/Application Support/MyAgent/persist/（与安装包共用） */
  persistGet: (name: string) => Promise<string | null>;
  persistSet: (name: string, value: string) => Promise<void>;
  persistRemove: (name: string) => Promise<void>;
  persistClearAll: () => Promise<void>;
  /** 小字段首屏用：引导是否已关 */
  persistGetSync: (name: string) => string | null;
  persistSetSync: (name: string, value: string) => void;
  /** 会话仓库按对话拆文件写入：只携带变化的会话，主进程负责写索引并清理已删对话 */
  persistChatWrite?: (payload: ChatPersistWrite) => Promise<void>;
  persistChatWriteSync?: (payload: ChatPersistWrite) => void;
  /** 扫描生图目录、附件目录与会话中出现的图片路径合并去重（已删对话仍可保留磁盘文件） */
  listMediaLibraryImages: (payload?: {
    extraPaths?: string[];
  }) => Promise<{
    ok: boolean;
    items?: Array<{ absolutePath: string; mtimeMs: number }>;
    error?: string;
  }>;
  deleteMediaLibraryImage: (payload: { absolutePath: string }) => Promise<{
    ok: boolean;
    error?: string;
  }>;
  transcribeAudio: (arg: {
    audio: number[];
    mimeType?: string;
    apiUrl: string;
    apiKey: string;
    provider: 'openai' | 'claude' | 'gemini' | 'ollama' | 'custom';
    whisperModel?: string;
    language?: string;
  }) => Promise<{ ok: true; text: string; segments?: Array<{ start: number; end: number; text: string }> } | { ok: false; error?: string }>;
  volcAsrStart: (arg: {
    appKey: string;
    accessKey: string;
    resourceId: string;
    wakeMode?: boolean;
    hotwords?: string[];
  }) => Promise<{ ok: true } | { ok: false; error?: string }>;
  volcAsrPushChunk: (pcmInt16AsNumbers: number[]) => Promise<{ ok: boolean }>;
  volcAsrFinish: () => Promise<{ ok: boolean }>;
  volcAsrAbort: () => Promise<{ ok: boolean }>;
  remoteGatewayGetConfig: () => Promise<{ enabled: boolean; port: number; token: string }>;
  remoteGatewaySetConfig: (
    patch: Partial<{ enabled: boolean; port: number; token: string; regenerateToken: boolean }>
  ) => Promise<{ enabled: boolean; port: number; token: string }>;
  /** 一次性返回手势识别模型字节流；MediaPipe 直接用 modelAssetBuffer 加载，避免 fetch 自定义协议 */
  getGestureModelData: () => Promise<
    { ok: true; data: Uint8Array; path: string } | { ok: false; error?: string }
  >;
  /** 一次性返回面部 / 眼动模型字节流；MediaPipe FaceLandmarker 用 modelAssetBuffer 加载 */
  getFaceModelData: () => Promise<
    { ok: true; data: Uint8Array; path: string } | { ok: false; error?: string }
  >;
  /** macOS 系统级摄像头授权；未授权时会尝试弹窗，仍失败则打开系统隐私设置 */
  ensureCameraAccess: () => Promise<{
    ok: boolean;
    status: string;
    openedSettings?: boolean;
    targetApp?: string;
    error?: string;
  }>;
  /** 打开 macOS 摄像头隐私设置；开发态请勾选 Electron（不是 ZCode） */
  openCameraPrivacySettings: () => Promise<{
    ok: boolean;
    targetApp?: string;
    error?: string;
  }>;
  /** 在视口坐标 (x,y) 处模拟指针移动，触发 :hover / mouseenter 等 */
  simulateGazeMove: (x: number, y: number) => Promise<{ ok: true } | { ok: false; error?: string }>;
  /** 在视口坐标 (x,y) 处模拟左键点击，供视线单眨触发 */
  simulateGazeClick: (x: number, y: number) => Promise<{ ok: true } | { ok: false; error?: string }>;
  simulateGazeWheel: (
    x: number,
    y: number,
    deltaY: number,
  ) => Promise<{ ok: true } | { ok: false; error?: string }>;
  /** 抓取主窗口视区 → PNG → 写入系统剪贴板，由双手前推手势触发 */
  capturePageToClipboard: () => Promise<
    { ok: true; width: number; height: number } | { ok: false; error?: string }
  >;
  /**
   * 视频生成（MiniMax 异步任务 + 轮询）：
   * - handlers.onProgress 接收 { status: 'started' | 'polling' | 'completed' | 'failed', message?, localPath?, url? }
   * - resolve 值：ok:true 时 localPath 是已落盘的 mp4 绝对路径
   */
  generateVideo: (
    params: {
      modelId: string;
      prompt: string;
      videoGeneratorConfig?: ModelConfig['videoGeneratorConfig'];
      pricing?: ModelConfig['pricing'];
      streamRequestId?: string;
    },
    handlers?: { onProgress?: (p: { requestId?: string; status: string; message?: string; localPath?: string; url?: string }) => void }
  ) => Promise<{ ok: true; localPath: string; url?: string } | { ok: false; error: string; code?: number | string }>;
  /** 把本地视频文件转 data URL（renderer 加载 local-file:// 受限） */
  readVideoAsDataUrl: (filePath: string) => Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }>;
  /** 用户取消当前视频任务 */
  cancelVideo: (taskId: string) => Promise<{ ok: true; canceled: true }>;
  /** 拿本地文件大小（视频附件注入时用；local-file 走主进程 white-list 校验） */
  getLocalFileSize: (filePath: string) => Promise<{ ok: true; size: number } | { ok: false; error: string }>;
  /** 连接测试：最小请求探测 apiUrl+Key 是否可用（错误按 auth/billing/network 等归类） */
  chatTestConnection: (arg: {
    apiUrl: string;
    apiKey?: string;
    modelName?: string;
    chatApiMode?: 'openai' | 'anthropic' | 'auto';
  }) => Promise<{ ok: true; message: string; warn?: boolean } | { ok: false; error: string; kind: string }>;
  /** 系统通知（后台任务完成/失败；点击聚焦并跳会话）。未授权/不支持时静默降级 */
  appNotify: (arg: { title: string; body?: string; sessionId?: string }) => Promise<{ ok: boolean; unsupported?: boolean }>;
  /** 通知点击后的会话跳转事件（主进程推送） */
  onNotificationNavigate?: (handler: (p: { sessionId: string }) => void) => () => void;
  /** 拉取模型列表（openai 兼容 GET /v1/models；不支持的厂家返回 ok:false，UI 回退手填） */
  chatListModels: (arg: { apiUrl: string; apiKey?: string }) => Promise<
    { ok: true; models: string[] } | { ok: false; error: string; kind: string }
  >;
  /** 主窗口获得/失去焦点（Electron 主进程推送，弥补首次 show 时 hasFocus 不准） */
  onWindowFocusChanged?: (handler: (focused: boolean) => void) => () => void;
  /** 观测层：渲染端日志转发到主进程统一落盘（fire-and-forget，不阻塞调用） */
  log: (payload: {
    level: 'debug' | 'info' | 'warn' | 'error' | 'fatal';
    msg: string;
    fields?: Record<string, unknown>;
  }) => void;
  getModelExecutions: () => Promise<import('./usage').ModelExecutionRecord[]>;
  clearModelExecutions: () => Promise<void>;
  exportDiagnosticsSupport: (arg: { report: unknown }) => Promise<{ ok: true; path: string; entries: string[]; warnings: string[]; redactions: number } | { ok: false; canceled?: boolean; error?: string }>;
  startWorkflow: (arg: {
    templateId: string;
    title: string;
    steps: import('../features/workflows/types').WorkflowStep[];
    variables: Record<string, string>;
    models: ModelConfig[];
    parentTaskId?: string;
  }) => Promise<{ ok: true; taskId: string }>;
  analysisChoose: () => Promise<string | null>;
  analysisInspect: (arg: { path: string }) => Promise<{ ok: boolean; error?: string; columns?: string[]; rows?: Array<Record<string, unknown>>; profiles?: import('../features/analysis/dataProfiler').DataColumnProfile[]; totalRows?: number; duplicates?: number }>;
  analysisRun: (arg: { path: string; groupBy?: string; metric?: string; operation?: 'count' | 'sum' | 'avg' | 'min' | 'max' }) => Promise<{ ok: boolean; error?: string; result?: import('../features/analysis/dataProfiler').AnalysisResult }>;
  analysisExport: (arg: { path: string; groupBy?: string; metric?: string; operation?: 'count' | 'sum' | 'avg' | 'min' | 'max'; defaultName?: string }) => Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
  automationChooseRoot: () => Promise<string | null>;
  automationPlan: (arg: { root: string; operations: import('../features/automation/types').FileOperation[] }) => Promise<{ ok: boolean; error?: string; plan?: import('../features/automation/types').FileTransaction }>;
  automationExecute: (arg: { plan: import('../features/automation/types').FileTransaction }) => Promise<{ ok: boolean; error?: string; transaction?: import('../features/automation/types').FileTransaction }>;
  automationUndo: (arg: { id: string }) => Promise<{ ok: boolean; error?: string; transaction?: import('../features/automation/types').FileTransaction }>;
  automationList: () => Promise<Array<Pick<import('../features/automation/types').FileTransaction, 'id' | 'createdAt' | 'status' | 'operations'>>>;
  meetingChooseAudio: () => Promise<string | null>;
  meetingTranscribe: (arg: { path: string; config: { provider: ModelConfig['provider']; apiUrl: string; apiKey: string; whisperModel?: string; language?: string } }) => Promise<{ ok: boolean; path?: string; text?: string; segments?: Array<{ start: number; end: number; text: string }>; error?: string }>;
  customToolsValidate: (arg: Omit<import('../../electron/utils/customTools').CustomToolSpec, 'id' | 'createdAt' | 'enabled'>) => Promise<import('../../electron/utils/customTools').CustomToolValidation>;
  customToolsInstall: (arg: Omit<import('../../electron/utils/customTools').CustomToolSpec, 'id' | 'createdAt' | 'enabled'>) => Promise<{ ok: boolean; error?: string; tool?: import('../../electron/utils/customTools').CustomToolSpec }>;
  customToolsList: () => Promise<import('../../electron/utils/customTools').CustomToolSpec[]>;
  customToolsSetEnabled: (arg: { id: string; enabled: boolean }) => Promise<{ ok: boolean; error?: string }>;
  customToolsDelete: (arg: { id: string }) => Promise<{ ok: boolean; error?: string }>;
  customToolsExecute: (arg: { name: string; args: Record<string, unknown> }) => Promise<{ ok: boolean; result?: unknown; error?: string }>;
  teamRun: (arg: { goal: string; models: import('../features/teams/types').TeamModelMap; parentTaskId?: string }) => Promise<{ ok: true; taskId: string }>;
  evaluationRun: (arg: { cases: import('../features/evaluation/types').EvaluationCase[]; models: ModelConfig[]; suiteKind?: import('../features/evaluation/suites').EvaluationSuiteKind; parentTaskId?: string }) => Promise<{ ok: true; taskId: string }>;
  researchRun: (arg: import('../features/research/types').WebResearchRequest & { parentTaskId?: string }) => Promise<import('../features/research/types').WebResearchRunResponse>;
  semanticDiffChoose: () => Promise<string | null>;
  semanticDiffCompare: (arg: { leftPath: string; rightPath: string; requestId?: string }) => Promise<{ ok: boolean; result?: import('../features/semanticDiff/types').SemanticDiffResult; left?: import('../features/semanticDiff/types').SemanticDocument; right?: import('../features/semanticDiff/types').SemanticDocument; error?: string }>;
  semanticDiffCancel: (requestId: string) => Promise<{ ok: boolean }>;
  investigationRun: (arg: { goal: string; root: string; embed: KnowledgeEmbedConfig; model?: ModelConfig }) => Promise<{
    ok: boolean;
    error?: string;
    warnings?: string[];
    report?: import('../features/investigation/report').InvestigationReport;
  }>;
  /** 健康端点：远程网关或外部监控可拉取 */
  getHealth: () => Promise<{
    version: string;
    uptimeSec: number;
    totalLogLines: number;
    counters: Record<string, { total: number; lastAt: number }>;
  }>;
  getStats: () => Promise<Record<string, { total: number; lastAt: number }>>;
  /**
   * 导出会话为 zip：弹出系统保存对话框；返回 zip 路径 + 内部文件清单 + 警告。
   * ok:false 含 canceled 字段时表示用户取消（与系统 dialog 行为一致）。
   */
  exportSession: (arg: {
    sessionId: string;
    defaultName?: string;
    session?: {
      id: string;
      title: string;
      createdAt: number;
      updatedAt: number;
      messages: unknown[];
      activeLeafId?: string | null;
    };
  }) => Promise<
    | {
        ok: true;
        zipPath: string;
        entries: Array<{
          path: string;
          kind: 'json' | 'md' | 'attachment' | 'image';
          size: number;
          missing?: boolean;
        }>;
        warnings: string[];
      }
    | { ok: false; error: string; canceled?: boolean }
  >;
}

// 全局 Window 接口扩展
declare global {
  interface Window {
    electron: ElectronAPI;
  }
}
