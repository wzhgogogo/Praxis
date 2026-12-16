# 开发日志

早期实施与取舍见 [2026 年 8–11 月开发日志](DEVLOG-2026-08-to-11.md) 和 [月度索引](README.md)。

<a id="phase-3c-closeout-20261125"></a>

## 2026-11-25 · Phase 3c 收尾

Phase 3c 合入提交 `514cecb9095b47b4808a840269a150b944bd3456` 保留工作树脚本和 3c 的双 TypeScript 构建、Web 测试及依赖。首轮门禁发现稀疏录制缺件与两项紧凑 About 滚动测试问题。最终代码提交 `fb9c307a9f1d6f99598fa62ef98dddf3daf4d506` 补齐夹具，并在滚动测试使用 520px 视口，手势从可见照片内开始。

收尾文档将仍有效的只读执行设计归位到 architecture，历史计划收入 superseded/plans，并滚动状态、开发和验证日志。当前状态与执行证据见 [STATUS](../STATUS.md) 和 [TEST-LOG](TEST-LOG.md#phase-3c-closeout-20261125)。

<a id="phase-3d-release-integration-20261126"></a>

## 2026-11-26 — 3d 合入候选与容器编译

以 `6391688c5b395e58c8f6bfcf08f5db191f192cb4` 为基线，应用 `60254a5f5`、`f8d4cec0b` 自共同祖先 `dbc2d9c55` 的合并差异。交集 19 个文件，人工处理 7 个冲突。保留 3c 的 DM Sans、统一照片代理及会话鉴权、模块化工作区、逐次出发反馈、日期作用域和防陈旧读修改；复用主线原 worktree/build/typecheck 脚本及依赖锁。3d 的配置、限流、健康与就绪、SSE 排空、受邀身份、配额和运维能力随整合接入。429 和 Retry-After 跨主线隔离 CDP Worker 传递，仍经现有 Guard。

保留主线 ADR-0052 至 ADR-0054 及 Migration 0011 原件。3d 重编为 ADR-0055/0056 和 Migration 0012。Docker build 在裁剪开发依赖前编译服务端、CDP Worker 与浏览器入口。APAC 单协调容器使用 basic 与 12 分钟空闲停机。未改变登录视觉、注册政策或埋点 schema。


<a id="phase-3d-3b-pilot-20261126"></a>

## 2026-11-26 — 3d 的 3B 内测入口、配额和运维

在 `945361ee1` 上完成 3B，实施提交 `40fb11e4fc16a4f912e2abb56c121f587e4973e1`。开放或邀请激活均要求邮箱控制权，归因仅在首次激活时落库。东京读取额度同事务接纳，UTC 邮件额度在发码前预留。结束会先释放在途名额，埋点失败独立处理。PILOT 工作区使用服务端模式标记、登录失效跳转和三处反馈，保留 Fixture 入口。

0013 追加应用表 RLS、归因、全局配额、模型调用、事件去重与反馈字段，0001–0012 逐字核对。检索规划与 About 调用使用同一实际 Case 外键，结构校验失败保留供应商用量。冷归档仅导出匿名工程字段，传 `--prune` 才删除明细，剩余步骤用最大步号接续。新增五条只读经营 SQL。门禁见[验证日志](TEST-LOG.md#phase-3d-3b-pilot-20261126)。


<a id="phase-3d-3b-followup-20261126"></a>

## 2026-11-26 — 3B 反馈与读取结算补充

基于 `40673cef`，最终源码 `125bb8d42fac8b3c0fea784e6fd79c4b4d8f583b`。B1 和实用性反馈在点击时发出可跨页面刷新的主答案请求，备注随后提交。主答案重发保留已有备注，备注提交保留已有主答案。B1 可沿同一出发记录补备注。已登录工作区在计划列表暂不可用时保留首页，PILOT 鉴权失效仍返回登录页。

读取完成时，在交还 Case 读取权之前固定终态、交付量与 Google 用量。共享同一调查的 Google 累计计数按本轮差值结算，轨迹回退按步号边界选择。统计使用固定数据，名额仍先独立释放。TableCheck `.net` 计入来源健康。见[验收记录](TEST-LOG.md#phase-3d-3b-followup-20261126)。

<a id="phase-3d-pilot-closeout-20261128"></a>

## 2026-11-28 · 3d PILOT 界面与浏览器会话收尾

基于 `70f9d0bcb`，交付状态为 draft / not integrated。登录页、验证码页、隐私页和邮件统一使用 Keenway 品牌。三个认证相关页面共用顶栏，桌面品牌坐标与展开的工作区侧边栏一致。邮箱和验证码先在表单内通过 `.shake` 提示无效输入。侧边栏移除渠道调研 UI 和点击埋点，后端偏好 API、数据库迁移、实用性反馈和 B1 回访保留。

Cloudflare Browser Run 在断开 Playwright 前通过 CDP 发送 `Browser.close`，清理等待有上界。本机回环夹具改用每条连接独立的真实 Chromium 进程，保留并发读取、故障注入和后续读取的隔离断言。只读连通性探针支持跨来源串行间隔，区分开会话和读取阶段的错误，并在导航前准备观察。`READ_FINISHED` 增加 `firstCardMs`，有首张候选卡时记录该轮从读取开始到首卡的耗时，运营只读 SQL 同步取值。

Visual Direction 0.19 和 Test Skill 1.12 记录认证页面的视觉不变量、真实滚动和命中检查、异步操作边界及遥测收件验证。[离线门禁与待上云项](TEST-LOG.md#phase-3d-pilot-closeout-20261128)。

<a id="phase-3d-sse-resume-20261129"></a>

## 2026-11-29 · 3d 同 Plan 前台恢复与 SSE 重连

基于 `0c6106ded` 修复手机从后台返回后停留在加载态的问题。交付状态为 draft / not integrated。页面从隐藏恢复可见或从浏览器往返缓存恢复时，替换当前 Plan 的流并接收服务器最新快照。网络恢复只在流未打开时补连。同 Plan 发消息、刷新和换批收到响应时，也检查流状态。

请求进行中的恢复按 Plan 和导航记录一次，解锁并应用最新缓冲快照后再换流。切 Plan 时清除待恢复记录。已发生的断流沿用五秒提示、`CLOSED` 清理、`SSE_RECONNECTED` 和有界相册重试。仍报 `OPEN` 的流仅因前台唤醒而替换时，无额外重连埋点。[离线验收](TEST-LOG.md#phase-3d-sse-resume-20261129)。

<a id="keenway-runtime-deploy-20261130"></a>

## 2026-11-30 · Keenway 运行标识与部署配置

基于 `75a4bda41`，交付状态为 draft / not integrated。Worker 使用 `keenway` 与 `keenway.app`，经 `KEENWAY_CONTAINER` 调用 `KeenwayContainer`，协调实例名为 `keenway-workspace`。运行环境变量使用 `KEENWAY_*`，会话、OAuth、验证码和归因 Cookie 使用 `keenway_` 前缀，自定义 HTTP 头使用 `x-keenway-` 前缀。服务端、浏览器、离线夹具及现行运维说明同步切换，旧配置名和旧 Cookie 不再读取。

保留 `DEEPSEEK_MODEL=deepseek-v4-flash`，设置 `KEENWAY_PUBLIC_ORIGIN=https://keenway.app`。镜像通过 `NODE_EXTRA_CA_CERTS` 加载随镜像打包的公开 Supabase Root 2021 CA，供 `sslmode=verify-full` 验证连接。改动不含密钥，Postgres 迁移保留原样。[离线门禁](TEST-LOG.md#keenway-runtime-deploy-20261130)。

<a id="keenway-turnstile-profile-20261130"></a>

## 2026-11-30 · PILOT 邮箱验证保护与账号展示

基于 `ec8b8e27f`，交付状态为 draft / not integrated。生产 PILOT 在连接数据库前校验 Turnstile 密钥对，Worker 转发两个配置。邮箱发码前验证 token 和公网域名，Siteverify 请求限时五秒且禁止重定向。邮件表单和对应的 CSP 使用同一个启用条件。启动诊断保留阶段、错误名和错误码。

新账号和 `Pilot member` 占位账号在验证成功时按登录渠道设置展示名。Google 优先使用清洗后的名字，缺失时与邮箱登录一样取邮箱前缀。侧栏单行省略长名字并显示首字母，结果空态文字居中。[离线验收](TEST-LOG.md#keenway-turnstile-profile-20261130)。


<a id="keenway-dead-session-retirement-20261130"></a>

## 2026-11-30 · 浏览器死会话退役

基于 `20fc3adab`，交付状态为 draft / not integrated。线上一次 Cloudflare Browser Run 超时后，后续候选反复取得已关闭的会话。缓存命中和跨来源切换时，执行器现在丢弃已关闭的会话并异步清理，按既有预算获取新会话。更换旧会话保留新候选已经开始的读取生命周期。

执行器在操作或直接结算发现会话已关闭时立即退役，常规操作仍先归类已观察到的 HTTP 429。Cloudflare 会话进入失败后保持关闭，忽略迟到的 worker 回包。Tabelog 与 TableCheck 继续使用各自的会话预算和读取期限。[离线验收](TEST-LOG.md#keenway-dead-session-retirement-20261130)。

<a id="keenway-cdp-control-batch-20261130"></a>

## 2026-11-30 · CDP 控件批量观察

基于 `09fb90e44`，状态为 draft / not integrated。控件扫描、可见性和选项遮挡判断、表单与日历证据及跨轮节点比对在同一次页面执行中完成。注册器按索引持有一份节点数组，动作执行时取出原节点，以同一段投影计算复查签名。下一轮扫描或会话清理时释放上一轮数组及动作句柄。

本机 Chromium 回环夹具实际返回 531 个控件。两轮 CDP 请求分别从 9,937 和 10,466 降到 7 和 7，均计入对象释放。来源读取截止时间和网络守卫保持原样。[源码与 dist 验收](TEST-LOG.md#keenway-cdp-control-batch-20261130)。

<a id="keenway-plan-title-sidebar-20261130"></a>

## 2026-11-30 · 计划标题折行与侧栏账号区

状态为 draft / not integrated。计划标题按可用行宽自然折行，默认显示两行。实际发生截断时可点击、触控或按 Enter 和 Space 展开及收起。切换或新开计划后回到收起态。视口宽度变化会重新检测截断，短标题保持普通标题语义。

移动计划抽屉采用 `min(208px, 56vw)`，桌面保持 `224px`。窄至 340px 时收紧抽屉品牌行的左边距，为关闭按钮留出空间。账号头像和用户名作为一组居中，PILOT 提示和登出各自居中，长用户名保持单行省略。[离线验收](TEST-LOG.md#keenway-plan-title-sidebar-20261130)。


<a id="keenway-browser-operation-timing-20261130"></a>

## 2026-11-30 · 浏览器操作分段计时

基于 `562b6a3ec`，交付状态为 draft / not integrated。执行器在同一次会话建立或操作的起止点使用单调时钟计时，结束事件携带固定操作名和毫秒数。PILOT 将当前读取的次数、总耗时、最长耗时、失败和等待后仍在加载的次数写入 `READ_FINISHED.props.browserOps`。细分事件使用固定标签，其他明细并入 `OTHER`。`WAIT_FOR_SETTLED` 与 `ASYNC_WAIT` 都可能统计同一次等待，读取总耗时使用外层 `duration_ms`。

来源探针按打开会话、准备与执行导航、快照、控件观察四步报告耗时。每次读取只观察一次控件，输出数量和固定失败码。控制扫描失败保留该步耗时，整次样本计为失败。JSON 使用既有属性列，继续沿用原读取期限与 Guard。[离线验收](TEST-LOG.md#keenway-browser-operation-timing-20261130)。

<a id="keenway-tabelog-query-selection-performance-20261201"></a>

## 2026-12-01 · Tabelog 查询选中状态解析

基于 `fee0b15b1`，状态为 draft / not integrated。旧临时工作树缺少 `.git`，Git 预检仅发现这条失效登记。清理登记后，以仓库入口在 `/Users/wangzhour/.codex/worktrees/praxis-3d-release` 创建持久稀疏工作树，重新挂接原分支并执行 `npm ci`。旧目录残余文件保留。

Tabelog 在解析公开选中状态时，只为原生查询控件或正向选中的元素计算标签。按文档顺序索引可见 ID，按首条可见匹配索引 `label for`，按父节点索引直接子标签与选项。祖先标签判定与文本解码在本次解析内复用。同次完成判定只读取一次页面选中状态，每次接收新快照仍重新判断。公开导出签名、冲突拒绝、最新回包绑定和共享执行器的两次 `assess()` 保持原样。

本机固定 HTML 对比中，1×/2×/3× 的完成判定均提速，输出哈希一致。线上 Cloudflare Browser Run 的整轮延迟与结果交付仍待验证。[离线验收与基准](TEST-LOG.md#keenway-tabelog-query-selection-performance-20261201)

<a id="keenway-remote-public-query-click-20261201"></a>

## 2026-12-01 · 远程公开查询点击恢复

基于 `ae4b4f65d`，状态为 draft / not integrated。用户提供的线上数据显示，9 次公开查询提交都以 `OTHER` 拒绝，约耗时 187.7 秒，并伴随 11 次会话建立。此轮验证点击阶段识别、遮挡恢复和 GET 表单凭证登记。

worker 在截断诊断首行前按完整 Playwright Call log 分类。已派发标记优先，派发前采用最后一个控件原因。本地和远程点击同时监听当前页面主文档导航，已观测导航后只走派发后失败路径。存活会话仅在明确的派发前指针遮挡时做一次局部恢复并重新观察。派发后或阶段不明的导航超时按 `BROWSER_TIMEOUT` 退役会话。远程点击在激活控件前登记原生 GET 表单的具名提交按钮，同一 Guard 继续验证请求字段。模型历史和 Pilot 拒绝统计使用固定诊断标签。

20 秒公开查询导航上限和现有 Guard 的读权限不变。线上节省的耗时、拒绝分类分布和会话复用效果待重新部署后实测。[离线验收](TEST-LOG.md#keenway-remote-public-query-click-20261201)

<a id="keenway-form-submit-deadline-20261201"></a>

## 2026-12-01 · 公开 GET 表单提交截止与阶段计数

基于 `433cdb0330`，状态为 draft / not integrated。公开 GET 表单在主框架发出导航事件时确定一次截止时间，最多 10 秒。凭证读取受 Guard 初始默认值和本次剩余预算约束，默认最多 5 秒。首跳与后续重定向共用该截止时间。当前准备文档及其子资源继续沿用既有请求超时，点击总上限保持 20 秒。

收到重定向终跳响应头后，Guard 持续等待该请求完成或失败。终跳在截止时仍挂起，先尝试取消请求并关闭隔离 context。Guard 在当前点击 RPC 内完成结算，worker 的原回复同步固定失败阶段。凭证被拒、取证超时或首跳被中止时，可在存活会话中正常结束点击。PILOT 每次提交至多写一次 `READ_FINISHED.props.browserOps.POST_CLICK_STAGE`，仅用固定标签与 `OTHER`，继续按原口径记录 `REJECTED`。

线上 Cloudflare Browser Run 的具体卡点分布、耗时及结果交付待重新部署后实测。[离线验收](TEST-LOG.md#keenway-form-submit-deadline-20261201)

<a id="keenway-workspace-scroll-distance-20261201"></a>

## 2026-12-01 · 桌面工作区滚动与候选卡片距离

基于 `a3a4c03064`，状态为 draft / not integrated。桌面有活动计划时，`#case-workspace` 从侧栏边缘铺到窗口右边缘，自身继续承载纵向滚动。内部 612px 内容列与固定输入区对齐，传统滚动条占用右侧留白时也保留列宽。首页和移动端沿用原布局。

候选卡片按已有的距离证据基准显示 `m from you` 或 `m from <地点>`。地点优先使用已解析的中心标签，再使用去掉前缀的区域查询。没有明确锚点或旧视图缺少基准时继续显示 `m away`。本切片为前端展示修复。[本机验收](TEST-LOG.md#keenway-workspace-scroll-distance-20261201)

<a id="keenway-before-navigation-form-evidence-20261201"></a>

## 2026-12-01 · 在导航暂停前采集原生表单凭证

基于 `cf9e7da35`，状态为 draft / not integrated。Guard 为当前文档注册私有隔离世界，在 Chromium 序列化表单时捕获原生 `formdata`；暂停后的 Gate 只等待绑定事件并精确校验请求字段。已观察且仍连接的同文档表单、受信输入审批、同源和完整多重集约束继续验证。同文档再观察保留输入记录，文档切换作废原凭证。只有未撤销的原生 submit 默认动作可为弹窗生成表单凭证，且只可消费一次。

覆盖普通具名提交和录制 Tabelog DOM 上点击同步写入隐藏 `sw` 的脚本提交。线上 Cloudflare 结果交付和阶段分布待重新部署后实测。[本机验收](TEST-LOG.md#keenway-before-navigation-form-evidence-20261201)

<a id="keenway-pilot-feedback-turnstile-20261201"></a>

## 2026-12-01 · PILOT 结果页与 Turnstile 失败诊断

状态为 draft / not integrated。结果页移除实用性提问及它的点击遥测。预订出发后的回访、侧栏隐私入口、已有反馈表和历史迁移保留。登录发码时，Turnstile 拒绝只输出固定失败原因、可选 HTTP 状态和最多八项去重后的公开协议错误码。缺失或空白 token 在本地拒绝，未知上游错误码统一归类。[本机验收](TEST-LOG.md#keenway-pilot-feedback-turnstile-20261201) · [Cloudflare Siteverify 错误码](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/#error-codes-reference)

<a id="phase-3d-closeout-20261201"></a>

## 2026-12-01 · Phase 3d 收尾

代码基线 `877f2f84e`，合并本地 `main` 的提交为 `cfbb8e55f659968694f295e8d959a0518727f501`。保留评测语料目录、评测 README 和双方索引链接。Phase 3d 在本地 `main` 签收 Keenway 单协调容器部署、PILOT 认证、账号与平台配额、来源限流、远端 CDP 批处理及导航前原生表单取证。收尾提交只修改文档。

用户线上手工走查已确认登录、只读搜索和卡片交付。独立容器入口探针、运行延迟、渐进首卡埋点、失败重试和规模化只读质量验证转入 Phase 3e。[当前状态](../STATUS.md) · [六项门禁](TEST-LOG.md#phase-3d-closeout-20261201)

<a id="phase-3d-test-hardening-20261201"></a>

## 2026-12-01 · Phase 3d 后的浏览器门禁分层与回归瘦身

从 `6184d1dfe` 的干净稀疏工作树采集离线、Web、完整浏览器基线。新增 Web 与来源的互补开发入口，保留 G2 独占和发布的 G6 门禁。按用户旅程审计 14 个工作区夹具，归并独立浏览器上下文下重复的视口执行，保留触控、键盘、经典滚动条和授权边界。补搜的两个假绿由实际组装和候选状态回归覆盖。Phase 3e 待办继续以 STATUS 为准。

Slice 1 代码切片少跑 82 条浏览器旅程。Web 开发门禁墙钟下降 24.4%（210.63s → 159.24s），完整浏览器门禁下降 12.9%（525.34s → 457.78s）。测试及共享 helper 合计净减 4 行。

[逐文件审计](../reviews/WEB-TEST-HARDENING-20261201.md) · [Slice 2 退役待审表](../reviews/SLICE-2-RETIREMENT-REVIEW-20261201.md) · [验收](TEST-LOG.md#phase-3d-test-hardening-20261201)。

<a id="phase-3d-test-skill-closeout-20261201"></a>

## 2026-12-01 · Slice 1 文档收口与 Test Skill rev 2.0

以工作树中的 rev 1.13 原文为保真基线，将覆盖规则按 Web、服务端、远端浏览器、模型与 Eval 四个改动域归组。补齐受影响的线上模板和子态、设计对齐验证、可脱敏失败回放与真实模型抽检、事实引文核对及旧 DOM/文案断言退役。两份评审原地归档并补入索引，归档材料中指向 Test Skill 的失效相对路径同步校正。

[Test Skill](../skills/test/SKILL.md) · [评审索引](../INDEX.md#验证阶段与历史) · [文档核验](TEST-LOG.md#phase-3d-test-skill-closeout-20261201)。

<a id="phase-3a-3d-governance-20261202"></a>

## 2026-12-02 · Phase 3a–3d 治理与 Skill 同步

以 Slice 1 文档收口后的工作树为基线，仅更新已授权的治理、开发入口与账本。AGENTS 和 Arch Guard 确立线上 Pilot 兼容保护与未发布内部路径退役的两层边界，并沉淀来源证据、前端投影、鉴权、配额、脱敏及远端浏览器生命周期规则。Planning 增补先归因再修复、生产模板和交互子态、目标运行环境以及同步减法的计划要求。README 和仓库约定同步 Keenway 品牌、Praxis 工程代号、Pilot 状态与现役开发入口。

[Arch Guard](../skills/arch-guard/SKILL.md) · [Planning](../skills/planning/SKILL.md) · [纯文档核验](TEST-LOG.md#phase-3a-3d-governance-20261202)。

同日补充单站点防写死原则。外部站点优化优先使用通用页面观察和 `web-skills/` 站点 Skill，固定操作序列、私有选择器或构造 URL 不得替代当前观察。保留来源确切 URL 与空白会话初始入口的直接打开路径，以及 Guard、来源协议、已审核数据响应绑定、权威核验、结构变化告警与 B1 双重核验。治理条款同时明确模型观察与写能力的启用应遵循 Accepted ADR 和现有契约。[AGENTS](../../AGENTS.md#强制边界) · [Arch Guard](../skills/arch-guard/SKILL.md#执行与安全)。

<a id="docs-archive-and-consolidate-20261202"></a>

## 2026-12-02 · 文档分级留痕与现役规范整理

从本地 `703a00483` 建立独立稀疏文档工作树。六份原件按 Git blob 字节封存，现役入口分别整理视觉、平台、餐厅规则、用户流程和持久接口。八份 Web 阶段复核原地保留，由历史专题导航。ADR 主表、Phase 3d 部署、25 张表的 RLS 边界与 Keenway 品牌定位同步。Golden Scenarios 标题前的五段重复记录已在能力矩阵快照核对，同标题起的正文逐字节保留。

后续与 Slice 2 并行分支合流时，逐项并列保留双方在 INDEX、DEVLOG、TEST-LOG 和 2026-12 月索引的新记录。当前切片为待复核的纯文档分支。[归档登记](../superseded/README.md#2026-12-02-规范快照) · [验收记录](TEST-LOG.md#docs-archive-and-consolidate-20261202)。

同日复核四项现役表述。区分 B1 候选投射与明确选店才触发的同渠道条款读取，明确仅最新一次 departure 的回访资格，补齐照片按需、官网图预热及单次请求上限，对齐回访迁移、备注隐私边界与 Gateway。纯文档复验通过。

<a id="non-eval-test-trim-slice2-20261202"></a>

## 2026-12-02 · Slice 2 非 Eval 测试瘦身与审计

从本地 `703a00483` 净树采集基线，在 `codex/chore-non-eval-test-trim` 上重放到 `764de6173`。Round 10 补上来源分类直接可见性，完整保留跨标签先开／后开两种时序及 Back 恢复。两种时序共用一套服务，各自使用新的 BrowserContext 和 Case，并从两个标签核对零 departure POST。等价 Web 前置、Round 25 两个键盘高度和等值 Save 继续复用。Tabelog 共享夹具构造并保留两个独立反例。

默认单测唯一改动是 `search-continuation-state.test.ts` 核对混合第二批搜索保留已查的 `UNAVAILABLE` 及对应同店证据。每次 Web 运行少启动 7 个 PGlite 和 7 个本机 HTTP 服务。改动测试与共享 helper 物理行数为 Web 5,152 → 5,248，来源 58 → 59，默认单测 33 → 43。审计基线为 197 个非 Eval 文件、37,989 行。输入查位记录及证据的副本与独立预期分离，Slice 2 离线验收完成，删减候选待审。 [审计及逐文件覆盖](../reviews/NON-EVAL-TEST-AUDIT-20261202.md) · [门禁记录](TEST-LOG.md#non-eval-test-trim-slice2-20261202)

<a id="eval-track-c2a-20261202"></a>

## 2026-12-02 · Eval Track C-2a 第一刀

基于 `60782a981` 退役 29 个 Eval 或一次性诊断 TypeScript 文件、12 条组件 allowlist、三个 npm CLI 及一个测试 glob。单来源分阶段探针、旧单步决策回放器和旧暴露集跨 Prompt 纵向比较退出当前入口。保留冻结证据、生产源码、G2/G6 和现役语义与录制。非文档净减 6,296 行，含测试 1,070 行。旧 Eval Skill 和 Browser Read Diagnostics 逐字节封存，现役规范对齐 Phase 3c/3d/3e。 [审计与实删清单](../reviews/EVAL-AUDIT-20261202.md) · [验收](TEST-LOG.md#eval-track-c2a-20261202)


<a id="pglite-test-speedup-track-b-20261202"></a>

## 2026-12-02 · Track B PGlite 预迁移快照

基线 `d2b9eb73c`，实测提交 `607b70560b69e0555e8c2b5b6e64a31bbc7a19bf`。每个测试进程应用真实迁移一次，从空业务库导出不可变 Blob 后关闭模板。每次创建独立内存实例并由调用方关闭，普通入口覆盖 Workspace fixture、Booking Terms fixture、Web Server 测试和 Postgres Runtime 测试。Migration 0006 的两条历史升级用例和迁移失败测试沿用原有入口。Eval Skill 将请求体判定前提校准为“请求体观察完整”。

45 个日期场景的定向试点为 25.604s → 9.414s (-63.2%)，两轮全部通过且业务诊断逐条一致。默认离线套件 111.817s → 66.688s（-40.4%）。验收完成，待合入复核。 [阶段拆分、完整门禁与 Top 12](TEST-LOG.md#pglite-test-speedup-track-b-20261202)

<a id="phase-3e-1-20261207"></a>

## 2026-12-07 · Phase 3e-1 首批延迟与失败恢复

基于 `fc3eb6e42` 的独立 Keenway 稀疏工作树。首批由资格校验接线判断仅余按名称解析的情形，原生发现以 35 秒单来源窗口和无进展条件收敛。回环 Browser Run 的快照与原生表单取证合用隔离世界采样，已稳定页面上的无效完成提议只重读，首卡就绪和批次呈现分别计时。

工作区以 [ADR-0057](../decisions/0057-bounded-first-batch-and-explicit-read-retry.md) 定义同条件显式重试。已预算的只读 Agent 与浏览器模型决策遇到 DeepSeek 传输层 NETWORK 时有一次 600 ms 退避机会，尝试分别计入诊断和预算。状态、浏览器边界和本地验收见 [TEST-LOG](TEST-LOG.md#phase-3e-1-20261207)。


## 2026-12-07 · Phase 3e-1 合入前收口

在 `da42d29d9` 上收紧按店名解析的两卡止损，仅查位请求触发。纯推荐保留事实调查。已有候选全来源失败且 Case 处于 FAILED 时，按钮和明确重试指令用原条件重开调查。开发集 `3e-dev-09` 补齐非餐厅请求的拒答范围。[验证记录](TEST-LOG.md#phase-3e-1-closeout-20261207)

<a id="phase-3e-1-1-20261207"></a>

## 2026-12-07 · Phase 3e-1.1 失败恢复与读取计量热修

基线 `278cb621c`，验收源码 `f70044d4f632751dc19d0ef24859fe8e01dd4b87`。状态为 draft / not integrated。TableCheck B1 接收同页的组合快照和可见控件，先清理旧观察。语义失败后的重试指令和致谢保留原失败，用户重发修改指令才重新解释。传输失败和结构非法的模型提议都给出重发提示，并隐藏旧调查的候选卡。持久化的空补丁保留原失败，真正提交新条件后恢复调查。

EDIT 从用户提交计时，首卡与批次只归属本轮已提交的新调查。REFRESH 从 CHECKING 计时。语义失败直接返回时，READ_FINISHED 使用 Case 失败码。DeepSeek 进行中的外部取消记为不可重试的 CANCELLED。[验证记录](TEST-LOG.md#phase-3e-1-1-20261207)

<a id="phase-3e-2-20261207"></a>

## 2026-12-07 · Phase 3e-2 日本餐厅范围与全国目录

基线 `920bcc253`，离线源码 `94ae5b8e3101e110a30112fd6a47b18010468843`。交付状态为 draft / not integrated。主对话复用语义解释，拒答写入独立事件。已有日本餐厅草稿和候选可继续使用，新 Case 等待用户修改。G1 经现有模型问答返回独立拒答。国家证据和坐标在进入来源读之前核验，Tabelog 公开目录拓展至 47 个都道府县。已有 Case、配额、预约日历只读参数和敏感引文校验继续沿用各自合同。[ADR-0058](../decisions/0058-japan-restaurant-scope-boundary.md) · [验证](TEST-LOG.md#phase-3e-2-20261207)


用户确认 Phase 3e-2 合入发布。Gold5 禁烟条件及两处检索描述残留为既有问题，登记至 [Phase 3e-4](../roadmap.md#phase-3e-4)。本轮沿用原 Prompt。

<a id="phase-3e-3a-20261208"></a>

## 2026-12-08 · Phase 3e-3a 并行查位、单店刷新与访次修改

基线 `95bbb1bb101f156d392afd57df781be57fe35a49`。实施源码 `d9249ee38e6c2652796611001a82a15d1ffb1ceb`，分支待独立审查。每批最多两家在途，来源会话和证据各自绑定。任务级停止回收未完成读取并保留完成项。诊断用脱敏会话关联证据，并记录实际供模型读取的快照。

过期卡只刷新目标店及适用条款，匹配原时刻与人数时进入 B1。其他卡的空位与新鲜度保持原样。EDIT 提交即显示更新中，失败保留输入。满足条件的访次修改从现有候选重新查位，必要时再补搜，保留本次修订已完成结果。推进调查修订并使用新访次意图，旧库存和相关证据失效。理解期和直接查位分别计量，实际补搜才记录 FINDING。

使用本地模拟来源验证。生产供应商调用为 0，线上延迟与可用性仍待独立验证。[实施决策](../decisions/0059-parallel-availability-and-visit-revisions.md) · [验证](TEST-LOG.md#phase-3e-3a-20261208)

<a id="phase-3e-3a-followup-20261208"></a>

## 2026-12-08 · Phase 3e-3a 复审收口

从 `bedaa1ecabc0520761ad3ce5704778e6bb1e81f8` 延续原工作树。实施源码 `27ad810e880ca961b71c7f63a8f563916976b655`。单店刷新在未核实或取消后允许原卡重试。新标签的无选择刷新留在卡片，明确无位时显示不可订。Agent 上下文与动作校验使用同一补搜判断。普通搜索卡只刷新库存，指定店铺沿用新鲜条款，并补读缺失或过期的证据。两个 worker 各自复用同来源的健康浏览器会话，每家仍独立绑定店名和订位链接。[验收记录](TEST-LOG.md#phase-3e-3a-followup-20261208)

<a id="phase-3e-3a-1-20261208"></a>

## 2026-12-08 · Phase 3e-3a.1 查位直达与访次修改热修

基于 `203c915969d3983e01b4a66096b635287cbb538e`，实施源码为 `72c40f1b383df8db1718d2b525b77c06e34f079d`。在来源独占规则之后优先读取本店唯一已核实的门店页。Tabelog 以实际到达页面、页面读取的身份字段及来源实体 ID 复核，错店、缺身份和机器人质询保持未知。原生发现的单来源窗口增至 60 秒。

访次修改优先复查上轮出卡的候选，未知或不支持的候选沉底。首批从排序后的连续直达候选中取最多两家，减少慢店对已知结果的阻塞。提交修改即收起旧卡和旧批次面板。部分来源提示区分业务不支持和来源故障，交接改为 Reservation，费用文案沿用原文。

30 秒保留为上线后云端快测目标。[热修验证](TEST-LOG.md#phase-3e-3a-1-20261208)

<a id="japan-dining-guide-20261208"></a>

## 2026-12-08 · 日本餐厅预约公开攻略

从 `203c91596` 实施并发布 `96a023156`。匿名首页增加页脚入口，攻略沿用 PILOT 页面的字体、配色、页眉和按钮。单条攻略路由在会话校验前返回静态 HTML，完整保留提供的正文。sitemap 公布首页、隐私页和攻略，robots.txt 允许抓取攻略目录并声明 sitemap。[验收记录](TEST-LOG.md#japan-dining-guide-20261208)

<a id="phase-3e-3a-1-review-20261208"></a>

## 2026-12-08 · Phase 3e-3a.1 当前批、来源与登录页复审

从 `86abcfba1` 延续原热修分支。EDIT 按当前展示顺序复查最多两家，历史交付参与候选排序。没有正式展示批时，可用检查记录为中途出卡提供顺序依据。来源路由和路径投影共用当前时刻的已核实门店页判断，开放搜索可以直达符合条件的 TableCheck 页。

配置 Turnstile 的邮箱登录入口在安全检查完成前锁定邮箱提交，保持邮箱输入和 Google 登录可用。回车由原隐藏按钮承接，登录脚本在 Turnstile SDK 前注册成功、过期和失败回调。[复审验收](TEST-LOG.md#phase-3e-3a-1-review-20261208)

<a id="phase-3e-3b-1-20261208"></a>

## 2026-12-08 — Phase 3e-3b.1 读取延迟、模型前缀与页面反馈

- 两路查位 worker 由调查持有。每路跨批复用健康来源会话，门店读取作用域、来源名和 B1 捕获按店清理。终态 SSE、助手回复和配额可先完成，停机仍等待会话收尾。
- Tabelog 初次列表定位与原生发现分别设 25 秒及累计 40 秒上限。列表确认仍需验证地点、检索范围和实际查询切换，并保留来源范围引文。原始链接数不能单独证明是已确认的查询列表，本轮保持该门槛。共享检索规划和 TableCheck 的 60 秒上限维持现有合同。
- 读取循环改用最近 12 条轻量 SQL 摘要，保留完整轨迹导出。单店刷新减少重复状态读和投影，Postgres 连接启用 keepalive。精确绑定的空响应收敛读取，有可见无位提示才给出无位结论。EDIT 记录上一轮明确失败的订位来源供本轮排序与路径投影使用，保留原身份及同店其他有效入口。
- 语义 Prompt v31 把动态项移入 user message。Browser Decision Prompt 28 及 Agent Decision Prompt 33 将稳定数据排在动态上下文之前。Domain、State 及公开接口兼容，无 DB Schema 变更。
- Guide 的桌面标题为两行，CTA 居中。工作区提交追加条件时立即清空输入并显示忙碌状态，失败时恢复草稿。Handoff 按钮双轴居中，费用段落均衡换行。线上延迟和缓存命中率留待授权后的验证。

<a id="japan-dining-guides-20261209"></a>

## 2026-12-09 · 日本餐饮攻略目录与两篇新稿

匿名首页页脚的 Guides 入口打开服务端渲染的攻略目录。预约攻略、团体亲子攻略和无麸质纯素攻略复用原来的页眉、正文列和 CTA 样式。公开路由、目录内链和 sitemap 从同一份攻略列表生成。[验证](TEST-LOG.md#japan-dining-guides-20261209)

桌面端文章标题按行居中，正文保持左对齐。全部攻略使用统一的 Try Keenway 按钮文案。

<a id="phase-3e-3b-2-20261209"></a>

## 2026-12-09 · Phase 3e-3b-2 查位、决策输入和订位确认单

基于 `1364c55e8`。Tabelog 三个已审核日历端点支持无尾斜杠的请求，仍要求原域名、GET、fetch/xhr 和参数约束。五个浏览器预算退出按各自原因归因，人工协助有独立失败码。Chromium 快照只读取一次正文，跳过明确隐藏的节点，保留零矩形容器里的可见内容及原生已选值。

EDIT 保留当前卡片的展示顺序，历史交付店的单次瞬态失败不丢优先级，无有效订位入口的店沉底。查位顺序与发现顺序分别保留，Find more 的拒绝返回当前合法候选。代码直接执行唯一合法收尾或已确定全量的交付，超出目标的候选仍由模型选择。

Browser Decision Prompt 29 按实际可读操作压缩目标。Agent Context 18 / Prompt 34 将候选的稳定字段按发现顺序放在动态 `candidateStates` 之前。工作区收紧输入框反馈和 Handoff。所选时段、餐价、套餐、卡片要求、取消与平台费在同一确认单呈现。引用保留在 Source。[验收记录](TEST-LOG.md#phase-3e-3b-2-20261209)

<a id="phase-3e-3b-3-web-ux-20261209"></a>

## 2026-12-09 · Phase 3e-3b-3 Web 视觉基线与刷新反馈

基于 `add810a49d4a53efbf8c514ae018e44bb56f28c8` 在独立工作树开发。视觉规范新增硬 Token 表，AGENTS.md 要求关键对齐、换行与防溢出有 Chromium 几何断言。工作区样式移到 `workspace-styles.ts`，由原模板继续内联。样式保留原层叠顺序。Saved、已问条目、移除列表和 Handoff 共用已有浅灰底、14px 圆角，保留各视图原有内边距。

主卡可刷新时使用 `Check availability`，Handoff 使用 `Check availability again`。等待期间两处都显示 `Rechecking` 和右侧白圈，沿用原单店刷新链路。输入框预留透明边框，空闲聚焦时显示同色系流光，减少动态效果时用固定细边，发送时保留原忙碌提示。[验收记录](TEST-LOG.md#phase-3e-3b-3-web-ux-20261209)


<a id="phase-3e-4-20261210"></a>

## 2026-12-10 · Phase 3e-4 语义、饮食安全与调查会话

从 `main@f2585823d` 建立独立分支。语义 v32 将静态规则浓缩，Gold5 保留原 15 轮，补查禁烟硬条件和两处修改后的最终检索描述。Round 28 的原始回包和带限定词星期的可用性观察按归档回放。

事实判断 v16 区分普通饮食偏好与医疗安全。引文允许明确的成分排除表达。同页交叉接触免责覆盖接待表述。已证实的 HARD 冲突提前排除，已核实来源仍不能确认的医疗条件按方案 B 展示。首卡、About 与确认单都使用审批的警示色。仍有候选在查时，可以进入第一张新鲜卡的 Handoff。

原生发现继续使用独立的预算和页数回调。健康会话保留在 worker 0，沿用订位链接捕获和静态网络规则。单独启动的原生发现仍自行关闭。常驻验收脚本采用回环鉴权和内存库，并在显式授权后运行。

[验收记录](TEST-LOG.md#phase-3e-4-20261210) · [后续路线图](../roadmap.md#phase-3e-4)

实测后按真实前序草稿离线复算 Gold5。补强具名推荐带明确访次时切到查位，以及显式附近必须写入 AREA。修正验收编译器时间参数和截图路由只拦照片 API。最终两项 Prompt 收口以离线验证，原实测批次和源码 SHA 单独保留。

<a id="phase-3e-4-1-20261210"></a>

## 2026-12-10 · Phase 3e-4.1 核实门店事实复用与固定源复验

从已发布的 `main@33a2d6fd7` 建立独立工作树，冻结源码 `094c254296250cd4b43842e6841d1bbc36c75810`。外层分流和原生事实读取共用同一候选、来源和 HIGH 门店身份判定。定向读能使用本轮绑定页面和现有的商家正文归属、套餐分区及引用验证。条件仍缺证时走原生读取，过期推荐刷新、G1 与 B1 的读入口保留原口径。

语义 v32 明确具体钟点就餐与明确二人关系共同决定目标，即使原话以 recommend 开头。宽时段请求仍按 ADR-0044 判定。原生列表已就绪时向浏览器模型显示 `COMPLETE`，保留模型确认与来源绑定校验。通用 `openSession` 重试未纳入。

登记用例默认 180 秒，原生静态页启用生产 Guard 模拟边界，执行器诊断接入资源评分。两套 Runner 保留原评分口径。[验证记录](TEST-LOG.md#phase-3e-4-1-20261210)

<a id="phase-3e-4-1-cf-hotfix-20261210"></a>

## 2026-12-10 · Phase 3e-4.1 Cloudflare 实盘后的六项热修

Google 提供的 Tabelog 详情页以本页证据核实同店后，沿用同一次身份观察进入查位。无法核实的 Google 入口仍走公开名称搜索。已知无位或本次查位未完成的候选，在相同请求且无需重查时不再阻塞事实读取列表、发现换源与两卡交付。推荐结果和有新空位的候选保留原有事实规则。

搜名阶段重用已观察的搜索控件，只向模型发送当前方法可用的动作。原生目录分类导航保留链接。Tabelog 列表的 25 秒从首页启动完成后计入，仍受目录累计 50 秒和外层预算约束。远端 RPC 外层缓冲为 5 秒，已知错误分类保留，其他 worker 错误输出脱敏原因。切换候选时重置来源操作与模型计数基线。

检索规划 Prompt 7 将过敏、医疗与回避词排除在检索词外，保留正向供给词。事实判断 Prompt 17 明确按已引用的主营类型判断直接医疗冲突。来源准入、操作权限、证据绑定和数据库结构保持原有合同。[分阶段验证](TEST-LOG.md#phase-3e-4-1-cf-hotfix-20261210)

<a id="phase-3e-4-1-browser-closeout-20261210"></a>

## 2026-12-10 · Phase 3e-4.1 FILL 计时与 Cloudflare 会话收口

Cloudflare 首页探针复现了隔离世界 DOM 绑定与 Playwright 填写各自耗时、执行器领取新一段完整超时的问题。现在从目标解析前开始计时，Playwright 只拿剩余时长。若等待已有 CDP 命令耗尽预算，下一步不会开始填写或批准。保留浏览器原生填写、观测目标签名和隔离世界表单凭据核验。失败事件保存脱敏后的 Playwright 首行与固定阶段，拒绝标签 `ACTION_TIMEOUT` 保持原样。

远端 worker 在浏览器断连或当前页面关闭时主动通知代理。停放的 Cloudflare 会话达到 45 秒时从复用池退休。代理看门狗触发时立即让调用方收到失败，同时绕开 RPC 队列通知 worker 发送 `Browser.close`。清理使用预先接好的浏览器级 CDP 会话，调用方显式 `close()` 时等待 worker 退出。

评测目录补记改动类型、上线节点与相应的离线、实盘、哨兵和闭卷入口。本机只读旅程脚本复用 Cloudflare 已有的饮食验收路径。Prompt、Domain、Web UI 与 Guard 读写规则沿用原冻结版本。[分层验收记录](TEST-LOG.md#phase-3e-4-1-browser-closeout-20261210)

<a id="phase-3e-4-1-final-20261210"></a>

## 2026-12-10 · Phase 3e-4.1 Tabelog 默认查位与搜名收敛

本机只读探针证实 `initial_vacancy` 把日期、人数、时段和来源链接放在 `vacancy` 下。适配器将该响应纳入既有最新响应排序，用真实门店 ID、日期、人数和每条链接的路径及参数核对。默认人数不符时，已绑定的日期仍可指导选人。绑定的空响应只有在有明确无座文案时才报告无位。

执行器在当前月份确实缺少目标日期、请求人数已确认且无可用日期导航时提前结束，结果保留未知。Tabelog 搜名只跳过地理证据明确冲突的详情页，保留既有同店身份核验。固定夹具验证默认时段和源链接确实来自 Chromium 捕获的响应。未调整搜名表单、Google 召回、TableCheck 骨架或 Cloudflare 运行机制。[分层验收](TEST-LOG.md#phase-3e-4-1-final-20261210)

<a id="phase-3e-4-2-patch-a-20261216"></a>

## 2026-12-16 · Phase 3e-4.2 Patch A 外测反馈修补

Google 将地点解析到日本境外且本轮没有候选时，首次返回后结束调查，保留 `GOOGLE_LOCATION_OUTSIDE_JAPAN`。工作区用 `readStatus.emptyReason` 展示明确的境外提示。普通空态说明本次未核实到匹配餐厅并给出可调整的条件。越界回复给出两条可直接试用的请求示例，用户紧接着提出另一条越界请求时显示新提示。

Google 在同一读取轮内用已观察的候选重新生成当前事实事件的身份证据与餐厅事实。每轮按 Place ID 保存原始观察，最多保留 64 轮。显式刷新、跨轮读取和缓存未命中仍按原预算请求 Place Details。同步对齐离线 Google 夹具的搜索与详情字段，保留端到端证据和评分断言。数次等待外部响应的测试使用真实刷新事件触发本地模拟传输。

3e-5 补记明显非供人食用的请求应澄清，以及 `nearby:restaurant` 开放推荐的泛快餐连锁过滤。本切片由本地分支待审。[离线验收](TEST-LOG.md#phase-3e-4-2-patch-a-20261216)


<a id="phase-3e-4-2-patch-b-20261216"></a>

## 2026-12-16 · Phase 3e-4.2 Patch B 外测稳定性

普通改条件和显式失败重试使用当前调查的搜店、事实和查位记录判定能否结束。复用候选本身不计为核验，真实空搜索仍可正常收尾。模型的步骤摘要按调查起始版本过滤，轨迹步号保持全任务递增。

Find more 保留上一批，实际交付新结果时才换批。补搜穷尽、被打断和用户停止各有提示。整单过截止无法交付时恢复上一批，用户主动停止且已有当轮可见新卡时保留新卡。已做事实核验、还可查位的新候选能够继续。恢复旧卡时首卡、出批和新增交付均不计旧卡。新刷新清除上一次提示，仍按原时段与同店刷新规则处理。

来源排队使用原有槽位，实际排队只从来源操作时钟扣除。会话建连可取消，成功会话继续沿用整单生命周期。诊断分别统计排队、Cloudflare 建连和初始化子因、用户取消。异常原因入库使用领域登记值。工作基线 `411f83663`，冻结源码 `678da904da0a898a7755c0b15b1e9966eea3f199`。本地待审。[验收](TEST-LOG.md#phase-3e-4-2-patch-b-20261216)


<a id="keenway-share-og-20261216"></a>

## 2026-12-16 · 整批结果分享与公开 OG

当前结果页的 Share 菜单在用户选择复制、X 或 Reddit 后创建链接。服务端校验用户归属、Case 版本和展示状态，在事务内按同用户、同 Case、同版复用快照。迁移 0014 增加启用 RLS 的快照表，随 Case 或账户级联删除。Pilot 只对新链接记录一次 `RESULT_SHARED` 和餐厅数。

公开页显示完整展示批次。标题与标签来自固定地区名、日期、时间、人数和金额值。仅独立来源支持的同店资料可公开，Places-only 店位保留序号与可用的 Maps 链接。医疗条件只显示通用安全提示。旧时段与当时核实时间分开，推荐不会被描述为已查位。公开路由每次验快照，页面与动态 PNG 响应禁止缓存，默认品牌图公开缓存一天。

匿名首页、指南和隐私页共享 OG/Twitter 模板，指南沿用原 canonical。动态 1200×630 图最多取前三家。Docker 最终层配置 fontconfig 和英、日文字体。基线 `271099911`，冻结源码 `844e1cbc7a7a8e2f363de0aa126a1a28405cd3a6`，本地待审。[验收](TEST-LOG.md#keenway-share-og-20261216)

<a id="keenway-share-dialog-20261216"></a>

## 2026-12-16 · 分享弹窗和公开页排版

本地分支待审。沿用上一条的授权、版本和快照规则。新版在 Saved 左侧以分享图标打开居中弹窗，按当前版本生成或复用实际公开链接。可复制或前往 X、Reddit。点关闭键、点击遮罩或按 Esc 退出，已生成的链接仍可用。剪贴板不可写时选中完整链接供手动复制。

打开弹窗时的链接创建和后续分享操作分开记录。服务端仅首次创建快照时记 `RESULT_LINK_CREATED`。当前页面复用同一份分享结果时，复制成功、手动复制事件或点击平台入口首次发生才记 `RESULT_SHARED`。后者统计浏览器分享操作，不能证明用户在平台发布成功。仅打开后关闭不算分享。两个事件均只带 Case 归属和餐厅数，不上报链接、token 或原文。

公开页保留原题目和 OG 数据，按完整人数短语折行。来源链接使用独立的文字与 SVG 箭头，统一间距和中线。未改查询、查位和交接流程。[离线记录](TEST-LOG.md#keenway-share-dialog-20261216)

<a id="keenway-share-visual-polish-20261216"></a>

## 2026-12-16 · Share 双端布局收口

基线 `472b1eed0`，冻结源码 `0dc041dd097dc66523b1e683e5d611b0f5f00fe1`。工作区将 Share、Saved 合成贴齐餐厅卡右边缘的操作组。两个图标使用同一 18px 尺寸和 1.5px 线宽。Saved 显示图标及非零计数，保留可访问名称和提示。触屏两枚按钮各自占 44px，行占位保持 32px。390px 下前三个条件完整可读，末项可横滑查看和编辑。工作区标题默认平衡折行，保留展开和键盘操作。

原生分享弹窗以当前工作区画布为中心，遮罩覆盖全屏。剪贴板拒绝时在独立多行输入区选中完整 URL。复制、取消、焦点恢复和分享事件沿用已有入口。公开分享模板使用 612px 内容列、20px 手机页边距和 15px 正文。日期按日本当地格式呈现，核实时间与时段可能变化的提醒分行，来源箭头与文字对齐。分享快照、公共路由、登录与指南模板及 OG 输出规则沿用基线。[验收](TEST-LOG.md#keenway-share-visual-polish-20261216)

<a id="keenway-share-compact-20261216"></a>

## 2026-12-16 · 工作区分享和收藏按钮、公开页折行

沿用 `0dc041dd0` 的分享流程。工作区按短语保护英文介词和后续短词，保留标题文本、长词折行、展开与键盘操作。Share 和 Saved 使用 32px 浅底圆钮与 16px 图标，间距 6px。触屏热区向外扩展，收藏计数显示时按钮横向伸展。主卡与工具栏共用圆角书签造型。

公开页标题按视口缩放，核实时间和提醒在空间足够时并排显示，窄屏按句折行。分享快照、文案、来源链接及弹窗交互沿用原有逻辑。[验收](TEST-LOG.md#keenway-share-compact-20261216)

<a id="keenway-share-transparent-20261216"></a>

## 2026-12-16 · Share 和 Saved 透明按钮

工作区右侧按钮恢复透明底，鼠标悬停时显示浅色反馈。两个 18px 图标之间留 12px，收藏图标或计数与卡片右边缘对齐。触屏热区高 44px，两侧各分得按钮间隙的 1px。沿用原有圆角 SVG，未改弹窗、标题或公开页。[验收](TEST-LOG.md#keenway-share-transparent-20261216)

<a id="keenway-share-release-20261216"></a>

## 2026-12-16 · Keenway 分享与 OG 发布收口

`be9477743` 已通过双端视觉与交互验收，批准合入、推送与部署。与 `05fe8839d` 的差异仅为文档。最终 [Web 视觉规范](../product/VISUAL-DIRECTION.md) 采用默认透明、悬停反馈的 18px 图标。分享弹窗保留 Copy link、X、Reddit。新增表 `pilot_shared_results` 由启动迁移 0014 建立并开启 RLS。[验收](TEST-LOG.md#keenway-share-release-20261216)

<a id="keenway-og-dining-time-20261216"></a>

## 2026-12-16 · 分享预览的用餐时段

OG 图店名下方改为 `18 Dec · 19:30 JST` 这样的用餐时段，去掉容易让人误解日期已过的 `Past result`。保留右下角 `Availability may have changed` 及无时段时的推荐文案。已有链接无需重新生成。[验收](TEST-LOG.md#keenway-og-dining-time-20261216)
