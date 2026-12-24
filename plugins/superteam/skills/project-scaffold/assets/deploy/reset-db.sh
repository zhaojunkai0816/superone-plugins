#!/usr/bin/env bash
# 重置数据库：删指定卷重建（只删 PG/Redis 卷，MQ/上传卷保留）。
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC1091
source scripts/deploy-common.sh

load_env
reset_db