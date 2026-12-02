# Phase 3d 收尾后 Web 测试覆盖审计

- Status: Draft
- Last updated: 2026-12-01
- Baseline: `6184d1dfe1a62806648f5d3ffe2e8cd154b20d3a`

浏览器以本机 Chromium 实跑。固定模型/来源和 PGlite 只是夹具。审计以行为和失败机制为准。逐文件按改前 Web 组文件生命周期耗时排序。

| 基线文件 | 重复执行与归并 | 保留的差异与主要检测 |
| --- | --- | --- |
| `web-workspace-round10.test.ts` | 同一 Handoff 的 SSE/刷新/同版本选槽，语义 409，显式换卡/备选/自己改需求，旧 Stop，新版本重确认，停止后 About 与服务端进度各选一个能实际触发机制的视口。Round21/22 移除啤酒与日文改地点共用一个输入矩阵。Round13 修订摘要位置并入 Slice2 的结构化/缺失原因真实修订。 | 保留不同 SSE 与 reload 时序、PGlite 预约回访、保留草稿与读所有权。需要打开抽屉/返回另一计划的样本保留窄屏。手机两行 slot 网格保留同一按钮几何。所有三条原啤酒精确改写都保留。 |
| `web-workspace-slice2.test.ts` | SSE 草稿+过期交接、修订差异、诚实空状态、部分结果、续批与 Stop 各在一个视口运行。桌面承担时段重选、过期证据刷新、等价意图、四种原值 Save。键盘切卡在手机一次覆盖。 | 两尺寸仍走 composer 路由与控件焦点、模型失败的通知边界、DM Sans/时段布局、条件编辑器、键盘高度及抽屉/持久侧栏。续批保留他人 404、幂等与 409、迟到结果丢弃。 |
| `web-workspace-round25.test.ts` | 来源表同一行、交叉、重复、历史版四种投影在 390 验证 sheet 与持久历史。 | 主题/来源身份样式仍双屏。手机非零软键盘空间、照片失败重连及多种传输异常各自保留。使用 `CloudflareBrowserSession` 的来源快照测试保留专用 Browser，由 session 管理其生命周期。 |
| `web-workspace-round27.test.ts` | 日期结构化四种模型输出在 390 验证，纯事实与真实 refresh 在桌面验一次。接收旧 target-edits 文件的六种查询输入。 | About 停止状态行、引用摘要定位、中性色和两套告警内边距仍双屏。保留非零偏移键盘 Stop 命中、移动胶囊前置触点检查、SSE 首到和错误显示顺序。 |
| `web-workspace-round6.test.ts` | 运行投影中 Details/Handoff 保留视图、失败/移除离开、保留草稿固定 390。无文件迁移。 | 390/768/1440 条件行对齐、可查与未查的字体/间距，移动一行来源脚注、两尺寸来源分组/结果定位和双语交接均保留。真实 Stop、拦截弹窗无 departure、按 Case 更新独立保留。 |
| `web-workspace-round23.test.ts` | 关于当前店的 placeholder/Adjust 焦点、刷新读次去重各走手机一次。接收原 provenance 的真实持久快照与归因用例，并复用脚注几何 oracle。 | 保留三尺寸首页标题单行和移动键盘、About 各段可读性与脚注边界，真实 SSE 重连、跨流所有权和 CLOSED sidebar 仍运行。 |
| `web-workspace-round4.test.ts` | 503 提交还原、过期备选、About 多来源、当前状态提示在 390 各一次。无文件迁移。 | 两尺寸中断修订仍验 send 中心与标题同步，空状态 Adjust 仍验全宽和焦点。历史回答过滤、过期同店刷新与保留备选理由继续覆盖。 |
| `web-workspace-round24-provenance.test.ts` | 文件并入 `web-workspace-round23.test.ts` 的持久快照分组。双价格 legacy/有证据、两来源菜单预算矩阵与专用吸烟限定语各保留 390。 | 保留实际 PGlite reload、来源 URL/读次、未知时间脚注、原证据不变、吸烟限定语、移动脚注单行及不溢出。 |
| `web-workspace-navigation.test.ts` | 无旅程删除。相同启动参数的测试共享 Browser。 | 保留 390 抽屉、真实 touch、960 边界和 1440 展开/收起列宽、真实滚轮分页。1440 几何的经典 15px 滚动条用专用 Browser 启动参数。 |
| `web-workspace-pilot.test.ts` | 无旅程删除，清除 4 条 `#pilot-usefulness` 和 2 条提示文本墓碑。以卡片/进度与 API 结果等待。 | 桌面/手机登录布局、Turnstile 周边 UI、SSE 埋点真落库/错误隔离、邀请码与真实 429、预约回访以及服务端 `/api/pilot-feedback` 的现役覆盖保留。 |
| `web-workspace-round24.test.ts` | 并发/无并发的 B1 条款编辑与一次/两次收藏冲突引发的 Q&A 落库各保留手机。无文件迁移。 | 保留真实选中门店、两条款、延迟问答、恰一次完成事件、独立页重新加载及手机打开抽屉的交互。 |
| `web-workspace-round24-target-edits.test.ts` | 六种输入去掉桌面执行，全部迁到 `web-workspace-round27.test.ts` 的搜索编辑。 | 保留 Google textQuery、日文地名的四种写法、复合地名、啤酒及其它未撤销条件与 OPEN_ENDED 请求目标。 |
| `web-workspace.test.ts` | 两宽分别点击发送以保留真实 viewContext。伪造 payload 的三种 HTTP 400 与零模型调用只在桌面发一次。Stop/改需求丢迟到响应仅手机。独立菜系冲突成功样本并入 round10 的含噪来源归因。 | 保留桌面/手机导航、渐进读、列表位置、桌面/手机交接按钮可命中、相邻控件与长条款几何。伪造引用不影响真实请求或授权。 |
| `web-workspace-round24-photos.test.ts` | 无旅程删除。两者同启动参数共享 Browser，分别创建 context 和服务器。 | 390 原生双指缩放/多指隔离与桌面鼠标拖动是两个不同的物理输入路径。 |

