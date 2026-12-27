import hashlib
import secrets
import threading
import time
from collections import defaultdict, deque

import bcrypt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Request

from .config import get_settings
from .errors import ApiError

_hasher = PasswordHasher()
_DUMMY = _hasher.hash("not a real password")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, stored: str | None) -> bool:
    """Accepts our own hashes and the bcrypt ones from the old site."""
    if stored and stored.startswith("$2"):
        return bcrypt.checkpw(password.encode()[:72], stored.encode())
    try:
        # Without an account we still do the work, so timing does not reveal who has one.
        return _hasher.verify(stored or _DUMMY, password) and stored is not None
    except (VerifyMismatchError, InvalidHashError):
        return False


def needs_rehash(stored: str) -> bool:
    return stored.startswith("$2") or _hasher.check_needs_rehash(stored)


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded and get_settings().trust_proxy:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


class RateLimiter:
    """Sliding window, in memory. Enough for one server process, which live scores need anyway."""

    def __init__(self):
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, limit: int, seconds: int) -> None:
        now = time.monotonic()
        with self._lock:
            if len(self._hits) > 20_000:
                self._hits.clear()
            hits = self._hits[key]
            while hits and hits[0] <= now - seconds:
                hits.popleft()
            if len(hits) >= limit:
                raise ApiError(429, "too_many_tries", "Too many tries. Please wait a few minutes.")
            hits.append(now)

    def reset(self) -> None:
        self._hits.clear()


limiter = RateLimiter()
