import { DocumentArtifactStatus } from './DocumentArtifactStatus';
import { KnowledgeCitations } from './KnowledgeCitations';
import { ProfessionalPackCard } from './ProfessionalPackCard';
import { DOCUMENT_FORMATS, type DocumentFormat } from '../../types/document';
import React, { useEffect, useMemo, useState } from 'react';
import { Message } from '../../types';
import {
  FiMessageSquare,
  FiCopy,
  FiDownload,
  FiEdit2,
  FiCheckSquare,
  FiSquare,
  FiCheck,
  FiChevronLeft,
  FiChevronRight,
  FiRefreshCw,
} from 'react-icons/fi';
import { useI18n } from '../../hooks/useI18n';
import { formatElapsedDuration } from '../../utils/formatDuration';
import { showError } from '../../store/errorStore';
import MarkdownContent from '../MarkdownContent';
import { markdownContainsPipeTable } from '../../utils/markdownTableDetect';
import { looksLikeStandaloneCodeSnippet } from '../../utils/standaloneCodeDetect';
import { stripGenerateImageArtifactsForDisplay } from '../../utils/toolCalls';
import { documentArtifactBaseNameFromContent } from '../../utils/documentExportIntent';
import {
  findConversationGalleryIndex,
  type ConversationImageGalleryItem,
} from '@/utils/conversationImageGallery';
import {
  DownloadLocalFileError,
  downloadDisplayImage,
} from '@/utils/imageDownload';
import { localFileProtocolUrl } from '@/utils/localFileUrl';
import { AttachmentGrid } from './AttachmentGrid';
import {
  MAX_MARKDOWN_RENDER_CHARS,
  MAX_ASSISTANT_PREPROCESS_CHARS,
} from './styleConstants';

interface MessageItemProps {
  message: Message;
  onEdit?: (message: Message) => void;
  onRegenerate?: (message: Message) => void;
  regenerateLabel?: string;
  branchNav?: {
    index: number;
    total: number;
    onPrev: () => void;
    onNext: () => void;
    prevLabel: string;
    nextLabel: string;
  } | null;
  editing?: boolean;
  onSubmitEdit?: (message: Message, content: string) => void;
  onCancelEdit?: () => void;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (messageId: string) => void;
  onStartSelect?: (messageId: string) => void;
  /** 会话是否仍处于流式生成中（由 ChatWindow 传入） */
  conversationStreaming?: boolean;
  /** 当前流式输出绑定的助手消息 id */
  streamingAssistantId?: string | null;
  /** 本轮用户发送时间戳（ms），用于与等待占位无缝衔接思考耗时 */
  replyStartedAt?: number;
  /** 流式已开始输出思考且正文仍未到时，在主气泡内显示「···」（避免下方再出现一个气泡） */
  showInlineStreamPlaceholder?: boolean;
  /** 当前会话内全部可预览图片（用于大图左右切换） */
  conversationGallery?: ConversationImageGalleryItem[];
  /** 在会话级画廊中打开指定附件（messageId + 该消息 files 数组下标） */
  onOpenConversationGallery?: (messageId: string, fileIndex: number) => void;
  imageGenProgress?: { current: number; total: number } | null;
}

/** 三个占位组件已抽离到 ./MessageItem/*Placeholder.tsx */
import InlineStreamDots from './InlineStreamDots';
import DocumentGeneratingPlaceholder from './DocumentGeneratingPlaceholder';
import ImageGeneratingPlaceholder from './ImageGeneratingPlaceholder';


// AssistantReasoningCollapsible 已抽离到 ./MessageItem/AssistantReasoningCollapsible
// 既要重新导出保留外部 import 兼容，也要让本地 JSX 通过别名可见
import { AssistantReasoningCollapsible } from './AssistantReasoningCollapsible';
import type { AssistantReasoningCollapsibleProps } from './AssistantReasoningCollapsible';
export { AssistantReasoningCollapsible };
export type { AssistantReasoningCollapsibleProps };

