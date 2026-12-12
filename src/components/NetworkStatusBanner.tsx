import React, { useEffect, useState } from 'react';
import { FiWifiOff } from 'react-icons/fi';

/**
 * 桌面端离线状态感知条：仅在断网时温和提示，告知用户本地四大 2.0 职业包与历史会话仍可离线运行。
 */
export const NetworkStatusBanner: React.FC = () => {
  const [offline, setOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false,
  );

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      data-testid="network-offline-banner"
      className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-300/70 bg-amber-50/95 px-4 py-1.5 text-xs font-medium text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/80 dark:text-amber-200"
    >
      <FiWifiOff size={13} className="shrink-0" aria-hidden />
      <span>当前处于离线状态 · 本地四大职业包引擎（财税/知产/法律/医学 2.0）与历史记录仍可离线使用，云端模型待恢复网络后可用</span>
    </div>
  );
};
