export interface ParsedAbsoluteUrl {
  protocol: string;
  hostname: string;
}

/**
 * Small absolute URL parser for source classification and host allowlists.
 * It intentionally rejects credentials, ambiguous authorities and non-ASCII hosts.
 */
export function parseAbsoluteUrl(value: string): ParsedAbsoluteUrl | undefined {
  if (!value || value.length > 8192 || /[\s\u0000-\u0020\\<>]/.test(value)) return undefined;
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^\/?#]+)(?:[/?#]|$)/.exec(value);
  if (!match) return undefined;
  const authority = match[2];
  if (authority.includes('@')) return undefined;
  let hostname: string;
  let port = '';
  if (authority.startsWith('[')) {
    const end = authority.indexOf(']');
    if (end < 0) return undefined;
    hostname = authority.slice(0, end + 1);
    port = authority.slice(end + 1);
  } else {
    const colon = authority.lastIndexOf(':');
    hostname = colon >= 0 ? authority.slice(0, colon) : authority;
    port = colon >= 0 ? authority.slice(colon) : '';
  }
  if (!hostname || !/^[A-Za-z0-9.:[\]-]+$/.test(hostname) || hostname.endsWith('.')) return undefined;
  if (port && !/^:\d{1,5}$/.test(port)) return undefined;
  if (port && (Number(port.slice(1)) < 1 || Number(port.slice(1)) > 65535)) return undefined;
  return { protocol: `${match[1].toLowerCase()}:`, hostname: hostname.toLowerCase() };
}

export function isAbsoluteUri(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9+.-]*:[^\s\u0000-\u0020<>]+$/.test(value);
}
