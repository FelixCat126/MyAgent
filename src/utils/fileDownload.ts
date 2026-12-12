export function sanitizeFileBaseName(raw: string | undefined, fallback = 'myagent-export'): string {
  const cleaned = (raw ?? '').trim().replace(/[\\/:"*?<>|]/g, '_');
  return cleaned || fallback;
}

export function triggerTextDownload(
  filename: string,
  content: string,
  mimeType = 'text/markdown;charset=utf-8',
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
