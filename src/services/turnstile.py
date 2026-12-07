"""Verificación server-side de Cloudflare Turnstile (siteverify).

Contrato: el token del widget se canjea UNA vez contra siteverify y se exige
success == true, la acción esperada y un hostname del allowlist. Cualquier
error de red, status no-2xx o body no-JSON RECHAZA (fail closed): un
siteverify caído no puede convertirse en un login sin desafío.
"""

import logging

import httpx

logger = logging.getLogger(__name__)

SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
SITEVERIFY_TIMEOUT_S = 10.0
MAX_TOKEN_LENGTH = 2048


async def verify_turnstile_token(
    token: object,
    *,
    secret: str,
    remoteip: str | None,
    expected_action: str,
    allowed_hostnames: set[str],
) -> bool:
    if not isinstance(token, str) or not 1 <= len(token) <= MAX_TOKEN_LENGTH:
        return False
    if not allowed_hostnames:
        return False

    data = {"secret": secret, "response": token}
    if remoteip:
        data["remoteip"] = remoteip
    try:
        async with httpx.AsyncClient(timeout=SITEVERIFY_TIMEOUT_S) as client:
            response = await client.post(SITEVERIFY_URL, data=data)
        response.raise_for_status()
        result = response.json()
    except Exception:
        # Sin exc_info a propósito: el request lleva el secret en el body.
        logger.warning("Turnstile siteverify falló (red, status o JSON) — se rechaza el login")
        return False

    if not isinstance(result, dict):
        return False
    return (
        result.get("success") is True
        and result.get("action") == expected_action
        and result.get("hostname") in allowed_hostnames
    )
