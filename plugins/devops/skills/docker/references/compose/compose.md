# docker compose 编排规范

> 触发条件：写/改 compose 文件，或 review（服务起不来、depends_on 不生效、容器互访不通、Exit 255、healthcheck 怎么写同查此文件）。

> infra/app 双文件模板位置、变量与守卫形态见 [`compose-templates.md`](compose-templates.md)（项目没有等价 compose 时按模板渲染）；镜像版本与源见 [`../docker-images.md`](../docker-images.md)，Java Dockerfile 见 [`../java/dockerfile.md`](../java/dockerfile.md)，前端见 [`../nginx/deploy.md`](../nginx/deploy.md)。

> 同族同构约定：中间件一份（低频）、业务一份（高频）两个文件、同一个 project name。本地构建镜像 `pull_policy: never`，所有 service 带 healthcheck + mem_limit/memswap_limit 成对相等。

## 文件组织与网络

- 按变更频率分层拆文件：中间件一份（低频，`docker-compose-infra.yml`）、业务服务一份（高频重建，`docker-compose-app.yml`）、前端一份或并入业务。理由：日常部署只 up 业务层，不重启中间件（MQ 冷启 40s+），也不冒动数据库卷的风险。
- `name:` 固定 project name，且 = 网络名：`name: myproject` + 网络 `myproject`。漏配时 project name 取目录名，目录挪位置/改名 → volume/network 前缀全变 → 容器「找不到原来的网络/卷」，数据看似丢了。
- 跨 compose 依赖不用 depends_on（不同 compose 项目互不可见）：infra compose 建网络（bridge），app compose `networks: {myproject: {external: true}}` 引用。就绪顺序由部署脚本健康门控保证（先 up infra 等 healthy 再 up app，失败自动回滚）。同 compose 内才用 `depends_on: {svc: {condition: service_healthy}}`。
- 服务发现用 networks aliases：每个服务 `networks: [myproject]` + 关键服务显式 `aliases: [postgres]`。容器互访一律写服务名/别名（`jdbc:postgresql://postgres:5432/...`），禁写 localhost（容器内 localhost 是自己）。
- container_name 固定：脚本要按名字 inspect/logs/精确删容器，固定名是脚本化前提。`restart: unless-stopped` 全覆盖（手动停的不拉起，其余拉起）。
- 本地构建的业务镜像：`image: my-service:latest` + `pull_policy: never`（豁免边界与版本纪律见 [`../docker-images.md`](../docker-images.md)『版本纪律』节）。

## 资源配额（红线最多的一节）

- `memswap_limit` 必须与 `mem_limit` 相等：单配 mem_limit 时容器吃紧仍可吃宿主（Docker Desktop VM）swap，表现为莫名 Exit 255/性能骤降，极难排查。相等 = 禁 swap，超限直接 OOM killed，现象明确。
  - 排查口诀：`Exit=137 + OOMKilled=true` 是真 OOM（升 mem_limit 或降 -Xmx）。`Exit=255 + OOMKilled=false` 多是 Desktop VM 内存压力。
- JVM 容器给足余量：容器 limit 明显大于 `-Xmx`（堆 + Metaspace + 线程栈 + 直接内存，堆 3g 时容器 ≥6g）。Redis `--maxmemory` 必须小于 mem_limit（JVM/redis 自身开销之外还要留）。
- 配额全部走 `${VAR:-默认}` 变量化（`mem_limit: ${SERVER_MEM_LIMIT:-2g}`），高低配机器同文件两档。.env.example 注释里写清每个数字的来历与低配覆盖段。

## healthcheck 与依赖顺序（各中间件写法真相源）

- 每个 service 都配 healthcheck，脚本 wait_healthy 和 service_healthy 读的都是容器级探活。各中间件写法：
  - postgres：`pg_isready -U <user> -d <db>`
  - redis：`redis-cli ping`
  - rocketmq：`bash -c "exec 3<>/dev/tcp/127.0.0.1/9876 && exec 3>&-"`。镜像 ubuntu 有 bash 无 nc/curl，且 /bin/sh 是 dash 不支持 /dev/tcp，必须 bash -c
  - Java：`wget -q -O /dev/null http://127.0.0.1:8080/actuator/health || exit 1`（镜像内 wget/curl 可用性见 [`../java/dockerfile.md`](../java/dockerfile.md)『Java 镜像规范』节）。前端 nginx：`wget -q -O /dev/null http://127.0.0.1/`
