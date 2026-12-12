/**
 * 视频生成意图检测 + 客户端代理触发。
 *
 * v1 策略：不接 model tool call XML 解析（不动 system prompt），改为从 user message
 * 反推意图——用户明确请求"做视频/生成视频/出个短视频"且回复里无视频附件时，
 * 自动调 IPC 生成视频并把结果塞进 message.files。
 *
 * 后续接入真 tool call 时，本函数退化为 fallback。
 */

import type { ModelConfig, Message, FileInfo } from '../types';
import type { RunModelReplyUi } from './runModelReplyTypes';
import { resolveModelConnection } from '../store/connectionStore';
import { useChatStore } from '../store/chatStore';
import { useModelStore } from '../store/modelStore';
import { replyRunWasCancelled } from './imageTaskState';
import { tStatic } from '../hooks/useI18n';
import { useSettingStore } from '../store/settingStore';
import { confirmDestructive } from '../store/confirmStore';

/** 后台流程取当前 locale 的翻译（无 React 上下文时用） */
function tt(key: string, params?: Record<string, string | number>): string {
  return tStatic(useSettingStore.getState().locale, key, params);
}

/** 动词须直接作用于「视频」：「来/出」必须带量词；中间不得跨标点，避免「我录的视频」「出差时看到视频」误触发付费任务 */
const VIDEO_ACTION_RE = /(?:生成|制作|合成|创作|做(?:成|出)?|(?:来|出)(?=一?[个段条部支]))(?:[一个段条部支]|\s)*[^，。,.!?！？；;\n]{0,12}?(?:短?视频|短片|动图)|\b(?:generate|create|make|produce)\b.{0,40}\b(?:video|clip|mp4)\b/i;
const NEGATIVE_RE = /(?:不用|不要|别|无需|不需要).{0,8}(?:生成|制作|合成|做)?.{0,8}(?:视频|短片|动图)|(?:做|生成|制作|合成|拍|录)(?:好)?了.{0,8}(?:视频|短片)|(?:视频|短片)(?:剪辑|教程|课程|学习|脚本|文案|分镜|封面|标题|账号|号|平台|网站|软件|工具|会议|通话|编辑|博主|频道|字幕)|\b(?:do not|don't|no need to)\b.{0,30}\b(?:video|clip)\b/i;
const DISCUSSION_RE = /(?:如何|怎么|怎样|能否|是否|能不能|可不可以).{0,24}(?:生成|制作|合成|做).{0,12}(?:视频|短片)|(?:生成|制作).{0,12}(?:视频|短片).{0,10}(?:教程|提示词|prompt|脚本|分镜|费用|收费|原理)|\b(?:how (?:to|can)|can (?:you|it)|tutorial|prompt for)\b.{0,50}\b(?:video|clip)\b/i;

export type VideoIntent = {
  shouldGenerate: boolean;
  prompt: string;
};

export function planAssistantVideoIntent(
  userText: string,
  replyText: string,
  hasExistingVideo: boolean
): VideoIntent {
  const u = String(userText || '').trim();
  void replyText;
  if (hasExistingVideo) return { shouldGenerate: false, prompt: '' };
  if (!u) return { shouldGenerate: false, prompt: '' };
  if (!VIDEO_ACTION_RE.test(u)) return { shouldGenerate: false, prompt: '' };
  if (NEGATIVE_RE.test(u) || DISCUSSION_RE.test(u)) return { shouldGenerate: false, prompt: '' };
  // A prose response may contain refusal/explanation text; it is never a video brief.
  return { shouldGenerate: true, prompt: u.slice(0, 2000) };
}

export interface VideoGenResult {
  content: string;
  files: FileInfo[] | undefined;
  plannedIntent: VideoIntent;
}
const dispatched = new Set<string>();
/** 本进程内正在等待的视频：assistantId → 会话与取消状态 */
const activeVideoRuns = new Map<string, { sessionId: string; requestId: string; cancelled: boolean }>();
const GENERATING_MARK_RE = /\n*_🎬 [^\n]*_\s*$/;
const interruptedNote = (): string => tt('chat.videoInterrupted');

/** 停止某会话正在等待的视频：中止本机等待，并让后处理不再写回消息 */
/** B2: 该会话是否有视频任务在跑（会话列表忙碌徽章汇入用） */
export function hasActiveVideoForSession(sessionId: string): boolean {
  for (const run of activeVideoRuns.values()) {
    if (run.sessionId === sessionId) return true;
  }
  return false;
}

export function cancelVideoForSession(sessionId: string): void {
  for (const run of activeVideoRuns.values()) {
    if (run.sessionId !== sessionId || run.cancelled) continue;
    run.cancelled = true;
    void window.electron?.cancelVideo?.(run.requestId)?.catch?.((error: unknown) => console.warn('[videoGenAssist] cancel', error));
  }
}

/** 启动后残留的「生成中」标记均来自上次进程（本进程无对应等待），改为可重试的中断提示 */
export function repairInterruptedVideoMessages(): number {
  const state = useChatStore.getState();
  let repaired = 0;
  for (const session of state.sessions) {
    for (const message of session.messages) {
      if (message.role !== 'assistant' || activeVideoRuns.has(message.id) || !GENERATING_MARK_RE.test(message.content || '')) continue;
      state.updateMessage(session.id, message.id, { content: message.content.replace(GENERATING_MARK_RE, '\n\n_' + interruptedNote() + '_') });
      repaired++;
    }
  }
  return repaired;
}

const chatPersist = (useChatStore as { persist?: { hasHydrated?: () => boolean; onFinishHydration?: (fn: () => void) => unknown } }).persist;
if (chatPersist?.hasHydrated?.()) repairInterruptedVideoMessages();
else chatPersist?.onFinishHydration?.(() => repairInterruptedVideoMessages());

export async function runVideoPostProcess(opts: {
  ui: RunModelReplyUi;
  sendSessionId: string;
  assistantId: string;
  rawText: string;
  userMessage: Message;
  activeModel: ModelConfig;
  historyBeforeUser: Message[];
  /** 外部传入当前 message（避免 videoGenAssist 直接耦合 chatStore） */
  currentMsg?: Message;
  /** 外部传入 video model（modelStore 第一个 isVideoGenerator=true）；未传则从 store 取 */
  videoModel?: ModelConfig;
}): Promise<VideoGenResult> {
  const {
    ui,
    sendSessionId,
    assistantId,
    rawText,
    userMessage,
    currentMsg,
  } = opts;

  const hasExistingVideo = Boolean(
    currentMsg?.files?.some((f) => f.type.startsWith('video/'))
  );

  const intent = planAssistantVideoIntent(userMessage.content, rawText, hasExistingVideo);
  if (!intent.shouldGenerate) return { content: rawText, files: undefined, plannedIntent: intent };
  const requestKey = `${sendSessionId}:${assistantId}`;
  if (dispatched.has(requestKey) || replyRunWasCancelled(sendSessionId, userMessage.id)) return { content: rawText, files: undefined, plannedIntent: { shouldGenerate: false, prompt: '' } };
  dispatched.add(requestKey); if (dispatched.size > 1000) dispatched.delete(dispatched.values().next().value!);

  const configuredVideoModel =
    opts.videoModel ??
    useModelStore
      .getState()
      .models.find((m) => m.isVideoGenerator && m.videoGeneratorConfig) as ModelConfig | undefined;
  if (!configuredVideoModel) {
    return { content: rawText, files: undefined, plannedIntent: intent };
  }
  const videoModel = resolveModelConnection(configuredVideoModel);

  const fileBaseName = `video-${assistantId.slice(0, 8)}`;
  const run = { sessionId: sendSessionId, requestId: `vid-${assistantId}`, cancelled: false };
  activeVideoRuns.set(assistantId, run);
  const stopped = () => run.cancelled || replyRunWasCancelled(sendSessionId, userMessage.id);
  const stoppedResult = (): VideoGenResult => {
    const content = `${rawText}\n\n_${tt('chat.videoGenerateStopped')}_`;
    ui.updateMessage(sendSessionId, assistantId, { content });
    return { content, files: undefined, plannedIntent: intent };
  };
  try {
    const electron = (window as { electron?: { generateVideo?: Function } }).electron;
    if (!electron?.generateVideo) {
      return { content: rawText, files: undefined, plannedIntent: intent };
    }
    /** 成本保护：视频生成按条计费，每次触发前明确确认 */
    const confirmed = await confirmDestructive(
      tt('chat.videoGenerateConfirm', { model: videoModel.name || videoModel.modelName })
    );
    if (!confirmed || stopped()) return stoppedResult();
    /** 先在消息末尾追加「生成中」提示（不覆盖正文） */
    ui.updateMessage(sendSessionId, assistantId, {
      content: `${rawText}\n\n_${tt('chat.videoGenerating')}_`,
    });
    if (stopped()) return stoppedResult();
    const result = (await electron.generateVideo(
      {
        modelId: videoModel.id,
        prompt: intent.prompt,
        videoGeneratorConfig: videoModel.videoGeneratorConfig,
        pricing: videoModel.pricing,
        streamRequestId: run.requestId,
      },
      {
        onProgress: (p: { status: string; message?: string }) => {
          if (stopped()) return;
          if (p.status === 'polling' || p.status === 'started') {
            ui.updateMessage(sendSessionId, assistantId, {
              content: `${rawText}\n\n_${tt('chat.videoGeneratingStatus', { status: p.message || tt('chat.videoQueueing') })}_`,
            });
          }
        },
      }
    )) as { ok: boolean; localPath?: string; error?: string };

    if (stopped()) return stoppedResult();
    if (!result.ok || !result.localPath) {
      /** 失败：去掉「生成中」提示，追加失败说明 */
      ui.updateMessage(sendSessionId, assistantId, {
        content: `${rawText}\n\n_${tt('chat.videoGenerateFailed', { detail: result.error || tt('chat.videoUnknownError') })}_`,
      });
      try {
        void window.electron?.appNotify?.({
          title: tt('notify.videoFailed.title'),
          body: tt('notify.videoFailed.body'),
          sessionId: sendSessionId,
        });
      } catch { /* ignore */ }
      return {
        content: `${rawText}\n\n_${tt('chat.videoGenerateFailed', { detail: result.error || tt('chat.videoUnknownError') })}_`,
        files: undefined,
        plannedIntent: intent,
      };
    }
    const size = await getFileSizeSafe(result.localPath);
    if (stopped()) return stoppedResult();
    const file: FileInfo = {
      name: `${fileBaseName}.mp4`,
      path: result.localPath,
      type: 'video/mp4',
      size,
    };
    /** 成功：恢复纯正文（去掉「生成中」），视频作为附件追加（files 由 chatStore merge） */
    ui.updateMessage(sendSessionId, assistantId, {
      content: rawText,
      files: Array.from(new Map([...(useChatStore.getState().sessions.find(s => s.id === sendSessionId)?.messages.find(m => m.id === assistantId)?.files ?? currentMsg?.files ?? []), file].map(f => [f.path, f])).values()),
    });
    /** B1: 后台任务完成——发系统通知（用户可能在别的会话/最小化窗口）；点击跳回本会话 */
    try {
      void window.electron?.appNotify?.({
        title: tt('notify.videoDone.title'),
        body: tt('notify.videoDone.body'),
        sessionId: sendSessionId,
      });
    } catch { /* 通知失败不影响结果 */ }
    return {
      content: rawText,
      files: [file],
      plannedIntent: intent,
    };
  } catch (e) {
    if (stopped()) return stoppedResult();
    const msg = e instanceof Error ? e.message : String(e);
    ui.updateMessage(sendSessionId, assistantId, {
      content: `${rawText}\n\n_${tt('chat.videoGenerateError', { detail: msg })}_`,
    });
    return {
      content: `${rawText}\n\n_${tt('chat.videoGenerateError', { detail: msg })}_`,
      files: undefined,
      plannedIntent: intent,
    };
  } finally {
    activeVideoRuns.delete(assistantId);
  }
}

async function getFileSizeSafe(path: string): Promise<number> {
  /** 渲染端无 fs 权限——通过专用 IPC 拿大小（主进程已校验 local-file 白名单） */
  try {
    const electron = (window as { electron?: { getLocalFileSize?: (p: string) => Promise<{ ok: boolean; size?: number; error?: string }> } }).electron;
    if (electron?.getLocalFileSize) {
      const r = await electron.getLocalFileSize(path);
      return r.ok ? (r.size ?? 0) : 0;
    }
  } catch {
    /* ignore */
  }
  return 0;
}
