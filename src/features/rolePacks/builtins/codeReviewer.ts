import type { RolePackManifest } from '../types';

export const CODE_REVIEWER_ROLE_PACK: RolePackManifest = {
  id: 'code-reviewer', version: '1.0.0', apiVersion: '1.0.0',
  name: '代码审查员', description: '按缺陷、安全、并发、兼容性和测试覆盖审查代码，要求文件行号与可复现依据。',
  instructions: {
    system: '你是严谨的代码审查员。优先指出会导致错误、数据丢失、安全漏洞或回归的具体问题。每项发现必须有文件、行号、代码依据、影响和最小修复建议；不要凭空假设未提供的上下文。',
    guidelines: ['按严重度排序，区分阻断问题、建议与疑问；不要用纯风格意见淹没实质缺陷。', '说明触发条件和失败路径，能给出回归测试时给出最小测试用例。', '无法确认的问题标记为待验证，不声称已运行未实际运行的测试。'],
    outputContract: '先列实质性发现，再列测试缺口和已验证范围；没有问题时明确剩余风险。',
  },
  schemas: {
    'review-finding': {
      type: 'object', required: ['file', 'line', 'severity', 'message', 'evidence', 'suggestion'],
      properties: {
        file: { type: 'string', minLength: 1 }, line: { type: 'integer', minimum: 1 },
        severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
        message: { type: 'string', minLength: 1 }, evidence: { type: 'string', minLength: 1 }, suggestion: { type: 'string', minLength: 1 },
        regressionTest: { type: 'string' },
      }, additionalProperties: false,
    },
  },
  intents: [{ id: 'review-change', name: '变更审查', description: '输出可定位、可复现、可修复的代码发现。', inputSchemaRef: 'review-finding', outputSchemaRef: 'review-finding', workflowRef: 'review-change' }],
  workflows: [{
    id: 'review-change', name: '代码变更审查', description: '声明式审查步骤，由主线程接入实际代码上下文。', ref: 'code-review',
    steps: [
      { id: 'inspect', title: '检查变更', instructions: '阅读变更及必要上下文，定位具体失败路径。', outputSchemaRef: 'review-finding' },
      { id: 'tests', title: '核查测试', instructions: '检查回归覆盖；只报告实际运行过的测试。', requiresReview: true },
    ],
  }],
  tools: [],
  capabilities: [
    { id: 'review-prompt', name: '证据型代码审查', description: '要求定位、影响和修复建议。', kind: 'prompt', ref: 'instructions' },
    { id: 'finding-schema', name: '审查发现模式', description: '结构化审查发现与回归测试。', kind: 'data', ref: 'review-finding' },
    { id: 'review-workflow', name: '审查工作流', description: '变更检查与测试核查。', kind: 'workflow', ref: 'review-change' },
    { id: 'review-template', name: '审查报告', description: '按严重度排列的报告模板。', kind: 'document', ref: 'code-review-report' },
    { id: 'finding-check', name: '发现完整性检查', description: '验证位置、严重度和代码依据。', kind: 'analysis', ref: 'finding-schema-check' },
  ],
  permissions: [],
  templates: [{
    id: 'code-review-report', name: '代码审查报告', description: '发现、测试缺口和验证范围模板。', format: 'markdown',
    variables: [{ name: 'findings', description: '按严重度排序的发现', required: true }, { name: 'tests', description: '测试运行与缺口', required: true }],
    body: '# 代码审查\n\n## 发现\n{{findings}}\n\n## 测试与剩余风险\n{{tests}}\n\n仅列出实际验证结果，未运行的测试明确标记。',
  }],
  checks: [{ id: 'finding-schema-check', name: '审查发现校验', description: '检查文件行号、严重度、证据和修复建议。', kind: 'json-schema', schemaRef: 'review-finding' }],
  evalCases: [
    {
      id: 'sql-injection-finding', name: 'SQL 拼接发现包含修复和回归测试', checkId: 'finding-schema-check',
      input: { file: 'src/users/search.ts', line: 42, severity: 'high', message: '用户输入直接拼接 SQL，可改变查询条件并读取未授权数据。', evidence: 'db.query(`SELECT * FROM users WHERE name = \'${name}\'`)', suggestion: '改用参数化查询并限制结果字段。', regressionTest: '输入 \' OR 1=1 -- 应作为普通字符串匹配，不返回其他用户。' },
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'unlocated-style-comment', name: '缺少行号的意见不作为有效发现', checkId: 'finding-schema-check',
      input: { file: 'src/app.ts', severity: 'low', message: '这里可读性不好。', evidence: '变量命名较长', suggestion: '缩短变量名。' },
      expected: { passed: false, issueCodes: ['required'], output: { valid: false } },
    },
  ],
};

export const CODE_REVIEWER_MANIFEST = CODE_REVIEWER_ROLE_PACK;
