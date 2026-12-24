# utils/env.py
"""环境配置唯一入口（env-only，pydantic-settings）。

配置文件（项目根，gitignore，命名同前端 `.env.<mode>`）：
- `.env.<env>`：某环境配置（如 `.env.local` / `.env.dev` / `.env.test`），包含该环境地址、配置与凭据。
- `.env`：可选公共底稿，优先级低于 `.env.<env>`。
- `.env.example`：键清单模板（进 git）；复制为 `.env.<env>` 填值。

优先级：init kwargs > 进程环境 > `.env.<env>` > `.env` > 字段默认值。
环境选择：环境变量 ``TEST_ENV``（默认 ``local``），``--env`` 由根 conftest 在会话启动时写入。
"""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr, ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ENV = "local"
ENV_SELECTOR = "TEST_ENV"
LOCAL_BASE_URL = "http://localhost:8080"


class ConfigError(RuntimeError):
    """配置错误（缺环境文件、字段校验失败）；根 conftest 转为 exit 2。"""


class Env(BaseSettings):
    """当前环境生效配置（按项目实际裁剪字段）。"""

    model_config = SettingsConfigDict(
        env_prefix="AUTOTEST_",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    name: str = DEFAULT_ENV
    protected: bool = False
    base_url: str = LOCAL_BASE_URL
    web_base_url: str = "http://localhost:8000"
    timeout_seconds: float = 10.0

    admin_user: str | None = None
    admin_pass: SecretStr | None = None
    db_host: str = "localhost"
    db_port: int = 5432
    db_user: str = ""
    db_password: SecretStr | None = None
    db_name: str = ""


def current_env() -> str:
    """当前环境名（``TEST_ENV``，默认 local）。"""
    return (os.getenv(ENV_SELECTOR) or DEFAULT_ENV).strip().lower() or DEFAULT_ENV


def _env_files(env_name: str) -> tuple[Path, ...]:
    """按优先级返回 dotenv 文件元组（后者覆盖前者）：.env → .env.<env>。"""
    root = PROJECT_ROOT
    profile = root / f".env.{env_name}"
    if not profile.exists() and not os.getenv("AUTOTEST_BASE_URL"):
        available = ", ".join(sorted(path.name for path in root.glob(".env.*") if not path.name.endswith(".example")))
        raise ConfigError(f"缺少环境文件 {profile.name}（参考 .env.example 创建；可用: {available or '无'}）")
    files: list[Path] = []
    base = root / ".env"
    if base.exists():
        files.append(base)
    if profile.exists():
        files.append(profile)
    return tuple(files)


@lru_cache
def _load_env(env_name: str) -> Env:
    """加载并缓存单环境配置；字段校验失败包装为 ConfigError。"""
    try:
        return Env(_env_file=_env_files(env_name), name=env_name)
    except ValidationError as exc:
        raise ConfigError(f"环境 {env_name!r} 配置无效: {exc}") from exc


def get_env(env_name: str | None = None) -> Env:
    """获取当前环境配置（唯一入口；env_name 显式指定时按该环境加载）。"""
    return _load_env((env_name or current_env()).strip().lower() or DEFAULT_ENV)


def clear_env_cache() -> None:
    """清空配置缓存（单测隔离用）。"""
    _load_env.cache_clear()


__all__ = [
    "ConfigError",
    "DEFAULT_ENV",
    "Env",
    "clear_env_cache",
    "current_env",
    "get_env",
]
