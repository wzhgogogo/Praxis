# 3d 内测账号、配额与数据运维

- Status: Draft
- Document revision: 0.1
- Last updated: 2026-11-18
- Evidence status: draft / not integrated
- Related ADR: [ADR-0056](../decisions/0056-pilot-identity-and-read-quota.md)

## 部署和邀请

生产要求 `PRAXIS_AUTH_MODE=PILOT`。在 Wrangler 填写与自定义域名一致的 `PRAXIS_PUBLIC_ORIGIN`，例如 `https://praxis.example.com`，并将 `<origin>/api/auth/google/callback` 注册为 Google Web OAuth 客户端的完整回调 URL。将 `GOOGLE_OAUTH_CLIENT_ID`、`GOOGLE_OAUTH_CLIENT_SECRET`、至少 32 个字符的随机 `PRAXIS_AUTH_SECRET`、`RESEND_API_KEY` 和已验证发送身份 `RESEND_FROM` 注入服务端。如已配置专用的 HTTPS 告警接收器，可注入 `PRAXIS_ALERT_WEBHOOK_URL`。Cloudflare Worker 显式传递这些变量，可为防爆破使用经边缘覆盖的客户端地址。直连 Node 时保留信任开关关闭。

应用只有收到验证成功的邀请资格才开通账号。管理员可以在目标已迁移数据库的隔离终端运行 `npm run admin:pilot -- allow-email` 或 `npm run admin:pilot -- issue-invite`，从标准输入传入一个邮箱。邀请码七天有效，只绑定该邮箱，首次验证成功时消费。命令仅向执行它的终端返回邀请码，避免将终端输出送入集中日志。

Google 只请求 `openid email profile`。服务端在比对浏览器 Cookie 与 `state` 后原子消费状态，再以 S256 PKCE 流程交换 code，并向 Google UserInfo 确认严格布尔值 `email_verified` 和稳定 `sub`。Google 对第三方非托管邮箱可能仅确认历史控制权，这类地址走 Resend 证明当前控制权。邮箱统一取去除首尾空白后的小写值，Google 和邮箱验证码共用一个用户 ID。参考 [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) 和 [Google 邮箱权威说明](https://developers.google.com/identity/sign-in/web/backend-auth)。

邮箱使用 8 位随机码，十分钟过期，单挑战最多试错五次。服务端保存带独立密钥的验证摘要。Resend 请求先经过一次性发送授权，发送幂等键绑定到挑战，结果不明确时不自动重发。对不具备资格的邮箱也显示通用确认页。每邮箱每 15 分钟最多开始三次，每客户端地址每 15 分钟最多 25 个认证请求。参考 [Resend Send Email](https://resend.com/docs/api-reference/emails/send-email) 和 [Resend 幂等键](https://resend.com/docs/dashboard/emails/idempotency-keys)。

`/login` 服务端页面负责正式登录。业务工作区沿用现有会话 API。开发默认 `PRAXIS_AUTH_MODE=FIXTURE`，保留访问令牌和离线 Fixture 数据路径。正式模式拒绝旧 Fixture 令牌及旧无邮箱会话。HTTPS Cookie 使用 Secure、HttpOnly、SameSite=Lax，服务端登出同步撤销当前会话。浏览器写请求必须提供与配置一致的 Origin。

## 读取和隐私

单个 uid 每东京自然日可接纳 10 次触发读取的请求，同时保留最多 5 个在途读取。清晰的配额拒绝会返回 `DAILY_QUOTA` 或 `CONCURRENT_QUOTA`。新搜索、条件修改、需要补充来源的换批、空位刷新、G1 和实际启动读取的位置补充均在读前预留。历史、分页、仅用缓存换批、查看图片、B1 出发和反馈不预留配额。一个逻辑请求从语义理解到后台读取及收尾共享一项预留，重复请求不重复扣费。已被接纳并尝试执行的读取计入当日额度。失败、取消和单协调实例重启后释放在途槽位。

内测保存邮箱、登录会话摘要、对话、用户输入的位置、检索及展示结果、反馈和与 uid 关联的最小使用事件。正文、位置、邮箱、IP、凭据、邀请码和 OAuth 参数不进入结构化运行日志或异常 Webhook。会话七天过期，挑战十分钟过期。应用启动或管理员执行 `npm run admin:pilot -- cleanup-sessions` 回收已过期会话、挑战、OAuth 状态、邀请码和短期防爆破桶。日配额及关联业务数据供内测运维和用户自有历史使用，按 uid 删除。数据库备份、供应商日志和实际保留期须由上线环境的隐私运维另行配置。

`POST /api/pilot-feedback` 接受已认证、同源请求及用户自有 Case。JSON 使用 `{caseId, useful, comment?}`，可选备注最多 500 个字符。实际变化写入用途反馈和反馈事件，已有工作区暂不挂接新按钮。

## 数据删除与监控

在部署维护窗口暂停该数据库的 Workspace 流量，待运行停止后执行 `npm run admin:pilot -- delete-user --confirm-delete`，由标准输入提供正式账号 uid。事务删除该用户的邀请、验证码、会话、配额、反馈、埋点、对话、Case 根任务及其关联记录。此命令作用于 `DATABASE_URL` 指定的库。没有对外的管理员写路由。

部署可采集固定字段的 JSON 运行日志，含读阶段、耗时、失败码，以及来源 429。告警 Webhook 使用兼容 JSON POST 的 HTTPS 接收器，每类异常按进程最多五分钟一次，三秒超时。Worker 关闭调用日志以避免把 OAuth 回调完整 URL 写入应用日志流。上线前应分别验证 Google consent/callback、Resend 真实交付及已授权的 Webhook 接收。参考 [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)。
