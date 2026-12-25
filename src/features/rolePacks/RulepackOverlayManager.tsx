import React, { useCallback, useEffect, useState } from 'react';

interface OverlayEntry {
  packId: string;
  ruleSetId: string;
  policyVersion: string;
  effectiveFrom: string;
  effectiveTo?: string;
  payloadSha256: string;
  keyId: string;
  verified?: boolean;
  activeNow?: boolean;
}

export const RulepackOverlayManager: React.FC = () => {
  const [items, setItems] = useState<OverlayEntry[]>([]);
  const [jsonInput, setJsonInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const canUse = typeof window !== 'undefined' && typeof window.electron?.rulepackOverlaysList === 'function';

  const refresh = useCallback(async () => {
    if (!canUse || !window.electron.rulepackOverlaysList) return;
    try {
      const list = await window.electron.rulepackOverlaysList();
      setItems(Array.isArray(list) ? list : []);
    } catch (error) {
      setStatus({ kind: 'err', text: error instanceof Error ? error.message : String(error) });
    }
  }, [canUse]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!canUse) return null;

  const handleImport = async () => {
    if (!window.electron.rulepackOverlaysImport || !jsonInput.trim()) return;
    setBusy(true);
    setStatus(null);
    try {
      const parsed = JSON.parse(jsonInput) as Record<string, unknown>;
      const res = await window.electron.rulepackOverlaysImport(parsed);
      if (!res.ok) {
        setStatus({ kind: 'err', text: res.error });
        return;
      }
      setStatus({ kind: 'ok', text: `已验签并启用微规则包 ${res.ruleSetId} v${res.policyVersion}（SHA-256: ${res.payloadSha256.slice(0, 12)}…），立即生效无需重启。` });
      setJsonInput('');
      await refresh();
    } catch (error) {
      setStatus({ kind: 'err', text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (packId: string, ruleSetId: string) => {
    if (!window.electron.rulepackOverlaysRemove) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await window.electron.rulepackOverlaysRemove({ packId, ruleSetId });
      if (!res.ok) setStatus({ kind: 'err', text: res.error || '移除失败' });
      else {
        setStatus({ kind: 'ok', text: `已移除 ${ruleSetId} 热更新覆盖，恢复使用包内 2026 基准规则。` });
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="rounded-xl border border-stone-200 p-3 dark:border-slate-700" data-testid="rulepack-overlay-manager">
      <summary className="cursor-pointer text-xs font-medium">
        微规则包热更新（Ed25519 验签 · {items.filter((i) => i.activeNow).length} 项生效中）
      </summary>
      <p className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">
        支持在不升级主程序和职业包的前提下，导入官方 Ed25519 签名的税率、LPR、尼斯分类或报告规范 JSON 覆盖包；未验证、被篡改或过期规则会被主进程自动拦截。
      </p>

      {items.length > 0 ? (
        <ul className="mt-2 space-y-1.5">
          {items.map((item) => (
            <li key={`${item.packId}-${item.ruleSetId}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-stone-50 px-2.5 py-2 text-[11px] dark:bg-slate-900/60">
              <div>
                <span className="font-medium">{item.packId}</span>
                <span className="mx-1 text-stone-400">·</span>
                <span className="font-mono">{item.ruleSetId} v{item.policyVersion}</span>
                <span className="ml-2 text-stone-400">{item.effectiveFrom}{item.effectiveTo ? ` ~ ${item.effectiveTo}` : ''}</span>
                <span className={`ml-2 rounded px-1.5 py-0.5 text-[10px] ${item.activeNow ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'}`}>
                  {item.verified === false ? '验签失效' : item.activeNow ? '生效中' : '未到/已过期'}
                </span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRemove(item.packId, item.ruleSetId)}
                className="rounded border border-stone-300 px-2 py-0.5 text-[10px] text-stone-600 hover:bg-stone-100 dark:border-slate-600 dark:text-slate-300"
              >
                恢复默认
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-[11px] text-stone-400">当前均使用职业包内置 2026 基准规则。</p>
      )}

      <textarea
        aria-label="签名微规则包 JSON"
        value={jsonInput}
        onChange={(e) => setJsonInput(e.target.value)}
        placeholder='{"schemaVersion":1,"packId":"finance-cn","ruleSetId":"CN-TAX-POLICY-2026","policyVersion":"2026.2",...}'
        className="mt-2 min-h-20 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900"
      />
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          disabled={busy || !jsonInput.trim()}
          onClick={() => void handleImport()}
          className="rounded-lg bg-cyan-600 px-2.5 py-1.5 text-xs text-white disabled:opacity-45"
        >
          {busy ? '验签中…' : '验签并导入规则覆盖'}
        </button>
      </div>
      {status ? (
        <p role="status" className={`mt-2 rounded-lg p-2 text-[11px] ${status.kind === 'ok' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300'}`}>
          {status.text}
        </p>
      ) : null}
    </details>
  );
};
