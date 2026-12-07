import re
from typing import Any, Dict, Optional

import redis

from .config import get_settings


def _sanitize_redis_error(err: Exception) -> str:
    msg = str(err)
    return re.sub(r"redis://([^:@/\s]*):([^@/\s]+)@", r"redis://\1:[REDACTED]@", msg)


def get_redis_client(redis_url: Optional[str] = None) -> redis.Redis:
    url = redis_url or get_settings().resolved_redis_url()
    return redis.Redis.from_url(
        url,
        decode_responses=True,
        socket_connect_timeout=2.0,
        socket_timeout=2.0,
    )


def check_redis_health(redis_url: Optional[str] = None) -> Dict[str, Any]:
    client: Optional[redis.Redis] = None
    try:
        client = get_redis_client(redis_url)
        pong = bool(client.ping())
        info = client.info("server")
        redis_version = info.get("redis_version") if isinstance(info, dict) else None
        return {
            "connected": pong,
            "redisVersion": redis_version,
            "error": None if pong else "PING returned falsy response",
        }
    except Exception as exc:
        return {
            "connected": False,
            "redisVersion": None,
            "error": _sanitize_redis_error(exc),
        }
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:
                pass
