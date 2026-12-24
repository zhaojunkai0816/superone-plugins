#!/usr/bin/env bash
# deploy-common.sh —— 部署公共库，被 deploy-*.sh / build-*.sh source，不直接执行。
# 本库不 set -euo pipefail（被 source 会串改调用方 shell）；入口脚本统一 set -euo pipefail。

# 颜色输出：TTY 检测降级（管道/重定向时输出空串，防日志文件进转义符）
if [[ -t 1 ]]; then
    C_RED=$'\033[31m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'
    C_CYAN=$'\033[36m'; C_RESET=$'\033[0m'
else
    C_RED=""; C_GREEN=""; C_YELLOW=""; C_CYAN=""; C_RESET=""
fi
log_info()  { echo "${C_GREEN}INFO:${C_RESET}  $*"; }
log_warn()  { echo "${C_YELLOW}[WARN]${C_RESET}  $*"; }
log_error() { echo "${C_RED}[ERROR]${C_RESET} $*"; }
log_step()  { echo ""; echo "${C_CYAN}========== $* ==========${C_RESET}"; }
die() { log_error "$*"; exit 1; }

# 路径自定位：任意 cwd 可跑
DEPLOY_COMMON_LOADED=1
SCRIPTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(cd "${SCRIPTS_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${DEPLOY_DIR}/.." && pwd)"
COMPOSE_INFRA="${DEPLOY_DIR}/compose/docker-compose-infra.yml"
COMPOSE_APP="${DEPLOY_DIR}/compose/docker-compose-app.yml"

# compose 命令探测：v2 插件优先，降级独立二进制，都没有 die
if docker compose version >/dev/null 2>&1; then
    COMPOSE=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
    COMPOSE=(docker-compose)
else
    die "未找到 docker compose / docker-compose"
fi

# 容器/卷清单集中声明（脚本按名精确操作的前提）
PROJECT_NAME="{{project_name}}"
APP_NAME="{{app_name}}"
BACKEND_DIR="${BACKEND_DIR:-{{backend_dir}}}"
JAR_FILE="${JAR_FILE:-{{jar_path}}}"
APP_CONTAINER="${PROJECT_NAME}-${APP_NAME}"
WEB_CONTAINER="${PROJECT_NAME}-web"
INFRA_HEALTH_CONTAINERS=( "${PROJECT_NAME}-postgres" "${PROJECT_NAME}-redis" )
APP_CONTAINERS=( "${APP_CONTAINER}" )
RESET_VOLUMES=( "${PROJECT_NAME}_pgdata" "${PROJECT_NAME}_redisdata" )
READY_TIMEOUT="${READY_TIMEOUT:-180}"

# 加载 deploy/.env（不存在从 example 复制）；导出给 compose/子进程。
# .env 禁配架构敏感 *_IMAGE 行——镜像行全部由 resolve_images 注入。
load_env() {
    if [[ ! -f "${DEPLOY_DIR}/.env" && -f "${DEPLOY_DIR}/.env.example" ]]; then
        cp "${DEPLOY_DIR}/.env.example" "${DEPLOY_DIR}/.env"
        log_warn "已从 .env.example 生成 ${DEPLOY_DIR}/.env，请按需修改凭据后重跑"
    fi
    if [[ -f "${DEPLOY_DIR}/.env" ]]; then
        set -a
        # shellcheck disable=SC1091
        . "${DEPLOY_DIR}/.env"
        set +a
    fi
    if [[ -z "${JAVA_OPTS:-}" ]]; then
        export JAVA_OPTS="-server -Xss256k -Xms1g -Xmx1g -XX:MetaspaceSize=256m"
    fi
}

detect_arch() {
    case "$(uname -m)" in
    arm64 | aarch64) echo "arm64" ;;
    x86_64 | amd64) echo "amd64" ;;
    *) echo "未知架构: $(uname -m)" >&2; exit 1 ;;
    esac
}

arch_suffix() {
    case "$1" in
    arm64) echo "-linuxarm64" ;;
    amd64) echo "" ;;
    *) echo "不支持的镜像架构: $1" >&2; exit 1 ;;
    esac
}

# 幂等：先剥已有后缀再拼当前架构的（重复执行/换架构都安全）
with_arch() {
    local base="$1" suffix="$2"
    base="${base%-linuxarm64}"
    printf '%s%s' "${base}" "${suffix}"
}

