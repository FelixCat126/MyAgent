import fs from 'node:fs/promises';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument } from 'pdf-lib';
import { unzipSync } from 'fflate';
import { runWorkspaceObjectSmoke } from './professional-pack-tour-ui.mjs';

const utf8 = (bytes) => new TextDecoder().decode(bytes);

function markdownTableStructureErrors(markdown) {
  const lines = markdown.split('\n');
  const errors = [];
  const separator = /^\|(?:\s*:?-{3,}:?\s*\|)+$/;
  for (let index = 1; index < lines.length; index += 1) {
    if (!separator.test(lines[index])) continue;
    if (!lines[index - 1]?.startsWith('|')) errors.push(`line ${index + 1}: missing table header`);
    if ((lines[index - 2] ?? '') !== '') errors.push(`line ${index}: table header is not a standalone block`);
    let end = index + 1;
    while (end < lines.length && lines[end].startsWith('|')) end += 1;
    if (end < lines.length && lines[end] !== '') errors.push(`line ${end + 1}: table is not separated from following content`);
  }
  return errors;
}

function hasSourceAnchoredWorkProductMark(markdown) {
  const quality = markdown.indexOf('## 来源质量、OCR 与截断警告');
  const mark = markdown.indexOf('> 成果标记：');
  const sources = markdown.indexOf('## 来源清单');
  return quality >= 0 && quality < mark && mark < sources
    && markdown.indexOf('> 成果标记：', mark + 1) < 0;
}

function hasStandaloneAmendmentTables(markdown) {
  return markdownTableStructureErrors(markdown).length === 0
    && markdown.includes('\n\n| 组合特征 ID | 来源要素 | 权利要求 | 原文 | 依赖路径 |\n| --- | --- | --- | --- | --- |')
    && markdown.includes('\n\n| 映射 | 特征 | 人工内容陈述 | 证据 | 反证 |\n| --- | --- | --- | --- | --- |');
}

function archiveEntry(entries, suffix) {
  const names = Object.keys(entries).filter((name) => name === suffix || name.endsWith(suffix));
  if (names.length !== 1) throw new Error(`ZIP 条目 ${suffix} 数量应为 1，实际 ${names.length}`);
  return names[0];
}

async function readIpArchive(bytes, sha256) {
  const entries = unzipSync(bytes);
  const jsonName = Object.keys(entries).find((name) => name.endsWith('.json') && name !== 'manifest.json');
  const docxName = archiveEntry(entries, '.docx');
  const pdfName = archiveEntry(entries, '.pdf');
  const markdownName = archiveEntry(entries, '.md');
  const docxEntries = unzipSync(entries[docxName]);
  const manifest = JSON.parse(utf8(entries['manifest.json']));
  const manifestHashesMatch = Array.isArray(manifest.artifacts) && manifest.artifacts.length > 0
    && manifest.artifacts.every((artifact) => typeof artifact.relativePath === 'string'
      && entries[artifact.relativePath] && sha256(entries[artifact.relativePath]) === artifact.sha256);
  return {
    entries,
    jsonName,
    json: jsonName ? JSON.parse(utf8(entries[jsonName])) : undefined,
    docxName,
    docxEntries,
    docxXml: utf8(docxEntries['word/document.xml']),
    pdfName,
    pdf: await PDFDocument.load(entries[pdfName]),
    markdownName,
    markdown: utf8(entries[markdownName]),
    manifest,
    manifestHashesMatch,
  };
}

async function publishedFileHashesMatch(publication, sha256) {
  if (!Array.isArray(publication?.artifacts) || !publication.artifacts.length) return false;
  for (const artifact of publication.artifacts) {
    const bytes = await fs.readFile(artifact.path);
    if (bytes.length !== artifact.size || sha256(bytes) !== artifact.sha256) return false;
  }
  return true;
}

function independentAmendmentSnapshot(version) {
  const claim2 = version.candidateDag.nodes.find((node) => node.claimId === 'claim-2');
  return {
    id: version.id,
    valid: version.valid,
    revision: version.revision,
    originalTopologicalOrder: version.originalDag.topologicalOrder,
    candidateTopologicalOrder: version.candidateDag.topologicalOrder,
    claim2Dependencies: claim2?.dependencyClaimIds,
    claim2ResolvedDependencies: claim2?.resolvedDependencyClaimIds,
    claim2ElementIds: claim2?.ownElementIds,
    originalFeatureCount: version.originalFeatures.length,
    candidateFeatureCount: version.candidateFeatures.length,
    claimClassifications: version.claimClassifications.map((item) => [item.claimSet, item.claimId, item.status]),
    basisCoverage: version.basisCoverage,
    basisStates: version.featureChanges.map((change) => [change.id, change.basisCoverage]),
    responseImpacts: version.responseImpacts.map((impact) => ({
      opinionId: impact.opinionId,
      recalculationRevision: impact.recalculationRevision,
      classificationCount: impact.classifications.length,
      dispositionCounts: impact.dispositionCounts,
      featureChangeIds: impact.featureChangeIds,
      evidenceIds: impact.evidenceIds,
      counterEvidenceIds: impact.counterEvidenceIds,
    })),
  };
}

function expectedAmendmentSnapshot(id, revision = 1, valid = true) {
  return {
    id,
    valid,
    revision,
    originalTopologicalOrder: ['claim-1', 'claim-2'],
    candidateTopologicalOrder: ['claim-1', 'claim-2'],
    claim2Dependencies: ['claim-1'],
    claim2ResolvedDependencies: ['claim-1'],
    claim2ElementIds: ['claim-2:element:0', 'claim-2:element:1'],
    originalFeatureCount: 3,
    candidateFeatureCount: 4,
    claimClassifications: [
      ['original', 'claim-1', 'unchanged'], ['original', 'claim-2', 'modified'],
      ['candidate', 'claim-1', 'unchanged'], ['candidate', 'claim-2', 'modified'],
    ],
    basisCoverage: valid
      ? { requiredChangeIds: ['change-modified', 'change-added'], coveredChangeIds: ['change-modified', 'change-added'], missingChangeIds: [] }
      : { requiredChangeIds: ['change-modified', 'change-added'], coveredChangeIds: [], missingChangeIds: ['change-modified', 'change-added'] },
    basisStates: valid
      ? [['change-modified', 'covered'], ['change-added', 'covered']]
      : [['change-modified', 'missing'], ['change-added', 'missing']],
    responseImpacts: [{
      opinionId: 'opinion-1', recalculationRevision: revision, classificationCount: 4,
      dispositionCounts: { retained: 2, 'revise-required': 2, withdrawn: 0, 'not-applicable': 0 },
      featureChangeIds: ['change-modified', 'change-added'], evidenceIds: ['evidence-1'], counterEvidenceIds: ['counter-1'],
    }],
  };
}

