"""verify_turnstile_token: contrato de siteverify con la red mockeada (pytest-httpx)."""

import httpx
import pytest

from src.services.turnstile import SITEVERIFY_URL, verify_turnstile_token

HOSTS = {"geospectrum.org", "www.geospectrum.org"}


async def _verify(token="tok", remoteip="203.0.113.7"):
    return await verify_turnstile_token(
        token, secret="s3cr3t", remoteip=remoteip, expected_action="login", allowed_hostnames=HOSTS
    )


def _ok(**overrides):
    return {"success": True, "action": "login", "hostname": "geospectrum.org", **overrides}


async def test_success_sends_secret_token_and_ip(httpx_mock):
    httpx_mock.add_response(url=SITEVERIFY_URL, method="POST", json=_ok())
    assert await _verify() is True
    body = httpx_mock.get_request().content.decode()
    assert "secret=s3cr3t" in body and "response=tok" in body and "remoteip=203.0.113.7" in body


@pytest.mark.parametrize(
    "result",
    [
        _ok(success=False),
        _ok(action="signup"),
        _ok(hostname="evil.example"),
        _ok(hostname="localhost"),
        {"action": "login", "hostname": "geospectrum.org"},
        [],
    ],
    ids=["success_false", "wrong_action", "wrong_hostname", "localhost", "no_success", "not_a_dict"],
)
async def test_rejects_bad_result(httpx_mock, result):
    httpx_mock.add_response(url=SITEVERIFY_URL, method="POST", json=result)
    assert await _verify() is False


async def test_network_error_fails_closed(httpx_mock):
    httpx_mock.add_exception(httpx.ConnectTimeout("timeout"))
    assert await _verify() is False


async def test_non_2xx_fails_closed(httpx_mock):
    httpx_mock.add_response(url=SITEVERIFY_URL, method="POST", status_code=500, json=_ok())
    assert await _verify() is False


async def test_non_json_fails_closed(httpx_mock):
    httpx_mock.add_response(url=SITEVERIFY_URL, method="POST", text="<html>")
    assert await _verify() is False


@pytest.mark.parametrize("token", [None, "", 123, "x" * 2049])
async def test_invalid_token_rejected_without_network(httpx_mock, token):
    # pytest-httpx falla el test si sale un request no registrado.
    assert await _verify(token=token) is False


async def test_empty_allowlist_rejects_without_network(httpx_mock):
    assert (
        await verify_turnstile_token(
            "tok", secret="s", remoteip=None, expected_action="login", allowed_hostnames=set()
        )
        is False
    )
