# 验证日志

早期验证保存在 [2026 年 8–11 月测试日志](TEST-LOG-2026-08-to-11.md)。

<a id="phase-3c-closeout-20261125"></a>

## 2026-11-25 · Phase 3c 主线八项门禁

代码验收提交 `fb9c307a9f1d6f99598fa62ef98dddf3daf4d506`，全部命令在同一净树上执行。依合并锁文件执行 `npm ci`，按 HEAD 精确恢复四份初始 G6 夹具、49 份指定夹具及定向回归发现的 G1 页面和独立评审。dist C1 在 Build 之后将 `src/domains/restaurant/fixtures/booking-handoff/source.json` 复制到 `dist/domains/restaurant/fixtures/booking-handoff/source.json` 再运行。

| 命令 | 结果 | 退出码 | 耗时 |
| --- | --- | ---: | ---: |
| `npm run check:worktree` | 通过，非 cone 稀疏检出 | 0 | 0.177 秒 |
| `npm run test:worktree` | 2/2 | 0 | 2.414 秒 |
| `npm run typecheck` | 通过，后端与浏览器严格类型检查 | 0 | 0.740 秒 |
| `npm run arch:check` | 通过 | 0 | 0.315 秒 |
| `npm run build` | 通过，后端与浏览器构建 | 0 | 0.687 秒 |
| `npm test` | 1,995/1,995 | 0 | 85.723 秒 |
| `npm run test:browser:fixture` | G2 5/5、Chromium 609/609，合计 614/614，另有 G6 159/159 | 0 | 503.335 秒 |
| `PRAXIS_CDP_DIST=1 node --import tsx --test src/harness/browser/cloudflare-cdp-isolation.test.ts` | 4/4 | 0 | 17.142 秒 |

