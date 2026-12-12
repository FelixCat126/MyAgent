import React, { useEffect, useState } from 'react';
import { FiBookOpen, FiChevronDown, FiChevronUp, FiExternalLink, FiFolder, FiMapPin } from 'react-icons/fi';
import type { MessageKnowledge } from '../../types';
import { useI18n } from '../../hooks/useI18n';
import { showError } from '../../store/errorStore';

function fileName(sourcePath: string): string {
  return sourcePath.split(/[\\/]/).pop() || sourcePath;
}

export const KnowledgeCitations: React.FC<{ knowledge: MessageKnowledge }> = ({ knowledge }) => {
  const { t } = useI18n();
  const [activeRef, setActiveRef] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [location, setLocation] = useState<Awaited<ReturnType<typeof window.electron.knowledgeLocateSource>>['location'] | null>(null);
  const [locating, setLocating] = useState(false);
  const active = knowledge.sources.find((source) => source.ref === activeRef) ?? null;
  const unused = knowledge.sources.filter((source) => !knowledge.citedRefs.includes(source.ref));
  useEffect(() => { setLocation(null); }, [activeRef]);

  const locateSource = async () => {
    if (!active) return;
    setLocating(true);
    try {
      const result = await window.electron.knowledgeLocateSource({ root: knowledge.root, path: active.path, snapshot: active.text });
      if (result.ok && result.location) setLocation(result.location);
      else showError('common.operationFailed', { detail: result.error || '' });
    } finally {
      setLocating(false);
    }
  };

  const openSource = async (action: 'open' | 'reveal') => {
    if (!active) return;
    const result = await window.electron.knowledgeOpenSource({ root: knowledge.root, path: active.path, action });
    if (!result.ok) showError('common.operationFailed', { detail: result.error || '' });
  };

  return (
    <section className="mt-3 rounded-xl border border-sky-200/80 bg-sky-50/65 px-3 py-2.5 text-[11px] text-sky-950 dark:border-sky-700/35 dark:bg-sky-950/20 dark:text-sky-100" data-testid="knowledge-citations">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 inline-flex items-center gap-1 font-semibold text-sky-700 dark:text-sky-300">
          <FiBookOpen size={12} aria-hidden />{t('knowledge.sources')}
        </span>
        {knowledge.sources.map((source) => (
          <button
            key={source.ref}
            type="button"
            onClick={() => setActiveRef((current) => current === source.ref ? null : source.ref)}
            className={`max-w-56 truncate rounded-full border px-2 py-0.5 transition-colors ${activeRef === source.ref ? 'border-sky-500 bg-sky-600 text-white' : 'border-sky-300/70 bg-white/70 hover:border-sky-500 dark:border-sky-700/50 dark:bg-sky-900/30'}`}
            title={`${source.ref} · ${source.path}`}
          >
            [{source.ref}] {fileName(source.path)}
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sky-700/85 dark:text-sky-300/80">
        <span>{t('knowledge.coverage', { cited: knowledge.citedRefs.length, total: knowledge.sources.length })}</span>
        {knowledge.partial ? <span>{t('knowledge.partial')}</span> : null}
        {!knowledge.partial && knowledge.uncovered.length ? (
          <span className="font-medium text-amber-700 dark:text-amber-300">{t('knowledge.uncovered', { count: knowledge.uncovered.length })}</span>
        ) : null}
        <button type="button" className="ml-auto inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-sky-100 dark:hover:bg-sky-900/40" onClick={() => setReportOpen((value) => !value)}>
          {t('knowledge.report')}{reportOpen ? <FiChevronUp size={11} /> : <FiChevronDown size={11} />}
        </button>
      </div>
      {active ? (
        <div className="mt-2 rounded-lg border border-sky-200/80 bg-white/75 p-2.5 dark:border-sky-800/50 dark:bg-slate-900/35">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-medium" title={active.path}>[{active.ref}] {active.path}</span>
            <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-sky-700 hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-sky-900/50" onClick={() => void openSource('open')}>
              <FiExternalLink size={11} />{t('knowledge.open')}
            </button>
            <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-sky-700 hover:bg-sky-100 dark:text-sky-300 dark:hover:bg-sky-900/50" onClick={() => void openSource('reveal')}>
              <FiFolder size={11} />{t('knowledge.reveal')}
            </button>
            <button type="button" disabled={locating} className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-sky-700 hover:bg-sky-100 disabled:opacity-45 dark:text-sky-300 dark:hover:bg-sky-900/50" onClick={() => void locateSource()}>
              <FiMapPin size={11} />{locating ? t('knowledge.locating') : t('knowledge.locate')}
            </button>
          </div>
          {location ? (
            <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2 dark:border-emerald-800/50 dark:bg-emerald-950/20" data-testid="knowledge-source-location">
              <div className="font-medium text-emerald-700 dark:text-emerald-300">{t('knowledge.location')}: {location.page !== undefined ? t('knowledge.page', { page: location.page }) : t('knowledge.lines', { start: location.lineStart, end: location.lineEnd })} · {location.startOffset}–{location.endOffset}</div>
              <pre className="mt-1 max-h-36 overflow-auto whitespace-pre-wrap font-sans text-stone-600 dark:text-slate-300">{location.excerpt}</pre>
            </div>
          ) : null}
          <div className="mt-1 text-[10px] text-sky-600/75 dark:text-sky-400/70">{t('knowledge.snapshot')}</div>
          <div className="mt-1 max-h-44 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-stone-600 dark:text-slate-300">{active.text}</div>
        </div>
      ) : null}
      {reportOpen ? (
        <div className="mt-2 space-y-2 border-t border-sky-200/70 pt-2 dark:border-sky-800/45">
          <div>{t('knowledge.unused', { count: unused.length })}{unused.length ? `：${unused.map((source) => source.ref).join('、')}` : ''}</div>
          {knowledge.invalidRefs.length ? <div className="text-rose-600 dark:text-rose-300">{t('knowledge.invalid', { refs: knowledge.invalidRefs.join('、') })}</div> : null}
          {!knowledge.partial && knowledge.uncovered.length ? (
            <ol className="space-y-1.5">
              {knowledge.uncovered.map((block) => (
                <li key={`${block.start}-${block.end}`} className="rounded bg-amber-100/65 px-2 py-1.5 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">{block.text}</li>
              ))}
            </ol>
          ) : null}
          <div className="text-[10px] text-sky-600/75 dark:text-sky-400/70">{t('knowledge.coverageDisclaimer')}</div>
        </div>
      ) : null}
    </section>
  );
};