function tourAmendmentVersion(id, source, contentRevision = 1) {
  const basis = (locator, excerpt) => ({
    sourceRefs: [{ sourceId: source.id, locator, excerpt }],
    confirmation: {
      status: 'confirmed', subjectRevision: contentRevision, reviewer: 'TEST-ONLY-TOUR-BASIS-REVIEWER',
      decidedAt: '2099-01-02T00:00:00Z', note: '仅人工定位依据，不判断可修改性',
    },
  });
  return {
    id, title: id === 'version-a' ? 'TEST-ONLY 采用版本' : 'TEST-ONLY 备选版本',
    claims: [
      {
        id: 'claim-1', patentId: 'CN-TOUR-AMENDMENT', claimNumber: '1', kind: 'independent',
        text: '一种装置，包括壳体；设置于壳体内的传感器。', references: [], source: { ...source, locator: '权利要求书第1项' },
      },
      {
        id: 'claim-2', patentId: 'CN-TOUR-AMENDMENT', claimNumber: '2', kind: 'dependent',
        text: id === 'version-a'
          ? '根据权利要求1所述的装置，还包括无线模块；所述无线模块设置于壳体内。'
          : '根据权利要求1所述的装置，还包括无线模块；所述无线模块固定于壳体。',
        references: ['1'], source: { ...source, locator: '权利要求书第2项及修改底稿' },
      },
    ],
    featureChanges: [
      {
        id: 'change-modified', claimId: 'claim-2', change: 'modified',
        originalElementId: 'claim-2:element:0', candidateElementId: 'claim-2:element:0',
        basis: basis('说明书[0012]及权利要求2', '无线模块和壳体的原始记载'),
        evidenceIds: ['evidence-1'], counterEvidenceIds: ['counter-1'], note: 'TEST-ONLY 人工修改归类',
      },
      {
        id: 'change-added', claimId: 'claim-2', change: 'added', candidateElementId: 'claim-2:element:1',
        basis: basis('说明书[0012]新增特征定位', id === 'version-a' ? '无线模块设置于壳体内' : '无线模块固定于壳体'),
        evidenceIds: ['evidence-1'], counterEvidenceIds: ['counter-1'], note: 'TEST-ONLY 人工新增依据定位',
      },
    ],
    opinionClassifications: [
      { opinionId: 'opinion-1', claimSet: 'original', claimId: 'claim-1', disposition: 'retained', rationale: 'TEST-ONLY 原独立权项意见保留' },
      { opinionId: 'opinion-1', claimSet: 'original', claimId: 'claim-2', disposition: 'revise-required', rationale: 'TEST-ONLY 原从属权项意见需修订' },
      { opinionId: 'opinion-1', claimSet: 'candidate', claimId: 'claim-1', disposition: 'retained', rationale: 'TEST-ONLY 候选独立权项意见保留' },
      { opinionId: 'opinion-1', claimSet: 'candidate', claimId: 'claim-2', disposition: 'revise-required', rationale: 'TEST-ONLY 候选从属权项意见需修订' },
    ],
  };
}

function tourPatentInput(source) {
  const claimSource = (locator) => ({ ...source, locator });
  const ref = (locator, excerpt) => [{ sourceId: source.id, locator, excerpt }];
  return {
    patentId: 'CN-TOUR-AMENDMENT', selectedClaimId: 'claim-1', normalization: 'none',
    claims: [
      {
        id: 'claim-1', patentId: 'CN-TOUR-AMENDMENT', claimNumber: '1', kind: 'independent',
        text: '一种装置，包括壳体；设置于壳体内的传感器。', references: [], source: claimSource('权利要求书第1项'), revision: 1,
        confirmation: { status: 'confirmed', subjectRevision: 1, reviewer: 'TEST-ONLY-TOUR-CLAIM-REVIEWER' },
      },
      {
        id: 'claim-2', patentId: 'CN-TOUR-AMENDMENT', claimNumber: '2', kind: 'dependent',
        text: '根据权利要求1所述的装置，还包括无线模块。', references: ['1'], source: claimSource('权利要求书第2项'), revision: 1,
        confirmation: { status: 'confirmed', subjectRevision: 1, reviewer: 'TEST-ONLY-TOUR-CLAIM-REVIEWER' },
      },
    ],
    materials: [{
      id: 'material-1',
      text: '一种装置，包括壳体；设置于壳体内的传感器。根据权利要求1所述的装置，还包括无线模块。证据与反证均人工冻结。',
      source: claimSource('证据与反证全文'), revision: 1,
    }],
    procedure: {
      mode: 'invalidity', caseId: 'TEST-ONLY-TOUR-AMENDMENT-CASE', referenceDate: '2098-01-01',
      claimCombinations: [{ id: 'combo-1', citedClaimIds: ['claim-2'], note: 'TEST-ONLY 显式依赖组合' }],
      claimConstructions: [{
        id: 'construction-1', term: '传感器', featureIds: ['claim-1:element:1'],
        interpretations: [
          { side: 'invalidity-requester', text: 'TEST-ONLY 请求方解释原文', sourceRefs: ref('请求书第2段', '请求方解释') },
          { side: 'patentee', text: 'TEST-ONLY 专利权人解释原文', sourceRefs: ref('答复底稿第2段', '专利权人解释') },
        ],
      }],
      issues: [{
        id: 'issue-1', title: 'TEST-ONLY 无线模块争点', combinationId: 'combo-1', constructionIds: ['construction-1'],
        featureMappings: [{
          id: 'mapping-1', featureId: 'claim-2:element:0', content: 'TEST-ONLY 人工映射，不自动认定',
          evidenceIds: ['evidence-1'], counterEvidenceIds: ['counter-1'],
        }],
      }],
      evidence: [
        {
          id: 'evidence-1', side: 'evidence', title: 'TEST-ONLY 引证材料', content: 'TEST-ONLY 证据内容', decisive: true,
          sourceRefs: ref('证据第[0021]段', '无线模块'), publicationDate: '2097-01-01',
          availability: { status: 'available', reason: 'TEST-ONLY 已核对冻结来源', checkedAt: '2099-01-01T00:00:00Z' },
        },
        {
          id: 'counter-1', side: 'counter-evidence', title: 'TEST-ONLY 反证材料', content: 'TEST-ONLY 反证内容', decisive: false,
          sourceRefs: ref('反证第[0030]段', '不同模块结构'), publicationDate: '2097-06',
          availability: { status: 'available', reason: 'TEST-ONLY 已核对冻结来源' },
        },
      ],
      invalidityGrounds: [{
        id: 'ground-1', issueId: 'issue-1', category: 'novelty', statement: 'TEST-ONLY 人工无效理由原文，引擎不判断成立与否',
        sourceRefs: ref('请求书第4页', '人工无效理由'),
      }],
      responseOpinions: [{
        id: 'opinion-1', issueId: 'issue-1', text: 'TEST-ONLY 人工答复意见，修订后重新分类并复核', amendmentIds: [],
        sourceRefs: ref('答复底稿第1段', '人工答复意见'),
      }],
      amendments: [],
      amendmentVersions: [tourAmendmentVersion('version-a', source), tourAmendmentVersion('version-b', source)],
      proceduralDeadlines: [{
        id: 'deadline-1', title: 'TEST-ONLY 答复期限', dueAt: '2099-12-31', status: 'pending',
        sourceRefs: ref('通知书期限栏', '答复期限'), note: '不读取时钟，不推断逾期',
      }],
    },
  };
}

async function writeIpTourImages(documentsDir) {
  const canvas = createCanvas(48, 32);
  const canvasContext = canvas.getContext('2d');
  canvasContext.fillStyle = '#155e75';
  canvasContext.fillRect(0, 0, 48, 32);
  const leftPath = path.join(documentsDir, '左图样.png');
  await fs.writeFile(leftPath, canvas.toBuffer('image/png'));
  canvasContext.fillStyle = '#0f766e';
  canvasContext.fillRect(0, 0, 48, 32);
  const rightPath = path.join(documentsDir, '右图样.jpg');
  await fs.writeFile(rightPath, canvas.toBuffer('image/jpeg'));
  return { leftPath, rightPath };
}

