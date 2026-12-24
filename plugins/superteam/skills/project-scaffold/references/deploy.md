# 部署与镜像初始化基线

> superteam:project-scaffold 的部署与镜像部件 reference。只定初始化时选什么；Dockerfile 写法细则、compose 编排规范查 `devops:docker`，部署脚本写法与模板读同目录 本文件「部署脚本规范」节 与 本文件「部署脚本模板索引」节。

## 镜像选型基线

| 用途 | 镜像 | 说明 |
| --- | --- | --- |
| 后端运行时 | `eclipse-temurin:25-jre` | JRE 够用（jar 宿主已构建）；国内经华为云 SWR `swr.cn-north-4.myhuaweicloud.com/ddn-k8s/docker.io/` 前缀拉，架构 tag 按宿主（arm64 后缀），经 compose `.env` 的 `RUNTIME_IMAGE` 可覆盖 |
| PostgreSQL | `postgres:18-alpine` | 同上国内源；数据 named volume 持久化 |
| 前端静态 | `nginx:<stable>-alpine`（按需） | 前端进镜像方式与 nginx.conf 惯例查 `devops:docker` 的 nginx 节 |

- 版本 pin 用 tag，禁 digest，升级走换 tag。

## 构建模式（后端）

- 宿主构建只 COPY：宿主机 `mvn package` 产 jar，Dockerfile 只 `COPY target/app.jar`，不在镜像内编译（宿主有 Maven/.m2 缓存，构建秒级；镜像内 Maven 拉依赖慢且重）。
- 部署脚本收口：`deploy/scripts/backend-build.sh`（宿主构建）→ compose up。

## 运行时安全基线（Dockerfile 六条）

1. 非 root：`useradd --system --uid 1001 appuser` + `USER appuser`。
2. exec 形式 ENTRYPOINT：java 是 1 号进程，直收 SIGTERM 优雅停机。
3. HEALTHCHECK：`curl -sf http://localhost:$SERVER_PORT/api/health`（apt 换阿里云源装 curl）。
4. 挂载点预建并 chown（named volume 首挂继承属主，非 root 才可写）。
5. `EXPOSE 8080`（SERVER_PORT 走 ENV 可覆盖）。
6. JaCoCo 覆盖率采集（按需）：agent 件 `jacoco/` 为仓库静态资产，ENTRYPOINT 挂 `-javaagent:...output=tcpserver`（用法查 `jacoco:jacoco`）。

## compose 骨架要点

- 两个服务起步：`db`（PG 18 + named volume + healthcheck）+ `app`（后端镜像，depends_on db healthy）。
- `.env` 参数化：SERVER_PORT / RUNTIME_IMAGE / POSTGRES_IMAGE / DB 口令，端口冲突、换架构机器都改 .env 不改 yml。
- `.env.example` 进 git（占位值），`.env` 不进 git。

## 对账扫描面

- 读 `Dockerfile`、`docker-compose.yml`、`.env.example`。

## 冒烟验证

`docker compose up -d` 后 health 接口 200。

## 专属红线

- 镜像 tag 全 pin，禁 digest；升级走换 tag。
- 宿主构建只 COPY，镜像内不编译。
- 非 root + exec ENTRYPOINT + HEALTHCHECK + 挂载点 chown 四条齐。

## Checklist

- [ ] 镜像 tag 全 pin（temurin 25-jre / postgres 18-alpine），.env 可覆盖。
- [ ] 宿主构建只 COPY，镜像内无 Maven。
- [ ] 非 root + exec ENTRYPOINT + HEALTHCHECK + 挂载点 chown 四条齐。
- [ ] compose db/app 两服务 + healthcheck + .env.example 进 git。
- [ ] `docker compose up -d` 后 health 接口 200。

## 版本迁移

基线见本文件标准节。版本漂移按目标迁移，每项迁移单独提交，不与业务改动混在一起。

