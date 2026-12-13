// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildOoxmlTrackChangesDocx } from './ooxmlTrackChanges';

describe('buildOoxmlTrackChangesDocx', () => {
  it('generates a valid OOXML .docx archive containing native w:del, w:ins, and word/comments.xml', () => {
    const buf = buildOoxmlTrackChangesDocx({
      title: '合作协议修订审阅稿',
      author: 'MyAgent 法律审阅',
      dateIso: '2026-12-13T10:00:00.000Z',
      introParagraphs: ['本文件含 Word 原生修订痕迹与审阅批注，可直接接受或拒绝修订。'],
      revisions: [
        {
          clauseTitle: '第 8 条 违约责任',
          beforeText: '违约金为合同总额的 20%。',
          afterText: '违约金为合同总额的 5%，且不超过实际损失。',
          comment: '原 20% 违约金显著偏高，建议按民法典第 585 条调整上限。',
        },
      ],
    });

    const files = unzipSync(new Uint8Array(buf));
    expect(Object.keys(files).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'word/_rels/document.xml.rels',
      'word/comments.xml',
      'word/document.xml',
    ]);

    const docXml = strFromU8(files['word/document.xml']);
    const commentsXml = strFromU8(files['word/comments.xml']);
    expect(docXml).toContain('<w:del ');
    expect(docXml).toContain('<w:delText xml:space="preserve">违约金为合同总额的 20%。</w:delText>');
    expect(docXml).toContain('<w:ins ');
    expect(docXml).toContain('<w:t xml:space="preserve">违约金为合同总额的 5%，且不超过实际损失。</w:t>');
    expect(docXml).toContain('<w:commentRangeStart w:id="0"/>');
    expect(docXml).toContain('<w:commentReference w:id="0"/>');
    expect(commentsXml).toContain('原 20% 违约金显著偏高');
  });
});
