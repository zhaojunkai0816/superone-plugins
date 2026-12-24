---
name: docker
description: "本地 Docker 资产规范三合一（镜像选型/Dockerfile/compose 编排）。当用户要「选镜像/镜像拉不动/arm64、amd64、双架构、交叉构建、buildx、QEMU 慢、platform does not match、镜像架构、初始化脚手架容器化/新项目起容器、写 Dockerfile/镜像太大/容器收不到 stop 信号/时区或权限不对/前端怎么部署/SPA 刷新 404/反代 502/nginx 怎么配、写 docker-compose/起中间件/服务起不来/depends_on 不生效/容器互访不通/Exit 255/healthcheck 怎么写」时使用。规范与模板按栈分文件：镜像源与双架构纪律、Java/Go/前端 Dockerfile、nginx 托管反代、compose 编排。"
user-invocable: false
---

# docker —— 镜像选型 / Dockerfile / compose 编排

> 范围：本地 Docker 资产的规范与模板。references 按场景分子目录，规范与模板索引分文件。

> 前置检查：运行任何 docker 命令前先 `command -v docker`，缺失就给安装指引（Docker Desktop / Engine），不静默跳过、不伪造结果。

> 新项目从零容器化先判栈：

> - `pom.xml`/`build.gradle*` → Java 走 java/。
> - `package.json`/`pnpm-lock.yaml` → 前端走 nginx/。
> - `go.mod` → Go 走 go/。
> - `pyproject.toml`/`requirements.txt` → Python 暂无 reference，按官方最佳实践自建并遵守下方红线速览。护拦边界：速览中的通用项（pin 版本/镜像源/SIGTERM/非 root/挂载点/compose 纪律/healthcheck/敏感项守卫）同样适用。Java JVM 参数、nginx 托管反代与 Go 静态二进制细则为栈专属，不套用。

> 按任务加载对应 reference，不必全读：

| 任务 | 规范 | 模板索引 / 位置 |
| --- | --- | --- |
| 选基础/中间件镜像、镜像源、arm64、版本纪律 | [`docker-images.md`](references/docker-images.md)（清单型，无模板） | — |
| Java Dockerfile | [`java/dockerfile.md`](references/java/dockerfile.md) | [`java/dockerfile-templates.md`](references/java/dockerfile-templates.md) |
| Go Dockerfile | [`go/dockerfile.md`](references/go/dockerfile.md) | 同文件（distroless / scratch 模板） |
| 前端部署（React 进镜像 + nginx 托管/反代） | [`nginx/deploy.md`](references/nginx/deploy.md) | [`nginx/deploy-templates.md`](references/nginx/deploy-templates.md) |
| compose 编排 | [`compose/compose.md`](references/compose/compose.md) | [`compose/compose-templates.md`](references/compose/compose-templates.md) |

## 红线速览（细则与合法豁免见各规范文件）

### 镜像与双架构

- 基础/中间件镜像 pin 具体版本 tag，禁 `:latest` 与 `@sha256:` digest 锁定（docker-images.md『版本纪律』节）。
- 本地业务镜像 `latest + pull_policy: never` 合法（docker-images.md『版本纪律』节）。
- 禁 Docker Hub 官方裸名 FROM/image 行（直连 Hub 国内拉不动），镜像源收敛为 `REGISTRY` 前缀变量。
- 禁 `# syntax=` 解析器指令（去 Hub 拉 BuildKit frontend 国内超时）。
- 双架构红线：架构敏感镜像变量 `${VAR:?}` 守卫 + 部署脚本 `uname -m` 注入，`.env` 禁配 `*_IMAGE` 行。
- 过渡态兜底值必须带架构后缀全称、禁裸 tag（拉错架构走 QEMU 静默降级，`platform does not match` 警告即停）。
- 给异构架构出包 `buildx --platform`，多平台必须 `--push` 不能 `--load`（docker-images.md『镜像源与架构』节）。
- 新项目选镜像先查本机 `docker images`，命中 pin 版直接引用全称零拉取（docker-images.md『本地已有镜像优先』节）。
- 存疑镜像用 `docker image inspect --format '{{.Architecture}}'` 核对架构。

### Dockerfile 硬约定

- ENTRYPOINT 必须让主进程收 SIGTERM：shell 形式或 `sh -c` 缺 `exec` 即红线，`docker stop` 优雅停机全失效。
  - java/nginx 模板均已按此写。
- 非 root 固定 UID 1001，建用户语法跟基础镜像家族走（alpine `addgroup -S` / ubuntu `groupadd -r`，抄错直接构建失败）。
- 挂载点必须在 Dockerfile 预建 + chown（命名卷首挂 root 属主，app 写不进，极难排查）。
- `.dockerignore` 排除源码但必须保留构建产物（`target/app.jar` / `dist/`），排掉产物构建直接失败。

### nginx 与 compose

- nginx 剥前缀两种方式（proxy_pass 尾 `/` 与变量 upstream + rewrite）二选一不混用，混用即 404。
- Linux 反代宿主须 `--add-host=host.docker.internal:host-gateway`（nginx/deploy.md『部署规范』节）。
- compose 漏配 `name:` 即红线（project name 漂移 → 网络/卷前缀漂移断联）。
- 跨 compose 禁 depends_on（external network + 脚本门控），容器互访禁 localhost（compose/compose.md）。
- `memswap_limit` 必须等于 `mem_limit`（吃 swap → 莫名 Exit 255）。
- 同一 JVM 禁挂两个 agent：ENTRYPOINT 是替换不是叠加。
  - 挂 JaCoCo agent 时改写该 ENTRYPOINT 行，不追加第二个 `-javaagent`。
- healthcheck 全覆盖，写法跟镜像能力走（compose/compose.md『healthcheck 与依赖顺序』节）。
- rocketmq 镜像无 nc/curl，healthcheck 必须 bash /dev/tcp。
- 敏感项 `${VAR:?msg}` 强制显式，禁 `${VAR:-弱默认}` 静默兜底。
