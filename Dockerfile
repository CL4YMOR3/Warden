# Stage 1: Build React PWA + bundle face recognition model weights
FROM node:22-alpine AS frontend-build
WORKDIR /frontend
RUN apk add --no-cache curl bash
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci || npm install
COPY frontend/ ./
COPY scripts/download_face_models.sh /scripts/download_face_models.sh
RUN chmod +x /scripts/download_face_models.sh && \
    (bash /scripts/download_face_models.sh /frontend/public/models || echo "Warning: face model download skipped in offline build")
ENV VITE_API_BASE_URL=/api/v1
RUN npm run build

# Stage 2: Lightweight FastAPI + Static PWA for Google Cloud Run + Neon
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ ./
COPY --from=frontend-build /frontend/dist ./static

EXPOSE 8080
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}"]
