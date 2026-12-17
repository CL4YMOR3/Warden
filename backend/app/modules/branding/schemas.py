from pydantic import BaseModel, ConfigDict


class BrandingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    app_title: str
    org_name: str
    logo_url: str
    logo_data_url: str
    accent_hex: str
    glass_preset: str
    default_mode: str
    currency_symbol: str
    terminology: dict[str, str]
    enabled_modules: dict[str, bool]


class BrandingUpdate(BaseModel):
    app_title: str | None = None
    org_name: str | None = None
    logo_url: str | None = None
    logo_data_url: str | None = None
    accent_hex: str | None = None
    glass_preset: str | None = None
    default_mode: str | None = None
    currency_symbol: str | None = None
    terminology: dict[str, str] | None = None
    enabled_modules: dict[str, bool] | None = None
