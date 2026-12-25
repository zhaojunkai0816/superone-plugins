# dashboard

`/dashboard` 启动并打开项目驾驶舱网页：总览、会话轨迹、覆盖率、Hooks 门禁流水与观测台账。

## 安装

```bash
claude plugin install dashboard@superone-plugins --scope project
```

## 用法

```text
/dashboard
```

- 后台启动 `nexusops-dashboard serve`，默认监听 `127.0.0.1:27319`，被占用时顺延到 27328，自动用浏览器打开；已在运行则复用。
- 服务随会话结束退出；页面只读，无覆盖率台账时覆盖率模块显示空态。

## 前置

`nexusops-dashboard` 需在 `PATH` 上：`npm i -g @nexusops/dashboard`。mod 需要 Claude Code v2.1.287+。
