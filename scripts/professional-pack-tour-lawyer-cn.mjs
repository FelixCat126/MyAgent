import fs from 'node:fs/promises';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { Document, Packer, Paragraph } from 'docx';
import { runWorkspaceObjectSmoke } from './professional-pack-tour-ui.mjs';
import { clickText, setNativeValue, sleep } from './tour-helpers.mjs';

const contractLines = [
  '设备采购合同', '买方：远山制造有限公司', '买方统一社会信用代码：91640000MA76TEST01', '买方地址：宁夏银川市金凤区工业园1号',
  '卖方：华辰设备有限公司', '卖方统一社会信用代码：91320000MA27TEST02', '卖方地址：山东省济南市高新区科创路8号',
  '签订日期：2026年3月1日', '标的物：X-200连续运行环保处理设备2套', '合同总价：100000元',
  '付款方式：合同签订后支付预付款，验收合格后支付验收款。', '交付方式：卖方应于2026年3月20日前运送至买方工厂并安装调试。',
  '验收方式：设备应进行连续运行性能测试并出具双方签署的验收记录。', '质量异议：设备不符合额定功率或连续运行技术标准时，买方应在发现后15日内提出质量异议。',
  '违约责任：卖方交付设备不符合约定的，应承担维修、更换、减价或赔偿实际损失等违约责任。', '争议解决与管辖：双方因合同发生争议，应依法向有管辖权的人民法院起诉。',
];

