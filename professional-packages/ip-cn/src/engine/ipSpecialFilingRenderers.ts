import {
  IP_FILING_DISCLAIMER,
  TYPE_LABELS,
  fieldOrPlaceholder,
  partyBlock,
  type IpFilingDraftInput,
  type IpFilingDraftResult,
} from './ipFilingDraft';
import type { IpQaIssue } from './types';

export function renderDesignDraft(input: IpFilingDraftInput, missing: string[], qaIssues: IpQaIssue[]): IpFilingDraftResult {
  const creators = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
  const points = input.innovationPoints ?? [];
  const views = input.drawingsList?.length
    ? input.drawingsList
    : ['主视图', '后视图', '左视图', '右视图', '俯视图', '仰视图', '立体图'];

  const applicationDocument = [
    '# 外观设计专利请求书（草稿）',
    '',
    '> 注：外观设计专利不适用权利要求书，保护范围以表示在图片或者照片中的该产品的外观设计为准，简要说明用于解释图片或者照片。',
    '',
    '## 一、使用外观设计的产品名称',
    `- **产品名称**：${input.title}`,
    '',
    '## 二、申请人与设计人',
    ...partyBlock(input.applicant, missing),
    `- **设计人**：${creators.length ? creators.join('、') : fieldOrPlaceholder(undefined, '设计人姓名', missing)}`,
  ].join('\n');

  const specificationOrBrief = [
    '# 外观设计简要说明',
    '',
    `1. **本外观设计产品的名称**：${input.title}。`,
    `2. **本外观设计产品的用途**：${fieldOrPlaceholder(input.designUse, '外观设计产品用途', missing)}。`,
    `3. **本外观设计产品的设计要点**：${points.length ? points.map((p) => `${p.title}（${p.description}）`).join('；') : fieldOrPlaceholder(undefined, '设计要点（形状/图案/色彩结合）', missing)}。`,
    `4. **最能表明设计要点的图片或照片**：${input.designMainView?.trim() || '立体图（【待核对】）'}。`,
    `5. **色彩保护声明**：${input.designClaimColor ? '请求保护色彩。' : '未单独声明请求保护色彩（如需保护请勾选）。'}`,
    '',
    '## 视图清单核查',
    ...views.map((v, i) => `- 视图 ${i + 1}：${v}`),
  ].join('\n');

  const checklist = [
    '外观设计专利请求书',
    '外观设计图片或照片（六面正投影视图 + 立体图/使用状态参考图，尺寸 3cm×8cm 至 15cm×22cm）',
    '外观设计简要说明',
    '专利代理委托书（如委托代理机构）',
  ];

  return {
    schemaVersion: 1,
    filingType: 'design',
    filingTypeLabel: TYPE_LABELS.design,
    title: input.title,
    claimsApplicable: false,
    applicationDocument,
    claims: [],
    specificationOrBrief,
    combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}\n\n${applicationDocument}\n\n---\n\n${specificationOrBrief}`,
    checklist,
    missingFields: [...new Set(missing)],
    qaIssues,
    disclaimer: IP_FILING_DISCLAIMER,
  };
}

export function renderPlantVarietyDraft(input: IpFilingDraftInput, missing: string[], qaIssues: IpQaIssue[]): IpFilingDraftResult {
  const breeders = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
  const dusRows = input.plantDusDifferences ?? [];
  if (dusRows.length === 0) {
    qaIssues.push({
      id: 'plant:missing-dus',
      code: 'DUS_COMPARISON_MISSING',
      severity: 'warning',
      message: '未提供与近似品种的 DUS（特异性、一致性、稳定性）性状对比数据，请补充至少一项明显区别性状。',
    });
  }

  const applicationDocument = [
    '# 植物新品种权申请书（草稿）',
    '',
    '> 注：植物新品种权不适用专利权利要求书，审查核心为新颖性、特异性（D）、一致性（U）、稳定性（S）及适当命名。',
    '',
    '## 一、品种基本信息',
    `- **申请品种暂定名称**：${input.title}`,
    `- **所属属或者种（中文名）**：${fieldOrPlaceholder(input.plantSpeciesCn, '植物属/种中文名', missing)}`,
    `- **所属属或者种（拉丁学名）**：${fieldOrPlaceholder(input.plantSpeciesLatin, '植物属/种拉丁学名', missing)}`,
    `- **培育人**：${breeders.length ? breeders.join('、') : fieldOrPlaceholder(undefined, '培育人姓名', missing)}`,
    '',
    '## 二、申请人信息',
    ...partyBlock(input.applicant, missing),
  ].join('\n');

  const specificationOrBrief = [
    '# 植物新品种说明书与技术问卷摘要',
    '',
    '## 一、育种过程与亲本系谱',
    `- **育种方法**：${fieldOrPlaceholder(input.plantBreedingMethod, '育种方法（杂交/诱变/选择等）', missing)}`,
    `- **亲本来源及系谱**：${fieldOrPlaceholder(input.plantParentage, '亲本系谱与选育世代', missing)}`,
    '',
    '## 二、特异性、一致性与稳定性（DUS）对比说明',
    `- **对照近似品种**：${fieldOrPlaceholder(input.plantReferenceVariety, '对照近似品种名称', missing)}`,
    '',
    '| 对比性状 | 近似品种表达状态 | 申请品种表达状态 |',
    '|----------|------------------|------------------|',
    ...(dusRows.length
      ? dusRows.map((r) => `| ${r.trait} | ${r.referenceState} | ${r.candidateState} |`)
      : ['| 【待补充：关键形态/生理性状】 | 【待补充】 | 【待补充】 |']),
    '',
    '## 三、主要创新特征与适应区域',
    ...(input.innovationPoints?.length
      ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`)
      : ['【待补充：品种主要农艺/林艺特征及适宜种植区域】']),
  ].join('\n');

  return {
    schemaVersion: 1,
    filingType: 'plant-variety',
    filingTypeLabel: TYPE_LABELS['plant-variety'],
    title: input.title,
    claimsApplicable: false,
    applicationDocument,
    claims: [],
    specificationOrBrief,
    combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}\n\n${applicationDocument}\n\n---\n\n${specificationOrBrief}`,
    checklist: [
      '植物新品种权申请书',
      '植物新品种说明书（含育种过程、系谱、DUS 对比）',
      '对应属/种的官方技术问卷',
      '品种彩色照片（植株、花/果/穗及与近似品种对照图）',
      '按审批机关通知提交繁殖材料用于 DUS 测试',
    ],
    missingFields: [...new Set(missing)],
    qaIssues,
    disclaimer: IP_FILING_DISCLAIMER,
  };
}

export function renderIcLayoutDraft(input: IpFilingDraftInput, missing: string[], qaIssues: IpQaIssue[]): IpFilingDraftResult {
  const creators = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
  if (input.icFirstCommercialUseAt && input.icCompletedAt && input.icFirstCommercialUseAt < input.icCompletedAt) {
    qaIssues.push({
      id: 'ic:commercial-before-complete',
      code: 'IC_COMMERCIAL_USE_BEFORE_COMPLETION',
      severity: 'error',
      message: `首次商业利用日（${input.icFirstCommercialUseAt}）早于创作完成日（${input.icCompletedAt}），请核对日期。`,
    });
  }

  const applicationDocument = [
    '# 集成电路布图设计登记申请表（草稿）',
    '',
    '> 注：集成电路布图设计专有权不适用权利要求书；须在世界任何地方首次商业利用之日起 **2 年内** 提出登记申请。',
    '',
    '## 一、布图设计基本信息',
    `- **布图设计名称**：${input.title}`,
    `- **创作者**：${creators.length ? creators.join('、') : fieldOrPlaceholder(undefined, '创作者姓名', missing)}`,
    `- **创作完成日**：${fieldOrPlaceholder(input.icCompletedAt, '创作完成日期（YYYY-MM-DD）', missing)}`,
    `- **首次商业利用日**：${input.icFirstCommercialUseAt?.trim() || '尚未商业利用 / 【待核对】'}`,
    '',
    '## 二、申请人信息',
    ...partyBlock(input.applicant, missing),
  ].join('\n');

  const specificationOrBrief = [
    '# 集成电路布图设计简要说明',
    '',
    `- **采用工艺/技术节点**：${fieldOrPlaceholder(input.icProcessNode, '制造工艺与节点（如 CMOS 28nm）', missing)}`,
    `- **集成电路结构与功能**：${fieldOrPlaceholder(input.icFunctionSummary, '芯片结构与主要电子功能说明', missing)}`,
    '',
    '## 独创性设计要点',
    ...(input.innovationPoints?.length
      ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`)
      : ['【待补充：布图设计的三维配置独创性说明】']),
  ].join('\n');

  return {
    schemaVersion: 1,
    filingType: 'ic-layout',
    filingTypeLabel: TYPE_LABELS['ic-layout'],
    title: input.title,
    claimsApplicable: false,
    applicationDocument,
    claims: [],
    specificationOrBrief,
    combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}\n\n${applicationDocument}\n\n---\n\n${specificationOrBrief}`,
    checklist: [
      '集成电路布图设计登记申请表',
      '布图设计复制件或图样（至少放大 20 倍的纸件或 GDSII/OASIS 电子文件）',
      '布图设计简要说明',
      '若已投入商业利用，须提交含有该布图设计的集成电路样品 4 件',
    ],
    missingFields: [...new Set(missing)],
    qaIssues,
    disclaimer: IP_FILING_DISCLAIMER,
  };
}

export function renderTrademarkDraft(input: IpFilingDraftInput, missing: string[], qaIssues: IpQaIssue[]): IpFilingDraftResult {
  const classes = input.trademarkClasses ?? [];
  if (classes.length === 0) {
    missing.push('尼斯分类类别及商品/服务项目');
    qaIssues.push({
      id: 'tm:no-classes',
      code: 'TRADEMARK_CLASSES_MISSING',
      severity: 'warning',
      message: '未指定尼斯分类（1-45类）及规范商品/服务项目，请补充后提交。',
    });
  }
  const typeText = input.trademarkType === 'collective' ? '集体商标' : input.trademarkType === 'certification' ? '证明商标' : '普通商标';

  const applicationDocument = [
    '# 商标注册申请书（草稿）',
    '',
    '> 注：商标注册申请不适用专利权利要求书，核心为显著性标志、申请人主体资格及《类似商品和服务区分表》规范项目。',
    '',
    '## 一、申请人信息',
    ...partyBlock(input.applicant, missing),
    '',
    '## 二、商标标志信息',
    `- **商标类型**：${typeText}`,
    `- **商标名称/文字要素**：${input.trademarkSignText?.trim() || input.title}`,
    `- **商标说明（构成要素/设计含义/是否指定颜色）**：${fieldOrPlaceholder(input.trademarkSignDescription, '商标构成要素及含义说明', missing)}`,
  ].join('\n');

  const specificationOrBrief = [
    '# 指定商品/服务项目清单（尼斯分类）',
    '',
    '| 类别 | 规范商品/服务项目 |',
    '|------|-------------------|',
    ...(classes.length
      ? classes.map((c) => `| 第 ${c.classNumber} 类 | ${c.goodsOrServices.join('；')} |`)
      : ['| 【待补充：1-45类】 | 【待补充：按《类似商品和服务区分表》填写，每类默认 10 项】 |']),
  ].join('\n');

  return {
    schemaVersion: 1,
    filingType: 'trademark',
    filingTypeLabel: TYPE_LABELS.trademark,
    title: input.title,
    claimsApplicable: false,
    applicationDocument,
    claims: [],
    specificationOrBrief,
    combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}\n\n${applicationDocument}\n\n---\n\n${specificationOrBrief}`,
    checklist: [
      '商标注册申请书',
      '清晰商标图样（JPG，400×400 至 1500×1500 像素；指定颜色须提交彩色图样）',
      '申请人主体资格证明文件（营业执照/身份证复印件）',
      '商标代理委托书（如委托代理机构）',
      '优先权证明文件（如主张优先权）',
    ],
    missingFields: [...new Set(missing)],
    qaIssues,
    disclaimer: IP_FILING_DISCLAIMER,
  };
}