## 补搜假绿与上云覆盖复核

旧 Harness 最多看到第二条 `SEARCH_RESTAURANTS` 提议和保留原池，不能区分 `DISCOVERY_UNAVAILABLE` 拒绝。第一条由实际执行第二批的生产组装回归接替。第二条由 reducer 的新、旧混合第二批回归接替，精确核对候选列表和原查位结果。Golden 已将两个独立入口分开引用。

| 上云修复 | 6184d1dfe 的离线入口与可观察结果 |
| --- | --- |
| `1ed2360fb` 观察批处理 | [cloudflare-cdp-isolation.test.ts](../../src/harness/browser/cloudflare-cdp-isolation.test.ts#L106) 数百控件仍保留身份且真实回环 CDP 请求 ≤24。[browser-read-calendar-controls.test.ts](../../src/harness/browser/browser-read-calendar-controls.test.ts#L179) 覆盖分离节点和仍连接失败。 |
| `ae4b4f65d` Tabelog 选中状态 | [tabelog-public-selection.test.ts](../../src/integrations/tabelog/tabelog-public-selection.test.ts) 断言 ID 顺序/重复、公开 label 优先级、可见直接 option、原对象突变与最新可信回包。[已记录的 1×/2×/3× 微基准](../history/TEST-LOG.md#keenway-tabelog-query-selection-performance-20261201) 核对扩增输出哈希与规模比。解析器公开输出不暴露全局扫描次数，加入测试专用探针或 monkeypatch 内建数组方法会绑定实现。未新增固定毫秒或内部调用次数断言。 |
| `433cdb033` 远端提交失败 | [cloudflare-cdp-isolation.test.ts](../../src/harness/browser/cloudflare-cdp-isolation.test.ts#L179) 用真实遮挡、派发前无 GET、同会话恢复后恰一 GET 与派发后不得重提。[browser-runtime-errors.test.ts](../../src/infrastructure/browser/browser-runtime-errors.test.ts) 检查跨 Worker 阶段字段和脱敏。 |
| `a3a4c0306` Guard 表单截止 | [cloudflare-cdp-isolation.test.ts](../../src/harness/browser/cloudflare-cdp-isolation.test.ts#L306) 核对证据失败、头超时、302 头/正文挂起、正常 302 与 RPC 返回后的结算窗口。PGlite 核对白名单 `POST_CLICK_STAGE` 并丢弃原始信息。 |
| `cf9e7da35` 滚动及距离 | [web-workspace-navigation.test.ts](../../src/harness/browser/web-workspace-navigation.test.ts) 的 1440 非 overlay 经典槽 15px、两态侧栏和 612px 正文列，滚轮后检查分页命中。[web-workspace-round23.test.ts](../../src/harness/browser/web-workspace-round23.test.ts) 距离中心文字、手机 About 滚动/键盘冻结。 |
| `7a7d00990` 原生 formdata | [observed-get-form.test.ts](../../src/harness/browser/observed-get-form.test.ts) 覆盖原生 GET、`formdata`、未知/跨源/POST 的阻断。[cloudflare-cdp-isolation.test.ts](../../src/harness/browser/cloudflare-cdp-isolation.test.ts#L437) 验三种提交方式在 175ms 单向延迟下仍绑定 form evidence。 |
| `877f2f84e` Turnstile 与提示退役 | [local-web-server.test.ts](../../src/server/local-web-server.test.ts#L2396) 验发送/配额、原因白名单与敏感值零记录。PILOT 浏览器用卡片与进度就绪，保持预约反馈及真实埋点写入。 |
| 同批 `firstCardMs` 服务端范围 | [local-web-server.test.ts](../../src/server/local-web-server.test.ts#L3156) 核对旧读与刷新各自 `0 ≤ firstCardMs ≤ duration_ms`，该边界尚不能证明真实渐进首卡时刻。 |

Phase 3e 仍负责 `FAILED/OTHER_FAILURE` 的真实重试入口和渐进首卡 `firstCardMs`。本轮检查现有投影与字段，验收口径沿用 [STATUS](../STATUS.md)。

## 测量与验收

同一台 macOS arm64、Node 24.4.1、同一稀疏工作树、相同锁文件与依赖。三个基线串行执行。Web 改前由 runner 直接接收 17 个明确文件名，改后由 npm 开发脚本选择。Web 主对比取 runner 进入第一阶段前至汇总输出后的内部墙钟（并发 4），另记不同包裹层的命令墙钟。完整门禁与 `npm test` 都从命令开始至子进程退出。Offline Top-10 来自同一轻量 preload 的文件进程生命周期。文件 `elapsedMs` 可重叠。单次实测随系统负载浮动。

- 少跑 **82 条重复浏览器旅程**。Web node:test 注册用例 307 → 235，少 72 条。Round21/22 另将 22 个隔离 fixture 执行合成 9 个，四条注册变一条，补记 10 条嵌套旅程。三组伪造 viewContext 请求少跑一轮，发生在同一旅程内。
- 测试代码 467 行新增、493 行删除。另计 22 行共享 helper 后，全体测试净减 **4 行**，其中 Web 测试和共享 helper 净减 8 行。仅统计测试源码及 helper。
- 集合实跑 `web=15`、`sources=64`、`full=79`。以生命周期文件路径校验两组不相交，并集等于磁盘全量且来源集合与改前一致。

| 指标 | 改前 | 改后 | 变化 |
| --- | ---: | ---: | ---: |
| Web 开发门禁（同口径 runner wall） | 210.63s | 159.24s | -24.4% |
| Web 命令墙钟（改前直接 Node，改后 npm 含前置检查） | 210.66s | 159.52s | — |
| Web 文件生命周期累计 | 713.80s | 554.29s | -22.3% |
| 完整浏览器门禁（含 G6） | 525.34s | 457.78s | -12.9% |
| npm test | 110.34s | 111.03s | +0.6% |

| 有计数的验证 | 改前 通过 / 失败 / 跳过 / 取消 | 改后 通过 / 失败 / 跳过 / 取消 |
| --- | ---: | ---: |
| test:worktree | — | 2 / 0 / 0 / 0 |
| npm test | 2035 / 0 / 0 / 0 | 2034 / 0 / 0 / 0 |
| Web | 307 / 0 / 0 / 0 | 235 / 0 / 0 / 0 |
| Sources（含 G2） | — | 331 / 0 / 0 / 0 |
| 完整 G2 | 5 / 0 / 0 / 0 | 5 / 0 / 0 / 0 |
| 完整 Chromium 其余 | 633 / 0 / 0 / 0 | 561 / 0 / 0 / 0 |
| 完整 Chromium 合计 | 638 / 0 / 0 / 0 | 566 / 0 / 0 / 0 |
| G6 组装 | 160 / 0 / 0 / 0 | 160 / 0 / 0 / 0 |

工作树检查、typecheck、arch:check、build、门禁前后 `git status -sb` 与 `git diff --check` 均通过。补搜、组装与调度定向验证 59 通过，失败/跳过/取消均 0。

### Web 文件逐项 elapsedMs

| 文件 | 改前（ms） | 改后（ms） |
| --- | ---: | ---: |
| `web-workspace-round10.test.ts` | 184643.4 | 128304.6 |
| `web-workspace-slice2.test.ts` | 86213.1 | 55733.2 |
| `web-workspace-round25.test.ts` | 60733.1 | 52605.6 |
| `web-landing-background.test.ts` | 48061.6 | 50870.1 |
| `web-workspace-round27.test.ts` | 47916.5 | 47161.3 |
| `web-workspace-round6.test.ts` | 36144.2 | 35487.5 |
| `restaurant-photos.test.ts` | 35311.1 | 36596.0 |
| `web-workspace-round23.test.ts` | 34226.8 | 43014.9 |
| `web-workspace-round4.test.ts` | 26720.8 | 16540.6 |
| `web-workspace-round24-provenance.test.ts` | 26000.5 | 归并 |
| `web-workspace-navigation.test.ts` | 25951.5 | 26106.4 |
| `web-workspace-pilot.test.ts` | 24545.9 | 22529.6 |
| `web-workspace-round24.test.ts` | 23342.3 | 13118.3 |
| `web-workspace-round24-target-edits.test.ts` | 22705.4 | 归并 |
| `web-workspace.test.ts` | 20198.9 | 15214.7 |
| `web-workspace-round24-photos.test.ts` | 8392.8 | 8266.7 |
| `browser-read-workspace.test.ts` | 2690.2 | 2737.0 |

### 改前最慢文件

| 序号 | Offline Top-10（文件进程毫秒） | 完整浏览器 Top-15（文件毫秒） |
| ---: | --- | --- |
| 1 | `persistent-read-preparation.test.ts` · 79485.0 | `web-workspace-round10.test.ts` · 187906.0 |
| 2 | `restaurant-relative-date.test.ts` · 69192.7 | `cloudflare-cdp-isolation.test.ts` · 138824.9 |
| 3 | `restaurant-booking-terms-composition.test.ts` · 51927.4 | `combobox-readback-recorded.test.ts` · 97881.7 |
| 4 | `restaurant-pending-edit.test.ts` · 42718.0 | `web-workspace-slice2.test.ts` · 91574.2 |
| 5 | `local-web-server.test.ts` · 40814.8 | `entry-document-retry.test.ts` · 81812.4 |
| 6 | `restaurant-named-outlet-source-names.test.ts` · 32444.9 | `g1-content-recorded.test.ts` · 71583.6 |
| 7 | `restaurant-booking-terms-reserve.test.ts` · 26173.7 | `tablecheck-query-readback.test.ts` · 70272.5 |
| 8 | `restaurant-named-outlet-continuity.test.ts` · 25925.6 | `web-workspace-round25.test.ts` · 64299.3 |
| 9 | `location-suggestion-discovery.test.ts` · 24898.1 | `browser-read-stability.test.ts` · 55422.6 |
| 10 | `restaurant-user-booking-selection.test.ts` · 24571.0 | `web-workspace-round27.test.ts` · 50852.4 |
| 11 | — | `entry-shared-retry.test.ts` · 45820.2 |
| 12 | — | `web-landing-background.test.ts` · 41691.7 |
| 13 | — | `web-workspace-round6.test.ts` · 41494.2 |
| 14 | — | `browser-read-tablecheck.test.ts` · 40923.0 |
| 15 | — | `browser-read-request-binding.test.ts` · 32096.7 |

范围仅 Offline / Local Chromium Fixture / PGlite（包括本机回环 CDP）。云端 Live、Browser Run、真实 OAuth/Turnstile/Resend 与真机走查均未运行。
