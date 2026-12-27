from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Request, Response
from pydantic import BaseModel, EmailStr, StringConstraints
from sqlalchemy import delete, or_, select
from sqlalchemy.exc import IntegrityError

from .. import mail
from ..config import get_settings
from ..db import utcnow
from ..deps import COOKIE, Db, MaybeMe, Me
from ..errors import ApiError, conflict
from ..models import PasswordReset, User, UserSession
from ..security import (
    client_ip,
    hash_password,
    limiter,
    needs_rehash,
    new_token,
    token_hash,
    verify_password,
)
from ..views import user_view

router = APIRouter(prefix="/api/auth", tags=["auth"])

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Password = Annotated[str, StringConstraints(min_length=8, max_length=200)]


class SignUp(BaseModel):
    name: Name
    email: EmailStr
    password: Password


class SignIn(BaseModel):
    login: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=190)]
    password: Annotated[str, StringConstraints(max_length=200)]


class ProfileEdit(BaseModel):
    name: Name | None = None
    email: EmailStr | None = None
    current_password: str | None = None
    new_password: Password | None = None


class Forgot(BaseModel):
    email: EmailStr


class Reset(BaseModel):
    token: str
    password: Password


def _sign_in(db: Db, response: Response, user: User) -> None:
    s = get_settings()
    token = new_token()
    age = timedelta(days=s.session_days)
    db.execute(delete(UserSession).where(UserSession.expires_at < utcnow()))
    db.add(UserSession(token_hash=token_hash(token), user_id=user.id, expires_at=utcnow() + age))
    response.set_cookie(
        COOKIE,
        token,
        max_age=int(age.total_seconds()),
        httponly=True,
        secure=s.cookie_secure,
        samesite="lax",
        path="/",
    )


@router.post("/signup", status_code=201)
def signup(body: SignUp, request: Request, response: Response, db: Db):
    limiter.check(f"signup:{client_ip(request)}", 10, 3600)
    user = User(name=body.name, email=body.email.lower(), password_hash=hash_password(body.password))
    db.add(user)
    try:
        db.flush()
    except IntegrityError as err:
        raise conflict("email_taken", "An account with this email already exists.") from err
    _sign_in(db, response, user)
    db.commit()
    return user_view(user)


@router.post("/login")
def login(body: SignIn, request: Request, response: Response, db: Db):
    name = body.login.lower()
    limiter.check(f"login-ip:{client_ip(request)}", 50, 900)
    limiter.check(f"login:{client_ip(request)}:{name}", 8, 900)
    user = db.scalar(select(User).where(or_(User.email == name, User.username == body.login)))
    if not verify_password(body.password, user.password_hash if user else None) or not user:
        raise ApiError(401, "wrong_login", "The email or password is not right.")
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)
    _sign_in(db, response, user)
    db.commit()
    return user_view(user)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: Db):
    token = request.cookies.get(COOKIE)
    if token:
        db.execute(delete(UserSession).where(UserSession.token_hash == token_hash(token)))
        db.commit()
    response.delete_cookie(COOKIE, path="/")


@router.get("/me")
def me(user: MaybeMe):
    return {"user": user_view(user) if user else None}


@router.patch("/me")
def edit_me(body: ProfileEdit, request: Request, user: Me, db: Db):
    email = body.email.lower() if body.email else None
    if body.new_password or (email and email != user.email):
        limiter.check(f"confirm:{user.id}", 8, 900)
        if not verify_password(body.current_password or "", user.password_hash):
            raise ApiError(403, "wrong_password", "Enter your current password to change this.")
    if body.name:
        user.name = body.name
    if email:
        user.email = email
    if body.new_password:
        user.password_hash = hash_password(body.new_password)
        keep = token_hash(request.cookies.get(COOKIE, ""))
        db.execute(delete(UserSession).where(UserSession.user_id == user.id, UserSession.token_hash != keep))
    try:
        db.commit()
    except IntegrityError as err:
        raise conflict("email_taken", "An account with this email already exists.") from err
    return user_view(user)


@router.post("/forgot", status_code=202)
def forgot(body: Forgot, request: Request, tasks: BackgroundTasks, db: Db):
    if not mail.configured():
        raise ApiError(503, "email_off", "Password reset by email is not available yet.")
    limiter.check(f"forgot:{client_ip(request)}", 5, 3600)
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user:
        token = new_token()
        db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
        db.add(
            PasswordReset(
                token_hash=token_hash(token), user_id=user.id, expires_at=utcnow() + timedelta(hours=1)
            )
        )
        db.commit()
        # The token sits after '#', so it never reaches server logs.
        link = f"{get_settings().site_url.rstrip('/')}/reset#{token}"
        text = f"Hi {user.name},\n\nSet a new password here within one hour:\n{link}\n\n"
        text += "If you did not ask for this, ignore this email."
        tasks.add_task(mail.send, user.email, "Set a new password", text)
    # The same answer either way, so nobody can test which emails have accounts.
    return {"ok": True}


@router.post("/reset")
def reset(body: Reset, request: Request, response: Response, db: Db):
    limiter.check(f"reset:{client_ip(request)}", 10, 3600)
    found = db.get(PasswordReset, token_hash(body.token))
    if not found or found.expires_at < utcnow():
        raise ApiError(400, "bad_link", "This link has expired. Ask for a new one.")
    user = db.get(User, found.user_id)
    user.password_hash = hash_password(body.password)
    db.delete(found)
    db.execute(delete(UserSession).where(UserSession.user_id == user.id))
    _sign_in(db, response, user)
    db.commit()
    return user_view(user)
