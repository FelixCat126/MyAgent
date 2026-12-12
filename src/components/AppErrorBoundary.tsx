import React from 'react';
import { APP_VERSION } from '../constants/appVersion';
import { FiAlertTriangle, FiCopy, FiRefreshCw } from 'react-icons/fi';
import { copyTextSafely } from '../utils/safeClipboard';

export interface AppErrorBoundaryProps {
  scopeName: string;
  children: React.ReactNode;
  onReset?: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  copied: boolean;
}

/**
 * 生产级局部容错边界：防止单个面板（对话流 / 会话栏 / 职业包工作台 / 设置）的异常导致整个桌面窗口白屏。
 */
export class AppErrorBoundary extends React.Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '', copied: false };
  }

  static getDerivedStateFromError(error: unknown): Partial<AppErrorBoundaryState> {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? 'Unknown render error');
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[AppErrorBoundary:${this.props.scopeName}]`, error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '', copied: false });
    this.props.onReset?.();
  };

  private handleCopy = async () => {
    const payload = `[MyAgent ${APP_VERSION} · ${this.props.scopeName}]\n${this.state.errorMessage}`;
    if (await copyTextSafely(payload)) {
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 1600);
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        role="alert"
        data-testid={`error-boundary-${this.props.scopeName}`}
        className="flex h-full min-h-[12rem] w-full flex-col items-center justify-center p-6 text-center"
      >
        <div className="max-w-md rounded-2xl border border-amber-300/80 bg-white/95 p-6 shadow-lg dark:border-amber-700/60 dark:bg-slate-900/95">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
            <FiAlertTriangle size={20} />
          </div>
          <h3 className="text-sm font-semibold text-stone-800 dark:text-slate-100">
            「{this.props.scopeName}」面板遇到渲染异常
          </h3>
          <p className="mt-1.5 break-all rounded-lg bg-stone-100 px-2.5 py-1.5 font-mono text-[11px] text-stone-600 dark:bg-slate-800 dark:text-slate-300">
            {this.state.errorMessage}
          </p>
          <p className="mt-2 text-xs text-stone-500 dark:text-slate-400">
            你的历史会话与本地职业包数据未受影响，可尝试局部恢复而不重启应用。
          </p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-700"
            >
              <FiRefreshCw size={12} /> 局部恢复重试
            </button>
            <button
              type="button"
              onClick={this.handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FiCopy size={12} /> {this.state.copied ? '已复制诊断' : '复制诊断信息'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
