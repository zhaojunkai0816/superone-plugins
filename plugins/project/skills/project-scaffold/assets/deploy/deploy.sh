#!/usr/bin/env bash
# 部署总入口：up | infra | app | reset | down | logs
set -euo pipefail
cd "$(dirname "$0")"

case "${1:-up}" in
up)
    bash deploy-infra.sh
    bash deploy-app.sh
    ;;
infra)
    bash deploy-infra.sh
    ;;
app)
    bash deploy-app.sh
    ;;
reset)
    bash reset-db.sh
    ;;
down)
    # shellcheck disable=SC1091
    source scripts/deploy-common.sh
    load_env
    "${COMPOSE[@]}" --profile mq --profile web \
        -f "${COMPOSE_INFRA}" -f "${COMPOSE_APP}" down --remove-orphans
    ;;
logs)
    # shellcheck disable=SC1091
    source scripts/deploy-common.sh
    load_env
    "${COMPOSE[@]}" --profile mq --profile web \
        -f "${COMPOSE_INFRA}" -f "${COMPOSE_APP}" logs -f --tail=200
    ;;
*)
    echo "用法: $0 [up|infra|app|reset|down|logs]" >&2
    exit 1
    ;;
esac