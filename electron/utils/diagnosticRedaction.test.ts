// @vitest-environment node
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  createDiagnosticsZip,
  DIAGNOSTIC_ZIP_LIMITS,
  REDACTED,
  redactDiagnosticText,
  redactDiagnosticValue,
  type DiagnosticsZipResult,
} from './diagnosticRedaction';

function archiveText(result: DiagnosticsZipResult): Record<string, string> {
  const unzipped = unzipSync(result.bytes);
  return Object.fromEntries(Object.entries(unzipped).map(([name, bytes]) => [name, strFromU8(bytes)]));
}

function expectNoCanary(text: string, canaries: readonly string[]): void {
  for (const canary of canaries) expect(text).not.toContain(canary);
}

function expectArchiveNoCanary(result: DiagnosticsZipResult, canaries: readonly string[]): void {
  const entries = archiveText(result);
  for (const [name, content] of Object.entries(entries)) {
    expect(name, `archive name must not contain a canary: ${name}`).not.toContain('canary');
    expectNoCanary(content, canaries);
  }
}

describe('diagnosticRedaction recursive values', () => {
  it('redacts sensitive keys in nested objects and arrays without mutating input', () => {
    const input = {
      apiKey: 'nested-api-canary',
      nested: [
        {
          token: 'nested-token-canary',
          authorization: 'nested-authorization-canary',
          cookie: 'nested-cookie-canary',
          password: 12345,
          secret: { child: 'nested-secret-canary' },
          maxTokens: 4096,
          safe: 'visible',
        },
      ],
    };
    const before = JSON.stringify(input);
    const result = redactDiagnosticValue(input);
    const output = result.value as typeof input;

    expect(output.apiKey).toBe(REDACTED);
    expect(output.nested[0]).toEqual({
      token: REDACTED,
      authorization: REDACTED,
      cookie: REDACTED,
      password: REDACTED,
      secret: REDACTED,
      maxTokens: 4096,
      safe: 'visible',
    });
    expect(JSON.stringify(input)).toBe(before);
    expect(result.stats.total).toBe(6);
    expect(result.stats.byKind['sensitive-key']).toBe(6);
    expectNoCanary(JSON.stringify(output), [
      'nested-api-canary',
      'nested-token-canary',
      'nested-authorization-canary',
      'nested-cookie-canary',
      'nested-secret-canary',
    ]);
  });

  it('redacts every env value, including empty, numeric, and nested values', () => {
    const result = redactDiagnosticValue({
      processEnv: {
        ARK_API_KEY: 'env-key-canary',
        PLAIN: 'env-plain-canary',
        EMPTY: '',
        NUM: 3,
        NESTED: { value: 'env-nested-canary' },
      },
      env: ['env-array-canary', 7],
      safe: 'unchanged',
    });
    const output = result.value as {
      processEnv: Record<string, unknown>;
      env: unknown[];
      safe: string;
    };

    expect(Object.keys(output.processEnv)).toEqual(['ARK_API_KEY', 'PLAIN', 'EMPTY', 'NUM', 'NESTED']);
    expect(Object.values(output.processEnv)).toEqual(Array(5).fill(REDACTED));
    expect(output.env).toEqual([REDACTED, REDACTED]);
    expect(output.safe).toBe('unchanged');
    expect(result.stats.byKind['env-value']).toBe(7);
    expectNoCanary(JSON.stringify(output), ['env-key-canary', 'env-plain-canary', 'env-nested-canary', 'env-array-canary']);
  });

  it('uses a stable marker and does not count an already redacted value again', () => {
    const result = redactDiagnosticValue({ token: REDACTED, text: 'Bearer [REDACTED]' });
    expect(result.value).toEqual({ token: REDACTED, text: 'Bearer [REDACTED]' });
    expect(result.stats.total).toBe(0);
  });
});

