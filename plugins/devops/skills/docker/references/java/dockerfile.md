# Java Dockerfile 编写规范

> 触发条件：写/改 Java 服务的 Dockerfile，或 review 已有 Dockerfile（镜像太大、容器收不到 stop 信号、优雅停机失效、时区不对、容器内写文件权限拒绝、JVM 参数怎么配同查此文件）。

> 生产/dev 模板位置、渲染变量与不变口径见 [`dockerfile-templates.md`](dockerfile-templates.md)（项目没有等价 Dockerfile 时按模板渲染）；镜像与版本 tag 见 [`../docker-images.md`](../docker-images.md)，容器编排与资源配额见 [`../compose/compose.md`](../compose/compose.md)。

> 同族同构约定：基础镜像架构差异两形态二选一，单文件 `ARG RUNTIME_IMAGE=<国内源全称>` + compose `build.args`/构建脚本按目标架构注入（跨架构出包/换机共用唯一 Dockerfile 的推荐形态），或多文件变体（`Dockerfile` 生产 amd64 / `Dockerfile.dev.arm64` / `Dockerfile.dev.amd64` 本机固定机型）。文件头注释放「生产 vs dev」差异对照表。禁写死单一架构 FROM 全称作唯一 Dockerfile。

## 构建产物模式：宿主构建 + 镜像只 COPY

Java 镜像固定走宿主构建模式：宿主 `mvn package` 产出 app.jar，Dockerfile 只 `COPY` 产物、不在镜像内编译，构建快、上下文小、镜像层薄。代价是依赖宿主工具链版本一致（CI 里由流水线统一构建）。前端的多阶段镜像内构建模式见 [`../nginx/deploy.md`](../nginx/deploy.md)『进镜像两种模式』节。

配套红线：`.dockerignore` 与模式配套，排除源码与构建中间物加速上下文传输，但必须保留 `target/app.jar`（漏保留产物 → build 直接失败）。排除清单随模板库 `dockerignore` 条目交付。

## Java 镜像规范

- 非 root 固定 UID/GID 1001：建 `app` 用户 + 末尾 `USER app`。UID 固定（不随机）是为了挂载卷属主可预期。
  - 基础镜像决定语法：alpine 用 `addgroup -S -g 1001 app && adduser -S -u 1001 -G app app`。
  - ubuntu 系（dev 版 temurin 25-jre）用 `groupadd -r -g 1001 app && useradd -r -u 1001 -g app -d /app -s /usr/sbin/nologin app`，照抄错语法构建直接失败。
- 挂载点必须 Dockerfile 预建 + chown：`RUN mkdir -p /var/log/nexusops /tmp/dumps /app/uploads && chown -R app:app ...`。不预建的后果：容器以 app 跑、命名卷首挂到不存在目录时 Docker 以 root 建空目录 → app 无写权限 → 上传/日志静默失败（返错码才暴露，极难排查）。
- 时区：`ENV TZ=Asia/Shanghai` + `RUN ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone`。日志时间戳与 DB 时区对齐全靠它，漏配日志时间差 8 小时。
- EXPOSE + HEALTHCHECK：`HEALTHCHECK --interval=30s --timeout=3s --start-period=40s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/actuator/health || exit 1`。`--start-period` 给足冷启动（Spring 大堆 40s 起，加 agent 的更长）。用 wget 不用 curl（temurin alpine 自带 wget 无 curl）。
- ENTRYPOINT 与 SIGTERM：需要变量展开时 `ENTRYPOINT ["sh", "-c", "exec java ... $JAVA_OPTS -jar app.jar"]`，exec 让 java 取代 sh 成为 PID 1，`docker stop` 的 SIGTERM 才能触发 Spring 优雅停机。缺 exec 等 10s 后被 SIGKILL 硬杀。不需要展开时直接 `ENTRYPOINT ["java", "-jar", "app.jar"]`。
- JVM 参数两档：生产版硬编码固定堆进 ENTRYPOINT（机器规格固定，参数不给人运行时改的口子）。dev 版用 `ENV JAVA_OPTS="..."` + ENTRYPOINT 展开 `$JAVA_OPTS`（本机配额不一，可整段覆盖）。配套约束见 [`../compose/compose.md`](../compose/compose.md)『资源配额』节（容器 limit 须明显大于 -Xmx）。
  - 同一 JVM 禁挂两个 agent：ENTRYPOINT 是替换不是叠加，挂 JaCoCo agent 时直接改写该 ENTRYPOINT 行，不是追加第二个 -javaagent。
- OCI LABEL：`ARG VERSION/VCS_REF/BUILD_DATE` 注入 `org.opencontainers.image.{version,revision,created,base.name}`，构建脚本传 build-arg（`git 短 commit` / `date -u +%Y-%m-%dT%H:%M:%SZ`），线上容器可溯源。
- 基础镜像经 ARG 注入（双架构关键）：`ARG RUNTIME_IMAGE=<国内源 amd64 全称>` 置顶 + `FROM ${RUNTIME_IMAGE}`，本机构建用默认值，跨架构出包/换机由构建方覆盖（compose `build.args` 或构建脚本 `--build-arg`，值按目标架构带 `-linuxarm64` 后缀，见 [`../docker-images.md`](../docker-images.md)『应用镜像交叉构建』节）。禁写死单一架构 FROM 全称作唯一 Dockerfile，arm64 机写 amd64 tag（或反之）直接拉错架构。
- 多模块 jar 路径：`COPY <module>-web/target/app.jar app.jar`（Maven finalName=app）。`.dockerignore` 保留该产物（见上文配套红线）。

## 红线与豁免

- 禁 FROM `:latest`（版本漂移不可复现）、禁 `@sha256:` digest 锁定（代理源淘汰旧 digest 直接构建失败）。豁免边界见 [`../docker-images.md`](../docker-images.md)『版本纪律』节。
- 禁 `# syntax=` 解析器指令：它去 Docker Hub 拉 BuildKit frontend，国内网络直接超时卡死构建。需要新特性就升级本机 Docker，不加指令。
- 禁 Docker Hub 官方裸名 FROM（`FROM eclipse-temurin:25-jre` 这类），直连 Hub 国内拉不动，一律走 `REGISTRY` 前缀全称（见 [`../docker-images.md`](../docker-images.md)『源前缀』节）。
- 禁 ENTRYPOINT shell 形式或 `sh -c` 缺 `exec`：SIGTERM 收不到，优雅停机全失效。
- 禁建用户语法与基础镜像家族错配（alpine `addgroup -S` / ubuntu `groupadd -r`，抄错构建直接失败）。构建期报 `addgroup: unknown option -S` / `unknown group app` 即此坑。
- 禁挂载点不预建 chown：命名卷首挂 root 属主，app 写不进，应用层报错极难归因（挂载目录写不进/上传失败先查这里，不是应用 bug）。
- 禁同一 JVM 挂两个 agent（ENTRYPOINT 是替换不是叠加）。挂 JaCoCo 时改写 ENTRYPOINT 行，不追加。
- 禁生产镜像 JVM 参数走可覆盖的 `ENV JAVA_OPTS`（生产固定规格硬编码，dev 走 JAVA_OPTS 可整段覆盖）。
- 禁 .dockerignore 排掉构建产物本身（`target/app.jar`），构建直接失败。
- 提醒级豁免：纯构建/初始化镜像可不配 HEALTHCHECK。个别镜像必须 root 属主卷时 `USER root` 合法（如 rocketmq，见 [`../compose/compose.md`](../compose/compose.md)『卷与初始化』节）。
