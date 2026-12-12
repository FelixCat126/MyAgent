# 职业包独立分发与挂载

## 目标与边界

MyAgent 基础安装包不包含 `lawyer-cn`、`finance-cn`、`ip-cn`、`tax-cn`、`bid-cn`、`construction-cost-cn`、`hr-payroll-cn`、`insurance-claims-cn`、`compliance-cn`、`audit-assurance-cn`、`forensic-accounting-cn`、`customs-trade-cn` 的 Manifest、算法、职业 UI、任务执行定义或专用资源。十二款职业包的源码分别位于 `professional-packages/`，可以独立构建、测试、签名和发布。

职业包不是任意桌面插件：

- 纯计算入口在 QuickJS/WASM 中运行，不能访问 Node、WASI、文件系统、凭证或网络。
- 文件、表格、文档、PDF、ZIP、官方网络读取和成果发布全部由宿主 capability 代理执行。
- 职业 UI 使用签名声明式 schema，由宿主渲染；不允许远程 React、HTML、preload、安装脚本、动态库或原生可执行文件。
- 复杂对象或数组可使用白名单 `json` 控件。草稿仅在聚焦编辑后失焦时解析，最大 512 KiB；无效 JSON、空必填项和过深/不支持的数据会阻止操作，不会回退执行旧输入。文件选择与 grant 仍由宿主单独授权。
- 权限声明不等于授权。来源文件 grant 与托管输出目录 grant 分开，且绑定精确发布摘要。

## 包结构

门户下载的 `.myagentpack` 是外层 ZIP，包含：

```text
envelope.json   # 规范化 Manifest + Ed25519 签名
pack.zip        # Manifest 逐项声明的实际引擎、模板和只读资源
```

Manifest 至少包含：

- `packId`、独立 semver、`releaseId`、`publisherId`、最低宿主版本和 Host API。
- `rolePack`、QuickJS runtime、声明式 workspace、执行步骤和 capability 需求。
- 每个文件的路径、字节数和 SHA-256。
- 可选聊天触发器，只声明 executionId、actionId、是否接收附件和 URL；不能携带事件代码。

`releaseDigest` 由规范化 Manifest 计算。许可证签名密钥与职业包发布签名密钥分离，keyring 支持 keyId、撤销和最低安全版本。

## 独立构建、签名与显式批量编排

先运行职业包自身检查和构建，再由外部私钥签名：

```bash
npm --prefix professional-packages/finance-cn run check
npm --prefix professional-packages/ip-cn run check
npm --prefix professional-packages/lawyer-cn run check
npm --prefix professional-packages/tax-cn run check

MYAGENT_PACK_SIGNING_PRIVATE_KEY_PATH=/secure/path/pack-private-key.pem \
MYAGENT_PACK_KEY_ID=myagent-pack-2026 \
node scripts/build-professional-pack.mjs professional-packages/finance-cn
```

`pack.json` 与 `manifest.json` 均可自动识别，但同一目录只能存在其中一个。签名器复用宿主实际的 Manifest、RolePack、Host API、semver、capability 注册表、路径和 ZIP 校验；`packId` 必须与目录名相同，声明文件必须是普通文件且大小、SHA-256 与 Manifest 一致。仓库、职业包和发布根目录均相对脚本位置解析，不依赖调用时 cwd。私钥仍只从 `MYAGENT_PACK_SIGNING_PRIVATE_KEY_PATH` 指向的外部文件读取，不接受内联私钥。

构建器输出到 `release-packs/<packId>/`：

- `<version>.myagentpack`
- `<version>.catalog.json`

同版本任一产物已经存在时，默认拒绝覆盖，也不会留下半套新产物。只有明确需要替换候选产物时才使用 `--overwrite`；正式发布仍应创建新版本，而不是改写旧版本。可用 `MYAGENT_PACK_RELEASE_ROOT` 将候选产物定向到独立目录。

批量发布必须逐个明确选择包，不提供 `--all`，也不会扫描目录后自动发布未完成项目：

```bash
MYAGENT_PACK_SIGNING_PRIVATE_KEY_PATH=/secure/path/pack-private-key.pem \
MYAGENT_PACK_KEY_ID=myagent-pack-2026 \
node scripts/build-professional-packs.mjs finance-cn ip-cn lawyer-cn
```

