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
