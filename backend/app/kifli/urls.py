"""Keep every Kifli URL we hand out on the Hungarian site. See docs/hungarian-ui.md."""

import re
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

KIFLI_HOSTS = {"www.kifli.hu", "kifli.hu"}
LOCALE_PREFIX = re.compile(r"^/[a-z]{2}-[a-z]{2}(?=/|$)", re.IGNORECASE)


def hungarian_kifli_url(url: str) -> str:
    """Drop a leading /xx-YY locale segment (e.g. /en-HU) from a kifli.hu URL; anything else is returned as is."""
    try:
        parts = urlsplit(url)
    except ValueError:
        return url
    if (parts.hostname or "").lower() not in KIFLI_HOSTS:
        return url
    path = LOCALE_PREFIX.sub("", parts.path, count=1)
    if path == parts.path:
        return url
    return urlunsplit(parts._replace(path=path or "/"))


def with_ui_locale(url: str, locale: str = "hu") -> str:
    """Set the OIDC ui_locales query parameter, keeping the other parameters."""
    parts = urlsplit(url)
    params = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k != "ui_locales"]
    params.append(("ui_locales", locale))
    return urlunsplit(parts._replace(query=urlencode(params)))