# 架构敏感镜像唯一注入点；compose 侧 ${VAR:?} 守卫配套。
resolve_images() {
    local suffix
    REGISTRY_DEFAULT="{{registry}}"
    REGISTRY="${REGISTRY:-${REGISTRY_DEFAULT}}"
    IMAGE_ARCH="${IMAGE_ARCH:-auto}"
    [[ "${IMAGE_ARCH}" == "auto" ]] && IMAGE_ARCH="$(detect_arch)"
    export IMAGE_ARCH REGISTRY
    suffix="$(arch_suffix "${IMAGE_ARCH}")"
    POSTGRES_IMAGE="$(with_arch "${POSTGRES_IMAGE:-postgres:18-alpine}" "${suffix}")"
    REDIS_IMAGE="$(with_arch "${REDIS_IMAGE:-redis:8-alpine}" "${suffix}")"
    MQ_IMAGE="$(with_arch "${MQ_IMAGE:-apache/rocketmq:5.3.2}" "${suffix}")"
    RUNTIME_IMAGE="$(with_arch "${RUNTIME_IMAGE:-${REGISTRY}/library/eclipse-temurin:{{java_major}}-jre-alpine}" "${suffix}")"
    NGINX_IMAGE="$(with_arch "${NGINX_IMAGE:-${REGISTRY}/library/nginx:stable-alpine}" "${suffix}")"
    export POSTGRES_IMAGE REDIS_IMAGE MQ_IMAGE RUNTIME_IMAGE NGINX_IMAGE
    log_info "目标镜像架构: ${IMAGE_ARCH}（$(uname -m)）→ PG=${POSTGRES_IMAGE} JRE=${RUNTIME_IMAGE}"
}

# infra 就绪 = 网络存在 + 关键容器全 healthy（app 部署的前置门控）
infra_ready() {
    docker network ls --format '{{.Name}}' | grep -qx "${PROJECT_NAME}" || return 1
    local c st
    for c in "${INFRA_HEALTH_CONTAINERS[@]}"; do
        st=$(docker inspect --format '{{.State.Health.Status}}' "${c}" 2>/dev/null || echo "")
        [[ "${st}" == "healthy" ]] || return 1
    done
    return 0
}

# 等待一组容器 healthy；容器退出即 dump 日志 die（fail-fast，不傻等满超时）。
wait_healthy() {
    local label="$1"; shift
    local -a containers=("$@")
    log_info "等待 ${label} 全部 healthy（最多 ${READY_TIMEOUT}s）..."
    local i=0 healthy_cnt=0 c st
    while [[ ${i} -lt ${READY_TIMEOUT} ]]; do
        for c in "${containers[@]}"; do
            if ! docker ps --format '{{.Names}}' | grep -qx "${c}"; then
                echo ""
                log_error "容器 ${c} 已退出，最近日志："
                docker logs --tail 30 "${c}" 2>&1 || true
                return 1
            fi
        done
        healthy_cnt=0
        for c in "${containers[@]}"; do
            st=$(docker inspect --format '{{.State.Health.Status}}' "${c}" 2>/dev/null || echo "")
            [[ "${st}" == "healthy" ]] && healthy_cnt=$((healthy_cnt + 1))
        done
        if [[ ${healthy_cnt} -eq ${#containers[@]} ]]; then
            log_info "✅ ${label} 就绪（耗时约 $((i + 1))s）"
            return 0
        fi
        printf "."; i=$((i + 1)); sleep 1
    done
    log_error "等待 ${label} 超时（${READY_TIMEOUT}s），逐容器日志尾部："
    for c in "${containers[@]}"; do
        docker logs --tail 20 "${c}" 2>&1 | tail -5 || true
    done
    return 1
}

# 网络删除三步：disconnect 全部挂载容器 → 重试 rm 3 次 → 仍失败 die。
remove_network() {
    local net="$1" attached net_removed=0 c
    attached=$(docker ps -a --filter "network=${net}" --format '{{.Names}}' 2>/dev/null || true)
    for c in ${attached}; do
        docker network disconnect -f "${net}" "${c}" >/dev/null 2>&1 || true
    done
    for _ in 1 2 3; do
        if docker network rm "${net}" >/dev/null 2>&1; then net_removed=1; break; fi
        sleep 1
    done
    [[ ${net_removed} -eq 1 ]] || die "网络 ${net} 删除失败，请手动排查：docker network inspect ${net}"
}

# reset：删指定卷重建（明确列出删哪些；禁一把梭 down -v 删全部）。
reset_db() {
    docker network ls --format '{{.Name}}' | grep -qx "${PROJECT_NAME}" || die "网络不存在，先跑 ./deploy/deploy.sh infra"
    docker rm -f "${PROJECT_NAME}-postgres" "${PROJECT_NAME}-redis" >/dev/null 2>&1 || true
    local v
    for v in "${RESET_VOLUMES[@]}"; do
        docker volume rm "${v}" >/dev/null 2>&1 || true
    done
    resolve_images
    "${COMPOSE[@]}" -f "${COMPOSE_INFRA}" up -d postgres redis
    wait_healthy "数据库" "${PROJECT_NAME}-postgres" "${PROJECT_NAME}-redis" || die "数据库重置失败"
    log_warn "业务服务 DB 连接已断，请跑：./deploy/deploy.sh app 重启业务"
}