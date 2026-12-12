export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function parseIsoDate(raw: string, label = '日期'): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw ?? '').trim());
  if (!m) throw new Error(`${label} 必须为 YYYY-MM-DD 格式：${raw}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) throw new Error(`${label} 无效日期：${raw}`);
  return d;
}
