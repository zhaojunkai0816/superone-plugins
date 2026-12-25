# devops

本地 Docker 资产规范：镜像选型、Dockerfile 与 compose 编排（纯 CLI，不注册常驻 MCP）。不覆盖生产 CI/CD。

## 安装

```bash
claude plugin install devops@superone-plugins --scope project
```

## 使用

单 skill `devops:docker` 作为路由，references 覆盖镜像清单与镜像源、Java / 前端 Dockerfile、nginx 配置与 compose 分层/资源/健康检查规范。按当前任务加载对应 reference。

## 说明

- 镜像源默认使用团队网络环境前缀；其他环境可换官方源，规则不变。
- 规范真相源在 skill 内（SKILL.md + references），项目不复制。
