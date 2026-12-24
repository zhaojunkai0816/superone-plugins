# 前端部署规范：React 进镜像 + nginx 托管与反代

> 触发条件：写/改前端镜像与 nginx 配置，或 review（前端怎么进镜像、SPA 刷新 404、反代 502/404、上传 413 同查此文件）。
> 模板位置、渲染变量与不变口径（前端 Dockerfile / nginx.conf）见 [`deploy-templates.md`](deploy-templates.md)；镜像与版本 tag 见 [`../docker-images.md`](../docker-images.md)，compose 编排见 [`../compose/compose.md`](../compose/compose.md)。

## 进镜像两种模式

| 模式 | 做法 | 适用 | 取舍 |
| --- | --- | --- | --- |
| 多阶段镜像内构建（默认） | `ARG BUILDER_IMAGE`/`ARG NGINX_IMAGE` 置顶注入（部署脚本按架构传变体 tag），builder 镜像内 `pnpm build`，第二阶段只 COPY dist | 任何机器能 build，不依赖宿主 Node | builder 层构建慢（amd64 QEMU 仿真下 npm install 更慢），但产物层干净 |
| 宿主构建 + 镜像只 COPY | 宿主 `pnpm build` 产出 dist 直接 COPY，nginx 基础镜像经 `ARG NGINX_IMAGE` 注入（部署脚本按架构传 arm64 变体 tag） | 构建由部署脚本统一驱动的场景 | 依赖宿主 Node/pnpm 版本一致 |

基础镜像 ARG 注入是两种模式的共同前提：单架构源（ddn-k8s）无 manifest list，FROM 裸 tag 在 arm64 机上会拉到 amd64 走 QEMU 静默降级（识别与验证见 [`../docker-images.md`](../docker-images.md)『源的架构语义』节）。builder 与 nginx 基础镜像一律 `ARG <镜像变量>` 置顶 + 默认值放国内源 amd64 全称，由部署脚本按目标架构覆盖。给异构架构出包时 builder 在 QEMU 下跑 node/pnpm 会慢但可用，alpine + pnpm 的 musl 原生绑定坑见下方红线。

配套红线：`.dockerignore` 排除 `node_modules`、`src`、`tests`、`coverage`，但宿主构建变体必须保留 `dist/`（多阶段 dist 由 builder 产出，不进上下文），排掉产物构建直接失败。排除清单随模板库 `dockerignore` 条目交付。

## 部署规范

- 子路径部署：dist 拷到 `/usr/share/nginx/html/<项目名>/` 时，前端构建的 base 路径要与之匹配，API 前缀约定走 `/api`。
- nginx.conf 六条惯例（模板见 [`deploy-templates.md`](deploy-templates.md)『模板位置与渲染』节）：
  1. SPA 路由：`location / { try_files $uri $uri/ /index.html; }`，漏了就是刷新非根路由 404。
  2. /api 剥前缀反代：`proxy_pass http://upstream/;`（末尾带 `/` 剥 location 前缀）。若用变量 upstream（`set $backend "svc:8080"; proxy_pass http://$backend;`）nginx 不自动剥前缀，须显式 `rewrite ^/api/(.*)$ /$1 break;`。两者混用是反代 404 的头号来源。
  3. `resolver 127.0.0.11`（Docker 内嵌 DNS）+ 变量 upstream 延迟解析，后端容器没起时 nginx 也能启动（写死 upstream 名会在启动时解析失败直接退出）。
  4. `underscores_in_headers on`，网关注入的下划线命名可信头默认会被 nginx 丢掉。
  5. `client_max_body_size` 与后端上传上限对齐并留余量（nginx 默认 1m，上传直接 413）。
  6. gzip（text/css/json/js/xml）+ `proxy_read_timeout` 长轮询/报告类接口调大。
- host.docker.internal 坑（Linux）：容器内反代宿主服务用 `host.docker.internal`，macOS Docker Desktop 原生解析，Linux 默认不解析。`docker run` 必须加 `--add-host=host.docker.internal:host-gateway`（模板注释里标红，远程部署机是 Linux 时必查）。
- 健康检查：nginx 容器探活用 `wget -q -O /dev/null http://127.0.0.1/`（compose 侧配置见 [`../compose/compose.md`](../compose/compose.md)『healthcheck 与依赖顺序』节）。

## 红线

- 禁 FROM `:latest` / `@sha256:` digest 锁定（豁免边界见 [`../docker-images.md`](../docker-images.md)『版本纪律』节）。禁 Docker Hub 官方裸名 FROM 与 `# syntax=` 解析器指令（前者直连 Hub 国内拉不动，后者去 Hub 拉 BuildKit frontend 国内超时，详见 [`../java/dockerfile.md`](../java/dockerfile.md)『红线与豁免』节）。
- 禁 builder/nginx 基础镜像写死单一架构裸 tag（单架构源无 manifest list，arm64 机拉到 amd64 走 QEMU 静默降级），必须 `ARG <镜像变量>` 注入（见『进镜像两种模式』节）。
- 禁 alpine + pnpm ≥10 构建不验证原生绑定：libc 门控的 optional 依赖（rolldown/oxc-parser 等 `*-musl` binding）在 alpine 容器会「已下载但不物化」，构建报 `Cannot find module` 才暴露。
  - 通用解：`ARG TARGETPLATFORM` 映射 musl 架构名（`linux/arm64→arm64-musl`、`linux/amd64→x64-musl`），从 lockfile 提取全部 `*<架构名>*` 包逐个 `npm pack` 解压进 `node_modules`，末尾 `node -e "import('<绑定包>')"` 验证。
  - 本仓模板提供宿主构建变体，镜像内构建变体按本节规则自建。
- 禁 nginx「变量 upstream」与「proxy_pass 尾 `/`」两种剥前缀方式混用，前缀剥两次或不剥，404。
- 禁 Linux 部署反代宿主服务不加 `--add-host=host.docker.internal:host-gateway`。
- 禁 .dockerignore 排掉构建产物（宿主构建变体的 `dist/`），构建直接失败。
- 禁 SPA 场景漏 `try_files ... /index.html`（刷新非根路由 404）。
- 提醒级豁免：nginx.conf `user root` 仅限容器内纯静态托管不承载写场景。
