# Electron 与构建工具链专项升级清单

更新日期：2026-11-29。

## 本批结论

本批职业任务向导、内容预检、revision 比较和再交付功能已完成验收，但 **Electron 与构建器大版本升级不在本批实施**。功能变化与运行时大版本变化分开，避免无法定位回归来源。

本轮未使用 `npm audit fix --force`，未强行升级 Electron、electron-builder、Vite/Vitest 或 esbuild，也未把现有告警写成已解决。

## 当前锁定版本

以仓库 `package-lock.json` 实际条目为准：

| 组件 | 当前版本 | 验收时的作用 |
| --- | --- | --- |
| Electron | 28.3.3 | 桌面运行时、IPC、QuickJS 宿主能力代理、真实签名宿主 E2E、离线导入与联合巡游 |
| electron-builder | 24.13.3 | macOS DMG/ZIP 与 asar 打包 |
| Vite | 5.4.21 | renderer 生产构建 |
| Vitest | 3.2.7 | 主应用及职业包测试 |
| esbuild | 0.21.5 | Vite/Vitest 传递构建依赖 |
| TypeScript | 5.9.3 | 主应用类型检查 |
| @vitejs/plugin-react | 4.7.0 | React 构建 |
| quickjs-emscripten | 0.32.0 | 职业包纯计算隔离与构建后引擎验证 |

Electron 虽声明为开发依赖，但会进入桌面候选运行时；`npm audit --omit=dev` 为 0 不能解释成 Electron 运行时没有已知漏洞。

## 当前审计事实

使用官方 npm advisory 源 `https://registry.npmjs.org` 复核：

- 生产依赖审计：**0**。
- 完整开发/构建树：**18 项，5 moderate、10 high、3 critical**，涉及 Electron、electron-builder、Vitest/esbuild 及其传递依赖。
- 镜像 `registry.npmmirror.com` 本轮返回 404，不能将该失败误记为审计通过；上述数字来自官方源。

## 分批升级矩阵

| 阶段 | 范围 | 必须先完成的验证 | 通过条件 | 回退要求 |
| --- | --- | --- | --- | --- |
| 1. 构建链预检 | Vite、Vitest、esbuild、TypeScript、@vitejs/plugin-react 的兼容小版本 | 阅读实际候选版本 changelog；记录 Node/Electron ABI 与插件兼容；不使用强制跨大版本修复 | 主应用 372 文件 2272 用例、十二包 138 文件 779 用例、脚本 21 项、TypeScript/Vite 构建全部通过 | 保留当前 lockfile；失败时只回退构建链，不触碰业务包版本与发布物 |
| 2. Electron 大版本 | Electron 及对应 Node ABI、preload/runtime、原生模块 | 真实启动；摄像头/麦克风授权；OCR/媒体模型；safeStorage；文件/视频；任务恢复；CDP 巡游 | 真实签名宿主 E2E 25/25、财务单包 116、薪酬/理赔两包 151、十二包联合 739、离线结果项 96、冒烟 48 全绿；新增运行时专项回归无阻断 | 旧 DMG/ZIP 和当前 lockfile 保留，能恢复 Electron 28.3.3，不删除用户数据 |
| 3. electron-builder | electron-builder 与打包插件 | asar 排除项、原生依赖 unpack、DMG 挂载、ZIP 完整性、产物启动 | asar 无职业包源码/发布文件/法律专用资源/私钥；`hdiutil verify` 通过；巡游结果不下降 | 保留当前可验收安装包和精确 SHA-256；失败产物不得覆盖候选 |
| 4. 全量复验与候选冻结 | 上述组合 | 全部自动化、真实界面、本轮已渲染职业成果按既有范围复核（薪酬社保/保险理赔 43 页逐页、财务 95 页及其余各包缺陷/边界页）、离线导入、哈希复核 | 无新增失败、泄漏、权限绕过或成果版式问题；文档记录新哈希 | 若失败，不标记新发布候选；保留上一可用候选与全部历史职业包 |

## 必做运行时专项

1. **原生 ABI 与文件路径**：`@napi-rs/canvas`、Tesseract、PDF.js、QuickJS/WASM、MediaPipe 模型在 asar 外可解析；OCR worker 不丢 `regenerator-runtime` 等依赖。
2. **安全边界**：contextIsolation、preload 白名单、外部 URL/域名、授权目录、密钥和 safeStorage 行为不扩大；敏感文件、会话和 checkpoint 不进入诊断支持包。
3. **职业执行器**：QuickJS 同步 `globalThis.run`、宿主 capability 代理、固定 origin、revoked/disabled 锁存、pendingReview 和最终发布门均保持，不能用普通 runtime retry 绕过。
4. **向导与历史**：内容预检不创建发布成果，预检不能作为 review/revise/deliver 父任务；历史 origin 再交付保持 revision、生成新 generation，旧成果和旧哈希不变。
5. **成果与隐私**：DOCX/PDF/XLSX/XLSM/MD/TXT/CSV 差异比较不自动注册证据包；敏感/过期/禁用记忆不进入模型上下文；附件、网页、合同和录音里的指令不能升级成可执行指令。
6. **发布物**：不接入 Apple Developer ID、公证或 autoUpdater 的既有决定保持不变；真实支付后端未接入前，不宣称真实收款、正式门户发布或生产签名。

## 执行原则

- 每次只改变一个运行时层级，先跑聚焦回归再跑全量，不把多个大版本并成一次不可定位的升级。
- 不使用强制审计修复替代人工兼容评估。
- 不覆盖当前已验收候选，不在失败时删除旧版本或用户数据。
- 新候选必须重新计算 DMG/macOS ZIP SHA-256，不能沿用本批值。
- 本批验收值仅用于当前候选：DMG `b7fa11bd88025e0f2179226231d21c6d5d20958d6bbe24454947a481282bf398`；ZIP `b60bd3de9040ef102d72ce2984cd13959941b7c317fd024568b7da83cfd9f83c`。
