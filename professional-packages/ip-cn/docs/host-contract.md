# ip-cn 宿主能力契约（host API 1.0.0）

本文是 `executions.ts` 的数据约定，供后续宿主整合实现。引擎没有文件、网络、时钟、随机数或 Node API；任何真实字节和持久化副作用都发生在宿主。

## 通用约束

1. 宿主在 declarative workspace 草稿与 `IpCnEngineRequest` 之间做显式适配。`title`、`materialFiles`、图样选择器及通用复核列表是 UI 草稿字段，不直接冒充引擎证据。
2. 所有 `sourceId` 必须唯一并指向用户授权的真实普通文件。宿主拒绝敏感路径、非普通文件、读取期间变化、哈希变化和未授权路径。
3. 冻结采用不可变 generation。不得覆盖旧文件；重试只有字节完全一致时才可视为幂等成功。所有归档相对路径禁止绝对路径、反斜杠、空段、`.` 和 `..`。
4. 宿主不得把 DOCX/PDF 文件选择误报为自动文本解析。权利要求、材料文本、商品和事件等结构化文字由用户明确提供并绑定来源。
5. 实际文件描述必须来自宿主刚读到的字节：`size = byteLength`，`sha256 = SHA-256(bytes)`。不得信任表单预填的图样尺寸、大小或哈希。
6. 引擎调用使用宿主 QuickJS 沙箱：`globalThis.run(engineRequest, checkpoint?)`。引擎返回 `PackEngineOutput`；执行步骤的 outputKey 保存完整 `PackEngineOutput`，后续路径以 `output` 表示其中的 `IpCnEnginePayload`。
7. 人工 review 步骤不自动批准 QA。`deliver-human-review` 的输入路径是 `document.output`；通用执行器通过时返回 `{ approved: true, input: resolvedInput }`，其中 `resolvedInput` 是同一个 `IpCnEnginePayload`，所以渲染步骤读取 `approved.input.documentModel`。宿主可在 review 记录中另存复核回执，但不能改变这个声明式输出形状。
8. 所有能力都需要宿主注册到 `myagent:professional-pack-host`；manifest 声明不会自行授予权限。

## 1. host.material.freeze

权限：`files.read`。

### 输入

执行输入 `$`。宿主适配器至少提供：

```json
{
  "engineRequest": { "schemaVersion": 1, "kind": "patent", "operation": "run", "input": {} },
  "sources": [
    {
      "sourceId": "SOURCE-1",
      "path": "/absolute/authorized/source.pdf",
      "name": "source.pdf",
      "mimeType": "application/pdf",
      "capturedAt": "2026-01-01T00:00:00Z",
      "ocr": false,
      "truncated": false,
      "warnings": []
    }
  ]
}
```

`revise` 的引擎 checkpoint 由宿主执行框架单独保存和传递，不写入文件能力输入。

### 输出（outputKey `frozen`）

```json
{
  "engineRequest": {},
  "frozenMaterials": [
    {
      "sourceId": "SOURCE-1",
      "originalPath": "/absolute/authorized/source.pdf",
      "path": "/immutable/generation/materials/001-source.pdf",
      "relativePath": "materials/001-source.pdf",
      "mimeType": "application/pdf",
      "size": 12345,
      "sha256": "实际64位小写哈希",
      "capturedAt": "2026-01-01T00:00:00Z",
      "ocr": false,
      "truncated": false,
      "warnings": []
    }
  ]
}
```

宿主复制真实字节、校验稳定大小与哈希，并用这些真实记录充实 `engineRequest` 内匹配的 `IpSourceRef`。结构化输入引用不存在的 sourceId 必须失败。已有 generation 的冻结文件缺失或哈希变化必须失败，不能覆盖。

## 2. host.image.metadata

权限：`files.read`。

### 输入

`frozen.$`，即上一能力的完整输出。

### 输出（outputKey `enriched`）

保持 `frozenMaterials`，返回充实后的 `engineRequest`：

```json
{
  "engineRequest": {},
  "frozenMaterials": []
}
```

对 `kind === 'trademark'` 的每一侧：

- 未声明图样则保持未提供，不创建空图片对象。
- 声明图样时，必须解析到对应 sourceId 的冻结真实 PNG/JPEG。
- 校验实际 magic bytes，解码真实宽高，以实际字节计算 `byteLength` 和 `sha256`，填写真实 MIME/URI 和来源。
- 表单中的 0、空字符串或任意预填元数据都只是待替换草稿，绝不能进入最终结果。
- 文件缺失、格式不符、解码失败或哈希变化必须失败，不能用 1×1 图片、假哈希或空字节兜底。

专利和作品输入原样通过。能力不得做图样近似、混淆或内容判断。

## 3. QuickJS 纯计算