export function renderCopyrightDraft(input: IpFilingDraftInput, missing: string[], qaIssues: IpQaIssue[]): IpFilingDraftResult {
  const isSoftware = input.copyrightKind === 'software';
  const creators = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
  const acqLabel = input.rightsAcquisition === 'assigned' ? '受让取得' : input.rightsAcquisition === 'inherited' ? '继承取得' : '原始取得';

  const applicationDocument = [
    `# ${isSoftware ? '计算机软件著作权登记申请表' : '作品著作权登记申请表'}（草稿）`,
    '',
    '> 注：著作权自创作完成之日起自动产生，登记不适用专利权利要求书，核心为独创性表达、权属证明与鉴别材料。',
    '',
    '## 一、作品/软件基本信息',
    `- **${isSoftware ? '软件全称' : '作品名称'}**：${input.title}`,
    ...(isSoftware
      ? [`- **版本号**：${input.softwareVersion?.trim() || 'V1.0'}`]
      : [`- **作品类别**：${fieldOrPlaceholder(input.workCategory, '作品类别（文字/美术/摄影/视听/图形等）', missing)}`]),
    `- **创作/开发完成日期**：${fieldOrPlaceholder(input.workCompletedAt, '创作完成日期（YYYY-MM-DD）', missing)}`,
    `- **首次发表状态与日期**：${input.workFirstPublishedAt?.trim() ? `已发表（${input.workFirstPublishedAt}，${input.workFirstPublishedPlace?.trim() || '地点待补充'}）` : '未发表 / 【待确认】'}`,
    `- **作者/开发者**：${creators.length ? creators.join('、') : fieldOrPlaceholder(undefined, '作者/开发者名称', missing)}`,
    `- **权利取得方式**：${acqLabel}`,
    '',
    '## 二、著作权人信息',
    ...partyBlock(input.applicant, missing),
  ].join('\n');

  const specificationOrBrief = isSoftware
    ? [
        '# 软件鉴别材料与技术特点说明',
        '',
        `- **开发硬件与运行环境**：${fieldOrPlaceholder(input.softwareHardwareEnv, '开发/运行硬件及操作系统环境', missing)}`,
        `- **开发工具与编程语言**：${fieldOrPlaceholder(input.softwareDevTools, '编程语言与开发工具', missing)}`,
        '',
        '## 主要功能与技术特点',
        ...(input.innovationPoints?.length
          ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`)
          : ['【待补充：软件核心功能模块及技术特点】']),
      ].join('\n')
    : [
        '# 作品创作说明书',
        '',
        '## 创作目的、过程与独创性说明',
        ...(input.innovationPoints?.length
          ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`)
          : ['【待补充：作品创作背景、过程及独创性表达说明】']),
      ].join('\n');

  return {
    schemaVersion: 1,
    filingType: 'copyright',
    filingTypeLabel: TYPE_LABELS.copyright,
    title: input.title,
    claimsApplicable: false,
    applicationDocument,
    claims: [],
    specificationOrBrief,
    combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}\n\n${applicationDocument}\n\n---\n\n${specificationOrBrief}`,
    checklist: isSoftware
      ? [
          '计算机软件著作权登记申请表',
          '程序鉴别材料（源程序前 30 页与后 30 页，每页不少于 50 行；不足 60 页提交全部）',
          '文档鉴别材料（用户手册/设计说明书前 30 页与后 30 页）',
          '著作权人身份证明及权属证明（合作/委托开发协议，如适用）',
        ]
      : [
          '作品著作权登记申请表',
          '作品样本（电子件或纸件）',
          '作品说明书（阐述创作目的、过程、独创性）',
          '权利归属证明及申请人身份证明',
        ],
    missingFields: [...new Set(missing)],
    qaIssues,
    disclaimer: IP_FILING_DISCLAIMER,
  };
}
