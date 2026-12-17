from pathlib import Path
from app.core.config import settings


def save_employee_photo(employee_id: str, ext: str, content: bytes, content_type: str) -> str:
    """Saves an employee photo to GCS, S3/Cloudflare R2, or local storage (dev fallback)."""
    backend = settings.STORAGE_BACKEND.lower().strip()
    object_key = f"employees/{employee_id}{ext}"

    if backend == "gcs":
        from google.cloud import storage  # type: ignore

        client = storage.Client()
        bucket = client.bucket(settings.STORAGE_BUCKET)
        blob = bucket.blob(object_key)
        blob.upload_from_string(content, content_type=content_type)
        if settings.STORAGE_PUBLIC_BASE_URL:
            return f"{settings.STORAGE_PUBLIC_BASE_URL.rstrip('/')}/{object_key}"
        return f"https://storage.googleapis.com/{settings.STORAGE_BUCKET}/{object_key}"

    if backend in {"r2", "s3"}:
        import boto3  # type: ignore

        s3 = boto3.client(
            "s3",
            endpoint_url=settings.S3_ENDPOINT_URL or None,
            aws_access_key_id=settings.S3_ACCESS_KEY_ID or None,
            aws_secret_access_key=settings.S3_SECRET_ACCESS_KEY or None,
            region_name=settings.S3_REGION or "auto",
        )
        s3.put_object(
            Bucket=settings.STORAGE_BUCKET,
            Key=object_key,
            Body=content,
            ContentType=content_type,
        )
        if settings.STORAGE_PUBLIC_BASE_URL:
            return f"{settings.STORAGE_PUBLIC_BASE_URL.rstrip('/')}/{object_key}"
        return f"https://{settings.STORAGE_BUCKET}.s3.amazonaws.com/{object_key}"

    # Local fallback (development / tests)
    out_dir = Path(settings.PHOTO_STORAGE_DIR) / "employees"
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / f"{employee_id}{ext}").write_bytes(content)
    return f"/uploads/{object_key}"
