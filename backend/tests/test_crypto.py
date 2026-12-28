import time

import pytest

from app import crypto


def test_encrypt_roundtrip():
    enc = crypto.encrypt_secret("super-secret")
    assert enc != "super-secret"
    assert crypto.decrypt_secret(enc) == "super-secret"
    assert crypto.encrypt_secret("") == ""
    assert crypto.decrypt_secret("") == ""


def test_tokens():
    t = crypto.create_token("user", ttl=60)
    assert crypto.verify_token(t)
    assert not crypto.verify_token(t + "x")
    assert not crypto.verify_token("garbage")
    expired = crypto.create_token("user", ttl=-1)
    assert not crypto.verify_token(expired)


@pytest.mark.parametrize("pw", ["", "wrong", "testpass12"])
def test_login_rejects_bad_password(client, pw):
    r = client.post("/auth/login", json={"password": pw})
    assert r.status_code == 401


def test_auth_required(client):
    assert client.get("/health").status_code == 200
    assert client.get("/markets").status_code == 401
    assert client.get("/keys").status_code == 401
    assert client.get("/agent/status").status_code == 401


def test_open_mode_without_password(client, monkeypatch):
    from app import config

    monkeypatch.setattr(config, "APP_PASSWORD", "")
    h = client.get("/health").json()
    assert h["auth_required"] is False
    assert client.get("/keys").status_code == 200
    r = client.post("/auth/login", json={"password": ""})
    assert r.status_code == 200 and r.json()["token"]
