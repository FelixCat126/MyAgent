import type { ModelConfig } from './model';

// 消息类型
export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  /** 模型的链式推理/思考文本（若有），与正文分离展示并可折叠 */
  reasoning?: string;
  /** 仅工具执行上下文使用，原生调用必须按 id 回传结果。 */
  nativeToolCalls?: import('../features/connections/api').NativeToolCall[];
  nativeAssistantBlocks?: Array<Record<string, unknown>>;
  nativeToolResults?: Array<{ id: string; content: string; isError?: boolean }>;
  /** 本轮用户明确要求生成可下载文档时，控制助手消息下方的下载入口 */
  exportHint?: {
    document?: boolean;
    formats?: import('./document').DocumentFormat[];
    status?: 'thinking' | 'generating' | 'ready' | 'failed';
    sourceContent?: string;
    error?: string;
  };
  /** 本轮实际注入的知识来源与回答级引文覆盖；旧消息无此字段时保持原展示。 */
  knowledge?: import('./knowledge').MessageKnowledge;
  /** 生图进行时供远端快照展示占位格；不写盘（见 chatStore.partialize） */
  imageGenProgress?: { current: number; total: number };
  /**
   * 消息元数据：与正文展示解耦。
   * kind=context-summary 表示自动/本地上下文压缩产生的摘要轮次。
   */
  meta?: {
    kind?: 'context-summary';
    taskError?: string;
    runtimeTaskId?: string;
    elapsedMs?: number;
    privacyProtectedCount?: number;
    professionalPack?: {
      packId: string;
      packName?: string;
      executionId?: string;
      deterministic?: boolean;
      fingerprint?: string;
      revision?: number;
      parentTaskId?: string;
      freshnessWarning?: string;
      overlayPolicyVersion?: string;
      artifactCount?: number;
      artifactNames?: string[];
      artifactWarnings?: string[];
      taskId: string;
      status: 'running' | 'awaiting_action' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
      currentStep?: string;
    };
    legalIntake?: import('../features/legalIntake/types').LegalIntakeMessageMeta;
    promptTemplate?: {
      templateId: string;
      modelId?: string;
      knowledgeMode?: 'off' | 'workspace' | 'vector';
      knowledgeRootPath?: string;
      outputFormat?: 'markdown' | 'text' | 'json';
    };
  };
  files?: FileInfo[];
  timestamp: number;
  model: string;
  /**
   * 分支树：parentId 指向其父消息；children 是其衍生消息 id 列表。
   * 老 v2 持久化（线性 messages）迁移时由 chatStore.migrate 填充：
   * - parentId = 数组中前一条 id（首条除外）
   * - children = []
   * - activePath = [首条 id, ..., 末条 id]
   */
  parentId?: string;
  children?: string[];
}

// 文件信息类型
export interface FileInfo {
  name: string;
  path: string;
  type: string;
  size: number;
  preview?: string;
}

export interface ImageGenerationParams {
  background?: 'transparent' | 'opaque' | 'auto';
  prompt: string;
  width?: number;
  height?: number;
  /** 期望生成张数；火山 Seedream 等多图接口会据此自动组 sequential 参数 */
  count?: number;
  /** 参考图：可为本地上传文件路径、远端 URL、data URL */
  referenceImages?: string[];
  /** PNG mask matching the first reference image; transparent pixels are edited. */
  maskImage?: string;
  /** Relative strength for SD image edits. */
  editStrength?: number;
  modelId?: string;
  /** 用于任务中心的逐张估算费用；不进入厂商请求体。 */
  pricing?: ModelConfig['pricing'];
  /** 必须由渲染进程传入：主进程无法读取 zustand 持久化（localStorage）里的模型列表 */
  imageGeneratorConfig?: ModelConfig['imageGeneratorConfig'];
  outputDir?: string;
  outputFormat?: string;
  modelPath?: string;
  modelFile?: string;
  /** 队列优先级：数值越大越先执行；同一厂商仍保持串行提交。 */
  priority?: number;
  /** 当前 prompt 是本轮用户输入的隔离生图任务，不应套用历史生图提示。 */
  isolatedPrompt?: boolean;
  /** 渲染进程内部用于逐张图片增量回传的请求标识。 */
  streamRequestId?: string;
}

export interface ToolCall {
  xid: string;
  type: string;
  args: Record<string, any> | null;
}
