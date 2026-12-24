# SQLAlchemy 2.0 模板（async + FastAPI）

按项目实际改表名/字段，结构纪律照用。

## Base 与 mixin

```python
from datetime import UTC, datetime

from sqlalchemy import DateTime, MetaData
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
        nullable=False,
    )
```

## typed 模型

```python
from datetime import datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import DateTime, Enum, ForeignKey, Index, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class UserStatus(StrEnum):
    ACTIVE = "active"
    DISABLED = "disabled"


class User(TimestampMixin, Base):
    __tablename__ = "users"
    __table_args__ = (
        UniqueConstraint("username", name="uq_users_username"),
        Index("ix_users_status_created_at", "status", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[UserStatus] = mapped_column(
        Enum(UserStatus, native_enum=False, length=16),
        default=UserStatus.ACTIVE,
        nullable=False,
    )
    version: Mapped[int] = mapped_column(default=0, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    orders: Mapped[list["Order"]] = relationship(
        back_populates="user",
        lazy="raise",  # 禁止隐式惰性加载，必须显式 eager load
    )


class Order(TimestampMixin, Base):
    __tablename__ = "orders"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)

    user: Mapped[User] = relationship(back_populates="orders", lazy="raise")
```

关键点：

- `lazy="raise"` 强制调用方显式 `selectinload` / `joinedload`，从根上防 N+1 和 async 惰性加载报错。

## 引擎与 session 工厂

```python
from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import settings

engine = create_async_engine(
    settings.database_url,
    pool_size=10,
    max_overflow=20,
    pool_pre_ping=True,
    echo=False,
)

async_session_factory = async_sessionmaker(engine, expire_on_commit=False)


async def get_session() -> AsyncIterator[AsyncSession]:
    async with async_session_factory() as session:
        yield session
```

- 引擎在应用装配处建一次，禁止每个模块各自 `create_engine`。
- `expire_on_commit=False` 避免 commit 后访问属性触发额外查询（async 下会报错）。
- 连接池参数按部署 worker 数调整，避免打满数据库连接。

## Repository

```python
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User


class UserRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def find_by_id(self, user_id: int) -> User | None:
        stmt = select(User).where(User.id == user_id, User.deleted_at.is_(None))
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def list_page(self, page: int, page_size: int) -> tuple[list[User], int]:
        base = select(User).where(User.deleted_at.is_(None))
        total = (await self._session.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
        stmt = base.order_by(User.created_at.desc()).limit(page_size).offset((page - 1) * page_size)
        items = list((await self._session.execute(stmt)).scalars().all())
        return items, total

    async def find_with_orders(self, user_id: int) -> User | None:
        from sqlalchemy.orm import selectinload

        stmt = (
            select(User)
            .where(User.id == user_id, User.deleted_at.is_(None))
            .options(selectinload(User.orders))
        )
        return (await self._session.execute(stmt)).scalar_one_or_none()

    async def add(self, user: User) -> User:
        self._session.add(user)
        await self._session.flush()
        return user
```

## Service 事务边界

```python
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.errors import UserNotFoundError
from app.models.user import User
from app.repository.user_repository import UserRepository
from app.schemas.user import UserCreateRequest, UserResponse


class UserService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repo = UserRepository(session)

    async def create(self, payload: UserCreateRequest) -> UserResponse:
        async with self._session.begin():
            user = User(username=payload.username, email=payload.email)
            await self._repo.add(user)
        return UserResponse.model_validate(user)

    async def get(self, user_id: int) -> UserResponse:
        user = await self._repo.find_by_id(user_id)
        if user is None:
            raise UserNotFoundError(user_id)
        return UserResponse.model_validate(user)
```

## 乐观锁更新

```python
from sqlalchemy import update

result = await session.execute(
    update(User)
    .where(User.id == user_id, User.version == expected_version)
    .values(email=new_email, version=User.version + 1)
)
if result.rowcount == 0:
    raise ConcurrentUpdateError(user_id)
```

## 认证依赖

```python
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_session

SessionDep = Annotated[AsyncSession, Depends(get_session)]
```

路由用 `session: SessionDep`，不要在路由里自己建 session。
