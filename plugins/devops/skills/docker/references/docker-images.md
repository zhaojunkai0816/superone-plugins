# 基础/中间件镜像选型与版本纪律

> 触发条件：选基础/中间件镜像、镜像拉不动、arm64/Apple Silicon、版本 pin 纪律。清单型 reference，无模板。

> 镜像源一节是 nexusops 团队网络环境的惯例（国内直连 Docker Hub 不稳）。其他网络环境直接用官方源，规则不变、只换前缀，按项目现状（Grep 现有 Dockerfile/compose 的 FROM/image 行）沿用既有源，不强行换源。

> 配套：Java Dockerfile 见 [`java/dockerfile.md`](java/dockerfile.md)，前端部署见 [`nginx/deploy.md`](nginx/deploy.md)，compose 编排见 [`compose/compose.md`](compose/compose.md)。

## 基础镜像清单

| 用途 | 镜像 | 关键差异 |
| --- | --- | --- |
| Java 生产 | `eclipse-temurin:25-jre-alpine` | alpine 系，建用户用 BusyBox 语法 `addgroup -S` / `adduser -S` |
| Java dev（本机 dogfood） | `eclipse-temurin:25-jre` | ubuntu 系（部分镜像源的 arm64 变体已由 alpine 换 ubuntu），建用户须用 shadow 语法 `groupadd -r` / `useradd -r`，照抄 alpine 语法直接报错 |
| 前端 builder | `node:24-alpine` | 多阶段构建的编译阶段，产物 dist 由下一阶段 COPY。pnpm 经 `npm install -g pnpm@12` 装 |
| 前端托管 | `nginx:stable-alpine`（镜像源实测可用 tag） | 用 stable 不用 mainline/latest，托管静态资源 + 反代 |

选型判据：运行时镜像选 jre 不选 jdk（不编译只要跑，体积差一倍），builder 阶段才用全量工具链。同服务多环境（生产 amd64 / 本机 arm64）的架构差异处理两形态二选一：

- 单文件 `ARG <基础镜像变量>` + compose `build.args`/构建脚本注入（跨架构出包必需，见『应用镜像交叉构建』节）。
- 多文件变体（`Dockerfile` / `Dockerfile.dev.arm64` / `Dockerfile.dev.amd64`），文件头注释放对照表，部署脚本按架构选文件。

写死某一架构的 FROM 全称作唯一 Dockerfile 是双架构事故形态，换机即错。

## 中间件镜像清单（本地 compose 常用）

| 中间件 | 镜像 |
| --- | --- |
| PostgreSQL | `postgres:18-alpine` |
| MySQL | `mysql:8.4`（LTS；本地若只有 8.0 全称按「本地已有镜像优先」沿用，新项目基线用 8.4；init 仅建库，字符集 utf8mb4） |
| Redis | `redis:8-alpine` |
| RocketMQ | `apache/rocketmq:5.3.3`（基于 ubuntu：有 bash 无 nc/curl，探活写法见 [`compose/compose.md`](compose/compose.md)『healthcheck 与依赖顺序』节。默认以非 root 用户 rocketmq 跑，卷属主处理见同文件『卷与初始化』节） |
| RocketMQ 控制台 | `apacherocketmq/rocketmq-dashboard:latest`（无版本化 tag 的看板工具，唯一 latest 豁免） |

## 镜像源与架构

### 1. 源前缀（网络事实）

- 国内拉不动官方源 → ddn-k8s 代理前缀：`swr.cn-north-4.myhuaweicloud.com/ddn-k8s/docker.io/<官方路径>:<tag>`（华为云 SWR 对 Docker Hub 官方镜像的转发缓存）。
  - 源前缀收敛为一个 `REGISTRY` 变量（`.env` 配，部署脚本 `${REGISTRY:-<默认前缀>}` 取用）。
  - 禁在任何 FROM/image 行写 `docker.io` / Docker Hub 官方短名（如 `FROM eclipse-temurin:25-jre`）。裸官方名 = 直连 Hub = 国内拉不动或龟速，这是生成物不可用的头号原因。
- 注意转发缓存是单架构源（无 manifest list，见下），官方源的「多架构自动选型」在它身上不成立。

### 2. 源的架构语义（双架构第一课）

- 多架构源（官方 Docker Hub）：manifest list 一个 tag 带多架构，Docker 按宿主自动选型，tag 本身不定架构。
- 单架构源（ddn-k8s 转发缓存）：没有 manifest list，架构体现在 tag 后缀。arm64 → `<tag>-linuxarm64`，amd64 → 无后缀原 tag（如 `mysql:8.4` amd64 / `mysql:8.4-linuxarm64` arm64）。Docker 无法自动选型，tag 写错架构就拉错。
- 验证：`docker image inspect <image> --format '{{.Architecture}}'`，任何「镜像架构对不对」的判断都跑这条，不猜。
- QEMU 静默降级（最毒的坑）：架构不符时 Docker 只打一行 `platform does not match` 警告，然后默默用 QEMU 模拟跑。表现是「容器能起但巨慢/偶发崩溃/内存行为怪异」，极难排查。看到这行警告必须停，不是能跑就算对。

### 3. 架构敏感镜像变量纪律

