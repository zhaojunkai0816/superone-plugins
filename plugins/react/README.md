# react

React 前端编码规范 skill 与 PostToolUse 红线 lint hook。

## 安装

```bash
claude plugin install react@superone-plugins --scope project
```

## 使用

- skill `react-coding-style`：目录组织、组件库选型、状态管理、复杂交互组件、就近 API、分批编码与 Gate、每批性能影响评估。
- 注释门由项目 `eslint-plugin-jsdoc` 机械强制；分层与参数上限由 eslint 边界规则强制。
- 规则由预设仓维护，声明 `nexusops.preset` 后自动加载；查看与手动扫描用 `nexusops-plugins list` / `explain` / `lint`。
