from contextlib import asynccontextmanager
import json
import logging
from pathlib import Path
import time
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.core.config import settings
from app.core.db import AsyncSessionLocal
from app.modules.branding.router import router as branding_router
from app.modules.rbac.router import router as rbac_router
from app.modules.shifts.router import router as shifts_router
from app.modules.attendance.router import router as attendance_router
from app.modules.payroll.router import router as payroll_router
from app.modules.inventory.router import router as inventory_router

logger = logging.getLogger("warden.http")
if not logger.handlers:
    handler = logging.StreamHandler()
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.validate_production_settings()
    Path(settings.PHOTO_STORAGE_DIR).mkdir(parents=True, exist_ok=True)
    try:
        async with AsyncSessionLocal() as db:
            dialect = db.bind.dialect.name if db.bind else ""
            if dialect == "postgresql":
                await db.execute(text("ALTER TABLE work_sites ADD COLUMN IF NOT EXISTS geofence_enabled BOOLEAN NOT NULL DEFAULT true"))
                await db.execute(text(
                    "CREATE TABLE IF NOT EXISTS password_reset_tokens ("
                    "id UUID PRIMARY KEY, "
                    "token VARCHAR(64) UNIQUE NOT NULL, "
                    "user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, "
                    "expires_at TIMESTAMPTZ NOT NULL, "
                    "used_at TIMESTAMPTZ NULL, "
                    "created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"
                ))
                await db.execute(text(
                    "CREATE TABLE IF NOT EXISTS email_verification_codes ("
                    "id UUID PRIMARY KEY, email VARCHAR(160) NOT NULL, purpose VARCHAR(32) NOT NULL, "
                    "code_hash VARCHAR(128) NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, "
                    "expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ NULL, "
                    "created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"
                ))
                await db.commit()
    except Exception as exc:
        logger.warning("Startup schema check skipped: %s", exc)
    yield


is_prod = settings.ENVIRONMENT.lower() == "production"
app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None if is_prod else "/docs",
    redoc_url=None if is_prod else "/redoc",
    openapi_url=None if is_prod else "/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def structured_logging_middleware(request: Request, call_next):
    start = time.perf_counter()
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "geolocation=(self), camera=(self), microphone=()")
    if settings.ENVIRONMENT.lower() == "production":
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    duration_ms = round((time.perf_counter() - start) * 1000, 2)
    logger.info(
        json.dumps(
            {
                "event": "http_request",
                "method": request.method,
                "path": request.url.path,
                "status": response.status_code,
                "duration_ms": duration_ms,
                "client_ip": request.client.host if request.client else "",
            }
        )
    )
    return response


app.include_router(branding_router)
app.include_router(rbac_router)
app.include_router(shifts_router)
app.include_router(attendance_router)
app.include_router(payroll_router)
app.include_router(inventory_router)


@app.get("/health")
@app.head("/health")
async def health():
    return {"status": "ok", "service": settings.APP_NAME, "environment": settings.ENVIRONMENT}


@app.get("/health/ready")
async def health_ready():
    try:
        async with AsyncSessionLocal() as db:
            await db.execute(text("SELECT 1"))
        return {"status": "ready", "database": "connected"}
    except Exception as exc:
        logger.error("Readiness DB check failed: %s", exc)
        return JSONResponse(
            status_code=503,
            content={
                "status": "unavailable",
                "database": "error",
                "detail": "Database unavailable" if settings.ENVIRONMENT.lower() == "production" else str(exc),
            },
        )


STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
UPLOAD_DIR = Path(settings.PHOTO_STORAGE_DIR)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

if STATIC_DIR.exists():
    if (STATIC_DIR / "assets").exists():
        app.mount("/assets", StaticFiles(directory=STATIC_DIR / "assets"), name="assets")
    if (STATIC_DIR / "models").exists():
        app.mount("/models", StaticFiles(directory=STATIC_DIR / "models"), name="models")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API route not found")
        static_root = STATIC_DIR.resolve()
        candidate = (static_root / full_path).resolve()
        if not candidate.is_relative_to(static_root):
            raise HTTPException(status_code=400, detail="Invalid path")
        if candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(static_root / "index.html")