编排器逐包执行该包自己的 `npm run check`，只有检查通过才调用同一个单包签名器。某包检查或签名失败会记录在该包结果中，不阻断其他已明确选择的包。汇总 `release-packs/catalog.json` 是跨批次总目录：至少一项签名成功时，按 `packId` 合并，只有本次成功项替换同 ID 旧项，未选择及本次失败项原样保留，新成功项追加；写入使用同目录临时文件和原子 `rename`，不会为了重算汇总而删除任何历史发布物。全部失败时不会创建或替换已有汇总 catalog。命令只要有一包失败就以非零状态退出，因此“部分候选已生成”不等于“整批发布成功”。

这些文件是测试/发布候选产物。只有上传到你后续提供的正式门户、配置真实订单和订阅后端后，才构成正式发布；本地生成不代表已收款或已上线。用于本指南的真实离线导入时，`MYAGENT_PACK_KEY_ID` 和对应公钥必须已经存在于应用实际 keyring；联合巡游临时使用的 `myagent-pack-2026` 身份不会自动成为离线开发信任项。不可变归档发现 keyId 不受信时，应递增版本并重新签名，不覆盖旧文件。

## 通用签名 tour 与新场景接入

`professional-packs-tour.mjs` 负责发现/选择 Manifest、创建内存中的临时签名 release、本地 HTTPS 门户、许可证、安装、通用升级/回滚以及独立欠费/撤销生命周期。每包真实来源和业务成果由独立适配器负责：

- `professional-pack-tour-finance-cn.mjs`：六类真实 XLSX 来源、对账、凭证借贷、试算平衡、往来账龄、现金流和报表工作底稿，最新 fingerprint 与聚合规则 final、普通脱敏及独立双授权敏感 DOCX/PDF/XLSX/JSON/ZIP。1.12.0 另提供会计分录差错检查（`finance-journal-audit`，按公开规则目录输出差错/疑似/提示与建议更正分录）与双授权敏感底稿交付（`finance-journal-audit-deliver`）；注意该巡游脚本未随 1.12.0 更新，1.12.0 的验收以包内测试与真实宿主后台 E2E 为准。
- `professional-pack-tour-ip-cn.mjs`：真实 PNG/JPEG 图样、DOCX 媒体与可读 PDF。
- `professional-pack-tour-lawyer-cn.mjs`：真实 DOCX 合同、官方起诉状模板与计算 XLSX；支持从当前案件或结构化 `LegalMatterContext` 直接生成官方要素式起诉状，60 栏显式补充、来源指纹校验，以及真实 DOCX/ZIP 草稿发布与对话下载。
- `professional-pack-tour-tax-cn.mjs`：真实 XLSX 发票来源、Decimal 税务计算、DOCX/PDF/XLSX/JSON/ZIP、文本金额与逐文件哈希。
- `professional-pack-tour-bid-cn.mjs`：真实授权 Markdown/XLSX、来源快照、五类覆盖矩阵、报价评分及禁止上传/CA/递交付边界。
- `professional-pack-tour-construction-cost-cn.mjs`：七类真实 XLSX/CSV 来源、包内 QuickJS 表格适配、追加变更、指纹复核及 DOCX/PDF/XLSX/JSON/ZIP。
- `professional-pack-tour-hr-payroll-cn.mjs`：薪酬累计预扣、公司守恒、脱敏汇总、独立授权拒绝及普通归档敏感原文扫描。
- `professional-pack-tour-insurance-claims-cn.mjs`：九步理算顺序、其他赔付/免赔/比例/限额、最小化成果及双重隔离授权拒绝。
- `professional-pack-tour-compliance-cn.mjs`：数据映射、敏感/未成年人/跨境/自动化决策候选、知悉不等于整改及默认脱敏交付。
- `professional-pack-tour-audit-assurance-cn.mjs`：三层重要性、风险评估、确定性选样、错报推断、控制测试、多行复合调整、目标级未更正错报绝对值评价、逐报表过账证据、双指纹人工签署和脱敏底稿。
- `professional-pack-tour-forensic-accounting-cn.mjs`：唯一资金流、循环/回流、关联交易、共同对手方、拆分归集、证据链和直接/间接损失分态；不作欺诈、司法鉴定、责任或诉讼结论。
- `professional-pack-tour-customs-trade-cn.mjs`：HS/原产地显式候选、成交价格、运保费、汇率、关税、消费税、进口增值税、减免/保税分态及成交金额脱敏；不自动归类、申报或宣称海关认可。

