# 3d Cloudflare 部署与来源探针

- Status: Accepted
- Document revision: 0.4
- Last updated: 2026-12-01
- Evidence status: 已合入本地 `main`。线上只读搜索与卡片交付已手工确认。独立容器内三次串行入口探针与规模化 Live Read-only 转入 Phase 3e。[收尾验收](../STATUS.md#验收证据)
- Related ADR: [ADR-0055](../decisions/0055-single-container-deployment.md)

## 部署入口

`wrangler.toml` 配置 `keenway` Worker 及 `keenway.app` HTTPS 自定义域名。Worker 通过 `KEENWAY_CONTAINER` 将前端、HTTP API 和 SSE 转发给 `KeenwayContainer` 类中固定名为 `keenway-workspace` 的 Durable Object 及其单个 Node 容器。Worker 靠近 AWS 东京区，Durable Object 使用东北亚初次放置提示，容器限定 APAC。容器规格为 `basic`（1 GiB），空闲后 12 分钟停机。实际费用取决于活跃时间和 Browser Run 等用量。具体容器城市和 Browser Run 的来源出口需要实测。参考 [Worker Placement](https://developers.cloudflare.com/workers/configuration/placement/)、[Durable Object 数据位置](https://developers.cloudflare.com/durable-objects/reference/data-location/) 和 [容器放置](https://developers.cloudflare.com/containers/concepts/placement/) 和 [实例规格](https://developers.cloudflare.com/containers/platform/limits/)。

1. 用东京区域的 Neon 或 Supabase PostgreSQL 建立专用应用库，使用供应商给出的 PostgreSQL `DATABASE_URL`，部署优先用 `sslmode=verify-full`。镜像将公开的 Supabase Root 2021 CA 放在 `/app/certs/supabase-ca.crt`，通过 `NODE_EXTRA_CA_CERTS` 加入 Node 的信任库。数据库连接只在服务端，容器启动先应用现有迁移并标记中断读取。容器文件系统上的读取 artifact 默认关闭。
2. 将 `DATABASE_URL`、`DEEPSEEK_API_KEY`、`GOOGLE_MAPS_API_KEY`、`CLOUDFLARE_ACCOUNT_ID` 和 `CLOUDFLARE_API_TOKEN` 通过 Wrangler `secret put` 写入对应 Worker。为 Browser Run 选择专用凭据。部署配置使用 `DEEPSEEK_MODEL=deepseek-v4-flash` 和 `KEENWAY_PUBLIC_ORIGIN=https://keenway.app`。容器收到的变量由 Worker 显式列举。正式账号与额外 Secrets 见[内测账号运行说明](PILOT-ACCOUNTS.md)。HTTPS 上的会话 Cookie 带 `Secure`。参考 [Cloudflare 环境变量与 Secret](https://developers.cloudflare.com/containers/examples/env-vars-and-secrets/)。
3. 容器构建入口为 `docker build -t keenway .`。Node 24 镜像在裁剪 devDependencies 前编译服务端、隔离 CDP Worker 和浏览器 ES modules。运行镜像保留 sharp、playwright-core、项目 Browser Skill 和 DM Sans 字体。Node 直启并接收 SIGTERM。开发入口为 `npm run build && npm start`，默认在 `127.0.0.1:3000` 监听，容器绑定 `0.0.0.0:3000`。部署配置启用 `keenway.app` 自定义域名并关闭 workers.dev 和预览 URL。首次发布使用支持 Containers placement 的 Wrangler 执行 `wrangler deploy`。
4. 发布前看 `GET /healthz` 与 `GET /readyz`。前者反映 HTTP 进程状态，后者运行有界 `SELECT 1`，数据库失联返回 503。用既有 Pilot 会话检查 SSE 首帧、持续进度和断开重连。发布及回滚保持同一协调 ID；进程替换时 SSE 重新连接到 Postgres 状态，未完成读取收尾为中断。

`KEENWAY_TABELOG_MAX_CONCURRENT_READS` 和 `KEENWAY_TABLECHECK_MAX_CONCURRENT_READS` 各默认为 2，限制各来源同时执行的读取。可将 `KEENWAY_WRITE_READ_ARTIFACTS` 设为 `0` 关闭本地诊断文件；生产容器按此值启动。

## 部署后只读连通性探针

使用冻结提交构建发布镜像并记录 SHA。批准本次 Browser Run 调用后，在该镜像的运行环境中执行下列独立脚本。可以通过 Wrangler 私有 SSH 进入实例，一次性向探针进程注入 Browser Run 凭据；容器主进程由 Worker 注入的变量不会自动传给另起的运行命令。使用与部署相同的 `KEENWAY_BROWSER_ENGINE=CHROMIUM` 和 Browser Run 账号。参考 [容器 SSH](https://developers.cloudflare.com/containers/guides/ssh/)。

```sh
cd /app
KEENWAY_ALLOW_BROWSER_RUN=1 KEENWAY_RUN_SOURCE_CONNECTIVITY_PROBE=1 \
  node dist/server/source-connectivity-probe.js 3
```

探针串行访问两个来源各自生产 Pack 的入口，默认各 3 次，每个来源最多 5 次。每次使用新 Browser Run 会话并复用 Guard，遇到该来源 429 结束其剩余采样。每行 JSON 包含计划及实际次数、入口成功率、文档状态、观察到同源 403/429 的次数和含会话建立的墙钟时间。失败或提前停止时退出码为 1。探针只打开公开入口，0 模型、0 Places、0 库存或预约操作。保留部署与输入 SHA、容器所在区域、执行时段和原始 JSON。结果的分母是实际尝试数，入口 HTTP 能力与真实找店或库存单独验收。
