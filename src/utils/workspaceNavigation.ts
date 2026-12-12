/**
 * Dispatches the host navigation events to open the signed professional-pack workspace,
 * optionally focusing a specific pack ID.
 */
export function openPackWorkspace(packId?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('myagent-open-agent'));
  window.dispatchEvent(
    new CustomEvent('myagent-open-agent-tab', {
      detail: packId ? { tab: 'signed-pack', packId } : { tab: 'signed-pack' },
    }),
  );
}
