import { zipSync, strToU8 } from 'fflate';

export interface OoxmlTrackedRevision {
  id?: string;
  clauseTitle?: string;
  beforeText?: string;
  afterText?: string;
  comment?: string;
  author?: string;
  dateIso?: string;
}

export interface OoxmlTrackChangesDocxInput {
  title: string;
  author?: string;
  dateIso?: string;
  introParagraphs?: readonly string[];
  revisions: readonly OoxmlTrackedRevision[];
}

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates a spec-valid OOXML `.docx` buffer with native Word Track Changes (`<w:del>` / `<w:ins>`)
 * and Word Comments (`word/comments.xml` + `<w:commentRangeStart>` / `<w:commentReference>`),
 * directly reviewable in Microsoft Word and WPS Office.
 */
export function buildOoxmlTrackChangesDocx(input: OoxmlTrackChangesDocxInput): Buffer {
  const defaultAuthor = input.author?.trim() || 'MyAgent Review';
  const defaultDate = input.dateIso?.trim() || new Date().toISOString();
  const paragraphs: string[] = [];
  const comments: Array<{ id: number; author: string; date: string; text: string }> = [];

  paragraphs.push(
    `<w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">${escapeXml(input.title)}</w:t></w:r></w:p>`,
  );

  for (const intro of input.introParagraphs ?? []) {
    if (!intro.trim()) continue;
    paragraphs.push(
      `<w:p><w:r><w:t xml:space="preserve">${escapeXml(intro)}</w:t></w:r></w:p>`,
    );
  }

  let revId = 1;
  let commentId = 0;

  for (const item of input.revisions) {
    const author = item.author?.trim() || defaultAuthor;
    const date = item.dateIso?.trim() || defaultDate;
    if (item.clauseTitle?.trim()) {
      paragraphs.push(
        `<w:p><w:r><w:rPr><w:b/><w:sz w:val="24"/></w:rPr><w:t xml:space="preserve">${escapeXml(item.clauseTitle.trim())}</w:t></w:r></w:p>`,
      );
    }

    const hasComment = Boolean(item.comment?.trim());
    const currentCommentId = hasComment ? commentId++ : -1;
    if (hasComment) {
      comments.push({ id: currentCommentId, author, date, text: item.comment!.trim() });
    }

    const runs: string[] = [];
    if (hasComment) {
      runs.push(`<w:commentRangeStart w:id="${currentCommentId}"/>`);
    }
    if (item.beforeText) {
      runs.push(
        `<w:del w:id="${revId++}" w:author="${escapeXml(author)}" w:date="${escapeXml(date)}"><w:r><w:delText xml:space="preserve">${escapeXml(item.beforeText)}</w:delText></w:r></w:del>`,
      );
    }
    if (item.afterText) {
      runs.push(
        `<w:ins w:id="${revId++}" w:author="${escapeXml(author)}" w:date="${escapeXml(date)}"><w:r><w:t xml:space="preserve">${escapeXml(item.afterText)}</w:t></w:r></w:ins>`,
      );
    }
    if (!item.beforeText && !item.afterText) {
      runs.push('<w:r><w:t xml:space="preserve">（无正文变更）</w:t></w:r>');
    }
    if (hasComment) {
      runs.push(`<w:commentRangeEnd w:id="${currentCommentId}"/>`);
      runs.push(`<w:r><w:commentReference w:id="${currentCommentId}"/></w:r>`);
    }

    paragraphs.push(`<w:p>${runs.join('')}</w:p>`);
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphs.join('\n    ')}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>`;

  const commentsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  ${comments.map((c) => `<w:comment w:id="${c.id}" w:author="${escapeXml(c.author)}" w:date="${escapeXml(c.date)}"><w:p><w:r><w:t xml:space="preserve">${escapeXml(c.text)}</w:t></w:r></w:p></w:comment>`).join('\n  ')}
</w:comments>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>
</Relationships>`;

  const zipped = zipSync({
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(rootRelsXml),
    'word/_rels/document.xml.rels': strToU8(docRelsXml),
    'word/document.xml': strToU8(documentXml),
    'word/comments.xml': strToU8(commentsXml),
  });

  return Buffer.from(zipped);
}
