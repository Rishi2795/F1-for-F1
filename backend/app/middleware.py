"""Request id, structured access log, security headers and a small rate limiter."""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import logging
import re
import secrets
import time
import uuid
from collections import OrderedDict, deque

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

log = logging.getLogger("app.access")
_REQUEST_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
_MAX_TRACKED_CLIENTS = 10_000
# What a request counts for. Heavy files cost more, so nobody can drain the bandwidth inside the normal limit.
_COSTS = (("/replay", 10), ("/telemetry", 3), ("/laps", 3))


def request_cost(path: str) -> int:
    return next((cost for suffix, cost in _COSTS if path.rstrip("/").endswith(suffix)), 1)


def client_address(request: Request, trust_proxy: bool) -> str:
    """The visitor's address, as a rate-limit key.

    Behind a trusted proxy: Cloudflare (which fronts Render) overwrites CF-Connecting-IP on every request, so a visitor
    cannot choose it. Without that header, the right-most public address in X-Forwarded-For is used: anything a visitor
    writes there themselves ends up further left. IPv6 visitors own a whole /64, so that is what counts as one client.
    """
    peer = request.client.host if request.client else "unknown"
    found = None
    if trust_proxy:
        found = _public_ip(request.headers.get("cf-connecting-ip", ""))
        hops = request.headers.get("x-forwarded-for", "").split(",")
        found = found or next((ip for ip in map(_public_ip, reversed(hops)) if ip), None)
    if found is None:
        return peer
    return str(ipaddress.ip_network(f"{found}/64", strict=False)) if found.version == 6 else str(found)


def _public_ip(text: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    try:
        ip = ipaddress.ip_address(text.strip())
    except ValueError:
        return None
    return ip if ip.is_global else None


class RateLimiter:
    """Sliding one-minute window per client. In-memory: fine for a single stateless instance.

    Memory is bounded: past `max_clients`, the client seen least recently is forgotten.
    """

    def __init__(self, per_minute: int, max_clients: int = _MAX_TRACKED_CLIENTS) -> None:
        self.per_minute = per_minute
        self.max_clients = max_clients
        self._hits: OrderedDict[str, deque[tuple[float, int]]] = OrderedDict()

    def check(self, key: str, now: float | None = None, cost: int = 1) -> float | None:
        """Return None if allowed, else seconds until the client may retry."""
        if self.per_minute <= 0:
            return None
        now = time.monotonic() if now is None else now
        window = self._hits.setdefault(key, deque())
        self._hits.move_to_end(key)
        if len(self._hits) > self.max_clients:
            self._hits.popitem(last=False)
        while window and now - window[0][0] >= 60:
            window.popleft()
        if window and sum(c for _, c in window) + cost > self.per_minute:
            return max(1.0, 60 - (now - window[0][0]))
        window.append((now, cost))
        return None


class RequestContextMiddleware(BaseHTTPMiddleware):
    def __init__(
        self,
        app,  # noqa: ANN001
        *,
        is_production: bool,
        per_minute: int,
        ip_salt: str | None,
        docs_enabled: bool,
        trust_proxy: bool = False,
    ) -> None:
        super().__init__(app)
        self.trust_proxy = trust_proxy
        self.is_production = is_production
        self.limiter = RateLimiter(per_minute)
        self.salt = (ip_salt or secrets.token_hex(16)).encode()
        self.docs_enabled = docs_enabled

    def _client_hash(self, request: Request) -> str:
        host = client_address(request, self.trust_proxy)
        return hmac.new(self.salt, host.encode(), hashlib.sha256).hexdigest()[:10]

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        incoming = request.headers.get("x-request-id", "")
        request_id = incoming if _REQUEST_ID.match(incoming) else uuid.uuid4().hex
        request.state.request_id = request_id
        client = self._client_hash(request)
        started = time.perf_counter()

        path = request.url.path
        retry_after = None if path == "/health" else self.limiter.check(client, cost=request_cost(path))
        if retry_after is not None:
            response: Response = JSONResponse(
                {"error": "rate_limited", "message": "Too many requests.", "request_id": request_id},
                status_code=429,
                headers={"Retry-After": str(int(retry_after)), "Cache-Control": "no-store"},
            )
        else:
            try:
                response = await call_next(request)
            except Exception:
                log.exception("unhandled error", extra={"ctx": {"request_id": request_id, "path": request.url.path}})
                response = JSONResponse(
                    {"error": "internal_error", "message": "Something went wrong.", "request_id": request_id},
                    status_code=500,
                )

        self._decorate(request, response, request_id)
        route = request.scope.get("route")
        duration_ms = round((time.perf_counter() - started) * 1000, 1)
        level = logging.WARNING if response.status_code >= 500 else logging.INFO
        log.log(
            level,
            "request",
            extra={"ctx": {
                "request_id": request_id,
                "method": request.method,
                "route": getattr(route, "path", "unmatched"),
                "status": response.status_code,
                "duration_ms": duration_ms,
                "bytes": response.headers.get("content-length"),
                "client": client,
                "legacy_path": _is_legacy_path(request.url.path),
            }},
        )
        return response

    def _decorate(self, request: Request, response: Response, request_id: str) -> None:
        h = response.headers
        h["X-Request-ID"] = request_id
        h["X-Content-Type-Options"] = "nosniff"
        h["Referrer-Policy"] = "no-referrer"
        h["Cross-Origin-Resource-Policy"] = "same-origin"  # only CORS-approved sites may read or embed responses
        h["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
        if not (self.docs_enabled and request.url.path.startswith(("/docs", "/redoc", "/openapi"))):
            h["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
        if self.is_production:
            h["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        if _is_legacy_path(request.url.path):
            # Root-level routes only exist for the old frontend base URL; flag them for removal.
            h["Deprecation"] = "true"


def _is_legacy_path(path: str) -> bool:
    """Root-level (no /api) data routes exist only for old frontend builds; logged so we know when to delete them."""
    return not path.startswith(("/api", "/docs", "/openapi")) and path not in ("/", "/health")