export async function writeLawyerContract(documentsDir) {
  const contractPath = path.join(documentsDir, '设备采购合同.docx');
  await fs.writeFile(contractPath, await Packer.toBuffer(new Document({ sections: [{ children: contractLines.map((text) => new Paragraph(text)) }] })));
  return {
    contractPath,
    lawyerFiles: [{ path: contractPath, name: '设备采购合同.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }],
  };
}

export async function writeLawyerContractDispositionSources(documentsDir) {
  const leftPath = path.join(documentsDir, '律师合同处置-左版.docx');
  const rightPath = path.join(documentsDir, '律师合同处置-右版.docx');
  const lines = [
    '设备采购合同', '买方：远山制造有限公司', '卖方：华辰设备有限公司',
    '交付方式：卖方应于2026年3月20日前交付并安装调试。',
    '验收方式：TOUR-CONTRACT-ORIGINAL-SECRET设备应进行连续运行性能测试，并由双方授权代表依据技术协议、测试记录和现场数据共同签署验收记录。',
    '质量异议：买方应在发现质量问题后15日内提出。',
    '付款方式：合同签订后支付预付款，验收后支付尾款。',
    '违约责任：违约方应赔偿实际损失。',
    '解除合同：符合约定解除条件时可以解除。',
    '争议解决与管辖：向有管辖权的人民法院起诉。',
  ];
  const write = async (target, content) => fs.writeFile(target, await Packer.toBuffer(new Document({ sections: [{ children: content.map((text) => new Paragraph(text)) }] })));
  await write(leftPath, lines);
  await write(rightPath, lines.map((line) => line.includes('TOUR-CONTRACT-ORIGINAL-SECRET') ? '验收方式：双方分阶段测试并签署验收记录。' : line));
  return { leftPath, rightPath, paths: [leftPath, rightPath] };
}

function contractTourChanges(workbench, partial = false) {
  const operations = ['accept', 'amend', 'remove', 'supplement', 'defer'];
  return workbench.items.slice(0, partial ? 1 : undefined).map((item, index) => {
    const operation = operations[index] ?? 'accept';
    return {
      itemId: item.itemId, operation,
      ...(operation === 'amend' || operation === 'supplement' ? { amendedText: `律师依据当前技术协议和履约材料形成的修改文本-${index}，保留双方验收、证据确认和后续争议处理边界。` } : {}),
      reason: operation === 'accept' ? '' : `TOUR-LAWYER-INTERNAL-REASON-${index}：律师已对照原文、当前版本差异、Playbook 建议及已提供证据逐项判断，仍需对方确认后方可形成正式修订。`,
      changedBy: 'TEST-ONLY-CONTRACT-LAWYER', changedAt: 10,
    };
  });
}

function contractReviewDecisions(result) {
  return result.issues.filter((issue) => issue.status === 'pending' && issue.resolution === 'review').map((issue) => ({
    issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
    decision: 'reviewed', reviewer: 'TEST-ONLY-CONTRACT-REVIEWER', reason: '已核对当前结构化条款、处置文本与指纹', decidedAt: 20,
  }));
}

function legalResult(task) {
  const outputs = task.result?.outputs ?? {};
  return outputs.computation?.result ?? outputs.committed?.result ?? outputs.completed?.result ?? outputs.review?.result ?? outputs.manifest?.result;
}

function reviewableIssue(result) {
  return (result?.issues ?? []).find((issue) => issue.resolution === 'review' && issue.status === 'pending' && issue.revision === result.revision);
}

function decisionFor(issue) {
  return {
    issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
    decision: 'reviewed', reviewer: 'TEST-ONLY-UI-LAWYER', reason: '已对照当前 revision 的冻结来源人工复核', decidedAt: 1,
  };
}

function reviewableDecisions(result) {
  return (result?.issues ?? []).filter((issue) => issue.resolution === 'review' && issue.status === 'pending' && issue.revision === result.revision).map(decisionFor);
}

function postDecisionTourInput() {
  const source = (sourceId) => ({ sourceId, locator: 'TEST-ONLY 判后来源定位', excerpt: `POST-DECISION-SOURCE-SECRET-${sourceId}`, sha256: 'a'.repeat(64) });
  return {
    schemaVersion: 1, asOf: '2026-05-20',
    decision: { decisionId: 'TOUR-PD-DECISION', kind: 'judgment', caseNumber: 'TOUR-PD-CASE-SECRET', issuedDate: '2026-05-01', operativeText: 'TOUR-PD-OPERATIVE-SECRET', source: source('PD-DECISION') },
    parties: [
      { partyId: 'DEBTOR', name: 'TOUR-PD-DEBTOR-SECRET', serviceDate: '2026-05-02', serviceSource: source('PD-SERVICE-D'), effectiveDate: '2026-05-17', effectivenessSource: source('PD-EFFECTIVE-D') },
      { partyId: 'CREDITOR', name: 'TOUR-PD-CREDITOR-SECRET', serviceDate: '2026-05-03', serviceSource: source('PD-SERVICE-C'), effectiveDate: '2026-05-17', effectivenessSource: source('PD-EFFECTIVE-C') },
    ],
    obligations: [{
      obligationId: 'MONEY-1', kind: 'money', obligorPartyId: 'DEBTOR', creditorPartyId: 'CREDITOR',
      operativeText: 'TOUR-PD-MONEY-OPERATIVE-SECRET', source: source('PD-MONEY'), amount: '100', currency: 'CNY',
      due: { trigger: 'effective', partyId: 'DEBTOR', offsetDays: 10, mode: 'calendar' }, nonMoneyAction: null,
    }],
    remedies: [{ remedyId: 'APPEAL-1', partyId: 'DEBTOR', kind: 'appeal', trigger: 'effective', offsetDays: 15, mode: 'calendar', basisSource: source('PD-REMEDY'), rightsDecisionId: 'RIGHTS-APPEAL' }],
    receipts: [{ receiptId: 'RECEIPT-1', uniqueReference: 'TOUR-PD-BANK-REFERENCE-SECRET', amount: '100', currency: 'CNY', payerPartyId: 'DEBTOR', payeePartyId: 'CREDITOR', receivedAt: '2026-05-25', source: source('PD-RECEIPT') }],
    allocations: [{ allocationId: 'ALLOCATION-1', receiptId: 'RECEIPT-1', obligationId: 'MONEY-1', amount: '100', source: source('PD-ALLOCATION') }],
    otherDispositions: [], nonMoneyPerformances: [],
    rightsDecisions: [{ rightsDecisionId: 'RIGHTS-APPEAL', partyId: 'DEBTOR', subjectType: 'remedy', subjectId: 'APPEAL-1', choice: 'defer', decidedAt: '2026-05-20', note: 'TOUR-PD-RIGHTS-NOTE-SECRET' }],
  };
}

export const lawyerCnTourScenario = {
  packId: 'lawyer-cn',
  selectionCheck: '律师可在对话中独立选择',
  prepareUiSources: async (directory) => (await writeLawyerContractDispositionSources(directory)).paths,
  async uiSmoke(context) {
    const { check, saveSample, evaluate } = context;
    await writeLawyerContract(context.documentsDir);
    const intake = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'intake.synthesize', viewIds: ['materials'],
      emptyFormCheck: true, formCheck: true,
      preflightActionId: 'intake-preflight', preflightExpectedTexts: ['受理预检边界', '尚未完成官方法条与类案核验', '材料受理摘要（未完成官方核验）'],
      input: { matterName: '设备采购争议-UI', searchedAt: 1, urlsText: '' },
      sourcePickerId: 'material-files', sourceFileName: '设备采购合同.docx',
      resultViewLabel: '集中复核与修订', expectedTexts: ['待复核事项'], screenshotName: 'lawyer-cn-ui-intake-completed',
    });
    const intakeResult = legalResult(intake);
    const firstIssue = reviewableIssue(intakeResult);
    check('律师 UI 材料受理产生当前 fingerprint 复核事项', Boolean(firstIssue), { selectedIssue: firstIssue, reviewSummary: intakeResult?.reviewSummary });
    await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'review.apply', viewIds: ['review'],
      input: { decisions: reviewableDecisions(intakeResult) },
      resultViewLabel: '集中复核与修订', expectedTexts: [firstIssue.id], screenshotName: 'lawyer-cn-ui-first-review-completed',
    });

    const documentId = intakeResult.matter.sources[0].id;
    const revised = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'intake.revise', viewIds: ['revision'],
      input: {
        overrides: [{ documentId, fieldId: 'buyer-name', value: '远山制造修订有限公司', reason: '依据当前营业执照人工修订', createdAt: 2 }],
        lossClaim: {
          scenarioId: 'conservative', reason: '律师按当前材料证明力选择保守口径',
          input: {
            currency: 'CNY', items: [{
              id: 'lost-profit-ui', label: '停产损失', kind: 'lost-profit', amount: '10000', evidenceIds: [documentId],
              explanation: '按现有材料暂计，仍须核查因果关系', expectedFactor: '0.8', conservativeFactor: '0.25',
            }],
          },
        },
      },
      resultViewLabel: '集中复核与修订', expectedTexts: ['当前事项复核决定'], screenshotName: 'lawyer-cn-ui-revision-completed',
    });
    const revisedResult = legalResult(revised);
    check('律师 UI 修订只递增一次且保留原值理由', revisedResult?.revision === 2
      && revisedResult?.overrides?.length === 1 && revisedResult?.overrides?.[0]?.previousValue === '远山制造有限公司', revisedResult?.overrides);
    check('律师 UI 非维修损失按保守情景同步起诉状且不与维修估算混合', revisedResult?.matter?.loss?.scenarios?.map((scenario) => scenario.total).join(',') === '10000.00,8000.00,2500.00'
      && revisedResult.pleading?.claimedAmount === '2500.00'
      && revisedResult.matter.lossClaim?.scenarioId === 'conservative'
      && revisedResult.pleading.fields?.some((field) => field.id === 'claims' && String(field.value).includes('保守情景')), revisedResult?.pleading?.claimedAmount);
    const secondIssue = reviewableIssue(revisedResult);
    check('律师 UI 新 revision 不继承旧批准', Boolean(secondIssue), revisedResult?.reviewSummary);
    const reviewedAgain = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'review.apply', viewIds: ['review'],
      input: { decisions: reviewableDecisions(revisedResult) },
      resultViewLabel: '集中复核与修订', expectedTexts: [secondIssue.id], screenshotName: 'lawyer-cn-ui-second-review-completed',
    });
    const secondReviewResult = reviewedAgain.result?.outputs?.committed?.result ?? legalResult(reviewedAgain);
    const expectedSecondIds = new Set(reviewableDecisions(revisedResult).map((decision) => decision.issueId));
    const actualSecondDecisions = (secondReviewResult?.reviewDecisions ?? []).filter((item) => item.revision === 2);
    check('律师 UI 新 revision 决定独立保存', actualSecondDecisions.length > 0
      && new Set(actualSecondDecisions.map((item) => `${item.itemId}|${item.fingerprint}`)).size === actualSecondDecisions.length
      && actualSecondDecisions.every((item) => expectedSecondIds.has(item.itemId)), {
      expectedCount: expectedSecondIds.size,
      actualCount: actualSecondDecisions.length,
      targetIssueId: secondIssue.id,
    });

    const delivered = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'delivery.run', viewIds: ['artifacts'], input: { mode: 'draft' },
      resultViewLabel: '成果与交付', expectedTexts: ['已交付文件', '打开文件'], screenshotName: 'lawyer-cn-ui-draft-delivery-completed',
    });
    const published = delivered.result?.outputs?.published;
    check('律师 UI 草稿交付保留真实发布模式与历史', published?.published === true && published?.mode === 'draft'
      && published?.record?.published === true && published?.record?.mode === 'draft'
      && published?.record?.generationId === published?.generationId && published?.externalSubmission === false, published?.record);
    const archivePath = published?.archive?.path;
    const archiveEntries = unzipSync(await fs.readFile(archivePath));
    const manifest = JSON.parse(new TextDecoder().decode(archiveEntries['manifest.json']));
    check('律师 UI 交付 ZIP 包含真实 manifest 和工作草稿标记', manifest?.mode === 'draft' && manifest?.testDraft === false
      && manifest.lossScenarioId === 'conservative' && manifest.claimedAmount === '2500.00' && manifest.lossCurrency === 'CNY'
      && archiveEntries['交付清单.md']?.length > 0 && Object.keys(archiveEntries).some((name) => name.endsWith('.docx')), Object.keys(archiveEntries));
    await saveSample('lawyerUiArchive', archivePath, '律师 UI 工作草稿交付.zip');
    await saveSample('lawyerLossClaimArchive', archivePath, 'TEST-ONLY-律师非维修损失保守情景-draft.zip');

    const beforeIds = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.map(t=>t.id))`);
    await setNativeValue(evaluate, '[data-control-id="delivery-mode"]', 'final');
    await evaluate(`window.confirm=()=>true;document.querySelector('[data-action-id="delivery.run"]')?.click();true`);
    let failed;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const candidate = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.filter(t=>t.kind==='professional-pack'&&t.origin?.packId==='lawyer-cn'&&!${JSON.stringify(beforeIds)}.includes(t.id)).sort((a,b)=>b.createdAt-a.createdAt)[0])`);
      if (candidate?.status === 'failed') { failed = candidate; break; }
      if (candidate?.status === 'completed') throw new Error('未决事项下律师 final 不应完成');
      await sleep(100);
    }
    check('律师 UI 未决事项 final 在 staging 前失败且零发布', failed?.status === 'failed'
      && /工作草稿|正式交付/.test(failed?.error ?? '')
      && !failed?.checkpoint?.stepOutputs?.['delivery-prepare']
      && !failed?.result?.outputs?.published?.published, { status: failed?.status, error: failed?.error });
    const leftPath = path.join(context.documentsDir, '律师合同处置-左版.docx');
    const rightPath = path.join(context.documentsDir, '律师合同处置-右版.docx');
    const contractRun = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'contract-disposition.run', viewIds: ['contract-disposition'],
      emptyFormCheck: true, formCheck: true,
      input: { leftPath, rightPath, contractSide: 'left', playbookId: 'equipment-sale' },
      resultViewLabel: '合同逐项处置', expectedTexts: ['当前结构化条款', '待律师处置'], screenshotName: 'lawyer-cn-ui-contract-disposition-run',
    });
    const contractComputation = contractRun.result?.outputs?.computation;
    check('律师 UI 合同处置形成七项独立来源清单', contractComputation?.result?.summary?.total === 7
      && contractComputation?.result?.summary?.pending === 7 && contractComputation?.workbench?.items?.length === 7, contractComputation?.result?.summary);
    check('律师 UI 合同公开结果不泄露原文而本地工作区可逐项查看', !JSON.stringify(contractComputation?.result).includes('TOUR-CONTRACT-ORIGINAL-SECRET')
      && JSON.stringify(contractComputation?.workbench).includes('TOUR-CONTRACT-ORIGINAL-SECRET'));

    const contractDraft = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'contract-disposition.deliver', viewIds: ['contract-disposition-delivery'],
      input: { mode: 'draft', expectedSourceFingerprint: contractComputation.result.sourceFingerprint },
      resultViewLabel: '合同处置工作底稿', expectedTexts: ['打开文件'], screenshotName: 'lawyer-cn-ui-contract-disposition-draft',
    });
    const draftPublished = contractDraft.result?.outputs?.published;
    check('律师 UI 合同未决清单只生成草稿真实成果', draftPublished?.mode === 'draft' && draftPublished?.readyForFinalDelivery === false
      && draftPublished?.externalSubmission === false && Boolean(draftPublished?.archive?.path), draftPublished?.generationId);
    await saveSample('lawyerContractDispositionDraftArchive', draftPublished.archive.path, '律师逐项合同处置工作底稿-draft.zip');

    const contractRevised = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'contract-disposition.revise', viewIds: ['contract-disposition-revision'],
      input: { expectedSourceFingerprint: contractComputation.result.sourceFingerprint, changes: contractTourChanges(contractComputation.workbench) },
      resultViewLabel: '逐项处置修订', expectedTexts: ['amend', 'supplement', 'defer'], screenshotName: 'lawyer-cn-ui-contract-disposition-revised',
    });
    const revisedComputation = contractRevised.result?.outputs?.computation;
    check('律师 UI 五类逐项处置进入独立 revision', revisedComputation?.result?.revision === 2
      && revisedComputation?.result?.summary?.amend === 1 && revisedComputation?.result?.summary?.remove === 1
      && revisedComputation?.result?.summary?.supplement === 1 && revisedComputation?.result?.summary?.defer === 1, revisedComputation?.result?.summary);
    check('律师 UI 逐项修订保留原值理由和不可变历史', contractRevised.checkpoint?.stepOutputs?.['contract-disposition.revise']?.checkpoint?.contractDispositionRevisionHistory?.[0]?.changes?.length === 7);

    const contractDeferredReview = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'contract-disposition.review', viewIds: ['contract-disposition-review'],
      input: { expectedSourceFingerprint: revisedComputation.result.sourceFingerprint, decisions: contractReviewDecisions(revisedComputation.result) },
      resultViewLabel: '合同处置当前指纹复核', expectedTexts: ['readyForFinalDelivery'], screenshotName: 'lawyer-cn-ui-contract-disposition-deferred-review',
    });
    const deferredResult = contractDeferredReview.result?.outputs?.computation?.result;
    check('律师 UI 复核不能消除暂缓 final 阻断', deferredResult?.reviewSummary?.readyForFinalDelivery === false
      && deferredResult?.issues?.some((issue) => issue.code === 'CD_ITEM_DEFERRED' && issue.resolution === 'revise'), deferredResult?.reviewSummary);

    const deferredItem = contractDeferredReview.result?.outputs?.computation?.workbench?.items?.find((item) => item.decision?.operation === 'defer');
    const contractFinalRevision = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'contract-disposition.revise', viewIds: ['contract-disposition-revision'],
      input: {
        expectedSourceFingerprint: deferredResult.sourceFingerprint,
        changes: [{ itemId: deferredItem.itemId, operation: 'accept', reason: '补充材料完成并经律师再次判断后接受', changedBy: 'TEST-ONLY-CONTRACT-LAWYER', changedAt: 30 }],
      },
      resultViewLabel: '逐项处置修订', expectedTexts: ['accept'], screenshotName: 'lawyer-cn-ui-contract-disposition-final-revision',
    });
    const finalRevisionComputation = contractFinalRevision.result?.outputs?.computation;
    check('律师 UI 新处置 revision 使旧复核失效', finalRevisionComputation?.result?.revision === 3
      && finalRevisionComputation?.invalidatedReviewCount > 0 && finalRevisionComputation?.result?.reviewSummary?.readyForFinalDelivery === false, {
      revision: finalRevisionComputation?.result?.revision, invalidatedReviewCount: finalRevisionComputation?.invalidatedReviewCount,
    });

    const contractFinalReview = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'contract-disposition.review', viewIds: ['contract-disposition-review'],
      input: { expectedSourceFingerprint: finalRevisionComputation.result.sourceFingerprint, decisions: contractReviewDecisions(finalRevisionComputation.result) },
      resultViewLabel: '合同处置当前指纹复核', expectedTexts: ['readyForFinalDelivery'], screenshotName: 'lawyer-cn-ui-contract-disposition-final-review',
    });
    const finalReviewResult = contractFinalReview.result?.outputs?.computation?.result;
    check('律师 UI 当前全项处置与指纹复核完成', finalReviewResult?.reviewSummary?.readyForFinalDelivery === true
      && finalReviewResult?.summary?.defer === 0 && finalReviewResult?.summary?.pending === 0, finalReviewResult?.reviewSummary);

    const contractFinal = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'contract-disposition.deliver', viewIds: ['contract-disposition-delivery'],
      input: { mode: 'final', expectedSourceFingerprint: finalReviewResult.sourceFingerprint },
      resultViewLabel: '合同处置工作底稿', expectedTexts: ['打开文件'], screenshotName: 'lawyer-cn-ui-contract-disposition-final',
    });
    const finalPublished = contractFinal.result?.outputs?.published;
    check('律师 UI 合同 final 真实发布且不外发不生成生效合同', finalPublished?.mode === 'final' && finalPublished?.readyForFinalDelivery === true
      && finalPublished?.externalSubmission === false && contractFinal.result?.outputs?.recorded?.publication?.revision === 3, finalPublished?.generationId);
    const finalArchivePath = finalPublished.archive.path;
    const finalEntries = unzipSync(await fs.readFile(finalArchivePath));
    const finalManifest = JSON.parse(new TextDecoder().decode(finalEntries['manifest.json']));
    check('律师 UI 合同 ZIP 含真实工作底稿和最小化公开数据', ['律师逐项合同处置工作底稿.docx', '律师逐项合同处置工作底稿.pdf', '律师逐项合同处置工作底稿.xlsx', 'run.json', 'manifest.json'].every((name) => Boolean(finalEntries[name]))
      && finalManifest?.resultFingerprint === finalReviewResult.resultFingerprint && finalManifest?.effectiveContractGenerated === false
      && !new TextDecoder().decode(finalEntries['run.json']).includes('TOUR-CONTRACT-ORIGINAL-SECRET')
      && !new TextDecoder().decode(finalEntries['manifest.json']).includes('TOUR-LAWYER-INTERNAL-REASON'), Object.keys(finalEntries));
    await saveSample('lawyerContractDispositionFinalArchive', finalArchivePath, '律师逐项合同处置工作底稿-final.zip');

    const negativeRun = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'contract-disposition.run', viewIds: ['contract-disposition'],
      input: { leftPath, rightPath, contractSide: 'left', playbookId: 'equipment-sale' },
      resultViewLabel: '合同逐项处置', expectedTexts: ['待律师处置'], screenshotName: 'lawyer-cn-ui-contract-disposition-negative-run',
    });
    const negativeComputation = negativeRun.result?.outputs?.computation;
    const negativeRevision = await runWorkspaceObjectSmoke({
      ...context, packId: 'lawyer-cn', actionId: 'contract-disposition.revise', viewIds: ['contract-disposition-revision'],
      input: { expectedSourceFingerprint: negativeComputation.result.sourceFingerprint, changes: contractTourChanges(negativeComputation.workbench, true) },
      resultViewLabel: '逐项处置修订', expectedTexts: ['accept'], screenshotName: 'lawyer-cn-ui-contract-disposition-partial',
    });
    const negativeResult = negativeRevision.result?.outputs?.computation?.result;
    check('律师 UI 负向链确实只完成部分条款', negativeResult?.summary?.decided === 1 && negativeResult?.summary?.pending === 6, negativeResult?.summary);
    await clickText(evaluate, '合同处置工作底稿');
    await setNativeValue(evaluate, '[data-control-id="contract-delivery-mode"]', 'final');
    await setNativeValue(evaluate, '[data-control-id="contract-delivery-fingerprint"]', negativeResult.sourceFingerprint);
    const beforeNegativeIds = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.map(t=>t.id))`);
    await evaluate(`window.confirm=()=>true;document.querySelector('[data-action-id="contract-disposition.deliver"]')?.click();true`);
    let negativeFailed;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const candidate = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.filter(t=>t.kind==='professional-pack'&&t.origin?.packId==='lawyer-cn'&&!${JSON.stringify(beforeNegativeIds)}.includes(t.id)).sort((a,b)=>b.createdAt-a.createdAt)[0])`);
      if (candidate?.status === 'failed') { negativeFailed = candidate; break; }
      if (candidate?.status === 'completed') throw new Error('部分合同处置 final 不应完成');
      await sleep(100);
    }
    check('律师 UI 部分处置 final 在文件 staging 前失败且零发布', negativeFailed?.status === 'failed'
      && /全部当前条款|工作草稿/.test(negativeFailed?.error ?? '')
      && !negativeFailed?.checkpoint?.stepOutputs?.['render-contract-disposition-document']
      && !negativeFailed?.result?.outputs?.published, { status: negativeFailed?.status, error: negativeFailed?.error });
    await context.screenshot('lawyer-cn-ui-contract-disposition-final-blocked');
  },
  updatePlan: {
    permissionExpansion: { id: 'runtime.tasks', apiVersion: '1.0.0', permission: 'tools.invoke', hosts: ['myagent:professional-pack-host'] },
  },
  async runBusiness(context) {
    const { documentsDir, check, grant, runTask, activeRelease, updateReleases, saveSample, sha256, evaluate, active } = context;
    const { contractPath, lawyerFiles } = await writeLawyerContract(documentsDir);
    const lawyerGrant = await grant('lawyer-cn', lawyerFiles);
    const lawyerInput = { files: lawyerFiles, matterName: '设备采购争议', searchedAt: 1, revision: 1 };
    const lawyerTask = await runTask(`window.electron.professionalPackRun({requestId:'portal-lawyer-run',packId:'lawyer-cn',executionId:'intake.synthesize',operation:'run',input:${JSON.stringify(lawyerInput)},grantIds:${JSON.stringify(lawyerGrant.grantIds)},actionId:'intake.synthesize',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const legalArtifacts = lawyerTask.result.outputs.completed.artifacts;
    const pleading = legalArtifacts.find((item) => item.name === '买卖合同纠纷要素式起诉状.docx');
    const calculation = legalArtifacts.find((item) => item.name === '诉讼请求计算明细.xlsx');
    check('律师包使用独立资源生成官方 DOCX 和计算 XLSX', Boolean(pleading && calculation), legalArtifacts.map((item) => item.name));
    const pleadingXml = new TextDecoder().decode(unzipSync(await fs.readFile(pleading.path))['word/document.xml']);
    check('起诉状是真实可解压 DOCX 且已填写当事人字段', pleadingXml.length > 1000 && pleadingXml.includes('远山制造有限公司') && pleadingXml.includes('华辰设备有限公司') && !pleadingXml.includes('[[claimantName]]') && !pleadingXml.includes('[[respondentName]]'));
    const historyHashes = new Map([
      [pleading.path, sha256(await fs.readFile(pleading.path))],
      [calculation.path, sha256(await fs.readFile(calculation.path))],
    ]);
    await Promise.all([
      saveSample('pleading', pleading.path, '买卖合同纠纷要素式起诉状.docx'),
      saveSample('calculation', calculation.path, '诉讼请求计算明细.xlsx'),
    ]);

    const postDecisionRun = await runTask(`window.electron.professionalPackRun({requestId:'portal-lawyer-post-decision-run',packId:'lawyer-cn',executionId:'post-decision.reconcile',operation:'run',input:${JSON.stringify({ postDecision: postDecisionTourInput(), lineageId: 'portal-lawyer-post-decision', revision: 1 })},grantIds:${JSON.stringify(lawyerGrant.grantIds)},actionId:'post-decision.reconcile',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const postDecisionResult = postDecisionRun.result?.outputs?.computation?.result;
    check('律师判后义务与履行回收守恒且普通投影无敏感原文', postDecisionResult?.summary?.conserved === true
      && postDecisionResult?.summary?.recoveryStatus === 'recovered'
      && postDecisionResult?.summary?.currencyTotals?.[0]?.confirmedPayable === '100'
      && !JSON.stringify(postDecisionResult).includes('TOUR-PD-CASE-SECRET')
      && !JSON.stringify(postDecisionResult).includes('TOUR-PD-BANK-REFERENCE-SECRET'), postDecisionResult?.summary);
    const postDecisionReviewed = await runTask(`window.electron.professionalPackRun({requestId:'portal-lawyer-post-decision-review',packId:'lawyer-cn',executionId:'post-decision.review',operation:'review',grantIds:${JSON.stringify(lawyerGrant.grantIds)},parentTaskId:${JSON.stringify(postDecisionRun.id)},input:${JSON.stringify({
      expectedSourceFingerprint: postDecisionResult.sourceFingerprint,
      decisions: postDecisionResult.issues.filter((issue) => issue.status === 'pending').map((issue) => ({
        issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
        decision: 'reviewed', reviewer: 'TOUR-PD-REVIEWER-SECRET', reason: 'TOUR-PD-REVIEW-REASON-SECRET', decidedAt: 1,
      })),
    })},actionId:'post-decision.review',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const postDecisionReviewResult = postDecisionReviewed.result?.outputs?.computation?.result;
    check('律师判后当前 revision 主文/分配/期限复核完成', postDecisionReviewResult?.reviewSummary?.readyForFinalDelivery === true, postDecisionReviewResult?.reviewSummary);
    const postDecisionDelivered = await runTask(`window.electron.professionalPackRun({requestId:'portal-lawyer-post-decision-delivery',packId:'lawyer-cn',executionId:'post-decision.delivery',operation:'deliver',grantIds:${JSON.stringify(lawyerGrant.grantIds)},parentTaskId:${JSON.stringify(postDecisionReviewed.id)},input:${JSON.stringify({
      generationId: 'portal-lawyer-post-decision-final-v1', mode: 'final', expectedSourceFingerprint: postDecisionReviewResult.sourceFingerprint,
    })},actionId:'post-decision.delivery',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const postDecisionArchivePath = postDecisionDelivered.result?.outputs?.published?.archive?.path;
    const postDecisionEntries = unzipSync(await fs.readFile(postDecisionArchivePath));
    const postDecisionPublicText = `${new TextDecoder().decode(postDecisionEntries['post-decision.json'])}${new TextDecoder().decode(postDecisionEntries['manifest.json'])}`;
    check('律师判后普通 final 本地成果真实且不含身份/主文/回执引用', postDecisionDelivered.result?.outputs?.published?.mode === 'final'
      && postDecisionDelivered.result?.outputs?.published?.externalSubmission === false
      && postDecisionEntries['判后义务与履行回收工作底稿.docx']?.length > 0
      && postDecisionEntries['判后义务与履行回收聚合.xlsx']?.length > 0
      && ['TOUR-PD-CASE-SECRET', 'TOUR-PD-OPERATIVE-SECRET', 'TOUR-PD-BANK-REFERENCE-SECRET', 'TOUR-PD-REVIEWER-SECRET', 'TOUR-PD-REVIEW-REASON-SECRET']
        .every((secret) => !postDecisionPublicText.includes(secret)), Object.keys(postDecisionEntries));
    await saveSample('lawyerPostDecisionArchive', postDecisionArchivePath, '判后义务与履行回收-final-v1.zip');

    const postDecisionSensitive = await runTask(`window.electron.professionalPackRun({requestId:'portal-lawyer-post-decision-sensitive',packId:'lawyer-cn',executionId:'post-decision.sensitive-detail',operation:'deliver',grantIds:${JSON.stringify(lawyerGrant.grantIds)},parentTaskId:${JSON.stringify(postDecisionDelivered.id)},input:${JSON.stringify({
      generationId: 'portal-lawyer-post-decision-sensitive-v1', expectedSourceFingerprint: postDecisionReviewResult.sourceFingerprint,
      sensitiveDetailAuthorization: {
        approved: true, authorizationId: 'TOUR-PD-AUTH', authorizedBy: 'TOUR-PD-PRIVACY-OFFICER', authorizedAt: 2,
        sourceFingerprint: postDecisionReviewResult.sourceFingerprint, revision: 1,
      },
    })},actionId:'post-decision.sensitive-detail',expectedOrigin:${JSON.stringify(activeRelease.origin)}})`);
    const postDecisionSensitivePath = postDecisionSensitive.result?.outputs?.['published-sensitive']?.archive?.path;
    const postDecisionSensitiveText = new TextDecoder().decode(unzipSync(await fs.readFile(postDecisionSensitivePath))['post-decision-sensitive.json']);
    check('律师判后敏感明细独立授权单独保存且不进入普通归档', postDecisionSensitive.result?.outputs?.['published-sensitive']?.published === true
      && postDecisionSensitive.result?.outputs?.['published-sensitive']?.publicationContext?.scope === 'sensitive'
      && postDecisionSensitiveText.includes('TOUR-PD-CASE-SECRET') && postDecisionSensitiveText.includes('TOUR-PD-BANK-REFERENCE-SECRET')
      && !postDecisionPublicText.includes('TOUR-PD-CASE-SECRET'), postDecisionSensitive.result?.outputs?.['published-sensitive']?.publicationContext);
    await saveSample('lawyerPostDecisionSensitiveArchive', postDecisionSensitivePath, 'TEST-ONLY-判后独立授权敏感明细-v1.zip');

    return {
      historyTaskId: lawyerTask.id,
      historyFiles: [pleading.path, calculation.path],
      historyHashes,
      revokeRelease: updateReleases.at(-1),
      expireRun: async () => {
        const current = await active('lawyer-cn');
        return evaluate(`window.electron.professionalPackRun({requestId:'portal-lawyer-expired',packId:'lawyer-cn',executionId:'intake.synthesize',operation:'run',input:${JSON.stringify(lawyerInput)},grantIds:${JSON.stringify(lawyerGrant.grantIds)},actionId:'intake.synthesize',expectedOrigin:${JSON.stringify(current.origin)}})`);
      },
    };
  },
};
