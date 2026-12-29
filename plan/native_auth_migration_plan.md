# Migration Plan: Remove Clerk & Move to Native Authentication

## Goal Description

Remove all external Clerk authentication dependencies (`@clerk/react`, `@clerk/ui`, `backend/clerk_auth.py`, `tests/clerk_token.py`) so **FoundryAI** runs completely self-contained with zero third-party auth keys.

Replace Clerk with **native email/password authentication** backed by:
- **MongoDB** (`users` collection, reusing the existing Motor async client)
- **bcrypt** password hashing (`bcrypt==4.1.3` — already in `backend/requirements.txt`)
- **HS256 JWTs** via **PyJWT** (`PyJWT==2.15.1` — already in `backend/requirements.txt`)
- **Pydantic email validation** (`email-validator==2.3.0` — already in `backend/requirements.txt`)

This migration:
1. **Requires zero new dependencies** on the backend and **removes 2 frontend packages** (`@clerk/react`, `@clerk/ui`).
2. **Preserves the existing `user["user_id"]` contract** across `backend/server.py`, keeping per-user project ownership, isolation, and all project/chat/test/runtime routes intact without invasive rewrites.
3. **Eliminates the blank-screen startup bug** where unconfigured Clerk blocked rendering of even the public Landing page (`/`).

---

## User Review Required

> [!IMPORTANT]
> **Existing MongoDB data ownership:** Any existing documents in `projects`, `versions`, `messages`, or `test_runs` keyed by old Clerk `user_id` strings (`user_...`) will **not** automatically match newly registered native UUID `user_id` values unless manually reassigned.

> [!IMPORTANT]
> **Auth transport & CORS requirement:** The plan uses `HttpOnly; SameSite=Lax` cookies (`foundry_session`) for the browser frontend **and** supports `Authorization: Bearer <token>` headers for API/pytest clients. Because `allow_credentials=True` is incompatible with `Access-Control-Allow-Origin: *`, `CORS_ORIGINS` must explicitly list frontend origins (e.g., `http://localhost:3000,http://localhost:3001`).

> [!WARNING]
> **Scope of initial auth features:** This migration implements **Register**, **Sign In**, **Sign Out**, **Session Persistence** (`GET /api/auth/me`), and **Protected Routes**. Email verification, password reset via email, and OAuth/social login are **out of scope** unless explicitly requested.

---

## Open Questions

> [!NOTE]
> Please confirm your preference on these two points before implementation begins:
> 1. **`AUTH_SECRET_KEY` behavior when unset:** Should the backend **fail fast** if `AUTH_SECRET_KEY` is missing, or **auto-generate an ephemeral dev secret with a startup warning**? *(Recommended: ephemeral dev fallback with a clear warning log, plus an explicit `AUTH_SECRET_KEY` in `backend/.env` so sessions survive restarts.)*
> 2. **Legacy Clerk data reassignment:** Do you need a one-off CLI script to reassign any existing MongoDB projects from an old Clerk `user_id` to a new native user email?

---

## Architecture Overview

```mermaid
sequenceDiagram
    participant U as Browser (React)
    participant A as AuthProvider / api.js
    participant B as FastAPI (/api/auth + server.py)
    participant DB as MongoDB (users, projects)

    Note over U,A: Initial App Load (Never blocks /)
    A->>B: GET /api/auth/me (withCredentials: true)
    alt Valid foundry_session cookie or Bearer JWT
        B-->>A: 200 { id, email, name, created_at }
        A-->>U: Set user state (Home redirects to /dashboard)
    else Missing / invalid / expired token
        B-->>A: 401 Not signed in
        A-->>U: user = null (Landing renders immediately; /dashboard redirects to /sign-in)
    end

    Note over U,DB: Register / Sign In
    U->>A: Submit email + password (+ optional name)
    A->>B: POST /api/auth/register or /api/auth/login
    B->>DB: Find/insert user (bcrypt hash/verify)
    B-->>A: 200/201 { user, access_token } + Set-Cookie: foundry_session; HttpOnly; SameSite=Lax
    A-->>U: Update user state -> navigate("/dashboard")

    Note over U,DB: Protected API Requests
    U->>B: /api/projects... (Cookie auto-sent or Authorization: Bearer)
    B->>B: require_user() verifies HS256 JWT (Bearer first, then cookie)
    B->>DB: Query scoped by user["user_id"]
    B-->>U: 200 JSON response

    Note over U,B: Sign Out
    U->>A: Click Sign out in UserMenu
    A->>B: POST /api/auth/logout
    B-->>A: 200 + Clear-Cookie: foundry_session
    A-->>U: user = null -> navigate("/")
```

