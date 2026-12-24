#!/usr/bin/env bash
# 后端服务镜像构建薄壳；常规部署请走 ./deploy/deploy.sh app（会顺序调用本脚本）。
set -euo pipefail
cd "$(dirname "$0")"

# shellcheck disable=SC1091
source deploy-common.sh
# shellcheck disable=SC1091
source build-lib.sh

load_env
maven_package
docker_build_app "${APP_NAME}:${APP_IMAGE_TAG:-latest}"