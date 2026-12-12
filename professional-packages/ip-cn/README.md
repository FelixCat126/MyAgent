# ip-cn Professional Pack 源码

独立的知识产权材料来源核查包，宿主 API 为 `1.0.0`。包内代码不导入应用 `src`、`electron` 或 shared 模块，也不需要 React/Electron 才能测试纯引擎。

## 边界

- 支持 `patent`、`trademark`、`work` 三类确定性核查，以及 `run`、`revise`、`review`、`deliver` 四类操作。
- 保留来源 ID、质量、定位、摘录、哈希、OCR/截断警告、主体修订和复核决定。
- 专利只生成候选分段与文本定位；用户必须显式选择并确认当前修订的独立权利要求。`manualLocations` 只有在定位对应当前 `claimRevision`、`materialRevision`，且 `confirmation.status === 'confirmed'`、`confirmation.subjectRevision === claimRevision` 时才作为人工定位采用。未定位不等于未具备技术特征。
- 商标仅比较明示规范化文字、商品描述和同类别同分类版本交集；图样内容、近似与混淆不由引擎判断。
- 作品按原始日期精度排列有来源主张，未知日期、无来源事件、时区缺口、冲突和最早候选歧义均保留。
- 不自动产生侵权、无效、近似、混淆、权属或其他法律结论。所有结果仅供人工复核。
- **图片真实字节以及 DOCX/PDF/ZIP 均由宿主处理。** 引擎不生成图片、不伪造尺寸或哈希、不输出伪造文档字节，也不返回虚假的发布回执。

## 1.4.0 专利期限与权利恢复边界

- `proceduralDeadlines[].status` 只接受人工输入；引擎不读取系统时钟推断 `missed`。有明确 `dueAt` 且原期限来源完整时，`missed` 形成可 `acknowledge` 的负面事实 QA；缺日期、缺来源或来源不能解析到真实冻结 SHA-256 时仍是只能修订的错误。
- 可在 `missed` 期限上记录 `restoration: { outcome, requestedAt, requestDueAt?, outcomeAt?, sourceRefs, receiptReference?, note? }`，其中 `outcome` 为 `pending | granted | rejected`。日期复用 `IpEvidenceDate` 精度/时区解析，来源复用 `PatentSourceLocator` 和本核查的冻结来源注册表，不创建第二套检查点。
- `requestDueAt` 是人工提供的可选边界，引擎不推定两个月或其他法定期限。`requestedAt` 必须可排序，`granted` 还必须有可排序的 `outcomeAt`；缺失/无效日期、确定性的日期倒置、无来源、无效冻结来源、以及非 `missed` 期限携带恢复配置均失败关闭。
- 未申请、`pending`、`rejected` 都可保留记录并生成明确标记的 draft，但 final 始终有 `RESTORATION_NOT_GRANTED:<deadlineId>` 阻断。`granted` 只有在日期与冻结来源完整、且当前内容 revision/fingerprint 的 `RESTORATION_GRANTED` QA 经人工 `acknowledge` 后才解除该恢复阻断。
- 恢复记录不把原 `missed` 期限改报为 `completed`，不自动关闭原期限或其他期限，也不推断官方受理、可专利性、有效性、侵权或其他实体/程序结果。其他期限仍按各自人工状态或精确答复送达回执处理。
- 恢复字段属于完整 procedure/source 输入。任何实质变化都必须经既有 `revise` 开启新内容修订并产生新的 `sourceFingerprint`、事项 QA fingerprint 和 `responseFingerprint`；旧复核不能沿用，旧送达回执只保留在历史中，不能为新恢复内容作证。

## 目录

- `engine.ts`：QuickJS 同步入口，安装 `globalThis.run(input, checkpoint)`。
- `api.ts`：调用、检查点、报告和文档模型类型。
- `src/engine/`：从原 IP 功能复制的纯 TypeScript 引擎及独立单元测试，仅使用相对导入。
- `pack-contract.ts`、`role-pack-contract.ts`：宿主 `1.0.0` 契约的结构镜像，避免运行时或编译时导入应用源码。
- `manifest.ts`：强类型 `ProfessionalPackBundleManifest` 工厂。
- `workspace.ts`：声明式来源、专利、商标、作品、结果、复核、人工定位、成果视图和操作。
- `executions.ts`：通用材料冻结、图样元数据、纯计算、文档模型、真实文档渲染、归档和发布执行链。
- `role-pack.ts`：来源约束提示、三工作流、模式、工具引用、检查和评测。
- `runtime/engine.js`、`manifest.json`：构建产物；`manifest.files` 记录真实字节数与 SHA-256。
- `docs/host-contract.md`：主代理实现宿主适配器时的逐步输入/输出约定。
- `tests/`：引擎协议、修订复核、manifest 与真实 QuickJS 构建产物测试。

## 独立命令

在本目录执行（依赖安装后可完全独立运行；在现有仓库也可直接复用其父级 `node_modules`）：

```bash
npm run typecheck
npm test
npm run build
npm run test:artifact
# 或依次执行全部检查
npm run check
```

