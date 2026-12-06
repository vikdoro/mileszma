"""Real KifliGateway over the Kifli MCP server (streamable HTTP + OAuth). Not unit-tested; see the spec."""

import asyncio
import json
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

import httpx2
from mcp import ClientSession
from mcp.client.auth import OAuthClientProvider, TokenStorage
from mcp.client.streamable_http import streamable_http_client
from mcp.shared.auth import AuthorizationCodeResult, OAuthClientInformationFull, OAuthClientMetadata, OAuthToken

from app.kifli.gateway import KifliNotConnected
from app.kifli.mapping import SEARCH_FIELDS, extract_checkout_url, map_product_details, map_search_result
from app.kifli.urls import hungarian_kifli_url, with_ui_locale
from app.models import KifliProduct

log = logging.getLogger(__name__)

MCP_URL = "https://mcp.kifli.hu/mcp"
REDIRECT_URI = "http://localhost:8000/api/kifli/callback"
SCOPE = "openid email roles"
LOGIN_TIMEOUT = 600

CLIENT_METADATA = OAuthClientMetadata(
    client_name="Kifli recipes (local)",
    redirect_uris=[REDIRECT_URI],
    grant_types=["authorization_code", "refresh_token"],
    response_types=["code"],
    scope=SCOPE,
    token_endpoint_auth_method="none",
)


class FileTokenStorage(TokenStorage):
    """Tokens and the dynamic client registration, kept in one JSON file (backend/data/, gitignored)."""

    def __init__(self, path: str):
        self.path = Path(path)

    def _read(self) -> dict:
        try:
            return json.loads(self.path.read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            return {}

    def _write(self, key: str, value: dict | None) -> None:
        data = self._read()
        data[key] = value
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data))
        os.chmod(tmp, 0o600)
        tmp.replace(self.path)

    def has_tokens(self) -> bool:
        return bool((self._read().get("tokens") or {}).get("access_token"))

    async def get_tokens(self) -> OAuthToken | None:
        raw = self._read().get("tokens")
        return OAuthToken.model_validate(raw) if raw else None

    async def set_tokens(self, tokens: OAuthToken) -> None:
        self._write("tokens", tokens.model_dump(mode="json", exclude_none=True))

    def clear_tokens(self) -> None:
        self._write("tokens", None)

    async def get_client_info(self) -> OAuthClientInformationFull | None:
        raw = self._read().get("client_info")
        return OAuthClientInformationFull.model_validate(raw) if raw else None

    async def set_client_info(self, client_info: OAuthClientInformationFull) -> None:
        self._write("client_info", client_info.model_dump(mode="json", exclude_none=True))


class _FreshLoginStorage(TokenStorage):
    """Hides stored tokens so the provider always runs the authorization flow, but writes through."""

    def __init__(self, inner: FileTokenStorage):
        self.inner = inner

    async def get_tokens(self) -> OAuthToken | None:
        return None

    async def set_tokens(self, tokens: OAuthToken) -> None:
        await self.inner.set_tokens(tokens)

    async def get_client_info(self) -> OAuthClientInformationFull | None:
        return await self.inner.get_client_info()

    async def set_client_info(self, client_info: OAuthClientInformationFull) -> None:
        await self.inner.set_client_info(client_info)


class _NeedsLogin(Exception):
    pass


def _unwrap(tool: str, result) -> dict:
    """Return the tool output as {"result": …}, the shape mapping.py expects.

    Kifli puts that wrapper in structuredContent; the text content holds the bare payload
    (JSON, or occasionally plain text).
    """
    text = next((c.text for c in result.content if getattr(c, "type", None) == "text"), None)
    if result.is_error:
        raise RuntimeError(f"Kifli tool {tool} failed: {text or result}")
    structured = getattr(result, "structured_content", None)
    if isinstance(structured, dict) and "result" in structured:
        return structured
    if text is None:
        raise RuntimeError(f"Kifli tool {tool} returned no content")
    try:
        return {"result": json.loads(text)}
    except json.JSONDecodeError:
        return {"result": text}


