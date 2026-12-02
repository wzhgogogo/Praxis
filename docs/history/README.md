# 历史记录

- Status: Accepted
- Document revision: 1.8
- Last updated: 2026-12-02
- Source of truth for: 月度历史摘要、逐条记录索引与原文阅读入口

本目录保存按时间追加的实施和验证记录，便于追溯“当时为什么这样做、实际跑过什么”。它们不是当前能力或阶段判断的 Source of Truth。

## 按月阅读

先读所需月份摘要，再用逐条索引定位相关原文。索引日期取自记录标题，保留同日与重复记录；原始日志顺序和正文保持不变。摘要中的历史通过不代表当前实现通过，各记录的污染状态、验证模式和未覆盖项仍以原文及artifact为准。

| 月份 | 摘要 | 逐条索引 | 已记录日期范围 |
| --- | --- | --- | --- |
| 2026-12 | — | [开发与验证记录](monthly/2026-12-index.md) | 12月1日—2日 |
| 2026-11 | [11月摘要](monthly/2026-11.md) | [开发与验证记录](monthly/2026-11-index.md) | 11月1日—25日 |
| 2026-10（截至10月21日） | [10月摘要](monthly/2026-10.md) | [开发与验证记录](monthly/2026-10-index.md) | 10月1日—21日 |
| 2026-09 | [9月摘要](monthly/2026-09.md) | [开发与验证记录](monthly/2026-09-index.md) | 9月3日—30日 |
| 2026-08 | [8月摘要](monthly/2026-08.md) | [开发与验证记录](monthly/2026-08-index.md) | 8月5日—20日 |

## 原文与专题

- [2026年10月 STATUS 基线快照](monthly/2026-10-status-baseline.md)：完整保留 e90dc94 时的历史检查点，仅重定位相对链接；不是当前能力。
- 当前日志：[DEVLOG](DEVLOG.md) · [TEST-LOG](TEST-LOG.md)。
- 已滚动原文：[2026 年 8–11 月 DEVLOG](DEVLOG-2026-08-to-11.md) · [2026 年 8–11 月 TEST-LOG](TEST-LOG-2026-08-to-11.md)。
- [2026-09-24 Test/Eval Skill纸面审查](TEST-EVAL-SKILL-REVIEW-2026-09-24.md)：规程重整的覆盖/评分设计；draft / not integrated，不是运行证据。

判断当前能力、证据与下一步，始终先读 [当前状态](../STATUS.md)；判断当前设计则读 [文档索引](../INDEX.md) 所列的产品、架构、Domain 与 Accepted ADR。

## Web 阶段复核

以下八份原文仍在 `docs/reviews/`。它们已退出日常阅读路径，保留当时分支状态和验证证据。3c/3d 当前状态见 [STATUS](../STATUS.md)，阶段签收快照仍从 [文档索引](../INDEX.md#验证阶段与历史) 查阅。

- [胶囊原地30字符编辑](../reviews/WEB-INLINE-CONDITIONS-20261111.md)：用户新决定已实现，底部草稿保持，五门禁通过；原3c回放/设备门槛不变，未合main。

- [3c同步与设备反馈](../reviews/WEB-WORKSPACE-SLICE2-SYNC-20261111.md)：本地五门禁全绿、67张Fixture图；D01/D02回放匹配/覆盖待定位、R2交复核者、设备未完成，A/main1bc已同步，未合main。

- [前端第2段合入前同步](../reviews/WEB-WORKSPACE-SLICE2-MAIN-SYNC-20261030.md)：main7c83e02e/G3已合入分支，四文档正文保留、0/0行隐藏；55d70963净树五门禁1246/208、两尺寸全部验收通过，63张截图，结构化修改仍draft，工作分支交ff-only合入复核。

- [前端第2段实现与复核](../reviews/WEB-WORKSPACE-SLICE2-20261030.md)：单输入框/完整问答历史、条件、差异、批末与错误及获准的未查工作续接/独立刷新；净树五门禁1215/203、两尺寸验收通过，40张新图及21张回归图，待工作分支复核，不是Live能力。

- [SR04零API定位与合入复核](../reviews/WEB-WORKSPACE-SR04-OFFLINE-20261030.md)：两条生产解析路径各10/10，SR04目标同v26；诊断透传修复及main404a766e同步；净树五门禁1211/181和两尺寸十一项通过，21张截图，工作分支待合入复核。

- [前端第1步复核小修](../reviews/WEB-WORKSPACE-SLICE1-FOLLOWUP-20261030.md)：净树五门禁1211/181通过；单次真实10 API后SR04新增网关失败停止，四层/v26逐项/21截图；单店问答合并留下一段。

- [前端第1步复核](../reviews/WEB-WORKSPACE-SLICE1-20261030.md)：工作区/B1完整Fixture链路、两尺寸十项验收、五门禁1210/180及主要画面截图；工作分支待复核，不是Live验收。

- [前端第0步文档同步复核](../reviews/WEB-WORKSPACE-HANDOFF-DOCS-20261029.md)：来源对照、补齐范围与文档检查；第0步已复核并小修推送；后续代码状态见切片计划。

## 9–10 月独立审查与交付

- [2026-09-05全量测试审查](TEST-SUITE-REVIEW-2026-09-05.md)：2026-09-06完成的逐文件/逐测试历史快照，不是需随每次改动维护的门禁清单。

- [浏览器只读可靠性独立复核（2026-10-07）](BROWSER-READ-RELIABILITY-REVIEW-2026-10-07.md)：通用执行、来源网络规则、受控交付及三次Live的证据；代码局部通过，完整交付仍FAIL。

- [H001 可信交付独立复核（2026-10-07）](H001-QUALIFIED-DELIVERY-REVIEW-2026-10-07.md)：固定来源模型通过，完整Live交付FAIL；后续仅发现Live证明TableCheck查询建议选择，Tabelog类别扩查仍FAIL，锚点修复仅获离线验证。

- [Browser Agent 最终复核（2026-09-16）](BROWSER-AGENT-FINAL-REVIEW-2026-09-16.md)：本轮实现、真实两店比较/修订、新商户失败、独立结果复核、测试和未覆盖范围。

- [Browser Agent P0–P4 交付记录（2026-09-16）](BROWSER-AGENT-RESTAURANT-P0-P4-DELIVERY-2026-09-16.md)：本轮改动、B1–B14 实际证据、命令和未完成项；不是独立 Review 或 Live 验收。

- [2026-09-16 Browser 直接修复与有界验证](BROWSER-AGENT-VALIDATION-2026-09-16.md)：早期开发检查点；当时的失败保留，当前状态以最终复核及 STATUS 为准。

## 维护

新实施和验证继续追加到当前日志，并同步本月索引中的对应原文链接。方向、主要交付或评价结论变化时更新本月摘要；无须把每次命令、测试计数或长轨迹复制进摘要。跨月增加新月份行，结束月份保留当时结论。追查故障时读取对应记录及其实际证据，原始记录不因月度总结被删除或改写。

## 2026-12-02 文档整理记录

本轮整理从[归档索引](../superseded/README.md#2026-12-02-规范快照)、[开发记录](DEVLOG.md#docs-archive-and-consolidate-20261202)、[验证记录](TEST-LOG.md#docs-archive-and-consolidate-20261202)与[十二月逐条索引](monthly/2026-12-index.md)追溯。后续与 Slice 2 合流时，逐项保留双方在 INDEX、DEVLOG、TEST-LOG 及十二月逐条索引的新增条目。
