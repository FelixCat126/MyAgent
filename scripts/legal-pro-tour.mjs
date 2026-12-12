import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';
import { launchPackagedTour, sleep, tourCheck, clickText, selectProfessionalPack } from './tour-helpers.mjs';

const outputDir = process.env.MYAGENT_LEGAL_TOUR_OUTPUT || path.join(os.homedir(), 'Downloads', 'MyAgent-Legal-Pro-v1.3-Tour');
const workPackageDir = path.join(outputDir, 'work-package');
await fs.mkdir(workPackageDir, { recursive: true });
const results = [];
let tour;

const analysisInput = {
  issues: [{
    id: 'issue-quality',
    question: '设备质量异议是否成立，买方能否要求维修、减价或解除合同？',
    positions: {
      claimant: '买方主张设备不符合合同技术标准，要求维修、减价并赔偿合理维权费用。',
      respondent: '卖方主张设备经过验收，买方使用不当且未及时提出异议。',
    },
    relatedFactIds: ['fact-contract', 'fact-quality-objection', 'fact-repair'],
    paths: [{
      id: 'quality-remedies', name: '质量救济路径', party: 'claimant', position: '依据合同质量条款及实际修复情况，审查维修、减价与解除的条件。',
      elements: [{ id: 'quality-proof', title: '质量不符合约定及有效异议', rule: '以合同技术标准、验收记录和有效质量异议材料为依据，不直接推定法院认定。', burdenHolder: '主张质量异议的一方', factsToProve: ['合同约定的技术标准', '设备实际质量状况', '买方在合理期间内提出异议'], requiredEvidenceIds: ['evidence-contract', 'evidence-call'] }],
    }, {
      id: 'seller-performance', name: '卖方继续履行与使用抗辩', party: 'respondent', position: '卖方主张已完成交付验收，买方使用方式导致故障。',
      elements: [{ id: 'acceptance-proof', title: '验收完成与故障归因', rule: '需要交付验收材料及故障归因证据，单方陈述不足以排除质量责任。', burdenHolder: '提出验收及使用抗辩的一方', factsToProve: ['交付及验收事实', '故障系不当使用而非设备质量问题'], requiredEvidenceIds: ['evidence-acceptance'], counterEvidenceIds: ['evidence-call'] }],
    }],
  }],
  evidence: [
    { id: 'evidence-contract', factId: 'fact-contract', kind: 'original', status: 'verified', support: 'direct', source: { path: 'matters/设备采购/采购合同.pdf', ref: '第4页第2条、第7页第9条', excerpt: '设备应符合额定功率及连续运行技术标准，异议应在交付后合理期间内提出。' }, formedAt: '2026-03-01', acquiredAt: '2026-03-01', purpose: '证明技术标准与异议约定', fileHash: 'contract-sha256-demo', authenticity: 'verified', legality: 'clear' },
    { id: 'evidence-call', factId: 'fact-quality-objection', kind: 'recording', status: 'verified', support: 'direct', source: { path: 'matters/设备采购/录音16.m4a', ref: '00:03:18-00:04:02', excerpt: '买方于2026年4月5日明确提出设备存在连续停机及无法达到约定功率的问题。' }, formedAt: '2026-04-05', acquiredAt: '2026-04-06', purpose: '证明首次质量异议日期及内容', fileHash: 'recording16-sha256-demo', transcriptVersion: '转写v3-人工复核版', speakerConfidence: 0.92, editHistory: [{ at: '2026-04-06T10:00:00Z', author: 'local-user', note: '复核说话人和质量异议原文' }] },
    { id: 'evidence-acceptance', factId: 'fact-repair', kind: 'copy', status: 'alleged', support: 'weak', source: { path: 'matters/设备采购/验收单截图.jpg', ref: '截图第1张', excerpt: '验收单仅显示设备到场，未见性能测试记录。' }, formedAt: '2026-03-20', acquiredAt: '2026-03-21', purpose: '卖方主张验收完成', authenticity: 'unverified', legality: 'review' },
  ],
};
const lossInput = {
  currency: 'CNY',
  items: [
    { id: 'repair', label: '设备维修费', kind: 'repair', amount: '20000', evidenceIds: ['evidence-repair-invoice'], explanation: '维修发票与维修记录载明实际修复费用。' },
    { id: 'lost-profit', label: '停产可得利益', kind: 'lost-profit', amount: '5000', evidenceIds: ['evidence-existing-orders'], explanation: '依据已有订单与历史毛利测算，仍需核查可预见性。', expectedFactor: '0.5', conservativeFactor: '0' },
    { id: 'legal-cost', label: '合理保全支出', kind: 'legal-cost', amount: '1000', evidenceIds: ['evidence-preservation-fee'], explanation: '证据保全合理支出。' },
    { id: 'saved-freight', label: '避免的原定运输费', kind: 'avoided-cost', amount: '2000', evidenceIds: ['evidence-freight-quote'], explanation: '因未继续履行节省的原定运输费，应予扣减。' },
    { id: 'insurance', label: '保险赔付', kind: 'recovery', amount: '3000', evidenceIds: ['evidence-insurance-payment'], explanation: '已收到保险赔付，避免重复受偿。' },
  ],
  interest: { principal: '100000', annualRate: '0.0345', start: '2026-04-01', end: '2026-04-11' },
};
const deadlineInput = { id: 'evidence-deadline', label: '举证期限计算示例', start: '2026-04-03', offsetDays: 10, mode: 'workday', holidays: ['2026-04-06'], extensionDays: 1 };
const authorityFixture = {
  id: 'civil-code-577', law: '中华人民共和国民法典', article: '第五百七十七条',
  quotedText: '当事人一方不履行合同义务或者履行合同义务不符合约定的，应当承担继续履行、采取补救措施或者赔偿损失等违约责任。',
  sourceUri: 'https://flk.npc.gov.cn/detail?id=ff808081729d1efe01729d50b5c500bf&title=%E4%B8%AD%E5%8D%8E%E4%BA%BA%E6%B0%91%E5%85%B1%E5%92%8C%E5%9B%BD%E6%B0%91%E6%B3%95%E5%85%B8',
  effectiveDate: '2021-01-01', kind: 'statute', status: 'official-pending',
};
const secondAuthority = {
  ...authorityFixture, id: 'civil-code-584', article: '第五百八十四条',
  quotedText: '损失赔偿额应当相当于因违约所造成的损失，包括合同履行后可以获得的利益；但是，不得超过违约一方订立合同时预见到或者应当预见到的因违约可能造成的损失',
};
const demoDiff = {
  leftPath: 'matters/设备采购/旧合同.docx', rightPath: 'matters/设备采购/新合同.docx', clauses: [],
  changes: [
    { id: 'change-quality', category: 'responsibility', changeType: 'modified', field: '质量异议与验收', left: { value: '买方应在3日内提出质量异议', anchor: { side: 'left', path: 'matters/设备采购/旧合同.docx', line: 12, excerpt: '买方应在3日内提出质量异议' } }, right: { value: '买方应在15日内提出质量异议', anchor: { side: 'right', path: 'matters/设备采购/新合同.docx', line: 14, excerpt: '买方应在15日内提出质量异议' } } },
    { id: 'change-price', category: 'amount', changeType: 'modified', field: '付款与质保金', left: { value: '质保金10000元', anchor: { side: 'left', path: 'matters/设备采购/旧合同.docx', line: 18, excerpt: '质保金10000元' } }, right: { value: '质保金20000元', anchor: { side: 'right', path: 'matters/设备采购/新合同.docx', line: 20, excerpt: '质保金20000元' } }, normalizedLeft: '10000', normalizedRight: '20000', currencyLeft: 'CNY', currencyRight: 'CNY' },
  ],
  tables: [], files: [], issues: [], warnings: [], incomplete: false,
  summary: { clausesAdded: 0, clausesDeleted: 0, clausesModified: 2, semanticChanges: 2, tableCellChanges: 0, fileChanges: 0, errors: 0, reviews: 0, warnings: 0 },
  disclaimer: '本结果由确定性规则生成，仅供复核，不构成法律意见；未识别不等于不存在问题。',
};