describe('diagnosticRedaction text', () => {
  it('covers authorization, URL userinfo/query/fragment, JWT, PEM, and common API keys', () => {
    const jwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJqd3RfY2FuYXJ5In0.jwt_signature_canary';
    const pem = '-----BEGIN PRIVATE KEY-----\npem-private-canary\n-----END PRIVATE KEY-----';
    const input = [
      'Authorization: Basic basic-header-canary',
      'Bearer bearer-body-canary',
      'https://url-user-canary:url-password-canary@example.com/path?api_key=url-query-canary&ok=1#access_token=url-fragment-canary',
      jwt,
      pem,
      'sk-common_canary_12345678',
      'github_pat_github_canary_123456',
      'AIzaGoogleCanary12345678901234567890',
    ].join('\n');
    const canaries = [
      'basic-header-canary',
      'bearer-body-canary',
      'url-user-canary',
      'url-password-canary',
      'url-query-canary',
      'url-fragment-canary',
      jwt,
      'pem-private-canary',
      'sk-common_canary_12345678',
      'github_pat_github_canary_123456',
      'AIzaGoogleCanary12345678901234567890',
    ];

    const result = redactDiagnosticText(input);
    expectNoCanary(result.value, canaries);
    expect(result.value).toContain(
      `https://${REDACTED}@example.com/path?api_key=${REDACTED}&ok=1#access_token=${REDACTED}`,
    );
    expect(result.value).toContain(`Bearer ${REDACTED}`);
    expect(result.value).toContain('ok=1');
    expect(result.stats.byKind['sensitive-header']).toBe(1);
    expect(result.stats.byKind.authorization).toBe(1);
    expect(result.stats.byKind['url-userinfo']).toBe(1);
    expect(result.stats.byKind['url-query']).toBe(2);
    expect(result.stats.byKind.jwt).toBe(1);
    expect(result.stats.byKind.pem).toBe(1);
    expect(result.stats.byKind['api-key']).toBe(3);
  });

  it('redacts sensitive assignments in text logs, including environment-style names', () => {
    const result = redactDiagnosticText(
      '{"apiKey":"json-assignment-canary"} OPENAI_API_KEY=env-assignment-canary password=plain-assignment-canary',
    );
    expectNoCanary(result.value, ['json-assignment-canary', 'env-assignment-canary', 'plain-assignment-canary']);
    expect(result.value).toContain(`"apiKey":"${REDACTED}"`);
    expect(result.value).toContain(`OPENAI_API_KEY=${REDACTED}`);
    expect(result.value).toContain(`password=${REDACTED}`);
  });

  it('removes macOS, Linux, Windows, configured home, and configured userData path canaries', () => {
    const input = [
      '/Users/mac_path_canary/Library/Application Support/MyAgent/app.log',
      '/home/linux_path_canary/project/app.log',
      'C:\\Users\\win_path_canary\\AppData\\Roaming\\MyAgent\\app.log',
      '/export/home_path_canary/work/app.log',
      '/var/lib/userData_path_canary/MyAgent/persist/state.json',
    ].join('\n');
    const result = redactDiagnosticText(input, {
      homeDir: '/export/home_path_canary',
      userDataDir: '/var/lib/userData_path_canary/MyAgent',
    });

    expectNoCanary(result.value, [
      'mac_path_canary',
      'linux_path_canary',
      'win_path_canary',
      'home_path_canary',
      'userData_path_canary',
    ]);
    expect(result.value).toContain(`/Users/${REDACTED}/Library/Application Support/MyAgent/app.log`);
    expect(result.value).toContain(`/home/${REDACTED}/project/app.log`);
    expect(result.value).toContain(`C:\\Users\\${REDACTED}\\AppData\\Roaming\\MyAgent\\app.log`);
    expect(result.value).toContain(`${REDACTED}/persist/state.json`);
    expect(result.stats.byKind.path).toBe(5);
  });
});

