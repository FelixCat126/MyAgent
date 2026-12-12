import React from 'react';

export interface ContextMeterProps {
  stored: number;
  overhead: number;
  softLimit: number;
  fullAt: number;
  truncateRisk: boolean;
  contextUsageHintTemplate: string;
  contextSanitizeWarn: string;
}

/**
 * 上下文使用量进度条。
 * 当总长度为 0 时返回 null；否则渲染一条位于顶部的细进度条，
 * 接近上限或存在截断风险时变为橙色，并展示对应提示。
 */
export const ContextMeter: React.FC<ContextMeterProps> = ({
  stored,
  overhead,
  softLimit,
  fullAt,
  truncateRisk,
  contextUsageHintTemplate,
  contextSanitizeWarn,
}) => {
  const totalLength = stored + overhead;
  if (totalLength <= 0) return null;

  const fillPerc = Math.min((totalLength / Math.max(1, fullAt)) * 100, 100);
  const isNearLimit = fillPerc > 80;
  const softPct = Math.round(Math.min((totalLength / Math.max(1, softLimit)) * 100, 100));
  const baseHint = contextUsageHintTemplate
    .replace('{used}', String(Math.round(totalLength / 1000)))
    .replace('{limit}', String(Math.round(softLimit / 1000)))
    .replace('{pct}', String(softPct));
  const title = truncateRisk ? `${baseHint} · ${contextSanitizeWarn}` : baseHint;

  const showBadge = softPct >= 60 || truncateRisk;

  return (
    <>
      <div
        className={`absolute top-0 left-0 h-[2px] transition-all duration-300 ${
          isNearLimit || truncateRisk ? 'bg-orange-500' : 'bg-gradient-to-r from-primary-400 to-teal-500'
        }`}
        style={{ width: `${fillPerc}%` }}
        title={title}
      />
      {showBadge ? (
        <div
          data-testid="context-meter-badge"
          title={title}
          className={`pointer-events-none absolute -top-6 right-6 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium backdrop-blur-md ${
            isNearLimit || truncateRisk
              ? 'border-orange-300/80 bg-orange-50/95 text-orange-700 dark:border-orange-700/60 dark:bg-orange-950/85 dark:text-orange-300'
              : 'border-stone-300/80 bg-white/90 text-stone-600 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-300'
          }`}
        >
          <span>上下文 {Math.round(totalLength / 1000)}k/{Math.round(softLimit / 1000)}k ({softPct}%)</span>
          {truncateRisk ? <span>· 建议新建对话</span> : null}
        </div>
      ) : null}
    </>
  );
};
