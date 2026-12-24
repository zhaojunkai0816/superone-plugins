# 边界模型与错误结构模板

以下模板按项目实际改类型与命名，结构纪律照用。依赖 pydantic v2 + FastAPI。

## 请求 / 响应 / 查询模型

```python
from datetime import datetime
from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, model_validator


class UserStatus(StrEnum):
    ACTIVE = "active"
    DISABLED = "disabled"


class UserCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: Annotated[str, Field(min_length=3, max_length=64, description="登录名，全局唯一")]
    email: Annotated[str, Field(max_length=255, description="邮箱，用于通知")]
    password: Annotated[str, Field(min_length=8, max_length=128, description="明文密码，服务端哈希后存储")]
    status: Annotated[UserStatus, Field(default=UserStatus.ACTIVE, description="初始状态")]


class UserUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Annotated[str | None, Field(default=None, max_length=255, description="不传表示不修改")]
    status: Annotated[UserStatus | None, Field(default=None, description="不传表示不修改")]


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    email: str
    status: UserStatus
    created_at: datetime


class UserQuery(BaseModel):
    page: Annotated[int, Field(default=1, ge=1)]
    page_size: Annotated[int, Field(default=20, ge=1, le=100)]
    status: Annotated[UserStatus | None, Field(default=None, description="按状态过滤，不传为全部")]
    keyword: Annotated[str | None, Field(default=None, max_length=64, description="用户名模糊匹配")]


class Page[T](BaseModel):
    items: list[T]
    total: int
    page: int
    page_size: int
```

`extra="forbid"` 只加在写请求模型，响应模型用 `from_attributes`。

字段间约束示例：

```python
class TimeRangeQuery(BaseModel):
    start_at: datetime
    end_at: datetime

    @model_validator(mode="after")
    def check_range(self) -> "TimeRangeQuery":
        if self.end_at <= self.start_at:
            raise ValueError("end_at 必须晚于 start_at")
        return self
```

## 业务异常与错误码

```python
from http import HTTPStatus


class AppError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = HTTPStatus.BAD_REQUEST,
        details: list[dict[str, str]] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or []


class UserNotFoundError(AppError):
    def __init__(self, user_id: int) -> None:
        super().__init__("USER_NOT_FOUND", "用户不存在", HTTPStatus.NOT_FOUND)
```

错误码按域分段并集中登记（一个 `errors.py` 或枚举），禁止散落魔法字符串。

## 统一错误响应模型

```python
class ErrorDetail(BaseModel):
    field: str
    message: str


class ErrorResponse(BaseModel):
    code: str
    message: str
    trace_id: str | None = None
    details: list[ErrorDetail] = []
```

## 全局异常处理器

```python
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

logger = logging.getLogger(__name__)


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "code": exc.code,
                "message": exc.message,
                "trace_id": getattr(request.state, "trace_id", None),
                "details": exc.details,
            },
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        details = [
            {"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]}
            for e in exc.errors()
        ]
        return JSONResponse(
            status_code=422,
            content={"code": "VALIDATION_ERROR", "message": "参数校验失败", "details": details},
        )

    @app.exception_handler(Exception)
    async def handle_unexpected(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("unhandled error: %s", request.url.path)
        return JSONResponse(
            status_code=500,
            content={"code": "INTERNAL_ERROR", "message": "服务内部错误", "trace_id": getattr(request.state, "trace_id", None)},
        )
```

## 路由示例

```python
from typing import Annotated

from fastapi import APIRouter, Depends, Path, status

router = APIRouter(prefix="/users", tags=["users"])


@router.post(
    "",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="创建用户",
    responses={409: {"model": ErrorResponse, "description": "用户名已存在"}},
)
async def create_user(
    payload: UserCreateRequest,
    service: Annotated[UserService, Depends(get_user_service)],
) -> UserResponse:
    user = await service.create(payload)
    return UserResponse.model_validate(user)


@router.get(
    "",
    response_model=Page[UserResponse],
    summary="分页查询用户",
)
async def list_users(
    query: Annotated[UserQuery, Depends()],
    service: Annotated[UserService, Depends(get_user_service)],
) -> Page[UserResponse]:
    return await service.list(query)


@router.get(
    "/{user_id}",
    response_model=UserResponse,
    summary="查询用户详情",
    responses={404: {"model": ErrorResponse, "description": "用户不存在"}},
)
async def get_user(
    user_id: Annotated[int, Path(gt=0)],
    service: Annotated[UserService, Depends(get_user_service)],
) -> UserResponse:
    return await service.get(user_id)
```

## 服务层只抛业务异常

```python
class UserService:
    def __init__(self, repo: UserRepository) -> None:
        self._repo = repo

    async def get(self, user_id: int) -> UserResponse:
        user = await self._repo.find_by_id(user_id)
        if user is None:
            raise UserNotFoundError(user_id)
        return UserResponse.model_validate(user)
```
