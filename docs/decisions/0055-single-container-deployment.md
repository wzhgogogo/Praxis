# ADR-0055 单协调容器部署

- Status: Accepted for 3d slice by user direction 2026-11-18
- Document revision: 1.2
- Last updated: 2026-12-01
- Evidence status: 已合入本地 `main`。线上只读搜索与卡片交付已手工确认。独立容器内三次串行入口探针与规模化 Live Read-only 转入 Phase 3e。[收尾验收](../STATUS.md#验收证据)

3d #1 采用 Cloudflare Worker、单名 Durable Object 与 Cloudflare Containers 运行现有 HTTP/SSE 服务。Browser Run 继续经 CDP 执行 Guard 管理的公开读取。应用状态落到东京区域外部 Postgres。Worker 优先东京，容器限定 APAC，Browser Run 到来源的连接质量由部署后探针测量。容器使用 `basic`（1 GiB），空闲超时为 12 分钟，实际月用量以部署计量为准。

固定协调实例让活跃读取、发布事件监听和进程级来源限流共享一个进程。HTTP 启动前经 Task Runtime 事件标记上一次进程留下的读取，用户可通过现有入口重新发起。部署期间 SSE 重新连接取得持久状态。每个数据库只由一个正在服务的协调进程负责恢复。

生产 Secrets 由 Worker 注入 Node，浏览器动作、授权和 Outcome 权威沿用既有 Guard、Policy 和 Runtime 边界。运行时的可选磁盘 artifact 默认关闭。此决策的部署验收仍需在目标 Cloudflare 环境验证，见[部署与来源探针](../architecture/CLOUDFLARE-DEPLOYMENT.md)。
