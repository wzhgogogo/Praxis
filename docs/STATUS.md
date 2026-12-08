# Praxis 当前状态

- Status: Accepted
- Last updated: 2026-12-08
- 当前基线：Phase 3d 收尾完成，检查点 `checkpoint/phase3d-closeout-20261201`，代码验收基线 `877f2f84e`。
- 阅读入口：[文档索引](INDEX.md) · [路线图](roadmap.md) · [用户流程](product/USER-FLOWS.md)

## 交付范围

在 Phase 3c 餐厅工作区上集成 Keenway 的 Cloudflare Worker、单协调 Durable Object 和 APAC `basic` 容器，使用启用 Migration 0013 RLS 的东京 Supabase Postgres。PILOT 支持 Google OAuth、Resend 邮箱验证码、服务端 Turnstile 核验及脱敏错误码日志。读取受账号与平台配额、来源限流约束。Browser Run 通过远端 CDP 批量采集页面观察，在导航暂停前采集原生表单凭证。[部署说明](architecture/CLOUDFLARE-DEPLOYMENT.md) · [内测账号运维](architecture/PILOT-ACCOUNTS.md)

工作区保留计划恢复、条件编辑、收藏、About 与相册、来源问答和取消读取。用户从卡片进入经服务端核验的来源，自行提交预约，返回后可选自报。[B1 合同](decisions/0049-source-bound-b1-booking-handoff.md)

## 验收证据

### Offline / Fixture / 录制回归

本地 `main` 合入 3d 分支后执行六项门禁。`check:worktree`（`sparse: true`）、`typecheck`、`arch:check`（禁止依赖 0）和 `build` 通过，`npm test` 2,035/2,035，`test:browser:fixture` Chromium 638/638（G2 5/5，其余 633/633）及 G6 160/160。六项退出码均为 0，测试零失败、零跳过、零取消。 [全量门禁](history/TEST-LOG.md#phase-3d-closeout-20261201)

### Live Cloud 部署与手工实测

日本餐厅预约攻略已上线。匿名首页底部链接到攻略，sitemap 包含首页、隐私政策和攻略，robots.txt 公布 sitemap。发布源码 `96a023156`。[公开攻略](https://keenway.app/guides/book-restaurants-in-japan) · [验收记录](history/TEST-LOG.md#japan-dining-guide-20261208)

2026-12-01 用户在 Keenway 线上确认 Google OAuth 和邮箱验证码 + Turnstile 登录通过，端到端只读搜索可交付卡片，桌面滚动与距离标签显示符合预期。[Keenway](https://keenway.app)

案例 `restaurant:4d496d8a3e2ec53577cb0d1b` 的 `SUBMIT_PUBLIC_QUERY` 6/6、浏览器操作 167/167，均零失败。Tabelog 发现 9/9、可订检查 2/2，交付 2 张可订且可跳转来源的卡片。此证据覆盖该次线上手工实测，规模化 Live Read-only 另行验收。

## 下一阶段

**Phase 3e · 运行与只读质量验证**。[路线图](roadmap.md)

- Phase 3e-1 分支已实现两卡止损、原生发现上限、回环 CDP 采样合并、首卡就绪打点和失败恢复。离线结果见 [Phase 3e-1 验证](history/TEST-LOG.md#phase-3e-1-20261207)。主线及线上验收仍以本页上文的已部署检查点为准。
- Phase 3e-1.1 热修已通过离线验证，待独立审查。覆盖 TableCheck B1、语义失败后的恢复和致谢、读取计量及 DeepSeek 外部取消。[热修验证](history/TEST-LOG.md#phase-3e-1-1-20261207)
- Phase 3e-2 日本餐厅范围门禁和 47 都道府县目录已完成离线与 DeepSeek 验收，用户确认合入发布。来源线上可用性留待独立验收。[验证记录](history/TEST-LOG.md#phase-3e-2-20261207)
- Phase 3e-3a 分支实现两路并行查位、过期卡单店刷新和访次 EDIT 复用。复审收口覆盖卡片重试、模型补搜条件、条款新鲜度和 worker 会话复用。[初次验证](history/TEST-LOG.md#phase-3e-3a-20261208) · [收口验证](history/TEST-LOG.md#phase-3e-3a-followup-20261208)
- Phase 3e-3a.1 热修增加 Tabelog 已核实门店页直达，将原生发现单源预算提高到 60 秒，并优化访次修改首批和工作区显示。已合入 main，30 秒目标待上线后验证。[热修验证](history/TEST-LOG.md#phase-3e-3a-1-20261208) · [当前批、来源与登录页复审](history/TEST-LOG.md#phase-3e-3a-1-review-20261208)
- Phase 3e-3b.1 分支调整跨批会话、Tabelog 发现时限及刷新收尾，稳定三个模型请求的缓存前缀，并收口 Guide、追加条件和 Handoff 排版。线上耗时与缓存命中率待独立验收。[开发记录](history/DEVLOG.md#phase-3e-3b-1-20261208)
- Phase 3e-4 在 Prompt 瘦身时处理 Gold5 中既有的禁烟条件和两处检索描述残留。[路线图](roadmap.md#phase-3e-4)
- 独立容器内入口探针 `source-connectivity-probe.js 3` 尚未单独执行和归档。
- 端到端延迟优化覆盖 `source: OTHER` 的 91 秒超时、已有 2 张可交付卡时继续查第 3 张的止损策略，以及跨洋 CDP 的观察密度。渐进交付的首卡耗时 `firstCardMs` 埋点随之验证。
- 补齐 `FAILED`（`OTHER_FAILURE`）的重试入口与模型瞬时网络故障处理。
- 规模化 Live Read-only 和 Controlled Live-write 仍待独立验收。

## 历史

- [Phase 3c 收尾验收](history/TEST-LOG.md#phase-3c-closeout-20261125) · [2026 年 12 月记录](history/monthly/2026-12-index.md)
- [旧 STATUS 全文](superseded/STATUS-ARCHIVE-PHASE1-TO-3B.md)
- [2026 年 8–11 月 DEVLOG](history/DEVLOG-2026-08-to-11.md) · [2026 年 8–11 月 TEST-LOG](history/TEST-LOG-2026-08-to-11.md)
- [历史计划与 Playbook](superseded/plans/) · [历史索引](history/README.md)