事故防线：落地形态为 `${VAR:?}` 守卫 + 脚本注入。架构敏感镜像变量（RUNTIME/BUILDER/NGINX/MYSQL/REDIS/MINIO 等一切带架构后缀语义的 `*_IMAGE`）不经人手，由部署入口脚本按 `uname -m` 解析后 export 注入 compose（环境变量优先级高于 `.env`，不用改文件）。配套三件套缺一不可：

- compose 侧 `${VAR:?}` 守卫：架构敏感镜像行写 `image: ${MYSQL_IMAGE:?架构敏感镜像变量未由部署脚本注入——直接 docker compose up 禁止，请走 ./deploy/scripts/deploy.sh up}`。
  - 守卫报错文案必须指路修复方式（走哪个入口脚本）。
  - 直连 compose 拿不到注入值 → 显式拒启，把「拉错架构走 QEMU」的静默事故变成显式启动失败。
- `.env`/`.env.example` 禁配架构敏感 `*_IMAGE` 行：手填无后缀 plain tag 是事故根源（绕过脚本直连时必拉错架构）。`.env` 只放端口/口令/`REGISTRY` 前缀/非架构变量。
- 脚本侧归一化解析：`uname -m` 归一化（`aarch64→arm64`、`x86_64→amd64`）→ 按源的架构规则拼后缀 → `with_arch` 幂等处理（先剥旧后缀再拼新）。

过渡豁免：项目还没有部署入口脚本、纯 compose 裸跑时，`${VAR:-<国内源带后缀全称>}` 兜底可用（默认值必须带完整架构后缀、注释标明架构），但属待补形态，补入口脚本后改成守卫。兜底裸 tag（无后缀）任何场景都禁。

### 4. 本地已有镜像优先（防现场拉取）

新项目选镜像先跑 `docker images` 查本机已拉清单，命中满足版本纪律的镜像（同用途、pin 版本相同或兼容）直接引用其完整 `repository:tag` 全称（保留原源前缀，不重打 tag），零拉取秒起。未命中再按上面清单 + `REGISTRY` 前缀拉。本机已拉清单是环境事实，优先级高于清单默认 tag。

### 5. 应用镜像交叉构建（buildx）

`docker build` 默认只产出宿主架构，Apple Silicon 上打的 arm64 镜像无法在 amd64 服务器跑，反之亦然。给另一架构出包必须 `docker buildx build --platform linux/amd64`（或 `linux/arm64,linux/amd64` 双架构）。多平台 manifest 无法 `--load` 进本地 Image Store，必须 `--push` 推远端仓库再由服务器 pull。

交叉构建脚本须参数化 `--platform` 并带身份 tag。Dockerfile 侧配合「基础镜像 ARG 注入」（见上文选型判据与 java/nginx 模板）。

中间件官方多架构镜像 `docker pull` 自动选型，不需本条处理，本条只管本地构建的应用镜像。

## 版本纪律

- 基础/中间件镜像 pin 具体版本 tag，禁 `:latest`。
  - latest 指向随时间漂移，同 Dockerfile 两次构建产物不可复现，问题无法归因。
  - dashboard 这类无版本化 tag 的看板工具是唯一例外（不承载状态，漂移可接受）。
- 禁 `@sha256:<digest>` 锁定：ddn-k8s 是转发缓存、滚动淘汰旧 digest，锁 digest 会在 BuildKit 报 `unexpected media type`。要可复现就 pin 版本 tag，不要锁 digest。
- 本地构建的业务镜像 `name:latest` + `pull_policy: never` 合法：镜像不进 registry，latest 指本地最新一次构建，`pull_policy: never` 防 compose 误去 remote 拉。
  - 这层豁免只对 compose 的 `image:` 生效，Dockerfile 的 `FROM :latest` 仍然禁。
- 架构切换 = down + rebuild：业务镜像名不带架构后缀（arm64/amd64 同名），切架构必须删容器重建，不能混用旧镜像。

## 检查清单

- [ ] 基础/中间件镜像全部 pin 具体版本 tag（`:latest` 仅限 dashboard 类无版本化 tag 的工具）
- [ ] 无 `@sha256:` digest 锁定
- [ ] 无 Docker Hub 官方裸名 FROM/image 行（全部经 `REGISTRY` 前缀）
- [ ] 架构敏感镜像变量：compose 侧 `${VAR:?}` 守卫（报错文案指路入口脚本）+ 部署脚本 `uname -m` 注入 + `.env` 无 `*_IMAGE` 行
- [ ] 无入口脚本的过渡态兜底值带完整架构后缀
- [ ] 本机为 arm64 时确认镜像带 `-linuxarm64` 后缀（或该 tag 官方多架构可直接用）
- [ ] 存疑跑 `docker image inspect --format '{{.Architecture}}'` 验证
- [ ] 给异构架构出包走 `docker buildx --platform`（多平台 `--push` 不 `--load`），应用 Dockerfile 基础镜像 ARG 注入
- [ ] Dockerfile 无 `# syntax=` 指令（去 Docker Hub 拉 BuildKit frontend，国内超时）
- [ ] 新项目脚手架已先查 `docker images` 本地清单（命中即用全称零拉取）
- [ ] 项目沿用既有镜像源（Grep 现有 FROM/image 行确认），不擅自混用两个源
