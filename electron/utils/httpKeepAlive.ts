import http from 'node:http';
import https from 'node:https';

/**
 * Shared persistent HTTP/HTTPS keep-alive agents for LLM API calls.
 * Reuses TCP/TLS sockets across turns so follow-up messages skip cold handshakes.
 */
export const modelHttpAgent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 30_000,
  maxSockets: 32,
  maxFreeSockets: 16,
  scheduling: 'lifo',
});

export const modelHttpsAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 30_000,
  maxSockets: 32,
  maxFreeSockets: 16,
  scheduling: 'lifo',
});

export const modelKeepAliveConfig = {
  httpAgent: modelHttpAgent,
  httpsAgent: modelHttpsAgent,
} as const;