`run` 和 `revise` 的引擎输入为 `enriched.engineRequest`。宿主把返回的完整 `PackEngineOutput` 保存为 `review` outputKey，并持久化其中 checkpoint。

`review` 操作直接把 `IpCnReviewRequest` 传给引擎，复核 UI 的通用 `subjectId` 必须由宿主映射到 `patentClaims`、`claimRows`、`trademarkSigns` 或 `evidenceEvents`，不能猜主体类型。

`deliver-document-model` 直接接收 `IpCnDeliverRequest`，宿主提供匹配的 checkpoint。该步骤只产出结构化 JSON、Markdown 和文档模型。

## 4. host.document.render

权限：`documents.write`。

### 输入

`approved.input.documentModel`，类型为 `IpCnDocumentModel`。

### 输出（outputKey `rendered`）

```json
{
  "documentModel": {},
  "frozenMaterials": [],
  "artifacts": [
    {
      "id": "review-json",
      "kind": "json",
      "relativePath": "实际安全相对路径.json",
      "path": "/staging/actual.json",
      "mimeType": "application/json",
      "size": 1000,
      "sha256": "真实哈希"
    }
  ],
  "reviewReceipt": {}
}
```

宿主责任：

- 对 `review-json` 的 `model` 做确定性 JSON 序列化，对 `report-markdown` 的字符串模型做 UTF-8 序列化；计算实际大小与哈希。
- 根据同一个 `documentModel` 真实渲染 DOCX 和 PDF，保留完整原文、表格、来源、QA、复核和免责声明。
- 对商标报告，按 `imageSourceIds` 从 `frozenMaterials` 读取并再次校验真实 PNG/JPEG，原样嵌入实际图片；不能创建替代图样。
- DOCX/PDF 返回描述必须来自实际生成文件。渲染失败则整个能力失败，不能只返回 `host-required` 计划冒充产物。
- `artifacts` 至少包含 JSON、Markdown、DOCX、PDF 四项真实描述；冻结来源另由归档能力复制。

## 5. host.archive.create

权限：`files.write`（读取已授权 staging/frozen 文件也应由宿主既有 `files.read` 授权约束）。

### 输入

`rendered.$`。

### 输出（outputKey `archive`）

保留输入并增加：

```json
{
  "manifest": {
    "kind": "patent",
    "revision": 1,
    "sourceIds": [],
    "artifacts": [],
    "warnings": [],
    "issues": [],
    "disclaimer": "仅交付确定性来源核查成果，不构成法律结论。"
  },
  "archive": {
    "relativePath": "ip-cn-delivery.zip",
    "path": "/staging/ip-cn-delivery.zip",
    "size": 5000,
    "sha256": "真实ZIP哈希"
  }
}
```

宿主必须：

- 再次读取每个 artifact 和冻结来源，核对实际大小/SHA-256；将冻结来源纳入 manifest，防止只交付报告而失去材料谱系。
- manifest 记录同一 kind/revision、来源 ID、QA、免责声明和每个实际文件描述，不包含未生成的占位产物。
- ZIP 条目与 manifest 完全对应，禁止额外未登记条目；生成后重新打开校验所有条目哈希。
- 返回 ZIP 自身真实大小和哈希。ZIP 字节只能由宿主归档库产生，QuickJS 不处理。

## 6. host.output.publish

权限：`files.write`。

### 输入

`archive.$`，包括真实 artifacts、frozenMaterials、manifest、archive 和人工 reviewReceipt。

### 输出（outputKey `publication`）

```json
{
  "generationId": "宿主生成",
  "directory": "/immutable/published/generation",
  "artifacts": [],
  "archive": {},
  "published": true,
  "externalSubmission": false
}
```

宿主在新 generation 中以排他写/硬链接等不可变方式发布 staging 文件。部分重试只能接受相同字节，不能覆盖不同内容。发布完成后返回每个文件的真实路径、大小和哈希。`published: true` 只能在这些校验完成后出现。

发布不是对外提交。未经单独用户授权和独立宿主流程，不得向行政机关、法院、仲裁机构或第三方发送。

## 整合验收建议

主代理整合后至少验证：

1. 非商标材料冻结后哈希/大小与磁盘一致，缺失来源引用会失败。
2. 使用真实 PNG 与 JPEG 各一次，宽高/字节数/哈希来自解码和文件字节；损坏图片失败。
3. DOCX 可解压、PDF 有真实文件结构且页数大于零，中文报告和实际图片可打开核对。
4. ZIP 重新读取后 manifest 与所有条目哈希一致，无未登记条目。
5. 相同内容重试幂等，不同内容不能覆盖旧 generation；发布不包含自动外部发送。
6. 修订后旧确认失效，expectedRevision 冲突不创建新成果； QA 未决项不会因交付自动变为 confirmed。
