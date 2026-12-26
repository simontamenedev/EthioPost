"""
Create the first platform administrator.

Usage:
    python -m app.scripts.create_admin
"""

import getpass

from sqlalchemy import select

from app.core.enums import UserRole
from app.core.permissions import full_permissions
from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import User


def main() -> None:
    name = input("Full name: ").strip()
    username = input("Username: ").strip().lower()
    email = input("Email: ").strip().lower()
    password = getpass.getpass("Password (min 8 chars): ")

    if not name or not username or not email:
        raise SystemExit("Name, username, and email are required.")

    if len(password) < 8:
        raise SystemExit("Password must be at least 8 characters.")

    with SessionLocal() as db:
        exists = db.scalars(
            select(User).where(
                (User.username == username)
                | (User.email == email),
                User.deleted_at.is_(None),
            )
        ).first()

        if exists:
            raise SystemExit(
                "A user with that username or email already exists."
            )

        admin = User(
            name=name,
            username=username,
            email=email,
            role=UserRole.PLATFORM_ADMIN,
            tenant_id=None,
            hashed_password=hash_password(password),
            permissions=full_permissions(),
        )

        db.add(admin)
        db.commit()
        db.refresh(admin)

        print(
            f"Platform admin '{username}' created "
            f"with ID {admin.id}"
        )


if __name__ == "__main__":
    main()