import type { Message } from './message';
import type { ComparisonRun } from '../features/compare/types';

// 对话会话类型
export interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  /**
   * 压缩移除的原始消息，以及被改挂到摘要下的边界消息原始快照。
   * 不参与现有显示/发送路径；按 id 去重，与会话一并持久化和删除。
   */
  archivedMessages?: Message[];
  createdAt: number;
  updatedAt: number;
  /** Missing/null preserves the original general conversation behavior. */
  projectId?: string | null;
  /** Optional case/project workbench association; absence preserves legacy general sessions. */
  workspaceId?: string | null;
  /** Optional role-pack ids mounted only for this conversation. Empty/missing means general agent. */
  rolePackIds?: string[];
  /** Message ids only: content remains authoritative in messages. */
  bookmarkedMessageIds?: string[];
  /** Labels for saved branch nodes, keyed by message id. */
  branchNames?: Record<string, string>;
  /**
   * 本会话分支激活叶节点；渲染/发送均按 getDerivedActivePath(messages, activeLeafId)。
   * 缺省/迁移前可为 undefined，运行时回退到 messages 末条。
   */
  activeLeafId?: string | null;
  /** 非当前会话时收到助手新回复，左侧显示提醒；切回本会话后清除 */
  unreadAssistantReply?: boolean;
  /** 相对全局联网开关：本会话是否强制/关闭联网 */
  webSearchOverride?: 'default' | 'on' | 'off';
  /** Agent 本机工具：用户在本会话中显式指定的额外授权路径 */
  agentFileScope?: {
    extraRoots?: string[];
  };
  /** 多模型对比记录；running 在持久化恢复时转为 interrupted。 */
  comparisons?: ComparisonRun[];
  /** 应用内浏览：当前活跃 BrowserView 会话（Phase B） */
  activeBrowserSessionId?: string;
}
