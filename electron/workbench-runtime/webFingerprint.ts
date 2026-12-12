import { createHash } from 'node:crypto';

export function visibleWebText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--([\s\S]*?)-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;|&#39;|&apos;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export function webPageFingerprint(html: string): string {
  const visible = visibleWebText(html);
  return createHash('sha256').update(visible || html.trim()).digest('hex');
}
