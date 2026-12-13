// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PrivacyVault, shouldApplyPrivacyGateway } from './privacyGateway';

describe('PrivacyVault reversible local privacy gateway', () => {
  it('redacts PRC IDs, phones, bank cards, USCC, emails, API keys, and custom terms reversibly', () => {
    const vault = new PrivacyVault(['星辰科技有限公司', '星辰科技']);
    const original = [
      '客户：星辰科技有限公司（信用代码 91310115MA1K3B2C8X），联系人张三 13812345678，',
      '身份证 11010119900101123X，银行卡 6222021234567890123，邮箱 legal@xingchen.cn，',
      '密钥 sk-test1234567890abcdef，再次提及 13812345678 与星辰科技有限公司。',
    ].join('');

    const redacted = vault.redactText(original);
    expect(redacted).not.toContain('星辰科技有限公司');
    expect(redacted).not.toContain('91310115MA1K3B2C8X');
    expect(redacted).not.toContain('13812345678');
    expect(redacted).not.toContain('11010119900101123X');
    expect(redacted).not.toContain('6222021234567890123');
    expect(redacted).not.toContain('legal@xingchen.cn');
    expect(redacted).not.toContain('sk-test1234567890abcdef');

    // Repeated entities map to the same deterministic placeholder
    expect(redacted.match(/\[\[手机_1\]\]/g)).toHaveLength(2);
    expect(redacted.match(/\[\[敏感词_1\]\]/g)).toHaveLength(2);
    expect(vault.summary().totalEntities).toBe(7);

    // Exact round-trip restoration
    expect(vault.restoreText(redacted)).toBe(original);
  });

  it('restores placeholders split across arbitrary SSE streaming chunk boundaries', () => {
    const vault = new PrivacyVault(['甲方新能源公司']);
    const redacted = vault.redactText('请联系甲方新能源公司，电话 13900001111。');
    expect(redacted).toBe('请联系[[敏感词_1]]，电话 [[手机_1]]。');

    const restorer = vault.createStreamingRestorer();
    const chunks = ['请联', '系[', '[敏感', '词_1]', ']，电', '话 [[手', '机_1]]', '。'];
    const output = chunks.map((c) => restorer.push(c)).join('') + restorer.flush();
    expect(output).toBe('请联系甲方新能源公司，电话 13900001111。');
  });

  it('bypasses redaction for local / Ollama models even when enabled', () => {
    expect(shouldApplyPrivacyGateway({ provider: 'ollama', isLocal: true }, true)).toBe(false);
    expect(shouldApplyPrivacyGateway({ provider: 'openai', isLocal: true }, true)).toBe(false);
    expect(shouldApplyPrivacyGateway({ provider: 'openai', isLocal: false }, false)).toBe(false);
    expect(shouldApplyPrivacyGateway({ provider: 'openai', isLocal: false }, true)).toBe(true);
    expect(shouldApplyPrivacyGateway({ provider: 'claude', isLocal: false }, true)).toBe(true);
  });
});
