# Go Dockerfile 规范与模板

> 新项目容器化、改造 Go 镜像、排查镜像过大/架构不对/收不到 SIGTERM 时读。通用红线（镜像源/版本/非 root/SIGTERM/compose 纪律）见 `devops:docker` 正文，本文件只给 Go 专属写法。

## Go 镜像要点

- 多阶段构建：构建阶段用 `golang` 镜像，运行阶段只放二进制（distroless / scratch / 精简 debian）。
- 静态二进制：`CGO_ENABLED=0`（除非确实依赖 cgo），产物可跑在无 libc 的运行镜像。
- 可复现：`-trimpath` 去掉本机路径。版本用 `-ldflags -X main.version=$(VERSION)` 注入，不硬编码。
- 非 root：运行阶段 `USER 1001:1001`，不要用 root 跑服务。
- SIGTERM：`ENTRYPOINT ["/app/server"]` exec 形式，主进程直接收信号。不要 `sh -c` 不带 `exec`。
- 双架构：构建用 `ARG TARGETOS TARGETARCH` + `GOOS/GOARCH`。镜像变量带架构后缀全称，部署脚本注入（见 `devops:docker` 双架构红线）。
- 镜像源：FROM 行用 `${REGISTRY}` 前缀，禁 Docker Hub 裸名。pin 具体版本，禁 `latest`。

## 模板（distroless）

```dockerfile
# syntax 指令禁用：国内拉 BuildKit frontend 会超时
ARG REGISTRY=docker.io
ARG DISTROLESS_REGISTRY=gcr.io

FROM ${REGISTRY}/golang:1.26 AS builder

WORKDIR /src

# 先拷依赖清单，利用层缓存
COPY go.mod go.sum ./
RUN go mod download

COPY . .

ARG VERSION=dev
ARG COMMIT=unknown
ARG TARGETOS
ARG TARGETARCH

RUN CGO_ENABLED=0 GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64} \
    go build -trimpath \
    -ldflags "-s -w -X main.version=${VERSION} -X main.commit=${COMMIT}" \
    -o /out/server ./cmd/server

FROM ${DISTROLESS_REGISTRY}/distroless/static-debian12:nonroot

WORKDIR /app
COPY --from=builder /out/server /app/server

USER 1001:1001
EXPOSE 8080
ENTRYPOINT ["/app/server"]
```

说明：

- distroless 在 `gcr.io`，不在 Docker Hub：团队镜像源若只代理 Docker Hub，用下一节 scratch 模板或换 `${REGISTRY}/debian:bookworm-slim` 运行阶段。`DISTROLESS_REGISTRY` 单独配置，不并入 `REGISTRY`。
- `distroless/static` 自带 CA 证书与 tzdata。需要 shell 调试时临时换 `debian:bookworm-slim`，不要长期保留调试工具。
- `nonroot` tag 默认 UID 65532。团队统一 1001 时显式 `USER 1001:1001`（数值 UID 无需 passwd 条目）。
- 应用若需写文件，提前建目录并 `chown 1001:1001`。运行镜像只读根文件系统时用挂载卷。

## 模板（scratch，极致小镜像）

```dockerfile
ARG REGISTRY=docker.io

FROM ${REGISTRY}/golang:1.26 AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64} \
    go build -trimpath -tags netgo -ldflags "-s -w" -o /out/server ./cmd/server

FROM scratch
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=builder /out/server /server
USER 1001:1001
EXPOSE 8080
ENTRYPOINT ["/server"]
```

scratch 没有 `/etc/passwd`、tzdata、shell：需要时区文件或 shell 时改用 distroless/debian。

## 健康检查

distroless/scratch 没有 `curl`/`wget`，不能用 shell 版 healthcheck：

- 应用提供 `server health` 子命令或本地 `/healthz`，由 compose / K8s 探针调用。
- compose 的 `healthcheck` 若必须容器内执行，用二进制自身：

```yaml
healthcheck:
  test: ["CMD", "/app/server", "health"]
  interval: 10s
  timeout: 3s
  retries: 3
```

## .dockerignore

```text
.git
.github
**/*_test.go
testdata
bin/
dist/
coverage.out
*.md
```

保留构建需要的文件，排除测试与文档，减少上下文与层缓存失效。

## 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 镜像几百 MB | 运行阶段用了 golang 镜像 | 多阶段 + distroless/scratch |
| `exec format error` | 架构不对 | `TARGETOS/TARGETARCH` 构建，镜像变量带架构后缀 |
| 收不到 SIGTERM | `sh -c` 未 `exec` | exec 形式 ENTRYPOINT |
| 时区错 | 运行镜像无 tzdata | 用 distroless/debian 或拷 tzdata |
| `x509: certificate signed by unknown authority` | 缺 CA 证书 | distroless/static 自带，scratch 需拷 ca-certificates |
| 二进制跑不起来 | 依赖 cgo/动态库 | 静态编译或换带 libc 的运行镜像 |
| 构建层不复用 | 先 COPY 全部再 download | 先 COPY go.mod/go.sum |
