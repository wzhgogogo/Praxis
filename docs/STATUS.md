# Praxis 当前状态

- Status: Accepted
- Last updated: 2026-12-16
- 当前发布基线为 Keenway 分享预览用餐时间修订。沿用 [分享初版](../.eval-artifacts/local/share-og-release-20261216/release.json) 的链接、快照和数据库结构，冻结源码 `d81cdfb31`。专属 OG 图的餐厅时段只显示用餐日期与日本时间，右下角保留余位可能变化的提示。[发布记录](../.eval-artifacts/local/share-og-time-release-20261216/release.json) · [验证记录](history/TEST-LOG.md#keenway-og-dining-time-20261216)
- 阅读入口：[文档索引](INDEX.md) · [路线图](roadmap.md) · [用户流程](product/USER-FLOWS.md)

## 交付范围

在 Phase 3c 餐厅工作区上集成 Keenway 的 Cloudflare Worker、单协调 Durable Object 和 APAC `basic` 容器，使用启用 RLS 的东京 Supabase Postgres。PILOT 支持 Google OAuth、Resend 邮箱验证码、服务端 Turnstile 核验及脱敏错误码日志。读取受账号与平台配额、来源限流约束。Browser Run 通过远端 CDP 批量采集页面观察，在导航暂停前采集原生表单凭证。[部署说明](architecture/CLOUDFLARE-DEPLOYMENT.md) · [内测账号运维](architecture/PILOT-ACCOUNTS.md)

工作区保留计划恢复、条件编辑、收藏、About 与相册、来源问答和取消读取。用户从卡片进入经服务端核验的来源，自行提交预约，返回后可选自报。[B1 合同](decisions/0049-source-bound-b1-booking-handoff.md)

结果分享使用 Migration `0014-pilot-shared-results` 新增的 RLS 表。用户可以在工作区生成整批结果的只读快照，复制链接或分享到 X 和 Reddit。持有链接的人可匿名访问 `/s/:token` 和专属 `/s/:token/og.png`，查看时不会重新查位。公开页注明核实时间，实时空位以来源为准。首页、隐私页和指南使用默认 OG 图。

## 验收证据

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

1. [3e-5 · 真实用户语义与店规抽取](roadmap.md#phase-3e-5)。先处理真实请求的语义、多地点与多菜系表达，从已打开的门店页抽取店规，并用 25 条开发样本及 15 条封存样本验收。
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
