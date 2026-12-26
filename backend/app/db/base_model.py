
"""Shared columns for every table: UUID PK, status, timestamps, soft delete, and audit."""

import enum
import uuid
from datetime import datetime

from sqlalchemy import (
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.core.enums import Status


def enum_column(enum_cls: type[enum.Enum]) -> Enum:
    """Store enum values as strings instead of native database enum types."""
    return Enum(
        enum_cls,
        native_enum=False,
        length=20,
        values_callable=lambda enum_class: [
            member.value for member in enum_class
        ],
    )


def active_unique_index(name: str, *columns: str) -> Index:
    """
    Create a unique index that applies only to active (non-deleted) records.
    Soft-deleted records can reuse the same unique values.
    """
    where = text("deleted_at IS NULL")

    return Index(
        name,
        *columns,
        unique=True,
        postgresql_where=where,
        sqlite_where=where,
    )


class BaseEntity(Base):
    """Abstract base model shared by all database entities."""

    __abstract__ = True

    # Primary key
    id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        primary_key=True,
        default=uuid.uuid4,
        nullable=False,
    )

    # Record status
    status: Mapped[Status] = mapped_column(
        enum_column(Status),
        default=Status.ACTIVE,
        server_default=Status.ACTIVE.value,
        nullable=False,
    )

    # Timestamps
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    # Soft deletion
    deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    # Audit information
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("users.id"),
        nullable=True,
    )

    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("users.id"),
        nullable=True,
    )

    deleted_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("users.id"),
        nullable=True,
    )
