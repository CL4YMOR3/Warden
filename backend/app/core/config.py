from pydantic_settings import BaseSettings, SettingsConfigDict


DEFAULT_JWT_SECRET = "CHANGE_ME_USE_32_BYTE_HEX_IN_PROD"
DEFAULT_ADMIN_PASSWORD = "ChangeMe123!"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    APP_NAME: str = "Warden"
    ENVIRONMENT: str = "development"  # development | staging | production
    PUBLIC_APP_URL: str = "http://localhost:5173"
    DATABASE_URL: str = "postgresql+asyncpg://app:app_dev_password@localhost:5432/warden"
    JWT_SECRET_KEY: str = DEFAULT_JWT_SECRET
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    COOKIE_SECURE: bool = False  # Set true in production behind HTTPS
    COOKIE_SAMESITE: str = "lax"  # Use "none" when frontend & backend are on different origins (e.g. Firebase Spark + Render)
    KYC_ENCRYPTION_KEY: str = ""  # 32-byte URL-safe base64 Fernet key (required in production)
    PHOTO_STORAGE_DIR: str = "/tmp/warden_uploads"
    STORAGE_BACKEND: str = "db"  # db (Neon PostgreSQL BYTEA) | local | gcs | r2 | s3
    STORAGE_BUCKET: str = ""
    STORAGE_PUBLIC_BASE_URL: str = ""
    S3_ENDPOINT_URL: str = ""
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""
    S3_REGION: str = "auto"
    CORS_ORIGINS: list[str] = ["http://localhost:5173"]
    DEFAULT_TIMEZONE: str = "Asia/Kolkata"

    WEBAUTHN_RP_ID: str = "localhost"
    WEBAUTHN_RP_NAME: str = "Warden"
    WEBAUTHN_ORIGIN: str = "http://localhost:5173"
    FACE_MATCH_THRESHOLD: float = 0.50
    REQUIRE_FACE_LIVENESS: bool = True
    ENFORCE_GEOFENCE: bool = True
    LOGIN_RATE_LIMIT_PER_MIN: int = 10

    BREVO_API_KEY: str = ""  # Free Brevo REST API key (300 emails/day, no SMTP ports)
    EMAIL_FROM: str = ""  # Verified sender email in Brevo
    EMAIL_FROM_NAME: str = "Warden"

    SEED_ADMIN_EMAIL: str = "admin@warden.local"
    SEED_ADMIN_PASSWORD: str = DEFAULT_ADMIN_PASSWORD
    SEED_ADMIN_NAME: str = "Super Admin"

    def validate_production_settings(self) -> None:
        """Fail fast on startup if production is booted with insecure defaults."""
        if self.ENVIRONMENT.lower() != "production":
            return
        errors: list[str] = []
        if not self.JWT_SECRET_KEY or self.JWT_SECRET_KEY == DEFAULT_JWT_SECRET or len(self.JWT_SECRET_KEY) < 32:
            errors.append("JWT_SECRET_KEY must be a strong 32+ char secret in production")
        if not self.KYC_ENCRYPTION_KEY:
            errors.append("KYC_ENCRYPTION_KEY must be set in production for Aadhaar/PAN/Voter ID encryption")
        if self.SEED_ADMIN_PASSWORD == DEFAULT_ADMIN_PASSWORD:
            errors.append("SEED_ADMIN_PASSWORD must not use the default placeholder in production")
        if any("localhost" in origin for origin in self.CORS_ORIGINS):
            errors.append("CORS_ORIGINS must not point to localhost in production")
        if errors:
            raise RuntimeError("Unsafe production configuration: " + "; ".join(errors))


settings = Settings()
