#!/usr/bin/env bash
# 部署 infra（PG / Redis / 可选 MQ），等待健康门控通过。
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC1091
source scripts/deploy-common.sh

load_env
resolve_images

PROFILE_ARGS=()
if [[ "${ENABLE_MQ:-0}" == "1" ]]; then
    PROFILE_ARGS+=(--profile mq)
    INFRA_HEALTH_CONTAINERS+=( "${PROJECT_NAME}-mq-broker" )
fi

log_step "启动 infra"
"${COMPOSE[@]}" -f "${COMPOSE_INFRA}" "${PROFILE_ARGS[@]}" up -d
wait_healthy "infra" "${INFRA_HEALTH_CONTAINERS[@]}" || die "infra 启动失败"