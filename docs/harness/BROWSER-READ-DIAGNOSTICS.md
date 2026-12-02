# Browser Read Diagnostics

- Status: Accepted
- Document revision: 0.22
- Last updated: 2026-12-02
- Source of truth for: 单页只读诊断、浏览器录制与本地 Replay 的操作和证据边界
- Related ADRs: [ADR-0015](../decisions/0015-supported-source-search-evidence.md)、[ADR-0016](../decisions/0016-local-eval-browser-profile-lifecycle.md)、[ADR-0036](../decisions/0036-generic-public-read-network-policy.md)、[ADR-0051](../decisions/0051-observed-actions-and-get-form-provenance.md)

P1-F、P2-0 与 T1 的原始补丁、环境和验证记录见 [rev 0.21 封存全文](../superseded/harness/BROWSER-READ-DIAGNOSTICS-ARCHIVE-20261202.md)。当前测量与产品状态另见 [Eval](../skills/eval/SKILL.md) 和 [STATUS](../STATUS.md)。

## 当前切片

- 本机 Playwright Chromium 使用隔离 context，先于首个页面安装公开只读 Guard。禁止敏感请求、未核验重定向、WebSocket 和 Service Worker。公开访问、经审查的查询和普通外部写动作按现役规则分别核验，Guard verdict 不作为独立评估。
- CDP Fetch 在派发前核对实际导航和请求，跨跳继续准入。Worker 请求类型用原始 `Network` 匹配，不根据 URL 或时序猜配 `Fetch`/`Network`；缺证 fail closed。GET 表单须能还原本次观察、原生序列化/收据与权威输入绑定。预检只证明握手投影，实际方法与 body 证据另验。
- 远端 Cloudflare Browser Run 的 CDP 经过跨进程与网络边界。核验实际远端会话、RPC、延迟、生命周期、请求上界及表单收据；本机 Chromium 模拟远端 transport 只证明相应接线或运行时子链。远端不支持 HAR Replay。 [部署及验证](../architecture/CLOUDFLARE-DEPLOYMENT.md)
- 记录错误时只保存脱敏阶段和允许列表原因码，以及必要的公开 origin/path、method、资源类型、字段类型和 body SHA。原始 Provider 异常、Cookie、token、凭据和接管信息禁止落盘。审核的公共录制响应与仅记录形状的拒绝诊断分别处理。

### 可选Record与本地Replay

Hybrid Runner 的 `--record-browser` 可保存脱敏 HTML、经遮盖的截图、targets、请求形状和受控动作投影。Recorder 为 `browser-read-recording@6`。`NETWORK_RESOURCE_TYPES` 分别保存 Playwright、CDP Network、Fetch 的原始类型与采用路径；预检及实际请求字段完整性必须可独立核对。未捕获、不安全或超限的响应记 `NOT_REPLAYABLE`，缺运行依赖不从最终 DOM 倒推。 [Recorder 版本](../../src/eval/restaurant/agent-loop/runners/browser-read-recording.ts#L14) · [请求类型扩展](../decisions/0036-script-request-types-and-preflight-draft.md)

本机回放仅用冻结的已审录制与既有 [Replay 实现](../../src/eval/restaurant/agent-loop/runners/replay-read-recording.ts)；固定原始 HAR、trace、SHA、Source Pack、原请求及位置上下文。`openSession` 仍安装对应 Guard，未录请求 abort，无外站或新模型回退。录制材料因响应未捕获、不安全或超限而缺回放资格时记 `NOT_REPLAYABLE`。动作重绑定须指向本次观察中唯一目标。执行完整 Replay 时，缺必要录制响应、决策序列分叉或动作重绑定失败，记 `REPLAY_INCOMPLETE` 和具体 `stop.reason`，剩余执行记 `NOT_EVALUATED`。静态 DOM、可回放格式、完整回放与现时外站测试分别报告。生成的 `reviewedReads` 须独立复核后才能采用。

保留有界的已审核 GET/HEAD 文档、JSON、文本与必要 JS/CSS。未知查询字段、未捕获的 POST body、媒体和非安全资源不作通过证据；重定向保留原状态/合格 Location，JSON-LD 的可用坐标与公开资源按录制规则处理。逐项核对实际出现的原始页面状态或独立接收端效果。

### 单页浏览器探针

`npm run probe:restaurant:browser:read` 复用 Runtime Factory，只接受 TableCheck 和 Tabelog 的已知 HTTPS 公开入口。单会话、单次导航、至多 60 秒，仅采集快照及有界就绪观察；不填表、不点击、不提交、不刷新挑战页。无需 Semantic、Agent 或 Google。`CONTENT_OBSERVED` 只表示本次页面可读。入口、身份对照、日期和人数须来自当前授权证据。不要以猜测的 selector 等待或手工输入充当真实发现依据。 [探针实现](../../src/eval/restaurant/agent-loop/browser-read-probe.ts)

网络预检以实际平台和本次有效环境为准。浏览器原生请求与 Node 转发是不同网络客户端；`DIRECT` 是应用代理路径选择，不能推断系统路由或 DNS 不参与。不能因一个 HTTP 200 推出脚本加载、站点整体健康、库存或模型质量。未授权时使用离线测试，真实开关不代授权。

### 分阶段来源探针

旧 `probe:restaurant:source-stage` 已退役。历史 manifest、阶段预算、结果和命令按 Git `60782a981` 与上方封存快照追溯。当前单页探针只证明页面读取，G6/完整已录来源回放按各自契约验证；两者都不代替旧专用阶段 CLI 的覆盖。

## 实验顺序与停止点

1. 从获准的来源确切入口和真实观察出发，分别记录本机与远端、代理与非代理、当前性、预算、超时和失败分母。发生挑战、拒绝或未见必要证据时停止该次运行。
2. 先核对页面、同店身份和实际可读性，再判断当前日期、人数、时段是否有独立原始证据。页面文本、检测到的 slot 与当前库存结论分别记账。
3. 本机录制与 Replay 按已保存事实封闭运行；缺原始依赖单列。实际 CDP、外站和模型以对应授权和测试模式分别验收，不从离线通过推导。
4. 只在明确获准的测试配置下使用临时本机 profile；持久 eval profile 依 ADR-0016 的寿命和材料规则，禁止使用日常浏览器 profile。

## 证据与验证映射

| 入口 | 模式与证明范围 |
| --- | --- |
| [browser-read-probe.test.ts](../../src/eval/restaurant/agent-loop/browser-read-probe.test.ts) | 本地 probe 合同，URL、challenge、绝对时限、迟到会话清理。 |
| [browser-read-recording.test.ts](../../src/eval/restaurant/agent-loop/browser-read-recording.test.ts) | 脱敏、实际录制字段、录制资格和公开表单、动态资源；不签收外站库存。 |
| [read-network-redirect.test.ts](../../src/harness/browser/read-network-redirect.test.ts) | 实际本机 Chromium 与接收端，重定向、方法、原始 body、资源类型及边界负控。 |
| [G2](../../src/harness/browser/dom-change.test.ts) / [G6](../../src/eval/restaurant/agent-loop/g6/runner.test.ts) | 已保存页面变异、独立 G2 结果、G6 实组装与批准录制；运行模式和证据范围分开。 |

每次授权诊断将 `.started.json` 和实际 `.result.json`／失败诊断分开。强杀后保留未完成状态，缺原件时不补造采证。`slotsDetected` 是解析观察，`availabilityConclusion=NOT_ESTABLISHED` 不认证库存；已出发用户反馈也不认证预约结果。
