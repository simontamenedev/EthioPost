"""app/schemas/user.py"""
import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.core.enums import BranchScope, Status, UserRole


class UserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    username: str = Field(min_length=3, max_length=50)
    email: EmailStr
    password: str = Field(min_length=8, max_length=64)
    role: UserRole
    status: Status
    tenant_id: uuid.UUID | None = None  # platform admins only
    branch_scope: BranchScope = BranchScope.ALL
    region_id: uuid.UUID | None = None
    branch_ids: list[uuid.UUID] = Field(default_factory=list)


class UserUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=150)
    username: str | None = Field(None, min_length=3, max_length=50)
    email: EmailStr | None = None
    password: str | None = Field(None, min_length=8, max_length=64)
    role: UserRole | None = None
    status: Status | None = None
    branch_scope: BranchScope | None = None
    region_id: uuid.UUID | None = None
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
    region_id: uuid.UUID | None
    branch_ids: list[uuid.UUID]
    permissions: dict[str, list[str]] | None
    created_at: datetime
    updated_at: datetime