try {
  tour = await launchPackagedTour({
    outputDir,
    port: 9292,
    extraEnv: {
      MYAGENT_PACK_TEST_IMPORT_FILE: path.resolve('release-packs/lawyer-cn/1.8.1.myagentpack'),
      MYAGENT_PACK_TEST_IMPORT_CONFIRM: '1',
    },
  });
  const { evaluate, screenshot } = tour;
  const check = (name, value, detail) => tourCheck(results, name, value, detail);
  const waitFor = async (expression, label, attempts = 120) => {
    for (let index = 0; index < attempts; index += 1) {
      if (await evaluate(expression)) return;
      await sleep(150);
    }
    throw new Error(`${label}超时`);
  };
  const click = async (text) => {
    const clicked = await clickText(evaluate, text);
    if (!clicked) throw new Error(`未找到按钮：${text}`);
    await sleep(180);
  };
  const activeRelease = await (async () => {
    await waitFor(`!!document.querySelector('[data-testid="app-titlebar-actions"]')`, '应用启动');
    await clickText(evaluate, '跳过');
    await evaluate(`document.querySelector('button[aria-label="新对话"]')?.click();true`);
    await sleep(300);
    const imported = await evaluate(`window.electron.professionalPackImportLocal()`);
    check('律师签名职业包在诉前巡游前真实安装', imported?.ok && imported.state?.active?.packId === 'lawyer-cn', imported);
    check('启用当前对话律师角色', await selectProfessionalPack(evaluate, 'lawyer-cn'));
    return evaluate(`window.electron.professionalPackActive('lawyer-cn')`);
  })();
  check('律师签名职业包活动版本可验证', activeRelease?.origin?.packId === 'lawyer-cn' && activeRelease.origin.version === '1.8.1' && activeRelease.origin.releaseDigest, activeRelease?.origin);

  await evaluate(`window.dispatchEvent(new CustomEvent('myagent-open-agent-tab',{detail:{tab:'signed-pack',packId:'lawyer-cn'}}));true`);
  await waitFor(`document.querySelector('[data-testid="professional-task-workspace-dialog"]')?.innerText.includes('lawyer-cn') && document.querySelector('[data-testid="professional-pack-workspace-host"]')?.innerText.includes(${JSON.stringify('v1.8.1')})`, '律师签名职业任务工作区');
  check('律师包 v1.8 签名职业任务工作区打开', await evaluate(`document.querySelector('[data-testid="professional-task-workspace-dialog"]')?.innerText.includes('lawyer-cn') && document.querySelector('[data-testid="declarative-pack-workspace"]')?.getAttribute('data-active')==='true' && !document.querySelector('[data-testid="professional-pack-workspace-host"]')?.innerText.includes('职业包工作区声明无效')`));

  let runSequence = 0;
  const waitTask = async (taskId) => {
    let task;
    for (let index = 0; index < 600; index += 1) {
      task = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.find(t=>t.id===${JSON.stringify(taskId)}))`);
      if (task?.status === 'completed') return task;
      if (task?.status === 'awaiting_action') {
        const reviewId = task.checkpoint?.pendingReview?.reviewId;
        if (!reviewId) throw new Error(task.error || `${taskId} 等待非复核操作`);
        const reviewed = await evaluate(`window.electron.professionalPackReview({taskId:${JSON.stringify(taskId)},reviewId:${JSON.stringify(reviewId)},reason:'律师诉前 tour 人工复核',decision:'approve',reviewer:'tour-reviewer'})`);
        if (!reviewed?.ok) throw new Error(reviewed?.error || `任务 ${taskId} 复核失败`);
      } else if (['failed', 'cancelled', 'interrupted'].includes(task?.status)) {
        throw new Error(task.error || `任务 ${taskId} ${task.status}`);
      }
      await sleep(150);
    }
    throw new Error(`职业任务未完成：${taskId} ${task?.status}`);
  };
  const runProfessional = async (executionId, input) => {
    runSequence += 1;
    const requestId = `legal-pro-tour-${runSequence}-${executionId}`;
    const started = await evaluate(`window.electron.professionalPackRun(${JSON.stringify({ requestId, packId: 'lawyer-cn', executionId, actionId: executionId, operation: 'run', input: { ...input, requestId, operation: 'run', revision: 1 }, expectedOrigin: activeRelease.origin })})`);
    check(`签名职业任务真实启动：${executionId}`, started?.ok && started.taskId, started);
    return waitTask(started.taskId);
  };

  const analysisTask = await runProfessional('pro.analyze', analysisInput);
  const analysis = analysisTask.result?.outputs?.analysis?.analysis;
  const qualityPath = analysis?.issues?.[0]?.paths?.find((item) => item.id === 'quality-remedies');
  const sellerPath = analysis?.issues?.[0]?.paths?.find((item) => item.id === 'seller-performance');
  check('完整要件与相反证据分别评估', qualityPath?.status === 'supported' && sellerPath?.status === 'needs-review' && analysis.gaps.length > 0, analysis?.issues?.[0]?.paths);
  check('不输出胜诉率', analysis?.disclaimer?.includes('不构成法律意见或裁判预测') && !Object.hasOwn(analysis, 'winProbability') && !JSON.stringify(analysis).includes('胜诉率'), analysis?.disclaimer);
  await click('诉前分析');
  await screenshot('01-elements-and-evidence');

  const playbookTask = await runProfessional('pro.playbook', { playbookId: 'equipment-sale', diff: demoDiff });
  const assessment = playbookTask.result?.outputs?.assessment?.assessment;
  const assessmentText = JSON.stringify(assessment ?? {});
  check('合同差异映射到类型化检查与原文锚点', assessment?.items?.some((item) => item.title === '质量异议期限与通知' && item.risk === 'high') && assessmentText.includes('买方应在15日内提出质量异议') && assessmentText.includes('新合同.docx#L14') && assessmentText.includes('付款节点与质保金'), assessment);

  const firstAuthorityTask = await runProfessional('pro.verify-authority', { authority: authorityFixture });
  const firstVerified = firstAuthorityTask.result?.outputs?.authority?.authority;
  const authorityStatus = firstVerified?.status;
  check('第五百七十七条经官方元数据与正文精确核验', authorityStatus === 'official-verified' && firstVerified.article === authorityFixture.article && firstVerified.contentHash, firstVerified);
  const secondAuthorityTask = await runProfessional('pro.verify-authority', { authority: secondAuthority });
  const secondVerified = secondAuthorityTask.result?.outputs?.authority?.authority;
  const secondAuthorityStatus = secondVerified?.status;
  check('第五百八十四条经官方元数据与正文精确核验', secondAuthorityStatus === 'official-verified' && secondVerified.article === secondAuthority.article && secondVerified.contentHash, secondVerified);
  await fs.writeFile(path.join(workPackageDir, '02-official-authorities.json'), JSON.stringify([firstVerified, secondVerified], null, 2));
  await click('诉前分析');
  await screenshot('02-official-authorities');
  await screenshot('03-contract-playbook');

  const lossTask = await runProfessional('pro.calculate-loss', { loss: lossInput });
  const loss = lossTask.result?.outputs?.loss?.result;
  const expectedScenario = loss?.scenarios?.find((item) => item.id === 'expected');
  const bestScenario = loss?.scenarios?.find((item) => item.id === 'best');
  const conservativeScenario = loss?.scenarios?.find((item) => item.id === 'conservative');
  const lossText = JSON.stringify(loss ?? {});
  check('三种损失情景及精确公式', loss?.total === '18594.52' && loss?.currency === 'CNY' && expectedScenario?.total === '18594.52' && bestScenario?.total === '21094.52' && conservativeScenario?.total === '8094.52' && lossText.includes('100000 × 0.0345 × 10/365'), loss);
  await click('金额与期限');
  await screenshot('04-loss-calculation');
  const deadlineTask = await runProfessional('pro.deadline', { deadline: deadlineInput });
  const deadline = deadlineTask.result?.outputs?.deadline?.result;
  check('期限排除周末节假日且未自动确认', deadline?.label === '举证期限计算示例' && deadline?.dueDate === '2026-04-21' && deadline?.explanation?.includes('2026-04-06') && deadline?.explanation?.includes('最终期限须律师复核') && deadline?.confirmed === false, deadline);
  await click('金额与期限');
  await screenshot('05-procedural-deadline');

  const authorities = [firstVerified, secondVerified];
  const baseDraft = {
    matterName: '设备采购质量争议', claimant: '【原告完整身份信息待填写】', respondent: '【被告完整身份及送达信息待填写】', court: '',
    issues: analysisInput.issues, evidence: analysisInput.evidence, loss, authorities,
  };
  const civilTask = await runProfessional('pro.draft', { draft: { ...baseDraft, kind: 'civil-complaint' } });
  const civilWork = civilTask.result?.outputs?.work?.work;
  const civilContent = civilWork?.draft?.content ?? '';
  check('起诉状包含计算金额、来源和导出前 QA', civilContent.includes('民事起诉状') && civilContent.includes('18594.52 CNY') && civilContent.includes('录音16.m4a') && civilContent.includes('【管辖法院待核查】') && civilWork?.draft?.issues?.some((issue) => issue.message.includes('管辖法院仍为占位符')), civilWork?.draft);
  await click('文书与工作包');
  await screenshot('06-civil-complaint');

  const crossTask = await runProfessional('pro.draft', { draft: { ...baseDraft, kind: 'cross-examination' } });
  const crossWork = crossTask.result?.outputs?.work?.work;
  const crossContent = crossWork?.draft?.content ?? '';
  check('切换质证意见文书类型', crossWork?.draft?.title?.includes('质证意见') && crossContent.includes('质证意见'), crossWork?.draft?.title);
  check('质证意见保留录音哈希、转写版本和合法性复核', crossContent.includes('recording16-sha256-demo') && crossContent.includes('转写v3-人工复核版') && crossContent.includes('三、合法性') && crossContent.includes('录音16.m4a'), crossContent.slice(0, 2000));
  await click('文书与工作包');
  await screenshot('07-cross-examination');

  check('结构化工作包数据生成', analysisTask.status === 'completed' && lossTask.status === 'completed' && deadlineTask.status === 'completed' && playbookTask.status === 'completed' && Boolean(analysis && loss && deadline && assessment));
  await fs.writeFile(path.join(workPackageDir, '01-case-analysis.json'), JSON.stringify(analysis, null, 2));
  await fs.writeFile(path.join(workPackageDir, '02-loss-calculation.json'), JSON.stringify(loss, null, 2));
  await fs.writeFile(path.join(workPackageDir, '03-deadline.json'), JSON.stringify(deadline, null, 2));
  await fs.writeFile(path.join(workPackageDir, '04-contract-playbook.json'), JSON.stringify(assessment, null, 2));

  const memoTask = await runProfessional('pro.draft', { draft: { ...baseDraft, kind: 'memo' } });
  const memoWork = memoTask.result?.outputs?.work?.work;
  check('诉前工作底稿包含分析、损失和复核清单', memoWork?.markdown?.includes('争议焦点与证据链分析') && memoWork.markdown.includes('损失计算明细') && memoWork.markdown.includes('文书复核清单'));
  await fs.writeFile(path.join(workPackageDir, '05-pre-litigation-work-package.md'), memoWork.markdown);

  const documents = [
    ['civil-complaint', '06-civil-complaint.docx', '民事起诉状'],
    ['cross-examination', '07-cross-examination.docx', '质证意见'],
    ['evidence-list', '08-evidence-list.docx', '证据清单'],
    ['memo', '09-pre-litigation-memo.docx', '争议焦点与证据链分析'],
  ];
  const evidenceTask = await runProfessional('pro.draft', { draft: { ...baseDraft, kind: 'evidence-list' } });
  const taskByKind = new Map([
    ['civil-complaint', civilTask], ['cross-examination', crossTask], ['evidence-list', evidenceTask], ['memo', memoTask],
  ]);
  const artifacts = [];
  for (const [kind, filename, expectedText] of documents) {
    const destination = path.join(workPackageDir, filename);
    const sourcePath = taskByKind.get(kind)?.result?.outputs?.artifact?.artifacts?.find((file) => file.path?.endsWith('.docx'))?.path;
    check(`${expectedText} DOCX 由签名职业任务真实生成`, typeof sourcePath === 'string', taskByKind.get(kind)?.result?.outputs?.artifact);
    await fs.copyFile(sourcePath, destination);
    const bytes = await fs.readFile(destination);
    const entries = unzipSync(bytes);
    const documentXml = new TextDecoder().decode(entries['word/document.xml']);
    const footerXml = new TextDecoder().decode(entries['word/footer1.xml']);
    check(`${expectedText} DOCX 正文、页脚和包结构`, bytes.length > 5000 && documentXml.includes(expectedText) && footerXml.includes('承办律师复核') && Boolean(entries['[Content_Types].xml']), `${filename}: ${bytes.length} bytes`);
    artifacts.push({ path: destination, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  await fs.writeFile(path.join(workPackageDir, 'MANIFEST.json'), JSON.stringify({ matterName: baseDraft.matterName, authorityStatuses: [authorityStatus, secondAuthorityStatus], professionalTaskIds: [analysisTask.id, playbookTask.id, lossTask.id, deadlineTask.id, civilTask.id, crossTask.id, evidenceTask.id, memoTask.id], artifacts }, null, 2));

  const summary = { ok: true, outputDir, workPackageDir, authorityStatuses: [authorityStatus, secondAuthorityStatus], authorityDetails: [firstVerified, secondVerified], artifacts, results };
  await fs.writeFile(path.join(outputDir, 'LEGAL_PRO_TOUR_SUMMARY.json'), JSON.stringify(summary, null, 2));
  await fs.writeFile(path.join(outputDir, 'LEGAL_PRO_TOUR_SUMMARY.md'), [
    '# 律师包 v1.8 签名职业任务体验结果', '',
    `- 工作包：${workPackageDir}`,
    `- 官方来源实际状态：${authorityStatus} / ${secondAuthorityStatus}`,
    `- DOCX：${artifacts.length} 份，均已解包核验正文、页脚与 ZIP 包结构`, '',
    ...results.map((item) => `- ${item.ok ? '✅' : '❌'} ${item.name}`),
  ].join('\n'));
  console.log(JSON.stringify(summary, null, 2));
  tour.detach();
} catch (error) {
  console.error(error);
  if (tour) await tour.close();
  throw error;
}
