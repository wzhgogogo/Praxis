# 3d 内测账号、配额与数据运维

- Status: Accepted
- Document revision: 0.6
- Last updated: 2026-12-01
- Evidence status: 已合入本地 `main`。线上 Google OAuth 与邮箱验证码 + Turnstile 已手工确认。独立容器内三次串行入口探针与规模化 Live Read-only 转入 Phase 3e。[收尾验收](../STATUS.md#验收证据)
- Related ADR: [ADR-0056](../decisions/0056-pilot-identity-and-read-quota.md)

## 部署和邀请

生产要求 `KEENWAY_AUTH_MODE=PILOT`。Wrangler 的 `KEENWAY_PUBLIC_ORIGIN` 配置为 `https://keenway.app`，Google Web OAuth 客户端应注册 `https://keenway.app/api/auth/google/callback`。将 `GOOGLE_OAUTH_CLIENT_ID`、`GOOGLE_OAUTH_CLIENT_SECRET`、至少 32 个字符的随机 `KEENWAY_AUTH_SECRET`、`RESEND_API_KEY` 和已验证发送身份 `RESEND_FROM` 注入服务端。如已配置专用的 HTTPS 告警接收器，可注入 `KEENWAY_ALERT_WEBHOOK_URL`。Cloudflare Worker 显式传递这些变量，可为防爆破使用经边缘覆盖的客户端地址。直连 Node 时保留信任开关关闭。

生产 PILOT 还须配置 `TURNSTILE_SITE_KEY` 和 `TURNSTILE_SECRET_KEY`。两项均经 Worker 转发，密钥只供服务端使用。应用在连接数据库前检查配置。本地可同时留空，单独配置任一项会导致启动失败。Turnstile 控件须允许 `KEENWAY_PUBLIC_ORIGIN` 的域名。只有 Siteverify 成功且返回的域名与该配置一致，邮箱发码才能继续。验证失败可在登录页重试，发码额度保持原值。Google 登录独立于此校验。

默认 `KEENWAY_SIGNUP_MODE=OPEN`。通过邮箱证明的首次登录直接激活账号。设置为 `INVITE_ONLY` 后，首次激活另需白名单或有效邀请码。已禁用用户在两种模式均无法登录。管理员可以在目标已迁移数据库的隔离终端运行 `npm run admin:pilot -- allow-email` 或 `npm run admin:pilot -- issue-invite`，从标准输入传入一个邮箱。邀请码七天有效，只绑定该邮箱，首次验证成功时消费。命令仅向执行它的终端返回邀请码，避免将终端输出送入集中日志。

Google 只请求 `openid email profile`。服务端在比对浏览器 Cookie 与 `state` 后原子消费状态，再以 S256 PKCE 流程交换 code，并向 Google UserInfo 确认严格布尔值 `email_verified` 和稳定 `sub`。Google 对第三方非托管邮箱可能仅确认历史控制权，这类地址走 Resend 证明当前控制权。邮箱统一取去除首尾空白后的小写值，Google 和邮箱验证码共用一个用户 ID。参考 [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) 和 [Google 邮箱权威说明](https://developers.google.com/identity/sign-in/web/backend-auth)。

邮箱使用 8 位随机码，十分钟过期，单挑战最多试错五次。服务端保存带独立密钥的验证摘要。Resend 请求先经过一次性发送授权，发送幂等键绑定到挑战，结果不明确时不自动重发。对不具备资格的邮箱也显示通用确认页。每邮箱每 15 分钟最多开始三次，每客户端地址每 15 分钟最多 25 个认证请求。`KEENWAY_GLOBAL_DAILY_EMAIL_LIMIT` 默认 80，按 UTC 00:00 重置。发码前预留额度。网络结果不明时保留额度计数。参考 [Resend Send Email](https://resend.com/docs/api-reference/emails/send-email) 和 [Resend 幂等键](https://resend.com/docs/dashboard/emails/idempotency-keys)。

未登录时 `/` 和 `/login` 提供同一正式登录页。首次访问的 UTM、推荐码和外部来源主机以 7 天 Cookie 暂存，首次激活时入库。`/privacy` 公开说明数据处理与账号删除。可用 `KEENWAY_CONTACT_EMAIL` 配置运营联系地址，默认取 `RESEND_FROM` 的邮箱。工作区使用既有会话 API，遇到鉴权 401 返回登录页。开发默认 `KEENWAY_AUTH_MODE=FIXTURE`，保留访问令牌和离线 Fixture 数据路径。正式模式拒绝旧 Fixture 令牌及旧无邮箱会话。HTTPS Cookie 使用 Secure、HttpOnly、SameSite=Lax，服务端登出同步撤销当前会话。浏览器写请求必须提供与配置一致的 Origin。

## 读取和隐私

单个 uid 每东京自然日可接纳 10 次触发读取的请求，同时保留最多 5 个在途读取。`KEENWAY_GLOBAL_DAILY_READ_LIMIT` 默认 100 次/东京自然日。拒绝分别返回 `DAILY_QUOTA`、`CONCURRENT_QUOTA` 或 `GLOBAL_DAILY_QUOTA`，所有额度计数保持原值。配置 0 可关闭对应的全局准入。新搜索、条件修改、需要补充来源的换批、空位刷新、G1 和实际启动读取的位置补充均在读前预留。历史、分页、仅用缓存换批、查看图片、B1 出发和反馈不预留配额。一个逻辑请求从语义理解到后台读取及收尾共享一项预留，重复请求不重复扣费。已被接纳并尝试执行的读取计入当日额度。失败、取消和单协调实例重启后释放在途槽位。

内测保存邮箱、登录会话摘要、对话、用户输入的位置、检索及展示结果、反馈和与 uid 关联的最小使用事件。正文、位置、邮箱、IP、凭据、邀请码和 OAuth 参数不进入结构化运行日志或异常 Webhook。会话七天过期，挑战十分钟过期。应用启动或管理员执行 `npm run admin:pilot -- cleanup-sessions` 回收已过期会话、挑战、OAuth 状态、邀请码和短期防爆破桶。日配额及关联业务数据供内测运维和用户自有历史使用，按 uid 删除。数据库备份、供应商日志和实际保留期须由上线环境的隐私运维另行配置。

`POST /api/pilot-feedback` 接受已认证、同源请求及用户自有 Case。JSON 使用 `{caseId, useful, comment?}`，可选备注最多 500 个字符。PILOT 先发送主答案，再提交备注。重发主答案保留已有备注，补备注保留原答案。B1 补备注仍使用同一个 `departureId`。实际变化写入用途反馈和反馈事件。PILOT 工作区提供结果实用性反馈、B1 回访短备注和一次性偏好。`POST /api/pilot-events` 接收同源的认证批次，校验自有 Case、固定事件与字段，并按客户端会话和序号去重。

## 数据删除与监控

在部署维护窗口暂停该数据库的 Workspace 流量，待运行停止后执行 `npm run admin:pilot -- delete-user --confirm-delete`，由标准输入提供正式账号 uid。事务删除该用户的邀请、验证码、会话、配额、反馈、埋点、对话、Case 根任务及其关联模型调用。匿名冷归档没有账号映射。全平台计数只包含日期、作用域和总数。此命令作用于 `DATABASE_URL` 指定的库。没有对外的管理员写路由。

部署可采集固定字段的 JSON 运行日志，含读阶段、耗时、失败码，以及来源 429。告警 Webhook 使用兼容 JSON POST 的 HTTPS 接收器，每类异常按进程最多五分钟一次，三秒超时。Worker 关闭调用日志以避免把 OAuth 回调完整 URL 写入应用日志流。上线前应分别验证 Google consent/callback、Resend 真实交付及已授权的 Webhook 接收。参考 [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)。


## 轨迹冷归档

`npm run admin:pilot -- archive-trajectories --older-than-days 14 --output /path/to/trajectory.jsonl.gz` 导出旧步的 gzip JSONL。导出包含每次独立加盐的计划标识、UTC 日期、步号、阶段结果和状态版本。自由文本、地址、来源 URL、模型内容和原始关联 ID 不进入导出。可先检视导出，再用新的目标路径及 `--prune` 生成一份新导出并删除该次已导出的旧步。已有输出文件不会被覆盖。应用启动清理仅处理过期临时认证记录，轨迹清理由运维执行。

## Supabase SQL Editor 只读统计

### 1. 东京日新增账号、DAU 和查询用户

```sql
WITH days AS (
  SELECT generate_series(
    (now() AT TIME ZONE 'Asia/Tokyo')::date - 29,
    (now() AT TIME ZONE 'Asia/Tokyo')::date,
    interval '1 day')::date AS day
), signup AS (
  SELECT (created_at AT TIME ZONE 'Asia/Tokyo')::date AS day, count(*) AS users
  FROM workspace_users WHERE email IS NOT NULL GROUP BY 1
), active AS (
  SELECT (occurred_at AT TIME ZONE 'Asia/Tokyo')::date AS day, count(DISTINCT uid) AS users
  FROM pilot_analytics_events WHERE event_type = 'APP_ACTIVE' GROUP BY 1
), queried AS (
  SELECT tokyo_date AS day, count(*) AS users, sum(count) AS reads
  FROM pilot_daily_quota GROUP BY 1
)
SELECT day, coalesce(signup.users,0) AS new_users, coalesce(active.users,0) AS dau,
       coalesce(queried.users,0) AS querying_users, coalesce(queried.reads,0) AS reads
FROM days LEFT JOIN signup USING (day) LEFT JOIN active USING (day) LEFT JOIN queried USING (day)
ORDER BY day DESC;
```

### 2. UTM 渠道注册后转化与 D1 留存

归因 Cookie 在首次激活时入库，因此转化分母为激活账号，匿名访问数不在数据库内。

```sql
WITH cohort AS (
  SELECT id, coalesce(acquisition_channel,'unknown') AS channel,
    acquisition->>'utm_campaign' AS campaign, (created_at AT TIME ZONE 'Asia/Tokyo')::date AS signup_day
  FROM workspace_users WHERE email IS NOT NULL
), outcomes AS (
  SELECT c.*,
    EXISTS (SELECT 1 FROM pilot_daily_quota q WHERE q.uid=c.id) AS queried,
    EXISTS (SELECT 1 FROM pilot_analytics_events e WHERE e.uid=c.id AND e.event_type='APP_ACTIVE'
      AND (e.occurred_at AT TIME ZONE 'Asia/Tokyo')::date=c.signup_day+1) AS returned
  FROM cohort c WHERE signup_day >= (now() AT TIME ZONE 'Asia/Tokyo')::date-29
)
SELECT channel, campaign, count(*) AS signups, count(*) FILTER (WHERE queried) AS queried_users,
  round(avg(queried::int),3) AS query_conversion,
  round(avg(returned::int) FILTER (WHERE signup_day+1 < (now() AT TIME ZONE 'Asia/Tokyo')::date),3) AS mature_d1_retention
FROM outcomes GROUP BY 1,2 ORDER BY signups DESC;
```

### 3. 每计划读耗时、用量和费用估算

费率 CTE 中的 NULL 表示未填写合同单价。按模型配置费率，Google 请求来自读取轨迹和已认证的照片调用。容器固定费用与邮件通过供应商账单对账。Reasoning token 已包含在模型输出中。

```sql
WITH model_rates(model,uncached_usd_per_m,cached_usd_per_m,output_usd_per_m) AS (
  VALUES ('deepseek-chat',NULL::numeric,NULL::numeric,NULL::numeric)
), rates AS (
  SELECT NULL::numeric AS browser_usd_per_min, NULL::numeric AS google_named_usd,
    NULL::numeric AS google_discovery_usd, NULL::numeric AS google_details_usd,
    NULL::numeric AS google_reverse_usd, NULL::numeric AS photo_details_usd, NULL::numeric AS photo_media_usd
), models AS (
  SELECT case_id, model, count(*) AS calls, count(*) FILTER (WHERE input_tokens IS NULL) AS calls_without_usage,
    sum(coalesce(input_tokens,0)) AS input_tokens, sum(coalesce(cached_input_tokens,0)) AS cached,
    sum(coalesce(output_tokens,0)) AS output_tokens, sum(coalesce(reasoning_tokens,0)) AS reasoning
  FROM pilot_model_invocations GROUP BY 1,2
), reads AS (
  SELECT case_id, count(*) AS reads, sum(duration_ms) AS wall_ms,
    min((props->>'firstCardMs')::bigint) AS first_card_ms,
    sum(coalesce((props->>'browserSessionMs')::bigint,0)) AS browser_ms,
    sum(coalesce((props#>>'{googleRequests,namedPlaceResolution}')::int,0)) AS google_named,
    sum(coalesce((props#>>'{googleRequests,discovery}')::int,0)) AS google_discovery,
    sum(coalesce((props#>>'{googleRequests,placeDetails}')::int,0)) AS google_details,
    sum(coalesce((props#>>'{googleRequests,reverseAddressObservation}')::int,0)) AS google_reverse
  FROM pilot_analytics_events WHERE event_type='READ_FINISHED' AND case_id IS NOT NULL GROUP BY 1
), photos AS (
  SELECT case_id, sum((props->>'details')::int) AS details, sum((props->>'media')::int) AS media
  FROM pilot_analytics_events WHERE event_type='PHOTO_READ_USAGE' GROUP BY 1
), model_cost AS (
  SELECT case_id, sum(calls) AS calls, sum(input_tokens) AS input_tokens, sum(cached) AS cached,
    sum(output_tokens) AS output_tokens, sum(reasoning) AS reasoning_tokens,
    sum(calls_without_usage) AS calls_without_usage, jsonb_object_agg(m.model,calls) AS calls_by_model,
    CASE WHEN bool_and(calls_without_usage=0 AND uncached_usd_per_m IS NOT NULL
         AND cached_usd_per_m IS NOT NULL AND output_usd_per_m IS NOT NULL)
      THEN sum((greatest(input_tokens-cached,0)*uncached_usd_per_m + cached*cached_usd_per_m
        + output_tokens*output_usd_per_m)/1000000) END AS model_usd
  FROM models m LEFT JOIN model_rates USING (model) GROUP BY 1
)
SELECT r.*, m.calls, m.input_tokens, m.cached, m.output_tokens, m.reasoning_tokens,
  m.calls_without_usage, m.calls_by_model, coalesce(p.details,0) AS photo_details, coalesce(p.media,0) AS photo_media,
  round(m.cached/nullif(m.input_tokens,0),3) AS cache_hit_rate,
  CASE WHEN m.calls IS NULL THEN 0 ELSE m.model_usd END + r.browser_ms*browser_usd_per_min/60000
    + r.google_named*google_named_usd + r.google_discovery*google_discovery_usd
    + r.google_details*google_details_usd + r.google_reverse*google_reverse_usd
    + coalesce(p.details,0)*photo_details_usd + coalesce(p.media,0)*photo_media_usd AS estimated_read_usd
FROM reads r LEFT JOIN model_cost m USING (case_id) LEFT JOIN photos p USING (case_id)
CROSS JOIN rates ORDER BY r.wall_ms DESC;
```

### 4. 页面动线与等待放弃点

```sql
SELECT event_type,
  coalesce(props->>'view',props->>'action',props->>'stage','other') AS screen_or_action,
  count(*) AS events, count(DISTINCT uid) AS users,
  round(avg((props->>'visible_ms')::numeric)) AS mean_visible_ms,
  round(avg(coalesce((props->>'wall_ms')::numeric,(props->>'waited_ms')::numeric))) AS mean_wall_or_wait_ms
FROM pilot_analytics_events
WHERE occurred_at >= now()-interval '14 days'
  AND event_type IN ('VIEW_ENTER','VIEW_LEAVE','UI_CLICK','READ_STOPPED_BY_USER')
GROUP BY 1,2 ORDER BY 1,events DESC;
```

### 5. 来源健康与反馈汇总

```sql
SELECT 'source' AS kind, props->>'source' AS label, props->>'stage' AS stage,
       coalesce(props->>'failure_code',props->>'outcome') AS outcome,
       sum(coalesce((props->>'count')::int,1)) AS total,
       round(avg((props->>'elapsed_ms')::numeric)) AS mean_elapsed_ms
FROM pilot_analytics_events WHERE event_type='SOURCE_READ_HEALTH' AND occurred_at>=now()-interval '14 days'
GROUP BY 1,2,3,4
UNION ALL
SELECT 'usefulness','result',NULL,CASE WHEN useful THEN 'YES' ELSE 'NO' END,count(*),NULL
FROM pilot_usefulness_feedback WHERE created_at>=now()-interval '14 days' GROUP BY useful
UNION ALL
SELECT 'booking_feedback',provider,NULL,answer,count(*),NULL
FROM restaurant_booking_departures WHERE answered_at>=now()-interval '14 days' GROUP BY provider,answer
UNION ALL
SELECT 'preference',preferred_channel,NULL,'SELECTED',count(*),NULL
FROM workspace_users WHERE preferred_channel IS NOT NULL GROUP BY preferred_channel
ORDER BY 1,2,3,4;
```