---

## Proposed Changes

### 1. Backend Authentication

#### [NEW] `backend/auth.py`
Self-contained FastAPI auth router and dependency module replacing `backend/clerk_auth.py`.

**MongoDB `users` collection schema:**
```json
{
  "id": "uuid4 string",
  "email": "lowercased, trimmed email string (unique)",
  "name": "display name string (defaults to email local-part)",
  "password_hash": "bcrypt hash string (utf-8)",
  "created_at": "ISO-8601 UTC timestamp",
  "updated_at": "ISO-8601 UTC timestamp"
}
```

**Environment variables:**
| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `AUTH_SECRET_KEY` | Ephemeral dev secret (with warning) or required | HS256 JWT signing secret (use >= 32 random bytes) |
| `AUTH_TOKEN_TTL_HOURS` | `168` (7 days) | Access token & cookie lifetime |
| `AUTH_COOKIE_SECURE` | `false` | Set `true` behind HTTPS in production |

**Endpoints & dependency contract:**
- `POST /api/auth/register`
  - Body: `RegisterIn(email: EmailStr, password: str [min_length=8, max_length=128], name: Optional[str] = None [max_length=80])`
  - Checks uniqueness on lowercased `email` -> `409 Conflict` if already exists (also catches `DuplicateKeyError`).
  - Hashes password with `bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt())`.
  - Sets `foundry_session` cookie (`httponly=True`, `samesite="lax"`, `secure=_COOKIE_SECURE`, `max_age=ttl_seconds`, `path="/"`).
  - Returns `201 Created`: `{"user": {"id", "email", "name", "created_at"}, "access_token": "<jwt>", "token_type": "bearer"}`.
- `POST /api/auth/login`
  - Body: `LoginIn(email: EmailStr, password: str [min_length=1, max_length=128])`
  - Verifies password with `bcrypt.checkpw(...)`; returns `401 Invalid email or password` for both unknown email and wrong password (prevents account enumeration).
  - Sets `foundry_session` cookie and returns `200 OK`: `{"user": ..., "access_token": "<jwt>", "token_type": "bearer"}`.
- `POST /api/auth/logout`
  - Deletes `foundry_session` cookie (`path="/"`, `samesite="lax"`, `httponly=True`).
  - Returns `200 OK`: `{"ok": true}`.
- `GET /api/auth/me`
  - Depends on `require_user`; returns `200 OK`: `{"id": user["user_id"], "email": user["email"], "name": user["name"], "created_at": ...}` (or `401`).
- `require_user(request: Request) -> dict`
  - Checks `Authorization: Bearer <token>` first, then `request.cookies.get("foundry_session", "")`.
  - Decodes HS256 JWT with `PyJWT` (`algorithms=["HS256"]`, `options={"require": ["sub", "exp"]}`).
  - Returns `{"user_id": claims["sub"], "email": claims.get("email", ""), "name": claims.get("name", ""), "claims": claims}`.
  - Raises `401` on missing, invalid, or expired token.

