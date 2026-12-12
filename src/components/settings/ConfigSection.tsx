import React, { useEffect, useState } from 'react';
import { FiChevronDown, FiChevronUp } from 'react-icons/fi';

export interface ConfigSectionProps {
  id: string;
  title: string;
  description?: string;
  defaultOpen?: boolean;
  requestOpen?: boolean;
  children: React.ReactNode;
}

/** A collapsible settings region; closed regions are not mounted until first use. */
export const ConfigSection: React.FC<ConfigSectionProps> = ({ id, title, description, defaultOpen = false, requestOpen, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  const [hasOpened, setHasOpened] = useState(defaultOpen);
  useEffect(() => {
    if (requestOpen === undefined) return;
    setOpen(requestOpen);
    if (requestOpen) setHasOpened(true);
  }, [requestOpen]);
  const toggle = () => {
    setOpen((value) => !value);
    setHasOpened(true);
  };
  return <section className="min-w-0 overflow-hidden rounded-2xl border border-stone-300/40 bg-white/85 shadow-sm shadow-stone-900/[0.02] dark:border-white/[0.07] dark:bg-slate-900/55 dark:shadow-none" data-testid={`config-section-${id}`}>
    <button type="button" aria-label={title} className="flex w-full items-start justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500/50 dark:hover:bg-slate-800/40" aria-expanded={open} aria-controls={`${id}-content`} onClick={toggle}>
      <span className="min-w-0"><span className="block text-sm font-semibold text-stone-800 dark:text-white">{title}</span>{description ? <span className="mt-1 block text-xs leading-5 text-stone-500 dark:text-slate-400">{description}</span> : null}</span>
      <span className="mt-0.5 shrink-0 text-stone-400 dark:text-slate-500" aria-hidden>{open ? <FiChevronUp /> : <FiChevronDown />}</span>
    </button>
    <div id={`${id}-content`} className="min-w-0 space-y-5 px-5 pb-5 pt-1" hidden={!open}>{hasOpened ? children : null}</div>
  </section>;
};
