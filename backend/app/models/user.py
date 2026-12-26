"""app/models/user.py"""
import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, String, Table, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base_model import BaseEntity, active_unique_index, enum_column
from app.models.enums import BranchScope, UserRole
from app.models.types import JsonType

user_regions = Table(
    "user_regions",
    BaseEntity.metadata,
    Column("user_id", Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("region_id", Uuid, ForeignKey("regions.id", ondelete="CASCADE"), primary_key=True),
)


class User(BaseEntity):
    """
    Tenant users.

    tenant_id is always NULL for platform admins and optional for others,
    except organization admins.
    branch_scope controls where a user can operate:
    all (default), region (user_regions) or selected (UserBranch).
    permissions defines module-level access.
    """

    __tablename__ = "users"

    __table_args__ = (
        active_unique_index("uq_users_username_active", "username"),
        active_unique_index("uq_users_email_active", "email"),
        CheckConstraint(
            "role <> 'platform_admin' OR tenant_id IS NULL",
            name="ck_users_role_tenant",
        ),
        CheckConstraint(
            "role <> 'tenant_admin' OR tenant_id IS NOT NULL",
            name="ck_users_tenant_admin_org",
        ),
    )

    # Tenant and organizational scope
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("tenants.id", use_alter=True, name="fk_users_tenant_id"),
        nullable=True,
        index=True,
    )

    # User information
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    username: Mapped[str] = mapped_column(String(50), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)

    # Authentication
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)

    # Authorization
    role: Mapped[UserRole] = mapped_column(
        enum_column(UserRole),
        nullable=False,
        default=UserRole.USER,
        server_default=UserRole.USER.value,
    )
    branch_scope: Mapped[BranchScope] = mapped_column(
        enum_column(BranchScope),
        nullable=False,
        default=BranchScope.ALL,
        server_default=BranchScope.ALL.value,
    )
    permissions: Mapped[dict[str, list[str]]] = mapped_column(
        JsonType,
        nullable=False,
        default=dict,
    )

    # Used when branch_scope is "region"
    regions: Mapped[list["Region"]] = relationship(  # noqa: F821
        secondary=user_regions,
        lazy="selectin",
    )

    # Used when branch_scope is "selected". Rows live in your UserBranch model.
    branch_links: Mapped[list["UserBranch"]] = relationship(  # noqa: F821
        primaryjoin="User.id == UserBranch.user_id",
        foreign_keys="UserBranch.user_id",
        cascade="all, delete-orphan",
        lazy="selectin",
    )

    # Activity tracking
    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    @property
    def region_ids(self) -> list[uuid.UUID]:
        return [region.id for region in self.regions]

    @property
    def branch_ids(self) -> list[uuid.UUID]:
        return [link.branch_id for link in self.branch_links]