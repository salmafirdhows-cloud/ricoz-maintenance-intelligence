from pydantic_settings import BaseSettings, SettingsConfigDict
from pathlib import Path


class Settings(BaseSettings):
    app_env: str = "development"
    app_secret_key: str = ""
    database_url: str = "sqlite:///./ricoz.db"
    access_token_minutes: int = 30
    bootstrap_org_name: str = "Ricoz Demo"
    bootstrap_admin_email: str = ""
    bootstrap_admin_password: str = ""

    model_config = SettingsConfigDict(env_file=Path(__file__).resolve().parents[2] / ".env", extra="ignore")


settings = Settings()

if settings.app_env != "test" and len(settings.app_secret_key) < 32:
    raise RuntimeError("APP_SECRET_KEY must be set to at least 32 characters")
