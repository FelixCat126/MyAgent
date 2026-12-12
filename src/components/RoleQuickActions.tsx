import React from 'react';
import { FiPackage } from 'react-icons/fi';
import { openPackWorkspace } from '../utils/workspaceNavigation';

/** Generic entry for the currently selected signed pack; actual actions come from its workspace declaration. */
export const RoleQuickActions: React.FC<{ activeIds: readonly string[] }> = ({ activeIds }) => {
  if (!activeIds.length) return null;
  return <section className="rounded-xl border border-stone-200 p-3 dark:border-slate-700" data-testid="professional-quick-actions">
    <button type="button" className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300" onClick={() => openPackWorkspace()}><FiPackage />打开已选职业包工作区</button>
  </section>;
};
