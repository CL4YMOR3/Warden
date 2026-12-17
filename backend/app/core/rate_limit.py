from datetime import datetime, timedelta, timezone
import time
from collections import defaultdict, deque
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession


class SlidingWindowRateLimiter:
    """In-process sliding-window rate limiter with optional DB-backed shared mode for Cloud Run."""
    def __init__(self, max_requests: int = 10, window_seconds: int = 60) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str, now: float | None = None) -> bool:
        ts = time.monotonic() if now is None else now
        bucket = self._hits[key]
        cutoff = ts - self.window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            return False
        bucket.append(ts)
        return True

    async def allow_shared(self, db: AsyncSession, key: str) -> bool:
        """Shared Neon/PostgreSQL rate limiter safe across multiple Cloud Run instances."""
        from app.modules.rbac.models import RateLimitHit

        now = datetime.now(timezone.utc)
        cutoff = now - timedelta(seconds=self.window_seconds)
        await db.execute(delete(RateLimitHit).where(RateLimitHit.key == key, RateLimitHit.created_at <= cutoff))
        count = (
            await db.execute(
                select(func.count(RateLimitHit.id)).where(
                    RateLimitHit.key == key,
                    RateLimitHit.created_at > cutoff,
                )
            )
        ).scalar_one()
        if count >= self.max_requests:
            await db.commit()
            return False
        db.add(RateLimitHit(key=key, created_at=now))
        await db.commit()
        return True