```python
# Core structure for backend/auth.py
COOKIE_NAME = "foundry_session"
ALGORITHM = "HS256"

auth_router = APIRouter(prefix="/api/auth", tags=["auth"])
_db = None

def init_auth(db) -> None:
    global _db
    _db = db

def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

def verify_password(password: str, password_hash: str) -> bool:
    return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))

def create_access_token(user: dict) -> str:
    now = datetime.now(timezone.utc)
    ttl_hours = int(os.environ.get("AUTH_TOKEN_TTL_HOURS", "168"))
    payload = {
        "sub": user["id"],
        "email": user["email"],
        "name": user["name"],
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=ttl_hours)).timestamp()),
    }
    return jwt.encode(payload, _secret_key(), algorithm=ALGORITHM)
```

---

#### [DELETE] `backend/clerk_auth.py`
Remove Clerk config endpoint (`/api/clerk/config`), Clerk production proxy (`/api/__clerk/*`), and Clerk JWKS verification.

---

#### [MODIFY] `backend/server.py`
Minimal, targeted updates:
- Replace `from clerk_auth import clerk_router, require_user` (lines 20-25) with:
  ```python
  try:  # launched as `backend.server` (the default)
      from backend.auth import auth_router, init_auth, require_user
      from backend import engine, sandbox, diffs, runtime
  except ModuleNotFoundError:  # launched from inside backend/ as `server`
      from auth import auth_router, init_auth, require_user
      import engine
      import sandbox
      import diffs
      import runtime
  ```
- Call `init_auth(db)` after creating `db`.
- Add `users` collection indexes to `INDEXES`:
  ```python
  "users": [
      IndexModel([("id", ASCENDING)], name="id", unique=True),
      IndexModel([("email", ASCENDING)], name="email", unique=True),
  ],
  ```
- Replace `app.include_router(clerk_router)` (line 514) with `app.include_router(auth_router)`.
- Update CORS default from `"*"` to explicit local origins so `allow_credentials=True` works cleanly for `HttpOnly` cookies:
  ```python
  allow_origins=[o.strip() for o in os.environ.get("CORS_ORIGINS", "http://localhost:3000,http://localhost:3001").split(",") if o.strip()],
  ```
- Wrap the startup DB cleanup queries (`test_runs.update_many`, `projects.find`, `messages.update_many` around lines 543-552) in a `try/except Exception` log block so Uvicorn doesn't crash hard on transient MongoDB startup delays.

---

#### [MODIFY] `backend/.env.example` & `backend/.env`
Replace Clerk keys with native auth configuration:
```diff
-# Clerk Authentication (https://clerk.com)
-CLERK_PUBLISHABLE_KEY=pk_test_your_publishable_key
-CLERK_SECRET_KEY=sk_test_your_secret_key
+# Native Authentication
+# Generate with: python3 -c "import secrets; print(secrets.token_urlsafe(32))"
+AUTH_SECRET_KEY=change-me-to-a-long-random-secret
+AUTH_TOKEN_TTL_HOURS=168
+AUTH_COOKIE_SECURE=false
...
-# Optional comma-separated allowed CORS origins (defaults to *)
-CORS_ORIGINS=http://localhost:3000
+# Comma-separated allowed CORS origins (explicit origins required for HttpOnly cookies)
+CORS_ORIGINS=http://localhost:3000,http://localhost:3001
```

---

### 2. Frontend Authentication & UI

#### [MODIFY] `frontend/package.json`
Remove `@clerk/react` and `@clerk/ui`, then run `npm install` to update `frontend/package-lock.json`.

---

#### [DELETE] `frontend/src/components/auth/ClerkAuthProvider.jsx`
No longer needed once Clerk is removed.

---

