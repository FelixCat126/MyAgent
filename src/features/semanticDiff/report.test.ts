import { describe, expect, it } from 'vitest';
import { compareSemanticDocuments } from './engine';
import {
  exportMarkdownReport,
  formatSourceAnchor,
  semanticDiffToMarkdown,
  toMarkdown,
} from './report';
import type { SemanticDiffResult, SemanticDocument } from './types';

function fixture(): SemanticDiffResult {
  const left: SemanticDocument = {
    path: '左|合同.docx',
    segments: [
      { text: '第一条 合同金额', line: 3, page: 2 },
      { text: '合同金额：100元。', line: 4, page: 2 },
      { text: '第二条 附件', line: 6, page: 2 },
    ],
    tables: [
      {
        sheet: '结算',
        line: 10,
        rows: [
          ['项目', '金额（元）'],
          ['服务费', '100'],
        ],
      },
    ],
    attachments: [],
  };
  const right: SemanticDocument = {
    path: '右合同.docx',
    segments: [
      { text: '第一条 合同金额', line: 8, page: 5 },
      { text: '合同金额：200元。', line: 9, page: 5 },
      { text: '第二条 附件', line: 11, page: 5 },
      { text: '详见《验收表.pdf》。', line: 12, page: 5 },
    ],
    tables: [
      {
        sheet: '结算',
        line: 20,
        rows: [
          ['项目', '金额（元）'],
          ['服务费', '200'],
        ],
      },
    ],
    attachments: [],
    warnings: [
      {
        kind: 'truncation',
        message: '仅解析前5页',
        path: '右合同.docx',
        page: 5,
        line: 8,
        excerpt: '第一条 合同金额',
      },
    ],
  };
  return compareSemanticDocuments(left, right);
}

describe('semanticDiff Markdown report', () => {
  it('导出确定性 Markdown，包含变化、问题、warnings 及完整来源位置', () => {
    const result = fixture();
    const markdown = semanticDiffToMarkdown(result);

    expect(markdown).toBe(semanticDiffToMarkdown(result));
    expect(markdown).toBe(exportMarkdownReport(result));
    expect(markdown).toBe(toMarkdown(result));
    expect(markdown).toContain('# 文档语义差异与一致性报告');
    expect(markdown).toContain('## 条款对齐');
    expect(markdown).toContain('## 表格单元格差异');
    expect(markdown).toContain('## 一致性检查与人工复核');
    expect(markdown).toContain('100元');
    expect(markdown).toContain('200元');
    expect(markdown).toContain('不完整（存在输入或解析警告）');
    expect(markdown).toContain('ATTACHMENT_MISSING');
    expect(markdown).toContain('truncation');
    expect(markdown).toContain('工作表=结算');
    expect(markdown).toContain('单元格=B2');
    expect(markdown).toContain('第2页');
    expect(markdown).toContain('第5页');
    expect(markdown).toContain('左\\|合同.docx#L4');
    expect(markdown).toContain('不构成法律意见');
  });

  it('JSON 序列化/反序列化后仍生成相同报告，且不包含不可序列化的 BigInt', () => {
    const result = fixture();
    const serialized = JSON.stringify(result);
    const restored = JSON.parse(serialized) as SemanticDiffResult;

    expect(serialized).toContain('"normalizedLeft":"100"');
    expect(serialized).toContain('"incomplete":true');
    expect(semanticDiffToMarkdown(restored)).toBe(semanticDiffToMarkdown(result));
    expect(JSON.stringify(restored)).toBe(serialized);
  });

  it('空结果和未知情况使用审慎表述，不把未识别写成无问题', () => {
    const empty: SemanticDocument = { path: 'empty.txt', segments: [] };
    const result = compareSemanticDocuments(empty, empty);
    const markdown = semanticDiffToMarkdown(result);

    expect(result.incomplete).toBe(false);
    expect(markdown).toContain('未识别不等于没有变化');
    expect(markdown).toContain('不代表文档不存在其他冲突、缺失或风险');
    expect(markdown).toContain('清单未知时不能据此认定文件齐备');
    expect(markdown).not.toContain('文档无问题');
  });

  it('锚点格式化保留单元格、分段和原文，并转义 Markdown 表格符号', () => {
    const formatted = formatSourceAnchor({
      side: 'right',
      path: 'a|b.xlsx',
      line: 7,
      page: 2,
      sheet: ' sheet|1 ',
      cell: 'C7',
      segmentId: 'row|7',
      excerpt: '含|竖线\n与换行',
    });
    expect(formatted).toContain('a\\|b.xlsx#L7');
    expect(formatted).toContain('工作表= sheet\\|1 ');
    expect(formatted).toContain('单元格=C7');
    expect(formatted).toContain('分段=row\\|7');
    expect(formatted).toContain('含\\|竖线<br>与换行');
    expect(formatted).not.toContain('\n');
  });
});
