import { useChatStore } from '../../store/chatStore';
import { globalMemoryIndex } from './globalMemoryIndex';
import { useGlobalMemoryStore } from './globalMemoryStore';

const UPDATE_DELAY_MS = 250;
let users = 0;
let disposeShared: (() => void) | undefined;

/** One idle, coalescing subscription for every desktop/remote conversation. */
export function startGlobalMemoryRuntime(): () => void {
  users++;
  if (!disposeShared) {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const update = (): void => {
      timer = undefined;
      if (disposed || !useGlobalMemoryStore.getState().enabled) return;
      const chat = useChatStore.getState();
      const busySessionIds = new Set([...chat.loadingSessionIds, ...chat.compressingSessionIds]);
      try {
        void globalMemoryIndex.syncSessions(chat.sessions, { busySessionIds }).catch(() => {
          // Memory is optional: a failed index never blocks or retries a model request.
        });
      } catch { /* A synchronous storage failure is optional too. */ }
    };
    const schedule = (): void => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      if (!useGlobalMemoryStore.getState().enabled) {
        globalMemoryIndex.clear();
        return;
      }
      timer = setTimeout(update, UPDATE_DELAY_MS);
    };
    const removeChat = useChatStore.subscribe((next, previous) => {
      if (next.sessions !== previous.sessions || next.loadingSessionIds !== previous.loadingSessionIds ||
          next.compressingSessionIds !== previous.compressingSessionIds) schedule();
    });
    const removeSettings = useGlobalMemoryStore.subscribe((next, previous) => {
      if (next.enabled !== previous.enabled || next.excludedSessionIds !== previous.excludedSessionIds ||
          next.forgottenSources !== previous.forgottenSources) schedule();
    });
    schedule();
    disposeShared = () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      removeChat();
      removeSettings();
      globalMemoryIndex.clear();
    };
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--users === 0) {
      disposeShared?.();
      disposeShared = undefined;
    }
  };
}
