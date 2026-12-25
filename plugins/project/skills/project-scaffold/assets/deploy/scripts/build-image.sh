#!/usr/bin/env bash
# build-image.sh —— 用 buildx 构建指定 CPU 架构的应用镜像（arm64 本机 ↔ amd64 服务器）。
# 用法：
#   ./build-image.sh                       # 默认构建宿主架构，--load 进本地 docker images
#   ./build-image.sh linux/amd64           # 给 amd64 服务器产镜像
#   ./build-image.sh linux/arm64,linux/amd64 --push   # 多架构必须 --push
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC1091
source deploy-common.sh
load_env

APP_IMAGE="${APP_IMAGE:-${APP_NAME}:${APP_IMAGE_TAG:-latest}}"
HOST_PLATFORM="linux/$(uname -m | sed 's/x86_64/amd64/; s/aarch64/arm64/')"
PLATFORMS="${1:-${APP_PLATFORMS:-${HOST_PLATFORM}}}"
[[ "${PLATFORMS}" == --* ]] && PLATFORMS="${APP_PLATFORMS:-${HOST_PLATFORM}}"

OUTPUT_MODE="--load"
for arg in "$@"; do [[ "${arg}" == "--push" ]] && OUTPUT_MODE="--push"; done
if [[ "${OUTPUT_MODE}" == "--load" && "${PLATFORMS}" == *","* ]]; then
    echo "错误：多架构（${PLATFORMS}）不支持 --load，请加 --push 推送到远端仓库" >&2
    exit 1
fi

# 单架构源无 manifest list：基础镜像按目标平台显式选型
RUNTIME_TARGET="{{runtime_image}}"
if [[ "${PLATFORMS}" == *arm64* && "${PLATFORMS}" != *amd64* ]]; then
    RUNTIME_TARGET="{{runtime_image_arm64}}"
fi

VERSION="$(grep -m1 -oE '<version>[^<]+</version>' "${REPO_ROOT}/${BACKEND_DIR}/pom.xml" 2>/dev/null \
    | sed -E 's|</?version>||g' | tr -d '[:space:]' || true)"
SHA="$(git -C "${REPO_ROOT}" rev-parse --short HEAD 2>/dev/null || echo "")"
[[ -n "$(git -C "${REPO_ROOT}" status --porcelain 2>/dev/null || true)" ]] && SHA="${SHA}-dirty"

TAG_ARGS=(--tag "${APP_IMAGE}")
if [[ -n "${VERSION}" && -n "${SHA}" ]]; then
    TAG_ARGS+=(--tag "${APP_NAME}:${VERSION}-${SHA}")
fi

echo "==> 目标镜像: ${APP_IMAGE}  架构: ${PLATFORMS}  输出: ${OUTPUT_MODE}"
docker buildx build \
    --platform "${PLATFORMS}" \
    --build-arg RUNTIME_IMAGE="${RUNTIME_TARGET}" \
    "${TAG_ARGS[@]}" \
    "${OUTPUT_MODE}" \
    -f "${DEPLOY_DIR}/Dockerfile" \
    "${REPO_ROOT}"