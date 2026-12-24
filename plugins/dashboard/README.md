# dashboard

`/dashboard` 启动并打开 NexusOps 项目驾驶舱网页：总览、会话（轨迹/子代理/Skill）、覆盖率（轮次/明细/趋势/实时热区）、Hooks 门禁流水与观测台账。

## 用法

```text
/dashboard
```

执行后：

- 驾驶舱未运行 → 后台启动 `nexusops-dashboard serve`，监听 `127.0.0.1:27319`，用系统浏览器打开。
- 端口被占用 → 自动顺延到相邻候选端口（27319–27328），不需要手动配置；全部占满才回报失败。
- 已在运行 → 直接复用并打开页面（多会话、重复执行不打架）。
- 服务随 Claude Code 会话结束而退出，不留守后台进程。

页面是只读台账 UI：会话读取本机 `~/.claude/projects/` 的 transcript（主会话 + 子代理），覆盖率数据来自 `nexusops-autotest-loop-cli` 写入的覆盖率台账（`.autotest-loop/coverage.db` 或 `project.yaml` 配置路径）；Hooks 读取当前项目的 `.claude/logs/hook/`，观测读取本机 `~/.nexusops/observation/`。没有覆盖率台账时仍可打开，覆盖率模块显示空态。

会话模块包含：

- 会话列表：本项目的会话轨迹，按时间 / skill / 子代理筛选。
- 会话详情：对话与工具时间线、子代理树、每个子代理触发的 skill、Hook 流水。

## 前置

`nexusops-dashboard` 命令需在 `PATH` 上：

```bash
# 安装团队私有包（推荐；包内自带构建好的前端，装好即用）
npm i -g @nexusops/dashboard

# CLI 仓开发态（源码改动后需在 packages/dashboard 跑 npm run build）
cd nexusops-plugins-cli/packages/dashboard && npm link
```

安装包内已含前端构建产物，不需要再跑 `npm run build`；只有在本仓改前端源码时才需要构建。

端口默认 `27319`（IANA 未分配段，避开 Linux / macOS 临时端口），被占用时自动顺延，无配置项。

## 版本基线

mod 进程内 hook 需要 Claude Code **v2.1.287+**（Desktop v2.1.286+ / VS Code 扩展 v2.1.299+）。旧版本忽略 `modules` 键、静默降级，`/dashboard` 不可用。
