"""app/schemas/user.py"""
import uuid
from datetime import datetime
from pydantic import (
    AliasChoices,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
)

from app.core.enums import Status
from app.models.enums import BranchScope, UserRole


class UserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    username: str = Field(min_length=3, max_length=50)
    email: EmailStr
    password: str = Field(min_length=8, max_length=64)
    role: UserRole
    status: Status
    tenant_id: uuid.UUID | None = None  # platform admins only
    branch_scope: BranchScope = BranchScope.ALL
    region_ids: list[uuid.UUID] = Field(default_factory=list)
    branch_ids: list[uuid.UUID] = Field(default_factory=list)


class UserUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=150)
    username: str | None = Field(None, min_length=3, max_length=50)
    email: EmailStr | None = None
    password: str | None = Field(None, min_length=8, max_length=64)
    role: UserRole | None = None
    status: Status | None = None
    tenant_id: uuid.UUID | None = None  # platform admins only
    branch_scope: BranchScope | None = None
    region_ids: list[uuid.UUID] | None = None
    branch_ids: list[uuid.UUID] | None = None


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    username: str
    email: str
    role: UserRole
    status: Status
    tenant_id: uuid.UUID | None
    branch_scope: BranchScope
    region_ids: list[uuid.UUID]
    branch_ids: list[uuid.UUID]
    permissions: dict[str, list[str]] | None
    last_login_at: datetime | None
    created_at: datetime
    updated_at: datetime

class UserAdminOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    email: str
    full_name: str = Field(validation_alias=AliasChoices("full_name", "name"))
    role: UserRole
    status: Status
    tenant_id: uuid.UUID | None
    tenant_name: str | None
    region_id: uuid.UUID | None
    region_name: str | None
    last_login_at: datetime | None
    created_at: datetime


class UserAdminDetail(UserAdminOut):
    permissions: dict[str, list[str]]
    updated_at: datetime


class PasswordResetIn(BaseModel):
    new_password: str | None = Field(default=None, min_length=8, max_length=128)  # None -> generate


class PasswordResetOut(BaseModel):
    temporary_password: str | None  # only set when the server generated it


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)