class McpKifliGateway:
    def __init__(self, storage_path: str, server_url: str = MCP_URL):
        self.storage = FileTokenStorage(storage_path)
        self.server_url = server_url
        self._login_task: asyncio.Task | None = None
        self._callback: asyncio.Future[AuthorizationCodeResult] | None = None

    # --- OAuth -------------------------------------------------------------------------------

    async def login_url(self) -> str | None:
        """Start the authorization flow and return Kifli's authorize URL (None if it finished without one)."""
        if self._login_task and not self._login_task.done():
            self._login_task.cancel()
        loop = asyncio.get_running_loop()
        url_future: asyncio.Future[str] = loop.create_future()
        self._callback = callback = loop.create_future()

        async def redirect_handler(url: str) -> None:
            if not url_future.done():
                url_future.set_result(with_ui_locale(url))

        async def callback_handler() -> AuthorizationCodeResult:
            return await asyncio.wait_for(callback, LOGIN_TIMEOUT)

        provider = OAuthClientProvider(
            server_url=self.server_url, client_metadata=CLIENT_METADATA,
            storage=_FreshLoginStorage(self.storage),
            redirect_handler=redirect_handler, callback_handler=callback_handler,
        )

        async def run() -> None:
            async with self._session(provider):
                pass

        self._login_task = asyncio.create_task(run())
        done, _ = await asyncio.wait({url_future, self._login_task}, return_when=asyncio.FIRST_COMPLETED)
        if url_future in done:
            return url_future.result()
        self._login_task.result()  # re-raises a failure in discovery/registration
        return None

    async def handle_callback(self, code: str, state: str | None, iss: str | None = None) -> None:
        if self._callback is None or self._login_task is None:
            raise RuntimeError("no Kifli login in progress")
        if not self._callback.done():
            self._callback.set_result(AuthorizationCodeResult(code=code, state=state, iss=iss))
        try:
            await self._login_task
        finally:
            self._callback = self._login_task = None

    # --- MCP session -------------------------------------------------------------------------

    def _api_provider(self) -> OAuthClientProvider:
        async def redirect_handler(url: str) -> None:
            # Refresh failed or the token was rejected: the user has to press Connect again.
            self.storage.clear_tokens()
            raise _NeedsLogin()

        async def callback_handler() -> AuthorizationCodeResult:
            raise _NeedsLogin()

        return OAuthClientProvider(
            server_url=self.server_url, client_metadata=CLIENT_METADATA, storage=self.storage,
            redirect_handler=redirect_handler, callback_handler=callback_handler,
        )

    @asynccontextmanager
    async def _session(self, provider: OAuthClientProvider):
        async with httpx2.AsyncClient(auth=provider, timeout=httpx2.Timeout(30, read=120)) as http:
            async with streamable_http_client(self.server_url, http_client=http) as (read, write):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    yield session

    async def _call(self, tool: str, arguments: dict) -> dict:
        if not self.storage.has_tokens():
            raise KifliNotConnected()
        try:
            async with self._session(self._api_provider()) as session:
                result = await session.call_tool(tool, arguments)
        except Exception as exc:
            if not self.storage.has_tokens():
                raise KifliNotConnected() from exc
            raise
        return _unwrap(tool, result)

    # --- KifliGateway ------------------------------------------------------------------------

    async def is_connected(self) -> bool:
        return self.storage.has_tokens()

    async def search(self, keyword: str) -> list[KifliProduct]:
        raw = await self._call("batch_search_products", {
            "queries": [{"keyword": keyword, "include_fields": SEARCH_FIELDS}],
            "context": "Find a grocery product for a recipe ingredient.",
        })
        return map_search_result(raw)[:5]

    async def get_products(self, ids: list[int]) -> dict[int, KifliProduct]:
        if not ids:
            return {}
        raw = await self._call("get_product_details", {
            "product_ids": ids,
            "include_description": True,
            "context": "Look up product details for recipe ingredients.",
        })
        return map_product_details(raw)

    async def add_to_cart(self, items: list[tuple[int, int]]) -> None:
        await self._call("add_items_to_cart", {
            "items": [{"productId": pid, "quantity": qty} for pid, qty in items],
            "context": "Add recipe ingredients to cart.",
        })

    async def checkout_url(self) -> str:
        raw = await self._call("get_checkout_link", {"context": "Open the cart to check out."})
        return hungarian_kifli_url(extract_checkout_url(raw))
