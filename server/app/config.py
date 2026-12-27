"""Settings, read from environment variables (or server/.env in development)."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

SERVER_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=SERVER_DIR / ".env", extra="ignore")

    db_host: str = "127.0.0.1"
    db_port: int = 3306
    db_user: str = "app"
    db_password: str = "app"
    db_name: str = "threes"
    # Path to the database provider's CA certificate. Empty means no TLS (local MySQL).
    db_ssl_ca: str = ""

    # Where the website is served from. Used for links in emails and for the origin check.
    site_url: str = "http://localhost:5173"
    # Extra browser origins that may call the API, comma separated.
    cors_origins: str = ""
    cookie_secure: bool = False
    session_days: int = 30

    # Email is optional. Without it, password reset links cannot be sent.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""

    # Set to true only behind a proxy that overwrites X-Forwarded-For.
    trust_proxy: bool = False

    @property
    def database_url(self) -> URL:
        return URL.create(
            "mysql+pymysql",
            self.db_user,
            self.db_password,
            self.db_host,
            self.db_port,
            self.db_name,
            {"charset": "utf8mb4"},
        )

    @property
    def connect_args(self) -> dict:
        if not self.db_ssl_ca:
            return {}
        path = Path(self.db_ssl_ca)
        return {"ssl": {"ca": str(path if path.is_absolute() else SERVER_DIR / path)}}

    @property
    def allowed_origins(self) -> set[str]:
        extra = (o.strip().rstrip("/") for o in self.cors_origins.split(","))
        return {self.site_url.rstrip("/"), *(o for o in extra if o)}


@lru_cache
def get_settings() -> Settings:
    return Settings()
