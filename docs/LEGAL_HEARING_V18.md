# 律师包 v1.8：开庭策略与双方代理词

## 使用路径

在案件首页完成材料受理或修订后，点击“开庭准备”。系统基于当前修订生成独立 `legal-hearing` 持久任务，成果直接进入现有“成果”页，不增加配置窗口。

输出五份内部工作文件：

1. `开庭策略.docx`
2. `原告代理词（工作稿）.docx`
3. `被告代理词（工作稿）.docx`
4. `开庭准备（阅读版）.pdf`
5. `开庭准备来源与QA.json`

民商事使用“代理词/庭审答辩意见”，不使用刑事“辩护人、辩护律师、刑事辩护词”等称谓。

## 中性开庭计划

`src/features/legalHearing` 通过确定性规则生成中性计划，再派生原告与被告代理稿：

- 双方最强观点与证明责任；
- 证据顺序、证明目的和质证要点；
- 反证回应、法官可能追问与应答边界；
- 补材事项、备位意见和金额情景。

未知事实只写“现有材料未显示/待核实”。未复核材料、OCR、复印件和矛盾不写成法院已查明事实。非官方或未核验法条只进入待核验附录，类案只用于类推或区分，不作为本案证据。金额情景不冒充法院支持金额。

## 版本与交付边界

- 开庭任务只接受已完成 `legal-intake` / `legal-intake-revision`。
- 启动、导出前和完成前重新校验 `sourceFingerprint`，拒绝旧分析配新材料。
- 使用独立 staging 与排他发布；失败只清理本次临时文件，旧成果不覆盖。
- 原告与被告由同一中性计划派生，不增加委托方配置，避免站错立场。
- 输出仅供承办律师内部复核，不冒充律师签发出庭定稿，不自动处分请求、承认、撤回或调解权利。

`legalDelivery` 将匹配的开庭成果放入 `05-开庭准备/`。交付幂等键和 manifest 记录 `hearingTaskId`：先打包、后完成开庭准备，再次打包会生成新 generation，不复用不含开庭稿的旧 ZIP。旧受理修订的开庭成果不会显示为当前版本。

## 验证

```bash
npx vitest run \
  src/features/legalHearing/legalHearing.test.ts \
  electron/ipc/legalHearing.test.ts \
  electron/ipc/legalDelivery.test.ts \
  src/features/matters/homeSelectors.test.ts

npm run tour:legal-delivery
```

真实安装包 tour 覆盖：材料受理、修订 v2、先交付、开庭准备、双方代理词角色检查、再次交付及 ZIP 中的开庭成果关联。
