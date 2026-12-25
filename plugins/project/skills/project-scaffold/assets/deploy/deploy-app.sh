#!/usr/bin/env bash
# 构建并部署应用（含可选前端），健康门控失败自动回滚到上一镜像 tag。
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC1091
source scripts/deploy-common.sh

load_env
resolve_images
infra_ready || die "infra 未就绪，先跑 ./deploy/deploy.sh infra"

log_step "构建应用镜像"
bash scripts/build-{{app_name}}.sh

PROFILE_ARGS=()
if [[ "${ENABLE_WEB:-0}" == "1" ]]; then
    bash scripts/build-web.sh
    PROFILE_ARGS+=(--profile web)
    APP_CONTAINERS+=( "${WEB_CONTAINER}" )
fi

prev_ref=$(docker inspect --format '{{.Config.Image}}' "${APP_CONTAINER}" 2>/dev/null || echo "")
export APP_IMAGE_TAG="${APP_IMAGE_TAG:-latest}"

log_step "启动应用"
"${COMPOSE[@]}" -f "${COMPOSE_APP}" "${PROFILE_ARGS[@]}" up -d --force-recreate

if ! wait_healthy "app" "${APP_CONTAINERS[@]}"; then
    if [[ -n "${prev_ref}" ]]; then
        log_warn "新版本未就绪，回滚到 ${prev_ref}"
        export APP_IMAGE_TAG="${prev_ref##*:}"
        "${COMPOSE[@]}" -f "${COMPOSE_APP}" "${PROFILE_ARGS[@]}" up -d --force-recreate
        wait_healthy "app" "${APP_CONTAINERS[@]}" || die "回滚后仍不健康，请人工介入"
        die "部署失败，已回滚到 ${prev_ref}"
    fi
    die "部署失败，且无历史镜像可回滚，请人工介入"
fi

log_info "✅ 部署成功"