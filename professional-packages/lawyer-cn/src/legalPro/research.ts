import type { ContractPlaybook, LegalAuthority, PlaybookAssessment, SemanticDiffResult } from './types';
import type { SourcedValue } from '../semanticDiff/types';
import { parseAbsoluteUrl } from '../shared/url';

export const LEGAL_AUTHORITIES: LegalAuthority[] = [
  {
    id: 'civil-code-577', law: '中华人民共和国民法典', article: '第五百七十七条',
    quotedText: '当事人一方不履行合同义务或者履行合同义务不符合约定的，应当承担继续履行、采取补救措施或者赔偿损失等违约责任。',
    sourceUri: 'https://flk.npc.gov.cn/detail?id=ff808081729d1efe01729d50b5c500bf&title=%E4%B8%AD%E5%8D%8E%E4%BA%BA%E6%B0%91%E5%85%B1%E5%92%8C%E5%9B%BD%E6%B0%91%E6%B3%95%E5%85%B8', effectiveDate: '2021-01-01', kind: 'statute', status: 'official-pending',
  },
  {
    id: 'civil-code-584', law: '中华人民共和国民法典', article: '第五百八十四条',
    quotedText: '损失赔偿额应当相当于因违约所造成的损失，包括合同履行后可以获得的利益；但是，不得超过违约一方订立合同时预见到或者应当预见到的因违约可能造成的损失',
    sourceUri: 'https://flk.npc.gov.cn/detail?id=ff808081729d1efe01729d50b5c500bf&title=%E4%B8%AD%E5%8D%8E%E4%BA%BA%E6%B0%91%E5%85%B1%E5%92%8C%E5%9B%BD%E6%B0%91%E6%B3%95%E5%85%B8', effectiveDate: '2021-01-01', kind: 'statute', status: 'official-pending',
  },
];

