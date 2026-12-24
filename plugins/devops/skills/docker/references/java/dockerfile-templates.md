# Java Dockerfile 模板索引

> 覆盖生产 + dev arm64 + .dockerignore 三份模板。触发条件：项目没有等价 Dockerfile（Grep `Dockerfile*` 无命中）时使用。模板在 `nexusops-template-library` 仓；编写规范与红线见 [`dockerfile.md`](dockerfile.md)，镜像源与 tag 见 [`../docker-images.md`](../docker-images.md)。

## 模板位置与渲染

| 条目 | 文件 | 落点 |
| --- | --- | --- |
| `docker-java` | `Dockerfile`（生产）、`Dockerfile.dev.arm64`（dev） | `deploy/` |
| `dockerignore` | `.dockerignore`（构建根） | 项目根 |

## 变量

| 变量 | 含义 | 默认 |
| --- | --- | --- |
| `java_major` | JDK 主版本 | 25 |
| `app_name` | 镜像名 / 服务名 | `project_name` |
| `jar_path` | 宿主构建产物相对项目根的路径 | `<project>-backend/<module>-web/target/app.jar` |
| `http_port` | 容器端口 / 健康检查端口 | 8080 |
| `runtime_image` | 生产基础镜像（含 registry） | 华为云 SWR temurin |
| `runtime_image_arm64` | dev arm64 基础镜像 | SWR temurin `-linuxarm64` |

## 必须保持不变的口径（改模板前先读 `dockerfile.md`）

- 单阶段 + 宿主构建只 COPY：镜像内不跑 Maven。`.dockerignore` 必须保留 `jar_path`。
- 禁 `# syntax=` 指令：国内网络拉 BuildKit frontend 易超时。
- 非 root：固定 UID/GID 1001。alpine 用 BusyBox 语法，arm64/ubuntu 变体用 shadow 语法（`groupadd/useradd`）。
- 挂载点预建并 chown：命名卷首挂继承属主，非 root 才能写。
- `ENTRYPOINT` exec 形式：java 是 PID 1，直收 SIGTERM。
- 生产 JVM 参数硬编码，dev 走 `JAVA_OPTS`：空串会冲掉镜像内默认值，部署脚本必须兜底非空。
- 基础镜像用 `ARG RUNTIME_IMAGE` 注入：跨架构构建（`buildx --platform`）时由脚本显式传入目标架构 tag。

## 冒烟

```bash
bash <template-library>/scripts/dockerfile-check.sh <项目根>/deploy/Dockerfile <项目根>
```

包装脚本把单架构镜像源在异构宿主上的 `InvalidBaseImagePlatform` 警告视为通过，其余 ERROR/警告仍非零退出。真实构建另由 `deploy/scripts/build-<app>.sh` 驱动。