`npm run build` 只用 esbuild 打包本目录 `engine.ts`，再执行本目录 `manifest.ts` 工厂。它不会解析 QuickJS 中的模块导入，因为交付的 `runtime/engine.js` 已是单个 IIFE。构建会重算 `manifest.files`，因此修改 README、宿主契约或引擎后必须重新构建，不能手工填写哈希。

## 引擎协议

宿主 QuickJS API 1.0.0 实际调用形式是：

```ts
globalThis.run(input, checkpoint?)
```

`operation` 位于 `input` 内，而不是第三个参数。返回值符合 `PackEngineOutput`：

```ts
{
  output: {
    schemaVersion: 1,
    kind: 'patent' | 'trademark' | 'work',
    revision: number,
    operation: 'run' | 'revise' | 'review' | 'deliver',
    input: unknown,
    result: unknown,
    qa: unknown,
    sources: unknown[],
    report: { format: 'markdown', content: string },
    disclaimer: string,
    documentModel?: unknown
  },
  checkpoint: {
    schemaVersion: 1,
    packId: 'ip-cn',
    kind: 'patent' | 'trademark' | 'work',
    revision: number,
    input: unknown,
    claimRowDecisions?: Record<string, unknown>
  },
  warnings: string[]
}
```

### run

```json
{
  "schemaVersion": 1,
  "kind": "patent",
  "operation": "run",
  "input": {
    "patentId": "CN-1",
    "claims": [],
    "materials": [],
    "normalization": "none"
  }
}
```

真实调用前，`host.material.freeze` 和 `host.image.metadata` 必须已完成来源充实；空数组示例只说明协议，不代表可形成有效对照结果。`run` 创建 revision 1，拒绝传入旧 checkpoint，防止误覆盖 lineage。

### revise

`revise` 接收 `expectedRevision` 和**完整下一版结构化 input**。相同实体 ID 的内容变化由引擎递增主体 revision 并撤销旧确认；调用者必须在下一快照中填入计算后的 revision。未变化实体不得伪造递增。专利 `patentId`、商标两侧 ID 和作品 `options.workId` 不得通过 revise 偷换。

- 修改权利要求后，新的 `confirmation.subjectRevision` 必须等于新 claim revision。
- 修改对照材料后，material revision 必须递增；旧人工定位会因修订不匹配而失效并进入 QA，不会被静默沿用。
- 新人工定位必须确认计算后的当前 claim/material revision。
- 每次 revise 增加 lineage revision，旧 checkpoint 不变，自动定位行决定重置，需重新复核。

### review

`review` 只应用人工决定，不接收下一版证据文本，因此不能借复核修改来源内容。决定可写入：

- `decisions.patentClaims[claimId]`
- `decisions.claimRows[rowId]`
- `decisions.trademarkSigns.left/right`
- `decisions.evidenceEvents[eventId]`

每项决定必须显式携带与当前主体一致的 `subjectRevision`。复核人、复核时间只使用输入中显式提供的值，引擎不读取时钟、不虚构人员或时间。每次 review 增加 lineage revision，主体内容 revision 不变。

### deliver

`deliver` 校验 `expectedRevision`，从 checkpoint 重新计算结果、QA 和报告，输出 `documentModel`。模型包含：

- 可序列化的核查 JSON 模型与 Markdown 文本；
- DOCX/PDF 的 `renderer: 'host-required'` 请求，**没有** `bytes`、`size` 或 `sha256` 占位值；
- 商标真实图片的 `imageSourceIds`，由宿主从冻结材料解析实际字节；
- 归档包含项和 `immutable-new-generation` 发布要求；
- `externalSubmission: false`，不自动向行政机关、法院或第三方发送。

## 声明式 workspace 与 executions

workspace 有八个视图：`sources`、`patent`、`trademark`、`work`、`results`、`review`、`manual-locations`、`artifacts`。操作覆盖三工作流启动、当前版本修订、人工复核、人工定位修订和经确认交付。

`run`/`revise` 执行链：

1. `host.material.freeze` 冻结真实文件；
2. `host.image.metadata` 从真实 PNG/JPEG 计算图样元数据并充实 `engineRequest`；
3. QuickJS `engine` 做无 I/O 纯计算、QA 和 Markdown 报告。

`deliver` 执行链：纯文档模型 → 人工复核 → `host.document.render` → `host.archive.create` → `host.output.publish`。具体数据形状见 `docs/host-contract.md`。

能力声明不是权限授予。宿主必须注册这些能力、按授权执行并校验返回值。`publisherId` 是清单契约字段，不等于本源码目录已经签名；正式发布仍需主代理完成打包、摘要和 Ed25519 签名流程。

## 测试范围

- 复制引擎的专利、商标、作品日期和 QA/报告单元测试；
- 三工作流引擎调用、完整快照修订、陈旧确认拒绝、人工定位、人工复核和交付模型测试；
- manifest 视图/能力引用、真实文件大小和 SHA-256、无应用 src 导入检查；
- 使用 `quickjs-emscripten` 直接执行构建后的 `runtime/engine.js`，验证同步调用和 checkpoint 续算。

本包不包含宿主 DOCX/PDF 渲染器或发布器实现，也不伪造这些集成测试。主代理应按宿主契约整合后另做真实文件端到端验证。