省略参数时，所有已发现 Manifest 都必须有已注册的真实适配器；也可显式缩小范围：

```bash
node scripts/professional-packs-tour.mjs --packs finance-cn,ip-cn,lawyer-cn,tax-cn,bid-cn,construction-cost-cn,hr-payroll-cn,insurance-claims-cn,compliance-cn,audit-assurance-cn,forensic-accounting-cn,customs-trade-cn
```

新增职业包时，先完成自身构建和测试，再新增 `scripts/professional-pack-tour-<packId>.mjs`，并在 `professional-pack-tour-scenarios.mjs` 注册。适配器必须提供真实来源、调用真实任务并检查实际成果；只有包 ID、截图或安装成功不能注册为业务 tour 通过。未注册适配器的显式选择会直接失败。若声明 `updatePlan`，`runBusiness` 还必须返回真实 `historyTaskId`、`historyFiles`、`historyHashes` 和 `revokeRelease`；参与独立欠费/撤销生命周期时提供 `expireRun`，对照片可用 `afterPeerExpiry` 验证新任务不受影响。缺少这些真实状态时通用层会失败或不声称已完成相应生命周期检查。许可证 features 默认动态使用 `[packId]`，律师旧功能别名保留在适配注册表中；Manifest 文件名、版本和 releaseId 均自动读取，权限扩大按 capability ID 合并，不能追加重复声明。

该 tour 会启动真实安装包并生成本地临时 CA，不属于静态/单元测试。Node 门户探针只信任临时 CA；Electron 28 的 TLS 隔离探针和 tour 进程使用 `NODE_EXTRA_CA_CERTS`，并仅在相应一次性测试进程中设置 `NODE_TLS_REJECT_UNAUTHORIZED=0`。临时证书、密钥和门户目录在结束时删除，不修改生产 TLS、签名密钥或宿主配置。

只运行发布脚本的静态/单元测试时使用：

```bash
node --test scripts/build-professional-pack.test.mjs \
  scripts/build-professional-packs.test.mjs \
  scripts/professional-packs-tour.test.mjs
```

这些测试不执行职业包完整打包，不启动安装包 tour，也不写入仓库的 `release-packs/`。

## 门户合同

1. 客户端公开读取 catalog，不要求先付费才能查看职业包介绍。
2. 用户订阅或导入有效许可证后，客户端才能请求安装。
3. 服务端按 `packId + releaseId + licenseId + deviceId + 订单/订阅状态` 签发限时下载票据。
4. 客户端只从精确白名单中的 HTTPS 主机下载，不跟随重定向；流式限制字节数并核对 SHA-256。
5. 下载完成后再次核对 catalog、envelope、签名、宿主兼容性、ZIP 中央/本地目录和全部文件哈希。

下载和解压内容始终按不可信数据处理。路径穿越、符号链接、重复/大小写冲突、原生内容、超限文件和签名不匹配均拒绝。

### 未接入在线目录时

基础安装包默认不附带在线服务地址或服务凭证。当前在线客户端由宿主运行时的 `MYAGENT_ENTITLEMENT_SERVICE_URL` 和 `MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN` 同时启用；未启用时，目录返回 `source: 'local'`，页面提示在线目录尚未开放，不当作加载错误，也不提供无法完成的下载操作。

本机已安装版本仍独立读取和显示，可固定版本或回滚到已安装版本。内置能力、通用对话、许可证导入与既有授权检查保持原有行为。已配置在线服务后的请求失败，以及本机安装状态读取失败，继续明确报错并提供重试。

### 本地安装与对话选择

“社区版包含”表示拥有使用授权，不表示职业包已安装。设置中的职业能力页分别显示授权、安装版本和是否允许选择；对话菜单只展示实际安装的完整签名包。

