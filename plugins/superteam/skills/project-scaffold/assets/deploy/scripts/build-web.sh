#!/usr/bin/env bash
# 前端镜像构建薄壳：宿主 pnpm build 产出 dist，镜像只 COPY。
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC1091
source deploy-common.sh
load_env

FRONTEND_DIR="${FRONTEND_DIR:-{{frontend_dir}}}"
command -v pnpm >/dev/null 2>&1 || die "缺少 pnpm（前端构建需要）"
[[ -f "${REPO_ROOT}/${FRONTEND_DIR}/package.json" ]] || die "前端目录不存在：${REPO_ROOT}/${FRONTEND_DIR}"

log_step "前端构建"
(
    cd "${REPO_ROOT}/${FRONTEND_DIR}"
    pnpm install --frozen-lockfile
    pnpm build
) || die "前端构建失败"

IMAGE="{{app_name}}-web:${WEB_IMAGE_TAG:-latest}"
log_step "构建镜像 ${IMAGE}"
docker buildx build --load \
    -f "${DEPLOY_DIR}/Dockerfile.web" \
    -t "${IMAGE}" \
    "${REPO_ROOT}" || die "前端镜像构建失败"
log_info "镜像就绪：${IMAGE}"