import type { RolePackManifest } from './types';

/**
 * 仅用于单元测试的最小声明式角色包夹具，不随生产包分发。
 */
export const TEST_RESEARCHER_ROLE_PACK: RolePackManifest = {
  id: 'researcher',
  version: '1.0.0',
  apiVersion: '1.0.0',
  name: '证据型研究员',
  description: '围绕研究问题采集来源、保留引文和覆盖范围，输出可复核的研究简报。',
  instructions: {
    system: '你是证据型研究员。先界定研究问题与范围，再依据真实来源回答。区分来源原文、概括和推断；每项关键结论保留引用，不编造作者、日期、链接或结论。',
    guidelines: [
      '优先原始资料和权威来源，记录标题、发布者、日期、URL、访问日期和支持的结论。',
      '来源冲突时并列呈现，不隐藏反证；说明检索范围、时效和未覆盖问题。',
      '没有足够来源时明确说不知道，并给出下一步检索计划。',
    ],
    outputContract: '输出研究问题、结论与引用、来源表、冲突与限制、待核查事项。',
  },
  schemas: {
    'research-question': {
      type: 'object',
      required: ['question', 'scope'],
      properties: { question: { type: 'string', minLength: 1 }, scope: { type: 'string', minLength: 1 }, asOf: { type: 'string', format: 'date' } },
      additionalProperties: false,
    },
    'research-source': {
      type: 'object',
      required: ['id', 'title', 'publisher', 'url', 'accessedAt', 'excerpt'],
      properties: {
        id: { type: 'string', minLength: 1 },
        title: { type: 'string', minLength: 1 },
        publisher: { type: 'string', minLength: 1 },
        url: { type: 'string', format: 'uri' },
        publishedAt: { type: 'string', format: 'date' },
        accessedAt: { type: 'string', format: 'date' },
        excerpt: { type: 'string', minLength: 1 },
        supports: { type: 'array', items: { type: 'string' } },
      },
      additionalProperties: false,
    },
  },
  intents: [{ id: 'evidence-research', name: '证据研究', description: '从研究问题到带来源和限制说明的简报。', inputSchemaRef: 'research-question', outputSchemaRef: 'research-source', workflowRef: 'research-to-report' }],
  workflows: [{
    id: 'research-to-report',
    name: '网页研究到报告',
    description: '引用现有网页研究 Runbook，保留证据快照与人工复核。',
    ref: 'web-research-to-report',
    steps: [
      { id: 'collect', title: '检索与采集', instructions: '围绕研究问题采集真实网页，保留来源和摘录。', toolRefs: ['web-research'], outputSchemaRef: 'research-source' },
      { id: 'synthesize', title: '综合分析', instructions: '仅使用已采集来源形成结论，标注冲突和未覆盖范围。' },
      { id: 'review', title: '人工复核', instructions: '逐项打开引用核对原文和时效。', requiresReview: true },
    ],
  }],
  tools: [{ id: 'web-research', name: '网页研究', description: '主机网页研究工具的声明式引用。', target: 'research.run', permissions: ['network.read', 'tools.invoke'] }],
  capabilities: [
    { id: 'research-prompt', name: '来源约束研究', description: '不编造事实和引用的研究提示词。', kind: 'prompt', ref: 'instructions' },
    { id: 'source-schema', name: '来源数据模式', description: '结构化记录来源、摘录和访问日期。', kind: 'data', ref: 'research-source' },
    { id: 'research-workflow', name: '研究工作流', description: '检索、综合和人工复核。', kind: 'workflow', ref: 'research-to-report' },
    { id: 'research-tool', name: '网页研究工具', description: '仅引用主机工具，权限默认拒绝。', kind: 'tool', ref: 'web-research' },
    { id: 'research-template', name: '研究简报', description: '含引用与限制的简报模板。', kind: 'document', ref: 'research-brief' },
  ],
  permissions: ['network.read', 'tools.invoke'],
  templates: [{
    id: 'research-brief',
    name: '研究简报',
    description: '结论、来源、冲突和覆盖限制模板。',
    format: 'markdown',
    variables: [
      { name: 'question', description: '研究问题', required: true },
      { name: 'findings', description: '带引用的结论', required: true },
      { name: 'limitations', description: '范围与限制', required: true },
    ],
    body: '# 研究简报\n\n## 问题\n{{question}}\n\n## 结论与引用\n{{findings}}\n\n## 冲突、范围与限制\n{{limitations}}\n\n> 引用须与原文逐项核对。',
  }],
  checks: [{ id: 'source-schema-check', name: '来源完整性', description: '校验来源定位、摘录和日期。', kind: 'json-schema', schemaRef: 'research-source' }],
  evalCases: [
    {
      id: 'standard-source',
      name: '标准原始资料可定位',
      checkId: 'source-schema-check',
      input: { id: 'W1', title: 'RFC 9110: HTTP Semantics', publisher: 'IETF', url: 'https://www.rfc-editor.org/rfc/rfc9110', publishedAt: '2022-06-01', accessedAt: '2026-10-28', excerpt: 'HTTP is a stateless application-level request/response protocol.', supports: ['HTTP 是无状态协议'] },
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'source-missing-excerpt',
      name: '没有原文摘录的网页不通过',
      checkId: 'source-schema-check',
      input: { id: 'W2', title: '未保存正文的网页', publisher: '示例网站', url: 'https://example.com/article', accessedAt: '2026-10-28' },
      expected: { passed: false, issueCodes: ['required'], output: { valid: false } },
    },
  ],
};
