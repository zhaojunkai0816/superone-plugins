# 前端进镜像 / nginx 模板索引

> 模板在 `nexusops-template-library`；nginx 六条惯例与 React 进镜像两种模式的规则见 [`deploy.md`](deploy.md)，镜像 tag 见 [`../docker-images.md`](../docker-images.md)。

## 模板位置与渲染

| 条目 | 文件 | 落点 |
| --- | --- | --- |
| `nginx-web` | `Dockerfile.web`（宿主构建 dist 只 COPY）、`nginx.conf`（SPA + `/api` 剥前缀反代） | `deploy/` |

## 变量

| 变量 | 用途 | 默认 |
| --- | --- | --- |
| `app_name` | 反代上游服务名 | `project_name` |
| `http_port` | 上游端口 | 8080 |
| `frontend_dir` | 前端产物目录（`dist` 所在） | `<project>-frontend` |
| `registry` | 镜像源前缀 | 华为云 SWR |

## 必须保持不变的口径（改模板前先读 `deploy.md`）

- 宿主构建变体只 COPY `dist`：镜像内不跑 node。`.dockerignore` 必须保留 `dist/`。
- 基础镜像 `ARG NGINX_IMAGE` 注入：跨架构构建由脚本传目标架构 tag。
- `/api/` 剥前缀反代：`proxy_pass http://backend/;`（带尾斜杠），并透传 Host / X-Real-IP / X-Forwarded-For / X-Forwarded-Proto。
- SPA 回退 `try_files $uri $uri/ /index.html`，静态资源加长缓存。
- 多阶段（镜像内构建）变体的 alpine + pnpm musl 原生绑定补装步骤见 [`deploy.md`](deploy.md)『红线』节，宿主构建变体不需要该段。

## 冒烟

```bash
bash <template-library>/scripts/dockerfile-check.sh <项目根>/deploy/Dockerfile.web <项目根>
```