describe('createDiagnosticsZip', () => {
  it('creates deterministic manifest/report/logs/redaction-report entries and passes whole-archive canary checks', () => {
    const jwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ6aXBfand0X2NhbmFyeSJ9.zip_jwt_signature_canary';
    const canaries = [
      'zip_manifest_canary',
      'zip_env_canary',
      'zip_user_canary',
      'zip_pass_canary',
      'zip_query_canary',
      jwt,
      'zip_path_canary',
      'zip_basic_canary',
      'zip_assignment_canary',
      'zip_bearer_canary',
      'zip_home_canary',
    ];
    const input = {
      manifest: { version: 1, apiKey: 'zip_manifest_canary', env: { PLAIN: 'zip_env_canary' } },
      report: {
        checks: [
          {
            detail: 'https://zip_user_canary:zip_pass_canary@example.com?token=zip_query_canary&ok=1',
            jwt,
            path: '/Users/zip_path_canary/Library/Application Support/MyAgent/app.log',
          },
        ],
      },
      logs: {
        'main.log': 'Authorization: Basic zip_basic_canary\nOPENAI_API_KEY=zip_assignment_canary',
        'renderer.log': new TextEncoder().encode('Bearer zip_bearer_canary /home/zip_home_canary/app.log'),
      },
    };

    const result = createDiagnosticsZip(input);
    expect(result.warnings).toEqual([]);
    expect(result.entries).toEqual([
      'manifest.json',
      'report.json',
      'logs/main.log',
      'logs/renderer.log',
      'redaction-report.json',
    ]);
    const entries = archiveText(result);
    expect(Object.keys(entries).sort()).toEqual([...result.entries].sort());
    expect(JSON.parse(entries['manifest.json']).apiKey).toBe(REDACTED);
    expect(JSON.parse(entries['manifest.json']).env.PLAIN).toBe(REDACTED);
    expect(JSON.parse(entries['redaction-report.json']).stats.total).toBeGreaterThan(0);
    expectArchiveNoCanary(result, canaries);

    const second = createDiagnosticsZip(input);
    expect(second.bytes).toEqual(result.bytes);
    expect(second.redactionReport).toEqual(result.redactionReport);
  });

  it('skips cyclic, malformed JSON, invalid UTF-8, and unsafe names with non-sensitive warnings', () => {
    const cyclic: Record<string, unknown> = { safe: true, token: 'cycle_canary' };
    cyclic.self = cyclic;
    const canaries = ['cycle_canary', 'malformed_canary', 'utf8_canary', 'unsafe_name_canary', 'good_log_canary'];
    const result = createDiagnosticsZip({
      manifest: cyclic,
      report: '{"token":"malformed_canary"',
      logs: {
        'bad-utf8.log': new Uint8Array([0xc3, 0x28, ...new TextEncoder().encode('utf8_canary')]),
        '../unsafe_name_canary.log': 'unsafe_name_canary',
        'good.log': 'Bearer good_log_canary',
      },
    });

    expect(result.entries).toEqual(['logs/good.log', 'redaction-report.json']);
    expect(result.warnings.length).toBeGreaterThanOrEqual(4);
    expect(result.warnings.join('\n')).not.toContain('canary');
    expectArchiveNoCanary(result, canaries);
  });

  it('enforces per-entry limits and skips oversized values without leaking them', () => {
    const result = createDiagnosticsZip(
      {
        manifest: { apiKey: 'manifest_size_canary'.repeat(20) },
        report: { ok: true },
        logs: { 'large.log': 'log_size_canary'.repeat(100), 'small.log': 'ok' },
      },
      { maxEntryBytes: 64, maxInputBytes: 128 },
    );

    expect(result.entries).toEqual(['report.json', 'logs/small.log', 'redaction-report.json']);
    expect(result.warnings.some((warning) => warning.includes('size limit'))).toBe(true);
    expectArchiveNoCanary(result, ['manifest_size_canary', 'log_size_canary']);
  });

  it('enforces the total input budget independently of the per-entry limit', () => {
    const result = createDiagnosticsZip(
      {
        manifest: { message: 'm'.repeat(40) },
        report: { message: 'r'.repeat(40) },
        logs: { 'other.log': 'ok' },
      },
      { maxEntryBytes: 128, maxInputBytes: 80 },
    );

    expect(result.entries).toContain('manifest.json');
    expect(result.entries).not.toContain('report.json');
    expect(result.warnings).toContain('report skipped: size limit exceeded.');
    expect(DIAGNOSTIC_ZIP_LIMITS.maxInputBytes).toBeGreaterThan(80);
  });
});