- 运行镜像：`eclipse-temurin:25-jre(-alpine)`、`node:24-alpine`。
- 数据库与中间件镜像：`postgres:18-alpine`、`mysql:8.4`、`redis:8-alpine`。
- 一处不能漏，四处一起改（只改一处会拉出混搭版本）：
  - Dockerfile 的 `FROM` / `ARG *_IMAGE` 默认值。
  - compose 的 `image:`。
  - `.env.example` 与部署脚本的镜像默认值。
- 架构后缀纪律：
  - 国内单架构源 arm64 用 `<tag>-linuxarm64`。
  - 架构敏感 `*_IMAGE` 由部署脚本 `uname -m` 解析后注入，`.env` 禁配架构敏感镜像行（见 `devops:docker` 三）。
- 冒烟：`docker compose up -d` → health 200。
- `docker image inspect <image> --format '{{.Architecture}}'` 核对架构。

## 部署脚本规范

> 驱动 compose/镜像构建的本地部署 bash 脚本；compose 与 Dockerfile 见 `devops:docker`。写新脚本、改架构解析/回滚/清理流程前读 本文件「部署脚本模板索引」节（脚本结构索引、变量与硬约定全文），只调参跑既有脚本不必读。完整模板在 `assets/deploy/`。

### 结构：公共库 + 薄壳

- 两个及以上服务/两份以上脚本抽公共库，公共能力全进 `deploy-common.sh` / `build-lib.sh`（被 source，不直接执行）：
  - 覆盖：颜色日志、compose 命令探测、健康等待、构建流程、回滚。
  - 服务脚本薄壳化：只设变量（APP_NAME/端口/内存/JAR 路径）、可选定义回调（`pre_build`）、末尾 `deploy_flow "$@"`。
  - 多服务复制粘贴整段脚本是反模式：改一处健康门控要同步 N 份，必然漂移。
- lib 自身不 `set -euo pipefail`（被 source 时会串改调用方 shell 的标志）。
- 入口脚本统一 `set -euo pipefail`。
- 构建职责分离：`build-<svc>.sh` 是单服务隔离调试薄壳（带头注释警告「常规部署请用总入口」），日常全量构建/部署走总入口。
- 绕过总入口会留下无 label 裸网络等毒状态（见「清理与网络坑」节）。

### 脚本骨架硬约定

#### 开头与命令

- 开头四件套：
  - `set -euo pipefail`。
  - 颜色库：`[[ -t 1 ]]` TTY 检测，非 TTY 降级为空串（防日志文件进转义符）。
  - `log_info/log_warn/log_error/log_step/die` 日志函数。
  - 路径自定位：`BASH_SOURCE` 定位，脚本任意 cwd 可跑。
- compose 命令探测：`docker compose` 优先，降级 `docker-compose`，都没有则 `die`。
- 命令存 bash 数组：`COMPOSE=(docker compose -f "$YML")`，调用 `"${COMPOSE[@]}" up -d`。
- 字符串拼命令遇空格就拆错。

#### 架构解析与镜像源

- 架构解析链（双架构防线），全文见 本文件「部署脚本模板索引」节：
  - `uname -m` 归一化（`aarch64→arm64`、`x86_64→amd64`）。
  - 按源的架构规则拼 tag 后缀：单架构源 arm64 用 `-linuxarm64`，amd64 用原 tag。
  - `with_arch` 幂等拼装，export 注入 compose。
- 架构敏感镜像行守卫：compose 侧架构敏感镜像行配 `${VAR:?}` 守卫（报错文案指路本入口脚本）。
- `.env` 禁配架构敏感 `*_IMAGE` 行。
- 镜像源前缀收敛为 `REGISTRY` 变量（脚本兜底国内源，换源只改 .env）。
- 交叉构建：给异构架构出包的应用镜像走 `buildx --platform`（多平台必须 `--push`）。
- 模板见 本文件「部署脚本模板索引」节。
- 构建前 `export DOCKER_BUILDKIT=1`。

#### .env 惯例与构建门禁

