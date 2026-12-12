import type { LegalMatterContext, LegalSourceRef, PleadingField, PleadingIssue, SourcedField } from '../legalIntake/types';
import { selectLossScenario } from '../legalPro/calculation';
import { selectPleadingTemplate } from './templateRegistry';

function field(base: SourcedField | undefined, id: string, label: string, section: PleadingField['section'], required: boolean, fallback: string, note: string): PleadingField {
  return base
    ? { ...base, id, label, section, required }
    : { id, label, value: fallback, status: 'missing', sourceRefs: [], note, section, required };
}

function customField(id: string, label: string, value: string, section: PleadingField['section'], required: boolean, status: PleadingField['status'], sourceRefs: PleadingField['sourceRefs'], note?: string): PleadingField {
  return { id, label, value, section, required, status, sourceRefs, ...(note ? { note } : {}) };
}

function displaySourceName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) || path;
}

export function validatePleading(fields: PleadingField[], claimedAmount: string | undefined, expectedAmount: string | undefined, templateMatches: boolean): PleadingIssue[] {
  const issues: PleadingIssue[] = [];
  if (!templateMatches) issues.push({ code: 'template-mismatch', message: '案件类型与所选要素式模板不匹配', severity: 'error' });
  for (const field of fields) {
    if (field.required && field.status === 'missing') issues.push({ code: 'missing-required', message: `${field.label}尚未填写：${field.note || '需要补充'}`, severity: ['claimant-name', 'respondent-name', 'claims', 'facts'].includes(field.id) ? 'error' : 'review', fieldId: field.id });
    if (field.status === 'conflict') issues.push({ code: 'conflict', message: `${field.label}存在冲突：${field.note || '须核对来源'}`, severity: 'error', fieldId: field.id });
    if (['filled', 'needs-review'].includes(field.status) && field.value && !field.sourceRefs.length && !['procedure', 'signature'].includes(field.section)) issues.push({ code: 'source-missing', message: `${field.label}缺少可回溯来源`, severity: 'error', fieldId: field.id });
    if (field.status === 'needs-review') issues.push({ code: 'review-required', message: `${field.label}：${field.note || '需要律师复核'}`, severity: 'review', fieldId: field.id });
  }
  if (claimedAmount && expectedAmount && claimedAmount !== expectedAmount) issues.push({ code: 'amount-mismatch', message: `诉讼请求金额 ${claimedAmount} 与计算明细 ${expectedAmount} 不一致`, severity: 'error', fieldId: 'claim-amount' });
  return issues;
}

function explicitLossRefs(matter: LegalMatterContext): LegalSourceRef[] {
  if (!matter.lossClaim) return matter.loss ? matter.amounts.filter((item) => item.kind === 'repair-loss').flatMap((item) => item.sourceRefs) : [];
  const ids = new Set(matter.lossClaim.input.items.flatMap((item) => item.evidenceIds));
  return matter.evidence.filter((item) => ids.has(item.id)).map((item) => ({
    documentId: item.id, path: item.source.path, locator: item.source.ref, excerpt: item.source.excerpt,
    ...(item.source.url ? { url: item.source.url } : {}),
  }));
}

function amountUnit(currency: string): string {
  return currency === 'CNY' ? '元' : currency;
}

