# compose 模板索引（infra + app 双文件）

> 触发条件：项目没有等价 compose（Grep `*compose*.yml` 无命中）时使用。模板在 `nexusops-template-library`；编排规范与红线见 [`compose.md`](compose.md)，镜像版本与源见 [`../docker-images.md`](../docker-images.md)。

## 模板位置与渲染

| 条目 | 文件 | 落点 |
| --- | --- | --- |
| `compose` | `docker-compose-infra.yml`（PG/Redis/可选 MQ）、`docker-compose-app.yml`（业务 + 可选前端） | `deploy/compose/` |

## 变量

| 变量 | 用途 |
| --- | --- |
| `project_name` | compose `name` / 网络名 / 容器名前缀 |
| `db_name` | `POSTGRES_DB` 与 app `DB_NAME` |
| `app_name` | 业务 service / 容器名 / 镜像名 |
| `http_port` / `web_port` | app / 前端端口 |

## 必须保持不变的口径（改模板前先读 `compose.md`）

- 两文件同一个 `name`（= 网络名）。infra 建网络，app 用 `external: true` 引用。
- 所有 service 带 healthcheck，且 `mem_limit` 与 `memswap_limit` 成对相等（等于禁 swap）。
- 架构敏感镜像行一律 `${VAR:?}` 守卫：值由 `deploy/scripts/deploy-common.sh` 的 `resolve_images` 注入。直连 `docker compose up` 必须显式拒启并指路入口脚本。
- `.env` 禁配架构敏感 `*_IMAGE` 行，只放端口/口令/开关。
- 容器互访用服务别名（`postgres` / `redis` / `namesrv`），禁 `localhost`。
- MQ 用 profile `mq`、前端用 profile `web`：不启用时不占资源。就绪顺序由部署脚本健康门控保证，app 不 `depends_on` 中间件。
- 命名卷持久化。`sql/init-db.sql` 只放首启基础对象，业务 schema 走应用迁移。

## 冒烟

```bash
env POSTGRES_IMAGE=postgres:18-alpine REDIS_IMAGE=redis:8-alpine \
    MQ_IMAGE=apache/rocketmq:5.3.2 POSTGRES_PASSWORD=smoke \
    docker compose -f <项目根>/deploy/compose/docker-compose-infra.yml config -q
env POSTGRES_PASSWORD=smoke \
    docker compose -f <项目根>/deploy/compose/docker-compose-app.yml config -q
```
