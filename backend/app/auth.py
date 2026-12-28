import hmac

from fastapi import Header, HTTPException, Request

from . import config
from .crypto import create_token, verify_token


def login(password: str) -> str:
    if config.APP_PASSWORD and not hmac.compare_digest(password or "", config.APP_PASSWORD):
        raise HTTPException(status_code=401, detail="Wrong password")
    return create_token()


def require_auth(request: Request) -> None:
    if not config.APP_PASSWORD:
        return
    auth = request.headers.get("authorization", "")
    token = ""
    if auth.lower().startswith("bearer "):
        token = auth[7:].strip()
    elif request.query_params.get("token"):
        token = request.query_params["token"]
    if not token or not verify_token(token):
        raise HTTPException(status_code=401, detail="Not authenticated")
