# devops 插件

本地 Docker 资产规范（单 skill，纯 CLI 形态，不注册常驻 MCP）。跨项目通用（规则真相源在本插件，不读项目本地 rules）。范围明确**不做生产 CI/CD**（Jenkinsfile/镜像仓库/SSH 远程发布），只覆盖本地 docker 部署与项目 Docker 资产。

## docker（镜像选型 / Dockerfile / compose 三合一）

SKILL.md 是路由表 + 红线速览 + 验证清单；references 按场景分子目录，规范与模板索引分文件，按任务加载：

- `docker-images.md`——基础/中间件镜像清单、镜像源、双架构纪律、版本纪律。清单型，无模板。
  - 镜像源：`REGISTRY` 前缀变量、禁 Docker Hub 裸名、单架构源 tag 后缀制。
  - 双架构纪律：架构敏感镜像变量 `${VAR:?}` 守卫 + 部署脚本注入、`.env` 禁配 `*_IMAGE`、QEMU 静默降级识别与 `docker image inspect` 验证、应用镜像 buildx 交叉构建多平台 `--push`。
  - 版本纪律：pin 版本禁 latest、禁 digest 锁定、本地业务镜像 latest+pull_policy never 合法。
- `java/`——`dockerfile.md` 与 `dockerfile-templates.md` 两份规范。
  - `dockerfile.md`：宿主构建只 COPY 模式、基础镜像 ARG 注入（双架构关键）、禁 `# syntax=` 指令、非 root UID 1001（alpine/ubuntu 语法坑）、挂载点预建 chown、TZ/HEALTHCHECK、ENTRYPOINT exec 收 SIGTERM、JVM 生产硬编码 dev 走 JAVA_OPTS、OCI LABEL。
  - `dockerfile-templates.md`：Java 生产/dev Dockerfile 模板位置、渲染变量与不变口径；全文在模板库 `docker-java` / `dockerignore` 条目。
- `nginx/`——`deploy.md` 与 `deploy-templates.md` 两份规范。
  - `deploy.md`：React 两种进镜像模式（多阶段/宿主构建，基础镜像 ARG 注入为共同前提）、子路径部署、nginx.conf 六条惯例：SPA try_files、剥前缀反代两种方式、resolver 127.0.0.11、underscores_in_headers、client_max_body_size、host-gateway、alpine+pnpm musl 原生绑定补装。
  - `deploy-templates.md`：前端 Dockerfile / nginx.conf 模板位置、渲染变量与不变口径；全文在模板库 `nginx-web` 条目。
- `compose/`——`compose.md` 与 `compose-templates.md` 两份规范。
  - `compose.md`：分层拆文件、固定 project name=网络名、跨 compose external network + 脚本门控、aliases 服务发现、资源配额红线（memswap=memlimit）、healthcheck 全覆盖（各中间件写法真相源，rocketmq bash /dev/tcp）、变量纪律（架构敏感镜像 `${VAR:?}` 守卫优先/兜底禁裸 tag vs 敏感项 `:?` 强制）、卷与 init SQL、rocketmq user root 坑。
  - `compose-templates.md`：infra/app 双文件模板位置、变量与守卫形态；全文在模板库 `compose` 条目。

## 维护约定

- 每个事实只在一处陈述（真相源），他处一句话指路：探活写法/卷属主在 compose.md，版本纪律与 latest 豁免在 images.md，架构分流实现在部署脚本。
- 语义类规范（镜像选型/编排分层）与机械可查红线都收在 skill 内，SKILL.md 速览、reference 详述两层。
- 镜像源（ddn-k8s 前缀）是团队网络环境惯例，docker-images.md 标注了「其他网络环境用官方源、规则不变」；跨项目通用。
- 版本/描述改动须同步 `plugin.json` 与根 `marketplace.json`（逐字一致）。
