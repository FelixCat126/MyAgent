/**
 * Strips active script vectors, foreignObject/iframe HTML embeds, inline event
 * handlers, and dangerous/external URI references from generated SVG charts
 * before writing them to disk or rendering them inline.
 */
export function sanitizeSvgContent(raw: string): string {
  const clean = String(raw ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/?>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<foreignObject\b[^>]*\/?>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html|https?:|file:)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html|https?:|file:)[^']*')/gi, '');
  if (!/<svg[\s>]/i.test(clean)) {
    throw new Error('SVG 产物缺少合法 <svg> 根节点');
  }
  return clean;
}
