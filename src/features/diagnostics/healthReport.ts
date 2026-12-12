import { APP_VERSION } from '../../constants/appVersion';
import { estimateLocalStorageUsage } from '../drafts/storageQuotaGuard';
import { getStreamTelemetrySummary } from '../telemetry/streamMetricsStore';

export interface DesktopHealthReportInput {
  appVersion?: string;
  sessionCount: number;
  modelCount: number;
  activeModelId?: string | null;
  online?: boolean;
}

/**
 * Generates a copyable, PII-free Markdown runtime health report for QA & user troubleshooting.
 */
export function buildDesktopHealthReportMarkdown(input: DesktopHealthReportInput): string {
  const storage = estimateLocalStorageUsage();
  const telemetry = getStreamTelemetrySummary();
  const online = input.online ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);

  return [
    '# MyAgent 桌面运行环境体检报告',
    '',
    `- **主程序版本**：v${input.appVersion ?? APP_VERSION}`,
    `- **网络连通状态**：${online ? '在线' : '离线（本地职业包与历史记录可用）'}`,
    `- **本地会话数量**：${input.sessionCount} 个`,
    `- **已配置模型数量**：${input.modelCount} 个（当前激活：\`${input.activeModelId ?? '未选择'}\`）`,
    `- **内置专业职业包**：4 个（财税 / 知识产权 / 法律 / 医学循证 2.0）`,
    `- **Web Storage 占用**：${(storage.totalBytes / 1024).toFixed(1)} KB（${storage.utilizationPct}%，共 ${storage.keyCount} 项${storage.nearQuota ? ' · 接近上限' : ''}）`,
    `- **流式生成遥测**：最近 ${telemetry.sampleCount} 次，成功率 ${telemetry.successRatePct}%，平均首字延迟 ${telemetry.avgTtftMs !== null ? `${telemetry.avgTtftMs} ms` : '暂无'}，平均吞吐 ${telemetry.avgTokensPerSec} tok/s`,
  ].join('\n');
}
