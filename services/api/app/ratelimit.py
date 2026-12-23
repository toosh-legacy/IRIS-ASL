import time
from collections import deque

from app.errors import ApiException

WINDOW = 60.0


class RateLimiter:
    """Sliding one-minute window. In process only, which matches the single-process live state."""

    def __init__(self) -> None:
        self._hits: dict[tuple[str, str], deque[float]] = {}

    def check(self, bucket: str, key: str, limit: int) -> None:
        now = time.monotonic()
        if len(self._hits) > 10_000:
            self._hits = {k: h for k, h in self._hits.items() if h and h[-1] > now - WINDOW}
        hits = self._hits.setdefault((bucket, key), deque())
        while hits and hits[0] <= now - WINDOW:
            hits.popleft()
        if len(hits) >= limit:
            raise ApiException(429, "rate_limited", "Too many requests. Try again in a minute.")
        hits.append(now)

    def reset(self) -> None:
        self._hits.clear()


limiter = RateLimiter()
