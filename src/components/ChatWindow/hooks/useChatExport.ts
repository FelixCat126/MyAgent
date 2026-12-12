import { sessionToHtml, sessionToMarkdown } from '../../../utils/exportChat';
import { sanitizeFileBaseName } from '../../../utils/fileDownload';
import { showError, showWarning } from '../../../store/errorStore';
import type { ChatSession } from '../../../types';

export async function exportChatSessionFile(
  currentSession: ChatSession | undefined,
  kind: 'md' | 'html' | 'zip',
): Promise<void> {
  if (!currentSession) return;
  const safe = sanitizeFileBaseName(currentSession.title, 'export');
  if (kind === 'zip') {
    const result = await window.electron.exportSession({
      sessionId: currentSession.id,
      defaultName: safe,
      session: {
        id: currentSession.id,
        title: currentSession.title,
        createdAt: currentSession.createdAt,
        updatedAt: currentSession.updatedAt,
        messages: currentSession.messages,
        activeLeafId: currentSession.activeLeafId ?? null,
      },
    });
    if (!result.ok) {
      if (result.canceled) return;
      showError('chat.export.zipFailed', { detail: result.error });
      return;
    }
    if (result.warnings.length > 0) {
      showWarning('chat.export.zipPartial', { count: result.warnings.length });
    }
    return;
  }
  const content = kind === 'md' ? sessionToMarkdown(currentSession) : sessionToHtml(currentSession);
  const ext = kind === 'md' ? 'md' : 'html';
  await window.electron.saveTextFile({
    defaultName: `${safe}.${ext}`,
    content,
    filters:
      kind === 'md'
        ? [{ name: 'Markdown', extensions: ['md'] }]
        : [{ name: 'HTML', extensions: ['html', 'htm'] }],
  });
}
