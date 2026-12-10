# Praxis 当前状态

- Status: Accepted
- Last updated: 2026-12-10
- 当前发布基线：`main@f2585823d`，已包含 Phase 3e-3b-3 与三篇公开攻略。
- 阅读入口：[文档索引](INDEX.md) · [路线图](roadmap.md) · [用户流程](product/USER-FLOWS.md)

## 交付范围

在 Phase 3c 餐厅工作区上集成 Keenway 的 Cloudflare Worker、单协调 Durable Object 和 APAC `basic` 容器，使用启用 Migration 0013 RLS 的东京 Supabase Postgres。PILOT 支持 Google OAuth、Resend 邮箱验证码、服务端 Turnstile 核验及脱敏错误码日志。读取受账号与平台配额、来源限流约束。Browser Run 通过远端 CDP 批量采集页面观察，在导航暂停前采集原生表单凭证。[部署说明](architecture/CLOUDFLARE-DEPLOYMENT.md) · [内测账号运维](architecture/PILOT-ACCOUNTS.md)

工作区保留计划恢复、条件编辑、收藏、About 与相册、来源问答和取消读取。用户从卡片进入经服务端核验的来源，自行提交预约，返回后可选自报。[B1 合同](decisions/0049-source-bound-b1-booking-handoff.md)

## 验收证据

### Offline / Fixture / 录制回归

本地 `main` 合入 3d 分支后执行六项门禁。`check:worktree`（`sparse: true`）、`typecheck`、`arch:check`（禁止依赖 0）和 `build` 通过，`npm test` 2,035/2,035，`test:browser:fixture` Chromium 638/638（G2 5/5，其余 633/633）及 G6 160/160。六项退出码均为 0，测试零失败、零跳过、零取消。 [全量门禁](history/TEST-LOG.md#phase-3d-closeout-20261201)

### Live Cloud 部署与手工实测

公开 Guides 目录已上线，收录日本餐厅订位、团体亲子、无麸质与纯素三篇。首页入口、三篇攻略和公开抓取在对应发布批次通过验证。[Guides](https://keenway.app/guides) · [验收记录](history/TEST-LOG.md#japan-dining-guides-20261209)

Phase 3e-3b-2 的任务验收基线记录了约 162 秒的云端观察。本仓库 R3 的本机 Chromium 同类记录为 SEARCH 95.672 秒、EDIT 52.848 秒、REFRESH 12.057 秒，合计 160.577 秒。云端观察的逐阶段原始遥测未附在本次任务单中。[R3 分层记录](history/TEST-LOG.md#phase-3e-3b-2-r3-live-20261209)

Phase 3e-3b-3 的前端设计 Token、刷新反馈、光标基线和切卡回到刷新态已经发布。[Web 验收](history/TEST-LOG.md#phase-3e-3b-3-web-ux-20261209)

2026-12-01 用户在 Keenway 线上确认 Google OAuth 和邮箱验证码 + Turnstile 登录通过，端到端只读搜索可交付卡片，桌面滚动与距离标签显示符合预期。[Keenway](https://keenway.app)

案例 `restaurant:4d496d8a3e2ec53577cb0d1b` 的 `SUBMIT_PUBLIC_QUERY` 6/6、浏览器操作 167/167，均零失败。Tabelog 发现 9/9、可订检查 2/2，交付 2 张可订且可跳转来源的卡片。此证据覆盖该次线上手工实测，规模化 Live Read-only 另行验收。

## 下一阶段

Phase 3e-1 至 3e-3b-3 已合入并发布，包括失败重试、日本范围门禁、两路查位、访次复用和 Handoff 打磨。[已发布的切片](roadmap.md#phase-3e--运行与只读质量验证)

Phase 3e-4 已在本地冻结源码 `d1053329d`，待合入。医疗条件确认、分餐期推荐和刷新后选时截图均通过定向回归，全量单测 2,093/2,093，Chromium 599/599，G6 160/160，语义夹具 15/15。本轮未改 Prompt，真 DeepSeek Gold5 沿用 `885f92ba5` 的 14/15，0 轮受阻。同输入 v31 → v32 的输入 token 从 7,668 降至 5,103，下降 33.45%。具名查位和附近地点用例通过。`SR01-T02` 的最终草稿满足改人数、去烧肉和清理旧描述要求，但模型多发了 `TARGET CORRECT`，未满足 `CONTEXT_CARRY`。Round 28 回放及前一版的一次本机 2 人搜索、4 人修改和单店刷新已归档。[最终离线验收](history/TEST-LOG.md#phase-3e-4-final-code-20261210) · [真模型复验](history/TEST-LOG.md#phase-3e-4-closeout-20261210) · [原验收](history/TEST-LOG.md#phase-3e-4-20261210)

后续依次是 3e-5 日期区间、3e-6 多 HARD 与模型底座提速、3e-7 浏览器执行校验、3e-8 哨兵与正式基线。容器探针、长尾只读查位和 G1 补测在 3e-8 汇总。规模化 Live Read-only 和 Controlled Live-write 仍各自验收。[后续路线图](roadmap.md#phase-3e-5--连续日期)

## 历史

- [Phase 3c 收尾验收](history/TEST-LOG.md#phase-3c-closeout-20261125) · [2026 年 12 月记录](history/monthly/2026-12-index.md)
- [旧 STATUS 全文](superseded/STATUS-ARCHIVE-PHASE1-TO-3B.md)
- [2026 年 8–11 月 DEVLOG](history/DEVLOG-2026-08-to-11.md) · [2026 年 8–11 月 TEST-LOG](history/TEST-LOG-2026-08-to-11.md)
- [历史计划与 Playbook](superseded/plans/) · [历史索引](history/README.md)