export const CONTRACT_PLAYBOOKS: ContractPlaybook[] = [
  {
    id: 'equipment-sale', name: '设备买卖合同', description: '重点核查技术标准、验收、质量异议、维修更换、减价解除、质保金与损失证据。',
    checks: [
      { id: 'quality-standard', title: '技术标准与验收方式', focus: '核对设备规格、测试指标、验收程序和未验收不等于质量合格的证据边界。', risk: 'high', keywords: ['质量', '技术', '验收', '设备', '标准'], evidencePrompt: '技术协议、验收单、检测报告、性能测试记录' },
      { id: 'quality-objection', title: '质量异议期限与通知', focus: '识别首次异议时间、通知方式、合理期间及对方是否实际收到。', risk: 'high', keywords: ['异议', '通知', '期限', '质量'], evidencePrompt: '录音、聊天、邮件、函件和送达记录' },
      { id: 'repair-remedies', title: '维修、更换、减价与解除', focus: '比较救济方式的成本、可行性及合同解除条件，不自动推荐解除。', risk: 'high', keywords: ['维修', '更换', '减价', '解除', '退货', '违约'], evidencePrompt: '维修记录、报价、付款凭证、替代采购及减损材料' },
      { id: 'payment-warranty', title: '付款节点与质保金', focus: '核对预付款、验收款、质保金比例、扣款条件和利息起算。', risk: 'medium', keywords: ['付款', '质保金', '金额', '价款', '支付'], evidencePrompt: '付款回单、发票、质保金条款和催收记录' },
    ],
  },
  {
    id: 'construction', name: '建设工程合同', description: '重点核查工程量、签证、工期、结算、质量责任和索赔。',
    checks: [
      { id: 'quantity-visa', title: '工程量与签证变更', focus: '核对变更指令、工程量确认、签证权限和价格调整依据。', risk: 'high', keywords: ['工程量', '签证', '变更', '金额'], evidencePrompt: '变更单、签证、施工日志和结算书' },
      { id: 'schedule', title: '工期与顺延责任', focus: '核对开工、竣工、顺延事由、通知及关键路径。', risk: 'high', keywords: ['工期', '延期', '顺延', '日期', '交付'], evidencePrompt: '进度计划、监理记录、天气或设计变更材料' },
      { id: 'construction-quality', title: '工程质量与结算', focus: '区分质量修复、竣工验收与付款条件，避免将未结算金额直接视为确定损失。', risk: 'high', keywords: ['质量', '验收', '结算', '付款'], evidencePrompt: '验收记录、修复费用、结算审核和付款回单' },
    ],
  },
  {
    id: 'software', name: '软件开发合同', description: '重点核查需求变更、验收、知识产权、源代码交付和维护。',
    checks: [
      { id: 'requirements', title: '需求范围与变更管理', focus: '核对需求基线、变更确认和额外工作量是否可计价。', risk: 'high', keywords: ['需求', '变更', '功能', '验收'], evidencePrompt: '需求文档、变更单、会议纪要和测试记录' },
      { id: 'ip-source', title: '知识产权与源代码交付', focus: '核查既有组件、定制成果、开源许可和源代码交付范围。', risk: 'high', keywords: ['知识产权', '源代码', '著作权', '许可'], evidencePrompt: '代码仓库、提交记录、组件清单和许可文本' },
      { id: 'maintenance', title: '维护期限与响应责任', focus: '核对免费维护期、响应时间、故障等级和费用。', risk: 'medium', keywords: ['维护', '响应', '期限', '服务'], evidencePrompt: '故障工单、响应记录和维护报价' },
    ],
  },
  {
    id: 'lease', name: '租赁合同', description: '重点核查交付、维修、转租、押金、解除和腾退。',
    checks: [
      { id: 'lease-repair', title: '维修责任与使用状态', focus: '区分自然损耗、承租人使用责任和出租人维修义务。', risk: 'high', keywords: ['维修', '损坏', '使用', '质量'], evidencePrompt: '交接清单、照片、维修记录和沟通证据' },
      { id: 'sublease', title: '转租与使用权变化', focus: '核查是否允许转租、同意方式和合同承继。', risk: 'high', keywords: ['转租', '同意', '承租'], evidencePrompt: '出租人同意、转租合同和实际使用证据' },
      { id: 'deposit-exit', title: '押金、解除与腾退', focus: '核对解除通知、押金扣减、腾退和占用费用。', risk: 'medium', keywords: ['押金', '解除', '腾退', '租金', '日期'], evidencePrompt: '押金回单、解除函、交接记录和占用计算' },
    ],
  },
  {
    id: 'loan-guarantee', name: '借款与担保合同', description: '重点核查利率、担保方式、保证期间、违约责任和回收。',
    checks: [
      { id: 'interest-rate', title: '本金、利率与还款', focus: '核对实际放款、利息口径、还款抵扣和逾期起算。', risk: 'high', keywords: ['本金', '利率', '利息', '还款', '金额'], evidencePrompt: '放款回单、还款流水、借据和利息明细' },
      { id: 'guarantee-period', title: '担保方式与保证期间', focus: '核查一般/连带保证、保证期间、通知及抗辩。', risk: 'high', keywords: ['保证', '担保', '连带', '期间'], evidencePrompt: '保证合同、股东决议、通知和催收记录' },
      { id: 'recovery', title: '违约回收与减损', focus: '核对处置回收、保险赔付、避免费用和可抵扣款项。', risk: 'medium', keywords: ['回收', '处置', '保险', '扣减', '赔偿'], evidencePrompt: '回收流水、处置合同、保险回单和扣减明细' },
    ],
  },
];

