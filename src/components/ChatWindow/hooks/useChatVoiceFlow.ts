import { useCallback, useMemo, useRef } from 'react';
import { useModelStore } from '../../../store/modelStore';
import { useSettingStore } from '../../../store/settingStore';
import { useWebSpeechDictation, type SpeechApiTranscribeConfig } from '@/hooks/useWebSpeechDictation';
import { useVoiceWake } from '@/hooks/useVoiceWake';
import { useMainWindowFocused } from '@/hooks/useMainWindowFocused';
import { useSystemTtsAvailable } from '@/hooks/useSystemTtsAvailable';
import { speakText } from '@/utils/speakText';
import type { StreamingSpeechReader } from '@/utils/streamingSpeech';
import type { Locale } from '../../../i18n/types';

export interface UseChatVoiceFlowArgs {
  uiLocale: Locale;
  speechInputEnabled: boolean;
  voiceWakeEnabled: boolean;
  voiceWakePhrase: string;
  voiceManualPause: boolean;
  voiceReplySpeaking: boolean;
  isSessionBusy: boolean;
  inputSyncRef: React.MutableRefObject<string>;
  inputAreaRef: React.RefObject<HTMLTextAreaElement>;
  imeComposingRef: React.MutableRefObject<boolean>;
  handleSendRef: React.MutableRefObject<() => void>;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  setVoiceReplySpeaking: (speaking: boolean) => void;
  setVoiceAwake: (awake: boolean) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export function useChatVoiceFlow({
  uiLocale,
  speechInputEnabled,
  voiceWakeEnabled,
  voiceWakePhrase,
  voiceManualPause,
  voiceReplySpeaking,
  isSessionBusy,
  inputSyncRef,
  inputAreaRef,
  imeComposingRef,
  handleSendRef,
  setInput,
  setVoiceReplySpeaking,
  setVoiceAwake,
  t,
}: UseChatVoiceFlowArgs) {
  const systemTtsAvailable = useSystemTtsAvailable(uiLocale);
  const ttsPlaybackReady = systemTtsAvailable === true;

  const sendFromVoiceWakeRef = useRef(false);
  const speechReaderRef = useRef<StreamingSpeechReader | null>(null);
  const voiceWakeStartAbortRef = useRef<AbortController | null>(null);
  const voiceWakeLoopRef = useRef(false);

  const cancelVoiceReply = useCallback(() => {
    voiceWakeStartAbortRef.current?.abort();
    voiceWakeStartAbortRef.current = null;
    speechReaderRef.current?.cancel();
    try { window.speechSynthesis?.cancel(); } catch {}
    speechReaderRef.current = null;
    setVoiceReplySpeaking(false);
  }, [setVoiceReplySpeaking]);

  const consumeVoiceWakeReply = useCallback((): boolean => {
    if (!ttsPlaybackReady) return false;
    if (!useSettingStore.getState().voiceReplyEnabled) return false;
    if (!voiceWakeLoopRef.current) return false;
    voiceWakeLoopRef.current = false;
    return true;
  }, [ttsPlaybackReady]);

  const onDictationEnded = useCallback(({ autoSend, transcript }: { autoSend: boolean; transcript: string }) => {
    if (!autoSend || !transcript) return;
    voiceWakeLoopRef.current = true;
    sendFromVoiceWakeRef.current = true;
    setInput(transcript);
    window.setTimeout(() => {
      handleSendRef.current();
    }, 50);
  }, [handleSendRef, setInput]);

  const speechLabels = useMemo(
    () => ({
      notSupported: t('chat.speechNotSupported'),
      needMic: t('chat.speechNeedMic'),
      startFailed: t('chat.speechStartFailed'),
      networkOrService: t('chat.speechNetwork'),
      noSpeech: t('chat.speechNoSpeech'),
      genericError: t('chat.speechGenericError'),
      transcribeFailed: t('chat.speechTranscribeFailed'),
      transcribeDenied: t('chat.speechMicDenied'),
    }),
    [t]
  );

  const getApiTranscribeConfig = useCallback((): SpeechApiTranscribeConfig | null => {
    const m = useModelStore.getState().getActiveModel();
    if (!m) return null;
    const key = (m.apiKey ?? '').trim();
    if (!key) return null;
    if (m.provider !== 'openai' && m.provider !== 'custom') return null;
    return { apiUrl: m.apiUrl, apiKey: key, provider: m.provider };
  }, []);

  /** 火山 ASR 配置读取（听写与唤醒共用） */
  const getVolcAsrConfig = useCallback(() => {
    const s = useSettingStore.getState();
    if (!s.speechInputEnabled) return null;
    return {
      appKey: s.volcAsrAppKey,
      accessKey: s.volcAsrAccessKey,
      resourceId: s.volcAsrResourceId,
    };
  }, []);

  const speechDictation = useWebSpeechDictation({
    inputValueRef: inputSyncRef,
    textareaRef: inputAreaRef,
    setInput,
    uiLocale,
    disabled: isSessionBusy || !speechInputEnabled,
    isImeComposing: () => imeComposingRef.current,
    labels: speechLabels,
    getVolcAsrConfig,
    getApiTranscribeConfig,
    onDictationEnded,
  });

  const windowFocused = useMainWindowFocused();

  const voiceWake = useVoiceWake({
    enabled: speechInputEnabled && voiceWakeEnabled && !voiceManualPause,
    phrase: voiceWakePhrase,
    uiLocale,
    paused:
      isSessionBusy ||
      speechDictation.listening ||
      speechDictation.starting ||
      voiceReplySpeaking ||
      !windowFocused,
    getVolcAsrConfig,
    onWake: () => {
      voiceWakeStartAbortRef.current?.abort();
      const controller = new AbortController();
      voiceWakeStartAbortRef.current = controller;
      setVoiceAwake(true);
      /** TTS 期间仅预拉麦克风；火山 WebSocket 在 TTS 结束后立即建连并推流 */
      const micPrep = speechDictation.prepareWakeMic();
      void (async () => {
        await Promise.all([
          micPrep,
          ttsPlaybackReady
            ? speakText(t('chat.voiceWakeAck'), uiLocale, { tailSilenceMs: 0, signal: controller.signal })
            : Promise.resolve(),
        ]);
        if (!controller.signal.aborted) speechDictation.start({ fromWake: true });
      })();
    },
  });

  return {
    systemTtsAvailable,
    sendFromVoiceWakeRef,
    speechReaderRef,
    voiceWakeLoopRef,
    cancelVoiceReply,
    consumeVoiceWakeReply,
    speechDictation,
    voiceWake,
  };
}