- .env 惯例：不存在则从 `.env.example` 自动复制，`set -a; source .env; set +a` 导出。
- 可选变量必须兜底非空：
  - compose 里 `JAVA_OPTS: ${JAVA_OPTS}` 这类直传，空串会冲掉镜像内 `ENV JAVA_OPTS` 默认值。
  - 容器缺 JVM 参数起不来。脚本层 `[ -z "${JAVA_OPTS:-}" ] && export JAVA_OPTS="<默认>"`。
- 构建产物校验门禁，构建前暂停 IDE Java 语言服务：
  - `pgrep -f redhat.java` → `kill -STOP`，trap EXIT 保证 `kill -CONT` 恢复。
  - 选 STOP 不选 kill：kill 会被 VSCode 自动重启，STOP 不会。
  - IDE 增量编译的坏桩 class 会污染 target。
  - 判据：本机在跑 IDE Java 语言服务才执行该步。无 IDE 或 CI 环境跳过。
  - Windows 无 `pgrep`/`kill -STOP` 同样跳过，或手动在 IDE 里停用 Java 语言服务。
- 产物抽查：打完 jar 用 `jar tf` 抽查产物无 `Unresolved compilation` 病桩才允许部署。
- clean 失败处理：`mvn clean` 失败重试 + 兜底强删 target。clean 失败继续 package 会复用旧坏桩。

### 健康门控与自动回滚

- wait_healthy 轮询：`docker inspect --format '{{.State.Health.Status}}'` 等 `healthy`。
- 轮询上限 `${READY_TIMEOUT:-180}s`。
- 每轮先查容器还在不在：不在（启动即崩）立即 `docker logs --tail 30` dump 后 `die`，fail-fast 不傻等满超时。
- 前置门控：日常部署（app 层）先查 infra 就绪（网络存在 + 中间件容器全 healthy），未就绪直接退出并指路「先跑全量部署」。
- 不带前置门控的 app up 会因网络/依赖缺失报出难懂的错误。
- 失败自动回滚：部署前记 `prev_ref=$(docker inspect --format '{{.Config.Image}}' <容器>)`。
- 新版本健康不过：删新容器、用 prev_ref 重起旧版本、exit 1。无历史版本明说「无回滚候选，请人工介入」。
- rollback 子命令：`docker images` 列历史 tag，排除 `:latest`/`<none>`/当前运行版本。
- 取第一个重起 + wait_healthy 验证。
- 前提：镜像 tag 不用 latest 覆盖历史（版本号 tag 留档）。

### 清理与网络坑

- 精确删容器：逐个 `docker rm -f <容器名>`（容器名清单集中声明在 lib），只动业务不动中间件。
- 禁 `docker rm -f $(docker ps -q)` 一把梭。
- network rm 三步：
  - 先 `docker network disconnect -f` 全部挂载容器（`docker network inspect` 枚举）。
  - 再重试 `network rm` 3 次（端点释放是异步的，直接删常撞 "has active endpoints"）。
  - 仍失败显式 `die` 给排查指引。关键清理失败禁 `|| true` 静默吞。
- 裸网络毒坑：脚本裸 `docker network create` 建的同名网络没有 compose label。
- 之后 `compose up` 报 "incorrect label"。
- 防治：只在实际起容器时建网（`--build-only` 只产镜像不建网），或建网后立即 `network rm`。
- 重置（reset）语义明确：`down -v` + 重建，明确列出删哪些卷（DB/缓存卷删，MQ/上传卷按需保留）。
- 收尾提示后续动作（「业务已断连，请跑 deploy-app --skip-build 重启」）。

### docker 命令与输出惯例

- 存在性判断：`docker ps --format '{{.Names}}' | grep -qx "<name>"`。
- 状态读取：`docker inspect --format` 配以下模板。
  - `'{{.State.Health.Status}}'` / `'{{.Config.Image}}'` / `'{{.State.Running}}'`。