export function assessContractPlaybook(playbookId: string, diff: SemanticDiffResult): PlaybookAssessment {
  const playbook = CONTRACT_PLAYBOOKS.find((item) => item.id === playbookId);
  if (!playbook) throw new Error(`未知合同类型：${playbookId}`);
  const items = playbook.checks.map((check) => {
    const matched = diff.changes.filter((change) => {
      const text = `${change.field} ${change.clauseTitle ?? ''} ${change.left?.value ?? ''} ${change.right?.value ?? ''}`.toLowerCase();
      return check.keywords.some((keyword) => text.includes(keyword.toLowerCase()));
    });
    return {
      ...check,
      changeIds: matched.map((change) => change.id),
      excerpts: matched.flatMap((change) => [change.left, change.right]
        .filter((value): value is SourcedValue => Boolean(value))
        .map((value) => `${value.value}（${value.anchor.path}#L${value.anchor.line}）`)),
    };
  });
  const warnings = diff.incomplete ? ['原文存在截断、OCR 或解析警告，不能据此认定合同风险已完整识别。'] : [];
  if (!items.some((item) => item.changeIds.length)) warnings.push('未命中当前合同类型的特定变化规则，仍需按检查清单人工复核；未识别不等于不存在。');
  return { playbook, items, warnings };
}

const OFFICIAL_HOSTS = new Set(['flk.npc.gov.cn', 'www.gov.cn', 'www.court.gov.cn']);

export interface AuthoritySourceSnapshot {
  ok: boolean;
  status: number;
  text: string;
  checkedAt: number;
  contentHash: string;
  sourceTitle?: string;
  effectiveDate?: string;
  current?: boolean;
  finalUrl?: string;
}

export function isOfficialAuthoritySource(sourceUri: string): boolean {
  const url = parseAbsoluteUrl(sourceUri);
  return url?.protocol === 'https:' && OFFICIAL_HOSTS.has(url.hostname);
}

const normalize = (value: string) => value.replace(/<[^>]+>/g, '').replace(/\s+/g, '');

export function verifyAuthorityText(authority: LegalAuthority, response: AuthoritySourceSnapshot): LegalAuthority {
  if (authority.repealed) return { ...authority, status: 'invalid', checkedAt: response.checkedAt, error: '该依据已标记为失效或废止，需核查替代文本。' };
  if (!parseAbsoluteUrl(authority.sourceUri)) return { ...authority, status: 'invalid', error: '正式来源 URL 无效。' };
  if (!isOfficialAuthoritySource(authority.sourceUri)) return { ...authority, status: 'unofficial', checkedAt: response.checkedAt, contentHash: response.contentHash, error: '来源不属于已配置的官方 HTTPS 域名，只能作为待核验资料。' };
  if (response.finalUrl && !isOfficialAuthoritySource(response.finalUrl)) return { ...authority, status: 'invalid', checkedAt: response.checkedAt, contentHash: response.contentHash, error: '官方来源重定向到了非官方地址，已拒绝标记为已核验。' };
  if (!response.ok || response.status !== 200) return { ...authority, status: 'invalid', checkedAt: response.checkedAt, contentHash: response.contentHash, error: `官方来源访问失败（HTTP ${response.status}）。` };
  if (response.sourceTitle !== undefined && normalize(response.sourceTitle) !== normalize(authority.law)) return { ...authority, status: 'invalid', checkedAt: response.checkedAt, contentHash: response.contentHash, error: '官方来源的法名与引用不一致。' };
  if (response.effectiveDate !== undefined && response.effectiveDate !== authority.effectiveDate) return { ...authority, status: 'invalid', checkedAt: response.checkedAt, contentHash: response.contentHash, error: `官方来源施行日期为 ${response.effectiveDate || '未知'}，与引用不一致。` };
  if (response.current === false) return { ...authority, status: 'invalid', checkedAt: response.checkedAt, contentHash: response.contentHash, error: '官方来源未显示该文本为现行有效，需核查修订或废止状态。' };
  const text = normalize(response.text);
  if (!text.includes(normalize(authority.article))) return { ...authority, status: 'invalid', checkedAt: response.checkedAt, contentHash: response.contentHash, error: '官方正文未找到对应条号，请核查引用位置。' };
  if (!text.includes(normalize(authority.quotedText))) return { ...authority, status: 'invalid', checkedAt: response.checkedAt, contentHash: response.contentHash, error: '官方页面未找到与引用完全一致的原文，请核查条号、修订版本或摘录。' };
  return { ...authority, status: 'official-verified', checkedAt: response.checkedAt, contentHash: response.contentHash };
}