#### [NEW] `frontend/src/components/auth/AuthProvider.jsx`
Provides React auth context without ever blocking public routes:
- Exposes `{ user, loading, login, register, logout, refresh }`.
- Calls `GET ${BACKEND_URL}/api/auth/me` **once** on mount with `withCredentials: true` (no 20-retry polling loop).
- `login({ email, password })` -> `POST /api/auth/login`, sets `user`, returns user.
- `register({ name, email, password })` -> `POST /api/auth/register`, sets `user`, returns user.
- `logout()` -> `POST /api/auth/logout`, clears `user` state.
- `clearSession()` -> clears `user` state locally (used by `api.js` 401 interceptor).
- Renders `{children}` immediately so `/` (Landing) displays with zero delay.

---

#### [NEW] `frontend/src/components/auth/UserMenu.jsx`
Replaces Clerk's `<UserButton />` in `Dashboard.jsx`, built using the already-installed `@radix-ui/react-dropdown-menu` primitive:
- Trigger button: circular avatar showing user initials (`#00F0FF` ring accent on hover, accessible `aria-label="User menu"`).
- Dropdown content: user name, email, separator, and **Sign out** action calling `logout()` and navigating to `/`.

---

#### [NEW] `frontend/src/pages/SignIn.jsx` & [NEW] `frontend/src/pages/SignUp.jsx`
Styled dark obsidian cards matching `design_guidelines.json` (`bg-slate-900/90 border border-slate-800 backdrop-blur-md rounded-xl p-8 shadow-2xl`) wrapped inside existing `AuthShell.jsx`:
- **`SignIn.jsx`**: Email & password fields, inline error banner, disabled submit button with spinner while submitting, link to `/sign-up`. Navigates to `/dashboard` on success.
- **`SignUp.jsx`**: Optional display name, email, password (min 8 chars), confirm password check, inline validation & API error banner (e.g., duplicate email 409), link to `/sign-in`. Navigates to `/dashboard` on success.
- Both include `data-testid` attributes (`signin-email`, `signin-password`, `signin-submit`, `signup-name`, `signup-email`, `signup-password`, `signup-submit`, `auth-error`).

---

#### [MODIFY] `frontend/src/App.js`
Replace `@clerk/react` imports (`Show`, `SignIn`, `SignUp`) and `ClerkAuthProvider` with native auth:
```jsx
import { AuthProvider, useAuth } from "@/components/auth/AuthProvider";
import SignIn from "@/pages/SignIn";
import SignUp from "@/pages/SignUp";

const Protected = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return <div className="grid min-h-screen place-items-center bg-[#0B0F17] font-mono text-xs text-slate-500">Checking session…</div>;
  }
  return user ? children : <Navigate to="/sign-in" replace />;
};

const Home = () => {
  const { user, loading } = useAuth();
  if (!loading && user) return <Navigate to="/dashboard" replace />;
  return <Landing />;
};
```
Wrap `<Routes>` in `<AuthProvider>` instead of `<ClerkAuthProvider>`, with:
- `<Route path="/sign-in/*" element={<AuthShell><SignIn /></AuthShell>} />`
- `<Route path="/sign-up/*" element={<AuthShell><SignUp /></AuthShell>} />`

---

#### [MODIFY] `frontend/src/lib/api.js`
Remove `@clerk/react` `useAuth` and switch Axios to cookie-based credentials with 401 session-clear handling:
```js
import { useMemo } from "react";
import axios from "axios";
import { useAuth } from "@/components/auth/AuthProvider";

export const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export function useApi() {
  const { clearSession } = useAuth();
  return useMemo(() => {
    const inst = axios.create({ baseURL: API, withCredentials: true });
    inst.interceptors.response.use(
      (res) => res,
      (err) => {
        if (err?.response?.status === 401) clearSession();
        return Promise.reject(err);
      }
    );
    return inst;
  }, [clearSession]);
}
```

---

#### [MODIFY] `frontend/src/pages/Dashboard.jsx`
- Replace `import { UserButton } from "@clerk/react";` with `import { UserMenu } from "@/components/auth/UserMenu";`.
- Replace `<UserButton />` (line 63) with `<UserMenu />`.

---

### 3. Tests & Documentation

