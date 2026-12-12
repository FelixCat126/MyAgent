import type { LegalSourceDocument } from './types';

const hash = (seed: string) => seed.padEnd(64, '0').slice(0, 64);

export function legalIntakeDemoDocuments(): LegalSourceDocument[] {
  const contractText = `设备采购合同
买方：远山制造有限公司
买方统一社会信用代码：91640000MA76TEST01
买方地址：宁夏银川市金凤区工业园1号
买方法定代表人：王宁
买方联系电话：0951-6000001
卖方：华辰设备有限公司
卖方统一社会信用代码：91320000MA27TEST02
卖方地址：山东省济南市高新区科创路8号
卖方法定代表人：赵辰
卖方联系电话：0531-8000002
签订日期：2026年3月1日
标的物：X-200连续运行环保处理设备2套
合同总价：100000元
付款方式：合同签订后支付预付款，验收合格后支付验收款。
交付方式：卖方应于2026年3月20日前运送至买方工厂并安装调试。
验收方式：设备应进行连续运行性能测试并出具双方签署的验收记录。
质量异议：设备不符合额定功率或连续运行技术标准时，买方应在发现后15日内提出质量异议。
违约责任：卖方交付设备不符合约定的，应承担维修、更换、减价或赔偿实际损失等违约责任。
争议解决与管辖：双方因合同发生争议，应依法向有管辖权的人民法院起诉。`;
  const invoiceText = `[OCR · confidence 94%]
增值税电子普通发票
发票号码：268310000001
开票日期：2026年4月12日
购买方名称：远山制造有限公司
销售方名称：安泰设备维修有限公司
设备维修费：X-200设备故障修复
金额：4500.00元
税额：500.00元
价税合计：5000.00元`;
  const webText = `中华人民共和国民法典
第五百七十七条 当事人一方不履行合同义务或者履行合同义务不符合约定的，应当承担继续履行、采取补救措施或者赔偿损失等违约责任。
第五百八十四条 损失赔偿额应当相当于因违约所造成的损失，包括合同履行后可以获得的利益；但是，不得超过违约一方订立合同时预见到或者应当预见到的因违约可能造成的损失。`;
  return [
    { id: 'source-contract-1-contract01', name: '设备采购合同.txt', kind: 'contract', path: '/fixtures/设备采购合同.txt', mime: 'text/plain', size: 1800, sha256: hash('contract'), text: contractText, extractionKind: 'txt', truncated: false, warnings: [] },
    { id: 'source-invoice-2-invoice01', name: '维修发票.png', kind: 'invoice', path: '/fixtures/维修发票.png', mime: 'image/png', size: 24000, sha256: hash('invoice'), text: invoiceText, extractionKind: 'image-ocr', truncated: false, warnings: ['图片通过本机 OCR 识别，字段和原文必须对照原图复核'] },
    { id: 'source-web-legal-authority-3-web01', name: '中华人民共和国民法典', kind: 'web-legal-authority', path: '/fixtures/民法典.txt', mime: 'text/html', size: 900, sha256: hash('web'), text: webText, extractionKind: 'web-snapshot', truncated: false, warnings: [], sourceUrl: 'https://flk.npc.gov.cn/detail?id=ff808081729d1efe01729d50b5c500bf&title=%E4%B8%AD%E5%8D%8E%E4%BA%BA%E6%B0%91%E5%85%B1%E5%92%8C%E5%9B%BD%E6%B0%91%E6%B3%95%E5%85%B8', capturedAt: 1, snapshotPaths: { text: '/fixtures/民法典.txt', dom: '/fixtures/民法典.html', screenshot: '/fixtures/民法典.png' } },
  ];
}
