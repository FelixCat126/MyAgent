# 通用基座与职业能力订阅架构

## 产品关系

MyAgent 安装包只包含通用 Agent、基础角色和职业包宿主：

- `base`：通用对话、文档、研究、任务与自动化能力，始终可用。
- `researcher` / `code-reviewer`：基础版包含的声明式角色，无额外订阅。
- `lawyer-cn`、`finance-cn`、`ip-cn`、`tax-cn`、`bid-cn`、`construction-cost-cn`、`hr-payroll-cn`、`insurance-claims-cn`、`compliance-cn` 及后续职业包：独立源码、独立签名发布、独立订阅、独立启停和独立更新，不随 MyAgent 安装包分发。
- 配置页负责目录、订阅、下载安装、版本和是否可选；实际使用哪个职业包由用户在当前对话中选择。安装、激活或续期都不会自动修改会话的 `rolePackIds`。

职业包的新工作必须来自已验证的签名版本库。旧版注册表、会话、角色选择、任务、复核状态和成果文件保留，但旧 Manifest 注册不会作为隐藏的内置职业包后备。

## 两种授权模式

### community（默认）

保留个人开发和本地使用方式。授权检查不排除职业包，但职业包仍必须从兼容门户下载、验签并安装；社区模式不等于把职业包重新内置到应用中。

### subscription

只有设置 `MYAGENT_ENTITLEMENT_MODE=subscription` 才进入订阅模式。每个职业包需要设备绑定、签名有效且状态可用的对应授权。基础能力和其他有效职业包不受单个包欠费影响。

```bash
MYAGENT_ENTITLEMENT_MODE=subscription
MYAGENT_ENTITLEMENT_PUBLIC_KEY=/path/to/license-public-key.pem
# 或 MYAGENT_ENTITLEMENT_PUBLIC_KEY_PATH=/path/to/license-public-key.pem
MYAGENT_ENTITLEMENT_KEY_ID=myagent-license-2026
MYAGENT_ENTITLEMENT_SERVICE_URL=https://license.example.com
MYAGENT_ENTITLEMENT_ACTIVATION_TOKEN=<server-issued-token>

# 职业包发布验签使用另一套密钥，不与许可证签名密钥混用。
MYAGENT_PACK_PUBLIC_KEY=/path/to/pack-public-key.pem
# 或 MYAGENT_PACK_PUBLIC_KEY_PATH=/path/to/pack-public-key.pem
MYAGENT_PACK_KEY_ID=myagent-pack-2026
MYAGENT_PACK_DOWNLOAD_HOSTS=license.example.com,cdn.example.com
```

私钥、支付密钥和激活令牌不得写入应用包、职业包、日志或诊断支持包。客户端只保存公钥和必要的本地授权状态。

## 许可证与动态职业包身份

许可证包含产品、客户、设备、许可证 ID、nonce、完整 `entitlements[]`、计划、生效/到期时间、离线宽限期、能力列表、服务器时间、keyId 和 Ed25519 签名。

- 激活与在线刷新必须返回完整授权集合，不能用单包响应覆盖或删除其他包。
- 合法动态 `packId` 由目录或已安装签名版本注册，再参与授权判定；未知动态包默认锁定。
- 旧律师许可证中的 `legal.*` 能力继续映射到 `lawyer-cn`。
- 客户端验签不能代替服务端的订单、付费和下载票据访问控制。

## 执行边界

生产 preload 只暴露通用 `professionalPack*` API。主进程在以下边界强制检查，而不是依赖界面禁用：

- 目录状态、安装、更新、权限确认、回滚和固定版本。
- 活动签名版本读取、来源文件授权、任务创建、恢复和复核。
- 每个 capability 的 packId、releaseDigest、capabilityId、权限、路径、主机和订阅状态。
- QuickJS 纯计算与宿主副作用分离；职业包不能直接访问 Node、文件系统、凭证或网络。

旧 `legalPro:*`、`legalIntake*`、`financeReconciliation*`、`ipReview*` 等类型只在部分历史数据和测试类型中保留兼容，不代表生产 preload 仍提供这些专用通道。

## 到期、缺包与恢复

- `missing`：未激活，不能安装、选择或执行该职业包的新专业工作。
- `active` / `expiring-soon`：授权有效或即将到期。
- `grace`：在许可证允许的离线宽限期内继续。
- `expired` / `revoked`：停止该包的新专业工作；本机版本和历史成果保留。
- `invalid` / `unavailable`：签名、设备、配置或服务异常时默认拒绝新专业工作。
- 运行中任务固定创建时的 `packId + version + releaseDigest + checkpointVersion`。欠费进入可恢复等待状态，续费后按原检查点继续。
- 缺少原职业包或兼容版本时，任务保留 origin 和已有成果，明确等待安装，不静默降级为通用回答。

历史会话、案件材料、角色选择、知识库、模型配置和已生成文件不会因清理许可证、欠费、升级或打包而被删除。

## 在线服务合同

`src/features/entitlement/client.ts` 定义：

- `POST /v1/licenses/activate`：激活码、设备 ID、产品；返回签名许可证和可选门户。
- `POST /v1/licenses/refresh`：许可证 ID、设备 ID、产品；返回完整更新许可证。
- `GET /v1/packs/catalog?hostVersion=...&hostApi=...`：公开职业包目录和兼容版本。
- `POST /v1/packs/download-ticket`：packId、releaseId、licenseId、deviceId；服务端验证订阅后签发限时下载票据。

请求不包含案件、当事人、证据、会话正文或模型配置。许可证和票据 JSON 响应限制 64 KB；含完整签名 Manifest 的职业目录单独限制 8 MB、最多 64 个条目。下载使用独立流式大小和 SHA-256 校验。门户和下载地址必须是 HTTPS，下载主机使用精确白名单，禁止重定向。

## 独立分发与自动升级

完整格式、构建和更新策略见 [PROFESSIONAL_PACK_DISTRIBUTION.md](./PROFESSIONAL_PACK_DISTRIBUTION.md)。

职业包更新不等于应用自身更新：本架构不加入应用 `autoUpdater`，也不改变当前不做 Apple Developer ID 签名或公证的决定。

## 尚未接入的商业系统

当前代码和 `release-packs/` 只提供可替换接口、签名测试包和本地验收，不是正式门户发布，也不代表能够真实收款。真实订单、支付、退款、续期、webhook、发票、税务和账户体系仍需由后续官方后端实现。

## 验收

- `npx tsc --noEmit --pretty false && npx vitest run --maxWorkers=4`：应用类型检查和全量回归。
- `npm --prefix professional-packages/<packId> run check`：九款职业包各自执行独立类型、源码、确定性构建和构建后 QuickJS 验证；每包使用自己的 lockfile。
- `npm run tour:professional-packs`：本地签名门户、独立安装、真实任务、成果和更新策略的安装包验收。
- `npm run smoke:release`：通用基础版发布冒烟。
