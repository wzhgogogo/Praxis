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
