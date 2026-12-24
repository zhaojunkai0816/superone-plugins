#!/usr/bin/env bash
# build-lib.sh —— 构建与应用镜像公共逻辑；被 build-*.sh source，前提是 deploy-common.sh 已加载。

# 构建元数据：回答「这份产物是哪次提交编出来的」；工作区脏加 -dirty 警示不可追溯
build_meta() {
    VERSION="$(grep -m1 -oE '<version>[^<]+</version>' "${REPO_ROOT}/${BACKEND_DIR}/pom.xml" 2>/dev/null \
        | sed -E 's|</?version>||g' | tr -d '[:space:]' || true)"
    [[ -n "${VERSION}" ]] || VERSION="0.0.1-SNAPSHOT"
    SHA="$(git -C "${REPO_ROOT}" rev-parse --short HEAD 2>/dev/null || echo unknown)"
    [[ -n "$(git -C "${REPO_ROOT}" status --porcelain 2>/dev/null || true)" ]] && SHA="${SHA}-dirty"
    BUILD_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    export VERSION SHA BUILD_DATE
}

maven_package() {
    local pom="${REPO_ROOT}/${BACKEND_DIR}/pom.xml"
    [[ -f "${pom}" ]] || die "找不到后端 pom：${pom}（BACKEND_DIR=${BACKEND_DIR}）"
    command -v mvn >/dev/null 2>&1 || die "缺少 mvn"
    log_step "Maven 构建（跳过测试）"
    mvn -q -f "${pom}" -DskipTests package || die "Maven 构建失败"
    local jar="${REPO_ROOT}/${JAR_FILE}"
    [[ -f "${jar}" ]] || die "构建产物不存在：${jar}（JAR_FILE=${JAR_FILE}）"
    if command -v jar >/dev/null 2>&1 && jar tf "${jar}" 2>/dev/null | grep -q "Unresolved compilation"; then
        die "产物含 Unresolved compilation 病桩：${jar}"
    fi
    log_info "构建产物：${jar}"
}

# docker_build_app <image>:<tag> [额外 buildx 参数...]
docker_build_app() {
    local image="$1"; shift
    build_meta
    log_step "构建镜像 ${image}"
    docker buildx build --load \
        -f "${DEPLOY_DIR}/Dockerfile" \
        --build-arg APP_NAME="${APP_NAME}" \
        --build-arg VERSION="${VERSION}" \
        --build-arg VCS_REF="${SHA}" \
        --build-arg BUILD_DATE="${BUILD_DATE}" \
        "$@" \
        -t "${image}" \
        -t "${APP_NAME}:${VERSION}-${SHA}" \
        "${REPO_ROOT}" || die "镜像构建失败：${image}"
    log_info "镜像就绪：${image}（版本 ${VERSION}-${SHA}）"
}