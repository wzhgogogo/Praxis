# Praxis 当前状态

- Status: Accepted
- Last updated: 2026-12-19
- Phase 3e-5a 已通过独立复核并正式签收，合入 `main`。远端同步至 `origin/main`，推送凭证为 [验收标签](https://github.com/wzhgogogo/Praxis/tree/checkpoint/phase-3e-5a-accepted) 与同一提交的主线记录。[集成与口径修订](history/TEST-LOG.md#phase-3e-5a-accepted-20261219)
- 5a 尚未部署。keenway.app 仍沿用 `67156c16c` 对应的 Share 与 OG 发布版本，计划 5b 完成后统一部署。
- 当前发布基线为 Keenway 分享预览用餐时间修订。沿用 [分享初版](../.eval-artifacts/local/share-og-release-20261216/release.json) 的链接、快照和数据库结构，冻结源码 `d81cdfb31`。专属 OG 图的餐厅时段只显示用餐日期与日本时间，右下角保留余位可能变化的提示。[发布记录](../.eval-artifacts/local/share-og-time-release-20261216/release.json) · [验证记录](history/TEST-LOG.md#keenway-og-dining-time-20261216)
- Phase 3e-4.1 的生产发布已归档。发布代码 `8cc21c3f9` 已合入 `main`，冻结源码为 `787c28078`。实际运行的 `KEENWAY_APP_SHA` 与上线时的 `origin/main` 见[生产发布归档](../.eval-artifacts/local/phase-3e-4-1-release-20261210/release.json)。
- 阅读入口：[文档索引](INDEX.md) · [路线图](roadmap.md) · [用户流程](product/USER-FLOWS.md)

## 交付范围

在 Phase 3c 餐厅工作区上集成 Keenway 的 Cloudflare Worker、单协调 Durable Object 和 APAC `basic` 容器，使用启用 RLS 的东京 Supabase Postgres。PILOT 支持 Google OAuth、Resend 邮箱验证码、服务端 Turnstile 核验及脱敏错误码日志。读取受账号与平台配额、来源限流约束。Browser Run 通过远端 CDP 批量采集页面观察，在导航暂停前采集原生表单凭证。[部署说明](architecture/CLOUDFLARE-DEPLOYMENT.md) · [内测账号运维](architecture/PILOT-ACCOUNTS.md)

工作区保留计划恢复、条件编辑、收藏、About 与相册、来源问答和取消读取。用户从卡片进入经服务端核验的来源，自行提交预约，返回后可选自报。[B1 合同](decisions/0049-source-bound-b1-booking-handoff.md)

结果分享使用 Migration `0014-pilot-shared-results` 新增的 RLS 表。用户可以在工作区生成整批结果的只读快照，复制链接或分享到 X 和 Reddit。持有链接的人可匿名访问 `/s/:token` 和专属 `/s/:token/og.png`，查看时不会重新查位。公开页注明核实时间，实时空位以来源为准。首页、隐私页和指南使用默认 OG 图。

## 验收证据

**2026-12-17 评测口径。** [四维评价](skills/eval/SKILL.md#product-evaluation) 区分阶段预期价值与端到端实际交付，规划和指令遵循用于追查原因。本次只更新方法，自动评分器、既有门槛与历史成绩未变。首次检索决策的三组对照尚未运行。[文档核对](history/TEST-LOG.md#product-eval-method-20261217)

### Offline / Fixture / 录制回归

结果分享版本通过默认单测 2,143 项、Chromium 609 项、G6 160 项及语义夹具 15 项。手机和桌面视觉与交互均获验收。[验收记录](history/TEST-LOG.md#keenway-share-release-20261216)

本地 `main` 合入 3d 分支后执行六项门禁。`check:worktree`（`sparse: true`）、`typecheck`、`arch:check`（禁止依赖 0）和 `build` 通过，`npm test` 2,035/2,035，`test:browser:fixture` Chromium 638/638（G2 5/5，其余 633/633）及 G6 160/160。六项退出码均为 0，测试零失败、零跳过、零取消。 [全量门禁](history/TEST-LOG.md#phase-3d-closeout-20261201)

### Live Cloud 部署与手工实测

公开 Guides 目录已上线，收录日本餐厅订位、团体亲子、无麸质与纯素三篇。首页入口、三篇攻略和公开抓取在对应发布批次通过验证。[Guides](https://keenway.app/guides) · [验收记录](history/TEST-LOG.md#japan-dining-guides-20261209)

Phase 3e-3b-2 的任务验收基线记录了约 162 秒的云端观察。本仓库 R3 的本机 Chromium 同类记录为 SEARCH 95.672 秒、EDIT 52.848 秒、REFRESH 12.057 秒，合计 160.577 秒。云端观察的逐阶段原始遥测未附在本次任务单中。[R3 分层记录](history/TEST-LOG.md#phase-3e-3b-2-r3-live-20261209)

Phase 3e-3b-3 的前端设计 Token、刷新反馈、光标基线和切卡回到刷新态已经发布。[Web 验收](history/TEST-LOG.md#phase-3e-3b-3-web-ux-20261209)

2026-12-01 用户在 Keenway 线上确认 Google OAuth 和邮箱验证码 + Turnstile 登录通过，端到端只读搜索可交付卡片，桌面滚动与距离标签显示符合预期。[Keenway](https://keenway.app)

案例 `restaurant:4d496d8a3e2ec53577cb0d1b` 的 `SUBMIT_PUBLIC_QUERY` 6/6、浏览器操作 167/167，均零失败。Tabelog 发现 9/9、可订检查 2/2，交付 2 张可订且可跳转来源的卡片。此证据覆盖该次线上手工实测，规模化 Live Read-only 另行验收。

## 下一阶段

Phase 3e-1 至 3e-3b-3 已合入并发布，包括失败重试、日本范围门禁、两路查位、访次复用和 Handoff 打磨。[已发布的切片](roadmap.md#phase-3e--运行与只读质量验证)

Phase 3e-4 已随 `main@33a2d6fd7` 发布，冻结源码为 `d1053329d`。发布后 `/healthz`、`/readyz`、匿名首页和 `/guides` 返回 200，未登录的 `/api/session` 返回 401。医疗条件确认、分餐期推荐和刷新后选时截图均通过定向回归，全量单测 2,093/2,093，Chromium 599/599，G6 160/160，语义夹具 15/15。该版最终收口的真 DeepSeek Gold5 沿用 `885f92ba5` 的 14/15，0 轮受阻。同输入 v31 → v32 的输入 token 从 7,668 降至 5,103，下降 33.45%。具名查位和附近地点用例通过。`SR01-T02` 的最终草稿满足改人数、去烧肉和清理旧描述要求，但模型多发了 `TARGET CORRECT`，未满足 `CONTEXT_CARRY`。Round 28 回放及前一版的一次本机 2 人搜索、4 人修改和单店刷新已归档。[最终离线验收](history/TEST-LOG.md#phase-3e-4-final-code-20261210) · [真模型复验](history/TEST-LOG.md#phase-3e-4-closeout-20261210) · [原验收](history/TEST-LOG.md#phase-3e-4-20261210)

Phase 3e-4.1 的首轮评审使用冻结源码 `094c25429`。离线通过 2,096 条单测、599 条 Chromium、160 条 G6 和 15 轮语义夹具。真 DeepSeek Gold5 为 14/15，同输入降幅 32.59%。固定源原判分 4 PASS、14 FAIL。H002 实际输出 `AVAILABILITY` 并推断 2 人，动态 Tabelog 已走通列表确认并出卡，两项仍有独立评分缺口。11 项原生场景的资源维度通过。S0 错误声明 12 项确认为 0，6 项未评。[验收和失败归因](history/TEST-LOG.md#phase-3e-4-1-20261210)

Phase 3e-4.1 已发布，验收冻结源码为 `787c28078`。默认测试 2,118/2,118、Chromium 602/602（含 G2 5/5）、G6 160/160、语义夹具 15/15，离线真实外部调用为 0。本机 Chromium 主链路通过，2 人 SEARCH 与 4 人 EDIT 各交付 3 张卡，单店 REFRESH 保留同店同 offer 的 B1。贝类过敏和无海鲜两组均未交付，缺少实盘卡片证据。本轮未重复 Cloudflare 实盘。[最新收尾验收](history/TEST-LOG.md#phase-3e-4-1-final-20261210)

后续切片按以下顺序推进。

1. [3e-5 · 真实用户语义与店规抽取](roadmap.md#phase-3e-5)。**5a 渐进卡与换批修复后的正式 L1–L4 已签收。** 源码 `e42d66a49` 同一净树六门禁通过，默认 2,199/2,199、Chromium 620/620、G6 160/160，零跳过。本机新批 12/12 轮结束、0 停批、54/54 新时段独立库存证据、15/15 实际渐进卡保留。同一条件下 L1 三轮无重复，首搜、4 人、19:30 和指定刷新各 3/3；第二次 Find more 2/3，另一次未完成后恢复上批且续查可用。L2 JP 3/3、距离 111/111、L2–L4 各 3/3 有交付；L3 排除为 ADR-0030 有引用的有限 UNKNOWN，页面显示 `Unverified`，内部状态为 `NOT_CHECKED`，L4 3/3 卡片及 B1 均保留过敏未知订前确认。受评声明与网络边界未发现 S0，无预约外跳或外部写。[记录](history/TEST-LOG.md#phase-3e-5a-progressive-20261219) · [报告](../.eval-artifacts/local/phase-3e-5a-formal-progressive-20261219/INDEX.md)。后续 5b 证据与选店理由、5c 外币与同桌规则。
   - 先前冻结源码 `a3a01b45d` 的定向真模型固定题严格 1/2，五题实盘为开发诊断，前四题交付 3 → 5 张，耗时降 27.1%，已报输入增 36.1%。[原记录](history/TEST-LOG.md#phase-3e-5a-close-20261219) · [上轮记录](history/TEST-LOG.md#phase-3e-5a-execution-20261218)。旧正式批的 13210915 渐进卡终态消失且换批重复导致停批，原件保留，成绩未并入新批。
   - [Part 2 离线 Step 2](history/TEST-LOG.md#phase-3e-5a-part2-20261218) 源码 `e976ddc33` 通过八项。随后 [Step 3 固定材料真模型](../.eval-artifacts/local/phase-3e-5a-step3-20261218/INDEX.md) Gold5 严格 0/15、原产品 11/15、有限豁免 12/15，未达 14/15。保留原评分，继续诊断。
   - [上轮 Step 0–1](history/TEST-LOG.md#phase-3e-5a-closeout-20261217) 的源码 `9f1c1c5c6` 通过八项离线门禁。更早的真模型 Gold5 原产品分 9/15，八题独立复算四题交付。12 月 17 日[旧 Step 2 真模型复验](../.eval-artifacts/local/phase-3e-5a-step2-20261217/REPORT.md)用语义 v34、事实 19，Gold5 严格 0/15、原产品 11/15、复算 13/15，低于 14/15。八题字面断言 1/8，客观交付 6/8。
2. [3e-6 · 连续日期](roadmap.md#phase-3e-6)。交付 `3e-dev-08` 与 `3e-dev-08-guard`。
3. [3e-7 · 遗留提速与模型底座](roadmap.md#phase-3e-7)。继续处理多 HARD 查位漏斗、价格证据、缓存及模型路由。
4. [3e-8 · 浏览器执行与校验](roadmap.md#phase-3e-8)。按两批推进，保留 Fixture 与 G2 验证。
5. [3e-9 · 发布哨兵与正式基线](roadmap.md#phase-3e-9)。汇总容器探针、长尾只读查位、G1 补测、全站 10 屏视觉体检及 CSS 原语收敛。

规模化 Live Read-only 和 Controlled Live-write 仍各自验收。

## 历史

- [Phase 3c 收尾验收](history/TEST-LOG.md#phase-3c-closeout-20261125) · [2026 年 12 月记录](history/monthly/2026-12-index.md)
- [旧 STATUS 全文](superseded/STATUS-ARCHIVE-PHASE1-TO-3B.md)
- [2026 年 8–11 月 DEVLOG](history/DEVLOG-2026-08-to-11.md) · [2026 年 8–11 月 TEST-LOG](history/TEST-LOG-2026-08-to-11.md)
- [历史计划与 Playbook](superseded/plans/) · [历史索引](history/README.md)
