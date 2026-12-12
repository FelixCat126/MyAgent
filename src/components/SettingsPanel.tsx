import { ModelSettingsHub } from '../features/modelHub/ModelSettingsHub';
import React, { useEffect } from 'react';
import { useSettingStore } from '../store/settingStore';
import { KnowledgeSection } from './settings/KnowledgeSection';
import { AppSection } from './settings/AppSection';
import { useI18n } from '../hooks/useI18n';
import { useSystemTtsAvailable } from '@/hooks/useSystemTtsAvailable';
import { useMediaInputAvailability } from '@/hooks/useMediaInputAvailability';
import { ConfigSection } from './settings/ConfigSection';
import { EntitlementCenter } from '../features/entitlement/EntitlementCenter';
import { FiActivity } from 'react-icons/fi';

/**
 * 设置面板：仅负责跨域共享的硬件可用性检测 + 媒体守卫 useEffect，
 * 然后把 `cardShell` / `t` / `locale` / 媒体信息分发给 4 个自管理状态的子组件。
 *
 * 状态拆分原则：
 *  - 折叠态、表单、索引、网关等局部 useState 已全部下放到对应子组件
 *  - 本组件只持有：t / locale、systemTtsAvailable、cameraMissing / microphoneMissing、cardShell
 *  - 媒体守卫 useEffect（硬件缺失时强制关闭对应开关）保留在本组件，因为它跨多个 store 字段，
 *    且依赖父组件挂载的探测 hook 结果
 */
const SettingsPanel: React.FC<{ openSection?: string }> = ({ openSection = '' }) => {
  const { t, locale } = useI18n();
  const systemTtsAvailable = useSystemTtsAvailable(locale);
  const {
    speechInputEnabled,
    setSpeechInputEnabled,
    voiceWakeEnabled,
    setVoiceWakeEnabled,
    voiceReplyEnabled,
    setVoiceReplyEnabled,
    gestureControlEnabled,
    setGestureControlEnabled,
  } = useSettingStore();

  /**
   * 硬件可用性检测：物理缺失则强制关闭对应开关，避免在无硬件环境下被意外激活。
   * - 摄像头缺失 → 手势/视觉识别关闭并禁用
   * - 麦克风缺失 → 关闭语音输入与唤醒；系统播报不依赖麦克风
   */
  const mediaAvail = useMediaInputAvailability();
  const cameraMissing = mediaAvail.camera === 'missing';
  const microphoneMissing = mediaAvail.microphone === 'missing';

  useEffect(() => {
    if (systemTtsAvailable === false && voiceReplyEnabled) {
      setVoiceReplyEnabled(false);
    }
  }, [systemTtsAvailable, voiceReplyEnabled, setVoiceReplyEnabled]);

  useEffect(() => {
    if (cameraMissing && gestureControlEnabled) setGestureControlEnabled(false);
  }, [cameraMissing, gestureControlEnabled, setGestureControlEnabled]);

  useEffect(() => {
    if (!microphoneMissing) return;
    if (speechInputEnabled) setSpeechInputEnabled(false);
    if (voiceWakeEnabled) setVoiceWakeEnabled(false);

  }, [
    microphoneMissing,
    speechInputEnabled,
    setSpeechInputEnabled,
    voiceWakeEnabled,
    setVoiceWakeEnabled,
    voiceReplyEnabled,
    setVoiceReplyEnabled,
  ]);

  const cardShell =
    'min-w-0 rounded-xl bg-stone-50/80 dark:bg-slate-800/25';

  return (
    <div className="flex h-full flex-col bg-stone-100/95 text-stone-800 backdrop-blur-xl dark:bg-darkChrome/80 dark:text-slate-200">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-5 scrollbar-hide" data-gesture-scroll-target="settings">
        <ConfigSection id="models" title={locale === 'en' ? 'Models & services' : '模型与服务连接'} description={locale === 'en' ? 'Model providers, chat, image and video settings.' : '对话、图片、视频模型及服务连接，按需展开配置。'} defaultOpen={openSection === 'models'} requestOpen={openSection === 'models'}>
          <ModelSettingsHub cardShell={cardShell} systemTtsAvailable={systemTtsAvailable} microphoneMissing={microphoneMissing} />
        </ConfigSection>

        <ConfigSection id="lawyer" title={locale === 'en' ? 'Professional capabilities' : '职业能力'} description={locale === 'en' ? 'Enable capability packs as needed. General chat and local work remain available.' : '按需启停职业能力组件；通用对话、知识库和任务始终可用。'} requestOpen={openSection === 'lawyer'}>
          <EntitlementCenter />
        </ConfigSection>

        <ConfigSection id="knowledge" title={locale === 'en' ? 'Knowledge & local data' : '知识库与本地数据'} requestOpen={openSection === 'knowledge'}>
          <KnowledgeSection cardShell={cardShell} t={t} />
        </ConfigSection>

        <ConfigSection id="app" title={locale === 'en' ? 'App & privacy' : '应用与隐私'} requestOpen={openSection === 'app'}>
          <AppSection cameraMissing={cameraMissing} cardShell={cardShell} t={t} />
        </ConfigSection>

        <ConfigSection id="advanced" title={locale === 'en' ? 'Advanced & diagnostics' : '高级与诊断'} requestOpen={openSection === 'advanced'}>
          <section className={`${cardShell} flex flex-wrap items-center justify-between gap-4 p-4`}>
            <div><h2 className="text-sm font-semibold text-stone-800 dark:text-white">{locale === 'en' ? 'Diagnostics center' : '诊断中心'}</h2><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{locale === 'en' ? 'Health checks, model diagnostics and a redacted support ZIP.' : '健康检查、逐模型诊断与脱敏支持包。'}</p></div>
            <button type="button" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-primary-500/30 px-3 py-2 text-xs text-primary-700 hover:bg-primary-50 dark:text-primary-300 dark:hover:bg-primary-950/40" onClick={() => window.dispatchEvent(new CustomEvent('myagent-open-diagnostics'))}><FiActivity />{locale === 'en' ? 'Open' : '打开'}</button>
          </section>
        </ConfigSection>
      </div>
    </div>
  );
};

export default SettingsPanel;