export const ipCnTourScenario = {
  packId: 'ip-cn',
  selectionCheck: '知识产权可独立选择',
  async prepareUiSources(directory) {
    const { leftPath, rightPath } = await writeIpTourImages(directory);
    return [leftPath, rightPath];
  },
  async uiSmoke(context) {
    const { check, saveSample } = context;
    const sourcePath = path.join(context.documentsDir, 'professional-ui-source.txt');
    const source = {
      id: 'UI-WORK-SOURCE', quality: 'original', title: 'TEST-ONLY 作品底稿',
      locator: '全文第1段', excerpt: 'TEST-ONLY 作品创作记录', capturedAt: '2099-01-01T00:00:00Z',
    };
    const input = {
      sources: [{
        sourceId: source.id, path: sourcePath, name: path.basename(sourcePath), mimeType: 'text/plain',
        quality: 'original', locator: source.locator, capturedAt: source.capturedAt,
      }],
      engineRequest: {
        kind: 'work',
        input: {
          options: { workId: 'WORK-UI' },
          events: [{
            id: 'event-ui', workId: 'WORK-UI', kind: 'creation-claim', occurredAt: '2099',
            description: 'TEST-ONLY 界面作品证据事件', sources: [source], revision: 1,
            review: { status: 'pending', subjectRevision: 1 },
          }],
        },
      },
    };
    const leftPath = path.join(context.documentsDir, '左图样.png');
    const rightPath = path.join(context.documentsDir, '右图样.jpg');
    const preflightSign = (side, text, mimeType) => {
      const sourceId = side === 'left' ? 'UI-IP-LEFT-IMAGE' : 'UI-IP-RIGHT-IMAGE';
      const imageSource = {
        id: sourceId, quality: 'original', title: `TEST-ONLY-IP-PREFLIGHT-${side}-SENSITIVE`,
        locator: `${side} image source`, excerpt: `TEST-ONLY-IP-PREFLIGHT-${side}-RAW`, capturedAt: '2099-01-01T00:00:00Z',
      };
      return {
        id: `UI-IP-${side}`, text, revision: 1, sources: [imageSource],
        review: { status: 'pending', subjectRevision: 1 },
        image: { uri: '', mimeType, width: 0, height: 0, byteLength: 0, sha256: '', source: imageSource },
        goods: [{
          id: `UI-IP-${side}-GOODS`, description: 'TEST-ONLY-IP-PREFLIGHT-GOODS-SECRET', classNumber: 9,
          classificationVersion: 'NCL-12-2026', sources: [imageSource],
        }],
      };
    };
    const preflightInput = {
      requestId: 'ui-ip-trademark-preflight', imageMaterialFiles: { left: leftPath, right: rightPath },
      sources: [
        { sourceId: 'UI-IP-LEFT-IMAGE', path: leftPath, name: '左图样.png', mimeType: 'image/png', quality: 'original' },
        { sourceId: 'UI-IP-RIGHT-IMAGE', path: rightPath, name: '右图样.jpg', mimeType: 'image/jpeg', quality: 'original' },
      ],
      engineRequest: {
        schemaVersion: 1, kind: 'trademark', operation: 'run',
        input: {
          left: preflightSign('left', 'TEST-ONLY-IP-PREFLIGHT-LEFT-RAW', 'image/png'),
          right: preflightSign('right', 'test-only-ip-preflight-left-raw', 'image/jpeg'),
        },
      },
    };
    await runWorkspaceObjectSmoke({
      ...context, packId: 'ip-cn', actionId: 'run-work', input, viewIds: ['sources', 'trademark', 'work'],
      preflightActionId: 'preflight-trademark', preflightInput, preflightNoCheckpoint: true,
      preflightResultViewLabel: '商标真实材料预检结果',
      preflightExpectedTexts: ['same', 'exact-description', 'image/png', 'image/jpeg', '48', '32', 'not-performed'],
      preflightOutputForbiddenTexts: [
        'TEST-ONLY-IP-PREFLIGHT-LEFT-RAW', 'test-only-ip-preflight-left-raw', 'TEST-ONLY-IP-PREFLIGHT-GOODS-SECRET',
        'TEST-ONLY-IP-PREFLIGHT-left-SENSITIVE', 'TEST-ONLY-IP-PREFLIGHT-right-SENSITIVE', leftPath, rightPath, 'originalPath', 'snapshotPath', 'file://',
      ],
      sourcePickerId: 'material-files', sourceFileName: 'professional-ui-source.txt',
      resultViewLabel: '结果与来源 QA', expectedTexts: ['event-ui', 'WORK-UI', '2099'],
      screenshotName: 'ip-cn-ui-run-completed',
    });
    await runWorkspaceObjectSmoke({
      ...context, packId: 'ip-cn', actionId: 'review-current', viewIds: ['review'],
      input: {
        kind: 'work',
        decisions: {
          evidenceEvents: {
            'event-ui': {
              status: 'confirmed', subjectRevision: 1, reviewer: 'TEST-ONLY-UI-REVIEWER',
              decidedAt: '2099-01-02T00:00:00Z', note: '仅确认来源事件，不形成法律结论',
            },
          },
        },
      },
      resultViewLabel: '结果与来源 QA', expectedTexts: ['event-ui', 'confirmed'],
      screenshotName: 'ip-cn-ui-review-completed',
    });
    const uiDelivery = await runWorkspaceObjectSmoke({
      ...context, packId: 'ip-cn', actionId: 'deliver-current', viewIds: ['artifacts'], input: { kind: 'work', workProduct: { status: 'draft', testOnly: false } },
      resultViewLabel: '成果与不可变发布', expectedTexts: ['已交付文件', '打开文件'],
      screenshotName: 'ip-cn-ui-delivery-completed',
    });
    const uiArchive = uiDelivery.result.outputs.publication.archive.path;
    const uiReadback = await readIpArchive(await fs.readFile(uiArchive), context.sha256);
    const uiMaterialNames = Object.keys(uiReadback.entries).filter((name) => name.startsWith('materials/'));
    check('知识产权作品真实 DOCX/PDF/JSON/ZIP 与逐文件哈希回读', uiReadback.pdf.getPageCount() > 0
      && uiReadback.docxXml.includes('event-ui') && uiReadback.json.result.entries[0].event.id === 'event-ui'
      && uiReadback.manifestHashesMatch && await publishedFileHashesMatch(uiDelivery.result.outputs.publication, context.sha256),
    { pages: uiReadback.pdf.getPageCount(), entries: Object.keys(uiReadback.entries) });
    check('知识产权普通隐私边界不冒充密封且按任务隔离授权来源', context.activeRelease.manifest.privacy?.classification !== 'sensitive'
      && uiDelivery.sensitive !== true && uiMaterialNames.length === 1
      && context.sha256(uiReadback.entries[uiMaterialNames[0]]) === context.sha256(await fs.readFile(sourcePath))
      && !Object.keys(uiReadback.entries).some((name) => /左图样|右图样|专利修改依据/.test(name)), { uiMaterialNames });
    await saveSample('ipWorkArchive', uiArchive, '知识产权作品来源核查-draft.zip');

    const patentSource = {
      id: 'UI-PATENT-RESTORATION', quality: 'original', title: 'TEST-ONLY 专利期限与恢复材料',
      locator: '恢复权利请求及结果通知书首页', excerpt: 'TEST-ONLY 用户提供的恢复事实', capturedAt: '2099-01-01T00:00:00Z',
    };
    const restorationPatent = tourPatentInput(patentSource);
    delete restorationPatent.procedure.amendmentVersions;
    restorationPatent.procedure.proceduralDeadlines[0] = {
      ...restorationPatent.procedure.proceduralDeadlines[0], dueAt: '2098-01-01', status: 'missed',
      restoration: {
        outcome: 'granted', requestedAt: '2098-01-10', requestDueAt: '2098-03-10', outcomeAt: '2098-02-01',
        sourceRefs: [{ sourceId: patentSource.id, locator: patentSource.locator, excerpt: patentSource.excerpt }],
        receiptReference: 'TEST-ONLY-UI-RESTORATION-RECEIPT', note: '不推定两个月，不改写原 missed',
      },
    };
    const restorationRun = await runWorkspaceObjectSmoke({
      ...context, packId: 'ip-cn', actionId: 'run-patent', viewIds: ['sources', 'patent', 'patent-procedure'],
      input: {
        sources: [{ sourceId: patentSource.id, path: sourcePath, name: path.basename(sourcePath), mimeType: 'text/plain', quality: 'original' }],
        engineRequest: { schemaVersion: 1, kind: 'patent', operation: 'run', input: restorationPatent },
      },
      sourcePickerId: 'material-files', sourceFileName: 'professional-ui-source.txt',
      resultViewLabel: '结果与来源 QA', expectedTexts: ['granted', 'RESTORATION_NOT_GRANTED', 'missed'],
      screenshotName: 'ip-cn-ui-restoration-run-completed',
    });
    const restorationPayload = restorationRun.result?.outputs?.review;
    const restorationProcedure = restorationPayload?.result?.procedure;
    check('知识产权界面 granted 恢复在当前人工 acknowledge 前仍阻断 final', restorationProcedure?.proceduralDeadlines?.[0]?.status === 'missed'
      && restorationProcedure.proceduralDeadlines[0].restoration?.outcome === 'granted'
      && restorationProcedure.currentReview.finalDeliveryBlockers.includes('RESTORATION_NOT_GRANTED:deadline-1')
      && restorationProcedure.currentReview.readyForFinalDelivery === false, restorationProcedure?.currentReview);
    const restorationReviewed = await runWorkspaceObjectSmoke({
      ...context, packId: 'ip-cn', actionId: 'review-current', viewIds: ['review'],
      input: {
        kind: 'patent', decisions: {
          claimRows: Object.fromEntries(restorationPayload.result.rows.map((row) => [row.id, {
            status: 'confirmed', subjectRevision: row.review.subjectRevision, reviewer: 'TEST-ONLY-UI-RESTORATION-CLAIM', note: '仅确认当前定位',
          }])),
          patentProcedure: [
            ...restorationProcedure.qaIssues.map((issue) => ({
              targetType: 'qa', targetId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision,
              decision: 'acknowledge', reviewer: 'TEST-ONLY-UI-RESTORATION-QA', reason: '核对当前恢复日期和冻结来源',
            })),
            ...restorationProcedure.reviewItems.map((item) => ({
              targetType: 'analysis', targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
              decision: 'adopt', reviewer: 'TEST-ONLY-UI-RESTORATION-ATTORNEY', reason: '人工采用当前工作底稿',
            })),
          ],
        },
      },
      resultViewLabel: '结果与来源 QA', expectedTexts: ['granted', 'readyForFinalDelivery'],
      screenshotName: 'ip-cn-ui-restoration-review-completed',
    });
    const reviewedRestoration = restorationReviewed.result?.outputs?.reviewed;
    check('知识产权界面当前恢复复核解除阻断但不改写原期限或推断官方结果', reviewedRestoration?.result?.procedure?.currentReview?.readyForFinalDelivery === true
      && reviewedRestoration.result.procedure.proceduralDeadlines[0].status === 'missed'
      && reviewedRestoration.result.procedure.proceduralDeadlines[0].responseClosureStatus === 'open'
      && reviewedRestoration.result.procedure.currentResponseDelivery.officialAcceptanceInferred === false, reviewedRestoration?.result?.procedure?.currentReview);
    const restorationDelivery = await runWorkspaceObjectSmoke({
      ...context, packId: 'ip-cn', actionId: 'deliver-current', viewIds: ['artifacts'],
      input: { kind: 'patent', workProduct: { status: 'final', testOnly: false } },
      resultViewLabel: '成果与不可变发布', expectedTexts: ['已交付文件', '打开文件'],
      screenshotName: 'ip-cn-ui-restoration-final-completed',
    });
    const restorationPublication = restorationDelivery.result?.outputs?.publication;
    const restorationArchive = restorationPublication?.archive?.path
      ? await readIpArchive(await fs.readFile(restorationPublication.archive.path), context.sha256) : null;
    const restorationWorkbook = restorationDelivery.result?.outputs?.document?.workbook;
    check('知识产权界面恢复 final 真实发布并在工作簿计划/JSON 保留原 missed 与恢复链', restorationPublication?.mode === 'final'
      && restorationPublication.testDraft === false && restorationPublication.externalSubmission === false
      && restorationArchive?.json?.result?.procedure?.proceduralDeadlines?.[0]?.status === 'missed'
      && restorationArchive.json.result.procedure.proceduralDeadlines[0].restoration?.outcome === 'granted'
      && restorationArchive.markdown.includes('granted 不将原 missed 期限改写为 completed')
      && restorationWorkbook?.sheets?.find((sheet) => sheet.name === '权利恢复')?.rows?.[0]?.[0] === 'deadline-1'
      && await publishedFileHashesMatch(restorationPublication, context.sha256),
    { generationId: restorationPublication?.generationId, entries: Object.keys(restorationArchive?.entries ?? {}) });
    await saveSample('ipRestorationFinalArchive', restorationPublication.archive.path, 'TEST-ONLY-知识产权权利恢复-final.zip');
  },
  updatePlan: {
    permissionExpansion: { id: 'runtime.tasks', apiVersion: '1.0.0', permission: 'tools.invoke', hosts: ['myagent:professional-pack-host'] },
  },
  async runBusiness(context) {
    const { documentsDir, check, grant, runTask, activeRelease, updateReleases, saveSample, sha256, evaluate, active } = context;
    const { leftPath, rightPath } = await writeIpTourImages(documentsDir);
    const patentPath = path.join(documentsDir, '专利修改依据与证据.txt');
    await fs.writeFile(patentPath, [
      'TEST-ONLY 权利要求1：一种装置，包括壳体；设置于壳体内的传感器。',
      'TEST-ONLY 权利要求2：根据权利要求1所述的装置，还包括无线模块。',
      'TEST-ONLY 说明书[0012]：无线模块设置于壳体内，也可固定于壳体。',
      'TEST-ONLY 证据与反证、双方解释和人工答复底稿均保留在同一人工作业来源。',
    ].join('\n'), 'utf8');
    const ipFiles = [
      { path: leftPath, name: '左图样.png', type: 'image/png' },
      { path: rightPath, name: '右图样.jpg', type: 'image/jpeg' },
      { path: patentPath, name: '专利修改依据与证据.txt', type: 'text/plain' },
    ];
    const ipGrant = await grant('ip-cn', ipFiles);
    const source = (id) => ({ id, quality: 'original' });
    const trademark = (id, text, mimeType) => ({
      id,
      text,
      revision: 1,
      sources: [source(id)],
      image: { uri: '', mimeType, width: 0, height: 0, byteLength: 0, sha256: '', source: source(id) },
      goods: [{ id: `${id}-goods`, description: '计算机软件', classNumber: 9, classificationVersion: 'NCL-12-2026', sources: [source(id)] }],
    });
    const patentSource = {
      id: 'PATENT-TOUR-SOURCE', quality: 'original', title: 'TEST-ONLY 专利修改依据与证据',
      locator: '全文', excerpt: '权利要求、说明书、证据与人工答复底稿', capturedAt: '2099-01-01T00:00:00Z',
    };
    const patentSources = [{ sourceId: patentSource.id, path: patentPath, name: '专利修改依据与证据.txt', mimeType: 'text/plain' }];
    const ipSources = [
      { sourceId: 'left', path: leftPath, name: '左图样.png', mimeType: 'image/png' },
      { sourceId: 'right', path: rightPath, name: '右图样.jpg', mimeType: 'image/jpeg' },
    ];
    const ipInput = { requestId: 'portal-ip-source', engineRequest: { schemaVersion: 1, kind: 'trademark', operation: 'run', input: { left: trademark('left', 'ＡＢＣ', 'image/png'), right: trademark('right', 'abc', 'image/jpeg') } }, sources: ipSources };
    const ipTask = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-run',packId:'ip-cn',executionId:'ip-cn-run',operation:'run',input:${JSON.stringify(ipInput)},grantIds:${JSON.stringify(ipGrant.grantIds)},actionId:'run-trademark',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const ipDeliveryInput = { requestId: 'portal-ip-source', schemaVersion: 1, kind: 'trademark', operation: 'deliver', expectedRevision: 1, delivery: { generationId: 'portal-ip-generation-v1' } };
    const ipDelivery = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-delivery',packId:'ip-cn',executionId:'ip-cn-deliver',operation:'deliver',grantIds:${JSON.stringify(ipGrant.grantIds)},parentTaskId:${JSON.stringify(ipTask.id)},input:${JSON.stringify(ipDeliveryInput)},actionId:'deliver-current',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    check('知识产权真实发布回执按 generation 写入历史', ipDelivery.result.outputs.publication?.generationId === 'portal-ip-generation-v1'
      && ipDelivery.result.outputs.publication?.mode === 'draft'
      && ipDelivery.result.outputs.recorded?.publications?.length === 1
      && ipDelivery.result.outputs.recorded?.publication?.sourceFingerprint === ipDelivery.result.outputs.document?.sourceFingerprint);
    const trademarkResult = ipDelivery.result.outputs.document?.result;
    const leftBytes = await fs.readFile(leftPath);
    const rightBytes = await fs.readFile(rightPath);
    check('知识产权商标独立数值与状态断言来自真实解码和确定性比较', trademarkResult?.text?.status === 'same'
      && trademarkResult.text.leftNormalized === 'abc' && trademarkResult.text.rightNormalized === 'abc'
      && trademarkResult.goodsRows.length === 1 && trademarkResult.goodsRows[0].kind === 'exact-description'
      && trademarkResult.goodsRows[0].classNumber === 9
      && [trademarkResult.left.image, trademarkResult.right.image].every((image) => image.width === 48 && image.height === 32)
      && trademarkResult.left.image.byteLength === leftBytes.length && trademarkResult.right.image.byteLength === rightBytes.length
      && trademarkResult.left.image.sha256 === sha256(leftBytes) && trademarkResult.right.image.sha256 === sha256(rightBytes),
    { text: trademarkResult?.text, goodsRows: trademarkResult?.goodsRows, left: trademarkResult?.left?.image, right: trademarkResult?.right?.image });
    const ipArchive = ipDelivery.result.outputs.publication.archive.path;
    const ipReadback = await readIpArchive(await fs.readFile(ipArchive), sha256);
    const ipEntries = ipReadback.entries;
    const ipMedia = Object.keys(ipReadback.docxEntries).filter((name) => name.startsWith('word/media/') && !name.endsWith('/'));
    const ipMaterialNames = Object.keys(ipEntries).filter((name) => name.startsWith('materials/'));
    check('知识产权商标 DOCX 嵌入真实图样且 PDF/JSON/ZIP 可独立回读', ipMedia.length === 2
      && new Set(ipMedia.map((name) => sha256(ipReadback.docxEntries[name]))).size === 2
      && ipMedia.every((name) => [sha256(leftBytes), sha256(rightBytes)].includes(sha256(ipReadback.docxEntries[name])))
      && ipReadback.markdown.includes('| 元数据 | 左图样 | 右图样 |\n| --- | --- | --- |')
      && ipReadback.markdown.includes('| 宽 × 高 | 48 × 32 | 48 × 32 |')
      && !ipReadback.markdown.includes('| 侧别 | URI | MIME | 宽 | 高 | 字节数 | SHA-256 | 来源 |')
      && markdownTableStructureErrors(ipReadback.markdown).length === 0
      && ipReadback.pdf.getPageCount() >= 2 && ipReadback.docxXml.includes('商标材料来源核查')
      && ipReadback.json.result.text.status === 'same' && ipReadback.json.result.left.image.width === 48
      && ipReadback.manifestHashesMatch && await publishedFileHashesMatch(ipDelivery.result.outputs.publication, sha256),
    { docx: ipReadback.docxName, pdf: ipReadback.pdfName, json: ipReadback.jsonName, ipMedia, pages: ipReadback.pdf.getPageCount() });
    check('知识产权商标归档仅含两项授权图样且来源字节未变化', ipMaterialNames.length === 2
      && ipMaterialNames.some((name) => name.endsWith('左图样.png') && sha256(ipEntries[name]) === sha256(leftBytes))
      && ipMaterialNames.some((name) => name.endsWith('右图样.jpg') && sha256(ipEntries[name]) === sha256(rightBytes))
      && !Object.keys(ipEntries).some((name) => /professional-ui-source|专利修改依据/.test(name)), { ipMaterialNames });
    await saveSample('ipArchive', ipArchive, '知识产权交付.zip');

    const patentRunInput = {
      requestId: 'portal-ip-amendment-source', sources: patentSources,
      engineRequest: { schemaVersion: 1, kind: 'patent', operation: 'run', input: tourPatentInput(patentSource) },
    };
    const patentRun = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-amendment-run',packId:'ip-cn',executionId:'ip-cn-run',operation:'run',input:${JSON.stringify(patentRunInput)},grantIds:${JSON.stringify(ipGrant.grantIds)},actionId:'run-patent',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const patentPayload = patentRun.result.outputs.review;
    const firstVersions = patentPayload?.result?.procedure?.amendmentVersions;
    const firstSnapshots = firstVersions?.map(independentAmendmentSnapshot);
    const expectedFirstSnapshots = ['version-a', 'version-b'].map((id) => expectedAmendmentSnapshot(id));
    check('知识产权双候选独立数值断言：完整 DAG、4 项权项归类、2 项依据和 4 项答复影响', JSON.stringify(firstSnapshots) === JSON.stringify(expectedFirstSnapshots), firstSnapshots);
    const patentSourceHash = sha256(await fs.readFile(patentPath));
    check('知识产权每个候选依据只解析到真实冻结专利来源', firstVersions?.length === 2
      && firstVersions.every((version) => version.featureChanges.every((change) => change.basis?.resolvedSources?.length === 1
        && change.basis.resolvedSources[0].sourceId === patentSource.id && change.basis.resolvedSources[0].sha256 === patentSourceHash))
      && firstVersions[0].claims[1].text.includes('设置于壳体内') && !firstVersions[0].claims[1].text.includes('固定于壳体')
      && firstVersions[1].claims[1].text.includes('固定于壳体')
      && firstVersions[0].candidateFeatures[3].text.includes('设置于壳体内')
      && firstVersions[1].candidateFeatures[3].text.includes('固定于壳体')
      && patentPayload.result.procedure.currentReview.readyForFinalDelivery === false
      && patentPayload.result.procedure.reviewItems.every((item) => item.status === 'pending'), { patentSourceHash });

    const currentProcedure = patentPayload.result.procedure;
    const patentProcedureDecisions = [
      ...currentProcedure.qaIssues.map((issue) => ({
        targetType: 'qa', targetId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision,
        decision: 'acknowledge', reviewer: 'TEST-ONLY-TOUR-QA', reason: '核对当前冻结来源与 QA 边界', decidedAt: '2099-01-03T00:00:00Z',
      })),
      ...currentProcedure.reviewItems.map((item) => ({
        targetType: 'analysis', targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
        decision: item.subjectType === 'amendment-version' && item.subjectId !== 'version-a' ? 'not-adopt' : 'adopt',
        reviewer: 'TEST-ONLY-TOUR-ATTORNEY', reason: '代理师复核当前完整版本、依据和重算影响', decidedAt: '2099-01-03T00:00:00Z',
      })),
    ];
    const claimRows = Object.fromEntries(patentPayload.result.rows.map((row) => [row.id, {
      status: 'confirmed', subjectRevision: row.review.subjectRevision,
      reviewer: 'TEST-ONLY-TOUR-CLAIM-REVIEWER', decidedAt: '2099-01-03T00:00:00Z', note: '仅确认当前来源定位',
    }]));
    const patentReviewInput = {
      requestId: 'portal-ip-amendment-review', schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 1,
      decisions: { claimRows, patentProcedure: patentProcedureDecisions },
    };
    const patentReviewed = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-amendment-reviewed',packId:'ip-cn',executionId:'ip-cn-review',operation:'review',parentTaskId:${JSON.stringify(patentRun.id)},input:${JSON.stringify(patentReviewInput)},grantIds:${JSON.stringify(ipGrant.grantIds)},actionId:'review-current',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const reviewedPayload = patentReviewed.result.outputs.reviewed;
    check('知识产权代理师只采用 version-a 且 8 adopt / 1 not-adopt / 0 pending 门禁通过', reviewedPayload?.result?.procedure?.adoptedAmendmentVersionId === 'version-a'
      && reviewedPayload.result.procedure.currentReview.readyForFinalDelivery === true
      && reviewedPayload.result.procedure.currentReview.adoptedCount === 8
      && reviewedPayload.result.procedure.currentReview.notAdoptedCount === 1
      && reviewedPayload.result.procedure.currentReview.pendingAdoptionCount === 0
      && reviewedPayload.result.procedure.currentReview.amendmentVersionCount === 2
      && reviewedPayload.result.procedure.currentReview.finalDeliveryBlockers.length === 0
      && reviewedPayload.result.procedure.reviewItems.find((item) => item.id === 'amendment-version:version-b')?.status === 'not-adopted'
      && reviewedPayload.result.rows.every((row) => row.review.status === 'confirmed'), reviewedPayload?.result?.procedure?.currentReview);

    const patentDeliveryInput = {
      requestId: 'portal-ip-amendment-delivery', schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: 2,
      delivery: { generationId: 'portal-ip-amendment-final-v1' }, workProduct: { status: 'final', testOnly: false },
    };
    const patentDelivery = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-amendment-final',packId:'ip-cn',executionId:'ip-cn-deliver',operation:'deliver',grantIds:${JSON.stringify(ipGrant.grantIds)},parentTaskId:${JSON.stringify(patentReviewed.id)},input:${JSON.stringify(patentDeliveryInput)},actionId:'deliver-current',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    check('知识产权采用版本和重算影响进入真实 final 交付且不对外提交', patentDelivery.result.outputs.publication?.mode === 'final'
      && patentDelivery.result.outputs.publication?.testDraft === false
      && patentDelivery.result.outputs.publication?.readyForFinalDelivery === true
      && patentDelivery.result.outputs.publication?.externalSubmission === false
      && patentDelivery.result.outputs.document?.result?.procedure?.adoptedAmendmentVersionId === 'version-a'
      && patentDelivery.result.outputs.document?.sourceFingerprint === reviewedPayload.sourceFingerprint
      && patentDelivery.result.outputs.recorded?.publications?.length === 1);
    const patentArchive = patentDelivery.result.outputs.publication.archive.path;
    const patentReadback = await readIpArchive(await fs.readFile(patentArchive), sha256);
    const patentEntries = patentReadback.entries;
    const patentMaterialNames = Object.keys(patentEntries).filter((name) => name.startsWith('materials/'));
    check('知识产权 final DOCX/PDF/JSON/ZIP 深读保留 DAG、依据、意见归类与发布哈希', patentReadback.markdown.includes('多版本完整权项修改—依据覆盖—答复影响重算')
      && patentReadback.markdown.includes('当前唯一采用版本：version-a') && patentReadback.markdown.includes('counter-1')
      && hasStandaloneAmendmentTables(patentReadback.markdown)
      && hasSourceAnchoredWorkProductMark(patentReadback.markdown)
      && !patentReadback.docxXml.includes('| --- |') && !patentReadback.docxXml.includes('| 组合特征 ID |') && !patentReadback.docxXml.includes('| 映射 | 特征 |')
      && !patentReadback.markdown.includes('自动认定可专利性')
      && patentReadback.docxXml.includes('多版本完整权项修改') && patentReadback.pdf.getPageCount() > 0
      && JSON.stringify(patentReadback.json.result.procedure.amendmentVersions.map(independentAmendmentSnapshot)) === JSON.stringify(expectedFirstSnapshots)
      && patentReadback.json.result.procedure.currentReview.adoptedCount === 8
      && patentReadback.json.result.procedure.currentReview.notAdoptedCount === 1
      && patentReadback.manifest.generationId === 'portal-ip-amendment-final-v1'
      && patentReadback.manifest.mode === 'final' && patentReadback.manifest.readyForFinalDelivery === true
      && patentReadback.manifestHashesMatch && await publishedFileHashesMatch(patentDelivery.result.outputs.publication, sha256),
    { pages: patentReadback.pdf.getPageCount(), entries: Object.keys(patentEntries) });
    check('知识产权复核后 final 仍归档真实专利来源且不混入其他任务材料', patentMaterialNames.length === 1
      && patentMaterialNames[0].endsWith('专利修改依据与证据.txt')
      && sha256(patentEntries[patentMaterialNames[0]]) === patentSourceHash
      && !Object.keys(patentEntries).some((name) => /professional-ui-source|左图样|右图样/.test(name)), { patentMaterialNames });
    await saveSample('ipAmendmentArchive', patentArchive, '知识产权多版本修改答复-final.zip');

    const stalePatentInput = structuredClone(reviewedPayload.input);
    stalePatentInput.procedure.amendmentVersions[0].claims[1].text = '根据权利要求1所述的装置，还包括无线模块；所述无线模块可拆卸地设置于壳体内。';
    const patentReviseInput = {
      requestId: 'portal-ip-amendment-revise-source', sources: patentSources,
      engineRequest: { schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: 2, input: stalePatentInput },
    };
    const patentRevised = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-amendment-revised',packId:'ip-cn',executionId:'ip-cn-revise',operation:'revise',parentTaskId:${JSON.stringify(patentReviewed.id)},input:${JSON.stringify(patentReviseInput)},grantIds:${JSON.stringify(ipGrant.grantIds)},actionId:'revise-current',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const revisedPayload = patentRevised.result.outputs.review;
    const staleProcedure = revisedPayload?.result?.procedure;
    check('知识产权 r2 重算使旧依据和旧采用全部失效且答复影响仍完整重算', staleProcedure?.currentReview?.revision === 2
      && hasStandaloneAmendmentTables(revisedPayload.report.content)
      && hasSourceAnchoredWorkProductMark(revisedPayload.report.content)
      && JSON.stringify(staleProcedure.amendmentVersions.map(independentAmendmentSnapshot)) === JSON.stringify(['version-a', 'version-b'].map((id) => expectedAmendmentSnapshot(id, 2, false)))
      && staleProcedure.qaIssues.filter((issue) => issue.code === 'AMENDMENT_BASIS_CONFIRMATION_REQUIRED').length === 4
      && staleProcedure.reviewItems.every((item) => item.status === 'pending')
      && staleProcedure.adoptedAmendmentVersionId === undefined
      && staleProcedure.currentReview.readyForFinalDelivery === false
      && staleProcedure.currentReview.finalDeliveryBlockers.includes('AMENDMENT_VERSION_INVALID:version-a')
      && staleProcedure.currentReview.finalDeliveryBlockers.includes('AMENDMENT_VERSION_INVALID:version-b')
      && revisedPayload.sourceFingerprint !== reviewedPayload.sourceFingerprint, {
      blockers: staleProcedure?.currentReview?.finalDeliveryBlockers,
      staleBasisIssues: staleProcedure?.qaIssues?.filter((issue) => issue.code === 'AMENDMENT_BASIS_CONFIRMATION_REQUIRED').length,
    });

    const repairedPatentInput = structuredClone(revisedPayload.input);
    for (const version of repairedPatentInput.procedure.amendmentVersions) {
      for (const change of version.featureChanges) {
        if (change.basis) change.basis.confirmation = {
          ...change.basis.confirmation, status: 'confirmed', subjectRevision: 3, reviewer: 'TEST-ONLY-TOUR-BASIS-REVIEWER-R3',
          decidedAt: '2099-01-04T00:00:00Z', note: '仅对 r3 当前冻结内容重新确认依据定位',
        };
      }
    }
    const patentRepairInput = {
      requestId: 'portal-ip-amendment-repair-source', sources: patentSources,
      engineRequest: { schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: 3, input: repairedPatentInput },
    };
    const patentRepaired = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-amendment-repaired',packId:'ip-cn',executionId:'ip-cn-revise',operation:'revise',parentTaskId:${JSON.stringify(patentRevised.id)},input:${JSON.stringify(patentRepairInput)},grantIds:${JSON.stringify(ipGrant.grantIds)},actionId:'revise-current',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const repairedPayload = patentRepaired.result.outputs.review;
    const repairedProcedure = repairedPayload?.result?.procedure;
    const expectedRepairedSnapshots = ['version-a', 'version-b'].map((id) => expectedAmendmentSnapshot(id, 3));
    check('知识产权 r3 重新确认全部依据后双候选恢复有效且答复影响独立重算', JSON.stringify(repairedProcedure?.amendmentVersions?.map(independentAmendmentSnapshot)) === JSON.stringify(expectedRepairedSnapshots)
      && repairedProcedure.currentReview.revision === 3 && repairedProcedure.reviewItems.every((item) => item.status === 'pending')
      && repairedProcedure.adoptedAmendmentVersionId === undefined && repairedProcedure.currentReview.readyForFinalDelivery === false
      && repairedProcedure.amendmentVersions[0].claims[1].text.includes('可拆卸地设置于壳体内')
      && repairedProcedure.amendmentVersions.every((version) => version.featureChanges.every((change) => change.basis.confirmation.subjectRevision === 3
        && change.basis.resolvedSources[0].sha256 === patentSourceHash)), repairedProcedure?.currentReview);

    const repairedReviewDecisions = [
      ...repairedProcedure.qaIssues.map((issue) => ({
        targetType: 'qa', targetId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision,
        decision: 'acknowledge', reviewer: 'TEST-ONLY-TOUR-QA-R3', reason: '核对 r3 当前冻结来源与 QA 边界', decidedAt: '2099-01-05T00:00:00Z',
      })),
      ...repairedProcedure.reviewItems.map((item) => ({
        targetType: 'analysis', targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
        decision: item.subjectType === 'amendment-version' && item.subjectId !== 'version-a' ? 'not-adopt' : 'adopt',
        reviewer: 'TEST-ONLY-TOUR-ATTORNEY-R3', reason: '代理师复核 r3 完整版本、依据和重算影响', decidedAt: '2099-01-05T00:00:00Z',
      })),
    ];
    const repairedClaimRows = Object.fromEntries(repairedPayload.result.rows.map((row) => [row.id, {
      status: 'confirmed', subjectRevision: row.review.subjectRevision,
      reviewer: 'TEST-ONLY-TOUR-CLAIM-REVIEWER-R3', decidedAt: '2099-01-05T00:00:00Z', note: '仅确认 r3 当前来源定位',
    }]));
    const repairedReviewInput = {
      requestId: 'portal-ip-amendment-repair-review', schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 4,
      decisions: { claimRows: repairedClaimRows, patentProcedure: repairedReviewDecisions },
    };
    const patentReReviewed = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-amendment-re-reviewed',packId:'ip-cn',executionId:'ip-cn-review',operation:'review',parentTaskId:${JSON.stringify(patentRepaired.id)},input:${JSON.stringify(repairedReviewInput)},grantIds:${JSON.stringify(ipGrant.grantIds)},actionId:'review-current',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const reReviewedPayload = patentReReviewed.result.outputs.reviewed;
    check('知识产权 r3 重新代理师复核后仅采用 version-a 且 8/1/0 状态恢复', reReviewedPayload?.result?.procedure?.currentReview?.revision === 3
      && reReviewedPayload.result.procedure.adoptedAmendmentVersionId === 'version-a'
      && reReviewedPayload.result.procedure.currentReview.readyForFinalDelivery === true
      && reReviewedPayload.result.procedure.currentReview.adoptedCount === 8
      && reReviewedPayload.result.procedure.currentReview.notAdoptedCount === 1
      && reReviewedPayload.result.procedure.currentReview.pendingAdoptionCount === 0, reReviewedPayload?.result?.procedure?.currentReview);

    const repairedDeliveryInput = {
      requestId: 'portal-ip-amendment-repair-delivery', schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: 5,
      delivery: { generationId: 'portal-ip-amendment-final-r3-v1' }, workProduct: { status: 'final', testOnly: false },
    };
    const repairedDelivery = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-amendment-repaired-final',packId:'ip-cn',executionId:'ip-cn-deliver',operation:'deliver',grantIds:${JSON.stringify(ipGrant.grantIds)},parentTaskId:${JSON.stringify(patentReReviewed.id)},input:${JSON.stringify(repairedDeliveryInput)},actionId:'deliver-current',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const repairedArchive = repairedDelivery.result.outputs.publication.archive.path;
    const repairedReadback = await readIpArchive(await fs.readFile(repairedArchive), sha256);
    const repairedMaterialNames = Object.keys(repairedReadback.entries).filter((name) => name.startsWith('materials/'));
    check('知识产权 r3 第二 final 独立回读且只携带新重算与新采用状态', repairedDelivery.result.outputs.publication?.mode === 'final'
      && repairedDelivery.result.outputs.publication?.externalSubmission === false
      && JSON.stringify(repairedReadback.json.result.procedure.amendmentVersions.map(independentAmendmentSnapshot)) === JSON.stringify(expectedRepairedSnapshots)
      && repairedReadback.json.result.procedure.adoptedAmendmentVersionId === 'version-a'
      && repairedReadback.json.result.procedure.amendmentVersions[0].claims[1].text.includes('可拆卸地设置于壳体内')
      && repairedReadback.markdown.includes('答复影响重算 opinion-1 / r3')
      && hasStandaloneAmendmentTables(repairedReadback.markdown)
      && hasSourceAnchoredWorkProductMark(repairedReadback.markdown)
      && !repairedReadback.docxXml.includes('| --- |') && !repairedReadback.docxXml.includes('| 组合特征 ID |') && !repairedReadback.docxXml.includes('| 映射 | 特征 |')
      && repairedReadback.docxXml.includes('可拆卸地设置于壳体内') && repairedReadback.pdf.getPageCount() > 0
      && repairedReadback.manifest.generationId === 'portal-ip-amendment-final-r3-v1'
      && repairedReadback.manifestHashesMatch && await publishedFileHashesMatch(repairedDelivery.result.outputs.publication, sha256)
      && repairedMaterialNames.length === 1 && sha256(repairedReadback.entries[repairedMaterialNames[0]]) === patentSourceHash,
    { pages: repairedReadback.pdf.getPageCount(), entries: Object.keys(repairedReadback.entries) });
    await saveSample('ipAmendmentRevisionArchive', repairedArchive, '知识产权多版本修改答复-r3-final.zip');

    const responseDocument = repairedDelivery.result.outputs.document;
    const responseBinding = responseDocument.documentModel.responseBinding;
    const responseReceiptInput = {
      schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: responseDocument.revision, decisions: {},
      responseDelivery: {
        kind: 'patent-response-delivery', id: 'portal-ip-response-receipt-r3',
        responseFingerprint: responseBinding.responseFingerprint, contentRevision: responseBinding.contentRevision,
        generationId: 'portal-ip-amendment-final-r3-v1', adoptedAmendmentVersionId: responseBinding.adoptedAmendmentVersionId,
        evidenceSource: 'host', receiptReference: 'TEST-ONLY-TOUR-EXTERNAL-RESPONSE-DELIVERY',
        deliveredAt: '2099-02-01T10:00:00+08:00', closesDeadlineIds: ['deadline-1'],
        note: '只登记巡游用户/宿主提供的外部送达事实，不推断官方受理或程序结果。',
      },
    };
    const responseReceipt = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-response-receipt',packId:'ip-cn',executionId:'ip-cn-review',operation:'review',parentTaskId:${JSON.stringify(repairedDelivery.id)},input:${JSON.stringify(responseReceiptInput)},grantIds:${JSON.stringify(ipGrant.grantIds)},actionId:'record-response-delivery',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const receiptPayload = responseReceipt.result.outputs.reviewed;
    check('知识产权精确答复送达回执绑定 final generation/内容修订/采用版本且不推断官方结果', receiptPayload.result.procedure.currentResponseDelivery?.status === 'matched'
      && receiptPayload.result.procedure.currentResponseDelivery.receiptId === 'portal-ip-response-receipt-r3'
      && receiptPayload.result.procedure.currentResponseDelivery.generationId === 'portal-ip-amendment-final-r3-v1'
      && receiptPayload.result.procedure.currentResponseDelivery.adoptedAmendmentVersionId === 'version-a'
      && receiptPayload.result.procedure.currentResponseDelivery.officialAcceptanceInferred === false
      && receiptPayload.result.procedure.currentResponseDelivery.proceduralOutcomeInferred === false
      && receiptPayload.result.procedure.currentResponseDelivery.externalSubmissionByPack === false
      && receiptPayload.result.procedure.proceduralDeadlines[0].responseClosureStatus === 'closed-by-response-delivery', receiptPayload.result.procedure.currentResponseDelivery);

    const subsequentNoticeInput = {
      requestId: 'portal-ip-subsequent-notice-source', sources: patentSources,
      engineRequest: {
        schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: receiptPayload.revision,
        input: structuredClone(receiptPayload.input),
        subsequentNotice: {
          id: 'portal-ip-subsequent-notice-r4', title: 'TEST-ONLY 后续审查意见通知', receivedAt: '2099-03-01', registeredAt: '2099-03-02T09:00:00+08:00',
          sourceRefs: [{ sourceId: patentSource.id, locator: '后续通知书首页', excerpt: 'TEST-ONLY 后续通知来源定位' }],
        },
      },
    };
    const subsequentNotice = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-subsequent-notice',packId:'ip-cn',executionId:'ip-cn-revise',operation:'revise',parentTaskId:${JSON.stringify(responseReceipt.id)},input:${JSON.stringify(subsequentNoticeInput)},grantIds:${JSON.stringify(ipGrant.grantIds)},actionId:'register-subsequent-notice',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const noticePayload = subsequentNotice.result.outputs.review;
    check('知识产权后续通知开启新内容修订且旧送达回执仅保留历史', noticePayload.result.procedure.currentResponseDelivery?.status === 'not-recorded'
      && noticePayload.result.procedure.currentResponseDelivery.contentRevision === 4
      && noticePayload.result.procedure.currentResponseDelivery.historicalReceiptIds?.includes('portal-ip-response-receipt-r3')
      && noticePayload.result.procedure.subsequentNotices?.length === 1
      && noticePayload.result.procedure.subsequentNotices[0].id === 'portal-ip-subsequent-notice-r4'
      && noticePayload.result.procedure.responseFingerprint !== responseBinding.responseFingerprint, noticePayload.result.procedure.currentResponseDelivery);

    const noticeDeliveryInput = {
      schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: noticePayload.revision,
      delivery: { generationId: 'portal-ip-amendment-notice-r4-draft' }, workProduct: { status: 'draft', testOnly: false },
    };
    const noticeDelivery = await runTask(`window.electron.professionalPackRun({requestId:'portal-ip-subsequent-notice-delivery',packId:'ip-cn',executionId:'ip-cn-deliver',operation:'deliver',parentTaskId:${JSON.stringify(subsequentNotice.id)},input:${JSON.stringify(noticeDeliveryInput)},grantIds:${JSON.stringify(ipGrant.grantIds)},actionId:'deliver-current',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const noticeArchive = noticeDelivery.result.outputs.publication.archive.path;
    const noticeReadback = await readIpArchive(await fs.readFile(noticeArchive), sha256);
    check('知识产权后续通知真实 DOCX/PDF/JSON/ZIP 发布保留通知与送达历史', noticeDelivery.result.outputs.publication?.published === true
      && noticeDelivery.result.outputs.publication.externalSubmission === false
      && noticeReadback.manifest.generationId === 'portal-ip-amendment-notice-r4-draft'
      && noticeReadback.manifest.mode === 'draft' && noticeReadback.pdf.getPageCount() > 0
      && noticeReadback.markdown.includes('后续通知书首页')
      && noticeReadback.json.result.procedure.subsequentNotices[0].id === 'portal-ip-subsequent-notice-r4'
      && noticeReadback.json.result.procedure.responseDeliveries[0].id === 'portal-ip-response-receipt-r3'
      && noticeReadback.json.result.procedure.currentResponseDelivery.status === 'not-recorded'
      && noticeReadback.manifestHashesMatch && await publishedFileHashesMatch(noticeDelivery.result.outputs.publication, sha256),
    { pages: noticeReadback.pdf.getPageCount(), entries: Object.keys(noticeReadback.entries) });
    await saveSample('ipSubsequentNoticeArchive', noticeArchive, '知识产权后续通知与新答复周期-draft.zip');

    const ipArchiveHash = sha256(await fs.readFile(ipArchive));
    const patentArchiveHash = sha256(await fs.readFile(patentArchive));
    const repairedArchiveHash = sha256(await fs.readFile(repairedArchive));
    const noticeArchiveHash = sha256(await fs.readFile(noticeArchive));
    return {
      historyTaskId: ipTask.id,
      historyFiles: [ipArchive, patentArchive, repairedArchive, noticeArchive],
      historyHashes: new Map([[ipArchive, ipArchiveHash], [patentArchive, patentArchiveHash], [repairedArchive, repairedArchiveHash], [noticeArchive, noticeArchiveHash]]),
      revokeRelease: updateReleases.at(-1),
      expireRun: async () => {
        const current = await active('ip-cn');
        return evaluate(`window.electron.professionalPackRun({requestId:'portal-ip-expired',packId:'ip-cn',executionId:'ip-cn-run',operation:'run',input:${JSON.stringify({ ...ipInput, requestId: 'portal-ip-expired-source' })},grantIds:${JSON.stringify(ipGrant.grantIds)},actionId:'run-trademark',expectedOrigin:${JSON.stringify(current.origin)}})`);
      },
      afterPeerExpiry: async () => runTask(`window.electron.professionalPackRun({requestId:'portal-ip-after-finance-expired',packId:'ip-cn',executionId:'ip-cn-run',operation:'run',input:${JSON.stringify({ ...ipInput, requestId: 'portal-ip-after-expiry-source' })},grantIds:${JSON.stringify(ipGrant.grantIds)},actionId:'run-trademark',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`),
    };
  },
};
