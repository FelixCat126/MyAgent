const COMMON_STOP_WORDS = new Set([
  '一种', '所述', '包括', '其特征在于', '其中', '以及', '或者', '用于', '通过', '进行', '根据', '权利', '要求',
  '所述方法', '所述装置', '所述系统', '步骤', '模块', '单元', '具有', '实现', '使得', '配置为', '连接', '设置',
  '任意', '一项', '至少', '一个', '多个', '电子设备', '存储介质', '程序', '指令', '执行',
]);

export function extractTechnicalTokens(text: string, maxTokens?: number): string[] {
  const cleaned = text
    .replace(/^\d+\.\s*/, '')
    .replace(/根据权利要求\d+(?:[-~至、]\d+)?(?:任一项)?所述[^，,；;。]*[，,]/g, '')
    .replace(/其特征在于[：:,，]?/g, ' ')
    .replace(/(?:一种|所述|并且|以及|或者|用于|通过|包括|具有|设有|涂覆|连接|固定|安装|位于|采用|形成|配置为|和|与|及|且|在|将|对|由|的|进一步)/g, ' ');
  const cnChunks = cleaned.match(/[\u4e00-\u9fa5]{2,12}/g) ?? [];
  const enChunks = cleaned.match(/[A-Za-z][A-Za-z0-9_-]{2,}/g) ?? [];
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const raw of [...cnChunks, ...enChunks]) {
    const t = raw.trim();
    if (t.length < 2 || COMMON_STOP_WORDS.has(t) || seen.has(t)) continue;
    seen.add(t);
    tokens.push(t);
    if (maxTokens !== undefined && tokens.length >= maxTokens) break;
  }
  return tokens;
}