#### [DELETE] `tests/clerk_token.py`
Remove Clerk test-token helper script.

---

#### [MODIFY] `backend/tests/conftest.py`
Replace subprocess calls to `tests/clerk_token.py` with native `/api/auth/register` (falling back to `/api/auth/login` if email already exists):
```python
def _token(email: str, password: str = "TestPassword123!") -> str:
    r = requests.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": password, "name": email.split("@")[0]})
    if r.status_code == 409:
        r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": password})
    r.raise_for_status()
    return r.json()["access_token"]
```
Use `forge.a@example.com` and `forge.b@example.com` for `token_a` / `token_b`.

---

#### [NEW] `backend/tests/test_auth.py`
Comprehensive test coverage for native auth:
1. Register new user -> `201`, sets `foundry_session` cookie, returns `user` + `access_token` (and never returns `password_hash`).
2. Duplicate email registration (case-insensitive) -> `409`.
3. Short password (< 8 chars) or invalid email -> `422`.
4. Login with valid credentials -> `200`, sets cookie, returns `access_token`.
5. Login with wrong password / unknown email -> `401`.
6. `GET /api/auth/me` succeeds with `HttpOnly` cookie session AND with `Authorization: Bearer <token>`.
7. `GET /api/auth/me` without auth or with tampered/expired JWT -> `401`.
8. `POST /api/auth/logout` clears cookie, subsequent session-based `/api/auth/me` -> `401`.

---

#### [MODIFY] `backend/tests/test_foundry_runtime.py` & `backend/tests/test_foundry_diff_tests.py`
- In `test_foundry_runtime.py` (line 251): replace `"CLERK_SECRET_KEY"` with `"AUTH_SECRET_KEY"` in the sandbox env-leak check tuple.
- In `test_foundry_diff_tests.py` (line 130): replace `"CLERK" not in keys` with `"AUTH_SECRET" not in keys` (keeping `"MONGO" not in keys and "KEY" not in keys`).

---

#### [MODIFY] `README.md`
Update Authentication bullet, Tech Stack, Project Structure (`auth.py` instead of `clerk_auth.py`, remove `tests/clerk_token.py`), Prerequisites (remove Clerk account requirement), and local run instructions.

---

## Verification Plan

### Automated Tests
1. **Backend unit, auth, and API tests** (with MongoDB and backend running on port `8001`):
   ```bash
   cd backend && ./venv/bin/pytest tests/test_unit.py tests/test_auth.py tests/test_foundry_api.py -v
   ```
2. **Frontend production build** (confirms zero broken `@clerk/*` imports):
   ```bash
   cd frontend && npm run build
   ```
3. **Clerk removal grep check**:
   ```bash
   grep -rn -i --exclude-dir=node_modules --exclude-dir=venv --exclude-dir=.git --exclude=package-lock.json "clerk" .
   ```
   Confirm zero remaining references in source code, dependencies, or `.env` files. *(Historical notes in `plan/plan.md` or `memory/PRD.md` can optionally be updated or left as archive.)*

### Browser E2E Verification
With MongoDB (`27017`), FastAPI (`8001`), and React (`3001`) running, verify via the browser subagent:
1. `/` (Landing) renders immediately when signed out — no blank screen, no polling loop, zero console errors.
2. Visiting `/dashboard` while signed out redirects cleanly to `/sign-in`.
3. `/sign-up` creates a new account, sets the `foundry_session` `HttpOnly` cookie, and redirects to `/dashboard`.
4. Reloading `/dashboard` preserves the authenticated session via `GET /api/auth/me`.
5. Signing out from `UserMenu` clears the cookie and redirects to `/`.
6. `/sign-in` logs back in with the newly created credentials and accesses `/dashboard` and `/p/:id` Workspace.
7. Verify responsive layout of `/`, `/sign-in`, `/sign-up`, and `/dashboard` on desktop and mobile widths.
