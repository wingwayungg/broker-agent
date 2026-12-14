"""Who is calling: the identity the Next.js server signs onto each request.

Accounts and sessions live in the Next.js app (frontend/app/_lib/identity.ts).
Every request it makes here carries `X-Auth`, a short-lived HS256 JWT whose
`sub` is `user:<id>` for a logged-in user or `guest:<uuid>` for a browser
without one (its guest cookie). Signed rather than a plain header so the check
holds even if this port were ever reachable from outside: the browser never
talks to this API directly, and the proxy drops any `X-Auth` it sends.
"""

import re
from typing import Annotated

import jwt
from fastapi import Depends, Header, HTTPException

from app.config import settings

_PRINCIPAL = re.compile(r"(user|guest):[A-Za-z0-9_-]{1,64}")


def caller(x_auth: Annotated[str | None, Header()] = None) -> str:
    if not x_auth:
        raise HTTPException(401, "Missing identity")
    try:
        claims = jwt.decode(
            x_auth,
            settings.internal_auth_secret,
            algorithms=["HS256"],
            options={"require": ["exp", "sub"]},
        )
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid identity") from None
    sub = claims["sub"]
    if not isinstance(sub, str) or not _PRINCIPAL.fullmatch(sub):
        raise HTTPException(401, "Invalid identity")
    return sub


Caller = Annotated[str, Depends(caller)]
