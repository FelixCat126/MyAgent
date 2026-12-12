# 律师包 v1.7：批量材料、修订与一键交付

## 日常路径

案件与项目入口默认显示“案件 / 待办 / 成果”三视图；原七页签工作台保留为“高级工作台”。视图选择保存在当前窗口会话中，案件安全门重挂不会把用户弹回其他视图。

1. 通过多文件或目录添加材料，原件只读。
2. 材料进入现有 `legal-intake` 持久任务，逐份保存检查点；单份失败不阻断其余材料。
3. OCR、缺失、冲突、重复、起诉状 QA 和失败材料进入统一复核中心。
4. 在案件内选择结构化字段并填写修订值和理由，创建独立的 `legal-intake-revision`。
5. 从指定修订生成 `legal-delivery`，在成果页下载 ZIP 或材料汇编 PDF。

## 数据与版本边界

- `LegalSourceDocument` 保留 OCR 页信息；扫描 PDF 不因 `extractionKind === 'pdf'` 而被误判为已复核文本。
- 完全重复材料保留 `duplicateOf` 审计关系，但不重复参与案件合成或交付复制。
- 人工修订是 `LegalFieldOverride`，不是对来源原文的修改。原值、新值、理由、时间和来源定位均保留。
- 修订任务使用独立 taskId 和输出目录；旧任务、旧文书及旧交付 generation 不覆盖。
- `sourceFingerprint` 由冻结的法律结果计算，交付前和登记前各核验一次，防止新旧版本混装。
- 已阅读、已复核和已驳回是不同状态；人工决定不会自动消除原始矛盾或批准交付。

## 交付内容

- `01-材料/`：规范编号的材料副本。
- `02-成果/`：原始 DOCX、XLSX、JSON 等工作成果。
- `03-阅读版/`：用于检索和合并阅读的 PDF，不宣称与官方 Word 模板版式一致。
- `04-汇编/`：真实 PDF 和 PNG/JPEG 材料形成的连续页码汇编，含 outline/bookmark。
- `交付清单.md`、`manifest.json` 和 ZIP。

PDF 汇编使用 `pdf-lib`；加密、损坏或空 PDF 明确失败。ZIP 使用 `fflate` 流式写入，校验路径、大小和 SHA-256，并以非覆盖方式发布。原始 DOCX 不经过低保真转换冒充版式一致 PDF。

## 授权与隐私

所有新专业 IPC 都经过主进程授权检查。未授权或欠费停止新工作，但历史案件、会话和成果仍可打开。没有自动法院提交、客户发送或第三方上传。

## 验证

```bash
npx vitest run \
  src/features/legalIntake/revisions.test.ts \
  src/features/reviewCenter/aggregate.test.ts \
  src/features/matters/LawyerMatterHome.test.tsx \
  electron/ipc/legalIntake.test.ts \
  electron/ipc/legalDelivery.test.ts \
  electron/legal-delivery/pdfAssembly.test.ts \
  electron/legal-delivery/archive.test.ts

npm run tour:legal-delivery
```

真实安装包 tour 覆盖：创建案件、三份材料、七份原始成果、统一复核、金额修订 v2、v1 哈希不变、生成 ZIP、核对 manifest/指纹、读取汇编 PDF 和检查阅读版文本。验收产物默认位于 `~/Downloads/MyAgent-Legal-Delivery-v1.7-Tour`。
