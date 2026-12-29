"""Native email/password authentication: MongoDB `users` collection, bcrypt hashing,
HS256 JWTs, HttpOnly cookie sessions, and the require_user dependency."""

import logging
import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool

COOKIE_NAME = "foundry_session"
ALGORITHM = "HS256"
DEFAULT_TTL_HOURS = 168

logger = logging.getLogger("foundryai")
auth_router = APIRouter(prefix="/api/auth", tags=["auth"])
_db = None
_ephemeral_secret: Optional[str] = None


def init_auth(db) -> None:
    global _db
    _db = db


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _secret_key() -> str:
    global _ephemeral_secret
    key = os.environ.get("AUTH_SECRET_KEY", "").strip()
    if key:
        return key
    if _ephemeral_secret is None:
        _ephemeral_secret = secrets.token_urlsafe(48)
        logger.warning(
            "AUTH_SECRET_KEY is not set; using an ephemeral dev secret. "
            "Sessions will not survive a server restart."
        )
    return _ephemeral_secret


def _ttl_seconds() -> int:
    try:
        hours = int(os.environ.get("AUTH_TOKEN_TTL_HOURS", str(DEFAULT_TTL_HOURS)))
    except ValueError:
        hours = DEFAULT_TTL_HOURS
    return max(1, hours) * 3600


def _cookie_secure() -> bool:
    return os.environ.get("AUTH_COOKIE_SECURE", "false").strip().lower() in ("1", "true", "yes", "on")


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(user: dict) -> str:
    now = datetime.now(timezone.utc)
    ttl_hours = _ttl_seconds() / 3600
    payload = {
        "sub": user["id"],
        "email": user["email"],
        "name": user["name"],
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=ttl_hours)).timestamp()),
    }
    return jwt.encode(payload, _secret_key(), algorithm=ALGORITHM)


def _decode_token(token: str) -> dict:
    try:
        return jwt.decode(
            token,
            _secret_key(),
            algorithms=[ALGORITHM],
            options={"require": ["sub", "exp"]},
        )
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired session")


def require_user(request: Request) -> dict:
    """FastAPI dependency: the signed-in user from `Authorization: Bearer <jwt>`
    (API/tests) or the `foundry_session` HttpOnly cookie (browser)."""
    auth = request.headers.get("authorization", "")
    token = auth[7:].strip() if auth.lower().startswith("bearer ") else request.cookies.get(COOKIE_NAME, "")
    if not token:
        raise HTTPException(status_code=401, detail="Not signed in")
    claims = _decode_token(token)
    return {
        "user_id": claims["sub"],
        "email": claims.get("email", ""),
        "name": claims.get("name", ""),
        "claims": claims,
    }


def _public_user(user: dict) -> dict:
    return {
        "id": user["id"],
        "email": user["email"],
        "name": user.get("name") or user["email"].split("@")[0],
        "created_at": user.get("created_at"),
    }


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=_cookie_secure(),
        max_age=_ttl_seconds(),
        path="/",
    )


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: Optional[str] = Field(default=None, max_length=80)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


@auth_router.post("/register", status_code=201)
async def register(body: RegisterIn, response: Response):
    email = body.email.strip().lower()
    if await _db.users.find_one({"email": email}):
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    name = (body.name or "").strip() or email.split("@")[0]
    t = _now()
    user = {
        "id": str(uuid.uuid4()),
        "email": email,
        "name": name[:80],
        "password_hash": await run_in_threadpool(hash_password, body.password),
        "created_at": t,
        "updated_at": t,
    }
    try:
        await _db.users.insert_one(dict(user))
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    token = create_access_token(user)
    _set_session_cookie(response, token)
    return {"user": _public_user(user), "access_token": token, "token_type": "bearer"}


@auth_router.post("/login")
async def login(body: LoginIn, response: Response):
    email = body.email.strip().lower()
    user = await _db.users.find_one({"email": email})
    valid = user is not None and await run_in_threadpool(verify_password, body.password, user.get("password_hash", ""))
    if not valid:
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = create_access_token(user)
    _set_session_cookie(response, token)
    return {"user": _public_user(user), "access_token": token, "token_type": "bearer"}


@auth_router.post("/logout")
async def logout(response: Response):
    response.delete_cookie(COOKIE_NAME, path="/", httponly=True, samesite="lax", secure=_cookie_secure())
    return {"ok": True}


@auth_router.get("/me")
async def me(user: dict = Depends(require_user)):
    doc = await _db.users.find_one({"id": user["user_id"]}, {"_id": 0})
    if doc:
        return _public_user(doc)
    return {
        "id": user["user_id"],
        "email": user["email"],
        "name": user["name"],
        "created_at": None,
    }
