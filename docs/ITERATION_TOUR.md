# MyAgent 迭代效果一键体验

## 运行

在工程目录执行：

```bash
npm run build
npm run package:mac -- --arm64
npm run tour:release
```

体验脚本会启动 `release/mac-arm64/MyAgent.app` 的真实安装包，通过 CDP 操作界面和真实 IPC，而不是打开静态演示页。仅使用隔离的临时应用数据和演示网页，不读取或修改你的真实会话、模型配置、案件、密钥或日志。

如需指定输出目录：

```bash
MYAGENT_TOUR_OUTPUT=/tmp/MyAgent-Iteration-Tour npm run tour:release
```

## 你会看到什么

脚本会依次执行并截图：

1. 创建案件与关联会话。
2. 真实网页研究，保留 URL、DOM、正文和 PNG 证据。
3. 在统一复核中心填写理由并批准 Runbook 插件。
4. 比较三个合同版本，识别改回早期值并生成 Word 视觉红线。
5. 使用 Worker 比较文档，运行可验证的混合语义复核。
6. 检查内容寻址去重、清理预览和撤销恢复。
7. 从证据生成事实时间线，查询首次质量异议日期。
8. 编辑报告区块并插入真实证据，导出原生 Word 修订与 PDF。
9. 锁定敏感案件，导出、预检并合并加密工作包。
10. 返回报告工作室，采集实际内存指标。

输出目录默认为：

```text
~/Downloads/MyAgent-Iteration-Tour
```

重点文件：

- `02-web-research-evidence.png`：网页研究证据。
- `03-multi-version-redline.docx`：多版本视觉红线。
- `08-native-tracked-changes.docx`：真正的 Word `w:ins/w:del` 修订，可在 Word 审阅模式查看。
- `08-report-preview.pdf`：正式报告排版。
- `09-encrypted-matter.myagent-matter`：加密案件工作包。
- `TOUR_SUMMARY.md` / `TOUR_SUMMARY.json`：每一步的真实验证结果。

演示工作包口令为 `Tour-Only-123!`，仅用于演示，不是任何真实账户密码。

脚本结束时会保留安装包在报告工作室，便于继续点击检查。再次运行时，只通过专用调试端口关闭上一次演示实例，不影响正常使用的 MyAgent。

## 律师包 v1.3 专项体验

完成构建和打包后执行：

```bash
npm run tour:legal-pro
```

脚本从真实安装包的当前对话启用 `lawyer-cn`，经“Agent 能力 → 智能与配置 → 角色包 → 律师诉前工作包”进入工作台，依次执行要件与证据链、合同 Playbook、国家法律法规数据库在线核验、损失与期限计算、起诉状和质证意见生成，并导出四份真实 DOCX。

默认输出到 `~/Downloads/MyAgent-Legal-Pro-v1.3-Tour`：

- `01-elements-and-evidence.png` 至 `07-cross-examination.png`：实际结果区域截图。
- `LEGAL_PRO_TOUR_SUMMARY.md` / `.json`：界面、IPC、官方核验和 DOCX 包结构验证结果。
- `work-package/`：案件分析、损失、期限、Playbook 的结构化数据，以及起诉状、质证意见、证据清单和诉前工作底稿。

手动查看时，在对话输入区启用“中国律师工作助手”，再按上述路径进入“律师诉前工作包”。未启用律师包的普通对话不会挂载这些法律工具。

## 律师包 v1.4 材料智能受理与要素式起诉状

完成构建和打包后执行：

```bash
npm run tour:legal-intake
```

脚本通过真实安装包的附件输入区上传 DOCX 合同和维修发票 PNG，并在对话中输入国家法律法规数据库 URL。应用执行本机 OCR、网页 URL/DOM/正文/PNG 固化、官方正文核验、案件合成和官方买卖合同纠纷示范文本填写。

默认输出到 `~/Downloads/MyAgent-Legal-Intake-v1.4-Tour`：

- `01-legal-intake-running.png` 至 `03-pleading-fields-and-sources.png`：真实任务进度、案件摘要和字段来源。
- `LEGAL_INTAKE_TOUR_SUMMARY.md` / `LEGAL_INTAKE_TOUR_RESULT.json`：三材料受理、OCR、官方核验和六份交付物的验证结果。
- 任务输出目录中的 `买卖合同纠纷要素式起诉状.docx`：由法院官方示范文本逐栏填写，不包含答辩状或填写实例。
- 同目录的计算明细 XLSX、证据清单、缺失事项、字段来源对照和案件整理底稿。

手动体验时，只需在律师对话中拖入合同、票据图片并粘贴网页地址后发送。普通对话不启用该工作流。

## 律师包 v1.5 最高院类案检索

同一 `npm run tour:legal-intake` 体验还会验证：

- 指导案例107号、17号的官方正文、裁判要点、基本案情和匹配段落。
- 设备更换及营运损失典型案例与指导案例分组展示。
- CISG、生活消费购车、历史法律文本及未查明事实的适用边界。
- 候选排除原因、无结果阈值和“相关性分数不等于胜诉率”。
- 额外生成的 `类案检索与裁判规则核查报告.docx`，总计 7 份交付物。

“更新官方案例库”会重新抓取当前索引中的官方页面；核验失败时保留上一有效版本，不用未核验网页替换。

## 律师包 v1.6 订阅授权与诉辩矩阵

```bash
npm run tour:entitlement
```

使用独立测试密钥验证完整生命周期：未授权锁定、过期许可证拒绝、有效签名激活、律师工作流执行、到期后法律 IPC 拒绝、历史文件保留、续费恢复。通用基础版在所有状态下保持可用。

授权生产配置通过环境变量注入：`MYAGENT_ENTITLEMENT_MODE=subscription`、`MYAGENT_ENTITLEMENT_PUBLIC_KEY`（或 `_PATH`）、`MYAGENT_ENTITLEMENT_SERVICE_URL`、`MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN`。默认不设置时为社区模式，保持现有功能，不会突然锁住现有用户。

“订阅与授权”位于 Agent 能力中心的“智能与配置”。激活码/许可证接口只传输授权信息，不发送案件材料。真实支付服务需要按 `src/features/entitlement/client.ts` 的 activate/refresh 合同配置，未配置时不会伪造支付成功。

## 验证方式

- `npm run smoke:release`：既有功能的安装包冒烟。
- `npm run tour:release`：完整迭代体验与真实交付物验证。
- `npx vitest run --maxWorkers=2`：全量单元与集成回归。
- `npm run benchmark`：首屏、懒加载块、主进程和 Worker 构建预算。