- 参数给足：`interval 5-10s / timeout 3-5s / start_period 给足冷启动（Spring 40-60s）/ retries 5-12`。start_period 太短 → 冷启动期间被判死 → 反复重启。
- 同 compose 内依赖：`depends_on: {上游: {condition: service_healthy}}`。broker 类「端口通 ≠ 就绪」的，再加一条 exec 验证（如 `docker exec <broker> sh mqadmin clusterList -n namesrv:9876` 验证注册）或脚本侧兜底。

## 变量与配置注入

- 架构敏感镜像变量：守卫优先，兜底禁裸 tag（架构语义与事故背景见 [`../docker-images.md`](../docker-images.md)『镜像源与架构』节）。
  - 有部署入口脚本（默认形态）→ 架构敏感镜像行 `${MYSQL_IMAGE:?架构敏感变量未由部署脚本注入——直接 compose up 禁止，走 ./deploy/scripts/deploy.sh up}` 强制守卫。报错文案指路入口脚本，镜像值由脚本 `uname -m` 解析后 export 注入，`.env` 禁配 `*_IMAGE` 行。
  - 项目暂无入口脚本的过渡态 → `${POSTGRES_IMAGE:-swr.cn-north-4.myhuaweicloud.com/ddn-k8s/docker.io/postgres:18-alpine-linuxarm64}` 兜底可用，但兜底值必须带完整架构后缀全称并注释标明。
  - 敏感项 `${JWT_SECRET:?必须显式提供}`：缺失直接失败，禁静默用弱默认（本地脚本可兜底随机生成 + WARN）。
- env_file 与 environment 的关系：`env_file` 批量灌（引用各子仓自己的 `.env`，凭据跟仓走不进 compose），`environment:` 显式覆盖本地指向（postgres/redis 容器名等）。environment 优先级高，`.env` 里的远程 DB 值被有意压掉。
- `pwd` 语义：compose 的相对路径基于 compose 文件所在目录（不是执行目录），跨目录引用子仓 `.env` 用 `../../<svc>/.env`。
- 数据双模式：默认保数据（命名卷不删）。重置 = 专门脚本删指定卷 + 重建（明确列出删哪些卷，MQ 卷/上传卷按需保留，禁一把梭 `down -v` 删全部）。

## 卷与初始化

- 持久化用命名卷（`pgdata:/var/lib/postgresql/data`）。配置文件挂载用 `:ro` 只读 + 版本无关稳定路径（如 broker.conf 挂到镜像约定路径，升级镜像不改挂载点）。
- init SQL：挂 `/docker-entrypoint-initdb.d/`，仅首启空卷时执行，重启/已有数据不执行。schema 演进走应用迁移工具（Flyway），init 只放建库语句。
- 挂载点属主：应用以非 root UID 跑时，Dockerfile 预建目录 + chown（见 [`../java/dockerfile.md`](../java/dockerfile.md)『Java 镜像规范』节）。镜像没条件改时的兜底是 compose 显式 `user: root`（rocketmq 场景：官方镜像以非 root rocketmq 用户跑，但命名卷归 root，写 store 全失败 crash-loop）。postgres/redis 镜像自 chown 不用提权，只对确认需要的镜像提权。

## 红线

- 禁漏配 `name:`（project name 漂移 = 网络/卷前缀漂移，容器失联数据「丢失」）。
- 禁跨 compose 项目用 depends_on（互不可见），用 external network + 部署脚本健康门控。
- 禁容器互访写 localhost（容器内 localhost 是自己），用服务名/别名。
- 禁 mem_limit 单配不配 memswap_limit（吃 swap → 莫名 Exit 255），两者必须相等。
- 禁 rocketmq 类镜像漏 `user: root`（非 root 用户写 root 属主卷 → crash-loop），也禁无差别全量提权。
- 禁 healthcheck 用 nc/curl 探 rocketmq（镜像没有）。/dev/tcp 探活必须 `bash -c`（dash 不支持）。
- 禁敏感项 `${VAR:-弱默认}` 静默兜底，用 `${VAR:?msg}` 强制显式。
- 禁架构敏感镜像变量兜底裸 tag（无架构后缀的 plain tag = 拉错架构走 QEMU 静默降级，见 [`../docker-images.md`](../docker-images.md)『源的架构语义』节）。有部署入口脚本时禁 `${VAR:-}` 兜底（必须 `${VAR:?}` 守卫）、禁 `.env` 配 `*_IMAGE` 行。
- 禁 init SQL 里放 schema 演进（只放建库，演进走 Flyway 等应用迁移，且 init 仅首启空卷执行）。
- 禁重置数据一把梭 `down -v` 删全部卷，用明确列出卷清单的重置脚本（MQ/上传卷按需保留）。
