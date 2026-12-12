import type { AgentEvent } from '../../src/features/runtime/events';

type AgentEventHandler = (event: AgentEvent) => void;
let handler: AgentEventHandler | undefined;

export function registerAgentEventHandler(next: AgentEventHandler): () => void {
  handler = next;
  return () => { if (handler === next) handler = undefined; };
}

export function emitAgentEvent(event: AgentEvent): void {
  handler?.(event);
}