export function fillElementPleading(matter: LegalMatterContext) {
  const template = selectPleadingTemplate(matter.causeOfAction);
  const buyer = matter.parties.find((party) => party.id === 'buyer');
  const seller = matter.parties.find((party) => party.id === 'seller');
  const selectedScenario = selectLossScenario(matter.loss, matter.lossClaim?.scenarioId);
  const amount = selectedScenario?.total;
  const currency = matter.loss?.currency ?? 'CNY';
  const unit = amountUnit(currency);
  const amountRefs = explicitLossRefs(matter);
  const claims = amount
    ? `1. 请求判令被告赔偿原告各项损失暂计 ${currency === 'CNY' ? '人民币 ' : ''}${amount} ${unit}（${selectedScenario?.name}，具体以所附计算明细及复核结果为准）；\n2. 请求判令被告承担本案诉讼费用。`
    : '【诉讼请求、责任方式及金额待结合证据和律师意见确认】';
  const claimSources = [...(matter.contract?.fields.flatMap((field) => field.sourceRefs) ?? []), ...amountRefs];
  const factItems = matter.facts.filter((fact) => /合同|交付|验收|质量|异议|维修|票据|网页/.test(fact.text)).slice(0, 12);
  const facts = factItems.length
    ? `${factItems.map((fact, index) => `${index + 1}. ${fact.date ? `${fact.date}，` : ''}${fact.text}`).join('\n')}\n\n以上事实按所供材料整理；未经复核的内容、相反证据和证明力缺口须在提交前进一步核查。`
    : '【合同履行、违约事实及损失事实待补充】';
  const factRefs = factItems.flatMap((fact) => fact.sourceRefs);
  const evidenceText = matter.evidence.length
    ? matter.evidence.map((item, index) => `${index + 1}. ${displaySourceName(matter.sources.find((source) => source.id === item.id)?.name ?? item.source.path)}：${item.purpose || item.factId}（${item.status}）`).join('\n')
    : '【待补充证据清单】';
  const authorityText = matter.authorities.length
    ? matter.authorities.map((authority) => `${authority.law}${authority.article}（${authority.status}）`).join('\n')
    : '【法律依据待结合请求权基础并完成官方核验】';
  const contractField = (id: string) => matter.contract?.fields.find((field) => field.id === id);
  const clauseField = (id: string) => matter.contract?.clauses.find((field) => field.id === id);
  const detail = (id: string, label: string, value: string, section: PleadingField['section'], sourceRefs: PleadingField['sourceRefs'], note: string, required = false): PleadingField => customField(id, label, value, section, required, sourceRefs.length ? 'needs-review' : 'missing', sourceRefs, note);
  const partyRefs = [...(buyer?.name.sourceRefs ?? []), ...(seller?.name.sourceRefs ?? [])];
  const qualityRefs = [...(clauseField('quality-objection')?.sourceRefs ?? []), ...(clauseField('acceptance')?.sourceRefs ?? [])];
  const qualityFacts = matter.facts.filter((fact) => /票据项目|故障|质量异议|无法达到|停机/.test(fact.text) && !/条款/.test(fact.text));
  const performanceFacts = matter.facts.filter((fact) => /发票号码|开票日期|价税合计/.test(fact.text));
  const deliveredFacts = matter.facts.filter((fact) => /已交付|签收|到货|验收合格/.test(fact.text) && !/条款/.test(fact.text));
  const demandFacts = matter.facts.filter((fact) => /催告|催促|催收/.test(fact.text));
  const terminationFacts = matter.facts.filter((fact) => /解除通知|通知解除/.test(fact.text));
  const jurisdictionRefs = clauseField('jurisdiction')?.sourceRefs ?? [];
  const lossFormula = matter.loss ? `当前采用${selectedScenario?.name ?? '待确认情景'}：${amount ?? '待确认'} ${unit}。\n${matter.loss.scenarios.map((scenario) => `${scenario.name}：${scenario.total} ${unit}；\n${scenario.lines.map((line) => `${line.label}：${line.formula} = ${line.amount}`).join('；')}`).join('\n')}` : '【损失计算依据待补充】';
  const liabilityBasisText = `${clauseField('breach') ? '合同约定：见合同违约责任条款。' : '【合同责任依据待核查】'}\n${matter.authorities.length ? `法律规定：《民法典》${matter.authorities.map((authority) => authority.article).join('、')}（${matter.authorities.every((authority) => authority.status === 'official-verified') ? '已核验' : '待核验'}）` : '【法律依据待官方核验】'}`;
  const fields: PleadingField[] = [
    field(buyer?.name, 'claimant-name', '原告名称', 'parties', true, '【待补充原告完整名称】', '原告主体信息缺失'),
    field(buyer?.creditCode, 'claimant-credit-code', '原告统一社会信用代码', 'parties', false, '【待补充】', '需与营业执照或登记信息核对'),
    field(buyer?.address, 'claimant-address', '原告住所地及送达地址', 'parties', true, '【待补充住所地及送达地址】', '用于主体和送达核查'),
    field(buyer?.legalRepresentative, 'claimant-representative', '原告法定代表人', 'parties', false, '【待补充】', '法定代表人或负责人信息待核对'),
    field(seller?.name, 'respondent-name', '被告名称', 'parties', true, '【待补充被告完整名称】', '被告主体信息缺失'),
    field(seller?.creditCode, 'respondent-credit-code', '被告统一社会信用代码', 'parties', false, '【待补充】', '需与登记信息核对'),
    field(seller?.address, 'respondent-address', '被告住所地及送达地址', 'parties', true, '【待补充住所地及送达地址】', '用于管辖和送达核查'),
    field(seller?.legalRepresentative, 'respondent-representative', '被告法定代表人', 'parties', false, '【待补充】', '法定代表人或负责人信息待核对'),
    customField('cause-of-action', '案由', '买卖合同纠纷', 'procedure', true, 'filled', matter.contract?.fields.flatMap((field) => field.sourceRefs) ?? [], '根据合同材料初步匹配，最终案由由法院依法确定'),
    customField('court', '受诉法院', '【待核查管辖法院】', 'procedure', true, 'missing', [], '须核查协议管辖、被告住所地和合同履行地'),
    customField('claim-amount', '诉讼请求金额', amount ? `${amount} ${unit}` : '【待确认】', 'claims', true, amount ? 'needs-review' : 'missing', amountRefs, amount ? `金额为${selectedScenario?.name}下用户主张及材料支持的暂计值，不代表法院支持金额，也不表示已递交` : '缺少可计算的损失依据'),
    customField('claims', '诉讼请求', claims, 'claims', true, amount ? 'needs-review' : 'missing', claimSources, amount ? '责任方式和其他请求须由承办律师确认' : '需要明确责任方式及金额'),
    customField('facts', '事实与理由', facts, 'facts', true, factItems.length ? 'needs-review' : 'missing', factRefs, '事实按材料整理，须经当事人和律师复核'),
    customField('evidence-list', '证据及证明目的', evidenceText, 'facts', true, matter.evidence.length ? 'needs-review' : 'missing', matter.evidence.flatMap((item) => [{ documentId: item.id, path: item.source.path, locator: item.source.ref, excerpt: item.source.excerpt, ...(item.source.url ? { url: item.source.url } : {}) }]), '证据编号、原件和证明力须复核'),
    customField('legal-basis', '法律依据及核验状态', authorityText, 'procedure', false, matter.authorities.every((authority) => authority.status === 'official-verified') && matter.authorities.length ? 'filled' : 'needs-review', matter.authorities.flatMap((authority) => { const source = matter.sources.find((document) => document.sourceUrl === authority.sourceUri); return source ? [{ documentId: source.id, path: source.snapshotPaths?.text || source.path, locator: authority.article, excerpt: authority.quotedText, url: authority.sourceUri }] : []; }), '引用前须核对官方现行文本'),
    field(buyer?.address, 'claimant-registered-address', '原告注册地/登记地', 'parties', false, '【待补充】', '注册地与主要办事机构所在地可能不同，需核对登记信息'),
    customField('claimant-org-type', '原告组织类型', '【待确认组织类型】', 'parties', false, 'missing', [], '按登记信息选择法人或非法人组织类型'),
    customField('claimant-representative-title', '原告法定代表人职务', '【待补充】', 'parties', false, 'missing', [], '职务信息待补充'),
    field(buyer?.contact, 'claimant-contact', '原告联系电话', 'parties', false, '【待补充】', '联系电话待补充'),
    field(seller?.address, 'respondent-registered-address', '被告注册地/登记地', 'parties', false, '【待补充】', '注册地需核对登记信息'),
    customField('respondent-org-type', '被告组织类型', '【待确认组织类型】', 'parties', false, 'missing', [], '按登记信息选择组织类型'),
    customField('respondent-representative-title', '被告法定代表人职务', '【待补充】', 'parties', false, 'missing', [], '职务信息待补充'),
    field(seller?.contact, 'respondent-contact', '被告联系电话', 'parties', false, '【待补充】', '联系电话待补充'),
    customField('price-claim', '给付价款请求', '无（当前按买方为原告整理）', 'claims', false, 'missing', [], '当前按买方索赔路径生成，不自动主张卖方价款请求'),
    detail('interest-claim', '迟延履行利息或违约金', clauseField('breach')?.value ?? '【利息、违约金及计算方式待核查】', 'claims', clauseField('breach')?.sourceRefs ?? [], '需区分合同约定、法定依据及计算起止日'),
    detail('loss-claim', '卖方违约损失', amount ? `支付赔偿金 ${amount} ${unit}（${selectedScenario?.name}）；具体情形及损失计算依据见所附明细。` : '【损失金额及依据待确认】', 'claims', amountRefs, '损失项目、实际支付和因果关系须复核；暂计不代表法院支持或已经递交'),
    detail('defect-remedy', '标的物瑕疵责任', qualityRefs.length ? '【待确认选择修理、重作、更换、退货或减少价款】' : '【是否存在瑕疵及责任方式待确认】', 'claims', qualityRefs, '不得由系统代替当事人选择救济方式'),
    customField('performance-remedy', '继续履行或解除合同', '【待确认继续履行或解除合同】', 'claims', false, 'missing', [], '属于权利处分事项，必须由当事人及律师确认'),
    customField('guarantee-claim', '担保权利请求', '【现有材料未提供担保请求依据】', 'claims', false, 'missing', [], '担保请求及从合同材料待核查'),
    customField('realization-costs', '实现债权费用', '【律师费、保全费等实现债权费用待核查】', 'claims', false, 'missing', [], '需要合同依据、实际支出及合理性材料'),
    customField('litigation-costs', '诉讼费用请求', '是√ 否□', 'claims', false, 'missing', [], '诉讼费用承担请求待确认'),
    customField('other-claims', '其他请求', '【其他诉讼请求待确认】', 'claims', false, 'missing', [], '未识别的请求不得自动补写'),
    detail('jurisdiction-clause', '管辖约定', clauseField('jurisdiction')?.value ?? '【仲裁或法院管辖约定待核查】', 'procedure', jurisdictionRefs, '条款存在不等于管辖约定当然有效'),
    customField('preservation', '诉前保全情况', '【是否已采取诉前保全待确认】', 'procedure', false, 'missing', [], '保全法院、时间及案号不得推定'),
    detail('contract-signing', '合同签订情况', contractField('signed-at')?.value ?? '【合同名称、编号、签订时间及地点待补充】', 'facts', contractField('signed-at')?.sourceRefs ?? [], '签订情况需与合同首页及签署页核对'),
    detail('contract-parties', '合同主体', `出卖人（卖方）：${seller?.name.value ?? '【待补充】'}\n买受人（买方）：${buyer?.name.value ?? '【待补充】'}`, 'facts', partyRefs, '合同主体需与签章及登记信息核对'),
    detail('subject-matter', '买卖标的物', contractField('subject-matter')?.value ?? '【标的物名称、规格、质量和数量待补充】', 'facts', contractField('subject-matter')?.sourceRefs ?? [], '标的物及技术附件需核查'),
    detail('price-and-payment', '合同价格及支付方式', `${contractField('contract-price')?.value ? `总价 ${contractField('contract-price')!.value} 元` : '【总价待补充】'}；${clauseField('payment')?.value ?? '【支付方式待补充】'}`, 'facts', [...(contractField('contract-price')?.sourceRefs ?? []), ...(clauseField('payment')?.sourceRefs ?? [])], '含税口径、付款节点和分期方式需核查'),
    detail('delivery-terms', '交付与验收约定', [clauseField('delivery')?.value, clauseField('acceptance')?.value].filter(Boolean).join('\n') || '【交货时间、地点、方式、安装调试和验收约定待补充】', 'facts', [...(clauseField('delivery')?.sourceRefs ?? []), ...(clauseField('acceptance')?.sourceRefs ?? [])], '交付和风险承担须结合实际履行核查'),
    detail('quality-terms', '质量标准与异议期限', [clauseField('quality-objection')?.value, clauseField('acceptance')?.value].filter(Boolean).join('\n') || '【质量标准、检验方式和异议期限待补充】', 'facts', qualityRefs, '质量条款和技术标准须结合附件核查'),
    detail('breach-terms', '违约金或定金约定', clauseField('breach')?.value ?? '【违约金、定金及迟延履行约定待补充】', 'facts', clauseField('breach')?.sourceRefs ?? [], '违约金与定金不得混同，适用条件需复核'),
    detail('performance-paid', '价款支付情况', performanceFacts.map((fact) => fact.text).join('\n') || '【实际支付情况待核查】', 'facts', performanceFacts.flatMap((fact) => fact.sourceRefs), '开票金额不直接作为实际付款金额，须核查支付凭证'),
    customField('performance-overdue', '逾期付款情况', '【逾期付款金额及期间待核查】', 'facts', false, 'missing', [], '需结合应付日和实际支付流水'),
    customField('performance-unpaid', '未付款情况', '【未付款金额及依据待核查】', 'facts', false, 'missing', [], '不能由开票总额直接推定欠款'),
    detail('performance-delivered', '标的物交付情况', deliveredFacts.map((fact) => fact.text).join('\n') || '【待定】', 'facts', deliveredFacts.flatMap((fact) => fact.sourceRefs), '交付数量、时间及验收情况待核查；合同约定不等于实际交付'),
    detail('delay-facts', '迟延履行情况', demandFacts.map((fact) => fact.text).join('\n') || '【是否存在迟延履行及具体期间待核查】', 'facts', demandFacts.flatMap((fact) => fact.sourceRefs), '迟延履行不能仅由合同期限推定'),
    detail('demand-facts', '催告履行情况', demandFacts.map((fact) => fact.text).join('\n') || '【催告时间、方式及送达情况待补充】', 'facts', demandFacts.flatMap((fact) => fact.sourceRefs), '催告须保留内容和送达证据'),
    detail('quality-dispute', '质量争议', qualityFacts.map((fact) => fact.text).join('\n') || '【质量争议及具体表现待补充】', 'facts', qualityFacts.flatMap((fact) => fact.sourceRefs), '质量异议事实须核查提出时间、内容和送达'),
    detail('nonconformance', '不符合约定情况', qualityFacts.map((fact) => fact.text).join('\n') || '【质量规格或履行方式是否符合约定待核查】', 'facts', qualityFacts.flatMap((fact) => fact.sourceRefs), '需将实际状况与合同技术标准逐项对照'),
    detail('quality-negotiation', '质量协商情况', qualityFacts.map((fact) => fact.text).join('\n') || '【质量协商、维修及双方沟通情况待补充】', 'facts', qualityFacts.flatMap((fact) => fact.sourceRefs), '协商过程不等于责任已经确认'),
    detail('termination-notice', '解除通知情况', terminationFacts.map((fact) => fact.text).join('\n') || '【是否通知解除及通知到达时间待确认】', 'facts', terminationFacts.flatMap((fact) => fact.sourceRefs), '合同解除条款不等于已经发出解除通知'),
    detail('damages-calculation', '利息、违约金及赔偿金计算', lossFormula, 'facts', amountRefs, '金额必须与所附计算明细一致并复核'),
    customField('guarantee-facts', '担保事实', '【现有材料未显示担保事实，待核查】', 'facts', false, 'missing', [], '抵押、质押、保证及登记事实需另行补证'),
    detail('liability-basis', '请求承担责任的依据', liabilityBasisText, 'procedure', [...(clauseField('breach')?.sourceRefs ?? []), ...factRefs], '法律依据的适用须由律师结合请求权基础复核'),
    detail('other-notes', '其他需要说明的内容', matter.contradictions.map((item) => item.message).join('\n') || '【其他事实、相反证据及程序事项待补充】', 'facts', matter.contradictions.flatMap((item) => item.sourceRefs), '矛盾和不利事实不得省略'),
    customField('mediation-knowledge', '调解知晓情况', '【待当事人确认是否了解调解方式】', 'procedure', false, 'missing', [], '由当事人自行确认'),
    customField('mediation-benefits', '先行调解了解程度', '【待当事人确认】', 'procedure', false, 'missing', [], '由当事人自行确认'),
    customField('mediation-preference', '先行调解意愿', '【待定】', 'procedure', false, 'missing', [], '待当事人选择是、否或暂不确定，不得代替决定'),
    customField('signature-name', '具状人', '【待签署】', 'signature', true, 'missing', [], '须由适格具状人签署'),
    customField('signature-date', '起诉日期', '【待填写】', 'signature', true, 'missing', [], '实际提交日期填写'),
  ];
  const issues = validatePleading(fields, amount, selectedScenario?.total, true);
  return { templateId: template.id, templateName: template.name, templateKind: template.kind, causeOfAction: template.causeOfAction, ...(template.officialSourceUrl ? { officialSourceUrl: template.officialSourceUrl } : {}), templateVersion: template.version, fields, issues, ...(amount ? { claimedAmount: amount } : {}) };
}