/**
 * 3D 卡片轮播视觉常量：
 * - 左右各显示 3 张邻图（共 7 张同时可见），更厚的"折叠纸牌"层次；
 * - 步长随 abs 衰减（240/130/80），避免侧图溢出舞台外；
 * - 倾斜角度递增（45°/58°/65°），缩放递减（0.78/0.62/0.5），远 z 递增；
 * - 透明度大幅压低（0.4/0.22/0.12），强化"主图无干扰"。
 */

// ImagePreviewModal 已抽离到 ./MessageItem/ImagePreviewModal.tsx
import { ImagePreviewModal } from './ImagePreviewModal';
// 重新导出保留外部 `import { ImagePreviewModal } from './MessageItem'` 兼容
export type { ImagePreviewModalProps } from './ImagePreviewModal';
export { ImagePreviewModal };

// ConversationImageGalleryModal 已抽离到 ./MessageItem/ConversationImageGalleryModal.tsx
// 重新导出保留外部 `import { ConversationImageGalleryModal } from './MessageItem'` 兼容
import { ConversationImageGalleryModal } from './ConversationImageGalleryModal';
export type { ConversationImageGalleryModalProps } from './ConversationImageGalleryModal';
export { ConversationImageGalleryModal };


function formatMessageTime(ts: number) {
  const d = new Date(ts);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const MessageItemBase: React.FC<MessageItemProps> = ({
  message,
  onEdit,
  onRegenerate,
  regenerateLabel,
  branchNav = null,
  editing = false,
  onSubmitEdit,
  onCancelEdit,
  selectionMode = false,
  selected = false,
  onToggleSelect,
  onStartSelect,
  conversationStreaming = false,
  streamingAssistantId = null,
  replyStartedAt,
  showInlineStreamPlaceholder = false,
  conversationGallery,
  onOpenConversationGallery,
  imageGenProgress,
}) => {
  const { t, locale } = useI18n();
  const isUser = message.role === 'user';
  const [draftContent, setDraftContent] = useState(message.content ?? '');
  const [preview, setPreview] = useState<{
    src: string;
    localPath?: string;
    defaultFileName?: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (editing) setDraftContent(message.content ?? '');
  }, [editing, message.content]);

  const openAttachmentPreview = (
    fileName: string,
    displaySrc: string,
    localPath: string,
    fileIndex: number
  ) => {
    if (!displaySrc) return;
    const gIdx =
      conversationGallery && onOpenConversationGallery
        ? findConversationGalleryIndex(conversationGallery, message.id, fileIndex)
        : -1;
    if (gIdx >= 0) {
      onOpenConversationGallery!(message.id, fileIndex);
      return;
    }
    setPreview({ src: displaySrc, localPath, defaultFileName: fileName });
  };

  const downloadAttachmentCopy = async (
    e: React.MouseEvent,
    localPath: string,
    fileName: string,
    displaySrc?: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const src =
      (displaySrc && displaySrc.trim()) ||
      ((localPath || '').trim() ? localFileProtocolUrl(localPath) : '');
    try {
      await downloadDisplayImage({
        src,
        sourceLocalPath: (localPath || '').trim(),
        defaultFileName: fileName || 'image.png',
      });
    } catch (err) {
      if (err instanceof DownloadLocalFileError) {
        showError(
          err.code === 'path_empty'
            ? 'message.downloadPathEmpty'
            : 'message.downloadSourceMissing'
        );
        return;
      }
      console.warn('[image-download] failed', fileName);
      showError('message.imageDownloadFailed');
    }
  };

  const openAttachmentFile = async (localPath: string) => {
    try {
      const result = await window.electron.openLocalFile({ path: localPath });
      if (!result.ok) {
        showError('message.fileOpenFailed', { detail: result.error || '' });
      }
    } catch (error) {
      showError('message.fileOpenFailed', {
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  };



  const isThoughtStreaming =
    message.role === 'assistant' &&
    conversationStreaming &&
    !!streamingAssistantId &&
    message.id === streamingAssistantId;

  /** 超长截断（展示与导出共用）；复制按钮仍取完整原文 */
  const capAssistantText = (raw: string): string =>
    raw.length > MAX_ASSISTANT_PREPROCESS_CHARS
      ? `${raw.slice(0, MAX_ASSISTANT_PREPROCESS_CHARS)}\n\n${t('message.contentTruncated')}`
      : raw;

  /** 展示正文：流式与完成后均剔除生图工具 JSON 并走实时分块 Markdown 排版 */
  const assistantDisplayBody = useMemo(
    () => {
      if (message.role !== 'assistant') return '';
      const raw = message.content ?? '';
      return stripGenerateImageArtifactsForDisplay(capAssistantText(raw));
    },
    [message.role, message.id, message.content]
  );
  const assistantExportBody = useMemo(
    () => {
      if (message.role !== 'assistant') return '';
      const raw = message.exportHint?.sourceContent ?? message.content ?? '';
      if (isThoughtStreaming) return capAssistantText(raw);
      return stripGenerateImageArtifactsForDisplay(raw);
    },
    [message.role, message.id, message.content, message.exportHint?.sourceContent, isThoughtStreaming]
  );

  const handleCopy = async () => {
    const text =
      message.role === 'user'
        ? (message.content ?? '')
        : stripGenerateImageArtifactsForDisplay(message.content ?? '');
    try {
      await window.electron.setClipboardText(text);
      setCopied(true);
      return;
    } catch (electronError) {
      console.warn('Electron 剪贴板复制失败，尝试浏览器剪贴板', electronError);
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch (e) {
      console.warn('复制失败', e);
    }
  };

  const handleSaveExport = async (format: DocumentFormat) => {
    const raw = message.role === 'assistant' ? assistantExportBody : (message.content ?? '');
    const content = raw;
    /** 文件名优先取回复标题/首行，避免「# === Sheet 1_ ...」这类把 Markdown 语法当文件名的结果 */
    const base = documentArtifactBaseNameFromContent(content, `reply-${message.timestamp}`).slice(0, 60);
    try {
      const result = await window.electron.saveAssistantExport({ format, content, defaultBaseName: base });
      if (!result.ok && result.error) showError('common.operationFailed', { detail: result.error });
    } catch (e) { showError('common.operationFailed', { detail: e instanceof Error ? e.message : String(e) }); }
  };

  const standaloneCode =
    message.role !== 'user' &&
    !isThoughtStreaming &&
    !(message.files && message.files.length > 0) &&
    looksLikeStandaloneCodeSnippet(assistantDisplayBody);
  const showDocumentGeneratingPlaceholder =
    message.role === 'assistant' &&
    message.exportHint?.document &&
    message.exportHint.status === 'generating' &&
    !message.files?.length;
  const hideBodyForDocumentThinking =
    message.role === 'assistant' &&
    message.exportHint?.document &&
    message.exportHint.status === 'thinking' &&
    !message.files?.length &&
    !assistantDisplayBody.trim();
  const reasoningTrimmed = (message.reasoning ?? '').trim();
  const hasReasoningContent = reasoningTrimmed.length > 0;
  const showDocDraftingTerminalStripe = hideBodyForDocumentThinking && !hasReasoningContent;
  const mergedImageGenProgress = imageGenProgress ?? message.imageGenProgress;
  const showImageGeneratingPlaceholder =
    message.role === 'assistant' && mergedImageGenProgress != null;
  /** 深色「终端」条仅承载文档起草/写入，与生图占位分离 */
  const assistantDocTerminalActive =
    showDocumentGeneratingPlaceholder || showDocDraftingTerminalStripe;
  const markdownBody =
    assistantDisplayBody.length > MAX_MARKDOWN_RENDER_CHARS
      ? `${assistantDisplayBody.slice(0, MAX_MARKDOWN_RENDER_CHARS)}\n\n${t('message.contentTruncated')}`
      : assistantDisplayBody;
  const generatedDocumentFormats = new Set<DocumentFormat>();
  for (const file of message.files ?? []) {
    if (file.type.startsWith('image/') || file.type.startsWith('video/')) continue;
    const ext = file.name.match(/\.([^.]+)$/)?.[1]?.toLowerCase();
    if (ext && DOCUMENT_FORMATS.includes(ext as DocumentFormat)) {
      generatedDocumentFormats.add(ext as DocumentFormat);
    }
  }
  const hasReadyDocumentFiles =
    message.role === 'assistant' &&
    message.exportHint?.document === true &&
    generatedDocumentFormats.size > 0;
  const cannedReadyText = new Set([
    t('chat.documentReady').trim(),
    t('document.ready').trim(),
    '文件已生成',
    '文档已生成',
    'File generated',
    'Document generated',
  ]);
  const hideCannedDocumentReadyBody =
    hasReadyDocumentFiles && cannedReadyText.has(assistantDisplayBody.trim().replace(/[.。，,].*$/, ''));
  const renderedMarkdownBody = hideCannedDocumentReadyBody ? '' : markdownBody;
  const hasExportableAssistantText =
    message.role === 'assistant' && !isThoughtStreaming && !showInlineStreamPlaceholder && assistantExportBody.trim().length > 0;
  /** 输入期间无需反复扫描增长中的全文；完整导出选项在结束后一次计算。 */
  const hasMarkdownTable = !isThoughtStreaming && assistantExportBody.trim().length > 0 && markdownContainsPipeTable(assistantExportBody);
  const documentExportFormats: DocumentFormat[] = (() => {
    if (!message.exportHint?.document) return [];
    const base: DocumentFormat[] = message.exportHint?.formats ?? ['md', 'docx', 'pdf', 'xlsx'];
    /** 含 markdown 表格时把 xlsx 列入可选导出（用户上传表格/AI 给表格时希望用 Excel） */
    return hasMarkdownTable && !base.includes('xlsx') ? [...base, 'xlsx'] : base;
  })();
  const showExportPanel = !hasReadyDocumentFiles && !standaloneCode && hasExportableAssistantText && !showDocumentGeneratingPlaceholder && !showImageGeneratingPlaceholder && (documentExportFormats.length > 0 || hasMarkdownTable);
  const exportFormats: DocumentFormat[] = [...new Set<DocumentFormat>([...documentExportFormats, ...(hasMarkdownTable ? ['xlsx' as const] : [])])];

  /** D1: 常驻导出菜单——任意回答可开；不可用格式灰显并给原因 */
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuItems: Array<{ format: DocumentFormat; available: boolean; reason: string }> = [
    { format: 'md', available: true, reason: '' },
    { format: 'docx', available: exportFormats.includes('docx'), reason: t('chat.export.needDocument') },
    { format: 'pdf', available: exportFormats.includes('pdf'), reason: t('chat.export.needDocument') },
    { format: 'xlsx', available: hasMarkdownTable, reason: t('chat.export.needTable') },
  ];
  const artifactExportFormats = hasReadyDocumentFiles
    ? DOCUMENT_FORMATS.filter((format) => !generatedDocumentFormats.has(format))
    : [];


  /** 以上为助手展示/导出正文（已剔除生图工具 JSON） */

  return (
    <>
      <div className={`flex ${isUser ? 'justify-end' : 'justify-start'} group mb-4`}>
        {selectionMode ? (
          <button
            type="button"
            onClick={() => onToggleSelect?.(message.id)}
            className={`mt-2 mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
              selected
                ? 'text-primary-600 dark:text-primary-300'
                : 'text-stone-400 hover:bg-stone-200 hover:text-stone-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200'
            }`}
            title={t('message.selectTitle')}
            aria-label={t('message.selectTitle')}
          >
            {selected ? <FiCheckSquare size={17} /> : <FiSquare size={17} />}
          </button>
        ) : null}
        {isUser ? (
          <div className="flex w-fit max-w-[80%] flex-col gap-1.5">
            <div className="flex flex-row-reverse items-start gap-3">
              {/** 用户头像：与气泡同系的青绿圆底 + 聊天图标，水平镜像以与 AI 区对称；与应用 Dock 主图标无关 */}
              <div
                className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-500 to-teal-600 text-white shadow-sm -scale-x-100"
                title={t('message.user')}
                role="img"
                aria-label={t('message.user')}
              >
                <FiMessageSquare size={16} aria-hidden />
          </div>
              <div className="flex min-w-0 max-w-full flex-col items-stretch">
                <div
                  className={`px-5 py-3.5 rounded-2xl shadow-sm leading-relaxed max-w-full min-w-0
                  bg-gradient-to-br from-primary-500 to-primary-600 text-white rounded-tr-sm border border-primary-400/30`}
                >
              {message.files && message.files.length > 0 && (
                    <div className="mb-2">
                      <AttachmentGrid
                        files={message.files}
                        tone="user"
                        onPreviewImage={openAttachmentPreview}
                        onDownload={downloadAttachmentCopy}
                      />
                </div>
              )}
                  {editing ? (
                    <div className="flex min-w-[min(420px,70vw)] flex-col gap-2">
                      <textarea
                        value={draftContent}
                        onChange={(e) => setDraftContent(e.target.value)}
                        className="min-h-[5.5rem] w-full resize-y rounded-lg border border-white/45 bg-white/95 px-3 py-2 text-sm leading-relaxed text-stone-900 shadow-inner outline-none focus:border-white focus:ring-2 focus:ring-white/55 dark:bg-slate-950/95 dark:text-slate-50"
                        autoFocus
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={onCancelEdit}
                          className="rounded-md bg-white/15 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/25"
                        >
                          {t('chat.cancelEdit')}
                        </button>
                        <button
                          type="button"
                          disabled={!draftContent.trim()}
                          onClick={() => onSubmitEdit?.(message, draftContent)}
                          className="rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-primary-700 shadow-sm hover:bg-primary-50 disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          {t('chat.send')}
                        </button>
                      </div>
                    </div>
                  ) : (
              <div className="whitespace-pre-wrap text-sm break-words">{message.content}</div>
                  )}
                </div>
                {/** 与气泡同宽；日期最右，复制/重发在左、悬停显示 */}
                <div className="mt-1.5 flex w-full min-w-0 items-center justify-end gap-2 text-[10px] text-stone-500/85 dark:text-slate-500">
                  <div className="flex min-w-0 items-center gap-2 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      onClick={handleCopy}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-stone-200/80 hover:text-primary-500 dark:hover:bg-slate-800"
                      type="button"
                    title={t('message.copyTitle')}
                    aria-label={t('message.copyTitle')}
                  >
                      {copied ? <FiCheck size={13} className="text-emerald-500" /> : <FiCopy size={12} />}
                    </button>
                    <div className="relative shrink-0">
                      <button
                        onClick={() => setExportMenuOpen((v) => !v)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-stone-200/80 hover:text-primary-500 dark:hover:bg-slate-800"
                        type="button"
                        title={t('chat.export.menuTitle')}
                        aria-label={t('chat.export.menuTitle')}
                      >
                        <FiDownload size={12} />
                      </button>
                      {exportMenuOpen && (
                        <>
                          <div className="fixed inset-0 z-30" onClick={() => setExportMenuOpen(false)} />
                          <div className="absolute bottom-full right-0 z-40 mb-1 w-48 overflow-hidden rounded-lg border border-stone-300/70 bg-white shadow-lg dark:border-slate-600/70 dark:bg-slate-900">
                            {exportMenuItems.map((f) => (
                              <button
                                key={f.format}
                                type="button"
                                disabled={!f.available}
                                onClick={() => { setExportMenuOpen(false); void handleSaveExport(f.format); }}
                                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs text-stone-700 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-800"
                                title={f.available ? '' : f.reason}
                              >
                                <span>{f.format.toUpperCase()}</span>
                                {!f.available && <span className="truncate text-[9px] text-stone-400 dark:text-slate-500">{f.reason}</span>}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                    {onEdit && !selectionMode && !editing ? (
                      <button
                        onClick={() => onEdit(message)}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-stone-200/80 hover:text-primary-500 dark:hover:bg-slate-800"
                        type="button"
                        title={t('message.editTitle')}
                        aria-label={t('message.editTitle')}
                      >
                        <FiEdit2 size={12} />
                      </button>
                    ) : null}
                    {!selectionMode ? (
                      <button
                        onClick={() => onStartSelect?.(message.id)}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-stone-200/80 hover:text-primary-500 dark:hover:bg-slate-800"
                        type="button"
                        title={t('message.selectTitle')}
                        aria-label={t('message.selectTitle')}
                      >
                        <FiCheckSquare size={12} />
                      </button>
                    ) : null}
                  </div>
                  {branchNav ? (
                    <div className="flex shrink-0 items-center gap-0.5 tabular-nums">
                      <button
                        type="button"
                        disabled={branchNav.index <= 1}
                        onClick={branchNav.onPrev}
                        className="inline-flex h-5 w-5 items-center justify-center rounded disabled:opacity-35"
                        title={branchNav.prevLabel}
                        aria-label={branchNav.prevLabel}
                      >
                        <FiChevronLeft size={12} />
                      </button>
                      <span>
                        {branchNav.index}/{branchNav.total}
                      </span>
                      <button
                        type="button"
                        disabled={branchNav.index >= branchNav.total}
                        onClick={branchNav.onNext}
                        className="inline-flex h-5 w-5 items-center justify-center rounded disabled:opacity-35"
                        title={branchNav.nextLabel}
                        aria-label={branchNav.nextLabel}
                      >
                        <FiChevronRight size={12} />
                      </button>
                    </div>
                  ) : null}
                  <span className="shrink-0 tabular-nums text-right">{formatMessageTime(message.timestamp)}</span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex max-w-[80%] flex-row">
            <div className="mr-3 mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-sm">
              <FiMessageSquare size={16} />
            </div>
            <div className="flex min-w-0 max-w-full flex-1 flex-col items-stretch">
              <div className="max-w-full rounded-2xl rounded-tl-sm border border-stone-300/45 bg-stone-100 px-5 py-3.5 text-stone-800 shadow-sm leading-relaxed dark:border-white/5 dark:bg-slate-800 dark:text-slate-100">
                {hasReasoningContent ? (
                  <AssistantReasoningCollapsible
                    reasoning={message.reasoning ?? ''}
                    isThoughtStreaming={isThoughtStreaming}
                    hasAnswerContent={renderedMarkdownBody.trim().length > 0}
                    startedAt={replyStartedAt ?? message.timestamp}
                    totalElapsedMs={message.meta?.elapsedMs}
                    locale={locale}
                    t={t}
                  />
                ) : null}
                {assistantDocTerminalActive ? (
                  <div className="assistant-stream-terminal mb-3 space-y-3 overflow-hidden rounded-lg border border-emerald-900/38 bg-terminal px-3 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] dark:border-emerald-500/26">
                    {showDocDraftingTerminalStripe ? (
                      <p className="m-0 text-[11px] leading-relaxed text-stone-400 dark:text-slate-500" role="status">
                        {t('chat.documentDraftingTerminal')}
                      </p>
                    ) : null}
                    {showDocumentGeneratingPlaceholder ? <DocumentGeneratingPlaceholder t={t} /> : null}
                  </div>
                ) : null}
                {showInlineStreamPlaceholder && !hasReasoningContent ? (
                  <div className="pt-0.5">
                    <InlineStreamDots />
                  </div>
                ) : null}
                {standaloneCode ? (
                  <div className="overflow-hidden rounded-lg border border-stone-300/60 bg-codeLight shadow-inner dark:border-slate-600/50 dark:bg-slate-900/90">
                    <div className="flex items-center justify-between border-b border-stone-300/50 bg-stone-200/85 px-3 py-1.5 text-[11px] text-stone-600 dark:border-slate-600/50 dark:bg-slate-800/90 dark:text-slate-400">
                      <span className="font-medium opacity-90">{t('message.codeSnippetBadge')}</span>
                      <button
                        type="button"
                        className="rounded px-2 py-0.5 font-medium text-primary-700 hover:bg-white/70 dark:text-primary-300 dark:hover:bg-slate-700/85"
                        title={t('message.copyCodeBlock')}
                        onClick={() => void handleCopy()}
                      >
                        {t('message.copyCodeBlock')}
                      </button>
                    </div>
                    <pre className="m-0 max-h-[min(70vh,520px)] overflow-auto whitespace-pre-wrap break-words px-3 py-2.5 font-mono text-[13px] leading-relaxed text-stone-900 dark:text-slate-100">
                      {assistantDisplayBody}
                    </pre>
                  </div>
                ) : showInlineStreamPlaceholder || hideBodyForDocumentThinking ? null : (
                  renderedMarkdownBody ? (
                    <MarkdownContent
                      text={renderedMarkdownBody}
                      copyCodeLabel={t('message.copyCodeBlock')}
                      streaming={isThoughtStreaming}
                    />
                  ) : null
                )}
                {message.meta?.privacyProtectedCount && message.meta.privacyProtectedCount > 0 ? (
                  <div
                    data-testid="privacy-protected-badge"
                    className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/80 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-300"
                    title="发送云端前已在本地自动脱敏并在回传时实时还原，本地不记录明文日志"
                  >
                    已本地脱敏保护 {message.meta.privacyProtectedCount} 项敏感实体
                  </div>
                ) : null}
                {message.meta?.professionalPack ? <ProfessionalPackCard {...message.meta.professionalPack} /> : message.meta?.legalIntake ? <ProfessionalPackCard packId="lawyer-cn" taskId={message.meta.legalIntake.taskId} status={message.meta.legalIntake.status} currentStep={message.meta.legalIntake.currentStep} /> : null}
                {message.knowledge ? <KnowledgeCitations knowledge={message.knowledge} /> : null}
                <DocumentArtifactStatus message={message} />
                {showExportPanel ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-stone-200 bg-stone-50/70 p-2.5 dark:border-slate-700 dark:bg-slate-800/50">
                    <span className="mr-1 text-xs text-stone-500 dark:text-slate-400">{t('document.saveAs')}</span>
                    {exportFormats.map(format => <button key={format} type="button" onClick={() => void handleSaveExport(format)} className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:border-stone-400 hover:bg-stone-100 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200">
                      <FiDownload size={12} />{{ docx: 'Word', pdf: 'PDF', xlsx: 'Excel', md: 'Markdown', txt: 'TXT', csv: 'CSV' }[format]}
                    </button>)}
                  </div>
                ) : null}
                {showImageGeneratingPlaceholder && mergedImageGenProgress ? (
                  <div className="mt-3">
                    <ImageGeneratingPlaceholder
                      progress={mergedImageGenProgress}
                      files={message.files}
                      openAttachmentPreview={openAttachmentPreview}
                      downloadAttachmentCopy={downloadAttachmentCopy}
                      t={t}
                    />
                  </div>
                ) : null}
                {message.files && message.files.length > 0 && !showImageGeneratingPlaceholder && (
                  <div
                    className={
                      !(showInlineStreamPlaceholder ||
                        standaloneCode ||
                        renderedMarkdownBody.trim() ||
                        (isThoughtStreaming || (message.reasoning ?? '').trim().length > 0))
                        ? ''
                        : 'mt-3'
                    }
                  >
                    <AttachmentGrid
                      files={message.files}
                      tone="assistant"
                      onPreviewImage={openAttachmentPreview}
                      onDownload={downloadAttachmentCopy}
                      onOpen={openAttachmentFile}
                      exportFormats={artifactExportFormats}
                      onExport={handleSaveExport}
                    />
                  </div>
                )}
              </div>
              {/** AI：日期/模型居左，复制在日期右侧，悬停显示复制 */}
              <div className="mt-1.5 flex w-full min-w-0 items-center justify-start gap-2 px-1 text-[10px] text-stone-500/85 dark:text-slate-500">
                <div className="min-w-0 shrink-0 text-left">
                  <span className="shrink-0 tabular-nums">{formatMessageTime(message.timestamp)}</span>
                  {message.model && <span className="opacity-80"> · {message.model}</span>}
                  {!hasReasoningContent &&
                  !isThoughtStreaming &&
                  typeof message.meta?.elapsedMs === 'number' &&
                  Number.isFinite(message.meta.elapsedMs) ? (
                    <span data-testid="reply-total-elapsed" className="tabular-nums opacity-80">
                      {' · '}
                      {t('chat.totalElapsed', {
                        time: formatElapsedDuration(message.meta.elapsedMs, locale),
                      })}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                  <button
                    onClick={handleCopy}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-stone-200/80 hover:text-primary-500 dark:hover:bg-slate-800"
                    type="button"
                    title={t('message.copyTitle')}
                    aria-label={t('message.copyTitle')}
                  >
                    {copied ? <FiCheck size={13} className="text-emerald-500" /> : <FiCopy size={12} />}
                  </button>
                  {onRegenerate && !selectionMode ? (
                    <button
                      onClick={() => onRegenerate(message)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-stone-200/80 hover:text-primary-500 dark:hover:bg-slate-800"
                      type="button"
                      title={regenerateLabel || t('chat.regenerate')}
                      aria-label={regenerateLabel || t('chat.regenerate')}
                    >
                      <FiRefreshCw size={12} />
                    </button>
                  ) : null}
                  {!selectionMode ? (
                    <button
                      onClick={() => onStartSelect?.(message.id)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-stone-200/80 hover:text-primary-500 dark:hover:bg-slate-800"
                      type="button"
                      title={t('message.selectTitle')}
                      aria-label={t('message.selectTitle')}
                    >
                      <FiCheckSquare size={12} />
                    </button>
                  ) : null}
                </div>
                {branchNav ? (
                  <div className="ml-auto flex shrink-0 items-center gap-0.5 tabular-nums">
                    <button
                      type="button"
                      disabled={branchNav.index <= 1}
                      onClick={branchNav.onPrev}
                      className="inline-flex h-5 w-5 items-center justify-center rounded disabled:opacity-35"
                      title={branchNav.prevLabel}
                      aria-label={branchNav.prevLabel}
                    >
                      <FiChevronLeft size={12} />
                    </button>
                    <span>
                      {branchNav.index}/{branchNav.total}
                    </span>
                    <button
                      type="button"
                      disabled={branchNav.index >= branchNav.total}
                      onClick={branchNav.onNext}
                      className="inline-flex h-5 w-5 items-center justify-center rounded disabled:opacity-35"
                      title={branchNav.nextLabel}
                      aria-label={branchNav.nextLabel}
                    >
                      <FiChevronRight size={12} />
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </div>
      {preview && (
        <ImagePreviewModal
          src={preview.src}
          onClose={() => setPreview(null)}
          alt={t('message.imageAlt')}
          localPath={preview.localPath}
          defaultFileName={preview.defaultFileName}
        />
      )}
    </>
  );
};

/**
 * memo 化：流式更新最后一条消息时，避免已完成消息重渲染（含 Markdown 重解析）。
 * 自定义比较：只关注影响渲染的关键 props；函数 props（onEdit 等）引用变化不触发重渲染，
 * 因为它们的行为不随消息内容变化。
 */
const MessageItem = React.memo(MessageItemBase, (prev, next) => {
  if (prev.message !== next.message) return false;
  if (prev.editing !== next.editing) return false;
  if (prev.selected !== next.selected) return false;
  if (prev.selectionMode !== next.selectionMode) return false;
  if (prev.conversationStreaming !== next.conversationStreaming) return false;
  if (prev.streamingAssistantId !== next.streamingAssistantId) return false;
  if (prev.replyStartedAt !== next.replyStartedAt) return false;
  if (prev.showInlineStreamPlaceholder !== next.showInlineStreamPlaceholder) return false;
  if (prev.imageGenProgress !== next.imageGenProgress) return false;
  if (prev.conversationGallery !== next.conversationGallery) return false;
  if (prev.branchNav?.index !== next.branchNav?.index) return false;
  if (prev.branchNav?.total !== next.branchNav?.total) return false;
  if (Boolean(prev.onRegenerate) !== Boolean(next.onRegenerate)) return false;
  return true;
});

export default MessageItem;
