
"""app/models/branch.py"""

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Float,
    ForeignKey,
    SmallInteger,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base_model import active_unique_index
from app.models.tenant_base import TenantEntity

if TYPE_CHECKING:
    from app.models.region import Region
    from app.models.district import District


class Branch(TenantEntity):
    """
    An NGO-owned office or operational branch.

    A branch belongs to one tenant, one region, and optionally one district.

    Location information supports:
    - Map markers using latitude and longitude.
    - Bounding boxes for map framing.
    - GeoJSON Polygon / MultiPolygon boundaries.
    """

    __tablename__ = "branches"

        # Ethio Post branches are shared and have no owning organization.
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("tenants.id"),
        nullable=True,
        index=True,
    )

    # Organizational relationships
    region_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("regions.id"),
        nullable=False,
        index=True,
    )

    district_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("districts.id"),
        nullable=True,
        index=True,
    )

    # Branch information
    code: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
    )

    name: Mapped[str] = mapped_column(
        String(200),
        nullable=False,
    )

    name_am: Mapped[str | None] = mapped_column(
        String(200),
    )

    description: Mapped[str | None] = mapped_column(Text)

    address: Mapped[str | None] = mapped_column(
        String(255),
    )

    phone: Mapped[str | None] = mapped_column(
        String(40),
    )

    # Map center point
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)

    # Bounding box
    south_lat: Mapped[float | None] = mapped_column(Float)
    north_lat: Mapped[float | None] = mapped_column(Float)
    west_lon: Mapped[float | None] = mapped_column(Float)
    east_lon: Mapped[float | None] = mapped_column(Float)

    default_zoom: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=14,
        server_default="14",
    )

    # GeoJSON Polygon / MultiPolygon
    boundary: Mapped[dict | None] = mapped_column(JSON)

    area_km2: Mapped[float | None] = mapped_column(Float)

    # Operational status
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default="true",
    )

    # Relationships
    region: Mapped["Region"] = relationship()

    district: Mapped["District | None"] = relationship(
        foreign_keys=[district_id],
    )

    # Constraints and indexes
    __table_args__ = (
        active_unique_index(
            "uq_branches_tenant_code_active",
            "tenant_id",
            "code",
        ),

        active_unique_index(
            "uq_branches_tenant_district_name_active",
            "tenant_id",
            "district_id",
            "name",
        ),

        CheckConstraint(
            "latitude IS NULL OR latitude BETWEEN -90 AND 90",
            name="ck_branches_lat_range",
        ),

        CheckConstraint(
            "longitude IS NULL OR longitude BETWEEN -180 AND 180",
            name="ck_branches_lon_range",
        ),

        CheckConstraint(
            "(latitude IS NULL) = (longitude IS NULL)",
            name="ck_branches_point_pair",
        ),

        CheckConstraint(
            "south_lat IS NULL OR north_lat IS NULL OR south_lat <= north_lat",
            name="ck_branches_bbox_lat",
        ),

        CheckConstraint(
            "west_lon IS NULL OR east_lon IS NULL OR west_lon <= east_lon",
            name="ck_branches_bbox_lon",
        ),

        CheckConstraint(
            "default_zoom BETWEEN 1 AND 20",
            name="ck_branches_zoom",
        ),

        CheckConstraint(
            "area_km2 IS NULL OR area_km2 >= 0",
            name="ck_branches_area_positive",
        ),
    )