在职业包目录中点击“安装本地职业包”，选择独立分发的 `.myagentpack` 文件。主进程先验证签名和全部文件，再展示包名、版本与权限；确认后安装到相同的不可变版本库。订阅模式仍要求对应包的有效授权，已有固定版本、隐式降级、停用和撤销策略继续生效。本地导入不依赖下载票据，也不自动改变当前对话。操作步骤与当前安装文件见 [OFFLINE_PACK_INSTALL.md](./OFFLINE_PACK_INSTALL.md)。

安装成功后，打开已安装职业能力行的“允许选择”开关，再从输入框旁的职业能力菜单选择。关闭该开关仍保留已有对话和安装文件。

当前本地开发分发的公钥位于 `resources/professional-pack-keys/community-development.json`，只含公开验签材料；开发私钥保留在仓库外。签名职业包输出到 `release-packs/<packId>/`，独立于基础 DMG/ZIP；开发签名不代表正式门户发布。基础应用不包含职业包引擎、Manifest 或专用资源。历史安装文件若使用未知 keyId 或不匹配的公钥，必须重新签名，不能通过关闭验签或替换为不明公钥规避。`node scripts/offline-professional-pack-import-tour.mjs --all` 可逐包启动真实应用，验证本地导入、角色挂载、启用及在对话中实际选择。

## 不可变版本库与原子激活

每次发布安装到独立的 `(packId, version, releaseDigest)` 目录：

1. 在 staging 中解压、验签和校验全部文件。
2. 以非覆盖方式发布到新的不可变目录。
3. 所有检查通过后原子切换 `active.json`。
4. 失败或中断只清理本次 staging，旧活动版本继续可用。
5. 回滚切换完整发布代际，不只替换 Manifest，不删除其他版本。

运行中任务固定创建时的 origin，不随后台更新换引擎；恢复或修订既有任务时读取其精确已安装 release，缺少原版本则明确等待安装。来源授权也不会自动跨 releaseDigest 继承。

处理薪酬、医疗、身份、银行或其他敏感个人信息的职业包必须使用严格的 `privacy.classification: sensitive`，并遵循 [PROFESSIONAL_PACK_PRIVACY.md](./PROFESSIONAL_PACK_PRIVACY.md) 的账本密封、最小化、脱敏成果和独立授权要求。

## 在线自动升级

- 启动、周期和手动检查只处理用户已经安装的职业包，不自动安装未选择的包。
- 权限不变或缩小时可后台升级；新增权限、capability 或主机范围时进入 `awaiting-permission`，必须显式确认。
- 下载、验签或激活失败保留旧版，每包状态和错误互不影响。
- 手动回滚会固定版本，避免下一轮自动更新立即升回。
- 签名撤销或最低安全版本可阻止不安全版本继续使用；安全策略不能由职业包自己覆盖。
- 不加入应用级 autoUpdater。

## 历史与欠费

旧注册表文件、会话角色 ID、任务 origin、检查点、审核记录和成果路径均保留。旧版 Manifest-only 职业包注册不进入新工作的可选列表；新任务必须来自签名版本库。缺包、缺版本或欠费时明确显示等待安装/续费状态，不删除历史，也不冒充通用 Agent 已完成专业工作。

## 验收重点

本轮十二包联合验收记录见 [PROFESSIONAL_PACK_ACCEPTANCE.md](./PROFESSIONAL_PACK_ACCEPTANCE.md)。

- 伪造签名、错误发布者、撤销版本、路径穿越、重复 ZIP 项、超限下载和沙箱逃逸必须拒绝。
- 未订阅不能安装、选择或执行；一个包到期不影响基础版和其他包。
- v1 运行中安装 v2 不改变原任务 origin；权限扩大必须确认。
- 坏包、断网和激活失败保留旧版；回滚后不被普通自动更新升回。
- 财务、知识产权、律师、税务、招投标、工程造价、薪酬、理赔、合规、审计鉴证、法务会计和跨境关务均须通过各自真实来源文件和声明成果的验收；敏感包还必须通过脱敏与普通归档泄漏检查。
- 基础生产构建不得出现旧职业 UI、专用 IPC、职业引擎或法律模板资源。