- 禁 `docker inspect` 裸输出再 grep 关键字（脆弱）。
- 静默边界：防御性清理（删不存在的容器/网络）`|| true`。
- 决策性步骤失败必须显式 die（构建失败/网络删不掉/健康超时），错误信息带下一步动作。
- 多服务顺序构建：逐服务跑，`2>&1 | sed "s/^/[${svc}] /"` 日志前缀，失败计数聚合，全完再统一判定。
- 禁并行构建：Maven 模块会竞争 target 互相污染。
- 子命令路由：`middleware|service|down|reset|logs|ps` + `--skip-build/--logs/-h` flag。
- `-h` 打印头注释（`sed -n '2,20p' "$0"`），头注释写全「做什么/前置/用法」。结束打印访问地址与健康检查 URL。
- docker run 必须带 `--restart unless-stopped`（容器退出/宿主重启自动拉起）。
- 脚本内 curl 带 `--max-time` 兜底超时。

## 部署脚本模板索引

> 完整模板在 `assets/deploy/`，结构与红线见本文件。项目名/服务名/端口由复制时替换的 `{{...}}` 占位符决定。

### 模板位置与变量替换

路径相对 `assets/deploy/`：

| 文件 | 职责 |
| --- | --- |
| `scripts/deploy-common.sh` | 公共库：颜色/日志、路径、compose 探测、`load_env`、架构解析与 `resolve_images`、`wait_healthy`、`remove_network`、`reset_db` |
| `scripts/build-lib.sh` | 构建元数据、`maven_package`、`docker_build_app` |
| `scripts/build-{{app_name}}.sh` | 后端镜像薄壳 |
| `scripts/build-web.sh` | 前端镜像薄壳 |
| `scripts/build-image.sh` | `buildx --platform` 交叉构建 |
| `deploy-infra.sh` / `deploy-app.sh` / `reset-db.sh` / `deploy.sh` | 入口：infra / app / 重置 / 总入口 |
| `.env.example` | 端口/凭据占位模板（架构敏感镜像行禁写） |
| `config/mq/broker.conf` | MQ broker 配置基线 |
| `sql/init-db.sql` | 数据库初始化脚本 |

### 变量

| 变量 | 用途 |
| --- | --- |
| `project_name` / `app_name` | 容器名 / compose 项目名 / 镜像名 |
| `backend_dir` / `jar_path` | Maven 构建目录与 jar 相对路径 |
| `java_major` / `http_port` / `web_port` | 运行时与端口 |
| `frontend_dir` | 前端目录（构建 web 镜像时用） |
| `registry` | 镜像源前缀（脚本内 `REGISTRY` 可覆盖） |

### 硬约定（改模板前逐条核）

- 公共逻辑全进 lib，薄壳只放差异变量，禁多服务整段复制。
- lib 不 `set -euo pipefail`（被 source 会串改调用方），入口脚本必须有。
- compose/docker 命令用 bash 数组，禁字符串拼接。
- `JAVA_OPTS` 等直传 compose 的变量必须兜底非空（空串会冲掉镜像内默认值）。
- 架构敏感镜像唯一注入点 = `resolve_images`：`uname -m` 归一化 → 后缀 → `with_arch` 幂等拼装 → export。
- `.env` 禁配 `*_IMAGE` 行。
- `wait_healthy` 必须超时上限 + 容器退出即 dump 日志（fail-fast，不傻等）。
- 部署失败自动回滚：先记上一镜像 ref，健康门控失败按 tag 重起旧版本，无候选明说人工介入。
- 网络删除三步（disconnect → 重试 rm → 失败 die），禁静默吞。
- `--build-only` 路径不建网络（裸网络无 label 会毒化 compose up）。
- 异构架构出包必须 `buildx --platform`，多平台禁 `--load`，必须 `--push`。

### 冒烟

```bash
for f in <项目根>/deploy/*.sh <项目根>/deploy/scripts/*.sh; do bash -n "$f" || exit 1; done
```