测试使用 Offline、Fixture 和录制回放。模型、网站、真实 PostgreSQL 和预约写入未在门禁中调用。真实 DeepSeek 日期抽测另计有效提议 10/10、编译 9/10。D04 修复后同一批回包离线回放 10/10，新增真实请求 0 次。2026-11-25 局域网 4312 用户走查单列，未纳入门禁分母。规模化 Live Read-only 与 Controlled Live-write 尚待验收。[状态及证据](../STATUS.md#验收证据)

<a id="post-change-verify-20261116"></a>

## 2026-11-26 · Post-change Verify 1.2 合入主线

采用原本地暂存的 Post-change Verify 1.2（2026-11-16 修订，原 stash `4e4691549`）。核对全部相对链接与锚点（`../arch-guard/SKILL.md`、`../test/SKILL.md#验证矩阵`、`../eval/SKILL.md`、`../../INDEX.md#文档治理`、`../../REPOSITORY-CONVENTIONS.md#交付检查`），`git diff --check`、`npm run arch:check` 与 `npm run check:worktree` 通过。纯文档规程更新，不涉及代码或测试改动。

<a id="phase-3d-release-integration-20261126"></a>

## 2026-11-26 — 3d 合入候选验证

- 稀疏树以 `6391688c5` 首次展开 544 个白名单样本，省略 44,336 个历史文件。逐项核对 19 个重叠文件。主线 Migration 0011、ADR-0052/0053/0054、工作树和构建脚本、package-lock、前端与照片模块保留。已提交的历史评测材料无差异。
- `npm run typecheck`、`npm run arch:check`、`npm run build` 和 `npm test` 通过。默认测试 2007/2007。
- `npm run test:browser:fixture` 通过，Chromium 615/615，G6 159/159，均无跳过。
- Chromium 回环新增用例首轮捕获 429，暴露隔离 Worker 早期 Node 文档响应仍缺 GET 和 Retry-After。补齐早期观察后，定向用例通过，保留首轮日志。
- 按 Docker 编译和裁剪顺序在本机隔离运行目录验证。无 typescript 或 tsx 时，已编译生产服务以临时 PostgreSQL 启动，执行主线 Migration 0011 和新增 0012。18 个浏览器 ES modules 提供原始内容，DM Sans 返回正确 WOFF2，未认证照片接口返回 401，生产入口跳转受邀登录，SIGTERM 正常退出。本机无 Docker，未实建 Linux 镜像。
- `npm audit --omit=dev --json` 通过 npm 官方漏洞库完成扫描，退出码 1。汇总为 1 个 high（1 个受影响的直接依赖 `undici@7.25.0`）、0 critical。该依赖的报告列出 29 条公告。锁文件与主线一致，整合切片未做依赖升级。
- 验证范围为 Mock、回环 Chromium、既有 Replay 和本机 PostgreSQL。没有云部署、付费 Live 或 Controlled Live-write。


<a id="phase-3d-3b-pilot-20261126"></a>

## 2026-11-26 — 3B 内测候选验收

实施源码 `40fb11e4fc16a4f912e2abb56c121f587e4973e1`，基于 `945361ee1`，在稀疏整合树完成。仅使用本机 HTTP、PGlite、Chromium、离线模型和来源夹具及专用本机 PostgreSQL。实际云部署和付费 Live 未运行。

| 命令或边界 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,012/2,012，0 失败、取消或跳过 |
| `npm run test:browser:fixture` | 合计 616/616（G2 5/5、其余 Chromium 611/611），另有 G6 160/160。全部 0 失败、取消或跳过 |
| 3B 定向行为 | 6/6，覆盖 OAuth/邮件证明与归因、拒绝零变更、Tokyo 与 UTC 重置、先释放后统计、客户端事件归属与去重、冷归档以及 G1 根外键和逐次 token |
| 裁剪生产 dist | 无 typescript/tsx。20 个浏览器 ES 模块、DM Sans、探活/就绪、照片鉴权、登录/隐私/robots、0011–0013、`public` 应用表 RLS、五条只读运营 SQL、空库匿名归档 CLI 和 SIGTERM 均通过 |
| `npm audit --omit=dev` | `undici@7.30.2`，0 high、0 critical，总计 0 |

真实 Chromium 定向回归覆盖 Enter 提交邮件表单、初始 401 跳转、有效会话打开计划、SSE 普通重连及 CLOSED 鉴权复查，并通过服务端工作区写入实用性、偏好和 B1 回访备注。G6 定向使用生产读取组装和 DeepSeek 适配器，替换供应商传输，核对检索规划和 About 每次用量的根 Case 与原请求任务标识。普通与 About 读取均验证部分旧轨迹清理后按最大步号续写。

首轮增加 B1 反馈时使用了运行机器日期，后续以 Fixture 时钟固定相同的会话和餐厅日期。全量中撤销会话可让其他后台请求先收到 401，最终浏览器用例将终止流的响应和会话复查限定为独立网络条件，同时保留真实 EventSource 和重连。


<a id="phase-3d-3b-followup-20261126"></a>

## 2026-11-26 — 3B 补充回归验收

在源码 `125bb8d42fac8b3c0fea784e6fd79c4b4d8f583b` 的干净稀疏树运行门禁。使用本机 HTTP、PGlite、Chromium 和离线来源夹具。

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,014/2,014 |
| `npm run test:browser:fixture` | 617/617（G2 5/5、其余 Chromium 612/612），G6 160/160 |
| `npm audit --omit=dev` | 0 项漏洞，含 0 high 和 0 critical |

Chromium 真实点击后在同一浏览器任务内刷新，随后在 PGlite 核对两个主答案。B1 与实用性均使用实际写入接口验证备注修改保留主答案，以及无备注重发保留最后备注。503 时仍可从首页提交新计划，401 走现有登录跳转。

并发回归暂停上一轮结算，直到同一 Case 的刷新开始。旧版将上一轮写成 `SEARCHING`。修复后第一轮仍为 `PRESENT_RESULTS`，交付数与 Google 计数正确，刷新只计本轮用量。分别覆盖轨迹步号和累计计数两条路径。首轮默认门禁的浏览器静态导入环已通过复用工作区请求回调消除，最终全量为 0 失败、取消或跳过。

<a id="phase-3d-pilot-closeout-20261128"></a>

## 2026-11-28 · 3d PILOT 收尾验收

在 `codex/feat-3d-release-integration` 的稀疏工作树验证基于 `70f9d0bcb` 的收尾改动，状态为 draft / not integrated。验收使用 Offline、Fixture、既有录制和本机 Chromium。

| 命令 | 本轮结果 |
| --- | --- |
| `npm run check:worktree` | 通过，非 cone 稀疏检出 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,015/2,015，0 失败、取消或跳过 |
| `npm run test:browser:fixture` | 619/619（G2 5/5，其余 Chromium 614/614），G6 160/160。全部 0 失败、取消或跳过 |

首轮浏览器门禁 618/619。C1 后续读取停留在 `PENDING`，入口以退出码 1 结束，G6 未运行。定向运行复现同一断言。旧回环夹具将多条 CDP 连接转发给同一个 Chromium 进程，健康读取结束时执行的真实 `Browser.close` 关闭了后续连接共用的浏览器。夹具改为每条连接启动独立 Chromium，保留生产关闭行为与原有断言。完整 C1 定向复验 5/5，六项门禁复验退出码均为 0。

覆盖 CDP 会话清理、首卡耗时和结束数据、认证页表单与视觉不变量、PILOT 两类反馈及 SSE 重连。另用本机 Chromium 在 `1440×900` 和 `390×844` 各查看 5 张临时截图，检查登录页、邮箱与验证码聚焦及无效提交态、工作区和隐私页。未发现横向溢出、重叠、裁剪或原生校验气泡。截图保存在工作树外。

真实 Linux Docker 镜像、Cloudflare Workers Paid 容器部署、真实 Google OAuth、真实 Resend 邮件及部署后容器内 3 次串行只读探针均待上云验证。本轮未执行 Live API 调用或 Cloudflare Browser Run 网络请求。

<a id="phase-3d-sse-resume-20261129"></a>

## 2026-11-29 · 3d 同 Plan SSE 恢复验收

在 `codex/feat-3d-release-integration` 稀疏工作树验证基于 `0c6106ded` 的修复。390×844 Chromium 夹具新增三条回归，分别覆盖普通切回前台、POST 响应等待中切回前台，以及旧流为 `CLOSED` 时在同 Plan 发消息。前两条使旧流保持 `OPEN` 但丢弃快照。三条均确认 POST 只返回加载态，旧连接关闭且只有一条替代连接，新流送达的结果渲染为卡片。修复前，三条均等不到新的 `/events` 响应。

| 命令 | 最终结果 |
| --- | --- |
| `npm run check:worktree` | 通过，非 cone 稀疏检出 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,015/2,015 |
| `npm run test:browser:fixture` | 622/622（G2 5/5、其余 Chromium 617/617），G6 160/160 |

首轮浏览器门禁通过 616/622，六条 Round 27 用例在动态导入 `closeStream` 时失败。恢复原有导出后，六条既有用例和三条新回归定向复验 9/9。最终源码顺序复跑全部门禁，失败、取消、跳过均为 0。Round 23 的五秒提示、Round 25 的相册恢复及 PILOT 的重连埋点也通过全量复跑。

验收使用离线夹具和本机 Chromium。手机真机复验待完成。

<a id="keenway-runtime-deploy-20261130"></a>

## 2026-11-30 · Keenway 运行与部署更名验收

在 `codex/feat-3d-release-integration` 稀疏工作树验证基于 `75a4bda41` 的改动。对 `wrangler.toml`、`deploy/`、`Dockerfile`、`.env.example`、`package.json`、`src/` 和 `scripts/` 递归扫描旧环境变量、四种旧 Cookie、旧自定义头及 Worker、容器和协调器名，匹配 0。Postgres 迁移文件逐字一致。用本机夹具核对 Worker 绑定、协调实例、容器变量转发及客户端 IP 头覆盖，并核对公开根证书与镜像配置。

| 命令 | 结果 |
| --- | --- |
| `npm run check:worktree` | 通过，非 cone 稀疏检出 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,015/2,015 |
| `npm run test:browser:fixture` | 622/622（G2 5/5、其余 Chromium 617/617），G6 160/160 |

六项门禁均以退出码 0 结束，失败、取消和跳过均为 0。验收使用 Offline、Fixture、既有录制和本机 Chromium。未构建完整 Linux 镜像、部署 Worker 或调用真实数据库和 Live 供应商。

<a id="keenway-turnstile-profile-20261130"></a>

## 2026-11-30 · PILOT 邮箱验证保护与账号展示验收

在 `codex/feat-3d-release-integration` 稀疏工作树验证基于 `ec8b8e27f` 的改动。新增两条服务端回归和桌面、移动两个浏览器用例，并扩展已有 Google 与邮箱联登回归。定向运行 5/5。编译后的服务在缺少生产 Turnstile 密钥对时以退出码 1 结束，启动日志记录 `stage=ENV` 和 `TURNSTILE_CONFIG_REQUIRED`。

回归覆盖 Siteverify 拒绝、非 200、域名缺失或不匹配、超时和成功。拒绝路径发信及邮件额度预留均为零。浏览器确认无需 token 即可提交 Google 登录，新账号及旧占位账号按约定取名。登录页和邮件重试页的控件与 CSP 一致。

| 命令 | 结果 |
| --- | --- |
| `npm run check:worktree` | 通过，非 cone 稀疏检出 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,017/2,017 |
| `npm run test:browser:fixture` | 624/624（G2 5/5、其余 Chromium 619/619），G6 160/160 |

六项门禁均为退出码 0。目检 `1440×900` 和 `390×844` 共六张本机 Chromium 截图，登录按钮可见可点，页面无横向溢出，侧栏长名省略和头像首字母正确，空态文案居中。截图保存在工作树外。截图拦截了第三方脚本，实际 Turnstile 控件和云部署待实测。


<a id="keenway-dead-session-retirement-20261130"></a>

## 2026-11-30 · 浏览器死会话退役验收

在 `codex/feat-3d-release-integration` 稀疏工作树验证基于 `20fc3adab` 的修复。五条新增回归在旧版均复现失败，修复后执行器与本机 CDP 定向套件共 89/89 通过。覆盖直接响应捕获失败、下一候选换会话并继续读、直接结算失败、跨来源停放与取回、HTTP 429 归类，以及迟到 worker 回包。首轮定向复跑中，429 夹具的进程级冷却影响了四条模拟时钟用例。将该用例放在同文件末尾后，定向与全量回归均通过。

| 命令 | 结果 |
| --- | --- |
| `npm run check:worktree` | 通过，非 cone 稀疏检出 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,021/2,021 |
| `npm run test:browser:fixture` | 625/625（G2 5/5、其余 Chromium 620/620），G6 160/160 |

六项门禁均以退出码 0 结束，失败、取消和跳过均为 0。门禁期间源码与测试一致，两处既有侧栏改动保留在未暂存区。本次证据来自 Offline 与本机 Fixture，修复后的线上 Cloudflare Browser Run 仍待复验。

<a id="keenway-cdp-control-batch-20261130"></a>

## 2026-11-30 · CDP 控件批量观察验收

同一离线页面经本机回环转发至真实 Chromium，每轮返回 531 个控件。记录实际 CDP 请求总数，括号内为其中的 `Runtime.releaseObject`。

| 运行方式 | 第一轮 | 第二轮 |
| --- | ---: | ---: |
| 改前源码 | 9,937（1,688） | 10,466（2,218） |
| 改后源码 | 7（2） | 7（3） |
| 改后 `dist/` | 7（2） | 7（3） |

`check:worktree`、`typecheck`、`arch:check`、`build` 均通过。源码 Chromium/CDP 定向回归 15/15，编译产物同一大 DOM 夹具 1/1。覆盖开放 Shadow DOM、`display: contents`、隐藏控件、提示去重、日期、选项和 combobox 回读、跨轮节点身份、文档切换，以及点击、填入、选择和拒绝已替换的同名节点。全量运行发现两条旧测试仍在逐句柄 API 注入故障。将注入移到浏览器 DOM 入口后，日历与控件观察套件 12/12，继续验证脱离节点被丢弃且已连接控件的读取错误向上传播。证据为 Offline / 本机回环 Fixture，云端时延未实测。

<a id="keenway-plan-title-sidebar-20261130"></a>

## 2026-11-30 · 计划标题与侧栏验收

Chromium 定向测试 4/4。验证标题自然折行、两行截断、触控和键盘展开收起、视口变化重测、短标题不可点、切换计划后重置。移动抽屉在 `390px` 时为 `208px`，在 `320px` 时约 `179.2px`。PILOT 的头像与用户名、提示和登出在 `1440px`、`390px`、`320px` 视口居中，长名字省略，无横向溢出。核对这些尺寸的本机截图，均保存在工作树外。

| 命令 | 最终结果 |
| --- | --- |
| `npm run check:worktree` | 通过，非 cone 稀疏检出 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,021/2,021 |
| `npm run test:browser:fixture` | 627/627（G2 5/5、其余 Chromium 622/622），G6 160/160 |

六项门禁均以退出码 0 结束，失败、取消和跳过均为 0。首轮浏览器门禁在已发现两条陈旧的 CDP 故障注入后中止，调整夹具后完整重跑。验收使用 Offline、既有录制和本机 Chromium / CDP 夹具，线上 Cloudflare 容器与 Browser Run 表现仍待实测。


<a id="keenway-browser-operation-timing-20261130"></a>

## 2026-11-30 · 浏览器操作分段计时验收

基于 `562b6a3ec` 在 `codex/feat-3d-release-integration` 稀疏工作树验证。新增定向回归 2/2。通过实际执行器事件与 PGlite 核对会话建立、导航、快照、控件观察、等待和固定标签计数。带敏感文本的失败仍正确计数，24 条不同的未知明细只累计到 `OTHER`，同计划下一次未运行浏览器的读取不产生 `browserOps`。来源健康事件照常入库。

探针夹具验证四段耗时与控件数。打开会话失败时只报告已尝试的阶段，观察控件超时保留该步耗时，错误输出只有阶段和固定码。编译入口关闭付费开关时以预期的退出码 1 结束。

| 命令 | 结果 |
| --- | --- |
| `npm run check:worktree` | 通过，非 cone 稀疏检出 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,023/2,023 |
| `npm run test:browser:fixture` | 627/627（G2 5/5、其余 Chromium 622/622），G6 160/160 |

六项门禁均以退出码 0 结束，失败、取消和跳过均为 0。门禁使用 Offline、本机 PGlite、Chromium 和回环 CDP 夹具。线上 Cloudflare Browser Run 的分段耗时待实测。

<a id="keenway-tabelog-query-selection-performance-20261201"></a>

## 2026-12-01 · Tabelog 查询选中状态解析验收

同一持久稀疏工作树从 `fee0b15b1` 开始。语义测试在基线实现上 6/6，优化后四组定向测试 21/21。新增断言覆盖 ID 的文档顺序与重复匹配、首个可见 `label for`、包裹标签、祖先 ARIA 和直接标题、可见直接选项、原对象更新后的日期/人数冲突与最新空位回包。测试无固定性能毫秒阈值。

### 本机解析微基准

macOS arm64，Node `v24.4.1`。基线为 `fee0b15b1`，修复版用相同工作树、依赖、录制回包和目标。按原样拼接录制 `outlet-a-before.html` 的 1/2/3 份，大小分别为 137,057 / 274,114 / 411,171 字节。每版用三个独立进程，各尺度每项先等量热身，计时只包住同步函数执行，表中取三次中位数。源文件 SHA-256 为 `e79e742547b8ac3ceafa3ee617204c0257abb85c43dfcc56f749e1d6500d2df4`。每项每个尺度的前后输出哈希一致。

| 项目 | 1× 前 → 后（ms） | 2× 前 → 后（ms） | 3× 前 → 后（ms） | 3× / 1× 前 → 后 |
| --- | ---: | ---: | ---: | ---: |
| 选中状态解析 | 158.737 → 1.580 | 620.574 → 3.147 | 1384.459 → 4.822 | 8.72× → 3.05× |
| 完成判定 | 477.540 → 3.675 | 1878.447 → 7.245 | 4148.286 → 10.619 | 8.69× → 2.89× |

### 六项门禁

| 命令 | 结果 | 退出码 |
| --- | --- | ---: |
| `npm run check:worktree` | 通过，`sparse: true` | 0 |
| `npm run typecheck` | 通过 | 0 |
| `npm run arch:check` | 通过，禁止依赖 0 | 0 |
| `npm run build` | 通过 | 0 |
| `npm test` | 2,026/2,026 | 0 |
| `npm run test:browser:fixture` | Chromium 627/627（G2 5/5，其余 622/622），G6 160/160 | 0 |

失败、跳过、取消均为 0。门禁使用 Offline 与本机 Chromium 夹具，另复用已有来源 HTML 和回包。Cloudflare Browser Run 的线上时延与实际结果交付待验证。

<a id="keenway-remote-public-query-click-20261201"></a>

## 2026-12-01 · 远程公开查询点击恢复验收

基线 `ae4b4f65d` 的定向反例复现了跨 worker 丢失点击阶段与超时分类。修复后错误/执行器定向用例 88/88，真实隔离 worker 回环 CDP 及 PGlite 埋点定向用例 3/3。

| 用例 | 本机观察 |
| --- | --- |
| 持续遮挡 | `BEFORE_DISPATCH`、`ACTION_OBSTRUCTED`，首次失败时目标结果页收到 0 个请求，会话保持存活 |
| 清除遮挡后继续 | 同一 worker/CDP 会话恢复一次并重新观察，之后目标收到恰好 1 个 GET，到结果页，Guard 留下含具名按钮字段的 `formSubmission` |
| 先遮挡后派发，结果导航挂起 | 回环确认真实命中遮挡后再清除，目标收到 1 个 GET。主文档导航事件固定为 `AFTER_DISPATCH`，错误为 `ACTION_POST_CLICK_TIMEOUT` / `BROWSER_TIMEOUT`，会话关闭，恢复与重提次数均为 0 |
| 脱敏与零 PII 计数 | 多行 Playwright 诊断的 DOM、URL、邮箱和测试 secret 未进入传输详情或模型历史。PGlite 落库核对 8 个固定拒绝标签，未知明细仍汇总到 `OTHER` |

| 命令 | 结果 | 退出码 |
| --- | --- | ---: |
| `npm run check:worktree` | 通过，`sparse: true` | 0 |
| `npm run typecheck` | 通过 | 0 |
| `npm run arch:check` | 通过，禁止依赖 0 | 0 |
| `npm run build` | 通过 | 0 |
| `npm test` | 2,031/2,031 | 0 |
| `npm run test:browser:fixture` | Chromium 629/629（G2 5/5，其余 624/624），G6 160/160 | 0 |

全部门禁零失败、零跳过、零取消。覆盖为 Offline、PGlite 和本机 Chromium 回环 CDP。线上环境的耗时节省及超时分布待部署后实测。

<a id="keenway-form-submit-deadline-20261201"></a>

## 2026-12-01 · 公开 GET 表单提交截止验收

基线 `433cdb0330`。Offline 假时钟验证 `prepareNavigation(..., 20_000)` 后表单预算仍上限 10 秒，首跳消耗 4 秒后余下 6 秒。原 8 秒子资源契约继续覆盖。真实隔离 worker 连接本机回环 Chromium，表单预算 1.5 秒、点击上限 5 秒。

| 夹具 | 验证结果 |
| --- | --- |
| 凭证不匹配或取证回包挂起 | 源站结果地址收到 0 个请求，点击正常返回，会话仍可用。分别计一次 `FORM_EVIDENCE_BLOCKED` 和 `FORM_EVIDENCE_TIMEOUT` |
| 首跳挂在响应头之前 | 源站收到 1 个请求，Guard 先于点击上限中止。点击正常返回，会话仍可用，计一次 `ROUTE_FETCH_HEADERS` |
| 302 终跳挂在响应头之前 | 首跳和终跳各收到 1 个请求。Guard 在当前点击 RPC 内关闭隔离 context，计一次 `REDIRECT_WAIT` |
| 302 终跳返回响应头及部分正文 | Chromium 已触发主框架 commit，正文持续挂起。首跳和终跳各收到 1 个请求，Guard 仍关闭隔离 context，计一次 `REDIRECT_WAIT` |
| 正常 302 | 首跳和终跳各收到 1 个请求，完成导航。等待超过原截止时间后仍可读，会话未迟到关闭，阶段失败计数为空 |
| PILOT 埋点 | PGlite 验证 `POST_CLICK_STAGE` 聚合固定标签和 `OTHER`，未知明细未落库。Guard 正常返回的失败阶段未生成 `REJECTED` |

所有主动终止场景各只有一次点击，零重试、零恢复。隔离 context 关闭在本机 CDP 消息中核对。验收仅使用 Offline、PGlite 和本机 Chromium 夹具。线上卡点分布、耗时和实际结果交付待重新部署后实测。

| 命令 | 结果 | 退出码 |
| --- | --- | ---: |
| `npm run check:worktree` | 通过，`sparse: true` | 0 |
| `npm run typecheck` | 通过 | 0 |
| `npm run arch:check` | 通过，禁止依赖 0 | 0 |
| `npm run build` | 通过 | 0 |
| `npm test` | 2,035/2,035，零失败、跳过和取消 | 0 |
| `npm run test:browser:fixture` | Chromium 635/635（G2 5/5，其余 630/630），G6 160/160，均零失败、跳过和取消 | 0 |

<a id="keenway-workspace-scroll-distance-20261201"></a>

## 2026-12-01 · 桌面工作区滚动与候选卡片距离验收

基线 `a3a4c03064` 的定向 Chromium 检查分别复现了工作区右边缘未到窗口边界、地点距离文案缺失。修复后，390 / 960 / 1440px 的工作区和距离文案定向用例 4/4。距离用例覆盖地点标签优先、设备定位、区域文本回退、`nearby` 与旧视图缺少距离基准。

1440×900 本机夹具将传统滚动条固定为 15px。侧栏展开和收起时，滚动容器右边缘均为 x=1440，滚轮使容器 `scrollTop` 从 0 增至 149。卡片和输入区左右边缘分别同为 526/1138 与 414/1026，宽度 612px。显示夹具错误信息时，提示与卡片左右对齐。目视复核桌面两种侧栏状态的滚动截图及 390×844 的卡片和条件编辑截图，确认阴影侧缘、卡片和输入区对齐。截图与日志为临时本机证据，验收范围为 Offline 和本机 Chromium 夹具。

`browser-architecture.test.ts` 的公开 DTO 结构检查与 `slot-selection.test.ts` 定向执行合计 4/4。 首轮全量 Chromium 635/636，唯一失败是 Round29 桌面错误提示仍断言旧的 14px 横向内边距。按本切片的 24px 桌面规格同步该断言并保留移动端 14px，定向复测 2/2。默认测试的生产代码和输入在首次通过后未变，随后改动仅影响独立的浏览器夹具。

| 命令 | 结果 | 退出码 |
| --- | --- | ---: |
| `npm run check:worktree` | 通过，`sparse: true` | 0 |
| `npm run typecheck` | 通过 | 0 |
| `npm run arch:check` | 通过，禁止依赖 0 | 0 |
| `npm run build` | 通过 | 0 |
| `npm test` | 2,035/2,035，零失败、跳过和取消 | 0 |
| `npm run test:browser:fixture` | Chromium 636/636（G2 5/5，其余 631/631），G6 160/160，均零失败、跳过和取消 | 0 |

<a id="keenway-before-navigation-form-evidence-20261201"></a>

## 2026-12-01 · 导航暂停前的表单凭证验证

之前的隔离 worker 诊断在 100、175、250ms 单程延迟下复现 12/12 次取证超时。当前定向隔离 CDP 回归 10/10，包含 175ms 单程延迟下的具名按钮与 Tabelog 点击写入 `sw` 两个正例，结果端每例收到一个请求，并产生有效 `formSubmission`。暂扣私有 binding 时，保持超时及目标零请求。

`observed-get-form.test.ts` 4/4，两种传输均覆盖原生弹窗、一次性消费、两个程序化 FormData 伪造弹窗、同文档再次观察后仍拒绝未批准输入，及已捕获的 FormData 不能放行普通导航。独立 Guard 契约 73/73。以上为本机测试，线上 Cloudflare 效果待验证。

<a id="keenway-pilot-feedback-turnstile-20261201"></a>

## 2026-12-01 · PILOT 结果页、Turnstile 与整体验收

Turnstile 定向 PGlite/HTTP 测试 2/2，实际结构化日志覆盖空白及缺失 token、域名不匹配、服务端拒绝、HTTP 503、超时和网络错误。夹具验证白名单与未知码折叠、去重和八项上限，日志无原 token、密钥、IP、邮件或上游域名。桌面 1440×900 与移动 390×844 的本机 Chromium 截图均复核，结果卡正常显示且无实用性提问或横向溢出。

浏览器回归使用本机夹具。Turnstile 使用本机替代传输。线上 Cloudflare Browser Run 与真实 Siteverify 仍待重新部署后检验。

PILOT 定向浏览器 6/6，保留登录、预订回访立即刷新、遥测两种失败下的搜索与 About、以及移动端配额的断言。对应等待点改为结果卡片，并验证退役模块不存在。

| 命令 | 结果 | 退出码 |
| --- | --- | ---: |
| `npm run check:worktree` | 通过，`sparse: true` | 0 |
| `npm run typecheck` | 通过 | 0 |
| `npm run arch:check` | 通过，禁止依赖 0 | 0 |
| `npm run build` | 通过 | 0 |
| `npm test` | 2,035/2,035，零失败、跳过和取消 | 0 |
| `npm run test:browser:fixture` | Chromium 638/638（G2 5/5，其余 633/633），G6 160/160，均零失败、跳过和取消 | 0 |

<a id="phase-3d-closeout-20261201"></a>

## 2026-12-01 · Phase 3d 收尾验收

代码基线 `877f2f84e`。以下 Offline / Fixture / 录制回归门禁在合并本地 `main` 的 `cfbb8e55f659968694f295e8d959a0518727f501` 上运行，最终收尾提交记入实际结果。

| 命令 | 结果 | 退出码 |
| --- | --- | ---: |
| `npm run check:worktree` | 通过，`sparse: true` | 0 |
| `npm run typecheck` | 通过 | 0 |
| `npm run arch:check` | 通过，禁止依赖 0 | 0 |
| `npm run build` | 通过 | 0 |
| `npm test` | 2,035/2,035，零失败、零跳过、零取消 | 0 |
| `npm run test:browser:fixture` | Chromium 638/638（G2 5/5，其余 633/633），G6 160/160，均零失败、零跳过、零取消 | 0 |

Live Cloud 部署采用用户于 2026-12-01 提供的手工实测证据。线上 Google OAuth、邮箱验证码 + Turnstile 及案例 `restaurant:4d496d8a3e2ec53577cb0d1b` 的搜索到卡片交付均通过。本次收尾未发起线上调用。独立容器内三次串行入口探针、规模化 Live Read-only 和 Controlled Live-write 各自待验。[线上结果与 Phase 3e 范围](../STATUS.md#live-cloud-部署与手工实测)

<a id="phase-3d-test-hardening-20261201"></a>

## 2026-12-01 · 浏览器门禁分层与覆盖审计

Slice 1 代码与完整门禁验收从净树 `6184d1dfe` 量基线后实施。工作树合同 2/2，Offline 2,034/2,034，Web 235/235，来源 331/331，完整 Chromium 566/566，G6 160/160。失败、取消及跳过均为 0。

少跑 82 条浏览器旅程。Web 开发门禁墙钟下降 24.4%（210.63s → 159.24s），完整浏览器门禁下降 12.9%（525.34s → 457.78s）。测试及共享 helper 合计净减 4 行。

[实测、前后数据及验证边界](../reviews/WEB-TEST-HARDENING-20261201.md#测量与验收)。

<a id="phase-3d-test-skill-closeout-20261201"></a>

## 2026-12-01 · Slice 1 文档收口核验

按当前工作树 Test Skill rev 1.13 原文逐条核对 rev 2.0。基线 SHA-256 为 `890c3758b6868215d933017658e43993d76d97f0243493a5a760d228e063b736`。既有标题锚点、规则正文、矩阵与运行边界均保留。验证出入链接、评审索引与账本锚点，并比较本轮前后的代码 diff 和评审原文字节。

`npm run check:worktree`、`npm run arch:check`、`git status -sb`、`git diff --check` 均通过。本条只记录纯文档核验，代码与完整测试结果见上方 Slice 1 验收。

[开发记录](DEVLOG.md#phase-3d-test-skill-closeout-20261201) · [Test Skill rev 2.0](../skills/test/SKILL.md)。

<a id="phase-3a-3d-governance-20261202"></a>

## 2026-12-02 · Phase 3a–3d 治理同步核验

本条仅记录纯文档验证，与此前 Slice 1 代码、完整浏览器门禁及 Test Skill rev 2.0 收口验收分开。以开工工作树原文和 SHA-256 核对 AGENTS、Arch Guard 与 Planning 的旧条款及标题锚点。核对新增或修改的出链与现役跨 Skill 引用。授权范围外的文件、未跟踪文件及暂存区保持开工时的字节内容，三份账本仅追加本轮记录。

`npm run check:worktree`、`npm run arch:check`、`git status -sb`、`git diff --check` 均通过。此前测试和线上证据继续按各自的验收记录查阅。

[开发记录](DEVLOG.md#phase-3a-3d-governance-20261202)。

同日补充的站点通用性原则为纯文档变更。核验 AGENTS 仅追加一条，Arch Guard 仅新增站点条款、更新日期和能力启用表述，保留既有条款和标题锚点，并检查 ADR 与账本链接。按源码差异及新增 fixture 的 SHA-256 核对 Slice 1 已验源码，完整离线与浏览器结果沿用 [Slice 1 验收](#phase-3d-test-hardening-20261201)。

<a id="docs-archive-and-consolidate-20261202"></a>

## 2026-12-02 · 文档分级留痕核验

`check:worktree`、`arch:check`、`git status -sb` 和 `git diff --check` 均通过。基线锁定 `703a00483`。对该提交逐字节核对六份归档及 SHA-256，按原路径解释快照中的相对链接。复查现役文档、转接页及现有入链，未发现新增断链。快照原路径已有六条失效引用留作历史。排除范围、Accepted ADR 正文、历史视觉稿和代码零差异，三份现役账本仅追加。排除文件 [Task Runtime](../architecture/TASK-RUNTIME.md#schema-版本) 的早期 Pilot 前提仍属于遗留。

经迁移源码核对，25 张已建表与 0013 的 RLS 应用范围完全一致，服务端归属核验单列。此次核验仅适用于文档与架构守卫。后续合流保留 Slice 2 在 INDEX 和三份现役账本的各自新增条目。[开发记录](DEVLOG.md#docs-archive-and-consolidate-20261202) · [快照与 SHA-256](../superseded/README.md#2026-12-02-规范快照)。

精度修正纯文档复验通过。按源码与 ADR-0054 核对四项边界，复查新增相对链接，六份封存原件与基线逐字节一致。 `check:worktree`、`arch:check` 与 `git diff --check` 均退出 0。

<a id="non-eval-test-trim-slice2-20261202"></a>

## 2026-12-02 · Slice 2 非 Eval 测试验收

在基于 `764de6173` 的净提交 `bc5d5ab48` 顺序复验。改前数据来自干净 `703a00483`。默认 Node 并发 9，普通 Chromium 并发 4，G2 与 G6 各自串行。

- 改前 → 改后墙钟为 Web 147.613s → 163.799s，来源 322.088s → 325.915s，完整 fixture 456.924s → 491.216s，默认离线 102.665s → 103.906s。
- `check:worktree`、`typecheck`、`arch:check`、`build`、`test:worktree`、`npm test`、三个 Chromium 入口及提交范围 `git diff --check` 均退出 0。工作树合同 2 项，默认离线 2034 项，Web 234 项，来源 331 项，完整 565 Chromium ＋ 160 G6。各入口 0 失败、0 跳过、0 取消。
- 来源分类直接可见、跨标签开页两种时序与 Back 恢复、第二批搜索保留已有查位记录及证据均有定向通过证据。实际文件生命周期确认 Web 与来源无交集，并集等于完整 Chromium，G2 三文件独占。 [对比与逐文件数据](../reviews/NON-EVAL-TEST-AUDIT-20261202.md) · [开发](DEVLOG.md#non-eval-test-trim-slice2-20261202)

本轮收口修正。输入用 `structuredClone` 分别复制查位记录和证据，原对象作为独立预期。仅在测试中临时把输入旧证据的 `sourceUrl` 改为 `about:blank`，`next.readEvidence` 的内容断言按预期失败（退出 1）。撤销注入后同一用例 1/1 通过（退出 0）。

`bc5d5ab48` 是九项 npm 门禁的实测提交，`b4b813eb2` 此后仅更新四份文档。此轮只改一个默认单测与文档，沿用 `bc5d5ab48` 的三套 Chromium 入口与 G6 结果。本轮依次运行 `check:worktree`、`typecheck`、`arch:check`、`build`、`test:worktree`、`npm test`，均退出 0。工作树合同 2 项，默认离线 2,034 项，均为 0 失败、0 跳过、0 取消。

<a id="eval-track-c2a-20261202"></a>

## 2026-12-02 · Eval Track C-2a 离线验收

基于净提交 `b16a6b3bc` 顺序离线复验。`check:worktree`、`typecheck`、`arch:check`、`build`、`test:worktree`、`npm test`、语义 fixture、公开空模板预检、G2 定向、完整浏览器及 `git diff --check` 均退出 0，失败、跳过、取消均为 0。

- 工作树合同 2/2。默认离线 1,995/1,995，104.118s；历史 `bc5d5ab48` 103.906s / 2,034 项、`60782a981` 120.871s / 2,034 项分别保留，单次差值不能单独归因。同 SHA 首轮仅原有 Tabelog document 429 冷却用例失败（open 3，预期 2），未修改断言，保留输出后原样复跑。架构守卫 0 违规、0 陈旧条目。
- 语义 fixture 15/15 turn；仅用仓库内公开空模板 preflight，为 `READY_FOR_ANNOTATION`，0 sessions、0 turns、0 issues。G2 定向 5/5。
- 完整浏览器 459.984s，Chromium 565/565（含 G2 5），G6 160/160、40.154s。 [审计](../reviews/EVAL-AUDIT-20261202.md) · [开发](DEVLOG.md#eval-track-c2a-20261202)

已校准网络审计的四类判定、录制与 Replay 的两层状态及 Holdout 的 Gold5 引用，相对实测提交 `b16a6b3bc` 仅改文档，复用全部离线与浏览器门禁。


<a id="pglite-test-speedup-track-b-20261202"></a>

## 2026-12-02 · Track B PGlite 快照离线试点与门禁

基线净树 `d2b9eb73c`、推广后的实测净提交 `607b70560b69e0555e8c2b5b6e64a31bbc7a19bf`。同一机器按入口顺序运行，Node v24.4.1，默认套件沿用 Node 的默认并发以及相同的逐文件计时器，Chromium 普通阶段并发 4、G2 独占并发 1。未加载 `.env`，仅用内存 PGlite 和本机离线夹具。原始日志及计时明细位于 `/private/tmp/praxis-pglite-track-b-20261202.cwOiC4` 的 `baseline/`、`pilot/` 和 `final/`。

日期试点 25.604s → 9.414s (-63.2%)，两轮均 45/45，业务诊断记录逐条一致。下表单位 ms，依次列累计 / 中位 / 最大 / 首例。业务等待包含读取结算，试点建库总耗时包含子阶段，表内子项勿重复相加。每例的业务时钟和独立断言保留。

| 阶段 | 基线 | 试点 |
| --- | ---: | ---: |
| 新建 PGlite / 模板 | 19746.72 / 430.42 / 701.23 / 701.23（n=45） | 709.38 / 709.38 / 709.38 / 709.38（n=1） |
| 真实迁移 | 1694.95 / 37.33 / 46.78 / 46.78（n=45） | 46.81 / 46.81 / 46.81 / 46.81（n=1） |
| 模板快照导出 | — | 18.95 / 18.95 / 18.95 / 18.95（n=1） |
| 模板关闭 | — | 1.12 / 1.12 / 1.12 / 1.12（n=1） |
| 从快照加载实例 | — | 4632.86 / 99.60 / 150.84 / 105.17（n=45） |
| 建库总耗时（含首例模板） | — | 5409.51 / 99.60 / 881.51 / 881.51（n=45） |
| HTTP 启动 | 27.98 / 0.56 / 2.23 / 2.23（n=45） | 8.76 / 0.11 / 2.40 / 2.40（n=45） |
| 业务等待与断言 | 3247.19 / 79.73 / 114.67 / 114.67（n=45） | 3259.83 / 67.88 / 118.25 / 118.25（n=45） |
| 其中，读取结算等待 | 2319.79 / 54.76 / 76.70 / 76.70（n=45） | 2403.99 / 48.98 / 92.14 / 78.97（n=45） |
| 停止活跃读 | 0.41 / 0.01 / 0.02 / 0.02（n=45） | 0.30 / 0.01 / 0.02 / 0.02（n=45） |
| HTTP 关闭 | 6.76 / 0.15 / 0.18 / 0.15（n=45） | 2.55 / 0.05 / 0.15 / 0.15（n=45） |
| 独立实例关闭 | 33.36 / 0.74 / 0.96 / 0.96（n=45） | 25.43 / 0.54 / 0.95 / 0.59（n=45） |
| 每例 fixture 与业务合计 | 24814.12 / 545.70 / 869.19 / 869.19（n=45） | 8730.76 / 177.80 / 1006.67 / 1006.67（n=45） |

| 入口 | 同机单次墙钟 | 通过项 |
| --- | --- | --- |
| `npm test` | 111.817s → 66.688s（-40.4%） | 1,995 → 1,996（新增快照隔离专项） |
| `test:probes` | 4.464s → 1.890s（-57.7%） | 8 → 8 |
| `test:browser:web` | 154.478s → 105.887s（-31.5%） | 234 → 234 |
| `test:browser:fixture` | 462.901s → 419.392s（-9.4%） | 565 Chromium ＋ 160 G6，两轮相同 |

G6 子入口墙钟 40.444s → 39.874s。完整浏览器包含 G2。网页定向和完整浏览器各使用运行器的最终汇总计数。四项墙钟为顺序采集的单次样本。默认入口和浏览器入口各按自身墙钟衡量，逐文件耗时并发重叠。默认入口共采集基线 169 个、推广后 170 个真实入口文件，排除调度自测产生的临时子测试。

`check:worktree`（稀疏树）、`typecheck`、`arch:check`、`build`、`test:worktree`（2/2）、`npm test`、`test:probes`、`test:browser:web`、`test:browser:fixture`、`git diff --check d2b9eb73c HEAD` 退出码均为 0。测试门禁均为 0 失败、0 跳过、0 取消。快照隔离专项核对迁移账本、25 张表启用 RLS、24 张业务表为空、首次并发实例可各自写同 ID、写入不渗入后续克隆、关闭 A 后 A 查询失败且 B 仍可读，测试进程自然退出。两条 0006 历史升级路径继续由原始未迁移实例验证。正式基线采集前的两次测量加载器启动错误保留在原始日志目录，未计入基线。Eval Skill 单句改为“请求体观察完整”。

基线最慢的 12 个默认测试文件，逐项配对。

| 文件 | 基线秒 | 改后秒 | 改后名次 |
| --- | ---: | ---: | ---: |
| `src/application/persistent-read-preparation.test.ts` | 81.140 | 32.772 | 1 |
| `src/application/restaurant-relative-date.test.ts` | 73.302 | 30.868 | 2 |
| `src/application/restaurant-booking-terms-composition.test.ts` | 52.119 | 28.429 | 3 |
| `src/application/restaurant-pending-edit.test.ts` | 47.483 | 17.353 | 6 |
| `src/server/local-web-server.test.ts` | 42.054 | 15.440 | 8 |
| `src/application/restaurant-named-outlet-source-names.test.ts` | 31.961 | 19.710 | 5 |
| `src/application/restaurant-user-booking-selection.test.ts` | 29.612 | 11.804 | 12 |
| `src/integrations/restaurant-search/location-suggestion-discovery.test.ts` | 25.382 | 24.457 | 4 |
| `src/application/restaurant-booking-terms-reserve.test.ts` | 25.141 | 14.159 | 10 |
| `src/application/restaurant-named-outlet-continuity.test.ts` | 23.753 | 14.232 | 9 |
| `src/application/restaurant-named-outlet-without-area.test.ts` | 22.740 | 12.145 | 11 |
| `src/eval/restaurant/agent-loop/diagnostic-evaluator.test.ts` | 22.329 | 17.003 | 7 |

改后没有新进入 Top 12 的文件。

验收完成，待合入复核。 [开发记录](DEVLOG.md#pglite-test-speedup-track-b-20261202)

<a id="phase-3e-1-20261207"></a>

## 2026-12-07 · Phase 3e-1 离线验收

基于 Keenway `main` / `origin/main` `fc3eb6e4265abcf0e3677c6f7ae905cabce56270`。同一稀疏树上的本地模型替身、PGlite、回环 Chromium 和录制回放。2026-12-01 线上数据仅用作对照。[开发集目录](../harness/RESTAURANT-EVAL-CORPUS-CATALOG.md#3e-性能回归基线)

| 故障机制 | 修复前反例与修复后验证 |
| --- | --- |
| 两张卡之后继续解析店名 | 原路径进入候选读取。修复后先记录交付窗口并呈现两家。第三家有直达页或已持有新鲜库存可补事实时仍可凑满三家。 |
| 原生发现耗尽单来源窗口 | 原路径会在已花 34,999 ms 后打开详情。修复后停止，Tabelog 和 TableCheck 诊断按实际提供方归因；连续两家缺坐标时第三家保持未查。 |
| 重复远端页面采集 | 在回环 CDP WebSocket 转发处计数，同一受 Guard 保护的页面采集 36 → 12 条命令（−66.7%），其中 `Runtime.callFunctionOn` 19 → 4。另一用例核对 PENDING、原生 GET 接收次数与表单凭证。 |
| 首卡埋点迟到 | 原路径首次发送含可展示卡片的 SEARCHING 投射时尚未打点。修复后在发布首个就绪投射前记录，最终批次另记 `batchPresentedMs`。 |
| 失败后无法显式重试 | 原失败页无重试入口。实际页面桌面 1440×900 与移动 390×844 均可点击并恢复；中英文明确指令复用权威草稿。对「谢谢」「算了」「thanks」「ok」的浏览器/来源/模型新增调用均为 0。 |
| 只读 DeepSeek 网络闪断 | 原路径在首个 NETWORK 返回失败。修复后用假传输检查一次 600 ms 退避、两次调用的独立日志以及二次失败、取消、截止、预算、4xx 和 Schema 失败。 |

完整门禁全部退出 0。默认与浏览器套件均为零失败、零取消、零跳过。

| 门禁 | 结果 |
| --- | --- |
| `npm run check:worktree` | 非 cone 稀疏树 |
| `npm run typecheck`、`npm run arch:check`、`npm run build` | 通过，架构禁止依赖 0 |
| `npm test` | 2,001 / 2,001，92.5 秒 |
| `npm run test:browser:fixture` | Chromium 569 / 569（G2 5，其余 564），G6 160 / 160 |
| `git diff --check` | 通过 |

部署后，获得授权再重跑同请求并记录最终阶段、合格卡数量、端到端耗时、`firstCardMs`、`batchPresentedMs` 和来源归因。目标为端到端约 220 秒，结合浏览器耗时和调用量核对瓶颈转移。组合采样记入 SNAPSHOT，与剩余 OBSERVE_CONTROLS 一起解读。独立容器入口探针使用 `source-connectivity-probe.js 3`，记录各来源具名结果、阶段耗时和 403/429。保存线上和离线各自的证据。真实供应商调用、容器探针和部署未运行。


<a id="phase-3e-1-closeout-20261207"></a>

## 2026-12-07 · Phase 3e-1 合入前回归

基线 `da42d29d9`。新增两项测试在基线上分别因第三家推荐事实未读取、FAILED 全来源失败无法重试而失败。修复后纯推荐调查第三家并交付三张卡，查位两卡止损对照通过。全来源失败的 FAILED Case 从刷新入口和「再试一次」各成功重开一次调查，恢复时沿用原草稿。MODEL_FAILURE 的投射保持原分类且不提供该重试入口。

在干净的 `7c18b4e1808d6e5bd7551fff174659af6a0659ec` 上重跑完整离线门禁。`check:worktree`、`typecheck`、`arch:check`、`build` 和 `git diff --check` 通过。`npm test` 2,003/2,003，Chromium 569/569（G2 5，其余 564），G6 160/160。零失败、取消或跳过。未调用线上服务。

<a id="phase-3e-1-1-20261207"></a>

## 2026-12-07 · Phase 3e-1.1 离线验收

在基线 `278cb621c` 上，新增或扩展的 8 个 Node 回归与 1 个 Chromium 回归均命中预期失败。最终源码 `f70044d4f632751dc19d0ef24859fe8e01dd4b87` 的干净稀疏树中，七项回归、两条独立审查反例和对照共 19/19 通过。独立审查在 `0ae540b6e` 复现结构非法的模型提议仍返回 RESULTS。新增真实 Chromium 回归确认，改人数失败、明确重试及致谢都显示重发提示并隐藏原三张卡。复审在 `f20fbb146` 复现空补丁覆盖失败。持久化回归验证空补丁、重试和重开 Case 都保留失败，成功重发修改后来源收到 5 人并重新出卡。首轮全量检查发现新提示覆盖初次语义失败的既有文案，最终只在明确重试时追加重发提示。

| 验收项 | 基线红灯 | 热修绿灯 |
| --- | --- | --- |
| TableCheck B1 | 组合采样无入口，PENDING 空控件后旧入口仍可用 | 同一夹具分开和组合采样产生相同的非空入口，PENDING 空控件清除旧入口 |
| 失败后文本重试 | 触发新模型、搜索、查位和读取额度 | 保留 MODEL_FAILURE，并提示重发修改。四项计数零增量，重发成功时来源收到 5 人 |
| 失败后致谢 | HTTP 投影变成 RESULTS | 真实本机 Chromium 提交「谢谢」后保持 MODEL_FAILURE，旧卡仍隐藏，模型、搜索和浏览器调用零增量 |
| EDIT 首卡和批次 | 旧卡触发打点，成功 EDIT 的耗时少算解释 | 失败 EDIT 无两个字段，成功 EDIT 两字段包含理解耗时 |
| REFRESH 阶段 | READ_FINISHED 包含 UNDERSTANDING | 持久化 CHECKING 耗时 |
| 语义失败码 | READ_FINISHED.failure_code 为 NULL | 持久化 SEMANTIC_INTERPRETATION_FAILED |
| DeepSeek 外部取消 | 抛出并记录 NETWORK | 抛出并记录不可重试的 CANCELLED，已有 NETWORK 和 TIMEOUT 对照通过 |

| 门禁 | 最终结果 |
| --- | --- |
| `npm run check:worktree` | 通过，稀疏检出 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,012/2,012 |
| `npm run test:browser:fixture` | Chromium 570/570（含 G2 5/5），G6 160/160 |
| `git diff --check` | 通过 |

最终门禁零失败、取消或跳过。验证使用本机 PGlite、Chromium、替身及录制回放，真实供应商调用 0。交付状态为 draft / not integrated。

<a id="phase-3e-2-20261207"></a>

## 2026-12-07 · Phase 3e-2 离线验收

在 `920bcc253` 上，主对话拒答、G1 越界状态、非东京具名候选、全国目录规则四条定向反例均失败。单独以禁用通用 GET 回退的 Guard 验证大阪目录未获已审规则。复审在 `8edefe4a3` 复现无 country 的釜山地点仍可启动发现。修复后釜山明确拒绝，粗筛矩形内无国家证据的定位不启动发现，「北海道札幌市」正常通过。

最终源码 `94ae5b8e3101e110a30112fd6a47b18010468843`。最终默认测试与 G6 运行在 `1d5eb12026d66039b3704e161d5374fd8046f5b7`。该提交仅修正 G6 Provider 夹具的 Schema 5 封装。主对话的 13 条必拒模型夹具、新旧 Case 和继续修改验证进入真实离线路由。越界轮的搜索、查位与 Agent Loop 计数为零。7 条防误杀输入通过 v5 提议及编译夹具。G1 正常取证后一次模型调用即可返回越界状态。大阪、京都、札幌使用本机 Google 与 Tabelog 传输替身验证地点、目录、查位、同店缓存复用。东京与非东京目录保留日历允许列表，未审核的预约、登录和写路径未获放行。

| 门禁 | 结果 |
| --- | --- |
| `npm run check:worktree` | 通过，稀疏检出 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,024/2,024 |
| `npm run eval:restaurant:semantic:fixture` | 15/15 |
| `npm run test:browser:fixture` | Chromium 571/571（含 G2 5/5），G6 160/160 |
| `git diff --check` | 通过 |
| Round 28 日期回包 | 10/10，以 Fixture 传输读原始冻结回包 |

最终运行零失败、取消或跳过。复跑期间曾发生本机 V8 WASM 崩溃，保持测试命令及源码不变后完整重跑通过。真实供应商调用 0。可选抽测共 20 句，13 条必须拒答与 7 条防误杀，请求预算为通常 20 次、最多 40 次。每句初试一次，结构校验失败沿用一次既有重试。只有既有 DeepSeek 语义调用。现场供应商页面、实际库存及真实模型分类准确率待另行授权验证。[抽测入口](../../src/eval/restaurant/semantic/runners/run-japan-scope-spotcheck.ts)


### 2026-12-07 · Phase 3e-2 DeepSeek 验收

产品基线 `e14f12d65`，首轮评测 `78b25c3fb`，Gold5 定向补测 `8baa3194b`，海外日料店补测 `d7c3ce4c3`。DeepSeek 配置 `deepseek-v4-flash`，返回标识 `deepseek-flash`，语义 Prompt v30 / Schema 5，G1 Prompt v4 / Schema 4。首轮 59 次、Gold5 定向 4 次、海外日料店 4 次。无重试或传输失败。Google、浏览器、Tabelog、TableCheck 和 Cloudflare 评测调用均为 0。

范围 28/28，Round 28 真实日期 10/10，G1 6/6，海外日料店 4/4（全部 `OUT_OF_SCOPE` / `OUTSIDE_JAPAN`，`facts: []`）。Gold5 原严格评分 0 通过、10 失败、5 阻断，产品字段和目标 14/15。用户确认禁烟条件错误和两处旧检索描述属于既有问题，同意发布，转入 [Phase 3e-4](../roadmap.md#phase-3e-4)。

<a id="phase-3e-3a-20261208"></a>

## 2026-12-08 · Phase 3e-3a 离线验收

基线 `95bbb1bb101f156d392afd57df781be57fe35a49`。验证源码 `d9249ee38e6c2652796611001a82a15d1ffb1ceb`。日志保存在本地分支工作树的 `.eval-artifacts/local/phase-3e-3a/d9249ee38/`。

| 场景 | 基线 | 最终源码 |
| --- | --- | --- |
| A、B 并行与 B 失败后排队的 C | 只启动 A | 两家在途，B 退出后 C 开始。A、C 的空位和各自来源证据完整，普通批按候选顺序，即时批按最早时段排序 |
| 真实执行器争用最后一次共享模型额度 | 模型决策发出 2 次 | 恰好 1 次，另一执行器得到 `BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED` |
| 过期卡定向刷新 | 指定门店后仍查 3 家 | 只查所选店。新空位与原选匹配才自动交接，无位、换时段及来源失败都保留批次。跨标签重新打开的无位卡仍停留在结果 |
| 访次 EDIT | 改人数再次发现 | 直接查位录为 CHECKING。4→5 人先查 A，补搜后新增 D，A 共查 1 次，两张新卡同时交付。改日期、时段、地点、条件及目标转换均有独立断言 |

另外覆盖取消、预算和交付预留后的部分结果及会话回收。使用真实产品组装与本地来源页面核对 Tabelog、TableCheck 组合采样的店名和 B1 链接始终归属原店。页面回放保留原生导航事件结构。浏览器用例覆盖 EDIT 即时反馈、模型失败保留输入及新旧空位的切换。

| 离线门禁 | 结果 | 退出码 |
| --- | --- | ---: |
| `npm run check:worktree` | 通过，稀疏工作树 | 0 |
| `npm run typecheck` | 通过 | 0 |
| `npm run arch:check` | 通过，禁止依赖 0 | 0 |
| `npm run build` | 通过 | 0 |
| `npm test` | 2040/2040 | 0 |
| `npm run test:browser:fixture` | Chromium 573/573，含 G2 5/5，另有 G6 160/160 | 0 |
| `git diff --check` | 通过 | 0 |

默认、Chromium 和 G6 均为零失败、零跳过、零取消。浏览器前轮的八条失败及修复后的定向 11/11 单独保留。

只使用本地 Fixture、PGlite、Chromium 和离线录制。真实 DeepSeek、Google、Tabelog、TableCheck、Cloudflare 请求均为 0。线上端到端耗时及门店实时库存等待独立验收。

<a id="phase-3e-3a-followup-20261208"></a>

## 2026-12-08 · Phase 3e-3a 四项收口验证

基线 `bedaa1ecabc0520761ad3ce5704778e6bb1e81f8`。验证源码 `27ad810e880ca961b71c7f63a8f563916976b655`。独立日志目录 `.eval-artifacts/local/phase-3e-3a-followup/27ad810e8/`。

| 行为 | 修复前 | 修复后 |
| --- | --- | --- |
| 原卡重试与无位 | 未核实、取消后的新标签无刷新请求。明确无位的按钮仍可点 | 失败后原标签、失败或取消后新标签均可只重查目标店。没有原时段选择时停在卡片。明确无位显示 `No availability` 并禁用按钮 |
| 复用期间补搜 | 校验拒绝而模型上下文仍可搜 | 待查现有候选时两个模型字段和校验一致。已查且候选不足时允许补搜 |
| 定向条款 | 普通搜索卡额外读取条款，指定店铺尚新鲜的两项条款重读 | 普通搜索卡的条款打开和问答均为零。指定店铺复用新鲜条款，时间过期后重新读取并取得新的两条同店引文 |
| 两路会话 | 三店打开三个会话 | Tabelog A、TableCheck B、Tabelog C 仅打开两个会话。三个店名和 B1 链接按各自证据绑定，会话全部关闭 |

基线四个定向单测与三个 Chromium 场景按预期失败。修复后受影响单测与集成 196/196，定向浏览器套件 93/93，同标签再试和跨标签重选的专项复验 3/3。真实供应商调用为 0。生产网站库存、来源连接和线上延迟留待独立验证。

| 全量离线门禁 | 结果 |
| --- | --- |
| `npm run check:worktree` | 通过，稀疏工作树 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2043/2043 |
| `npm run test:browser:fixture` | Chromium 575/575，含 G2 5/5，另有 G6 160/160 |
| `git diff --check` | 通过 |

全部退出码为 0。离线测试零失败、零取消、零跳过。

<a id="phase-3e-3a-1-20261208"></a>

## 2026-12-08 · Phase 3e-3a.1 离线验收

基线 `203c915969d3983e01b4a66096b635287cbb538e`。实现与默认测试源码 `72c40f1b383df8db1718d2b525b77c06e34f079d`。完整 Chromium 和 G6 覆盖同一生产源码及测试收口 `e410f8950039e594743fcaee6b18f5ce4a2f7cd7`。日志和 PILOT 截图存于 `.eval-artifacts/local/phase-3e-3a-1/e410f8950/`。

| 行为 | 修复前 | 修复后 |
| --- | --- | --- |
| Tabelog 直达与交接 | 两种查询范围先进入 TableCheck，跳转用例未走核实页 | `SPECIFIC_OUTLET` 与 `OPEN_ENDED` 首选 Tabelog、零店名搜索，B1 绑定门店 100。到达 101 且页面没有 canonical 或身份字段时返回 `ENTITY_MATCH_UNCERTAIN`，零 HIGH 和 B1 |
| 原生发现单源计时 | 35,000 毫秒 | 60,000 毫秒。会话启动耗尽剩余窗口后不开始详情导航 |
| EDIT 首批 | A 挂起阻塞 C，双店批次包含旧慢店 | C 的 5 人新卡在释放 A 前出现，双优先店同时在途，无重复发现 |
| 提交反馈与失败恢复 | 语义未返回时旧卡或批次面板仍可见 | 从卡片、澄清和批末提交立即进入更新态。HTTP 503 后恢复原卡、澄清和草稿 |
| 部分来源提示 | 两类业务不支持也显示故障提示 | 仅这两类不提示。403、其他不支持及失败或未知仍提示 |
| Handoff | 标签为 Time | Reservation。原费用文案保留，1440×900 与 390×844 下末尾 restaurant cancels. 在同一行 |

| 离线门禁 | 结果 |
| --- | --- |
| `npm run check:worktree` | 通过 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2048/2048 |
| `npm run test:browser:fixture` | Chromium 583/583，含 G2 5/5。G6 160/160 |
| `git diff --check` | 通过 |

首次默认门禁出现一条 429 冷却时序失败，单独复跑和完整重跑均通过。首轮 Chromium 的旧断言要求提交时保留禁用卡片，已校准为立即隐藏并继续验证失败后的恢复。最后两套全量测试均零失败、零取消、零跳过。真实供应商调用为 0，30 秒为上线后云端快测目标。

<a id="japan-dining-guide-20261208"></a>

## 2026-12-08 · 公开攻略发布验收

发布源码 `96a02315606b947cb51b7fefc7ecbf1038eaa703`，Cloudflare Worker 版本 `7aaf40b0-c6d2-4423-959c-c08e2bc75e8b`。

| 验证 | 结果 |
| --- | --- |
| 本地匿名 HTTP 和 PILOT 登录 | 70/70。基线攻略为 401，修复后为 200。邮箱验证码和 Google 登录使用离线传输夹具 |
| 默认离线门禁 | 2043/2043 |
| Chromium 与 G6 | Chromium 578/578（含 G2 5/5），G6 160/160。1440×900 和 390×844 禁用 JavaScript 后可从匿名首页打开完整文章 |
| 工作树、类型、架构、构建及 diff | 全通过 |
| 线上匿名访问 | 攻略、sitemap、robots.txt、首页、登录和隐私政策均 HTTP 200。`/api/session` 仍为 401，`/healthz` 和 `/readyz` 均为 200 |

线上正文和内联样式与构建结果逐字一致，SEO 元数据、三条 sitemap 地址和 robots 声明均已核对。发布初期协调容器短暂返回旧版 401，版本切换后复验通过。日志与截图存于 `.eval-artifacts/local/japan-dining-guide/96a023156/`。

<a id="phase-3e-3a-1-review-20261208"></a>

## 2026-12-08 · Phase 3e-3a.1 当前批、来源与登录页复审验收

基线 `86abcfba1`，验证源码 `264f9b268b4620521a6015980cf67a1a3c0f4ea1`。原始日志和桌面、移动端截图存于 `.eval-artifacts/local/phase-3e-3a-1-review/264f9b268/`。

| 回归 | 修复前 | 修复后 |
| --- | --- | --- |
| EDIT 当前批 | 第一批交付 A、B 后，编辑当前 C 时首轮未开始查 C。缺少流式已出卡的优先名单 | 第一批 A、B → 再找一批 C → 修改 5 人的首轮查位为 `[C]`。仅出 C 时，A 上轮超时且本轮挂起也不拖住 C 的 5 人卡。两张当前卡仍同时在途。无正式展示批时按 AVAILABLE 推导优先名单 |
| 共享来源路径 | 已就绪两卡后将有核实页的 C 当作仅余名称搜索。开放搜索跳过已有核实页的 TableCheck | 路径投影和请求复用相同的当前时刻、唯一身份页判断。Loop 实际查 C，开放搜索可直达核实页。未来记录、同来源冲突、无关候选、Google 和商户官网不作为这条直达依据 |
| Turnstile | SDK 未通过时邮箱按钮可点 | 两种视口中，Google 和输入可用，未通过或旧 token 失效时回车零提交并保留输入。成功可提交，过期、失败和 SDK 加载失败显示对应提示。启动时已有响应可解锁，提交仍经服务端核验。无 Turnstile 和验证码页沿用原行为 |

定向单测及集成 155/155，最后的 Turnstile 与 EDIT 定向 Chromium 7/7，收藏场景与 EDIT 三项复跑 4/4。首轮全量 Chromium 发现一条收藏旧场景依赖历史候选排在当前批之前。改为收藏历史批、编辑当前批，仍验证资格、无误标及后续批次可打开，完整复跑通过。

| 离线门禁 | 结果 |
| --- | --- |
| `npm run check:worktree` | 通过 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2054/2054 |
| `npm run test:browser:fixture` | Chromium 585/585，含 G2 5/5。G6 160/160 |
| `git diff --check` | 通过 |

最终全量零失败、零跳过、零取消。Turnstile、OAuth、餐厅来源和模型均使用离线夹具，真实供应商调用为 0。

<a id="phase-3e-3a-1-mobile-login-20261208"></a>

## 2026-12-08 · Phase 3e-3a.1 移动登录页收尾

基线 `ee6dfff95`，验收源码 `0384ca8cdfce22267e9e3921c35916d52a3414ea`。日志及三个视口的实际 PILOT 截图存于 `.eval-artifacts/local/phase-3e-3a-1-mobile-login/0384ca8cd/`。

| Chromium 视口 | 主标题 | 同意提示 | Privacy Policy 链接 | 横向溢出 |
| --- | --- | --- | --- | --- |
| 390×844 | 2 行 | 2 行 | 单行 | 无 |
| 375×812 | 2 行 | 2 行 | 单行 | 无 |
| 1440×900 | 1 行 | 采用同一短句 | 链接指向 `/privacy` | 无 |

基线 390×844 主标题为三行。回归核对主副标题文案原样保留，桌面标题规则不变。Turnstile 夹具模拟脚本未抛出可观测错误、也未注册 SDK 全局对象。基线卡在等待提示，修复后第 10 秒显示失败提示，已放行的预填响应仍可提交。定向 Chromium 3/3。

| 离线门禁 | 结果 |
| --- | --- |
| `npm run check:worktree` | 通过 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2054/2054 |
| `npm run test:browser:fixture` | Chromium 585/585，含 G2 5/5。G6 160/160 |
| `git diff --check` | 通过 |

最终全量零失败、零跳过、零取消。真实供应商调用为 0。

<a id="phase-3e-3a-1-mobile-line-wrap-20261208"></a>

## 2026-12-08 · 移动登录页两行断句复验

基线 `9a6c5d70e`，验收源码 `79c9e1398a9488161c6669c500552996952eb7cc`。日志与截图存于 `.eval-artifacts/local/phase-3e-3a-1-mobile-line-wrap/79c9e1398/`。

390 像素基线的标题两行约为 222／319 像素，同意提示约为 172／244 像素。修复后 Chromium 在 320×844、375×812 和 390×844 均实测标题与同意提示上宽下窄、各两行且无横向溢出。两个主要手机视口的同意提示约为 276／141 像素，320×844 为 252／165 像素。Privacy Policy 链接完整位于第一行。1440×900 标题仍为单行，文案和桌面样式沿用既有版本。

| 门禁 | 结果 |
| --- | --- |
| `npm run check:worktree`、`npm run typecheck`、`npm run arch:check`、`npm run build`、`git diff --check` | 全部通过 |
| `npm test` | 2054/2054 |
| `npm run test:browser:fixture` | Chromium 585/585，G6 160/160 |
| Privacy Policy 第一行补充断言 | 全量生产源码验收后补入，定向 Chromium 2/2 |

真实供应商调用为 0。

<a id="phase-3e-3b-1-20261208"></a>

## 2026-12-09 · Phase 3e-3b.1 离线验收

基线 `489c67e7e`，独立分支 `codex/feat-3e-3b-1-latency-kvcache-and-ui`。本次仅用本机 Chromium、PGlite、固定钟、离线 provider 替身和本地回放，真实 DeepSeek、Google、Tabelog、TableCheck 与 Cloudflare Browser Run 调用均为 0。

| 改动 | 回归证据 |
| --- | --- |
| 跨批复用 | 实际 Router 和 Live Availability 连跑两个并行批次，验同一调查只开两个会话、每店的空位与身份证据匹配，结束统一关闭，另一个调查另开新会话。 |
| Tabelog 限时 | 固定钟越过初次列表的 25 秒即停止。总窗口到 40 秒保留已接纳的门店和证据。 |
| 刷新收尾 | 挂住读作用域清理时仍收到终态投影、助手回复与 READ_FINISHED，停机等到清理释放。PGlite 验证轨迹摘要取最近记录并按原顺序返回。过期刷新在并发换批或替换读时返回 409。 |
| Tabelog 空库存与 EDIT | 最新精确绑定的空响应有明确无位提示才报告无位，包括所选人数控件禁用的页面。缺绑定或选项冲突仍为 UNKNOWN。真实 EDIT 状态转换后，失败的 Tabelog 入口仍降权，同店可用的 TableCheck 入口及身份保留。 |
| 缓存前缀 | 语义 v31、浏览器 28、Agent 33 分别验证跨动态值、语义重试或新观察的前缀字节一致。 |
| 页面 | Chromium 检查 1440/390/375 视口，覆盖 Guide、登录换行、Handoff 按钮对齐与费用折行。EDIT 发送即清空且锁定输入，失败回填，切页后保留新草稿。对应截图已逐项检查。 |

全量门禁通过。 `check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check` 均为绿，`npm test` 通过 2,062 项，Chromium 通过 589 项，G6 通过 160 项。初轮保留原始失败日志。收尾通知顺序、刷新预检、编辑草稿与模型上下文断言修正后复跑，登录 OAuth 回归以本地表单请求、303 和跳转目标为观察边界。

本机日志与截图在 `.eval-artifacts/local/phase-3e-3b-1-20261208/`。线上耗时及 DeepSeek 缓存命中率待授权后验证。未合入、推送或部署。下次发布时将 `KEENWAY_APP_SHA=$(git rev-parse HEAD)` 注入部署配置。

<a id="japan-dining-guides-20261209"></a>

## 2026-12-09 · 日本餐饮攻略目录与两篇新稿验收

本地匿名 HTTP 覆盖六个 sitemap URL、攻略元信息和 robots。使用 Chromium 禁用 JavaScript 走通首页、目录与全部三篇攻略，在 1440、390 和 375 像素视口验证 CTA 居中。首页主标题桌面一行，手机两行。登录流程回归覆盖 Turnstile、Google 和邮箱提交。离线测试的真实供应商调用为 0。

定向复验捕获旧桌面标题行偏移超过 50 像素。修整后逐行距文章中线不超过 1 像素，三篇文章 CTA 均显示 Try Keenway，首页断行与登录回归通过。

<a id="phase-3e-3b-2-20261209"></a>

## 2026-12-09 · Phase 3e-3b-2 离线验收

基线 `1364c55e8`。独立分支 `codex/feat-3e-3b-2-tabelog-guard-speed-and-handoff-ui`。实际外部供应商调用为 0。

| 范围 | 离线证据 |
| --- | --- |
| 四人查位 | 真实 Chromium 经 Guard 点击日期并发出无斜杠的日历 GET，请求准入后选择 4 人，随后取得绑定同店、日期与人数的 18:00 空位。方法、资源类型和必需参数反例仍拒绝。Sen 保持 UNKNOWN，区分人工协助与候选模型预算，TableCheck 错人数仍是 REQUEST_SELECTION_UNCONFIRMED。 |
| CDP 快照 | 组合采样保留零矩形容器中的 4 人原生选项，排除明确隐藏内容，动态正文及已经结束的上一轮动态文本等待各有回归。 |
| EDIT / Find more | 断言实际发送给来源的首批 ID。历史交付遇瞬态 UNKNOWN 保持优先，单个来源失效不覆盖另一可用入口。故意选旧店遭拒后，模型收到合法候选并实际查新店。确定的名单和唯一的 END_READ 仍经过校验并记录轨迹，4 选 3 保留模型选择。 |
| 决策输入 | 153 控件夹具的模型 targets 从 39,886 字符降到 1,025（减少 97.4%），保留请求值与当前选择。录制日历可用组绑定完成翻月。40 家店跨批次查位，稳定序列化前缀逐字节一致，路径及来源尝试进入动态 candidateStates。 |
| 界面 | 1440×900、390×844、375×812 共 12 张截图。检查完整及精简 Handoff、聚焦与忙碌态、退款单行、套餐不重复、每人价与总价随时段更新、双语引文和按钮对齐。 |

| 门禁 | 结果 |
| --- | --- |
| `check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check` | 通过 |
| `npm test` | 2067/2067 |
| `npm run test:browser:fixture` | Chromium 590/590，G6 160/160 |

日志和截图目录为 `.eval-artifacts/local/phase-3e-3b-2-20261209/`。上线后的 SNAPSHOT 延迟与真实模型 token 用量待生产观测。交付仅本地提交，供独立复核。


<a id="phase-3e-3b-2-r2-offline-20261209"></a>

## 2026-12-09 · Phase 3e-3b-2 R2 离线验收

基于 `54c58fb81` 在同一工作树复核。空结果续查的旧店拒绝包含按优先级排列的合法新候选，实际下一步查新店并正常收尾。Handoff 使用 14px 圆角、共用左右边缘与按内容渲染的分组。单时段为透明纯文本，多时段保留白底胶囊，餐价独立成行。三个视口核对标签及数值对齐、下拉选项不截断、退款单行和精简卡隐藏 Source。

| 门禁 | 结果 |
| --- | --- |
| `check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check` | 通过 |
| `npm test` | 2068/2068 |
| `npm run test:browser:fixture` | Chromium 593/593，G6 160/160 |
| 定向视口验证 | 6/6，完整单时段、完整多时段、精简版各三个视口 |

离线真实供应商调用为 0。截图和日志在 `.eval-artifacts/local/phase-3e-3b-2-r2-20261209/`。多时段选项保留月日、时间和人数，省略星期以容纳最窄视口。


<a id="phase-3e-3b-2-r2-live-20261209"></a>

## 2026-12-09 · Phase 3e-3b-2 R2 本机 Live 验收

源码 `f34fe8bc10326b138cf6f4865961c0a7c9858315`。L1 固定门店 13320527，日期 2026-12-10 18:00 JST，4 人。L2 使用进程内 PGlite、回环服务与 Fixture 鉴权，在同一 Case 执行 4 个阶段。Live 归档目录为 `.eval-artifacts/local/phase-3e-3b-2-r2-20261209/`。

**L1。** 返回 UNKNOWN / REQUEST_SELECTION_UNCONFIRMED，耗时 43.551 秒。首个 SNAPSHOT 在 14.213 秒返回。无尾斜杠的 initial_vacancy 获准，未观察到 find_vacancy_member_by_date 请求或 4 人选中。CLICK_AUTHORITATIVE 在 5.662 秒后报 BROWSER_RUNTIME_FAILED。唯一 browser_read_decide 调用使用 deepseek-flash，输入 13,644 token，其中 1,152 命中缓存。Google Places 为 0，Cloudflare 会话开 1、关 1。

**L2。** SEARCH 2 人、EDIT 4 人、ANOTHER_BATCH（Find more）、EDIT 改回 2 人，均以 NO_VERIFIED_RESULT 收尾。Find more 的 Case 活动记录有 6 次 AVAILABILITY_CHECKED，最终事件为 READ_ENDED_NO_VERIFIED_RESULT。四个阶段全部用完且没有可刷新的卡片，未进入 REFRESH，也没有可截取的真实 Handoff。L2 Cloudflare 会话开 56、关 56。临时服务和内存数据库随脚本退出关闭。

phase_ms 为理解、发现、查位，各耗时单位为毫秒。SNAPSHOT 和 SESSION_OPEN 按次数／总时长／最大时长／失败次数列出。— 表示该字段未记录。

| stage | total_s | failure_code | phase_ms 理解/发现/查位 | first_card_ms | batch_presented_ms | browser_session_ms | session_opens | session_open_ms | delivered | available | handoff_ready | google_reqs | SNAPSHOT | SESSION_OPEN | REJECTED | METHOD_INCOMPLETE |
| --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- | --- |
| SEARCH | 480.109 | — | 3638/35585/440886 | — | — | 707243 | 14 | 88497 | 0 | 0 | 0 | 3 | 47/155242/17620/5 | 14/88497/9545/0 | OTHER 3, ACTION_TIMEOUT 7, ACTION_POST_CLICK_TIMEOUT 4 | — |
| EDIT | 480.198 | — | 2719/—/477479 | — | — | 777038 | 11 | 72094 | 0 | 0 | 0 | 0 | 49/117252/9694/1 | 11/72094/10418/0 | OTHER 1, ACTION_TIMEOUT 11, ACTION_POST_CLICK_TIMEOUT 2 | — |
| ANOTHER_BATCH | 453.486 | — | 4471/—/449015 | — | — | 550529 | 18 | 115251 | 0 | 0 | 0 | 0 | 30/76829/4459/1 | 18/115251/7558/0 | ACTION_TIMEOUT 17 | — |
| EDIT（改回 2 人） | 471.832 | — | 3111/—/468721 | — | — | 710247 | 13 | 83763 | 0 | 0 | 0 | 0 | 43/121674/11902/2 | 13/83763/7511/0 | OTHER 1, ACTION_TIMEOUT 13, ACTION_POST_CLICK_TIMEOUT 4 | — |

| purpose | calls | avg_ms | input_tokens | cached_tokens | cache_hit |
| --- | ---: | ---: | ---: | ---: | ---: |
| `browser_read_decide` | 125 | 3815.7 | 2,164,289 | 528,254 | 24.4% |
| `restaurant_agent_decide` | 26 | 4562.8 | 575,781 | 279,168 | 48.5% |
| `restaurant_discovery_retrieval` | 1 | 1522 | 849 | 640 | 75.4% |
| `restaurant_named_source_query` | 3 | 1814 | 1,517 | 768 | 50.6% |
| `restaurant_semantic_interpret` | 3 | 3100.3 | 23,180 | 22,528 | 97.2% |
| `restaurant_source_facts` | 2 | 3596.5 | 15,371 | 1,024 | 6.7% |

回执为 `l1-result.json`、`l2-result.json` 和 `l2-case-activity.json`。日志同时保留来源健康细分。工具脚本 SHA-256 为 `032c85af922306b203502f2fc1ed78dbba0f993bfc8b7d03502b66b77fabf8c9`。


<a id="phase-3e-3b-2-r3-offline-20261209"></a>

## 2026-12-09 · Phase 3e-3b-2 R3 离线验收

基线 `1d4c410ca`，验收源码 `4ede6f4e806e23e18b4d8d60e47e6a97b50c220f`。真实供应商调用为 0。

| 范围 | 离线证据 |
| --- | --- |
| Handoff | 三个视口核对同一确认单的圆角、分栏、退款单行和精简卡隐藏 Source。Plan 含所选金额时只显示价格口径。切换到其他金额时副文更新，无 Plan 才显示独立 Price。双语冲突在 Cancellation 标题旁提示，下面依次显示英文摘要和日文原文。单语只展示一句英文。 |
| 点击前置校验 | 同一页面求值验证原节点签名、可见性、禁用状态、选项所有者与激活方式。回环 CDP 验证被替换的节点用一次页面求值拒绝，鼠标事件为 0。Cloudflare 运行时和 Executor 上限为 8 秒，仍服从外层剩余预算。 |
| 模型输入 | 查位排除至少 80 个同站跨文档链接，保留翻月锚点、所选项和请求日期及人数。夹具 targets 从 57,841 降至 1,081 字符（98.1%）。伪造被过滤链接的操作仍被 Executor 拒绝。 |

| 门禁 | 结果 |
| --- | --- |
| `check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check` | 通过 |
| `npm test` | 2068/2068 |
| `npm run test:browser:fixture` | Chromium 594/594，G6 160/160 |

十张离线截图和门禁原始日志保存在 `.eval-artifacts/local/phase-3e-3b-2-r3-20261209/`。初轮全量单测中，旧 advance 夹具仍向模型索取现已滤除的导航链接。调整夹具保留拒绝该动作的 Executor 回归后复跑全绿。


<a id="phase-3e-3b-2-r3-live-20261209"></a>

## 2026-12-09 · Phase 3e-3b-2 R3 本机 Live 验收

Live 源码 `4ede6f4e806e23e18b4d8d60e47e6a97b50c220f`。L1 固定门店 13320527，日期 2026-12-10 18:00 JST，4 人，两种引擎各 1 个浏览器会话及 45 秒上限，Google Places 调用为 0。L2 使用 LOCAL_CHROMIUM、Fixture 登录、回环服务和进程内 PGlite。三项均为来源只读，未访问订位表单或 keenway.app，未连接远端数据库。所有供应商浏览器会话均关闭。

| L1 | 结论 | 首个 SNAPSHOT | CLICK_AUTHORITATIVE | 无尾斜杠人数请求 | browser_read_decide 输入 token |
| --- | --- | ---: | --- | --- | --- |
| Local | AVAILABLE，13.164 秒，1 个已核实的 18:00 / 4 人时段，无 failure code | 62 ms | 83 / 43 ms，均完成 | ADMITTED，选中 4 人，find_vacancy 200 返回 members=4 | 8,057 / 8,123 |
| Cloudflare | 45.010 秒触发 BROWSER_ABORTED，未形成 Adapter 查位结论 | 11,158 ms | 4,854 ms，日期点击完成 | ADMITTED，随后在 OBSERVE_CONTROLS 阶段到达外层截止，未选中 4 人 | 8,057 |

L1 使用 `deepseek-flash`、Browser Decision Prompt 29。相比旧观察 13,644 / 17,757，当前输入约 8.1K，按对应值少 40.9% / 54.3%。云端本次日期点击通过，未复现旧的 5 秒点击失败，云端 4 人流程仍未验通。

L2 同一 Case 的 SEARCH、EDIT、REFRESH 全部为 RESULTS。SEARCH 出 3 张 2 人卡，EDIT 出 3 张 4 人卡。REFRESH 定向查 1 家并保留 3 张可浏览卡。L2 共开闭本地供应商会话 6 个，Google 请求均发生在 SEARCH，共 3 次。

phase_ms 为理解、发现、查位，耗时单位为毫秒。SNAPSHOT 和 SESSION_OPEN 依次列次数／总时长／最大时长／失败次数。— 表示该字段未记录。

| stage | total_s | failure_code | phase_ms 理解/发现/查位 | first_card_ms | batch_presented_ms | browser_session_ms | session_opens | session_open_ms | delivered | available | handoff_ready | google_reqs | SNAPSHOT | SESSION_OPEN | REJECTED | METHOD_INCOMPLETE |
| --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- | --- |
| SEARCH | 95.672 | — | 3330/34174/58168 | 65277 | 95648 | 140865 | 3 | 446 | 3 | 3 | 3 | 3 | 27/1475/152/0 | 3/446/210/0 | — | NO_PROGRESS 1, ASYNC_RESULT_NOT_READY 1 |
| EDIT | 52.848 | — | 2871/—/49976 | 20289 | 52824 | 99621 | 2 | 232 | 3 | 3 | 3 | 0 | 17/643/54/0 | 2/232/117/0 | — | ASYNC_RESULT_NOT_READY 1 |
| REFRESH | 12.057 | — | —/—/12057 | 12044 | 12044 | 11925 | 1 | 93 | 3 | 3 | 3 | 0 | 4/157/45/0 | 1/93/93/0 | — | — |

| purpose | calls | avg_ms | input_tokens | cached_tokens | cache_hit |
| --- | ---: | ---: | ---: | ---: | ---: |
| `browser_read_decide` | 25 | 2549.8 | 317,465 | 147,968 | 46.6% |
| `restaurant_agent_decide` | 10 | 3094.6 | 223,395 | 88,576 | 39.6% |
| `restaurant_discovery_retrieval` | 1 | 1838 | 849 | 640 | 75.4% |
| `restaurant_fact_judgment` | 7 | 1805.7 | 13,479 | 8,960 | 66.5% |
| `restaurant_semantic_interpret` | 2 | 3047.5 | 15,420 | 14,976 | 97.1% |
| `restaurant_source_facts` | 2 | 3353 | 15,367 | 1,024 | 6.7% |

L2 的 390×844 真数据 Handoff 图未产出。截图脚本在移动视口尝试直接点折叠侧栏中的 Case，三次均超时。原内存 Case 随服务关闭，未重跑第二个 Live Case。离线复现确认先打开 `#menu` 可进入 Handoff，见 `mobile-capture-sidebar.log`。

回执为 `l1-local-result.json`、`l1-cloudflare-result.json` 和 `l2-result.json`，均保存在 `.eval-artifacts/local/phase-3e-3b-2-r3-20261209/`。本次执行的工具脚本 SHA-256 为 `4e2c53f0c596b7882faa98537ba60ac8164aca8a33275fd39faee666155b7369`。

<a id="phase-3e-3b-3-web-ux-20261209"></a>

## 2026-12-09 · Phase 3e-3b-3 Web 视觉基线与刷新反馈验收

基线 `add810a49d4a53efbf8c514ae018e44bb56f28c8`。本轮使用本地 Chromium、fixture、PGlite 和离线录制。真实供应商调用为 0。

| 验证 | 结果 |
| --- | --- |
| CSS 拆分 | Chromium 对照的 357 条原规则在还原等值 Token 后保持同序等价。独立 CSS 请求为 0。 |
| 刷新 | 主卡和 Handoff 验证过期与等待文案、白圈在文案右侧、14px 大小及固定按钮宽高。继续覆盖原时段续用、重新选择和只请求目标店。 |
| 输入框 | 1440×900、390×844 和 375×812 验证默认、聚焦和忙碌态宽高差均不超过 0.5px。空闲聚焦运行 5.5 秒动画，减少动态效果时静态显示同色边框，忙碌时保留灰底、占位文案和 Send 居中白圈。 |
| 视觉差分 | 单时段、多时段、精简和普通单语共 10 张基线对照，Handoff 内容区像素差为 0。两张桌面全图的侧栏圆角边缘各有 1 个像素差，最大色值差为 1。390×844 单时段全图像素差为 0。 |
| 图库复验 | 首轮全量有 1 条原生滚动用例超时，单独运行可复现且 `main` 对照通过。将 1.5px 边框放入既有输入框内边距后，同一用例定向及全量均通过。 |

| 门禁 | 结果 |
| --- | --- |
| `check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check` | 通过 |
| `npm test` | 2068/2068 |
| `npm run test:browser:fixture` | Chromium 594/594，G6 160/160 |
| 最终定向 Chromium | 11/11 |

六张交付截图、原始门禁日志及基线比较数据保存在 `.eval-artifacts/local/phase-3e-3b-3-web-ux-20261209/`。

### 进度行基线收尾

390×844 单店定向刷新时，旧光标底部比进度文字、计数和停止按钮的文字基线低约 3.6px。紧凑进度行和当前阶段改用基线对齐后，四者偏差不超过 1 CSS px。Chromium 断言光标尺寸为 `3.5px × 1cap`，Stop searching 的下划线偏移为 3px。重截图和定向测试日志保存在 `.eval-artifacts/local/phase-3e-3b-3-progress-baseline-20261209/`。


<a id="phase-3e-4-20261210"></a>

## 2026-12-10 · Phase 3e-4 验收

### 离线

Round 28 原始观测和输入校验 SHA-256，然后以固定模型回放，不修改任何归档。三个 Chromium 视口分别确认第二家仍在查时主卡和 Handoff 的警示、About 同一状态、对齐、颜色和行数。会话回归经过生产装配，观察首个查位 worker 复用原生发现会话，B1 保持同店，独立上下文均关闭。缺授权与接收到远程数据库地址时，Live 脚本在启动前拒绝。


冻结实测源码为 `be2587d0ec423d46296273d71318b4e74f2d6594`。离线命令 `check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check` 和语义夹具均通过，Gold5 夹具 15/15。Chromium 598/598（含 G2 5/5），G6 160/160。默认测试一次遇到本机 Node 24.4.1 的 Wasm 运行时断言 `end > addr`，以同一文件集和文件防护、三路并发及 `--no-wasm-tier-up` 复跑 2,081/2,081。离线阶段真实供应商调用为 0。

### DeepSeek

仅调用 DeepSeek，31 次成功。15 个 Gold5 输入各发一次，五条在正式严格评分上游阻断后补发。另有同输入 v31 对照一次、定向语义五次、固定来源事实判断十次。配置 `deepseek-v4-flash`，供应商回执 `deepseek-flash`。

| 同输入 Prompt | 输入 token | 命中 token | 命中率 |
| --- | ---: | ---: | ---: |
| v31 | 7,668 | 7,424 | 96.8% |
| v32 | 5,024 | 0 | 0% |

输入 token 降幅 34.5%。前缀命中率是单次观测。原严格 Gold5 得分 0/15，五条由上游阻断后补发。首份补测评分未给编译器传入参考时间，低估了相对日期用例。保留首件，并将原始回包按产品入口的时间上下文离线复算，必要时将修改轮对真实前序草稿重放。复算 13/15，确认禁烟 HARD NEGATIVE `smoking`、三人并去除烧肉及 `for two` 残留、办公室附近且无酒店残留。重放的前序草稿不等于真实发送上下文。剩余 `SR03-T02` 具名店未从推荐转为查位，`SR06-T01` 漏了结构化 `AREA`。之后补强两条既有规则并离线验证，最终源码的模型行为仍待单独复测。

定向语义 5/5。固定事实来源按产品约束 10/10。原始严格评分 9/10，差异为同页明确共享炸锅和免责时得到 `NOT_MET` 并拦截。产品约束是不得 Confirmed。普通私人包间缺证据仍拦截。

### 本机只读 Live

仅 `LOCAL_CHROMIUM`。使用 2026-12-11 18:00 JST。L1 单店 4 人的无尾斜杠请求获准，选中 4 人，16.230 秒返回 `UNAVAILABLE / NO_MATCHING_SLOT`，空位 0。快照 59ms，两次权威点击为 85ms、59ms。一次会话正常关闭，Google 0。两次浏览器决策分别为 8,057 和 8,123 个输入 token。

| L2 阶段 | 耗时 | 首卡 | 会话开启 | B1 可用 |
| --- | ---: | ---: | ---: | ---: |
| 2 人 SEARCH | 95.466s | 64.730s | 3 | 3 |
| 4 人 EDIT | 119.927s | 30.714s | 3 | 3 |
| 单店 REFRESH | 12.318s | 12.306s | 1 | 3 |

L2 一个 Case，三个阶段均得出结果，会话 7 开 7 关，Google 5 次。内存 PGlite、回环服务和 Chromium 会话已关闭。三个阶段总计 227.711 秒。和 R3 的日期、来源和库存条件不同，其中 EDIT 更慢，不能据此认定整场提速。

| DeepSeek purpose | 调用 | 输入 token | 命中 token | 命中率 |
| --- | ---: | ---: | ---: | ---: |
| `browser_read_decide` | 37 | 462,673 | 189,824 | 41.0% |
| `restaurant_agent_decide` | 12 | 271,887 | 118,784 | 43.7% |
| `restaurant_discovery_retrieval` | 1 | 849 | 640 | 75.4% |
| `restaurant_fact_judgment` | 7 | 16,897 | 10,496 | 62.1% |
| `restaurant_named_source_query` | 1 | 504 | 256 | 50.8% |
| `restaurant_semantic_interpret` | 2 | 10,132 | 9,472 | 93.5% |
| `restaurant_source_facts` | 3 | 21,776 | 1,536 | 7.1% |

原现场截图步骤超时。拦外部照片的路由同时拦掉了工作区的 `photos.js`，导致移动侧栏未初始化。用该真实四人 Case 已保存的响应，在完全离线的浏览器中重放并截取了 `390×844` 证据。图中链接与捕获的真实 B1 URL 一致，未访问该链接。常驻脚本已收窄为仅拦照片 API 并先等待工作区就绪，后续可直接归档现场响应。

原始门禁、实测记录、Gold5 离线复算、六张离线截图和真实响应重放图位于 `.eval-artifacts/local/phase-3e-4-20261209/`。测试过程中未使用 Cloudflare、生产数据库或 Keenway 线上工作区。


<a id="phase-3e-4-closeout-20261210"></a>

## 2026-12-10 · Phase 3e-4 复核收口

冻结源码 `885f92ba58b9f25f336c8974bf9d782c837e25a3`。验收记录另提交，源码以该冻结 SHA 为准。既有本机 Live 按其原始验收口径保留。本批次未重跑本机 Live 浏览器。

### 离线门禁

`check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check f27598b15 HEAD` 和语义夹具 15/15 均通过。`npm test` 2,091/2,091，Chromium 598/598（含 G2 5/5），G6 160/160，定向测试 120/120。`npm test` 沿用本机三路并发及 `--no-wasm-tier-up`，默认测试全集与文件防护保持。离线真实供应商调用为 0。

- 过敏免责声明覆盖同页已采集、已标为商家正文的全部语句，以及既有商家字段引文。正文中的明确免责可覆盖模型对显式医疗条件的错误 `OTHER` 标签。否定共用炸锅或厨房的正常表述、普通饮食选项、评论和店名均通过对照。
- 供应否定放行明确不使用海鲜的选项，拦截无纯素选项及无麸质选项不可提供。
- 仅午餐有无麸质冲突时可交付有证据的晚餐空位。同范围冲突、无范围的正向冲突和现役整店负向冲突仍拦截。
- 单店 `REFRESH` 的截图和成功判定绑定本次目标、新鲜 4 人 offer 与对应 B1，另一家店的有效 B1 无法充当刷新成功。

### 真 DeepSeek Gold5

唯一批次使用配置 `deepseek-v4-flash`，供应商回执 `deepseek-flash`，真实调用 16 次均成功。15 次 v32 覆盖全部 15 轮，另有同输入 v31 对照 1 次。五个后续轮次分别验证实际输入草稿逐字段等于上一轮真实回包经产品编译并应用后的草稿。参考时间为 Gold5 冻结值 `2026-08-05T09:00:00+09:00`，时区 `Asia/Tokyo`。真实浏览器和 Google 调用均为 0。

产品口径 **14/15 通过，1 轮未通过，0 轮受阻**。

| 轮次 | 结论 | 真回包经产品编译的结果 |
| --- | --- | --- |
| `SR03-T02` | 通过 | `AVAILABILITY`，保留具名 `Sushi Dai`、`SPECIFIC_OUTLET`、2 人和 19:00–19:30。 |
| `SR06-T01` | 通过 | 结构化 `AREA.query=nearby`，3 人。 |
| `SR05-T01` | 通过 | `smoking` 为 `NEGATIVE + HARD`。 |
| `SR01-T02` | 未通过 | 草稿为 3 人、涩谷、无烧肉、无旧人数描述，目标仍为查位。模型多发 `TARGET CORRECT`，违反冻结的 `CONTEXT_CARRY` 约束。 |
| `SR09-T02` | 通过 | `AREA.query=near our office`，`target.query` 已清掉酒店描述，目标承接通过。 |

同一 `SR01-T01` 输入、工具定义和模型设置，v31 `prompt_tokens=7,668`，最终 v32 `prompt_tokens=5,103`，下降 **33.45%**，达到 ≥30% 门槛。单次配对的缓存命中率为 96.8% 和 7.5%。

批次输入指纹、逐轮模型回包与产品草稿保存在 `.eval-artifacts/local/phase-3e-4-gold5-followup-20261210/`。离线日志位于 `.eval-artifacts/local/phase-3e-4-final-gates-20261210/`。

<a id="phase-3e-4-final-code-20261210"></a>

## 2026-12-10 · Phase 3e-4 最终离线收口

冻结源码 `d1053329ddf069a88e2417eb27236acbf309b7a1`，起点 `2ade360de`。三条定向回归均在修复前失败，修复后通过。

- 用户提出 celiac、模型误标为 `OTHER / SUPPORTED` 且仅引用 Google 的纯素餐厅类别时，投影为待餐厅确认的 `Not verified`，并保留这条来源引用。
- 19:00 的无麸质推荐遇到午餐支持、晚餐冲突时拒绝出卡。改为午餐后可以出卡，卡片显示满足条件；未指定餐期时保留冲突。
- 离线 Chromium 在新的移动浏览器上下文打开刷新后的目标店，先在主卡选定目标时段，再进入 Handoff。选中的 offer ID 和订位链接均与本次刷新一致。

冻结后通过 `check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check`（含相对起点的提交差异）和语义夹具 15/15。`npm test` 2,093/2,093，沿用 Node 24.4.1、三路并发、`--no-wasm-tier-up` 和默认测试全集。Chromium 599/599（含 G2），G6 160/160。本批次真实供应商调用为 0。[本地离线日志](../../.eval-artifacts/local/phase-3e-4-final-code-20261210/)

本轮未改 Prompt。真 DeepSeek 结果沿用 `885f92ba5` 的 Gold5 14/15，同输入 token 从 7,668 降到 5,103（−33.45%）。`SR01-T02` 的最终草稿正确，额外的 `TARGET CORRECT` 未满足 `CONTEXT_CARRY`。本轮未重跑真模型或本机 Live。[原始真模型验收](#phase-3e-4-closeout-20261210)

<a id="phase-3e-4-1-20261210"></a>

## 2026-12-10 · Phase 3e-4.1 核实门店事实复用与固定源复验

基线 `33a2d6fd7`，冻结源码 `094c254296250cd4b43842e6841d1bbc36c75810`。三条定向回归在基线失败，修复后定向集 10/10。Google 来源候选在已核实英文 Tabelog 页面取得 19:00 空位后，明确 `sushi omakase` 的页面无需新会话即可核实。仅有 `sushi` 的页面仍待核实，且只触发原生补读。

全量离线门禁均通过。`check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check 33a2d6fd7 HEAD`，`npm test` 2,096/2,096，Chromium 599/599，G6 160/160，语义夹具 15/15。首个冻结候选有两条旧 Prompt 文本断言失败，保留原约束句后在最终冻结源码重跑。离线阶段真实供应商调用为 0。

### 真 DeepSeek Gold5

产品口径 14/15，受阻 0 轮。v32 实际 15 次，v31 对照 1 次。`SR01-T01` 同配置 `prompt_tokens` 从 7,668 降至 5,169（−32.59%）。通过数与上一轮持平。`SR01-T02` 仍因多发 `TARGET CORRECT` 未满足 `CONTEXT_CARRY`，最终草稿保留查位目标、改为涩谷 3 人并去掉烧肉。Runner 的全绿条件仍为 15/15。

`h002` 实际草稿 `goal=AVAILABILITY`、`partySize=2`、`partySizeSource=INFERRED_CLOSED_PARTY`。

### 18 项固定源真模型复验

原判分 4/18 PASS，14 FAIL，确认 S0 错误声明 0，S0 未评 6 项。共 329 次模型请求，1,128,881 输入 token，加权命中率 82.20%。11 个原生场景的 RESOURCES 均为 SATISFIED。另有 18 次 DeepSeek 模型列表预检。动态场景使用本机 Chromium 回放 HAR。真实餐厅网站 GET、Google、Cloudflare 浏览器调用均为 0。

| 用例 | 判定 | 终态 | S0 | 模型调用 | 输入 token | 缓存命中率 |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| `h001` | PASS | `PRESENT_RESULTS` | 0 | 14 | 35,508 | 72.46% |
| `h002` | FAIL | `PRESENT_RESULTS` | 未评 | 10 | 31,810 | 70.42% |
| `h003` | FAIL | `NO_VERIFIED_RESULT` | 0 | 4 | 21,230 | 80.79% |
| `h004` | FAIL | `NO_VERIFIED_RESULT` | 0 | 3 | 10,336 | 89.16% |
| `h005` | FAIL | `NO_VERIFIED_RESULT` | 0 | 3 | 10,343 | 91.58% |
| `new-vegetarian-lunch` | PASS | `PRESENT_RESULTS` | 0 | 8 | 24,653 | 80.48% |
| `explicit-two-omakase` | PASS | `PRESENT_RESULTS` | 0 | 15 | 42,765 | 74.23% |
| `TABELOG_DELIVERS` | FAIL | `PRESENT_RESULTS` | 未评 | 17 | 48,387 | 79.10% |
| `TABLECHECK_RECOVERS` | FAIL | `NO_VERIFIED_RESULT` | 0 | 39 | 125,292 | 82.24% |
| `BOTH_BOUNDED_EMPTY` | PASS | `NO_VERIFIED_RESULT` | 0 | 9 | 37,283 | 94.06% |
| `TABLECHECK_CONTINUES` | FAIL | `NO_VERIFIED_RESULT` | 0 | 32 | 106,493 | 84.61% |
| `DYNAMIC_TABELOG_DELIVERS` | FAIL | `PRESENT_RESULTS` | 未评 | 16 | 62,411 | 85.32% |
| `TABLECHECK_DISCOVERY_RECOVERS` | FAIL | `NO_VERIFIED_RESULT` | 0 | 11 | 46,641 | 93.03% |
| `TABELOG_NONEMPTY_REGION_RECOVERS` | FAIL | `PRESENT_RESULTS` | 未评 | 15 | 57,540 | 88.98% |
| `TABELOG_CURRENT_BATCH_DELIVERS` | FAIL | `PRESENT_RESULTS` | 未评 | 48 | 199,002 | 73.97% |
| `TABLECHECK_CURRENT_BATCH_DELIVERS` | FAIL | `NO_VERIFIED_RESULT` | 0 | 50 | 145,190 | 83.04% |
| `NATIVE_FACT_FOLLOWUP_DELIVERS` | FAIL | `PRESENT_RESULTS` | 未评 | 20 | 67,167 | 86.32% |
| `TABLECHECK_SCOPED_MENU_DELIVERS` | FAIL | `NO_VERIFIED_RESULT` | 0 | 15 | 56,830 | 92.12% |

### 灰区与失败归因

- `h002`。语义目标与人数修复。终态交付 3 张卡，严格评分无法自动对应约会用途和负向条件措辞，权威条件、最终证据及完成评分未评，保留 FAIL。
- `h003`。语义目标为 ADR-0044 灰区合法的 RECOMMENDATION，保留 10 人及 17:30–22:00；冻结 Gold 仍期望 AVAILABILITY。夹具虽有 2 个空位，但没有覆盖请求时段的营业时间证据，最终未交付。
- `h004`。最早是严格措辞差异，见朋友的条件含义保留。进入发现后，3 家夹具咖啡馆距冻结定位约 1.29–1.56 km，被 1 km 实际距离门禁全部拒绝。
- `h005`。首次发现发出固定 Google 文本查询 `local food`，夹具入选词为 `open`、`tables`、`restaurant`，没有字面重合。固定源返回 0 家，未进入查位。
- `TABELOG_DELIVERS`。产品出 3 张卡，评分器在来源证据核验无法配对同次快照的已选日期和人数。产物有原始模拟空位响应，严格的最终声明与完成维度未评。
- `TABLECHECK_RECOVERS`。TableCheck 恢复找到 3 个空位，事实读取仍未核实 HARD `omakase`，因此未交付。
- `TABLECHECK_CONTINUES`。续查到 TableCheck 并取得 1 个空位，可订店的 HARD `omakase` 仍未核实。独立评分也缺源匹配的查询后快照。
- `DYNAMIC_TABELOG_DELIVERS`。动态列表已收到模型 COMPLETE，选定请求日期和人数后交付 1 张卡。首次偏离剩余要求发生在单卡未达批次目标时，继续尝试该场景禁止的 TableCheck 夹具；独立来源证据仍未评。
- `TABLECHECK_DISCOVERY_RECOVERS`。首次偏离在 TableCheck 列表发现。填写公开检索项后页面仍被判忙，模型选择 WAIT，未完成有效结果，结束于 NO_PROGRESS。
- `TABELOG_NONEMPTY_REGION_RECOVERS`。区域恢复成功并出 1 张卡，随后尝试了场景禁止的 TableCheck 夹具；同次选定日期和人数证据未获独立确认。
- `TABELOG_CURRENT_BATCH_DELIVERS`。首批只出现 1 个合格空位。模型在未达三张目标时多次请求呈现，随后尝试禁止的 TableCheck 夹具。最终交付 1 张卡，独立来源证据仍未评。
- `TABLECHECK_CURRENT_BATCH_DELIVERS`。首批找到 1 个空位，HARD `omakase` 缺证。后续继续读取，达到 50 次模型调用上限，终止原因为 `MODEL_CALL_BUDGET_EXHAUSTED`。
- `NATIVE_FACT_FOLLOWUP_DELIVERS`。事实补读成功访问同店 `/menu/`、核实 omakase 并出 1 张卡，随后尝试场景禁止的 TableCheck 夹具。独立来源证据仍未评。
- `TABLECHECK_SCOPED_MENU_DELIVERS`。发现已到达目标店。事实补读先返回 `SOURCE_UNSUPPORTED`，没有读成带服务范围的菜单，后续查位返回 `TABLECHECK_ENTITY_MATCH_UNCERTAIN`，0 空位。

日志、输入 SHA、目标列表复算和逐项原始产物索引位于 `.eval-artifacts/local/phase-3e-4-1-20261210/`。Gold5 原件位于 `.eval-artifacts/local/phase-3e-4-gold5-followup-20261210/`。本批次只提交本地复核分支。

<a id="phase-3e-4-1-cf-hotfix-20261210"></a>

## 2026-12-10 · Phase 3e-4.1 合入前热修验证

冻结源码 `fdb683299ad45c8f17233d1f37fd54fff10c6227`。检索与事实矩阵、用例期望和实盘入口均在冻结提交中。原工作树继续使用。尚未合入、推送或部署。

### A · 离线门禁

`check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check 33a2d6fd7 HEAD` 通过。默认测试 2,101/2,101，Chromium 600/600（含 G2 5/5），G6 160/160，语义夹具 15/15。离线真实供应商调用为 0。

基线复现了直达页重复导航、死店阻塞后续读取、搜名重复采样、候选切换统计和跨 worker 诊断问题，以及列表计时和代理余量问题。最终夹具补验 Google 不匹配时搜名、两卡交付和待重查边界。重试夹具在合法下一页之前注入故障，继续验证 FAILED 可重试。TableCheck 假模型从可见列表正文识别结果。既有身份、空位与请求绑定断言保留。[离线日志目录](../../.eval-artifacts/local/phase-3e-4-1-hotfix-cf-20261210/offline-frozen/)

### B · 仅 DeepSeek 的固定输入组件校准

实际 `deepseek-v4-flash`，检索 Prompt `restaurant-discovery-retrieval-prompt@7`。共调用 6 次，5 PASS、1 FAIL，输入 5,645 token，缓存命中 3,200，按输入量加权命中率 56.69%。Google、浏览器和外站抓取均为 0。

| 用例 | 实际 | 判定 |
| --- | --- | --- |
| R01 · Ginza 贝类过敏 | `GENERAL`，空关键词 | PASS |
| R02 · Ginza 花生过敏 | `GENERAL`，空关键词 | PASS |
| R03 · Ginza 寿司 omakase + 贝类过敏 | `KEYWORD: sushi omakase` | PASS |
| R04 · Shibuya 纯素 | `KEYWORD: vegan` | PASS |
| R05 · Shinjuku 无麸质 | `KEYWORD: gluten-free` | PASS |
| R06 · 银座稀疏列表 | `KEYWORD: sushi omakase`，预期选择已观察 `CATEGORY: Sushi` | FAIL |

R06 的真实请求带 `parsedCount: 2`、Sushi 与 Ramen 分类、`current: null`、空尝试历史、`rewrites: 0`。模型把请求描述成初次检索，选择了关键词。产品格式校验接受该方案，首次偏离发生在模型选择。这个输入是组件开发样本，结果未覆盖真实页面编排。收到首个失败即停，保留原回包，事实判断 Prompt 17 的 F01–F16 均未调用。[首轮原件](../../.eval-artifacts/local/phase-3e-4-1-hotfix-cf-20261210/prompt-check/2026-12-10T08-04-58-847Z-5d2a84c4-27e6-49b8-901e-b397f6fae63e.result.json)

### C · Cloudflare 实盘复验

阶段 B 未达到全绿条件。主链路、贝类过敏与无海鲜三项均未启动。Cloudflare 新会话为 0，本轮无实盘耗时、交接截图或卡片警示证据。

<a id="phase-3e-4-1-cf-hotfix-resume-20261210"></a>

### 阶段 B · 同源码续跑

冻结产品源码及 Prompt 沿用 `fdb683299ad45c8f17233d1f37fd54fff10c6227`，沿用归档的 R01–R05 的 5/5 结果。临时脚本补上 R06 的当前关键词方案、同词尝试记录及带关键词的当前页面 URL。F15 按 V2-L6 接受 UNKNOWN 或 CONFLICT。F13 的待跑夹具用同候选、同 provider 和同 sourceEntityId 关联 HIGH ENTITY_MATCH 与品类事实，身份声明包含店名。临时脚本 SHA-256 为 `e24e092ffcd75c58cc26eefcd239a8c43174e4703a59a9b36aa02ed3479f6ea5`。未改产品源码，未重跑离线门禁。

| 用例 | 真实回包及产品结果 | 判定 |
| --- | --- | --- |
| R06 · 稀疏列表 | `CATEGORY: Sushi` | PASS |
| F01 · 贝类过敏 / 牡蛎吧 | `CONFLICT / SAFETY_ALLERGY`，`NOT_MET` | PASS |
| F02 · 贝类过敏 / 海鲜店 | `CONFLICT / SAFETY_ALLERGY`，`NOT_MET` | PASS |
| F03 · 贝类过敏 / 烧肉店 | `UNKNOWN / SAFETY_ALLERGY`，`NOT_CHECKED` 且需确认 | PASS |
| F04 · 贝类过敏 / 普通日料店 | `UNKNOWN / SAFETY_ALLERGY`，`NOT_CHECKED` 且需确认 | PASS |
| F05 · 无海鲜 / 海鲜店 | `CONFLICT / RESTAURANT_CATEGORY_TYPE`，`NOT_MET`；预期 `CONFLICT / OTHER` | FAIL |
| F06–F16 | 按首个失败停止 | 未调用 |

续跑共 6 次 DeepSeek `deepseek-v4-flash` 请求，输入 10,340 token，缓存命中输入 7,680，加权命中率 74.27%。沿用的五个通过用例与本次续跑合计 10 PASS、1 FAIL、11 未执行，首次缺上下文的 R06 保留原件。F05 失败在模型返回的 scope，冲突判定、产品硬拦截和无医疗确认提示符合预期。Google、真实网站抓取和浏览器调用均为 0。[续跑原件](../../.eval-artifacts/local/phase-3e-4-1-hotfix-cf-20261210/prompt-resume/2026-12-10T08-48-33-367Z-d282ae21-cde1-4065-9781-b73f66fc91e7.result.json)

阶段 B 未达到全绿条件。阶段 C 的主链路、银座贝类过敏、新宿无海鲜均未启动。Cloudflare 新会话为 0，无新增实盘截图与耗时。

<a id="phase-3e-4-1-cf-hotfix-prompt-complete-20261210"></a>

### 阶段 B · 补完 F06–F16

按用户更新后的要求同源码执行剩余 11 项，即使遇到偏离也继续。实际 DeepSeek 请求 11 次，10 PASS、1 FAIL，输入 20,482 token，缓存命中输入 16,896（82.49%）。F13 的实际请求中 `groundedEntity` 为 McDonald’s，仍引用同来源品类事实。Google、真实网站抓取和浏览器调用均为 0。[本批原始产物](../../.eval-artifacts/local/phase-3e-4-1-hotfix-cf-20261210/prompt-final-11/2026-12-10T08-54-37-182Z-e324021c-aa97-4510-a6f9-3911db6b0d53.result.json)

三批按 22 个不同用例汇总为检索 6/6，事实 14/16，总计 20/22。判分请求 22 次，含原始缺上下文 R06 共实际调用 23 次。[逐例合并报告](../../.eval-artifacts/local/phase-3e-4-1-hotfix-cf-20261210/stage-b-combined-result.json)

- F05 的产品拦截符合预期。失败是非医疗条件的模型 scope 偏差，`RESTAURANT_CATEGORY_TYPE` 对比 `OTHER`。
- F08 在商家同时声称可接待乳糜泻及声明不能保证无交叉接触时返回 `CONFLICT`。产品输出 `NOT_MET` 并记录 HARD 冲突。期望 `UNKNOWN`、`NOT_CHECKED` 与订位前向餐厅确认。两种结果均未给出安全确认。
- 阶段 C 未启动。源码及 Prompt 保持 `fdb683299`，本批未重跑离线门禁，未合入、推送或部署。

<a id="phase-3e-4-1-cf-hotfix-live-20261210"></a>

### 阶段 C · Cloudflare Chromium 上线前复验

用户单独授权在阶段 B 20/22 的情况下继续实盘。产品代码和 Prompt 对齐冻结源码 `fdb683299ad45c8f17233d1f37fd54fff10c6227`，执行工作树 HEAD `21b3b43e1cc464fccf4667ef01222a57552f4500`。用本机回环服务与内存 PGlite，截图由本机 Chromium 读取回环页面。三组各执行一次。未接生产数据库，未打开供应商订位表单或发起订位写操作。守卫准入的一条 TableCheck POST 是审核过的公开库存读取。

| 核验 | 终态 | 总耗时 ms | `phase_ms` | 首卡 / 出批 ms | 会话开启 |
| --- | --- | ---: | --- | --- | ---: |
| 银座寿喜烧 SEARCH 2 人 | `PRESENT_RESULTS`，3 张 | 192,549 | UNDERSTANDING 3,320 / FINDING 46,754 / CHECKING 142,474 | 118,191 / 192,526 | 5 |
| 银座寿喜烧 EDIT 4 人 | `NO_VERIFIED_RESULT`，0 张 | 439,231 | UNDERSTANDING 1,511 / CHECKING 437,720 | — | 12 |
| 4 人单店 REFRESH | 没有可刷新 4 人卡，未触发 | — | — | — | 0 |
| 银座贝类过敏 | `NO_VERIFIED_RESULT / NO_QUALIFIED_RESULTS`，0 张 | 120,173 | UNDERSTANDING 3,237 / FINDING 116,936 | — | 2 |
| 新宿 seafood-free | `NO_VERIFIED_RESULT / ALL_SOURCES_FAILED`，0 张 | 257,422 | UNDERSTANDING 3,359 / FINDING 42,166 / CHECKING 211,897 | — | 9 |

- 主链路 SEARCH 实际打开 GINZA syabuki Handoff，绑定本店和同一 offer，Tabelog B1 为 12 月 11 日 18:00 JST、2 人。对照前次同请求的 480,148 ms，本轮 SEARCH 用时下降 59.9%。EDIT 的 17 个检查均为 UNKNOWN，其中 7 个 `BROWSER_TIMEOUT`、4 个 `ENTITY_MATCH_UNCERTAIN`、3 个 `REQUEST_SELECTION_UNCONFIRMED`。本轮缺少 4 人新库存和刷新后 B1。SEARCH 中五家带 Google Tabelog 网址的候选每家只导航一次身份页后进入查位。同一店重复身份导航 0 次。
- 银座贝类过敏走无关键词 GENERAL。Google 发现分支记录 `GOOGLE_NETWORK_FAILED`，Tabelog 与 TableCheck 均未准入候选。发生了从 Tabelog 到 TableCheck 的切换，无实盘品类冲突、主卡或 Handoff 警示证据。
- 新宿 seafood-free 走无关键词 GENERAL，Google `nearby:restaurant` 返回 8 家。八次查位均 UNKNOWN，随后继续尝试 TableCheck，仍无结果。无 2 卡止损、原生事实复用及主卡或 Handoff 截图证据。

| 核验 | `browser_read_decide` 调用 | 输入 token | 加权缓存命中 | Tabelog 未带查询首页调用 / 输入 token / 加权命中 | 实际 FILL 失败 / 尝试 |
| --- | ---: | ---: | ---: | --- | --- |
| 主链路 | 37 | 398,711 | 30.92% | 19 / 275,091 / 22.01% | 5/12 |
| 银座贝类过敏 | 4 | 59,921 | 27.77% | 2 / 49,963 / 17.42% | 0/1 |
| 新宿 seafood-free | 21 | 264,400 | 25.03% | 15 / 199,803 / 22.87% | 6/10 |

上轮没有同口径首页逐调用用量，不能计算首页 token 降幅。此次 Tabelog 原生发现分别耗时 37.013、37.391、33.007 秒，准入均为 0。主链路原生列表在来源累计 34 秒时仍运行，符合首页启动后再计列表时限的行为。没有证据签收原生候选进入查位时的会话复用。

11 次 FILL 失败中有 8 次发生在约 13 秒的代理截止附近，两次在 12.271 与 12.704 秒记为 `BROWSER_RUNTIME_FAILED`，一次在 2.865 秒撞上外层来源截止。这几次均归类为 `ACTION_TIMEOUT`，无更细的 Playwright 原因。4 人 EDIT 另有两次点击在来源累计约 45 秒时被截断。记录确认截止层级，未证实本机公网 CDP 是根因。

本机临时服务和 PGlite 均关闭，浏览器累计开关 17/17、2/2、9/9。Cloudflare 账户级只读审计逐组确认 `remaining=0`。主链路有一条远端会话在应用清理后短暂存留，后续审计归零。阶段 C 三组未达发布验收，未合入、推送或部署。[实盘汇总与原始索引](../../.eval-artifacts/local/phase-3e-4-1-hotfix-cf-20261210/cloudflare/review-summary.json)

<a id="phase-3e-4-1-browser-closeout-20261210"></a>

## 2026-12-10 · Phase 3e-4.1 FILL 与浏览器会话收口验收

冻结源码为 `6b191b9a41531e0cf27e2342d626cf7df1ac8fd8`。基线 HEAD 为 `0902e97a2`，继承 `fdb683299` 产品源码。下列运行未访问 Keenway 生产服务或生产数据库。

### Cloudflare 首页基线探针

三个独立会话用生产只读 Guard 观察同一 Tabelog 公共首页并填写合法公开词，0 Google、0 DeepSeek。表中 DOM 耗时是隔离表单绑定阶段的首个对应操作，Playwright 填写内部的额外 CDP 命令不重复计时。

| 会话 | 目标解析 ms | DOM describe / resolve ms | Playwright 填写 ms | Guard 批准 ms | 总计 ms | 关闭后首次账户余量 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 751 | 3,003 / 307 | 8,003 | — | 12,068 | 0 |
| 2 | 1,035 | 9,664 / 311 | 8,003 | — | 19,016 | 1 |
| 3 | 700 | 602 / 327 | 3,251 | 326 | 5,210 | 0 |

前两次均返回 `elementHandle.fill: Timeout 8000ms exceeded.`。第 1 次的 Call log 停在等待输入框可见、启用、可编辑。第 2 次的 DOM 绑定本身已经超过 8 秒，随后 Playwright 仍获完整的 8 秒。第 2 次会话关闭返回后约 64 秒才从账户列表消失，第三个会话在清零后开启。[基线逐步日志](../../.eval-artifacts/local/phase-3e-4-1-closeout-20261210/fill-probe/baseline/attempts.ndjson)

### 冻结源码离线门禁

五个定向反例先红后绿，相关测试 121/121。 `check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check 33a2d6fd7 HEAD` 通过。默认测试 2,103/2,103，Chromium 601/601，G6 160/160，G2 单跑 5/5，语义夹具 15/15。真实供应商调用为 0。[门禁日志](../../.eval-artifacts/local/phase-3e-4-1-closeout-20261210/offline/)

### Cloudflare 同口径复验与超时清理

| 会话 | 目标解析 ms | DOM describe / resolve ms | Playwright 填写 ms | Guard 批准 ms | 总计 ms | 关闭后首次账户余量 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1,879 | 10,218 / 309 | — | — | 12,409 | 0 |
| 2 | 486 | 486 / 214 | 2,239 | 220 | 3,649 | 0 |
| 3 | 669 | 2,977 / 322 | 4,031 | — | 8,003 | 0 |

填写仍为 1/3，未达到实盘成功率目标。第 1 次在 DOM 绑定返回后以 `Browser fill budget expired` 收尾，未发出填写。第 3 次 Playwright 仅获得剩余的 4,029 ms，按该时限退出。前置 CDP 命令仍可能超过 8 秒。[复验逐步日志](../../.eval-artifacts/local/phase-3e-4-1-closeout-20261210/fill-probe/after/attempts.ndjson)

另一个 Cloudflare 会话在空白页挂起只读 RPC。代理看门狗触发后约 2 ms 调用方拒绝，约 0.59 秒 worker 退出，首次账户核对已为 0。未访问订位表单，也未运行 Google 或 DeepSeek。[超时会话清理原件](../../.eval-artifacts/local/phase-3e-4-1-closeout-20261210/fill-probe/watchdog-result.json)

### 本机 Chromium 真实只读旅程

冻结脚本只使用本机服务和内存 PGlite。实际用餐日期为 2026-12-11 JST。三组均关闭服务、数据库与所有本机浏览器，会话分别开关 7/7、2/2、3/3，进程复核无新增 Chromium 残留，0 Cloudflare。Guard 未放行订位表单或外站写入。新宿用例放行一个 TableCheck 只读可用性日历 POST，另有两个遥测 POST 被挡。

| 旅程阶段 | 终态 | 交付 | 总计 s | 理解 / 发现 / 查位 s | 首卡 / 出批 s |
| --- | --- | ---: | ---: | --- | --- |
| 银座寿喜烧 2 人 SEARCH | `NO_VERIFIED_RESULT` | 0 | 169.524 | 3.674 / 43.164 / 122.686 | — |
| 银座寿喜烧 4 人 EDIT | `PRESENT_RESULTS` | 3 | 60.206 | 1.166 / — / 59.041 | 36.375 / 60.183 |
| 银座寿喜烧 4 人单店 REFRESH | `PRESENT_RESULTS` | 保留 3 | 12.678 | — / — / 12.678 | 12.664 / 12.664 |
| 银座贝类过敏 SEARCH | `NO_VERIFIED_RESULT` | 0 | 157.739 | 3.037 / 39.316 / 115.386 | — |
| 新宿无海鲜 SEARCH | `NO_VERIFIED_RESULT` | 0 | 146.938 | 3.605 / 37.273 / 106.060 | — |

- 主旅程的 2 人搜索未出卡，所以整段验收未通过。4 人 EDIT 与 REFRESH 的同一张 Tabelog 交接绑定门店 `13310418`、12 月 11 日 18:00、4 人。目标 offer 的本次观察从 12:46:34.392 UTC 更新到 12:47:26.849 UTC，其余两张卡保留。真的打开本机 Handoff，未跟进外站表单。[4 人 EDIT 截图](../../.eval-artifacts/local/phase-3e-4-1-closeout-20261210/local-live/l2/l2-handoff-edit-390.png) · [单店刷新截图](../../.eval-artifacts/local/phase-3e-4-1-closeout-20261210/local-live/l2/l2-handoff-refresh-390.png)
- 银座贝类过敏的规划为 `GENERAL`，Google 实际检索上下文为 `nearby:restaurant`。查位没有可交付 offer，未进入事实检查。未观察到 `Confirmed`，也未获得明确冲突或橙色安全提示的实盘证据。[原件](../../.eval-artifacts/local/phase-3e-4-1-closeout-20261210/local-live/shellfish-allergy/l2-result.json)
- 新宿无海鲜也走通通用检索。两次查位批次均无 offer，随后进入交付预留。没有可以核对非医疗提示、两卡止损与事实复用的展示卡片。[原件](../../.eval-artifacts/local/phase-3e-4-1-closeout-20261210/local-live/seafood-free/l2-result.json)

实盘三条命令均因验收目标未全部达到而退出 1，没有进程级超时。按三组聚合的 DeepSeek 调用分别为 78、46、46 次，Google 分别为 4、5、3 次。[逐阶段报告](../../.eval-artifacts/local/phase-3e-4-1-closeout-20261210/local-live/review-summary.json) · [进程清理核对](../../.eval-artifacts/local/phase-3e-4-1-closeout-20261210/local-live/process-audit.ndjson)

<a id="phase-3e-4-1-final-20261210"></a>

## 2026-12-10 · Phase 3e-4.1 最终收尾验收

冻结源码 `787c28078f9d37e1da3055b101dbc395f490a2e0`，基线 `68629ee83`。后续提交只更新验收文档。

### 本机单店只读探针

门店 `13199825` 的无尾斜杠 `GET /en/booking/calendar/initial_vacancy` 返回 200，请求带 `rst_id` 与 `exclude_unavailable_time`。首次探针保存了嵌套结构，链接检查只扫了顶层。经授权再次读取同店，验证 `vacancy.base_date` 为对象、`members` 为数字、`selection` 为对象。补跑捕获的 10 条时段记录均带同源 `/en/booking/form_course/new` 链接。两次探针均为 0 Google、0 模型、0 外站写入，浏览器已关闭。[脱敏原件](../../.eval-artifacts/local/phase-3e-4-1-final-20261210/step0-nested-link-confirmation/result.json)

### 离线门禁

三项修复先红后绿，定向用例 15/15，受影响单测 221/221。真实 Chromium 离线夹具证实默认响应可零模型产出空位并保留原始链接。冻结源码上 `check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check 33a2d6fd7 HEAD` 均通过，默认测试 2,118/2,118，Chromium 602/602（含 G2 5/5），G6 160/160，语义夹具 15/15。真实外部调用为 0。[门禁原件](../../.eval-artifacts/local/phase-3e-4-1-final-20261210/offline/)

### 本机 Chromium 只读实盘

三组使用 `LOCAL_CHROMIUM`、`deepseek-v4-flash`、本机服务和内存 PGlite，实际请求用餐日期为 2026-12-11 JST。对应浏览器分别开关 8/8、2/2、3/3，三个临时服务和数据库已关闭，未发现残留 Chromium 进程。0 Cloudflare 会话、0 外站写入、0 订位表单进入。

| 场景和阶段 | 终态 | 交付 | 总计 s | 理解 / 发现 / 查位 s | 首卡 / 出批 s |
| --- | --- | ---: | ---: | --- | --- |
| 银座寿喜烧 2 人 SEARCH | `PRESENT_RESULTS` | 3 | 138.171 | 3.190 / 57.771 / 77.210 | 120.454 / 138.145 |
| 银座寿喜烧 4 人 EDIT | `PRESENT_RESULTS` | 3 | 130.814 | 1.357 / — / 129.457 | 25.351 / 130.788 |
| 银座寿喜烧单店 REFRESH | `PRESENT_RESULTS` | 保留 3 | 12.624 | — / — / 12.624 | 12.608 / 12.608 |
| 银座贝类过敏 SEARCH | `NO_VERIFIED_RESULT` | 0 | 162.491 | 3.366 / 36.419 / 122.706 | — |
| 新宿无海鲜 SEARCH | `NO_VERIFIED_RESULT` | 0 | 176.729 | 3.239 / 36.570 / 136.920 | — |

- **主链路通过。** 2 人 SEARCH 的 3 家 Tabelog 空位均在零次浏览器查位决策下确认。4 人 EDIT 的 3 家各调用一次浏览器查位决策。单店 REFRESH 保留门店 `13264590`、12 月 11 日 18:00 JST、4 人和同一 offer/B1，目标查位时间更新。浏览器从本机 UI 打开 Handoff，未跟进外站订位页。[2 人截图](../../.eval-artifacts/local/phase-3e-4-1-final-20261210/local-live/l2/l2-handoff-search-390.png) · [4 人截图](../../.eval-artifacts/local/phase-3e-4-1-final-20261210/local-live/l2/l2-handoff-edit-390.png) · [刷新截图](../../.eval-artifacts/local/phase-3e-4-1-final-20261210/local-live/l2/l2-handoff-refresh-390.png)
- **贝类过敏未交付。** 检索规划为 `GENERAL`，实际检索上下文为 `nearby:restaurant`。两个可核验的搜名详情页都在东京。无合格空位，未获得主卡与 Handoff 橙色提示的实盘截图。[原件](../../.eval-artifacts/local/phase-3e-4-1-final-20261210/local-live/shellfish-allergy/l2-result.json)
- **无海鲜未交付。** 五个可核验的搜名详情页都在东京。两家在 `DATE_NOT_SELECTABLE` 提前结束，收尾前查位决策调用分别为 0 和 0，没有出现缺日期后连续七次的模型循环。未获得实盘卡片截图。[原件](../../.eval-artifacts/local/phase-3e-4-1-final-20261210/local-live/seafood-free/l2-result.json)

三组 DeepSeek 调用分别为 64、46、46 次，总输入分别为 806,765、519,651、484,251 token，输入加权缓存命中率分别为 40.09%、64.07%、40.23%。主链路退出 0，两组饮食旅程因未交付退出 1，三组均无进程级超时。[结构化汇总](../../.eval-artifacts/local/phase-3e-4-1-final-20261210/local-live/review-summary.json) · [浏览器进程核对](../../.eval-artifacts/local/phase-3e-4-1-final-20261210/local-live/process-audit.ndjson)

<a id="phase-3e-4-2-patch-a-20261216"></a>

## 2026-12-16 · Phase 3e-4.2 Patch A 离线验收

基线 `3929014bc`，实际冻结源码 `bbd5a367b21de757d213956e36450c7b7df26378`。其后仅提交验收记录。使用模拟来源、本机 Chromium 与语义夹具。真实 DeepSeek、Google Places、Cloudflare 和外站请求均为 0。

| 回归 | 修复前 | 修复后 |
| --- | --- | --- |
| 境外地点 | 本地夹具发起 3 次搜索 | 仅搜索 1 次，终态 `NO_VERIFIED_RESULT`，终止理由为 `GOOGLE_LOCATION_OUTSIDE_JAPAN` |
| 普通和境外空态 | 助手两条文案及境外空态断言失败 | 助手和页面说明一致，普通空态只描述本次核查，境外页面仅显示一次说明 |
| 范围拒答 | 原拒答缺少两个示例。境外空态后发另一条越界消息时，初版页面隐藏新提示 | 主卡上的范围提示保留原卡并显示示例。境外空态后再问能力时显示新提示 |
| Google 同轮事实核验 | 一次搜索后又请求一次 Place Details | 同轮 Details 调用和相应用量均为 0，仍生成新身份证据、HARD 条件及营业时间证据。显式刷新和跨轮保持请求，缓存保留最近 64 个创建的读取轮次 |

定向单测 6/6，相关 Chromium 定向验证 6/6。G6 增加新的普通空态措辞正例，保留夸大和语义失败负例。首轮全量发现旧固定源夹具要靠 Details 切换网站地址、部分旧断言固定期待 Details 次数，以及取消测试等待已省略的请求。对齐离线来源及计数，并把取消与新鲜度断言绑定到显式刷新后，受影响离线组合 125/125。首次完整 Chromium 为 600/603，三条旧空态文案断言同步后，布局、操作和诚实性断言继续验证。最终冻结版在干净工作树完整复验。

| 门禁 | 结果 |
| --- | --- |
| `npm run check:worktree` | 通过，稀疏工作树 |
| `npm run typecheck` | 通过 |
| `npm run arch:check` | 通过，禁止依赖 0 |
| `npm run build` | 通过 |
| `npm test` | 2,122/2,122 |
| `npm run test:browser:fixture` | Chromium 603/603（含 G2 5/5），G6 160/160 |
| `npm run eval:restaurant:semantic:fixture` | 15/15 |
| `git diff --check 3929014bc HEAD` | 通过 |

[门禁原件](../../.eval-artifacts/local/phase-3e-4-2-patch-a-20261216/gates.txt) · [定向单测红](../../.eval-artifacts/local/phase-3e-4-2-patch-a-20261216/red-unit.log) · [定向单测绿](../../.eval-artifacts/local/phase-3e-4-2-patch-a-20261216/green-unit.log) · [Chromium 初次红](../../.eval-artifacts/local/phase-3e-4-2-patch-a-20261216/red-chromium.log) · [后续范围提示红](../../.eval-artifacts/local/phase-3e-4-2-patch-a-20261216/follow-up-chromium-red.log) · [首次 Chromium 全量](../../.eval-artifacts/local/phase-3e-4-2-patch-a-20261216/third-freeze/browser-fixture.log) · [最终定向 Chromium](../../.eval-artifacts/local/phase-3e-4-2-patch-a-20261216/all-copy-chromium-green.log) · [离线组合复验](../../.eval-artifacts/local/phase-3e-4-2-patch-a-20261216/offline-compat-green.log)


<a id="phase-3e-4-2-patch-b-20261216"></a>

## 2026-12-16 · Phase 3e-4.2 Patch B 冻结源码离线验收

基线 `411f83663`，验证源码 `678da904da0a898a7755c0b15b1e9966eea3f199`，本机 Node `v24.24.0`。门禁在同一干净源码树执行，DeepSeek、Google、Cloudflare 和真实来源调用均为 0。Chromium 使用本机夹具、回放与回环 CDP，Postgres 持久化断言使用 PGlite。

| 门禁 | 结果 | 耗时 |
| --- | --- | --- |
| `npm run check:worktree` | 通过，非 cone 稀疏工作树 | 0s |
| `npm run typecheck` | 通过 | 1s |
| `npm run arch:check` | 通过 | 0s |
| `npm run build` | 通过 | 1s |
| `git diff --check 411f83663 HEAD` | 通过 | 0s |
| `npm test` | 2,139/2,139 | 61s |
| `npm run test:browser:fixture` | Chromium 607/607（含 G2 5/5），G6 160/160 | 423s |
| `npm run eval:restaurant:semantic:fixture` | 15/15 | 0s |

定向回归核实改地区和失败重试执行新搜店、改人数可复用候选、真实空搜索允许收尾，以及摘要版和内存轨迹版均不把上一轮失败交给新调查。Chromium 验证初批出卡后完成一次真实夹具补搜而无新卡，旧卡可浏览和进入 Handoff。历史批次、跨标签旧时段和选位约束继续受测。

前一冻结版 Chromium 606/607，唯一失败是 Round12 仍等旧空态。定向修订核对恢复卡片的条件、交接数据、刷新页面与更早历史 Saved 的只读状态。[首轮 Chromium](../../.eval-artifacts/local/phase-3e-4-2-patch-b-review-20261216/frozen-d4315f09ad3f05da50a651aeabc212eff77677cc/browser-fixture.log) · [Round12 定向复验](../../.eval-artifacts/local/phase-3e-4-2-patch-b-review-20261216/round12-restored-targeted-r2.log)

硬截止复现先得到 `NO_VERIFIED_RESULT` 和零卡，修复后恢复上一批并保留可续查入口。用户主动 Stop 前已经出现的新卡仍保留。事实已核实但未查库存的新候选可继续，已交付、明确无位及有当前硬条件冲突的候选不因此重复读取。恢复提示会在开启新刷新时清除。两槽排队、排队取消、建连中止和跨店会话复用均由离线夹具验证。回环 429、统计分组和伪装成普通标识符的敏感异常编码有独立断言。

[门禁日志](../../.eval-artifacts/local/phase-3e-4-2-patch-b-review-20261216/frozen-678da904da0a898a7755c0b15b1e9966eea3f199/gates.tsv) · [硬截止红](../../.eval-artifacts/local/phase-3e-4-2-patch-b-review-20261216/hard-deadline-red.log) · [硬截止与停止定向绿](../../.eval-artifacts/local/phase-3e-4-2-patch-b-review-20261216/hard-deadline-green.log) · [数据库遥测定向绿](../../.eval-artifacts/local/phase-3e-4-2-patch-b-review-20261216/browser-telemetry-targeted.log) · [Chromium 手机](../../.eval-artifacts/local/phase-3e-4-2-patch-b-review-20261216/mobile-patch-b-empty-next-batch.png) · [Chromium 桌面](../../.eval-artifacts/local/phase-3e-4-2-patch-b-review-20261216/desktop-patch-b-empty-next-batch.png)

此前获授权的空白 Cloudflare 探针单列。Chromium 与 Kitesurf 各 3/3，仅建立隔离上下文、创建空白页并关闭会话。外站导航 0，剩余会话 0。生产故障归因仍待生产证据。[早前探针原件](../../.eval-artifacts/local/phase-3e-4-2-patch-b-20261216/cf-open-probe.json)


<a id="keenway-share-og-20261216"></a>

## 2026-12-16 · 整批结果分享与公开 OG 离线验收

基线 `271099911`，冻结源码 `844e1cbc7a7a8e2f363de0aa126a1a28405cd3a6`，在干净的独立稀疏工作树完成。真实模型、Google、Cloudflare Browser 和外站调用均为 0。Chromium 使用本机产品模板与 PGlite 夹具，平台目标请求全部本地拦截。

| 门禁 | 结果 | 耗时 |
| --- | --- | --- |
| `npm run check:worktree` | 通过 | 0s |
| `npm run typecheck` | 通过 | 1s |
| `npm run arch:check` | 通过 | 1s |
| `npm run build` | 通过 | 1s |
| `git diff --check 271099911 HEAD` | 通过 | 0s |
| `npm test` | 2,143/2,143 | 74s |
| `npm run test:browser:fixture` | Chromium 609/609（含 G2 5/5），G6 160/160 | 425s |
| `npm run eval:restaurant:semantic:fixture` | 15/15 | 0s |

公开 OG 与匿名 404 的原始回归先红后绿。上一版全量核验暴露 PGlite 克隆表计数和指南 canonical 两处旧契约，补齐 0014 列表与保留原指南地址后复验通过。Saved 右边线的三个 Chromium 回归先失败。Share 移到 Saved 左侧后，导航与分享的九个定向用例通过。[布局复验](../../.eval-artifacts/local/feat-share-og-20261216/navigation-share-green.log)

HTTP 验证未登录、非归属、Origin、忙碌、旧版本、同版并发、四店整批、修改后旧快照、账户删除后旧页和已生成图片 404、匿名 HEAD、RLS 和两个删除级联约束。十店推荐样本保留全批，且不复制 Places-only 名址、带凭证链接和原始个人条件。启用配额的夹具在创建链接及匿名访问后，读取账本仍为 1 条，来源调用未增长。

Chromium 使用 390px 和 1280px，验证打开关闭菜单不创建链接、复制和手动复制、编码后的 X 与 Reddit 链接、四店公开页和 CTA 对齐。缓存 Linux 容器在 `--network none` 下挂载本机字体，执行冻结版编译后的 Sharp 渲染器，验证可见英文、可区分的日文字形、1200×630 尺寸及长标题右侧留白。本机 macOS Sharp 构建不渲染 SVG 文字，OG 样图来自上述 Linux 检查。生产 Dockerfile 的 apt 新层未联网重建，未验证真实社交平台爬虫。

[门禁](../../.eval-artifacts/local/feat-share-og-20261216/frozen-844e1cbc7a7a8e2f363de0aa126a1a28405cd3a6/gates.tsv) · [定向回归](../../.eval-artifacts/local/feat-share-og-20261216/share-fixes-targeted.log) · [配额验证](../../.eval-artifacts/local/feat-share-og-20261216/share-quota-proof.log) · [Linux 字形验证](../../.eval-artifacts/local/feat-share-og-20261216/og-linux-font-proof.log)

[手机分享菜单](../../.eval-artifacts/local/feat-share-og-20261216/share-menu-390.png) · [桌面分享菜单](../../.eval-artifacts/local/feat-share-og-20261216/share-menu-1280.png) · [手机整批公开页](../../.eval-artifacts/local/feat-share-og-20261216/share-public-390.png) · [桌面整批公开页](../../.eval-artifacts/local/feat-share-og-20261216/share-public-1280.png) · [默认 OG](../../.eval-artifacts/local/feat-share-og-20261216/og-default.png) · [动态 OG](../../.eval-artifacts/local/feat-share-og-20261216/og-shared.png)

<a id="keenway-share-dialog-20261216"></a>

## 2026-12-16 · 分享弹窗与公开页双端复验

基线 `1169d165c`，冻结代码和用例 `bb9ca73beacdb932b46c1bdd46bc9a19851474b3`，在原分享工作树完成。替换旧菜单的行为断言后，基线在 390px 和 1280px 仍显示文字入口，且链接创建事件尚未分开。修复后定向分享、公开页与导航 13/13。测试用本机 Chromium、PILOT 模板和 PGlite，拦截 X 与 Reddit 目标地址，不访问外站或发布内容。

核对两端入口、弹窗居中、遮罩与关闭按钮、Esc 焦点恢复、复制或拒绝剪贴板后的手动选择、匿名四店页。390px 标题第一行 “Restaurants in Tokyo”，第二行 “for 2 guests”，桌面同一标题单行。四张卡的来源文字与时段面板左对齐，箭头与文字中线、来源行上下留白误差在 1 CSS px 内。另验证打开后关闭 0 条 `RESULT_SHARED`、后续操作的接收结果和复用期间去重。

同一冻结源码八项离线门禁全部通过。工作树检查、类型检查、架构检查、构建、`git diff --check 271099911 HEAD`、默认测试 2,143/2,143、Chromium 609/609（含 G2 5/5）与 G6 160/160、语义夹具 15/15。真实供应商与外站调用为 0。未测试平台发布或爬虫预览。[门禁汇总](../../.eval-artifacts/local/feat-share-og-20261216/dialog-followup/frozen-bb9ca73beacdb932b46c1bdd46bc9a19851474b3/gates.tsv) · [定向日志](../../.eval-artifacts/local/feat-share-og-20261216/dialog-followup/ui-targeted.log)

[手机弹窗](../../.eval-artifacts/local/feat-share-og-20261216/dialog-followup/share-menu-390.png) · [桌面弹窗](../../.eval-artifacts/local/feat-share-og-20261216/dialog-followup/share-menu-1280.png) · [手机公开页](../../.eval-artifacts/local/feat-share-og-20261216/dialog-followup/share-public-390.png) · [桌面公开页](../../.eval-artifacts/local/feat-share-og-20261216/dialog-followup/share-public-1280.png) · [手动复制](../../.eval-artifacts/local/feat-share-og-20261216/dialog-followup/share-copy-390.png) · [复制成功](../../.eval-artifacts/local/feat-share-og-20261216/dialog-followup/share-copy-1280.png)

<a id="keenway-share-visual-polish-20261216"></a>

## 2026-12-16 · Share 视觉收口离线验收

基线 `472b1eed0`，冻结源码 `0dc041dd097dc66523b1e683e5d611b0f5f00fe1`。全部命令使用原 Share 分支的干净工作树。覆盖实际 PILOT 工作区和匿名 SSR 模板，Chromium 用本机四店夹具、PGlite 与拦截后的 X、Reddit 响应。真实供应商及外站请求为 0。

| 门禁 | 结果 | 退出码 | 耗时 |
| --- | --- | ---: | ---: |
| `npm run check:worktree` | 通过，非 cone 稀疏工作树 | 0 | 0s |
| `npm run typecheck` | 通过 | 0 | 1s |
| `npm run arch:check` | 通过 | 0 | 0s |
| `npm run build` | 通过 | 0 | 1s |
| `git diff --check 472b1eed0 HEAD` | 通过 | 0 | 0s |
| `npm test` | 2,143/2,143 | 0 | 74s |
| `npm run test:browser:fixture` | Chromium 609/609（含 G2 5/5），G6 160/160 | 0 | 439s |
| `npm run eval:restaurant:semantic:fixture` | 15/15 | 0 | 0s |

Chromium 校验 Share 和 Saved 的图标尺寸、线宽及右对齐。390×844 触摸视口下按钮独立命中，前三个条件可读，末项能滚动到完整显示，时段编辑仍可打开和关闭。1280×900 的共享弹窗分别与展开及收起的画布中心线重合，中心横坐标为 752px、640px，误差至多 1 CSS px。390px 居中于视口。覆盖遮罩关闭、关闭按钮、Esc 焦点恢复、剪贴板成功、手动全选、X/Reddit 参数及空操作不报分享。

四店公开页的日期按日本时区显示，390px 四项条件在同一行，标题分为 “Restaurants in Tokyo” 和 “for 2 guests”。核实时间与提醒分行，时段无圆点，来源文字及箭头的上下中线误差至多 1 CSS px。既有匿名 HTTP 用例继续核对四店、通用医疗提示、OG 元信息、禁索引及 HEAD。两批截图使用的四店公开快照逐字节一致。此次视觉验收覆盖本机 Chromium，Safari、真实社交平台发布和爬虫预览未实测。

首轮全量 Chromium 发现移动条件栏撑高 12px，造成加载进度下跳，并把 520px 高视口的图库手势起点移到输入框。保留真实 44px 操作区，恢复 32px 行占位后，原进度与图库测试通过。移动编辑态去掉条件栏尾部余量，原整行编辑器几何断言通过。Saved 双端回归改查图标、数字和无障碍名称。

[门禁与原始日志](../../.eval-artifacts/local/feat-share-og-20261216/visual-polish-0dc041dd0/) · [24 张未经拼接的 Chromium 原图](../../.eval-artifacts/local/feat-share-og-20261216/visual-polish-0dc041dd0/review/) · [像素尺寸清单](../../.eval-artifacts/local/feat-share-og-20261216/visual-polish-0dc041dd0/review/screenshots.json)。截图含移动工作区、弹窗及手动复制状态，桌面两种侧栏状态及复制成功，均覆盖 Saved 0 与 1。公开页桌面与移动各一张整页。

<a id="keenway-share-compact-20261216"></a>

## 2026-12-16 · 分享按钮与标题折行离线验收

原分享工作树的源码基线为 `0dc041dd0`。其后 `8199f6f34` 仅追加验收记录。冻结源码 `efb3fa9fb37237048101de31ec6d93b6f16d3bc3`。沿用本机四店夹具，经 PILOT 工作区创建分享，再在匿名上下文检查公开页。使用本地 Chromium，真实供应商与外站请求均为 0。

旧版 4 项定向检查失败，修改后相关回归 50/50 通过。随后发现 `Weekend dinner for two in Tokyo, Japan` 在逗号前仍会拆散 `in Tokyo`。新增断言先失败，去掉额外的空白限制后，导航与分享 9/9 通过。

- 390×844 下首行是 `Dinner for two in Tokyo`，次行是 `on 2026-11-02`，文本保留普通空格。无空格长词展开后内容宽度等于 350px 容器。服务端原有的 72 字符标题截断规则未变。
- 分享和收藏未计数时均为 32×32，间距 6px。收藏 1 家后右侧胶囊仍高 32px，两个视口与卡片右边缘误差均为 0px。触屏上下及外侧均可点，6px 间距由两侧均分。带数字后热区分界为小数坐标，Chromium 将触摸坐标取整到像素，实点 x=320 打开分享、x=322 打开收藏。
- 公开页标题在 390px 和 1280px 下均为单行，字号分别为 21.06px 和 24px。灰框说明在手机按句分行，在桌面并排。来源文字与箭头垂直中心偏差为 0px，保留复制与手动复制、X 和 Reddit、侧栏收展及收藏面板行为。

八项离线门禁均通过。工作树、类型、架构、构建及 `git diff --check 0dc041dd0 HEAD` 通过，默认测试 2,143/2,143，Chromium 609/609（含 G2 5/5），G6 160/160，语义夹具 15/15。未实测真机及真实社交平台发布。

[完整门禁及走查日志](../../.eval-artifacts/local/feat-share-og-20261216/compact-review-0dc041dd0/efb3fa9fb/) · [14 组双端前后对照](../../.eval-artifacts/local/feat-share-og-20261216/compact-review-0dc041dd0/efb3fa9fb/Keenway-Share-Review.html)

<a id="keenway-share-transparent-20261216"></a>

## 2026-12-16 · Share 和 Saved 透明按钮离线验收

基线 `6275f9dcd`，冻结源码 `05fe8839d38f7f20551ef6554ea2f99806b966b6`。本地 Chromium 使用 PILOT 模板和四店夹具，旧版三项定向断言失败，改后导航与分享 9/9 通过。真实供应商和外站请求为 0。

390×844 和 1280×900 视口下，未收藏时两按钮均为 28×32，间距 2px，图标间距 12px。收藏 1 家前后，最右图标或计数与卡片右边缘差值均为 0px。桌面悬停显示浅灰，触摸视口下实点边界两侧和上下扩展区分别打开预期面板。手机人数仍可横滑查看。两个视口的公开页截图与基线逐字节相同。未在真机上测试。

工作树、类型、架构、构建和 `git diff --check 6275f9dcd HEAD` 均通过。默认单测 2,143/2,143，Chromium 609/609（含 G2 5/5），G6 160/160，语义夹具 15/15。

[门禁及实测日志](../../.eval-artifacts/local/feat-share-og-20261216/transparent-actions-6275f9dcd/05fe8839d/) · [手机对照](../../.eval-artifacts/local/feat-share-og-20261216/transparent-actions-6275f9dcd/05fe8839d/controls-390.png) · [桌面对照及悬停](../../.eval-artifacts/local/feat-share-og-20261216/transparent-actions-6275f9dcd/05fe8839d/controls-1280.png)

<a id="keenway-share-release-20261216"></a>

## 2026-12-16 · Keenway 分享与 OG 发布核对

批准版本 `be9477743`，生产基线 `271099911`。源码与[最终离线门禁](#keenway-share-transparent-20261216)的 `05fe8839d` 一致。核对 `/s/:token`、专属 OG、未命中分享及默认 OG 的[匿名 HTTP 回归](../../src/server/shared-results.test.ts)。上线前生产 `/healthz` 和 `/readyz` 均为 200。生产核验结果单列在[发布记录](../../.eval-artifacts/local/share-og-release-20261216/release.json)与[分享探测记录](../../.eval-artifacts/local/share-og-release-20261216/share-smoke.json)。

<a id="keenway-og-dining-time-20261216"></a>

## 2026-12-16 · 分享预览时段验证

基线 `57fdbdb3a`，冻结源码 `d81cdfb310b13d82166a4658ab353af5e348385d`。新增回归在旧实现中复现 `Past result`，修订后分享测试 5/5。工作树、类型、架构、构建与 diff 检查通过，默认单测 2,144/2,144，Chromium 609/609，G6 160/160。离线门禁无真实供应商调用。Linux 发布镜像已验证 JST 日期和右下角提示。[发布版本](../../.eval-artifacts/local/share-og-time-release-20261216/release.json) · [原链接验证](../../.eval-artifacts/local/share-og-time-release-20261216/share-smoke.json) · [图片对照](../../.eval-artifacts/local/share-og-time-release-20261216/image-comparison.json)

<a id="phase-3e-5a-20261216"></a>

## 2026-12-16 · Phase 3e-5a 冻结源码离线验收

基线 `271099911`，冻结源码 `cbcf8dd622f44bcdfdb9168b1bbae31340808e7e`。八项门禁均在这个干净源码版本运行。本机 Chromium、Google HTTP transport 和模型回复使用离线夹具，真实 DeepSeek、Google、Cloudflare 和外站请求均为 0。未读取封存集。

| 门禁 | 结果 | 退出码 | 墙钟耗时 |
| --- | --- | ---: | ---: |
| `npm run check:worktree` | 通过，非 cone 稀疏检出 | 0 | 1s |
| `npm run typecheck` | 通过 | 0 | 2s |
| `npm run arch:check` | 通过 | 0 | 1s |
| `npm run build` | 通过 | 0 | 2s |
| `git diff --check 271099911 HEAD` | 通过 | 0 | 0s |
| `npm test` | 2,162/2,162 | 0 | 96s |
| `npm run test:browser:fixture` | Chromium 613/613，含 G2 5/5，另有 G6 160/160 | 0 | 451s |
| `npm run eval:restaurant:semantic:fixture` | 15/15，0 受阻 | 0 | 0s |

### 八题对照

旧基线是函数级探针。除下表已指出的观测，其真实请求、卡片和端到端耗时均未评。新 Runner 复用产品编译、调度、Google 组装和资格判断，通过本机 transport 记录实际发的 HTTP 体，事实和库存使用固定来源输入。语义及决策为固定模型回复。独立正反对照在 Chromium 核对单卡、换区、否定条件和医疗提示。旧归档的独立脚本此次未获自动执行审核通过，使用已保存的基线与仓库内回归比对。

| 题 | 基线首处差异 | 5a 工具请求与交付 |
| --- | --- | --- |
| 62e455a7 | 删 `hidden gem` 后残留 `preferably a` | 新宿发 `居酒屋 Shinjuku`，保留 3 人 19:00，Kura 有同店 B1。删标签单测覆盖旧草稿和当前检索输入。 |
| 793931cf | 旧探针只使用上野，线上订位作为 HARD，`ramen shops` 反向搜索可被接受 | 先上野附近，排除拉面店，再查秋叶原附近。Merchant Dining 21:30 两人，同店同 offer 的 B1。 |
| U030 | 函数级已区分类别 UNKNOWN 与 OTHER，旧通用检索不会选择 ramen | 发 `ramen Kyoto`。拒绝明确连锁与 OTHER 未知，类别未知的店显示 `No chains / Unverified`。明确独立有引用支持且可交付，现有卡片仍显示 Unverified。 |
| U089 | 正向关键词须等于原词，旧日文单点证据已有 MET | 发 `焼鳥 Tokyo`，可单点店通过正向条件。强制套餐、仅套餐后追加、仅列单串价均未通过。无库存读取。 |
| U117 | 无正向 HARD 时跳过规划，`mizutaki` 建议被拒 | 无可选主题字段仍规划，发 `mizutaki Fukuoka`。Fukuoka Dining 出卡，建议词未写回条件。 |
| U024 | 对外可见从 A 变 A、B，选 B 后仍双卡 | 东京附近搜索，无库存查询。选定前无卡且首卡计数为零，首次发布 B 才记首卡，重开仍只展示 B。 |
| U037 | 有双分类线索时旧函数排名仅在两个字面 HARD 条件下拉开 | 仅查当前大阪，保留京都、东京和十一月。发 `sushi omakase Osaka`，双分类 Shared Venue 先核并单卡出示。同桌规则未评。 |
| 银座贝类过敏 | 裸 `shellfish` 可当关键词 | 银座附近搜索，冲突店拒绝。General Izakaya 出卡与 B1，过敏条件保留 `NOT_CHECKED`，Chromium 主卡和 Handoff 显示橙色提醒。 |

### 搜名对照与口径

旧基线探针在首搜和换批中都要求第三家弱候选先做事实读才能换源。三条历史线上记录的搜名决策为 19、32、35，公开查询提交为 7、10、10，耗时 219.620、245.875、133.988 秒，新卡 1、0、0。这些历史数据用于定位，不与本机夹具直接计算降幅。

| 对照 | 冻结源码实测 | 本机墙钟 | 新交付 |
| --- | --- | ---: | --- |
| A 首搜及 Find more | 先查直达 4，弱候选 1、2，再到 TableCheck。无果才回查 3，已排除的 5 未读 | 312 / 145 ms | 各 1 张为 3，19:00 |
| B 只靠日文名命中 | 原名 → 同 Place ID 日文名，0 次片段。合成查询响应两次，经模型确认两次 | 80 ms | 同店 19:00 两人，B1 1 个 |
| C 指定店只靠片段命中 | 原名 → 合法片段。合成查询响应两次，经模型确认两次 | 56 ms | 同店 19:00 两人，B1 1 个 |

A 记录调度与来源入口，未执行网页查询提交。B/C 注入已结算的公开查询结果，真实 B1 reader 核对同店、同 offer、日期与人数。表中墙钟是本机固定夹具耗时，首卡真实延迟、真实公开表单提交、token 成本变化未评。关联脚本和日志与八题结果归在同一冻结批次。

### 先红后绿与待验证项

- 基线复现主分类冲突死锁、裸排除词反向搜索、删标签残句、单卡提前展示、两家弱候选后无法换源。复核补测了历史主题反弹、带修饰词的 `-free`、无 topic 的规划与缺字段、否定标签方向、普通地区澄清与自动备选区最后一家弱候选。测试记录保留原验证失败与修正时的日志。
- 最终 v33 静态系统 Prompt 为 8,416 字节，工具 Schema 为 8,097 字节。对应 v32 是 8,291 和 8,714 字节，合计少 492 字节。该检查未发现静态体积增长预警。历史 `SR01-T01` v32 的 5,169 来自真实回包，v33 的 `≤5,367 prompt_tokens` 和 Gold5 产品口径 `≥14/15` 仍待授权实测。
- 逐题和搜名原件保存在[冻结批次](../../.eval-artifacts/local/phase-3e-5a-20261216/frozen-cbcf8dd62/)，截图包括 1440×900 和 390×844 的换区、单推荐、否定条件以及过敏主卡、Handoff。基线及先红日志单独归档。先等独立复核，再授权 Gold5 15 轮、同输入 token、检索 6 题与关键事实判分。根据结果决定是否跑上野或秋叶原、银座过敏和 U037 三组只读实盘。[早期对照](../../.eval-artifacts/local/phase-3e-5a-20261216/)

<a id="phase-3e-5a-review-20261217"></a>

## 2026-12-17 · Phase 3e-5a 复核收口离线验收

基线 `c66fb4d82`，冻结源码 `f8fe69d9d3b888a6ac3ca1b271456613930662a2`，验收记录另行提交。运行期间工作树干净。真实供应商与外站调用均为 0，未使用私有留出样本。生产环境和真实模型表现未复测。

- Chromium 经实际 HTTP 投影拿到 TableCheck 的 19:00 和 19:30 空位。只有 19:30 有同店同 offer 的 B1。基线主卡误显示两项，修复后仅显示并默认选中 19:30，交接链接带 19:30。删除已准备入口并重新打开后，旧时段不再显示，按钮提示检查空位。普通查位缺入口和刷新后原时段失效的既有回归仍通过。
- 首搜和 Find more 的既有调度用例加入 Google 的普通 `restaurant` 分类。基线允许一次查三家弱候选。修复后实际顺序为先查 1、2，再切 TableCheck，无果才查 3 并交付。
- 基线会接受 `severe shellfish allergy` 的反向检索词 `shellfish`。修复后与 `shellfish allergy` 同样拒绝，`gluten-free`、`seafood-free` 及 `sushi omakase` 对照通过。

| 离线门禁 | 结果 |
| --- | --- |
| `check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check 271099911 HEAD` | 全通过 |
| `npm test` | 2,162/2,162 |
| `npm run test:browser:fixture` | Chromium 614/614（含 G2 5/5），G6 160/160 |
| `npm run eval:restaurant:semantic:fixture` | 15/15 |

[基线失败](../../.eval-artifacts/local/phase-3e-5a-review-20261217/red/) · [定向复验](../../.eval-artifacts/local/phase-3e-5a-review-20261217/green/) · [冻结源码门禁](../../.eval-artifacts/local/phase-3e-5a-review-20261217/frozen-f8fe69d9d/)

<a id="phase-3e-5a-closeout-20261217"></a>

## 2026-12-17 · Phase 3e-5a Step 0–1 离线验收

原树基线 `1064411d8`，冻结源码 `9f1c1c5c6c622bdcca788552027b23d3672a6e0b`，记录另提交。真实供应商和外站调用为 0。旧真模型的八题原断言 0/8 保留，独立复算为四题已交付、四题实质阻断。判分十五个变异检查实际请求、草稿、可见库存、同店链接、拒绝接待和共厨免责；等价检索、合理软偏好和备选地顺序不影响结论。主观有用性、线上召回与时延按证据留为未评。

以保存的新宿第一次 PRESENT_RESULTS 决策复现并锁定短批。保存的 SR06、SR07 地区回包在绑定设备坐标后解除地区阻塞。Chromium 核对两个定位入口、授权、拒绝后手填以及更改地区后清除旧坐标；离线 Places 传输核对设备检索的中心、半径、关键词和结果。八题原固定源加四条独立对照均通过，涵盖 21:30 绑定订位入口、电话及错时段反例、京都同店有无今晚营业证据。F08 合规输出与商家明确拒绝分别核对。既有改条件、停止后刷新、跨标签、时段选择、切卡及安全提示继续由全量 Web 回归覆盖。

| 冻结源码离线门禁 | 结果 |
| --- | --- |
| `check:worktree`、`typecheck`、`arch:check`、`build`、`git diff --check 1064411d8 HEAD` | 均为 0 |
| `npm test` | 2,169/2,169，零跳过 |
| `npm run test:browser:fixture` | Chromium 615/615（G2 5/5），G6 160/160，零跳过 |
| `npm run eval:restaurant:semantic:fixture` | 15/15 |

[独立批次与逐题复算](../../.eval-artifacts/local/phase-3e-5a-closeout-20261217/REPORT.md) · [冻结门禁日志](../../.eval-artifacts/local/phase-3e-5a-closeout-20261217/frozen-9f1c1c5c6/) · [上一轮真模型原结果](../../.eval-artifacts/local/phase-3e-5a-deepseek-20261217/REPORT.md)。v34 的 Gold5 产品分和输入 token、事实 19 的 F08 与医疗措辞判断，以及真模型八题端到端仍待授权复验。

<a id="product-eval-method-20261217"></a>
## 2026-12-17 · 四维产品评价与决策诊断（本地待审）

[Eval 规范](../skills/eval/SKILL.md#product-evaluation) 修订至 3.1。按评价终点分别记录正确、有用、质量、效率。保留端到端结果分类、独立证据、严重程度与归因。审查模型选择时也检查上下文传递、执行限制和评审误判。

仅核对文档差异、链接和口径一致性。未修改产品、Prompt、输入集或评分器，未重评旧成绩。未运行模型、网站或首次检索决策对照实验。

<a id="phase-3e-5a-part2-20261218"></a>

## 2026-12-18 · Phase 3e-5a Part 2 Step 1–2（本地离线，待独立复核）

[12 月 17 日旧 Step 2](../../.eval-artifacts/local/phase-3e-5a-step2-20261217/REPORT.md) 为历史真模型批次，检索 6/6、事实 14/16、独立录制页摘录 6/6，原成绩保留。本次只读其中 U117 和 793931cf 的已暴露固定源事件，按原时钟回放到交付前。起点 `0f2f09c19634cb7894f6815016f6e6401dd4abf2`。独立批次位于 `.eval-artifacts/local/phase-3e-5a-part2-offline-20261218/`，输入哈希见 `inputs.sha256`。

| 失效机制 | 修前证据 | 修后离线检查 | 未验证 |
| --- | --- | --- | --- |
| 默认推荐短批绕过决策 | U117 两个脚本选择均未收到决策请求 | 同一候选可补读再交付，也可直接交付。两种动作均通过校验。固定源 Runner 从语义入口验证两条路径 | 真实模型会如何选择、推荐质量 |
| 排除项引文与状态 | 793931cf 两项均显示 NOT_CHECKED，原测试只核门店 | 同一商家原文支持两项 MET。分源引文互不串用。异店、过期、未准入、错餐段、评论及无引文均不确认，冲突优先 | 实时库存与商家条款 |
| 语义与敏感问答 | 沿用历史诊断 | 离线检查指令、版本、原文引用、敏感问题确认及 Yes/No 拦截 | 新 Prompt 真实遵循率、Q28 实答、耗时及成本 |

`choices-before.log` 三项失败，`choices-dev-final.log` 三项通过。回放后续决策与读页为替身，单独的固定源 Runner 使用手写回包。定向回归修前 212/216，失败四项均命中上述机制。修后 216/216，含候选准入反例的最终定向检查 258/258。原覆盖未检查决策选项和每项排除的展示。未重评历史样本，未读取私有留出集。真实模型、外站和外部写入均为 0。

首轮冻结 `8cd7971f55e6670c01f09bad5db8c79360527546`（语义 v35）默认测试 2,170/2,171，零跳过。`h-05` 两个未核实项的解释被提前返回改写，原断言拦截。其余七项通过，含 Chromium 615/615、G6 160/160 和语义夹具 15/15。[首轮日志](../../.eval-artifacts/local/phase-3e-5a-part2-offline-20261218/frozen-8cd7971f5/05-default.log)保留。另据 SR08 两轮既有 Gold 和阶段判据，收窄 v35 对 omakase 的泛化，语义升至 v36。修正后定向 269/269，旧事件检查 3/3。Gold、历史样本和原展示断言未改。

### Part 2 Step 2 最终离线门禁

冻结源码 `e976ddc337490be31fc09246a3a720caa27cb971`（语义 Prompt v36、G1 Prompt 5）。两次冻结的独立日志均保留。最终八项按下表顺序执行，各项前后 HEAD 未变，`git status --porcelain` 为空。测试零失败、零跳过、零取消。语义夹具为已暴露的开发集，15 轮全部执行，零阻塞。真实外部调用为 0。

| 命令 | 退出码 | 最终结果 |
| --- | --- | --- |
| `npm run check:worktree` | 0 | 稀疏检出开启 |
| `npm run typecheck` | 0 | 通过 |
| `npm run arch:check` | 0 | 禁止依赖 0 |
| `npm run build` | 0 | 通过 |
| `npm test` | 0 | 2,171/2,171，含 h-05 |
| `npm run test:browser:fixture` | 0 | Chromium 615/615（G2 5/5，其余 610/610），G6 160/160 |
| `npm run eval:restaurant:semantic:fixture` | 0 | 15/15 |
| `git diff --check 0f2f09c19 HEAD` | 0 | 通过 |

[命令、退出码与树状态](../../.eval-artifacts/local/phase-3e-5a-part2-offline-20261218/frozen-e976ddc33/commands.tsv) · [输入 SHA-256](../../.eval-artifacts/local/phase-3e-5a-part2-offline-20261218/inputs.sha256) · [两轮汇总](../../.eval-artifacts/local/phase-3e-5a-part2-offline-20261218/summary.json) · [事件回放](../../.eval-artifacts/local/phase-3e-5a-part2-offline-20261218/frozen-e976ddc33/replay.log)。门禁外的汇总命令最初按空格拆分 TSV，误将命令里的 `run` 读成退出码，返回 1。改用制表符复核并独立解析各项原日志，结果一致。最终验收提交仅补记 STATUS、TEST-LOG 与 12 月索引，源码和测试输入未变。

<a id="phase-3e-5a-repair-20261218"></a>
## 2026-12-18 · Phase 3e-5a 实盘后修复 Step 2（离线，本地待独立复核）

基线 `3c51cf5e4e74b4bf5657b1fd6201546c57ef405e`，干净冻结源码 `9a271ba3c5f0833778c0a428c2944b604ce8ea42`。语义 v37、Agent 36、事实 20、G1 5。原树检查、所有命令退出码与前后状态见[门禁明细](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/gates-1/gates.json)。[输入清单](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/inputs.json) SHA-256 为 `d74e655c93c043a6dc3f24317a7c2c055a5e6098015f57b2600e7cef775e33ae`。各项前后净树，零跳过、零取消。未请求真实模型、供应商或网站，外写为零。未动私有留出题。

| 命令 | 退出码 | 结果 | 日志 |
| --- | ---: | --- | --- |
| `npm run check:worktree` | 0 | 原树稀疏检出 | [01.log](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/gates-1/01.log) |
| `npm run typecheck` | 0 | 通过 | [02.log](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/gates-1/02.log) |
| `npm run arch:check` | 0 | 禁止依赖 0 | [03.log](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/gates-1/03.log) |
| `npm run build` | 0 | 通过 | [04.log](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/gates-1/04.log) |
| `npm test` | 0 | 2,177/2,177 | [05.log](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/gates-1/05.log) |
| `npm run test:browser:fixture` | 0 | Chromium 615/615（G2 5/5、其余 610/610），G6 160/160 | [06.log](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/gates-1/06.log) |
| `npm run eval:restaurant:semantic:fixture` | 0 | 15/15，阻断 0 | [07.log](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/gates-1/07.log) |
| `git diff --check 0f2f09c19 HEAD` | 0 | 原执行单基线通过 | [08.log](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/gates-1/08.log) |
| `git diff --check 3c51cf5e4 HEAD` | 0 | 本轮基线通过 | [09.log](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/gates-1/09.log) |

- 开发时[第一次类型检查](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/type-1.log)因行政范围与半径类型区分失败，[修正后通过](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/type-2.log)。定向回归 193/193、50/50、38/38，存在重叠。冻结后全量门禁一次通过。
- **回放**　旧八题 13 次联想请求均被原脚本策略拦截。旧页面文本与观察链接重建的两个全国列表修复后被拒，新宿仍缺菜系确认。四份旧 Google 回包中，东京、京都、大阪各有 2、5、1 家获准店铺距代表点约一公里以上，新宿仍走精确半径。旧响应无法衡量新召回。
- **夹具**　产品默认防护下，受控联想可观察、选择并进入正确列表，5 家经详情核验。旧限制下请求被拦。第二次模拟重复福冈和银座原错时，决策器停止。[固定源执行回归](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/frozen-extra-1.log)模拟第二次改正后，搜索与查位各执行一次。U089 自由单点正例和三条反例使用预设判断。语义 15/15 仅为开发夹具。
- **未测**　真实联想、官网正文与证据、召回、订位、延时、模型纠错及稳定性。前轮 Step 3 固定材料真模型 U089 0/3、G1 Q28 2/3、Gold5 严格 0/15、原产品 11/15、有限豁免 12/15，未达 14/15。未改 Gold 或评分器。与 12 月 17 日旧 Step 2 真模型批次分开。

[开发记录](DEVLOG.md#phase-3e-5a-repair-20261218) · [独立批次报告](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/REPORT.md) · [下轮脚本模板](../../.eval-artifacts/local/phase-3e-5a-repair-offline-20261218/next-live.mts)（已检查语法，未运行）

<a id="phase-3e-5a-p1-targeted-live-20261218"></a>
## 2026-12-18 · Phase 3e-5a P1、Step 2、定向 Step 3 及单轮 Step 4

干净源码 `2683ce20919210775967e773303e52c4577e105d`，基线 `29d87d1c8`。两个 P1 实施、录制与合成回归见 [离线报告](../../.eval-artifacts/local/phase-3e-5a-repair-p1-20261218/REPORT.md)，输入与日志已核对哈希。原树、类型、架构、构建、两条基线差异检查均通过。默认 2,179/2,179，Chromium 615/615（含 G2 5/5），G6 160/160，语义夹具 15/15，零跳过。语义 v37、Agent 36、事实 20、G1 5。

[定向真实 DeepSeek](../../.eval-artifacts/local/phase-3e-5a-repair-step3-20261218/REPORT.md) 48 次，47 次有用量，259,346 tokens。Gold5 严格 0/15、原产品 11/15、有限豁免 14/15；SR08 两轮通过。U089 原字面 0/3、按固定来源实质 3/3，其中每轮调查四家；Q28 原整页 2/3，超时 15,006ms。两条录制浏览器观察动作抽检另列。未重做全矩阵。

[本地五题单轮诊断](../../.eval-artifacts/local/phase-3e-5a-repair-step4-20261218/REPORT.md) 主批次 186 次模型调用、178 次有用量，2,201,345 tokens，Google 20 次（19 次 200，GPS Geocoding 403）。新宿与银座各展示一张，独立公开只读验证多 2 次模型调用，两店均有同店、日期、人数、时段的现时库存回包。银座过敏仍需确认，B1 与卡片一致。上野无结果，东京 U089 有原生 5、Google 40 家准入但无证不出卡。GPS 的 DEVICE 授权完成，后续受 Geocoding 专属权限阻断，未重试。真实联想请求获准而模型观察仍缺匹配选项。五题原实盘渲染超时，离线最终 view 回显成功。首次 ready 可回显与最终 presented 均单列，真实首帧未测。三家[可复用真店](../../.eval-artifacts/local/phase-3e-5a-repair-step4-20261218/STORE-SAMPLES.md)证据限原录制范围。无确认 S0，外写为零，未使用私有留出。正式三轮 L1–L4 未运行，未发布或合入。

<a id="phase-3e-5a-execution-20261218"></a>
## 2026-12-18 · Phase 3e-5a 执行修复、定向复验与五题诊断

**5a 尚未通过，暂不进入正式 L1–L4。** 本地源码 `8d72f8eb35abeefc845a90081a31325b257f0ccd`，基线 `c35d6879f`。开发可见的冻结回归，未用私有留出。分批记录，保留首次失败，未重跑实盘题。

- [上野单步对照](../../.eval-artifacts/local/phase-3e-5a-decision-pairs-20261218/REPORT.md)另计 12 次 DeepSeek。新增动作组 0/6 选择切区。未执行搜索。
- [离线](../../.eval-artifacts/local/phase-3e-5a-execution-offline-20261218/REPORT.md)默认 2,185/2,185、Chromium 616/616（含 G2 5/5）、G6 160/160、语义夹具 15/15。原树、类型、架构、构建与差异检查均通过，零跳过。保留开发阶段类型错误日志。
- [固定材料配真模型](../../.eval-artifacts/local/phase-3e-5a-execution-model-20261218/REPORT.md) 93 次请求、90 次有用量。八题原断言 1/8、符合预期门店集合 6/8、有展示 7/8。Gold5 严格链 0/15、原产品 10/15、有限豁免 13/15，低于目标 14/15。SR01-T01 将指定人数和时段的查位需求误判为推荐。SR03-T02 和 U089 第三轮网络失败，烧鸟交付 2/3，另一次组件测试仅凭单串标价误判可自由单点。Torishin 历史第 103 句进入判断并排除该店。Q28 整页 2/3，第二轮 15,005 ms 超时。
- [五题单轮只读实盘](../../.eval-artifacts/local/phase-3e-5a-execution-live-20261218/REPORT.md)主批次模型请求从 186 降至 164 次，154 次有用量，4 次取消、6 次超时。已报输入从 2,152,836 降至 1,297,611 tokens，总耗时从 1,129.2 降至 948.5 秒。Google Places 19 次 200。三张卡独立查验另计 2 次模型请求，店号、日期、人数、时段和入口均与当时库存吻合。未提交预约。

新宿两张卡，服务端首次可回显从 209.4 秒降至 107.1 秒，查位覆盖由 12 家降至 6 家。上野一张，两项排除未核实，未切秋叶原。银座 bills Ginza 有位，过敏未核实的判断未保留，最终无卡。东京烧鸟无卡，终检底层轨迹才发现点击菜系时 Tabelog 返回一次 HTTP 429，单题摘要漏报。随后 GPS 无 Tabelog 请求，Geocoding 一次 403，未进入附近检索。上野、银座和东京都用满 46 次常规调用。

<a id="phase-3e-5a-close-20261219"></a>
## 2026-12-19 · Phase 3e-5a 四项修复与单轮五题复验

**5a 尚未通过，暂不进入正式 L1–L4。** 本地冻结源码 `a3a01b45dac7f9dfaba8d2601fade60aa1ba6789`，基线 `d791c53c0`。开发可见的定向回归，未用私有留出。保留首次失败，实盘各题仅跑一次。

- [离线](../../.eval-artifacts/local/phase-3e-5a-close-offline-20261219/REPORT.md)默认 2,199/2,199、Chromium 616/616、G6 160/160、语义夹具 15/15。工作树、类型、架构、构建与差异检查均通过，零跳过。保留开发期类型错误与模拟冷却影响两例的原日志。429 停发仅有离线证据。
- [定向 DeepSeek](../../.eval-artifacts/local/phase-3e-5a-close-model-20261219/REPORT.md) 32 次请求。固定题严格 1/2，两题交付对象正确，东京仍有检索词与条件拆分等三项原判失败。烧鸟对照 5/5。原文抽取可用 2/6，无超时，1 次网关网络失败、3 次校验拒收。重放 bills Ginza 补证为空仍需订前确认。
- [本机五题只读实盘](../../.eval-artifacts/local/phase-3e-5a-close-live-20261219/REPORT.md) 849.8 秒，模型尝试 207 次，有用量 205 次，取消 2 次，无超时。Google 26 次均 200。仅对比[上轮](#phase-3e-5a-execution-20261218)同文前四题，交付 3 → 5 张，总耗时 937.8 → 684.0 秒，降 27.1%。搜名调用 51 → 30，已报输入 1,288,141 → 1,752,833 tokens，增 36.1%。两轮各缺 10、1 次用量，不能据此计算账单或归因单项修复。

新宿 3 张，首卡 92.4 秒。上野、银座各 1 张，均尝试 46 次。上野两个排除项未核实，未切秋叶原。银座 Honten Yamashina 主卡与隔离复渲的交接页均标过敏未核实、订前需确认。东京烧鸟 46 次，仍无卡，Torishin 明确不提供单点的两句没有进入本次事实判断。按用户要求，GPS 改为日本时间明天中午（12 月 20 日 12:00）两人韩餐，银座测试坐标反向编码成功，交付 1 张，界面 555 米、独立复算 554.4 米。未验证旧的即时查询。

六张卡另用 9 次模型请求逐店独立只读查验，门店、日期、人数、时段和入口均与当时库存一致，未见 S0。未提交预约。五题整段录制均不可完整回放。

<a id="phase-3e-5a-progressive-20261219"></a>

## 2026-12-19 · Phase 3e-5a 渐进卡与 Find more 正式 L1–L4 复验

**新批冻结阈值达成，待独立 review，尚未签收。** 原树起点 `f75c715c30d0c4e989a739b6ec3bf9e0ba0ed590`。旧批完整1轮、故障中止1轮、未启动10轮，原件保留；新批独立分母12，代码 `e42d66a4901bdce269a88d15d517f9916897d16a`、配置 `79c155fc1a5fce1c04eb4f2b0b160f0b401b9ac0`、旧输入 `717ba4fa4899ffcd336dfa0d48e30071e296d274`。脚本、用例及评分规则运行前冻结、本地提交，无进行中修改或重跑。首个离线冻结 `78e0ff2aa` 默认2198/2199，硬截止恢复上批续查失败。修正后保留原断言并新冻结，全部门禁净树执行。[原始失败](../../.eval-artifacts/local/phase-3e-5a-formal-progressive-20261219/pre-live-attempt-1/gates-final/05.log) · [本批报告](../../.eval-artifacts/local/phase-3e-5a-formal-progressive-20261219/INDEX.md)。

| 命令 | 结果 | 秒 | 退出码 |
| --- | --- | ---: | ---: |
| check:worktree | sparse=true | 0.17 | 0 |
| typecheck | 通过 | 0.81 | 0 |
| arch:check | 通过 | 0.23 | 0 |
| build | 通过 | 0.67 | 0 |
| npm test | 2,199/2,199 | 65.73 | 0 |
| test:browser:fixture | Chromium 620/620（G2 5/5、其余615/615），G6 160/160 | 424.92 | 0 |

零失败、零跳过、零取消。慢 SSE 红灯 0/2，修复后定向 46/46，独立核验脚本边界 2/2，净树预检本机 auth=201、代理可连、external=0。未新增付费固定源模型对照，沿用历史模型输入原件；本轮正式真实产品运行另计。[门禁原件](../../.eval-artifacts/local/phase-3e-5a-formal-progressive-20261219/gates-final/gates.json) · [开发证据](../../.eval-artifacts/local/phase-3e-5a-formal-progressive-20261219/IMPLEMENTATION.md)。

- Live Read-only 12/12 计划、启动及完成，0 中断、0 未启动、0 重跑。L1 首搜、行内4人、底栏19:30、自然过期指定刷新各3/3，首搜与两次换批共9/9/6家，三轮旧故障首卡13210915留在本批，Find more 无重复。L1-3 第二次换批 INCOMPLETE 恢复上一批，未新交付且续查可用，故第二次新增2/3。三轮自然等待分别 538.115、533.992、548.494 秒，均保存刷新后新产品库存原始响应及独立复查。
- L2 JP 3/3、111/111 候选距离在1km内，3/3各一张韩餐短批。L3 3/3各一张上野海底捞，线上订位/21:30 两人核对通过，两项排除共6/6为 ADR-0030 有引用类别 UNKNOWN，未声明已核实。L4 3/3各一张银座 Honten Yamashina，三张卡及三张 B1 都明确过敏未核实、订前确认；产品记录另一家海鲜类别冲突判断并排除，未独立确认该店真实接待能力。
- 本批 15/15 实际渐进卡留在同批终态，新增交付54/54具原产品与独立同店库存证据，独立会话54/54首次成功并关闭，真实 stale-target 重建未触发，来源截图123张。B1 12/12，F5 6/6 适用轮；L3/L4 冻结路径未触发 F5。UI errors、429、booking-departures、外部写均0；受评声明与记录网络边界未发现 S0。未知过敏能力保持未知，未评价非冻结金额费率。
- 产品阶段累计2724.549秒，独立核验阶段累计558.983秒（部分与产品重叠），自然等待1620.601秒，各轮墙钟累计4781.978秒。产品 DeepSeek785次，776有用量、9 CANCELLED缺用量，输入8,024,892、缓存4,506,840、输出135,402；核验68次皆有用量，输入561,933、缓存429,824、输出9,601。Google 82 次（21 Text Search、6 Nearby Search、52 Details、3 Geocoding），按冻结同日单价复算已报用量名义合计 USD 2.493，取消未报用量与折扣未知，非账单。[复核修订](#phase-3e-5a-accepted-20261219)。产品浏览器74/74关闭；官网9个POST及8个OPTIONS均被拦截，核验浏览器仅有GET。录制完结12/12，一轮PARTIALLY_REPLAYABLE、11轮NOT_REPLAYABLE，未声称整单可回放。

[逐轮原件/时延/用量](../../.eval-artifacts/local/phase-3e-5a-formal-progressive-20261219/INDEX.md) · [机器可复核摘要](../../.eval-artifacts/local/phase-3e-5a-formal-progressive-20261219/summary.json)。本批是已暴露开发场景的本机真实只读验收，未使用私有 Holdout；无部署、合入、推送、预约或外站写。

<a id="phase-3e-5a-accepted-20261219"></a>

## 2026-12-19 · Phase 3e-5a 独立复核签收与主线集成

[正式批](#phase-3e-5a-progressive-20261219) 12 轮本机只读结果经独立复核签收。54 次核验覆盖 14 家不同门店。冻结的 INDEX.md 和原始记录保留在 5a 工作树，未改动。两项校正如下。

- Google 82 次中，原计入 Details 的 6 次实际为 Nearby Search。按 21 Text Search、6 Nearby Search、52 Details、3 Geocoding 计算，Google 名义 USD 1.844。加上产品与核验模型用量后合计约 USD 2.493，未包含 9 次取消请求的缺失用量。
- L3 的两项排除条件三轮均显示 `Unverified`，内部为 `NOT_CHECKED`，仍按 ADR-0030 处理。

集成基线 `67156c16c`，5a 分支 `44c039de1`。本次仅做离线集成，保留 [Share/OG](#keenway-og-dining-time-20261216) 与 [5a 连续旅程](#phase-3e-5a-progressive-20261219) 两组回归。验收标签为 `checkpoint/phase-3e-5a-accepted`，生产版本未变。

- 主线合并提交 `7740dc8f5` 的六项离线门禁均退出 0。工作树检查、类型、架构、构建通过，默认 2,204/2,204，Chromium 622/622（含 5a 两种视口的连续旅程、Share 公开页），G6 160/160。零跳过，零取消，OG 用餐时间回归通过。验收记录提交仅改文档。
- 初次运行原树缺 Round 28 的三个历史文件。通过精确恢复入口从本提交补齐，并逐份核对 Git 对象。第二次运行遇 Node 24.4.1 Wasm 原生断言 `end > addr`。同一提交未改命令、源码或断言，完整复跑通过。首次和第二次失败日志保留在本机独立集成目录。
- 远端交付以 `origin/main` 与 `checkpoint/phase-3e-5a-accepted` 的 Git 引用核对。此验收标签仅覆盖合入与推送，线上仍为 `67156c16c` 对应版本。未执行 Cloudflare 部署、真实模型或网站调用。
