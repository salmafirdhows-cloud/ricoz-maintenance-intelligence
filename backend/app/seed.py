"""Create an initial organization administrator from environment variables."""
from sqlalchemy import select

from .config import settings
from .database import SessionLocal
from .models import Membership, Organization, User
from .security import hash_password


def main() -> None:
    if not settings.bootstrap_admin_email or not settings.bootstrap_admin_password:
        raise SystemExit("Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD in .env first")
    if len(settings.bootstrap_admin_password) < 12:
        raise SystemExit("BOOTSTRAP_ADMIN_PASSWORD must contain at least 12 characters")
    with SessionLocal.begin() as db:
        email = settings.bootstrap_admin_email.strip().lower()
        existing = db.scalar(select(User).where(User.email == email))
        if existing:
            raise SystemExit("That email already exists; bootstrap does not reset credentials")
        org = db.scalar(select(Organization).where(Organization.name == settings.bootstrap_org_name))
        if not org:
            org = Organization(name=settings.bootstrap_org_name)
            db.add(org)
            db.flush()
        user = User(email=email, full_name="Organization Administrator", password_hash=hash_password(settings.bootstrap_admin_password))
        db.add(user)
        db.flush()
        db.add(Membership(user_id=user.id, organization_id=org.id, role="organization_admin"))
    print(f"Created administrator {email} in organization {settings.bootstrap_org_name!r}")


if __name__ == "__main__":
    main()
