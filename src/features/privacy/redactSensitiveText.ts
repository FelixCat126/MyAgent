export interface RedactionSummary {
  redactedText: string;
  totalReplacements: number;
  counts: {
    idCards: number;
    phones: number;
    bankCards: number;
    apiKeys: number;
    emails: number;
  };
}

/**
 * Local-only deterministic PII & secret redactor for Chinese legal, medical, IP & finance workflows.
 * Masks sensitive identifiers before sending text to external LLMs.
 */
export function redactSensitiveText(input: string): RedactionSummary {
  if (!input) {
    return {
      redactedText: '',
      totalReplacements: 0,
      counts: { idCards: 0, phones: 0, bankCards: 0, apiKeys: 0, emails: 0 },
    };
  }

  let text = input;
  const counts = { idCards: 0, phones: 0, bankCards: 0, apiKeys: 0, emails: 0 };

  // 1. API keys / Bearer secrets (e.g. sk-xxxx, AIza..., ghp_...)
  text = text.replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,})\b/g, () => {
    counts.apiKeys += 1;
    return '[已脱敏密钥]';
  });

  // 2. PRC 18-digit Resident ID Card (11010119900101123X)
  text = text.replace(/(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g, (m) => {
    counts.idCards += 1;
    return `${m.slice(0, 4)}**********${m.slice(-4)}`;
  });

  // 3. Bank card numbers (16 to 19 digits)
  text = text.replace(/(?<!\d)(?:62|4\d|5[1-5])\d{14,17}(?!\d)/g, (m) => {
    counts.bankCards += 1;
    return `${m.slice(0, 4)}********${m.slice(-4)}`;
  });

  // 4. PRC 11-digit mobile numbers
  text = text.replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, (m) => {
    counts.phones += 1;
    return `${m.slice(0, 3)}****${m.slice(-4)}`;
  });

  // 5. Email addresses
  text = text.replace(/\b([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, (_, prefix: string, domain: string) => {
    counts.emails += 1;
    return `${prefix}***@${domain}`;
  });

  const totalReplacements = counts.idCards + counts.phones + counts.bankCards + counts.apiKeys + counts.emails;
  return { redactedText: text, totalReplacements, counts };
}
