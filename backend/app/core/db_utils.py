from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit


def normalize_asyncpg_url(raw_url: str) -> tuple[str, dict]:
    """Converts standard Neon/Supabase postgresql:// URLs for asyncpg + PgBouncer."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://"):]

    parts = urlsplit(url)
    query_pairs = dict(parse_qsl(parts.query, keep_blank_values=True))
    connect_args: dict = {}

    sslmode = query_pairs.pop("sslmode", None)
    query_pairs.pop("channel_binding", None)

    is_neon = "neon.tech" in (parts.hostname or "")
    if sslmode in {"require", "verify-ca", "verify-full"} or is_neon:
        connect_args["ssl"] = "require"

    # PgBouncer / Neon transaction poolers require disabling prepared statement cache
    if is_neon or "-pooler" in (parts.hostname or "") or parts.port == 6543:
        connect_args["statement_cache_size"] = 0

    clean_url = urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query_pairs), parts.fragment))
    return clean_url, connect_args
