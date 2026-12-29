import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const AuthContext = createContext(null);

const readError = (data, fallback) => {
  const detail = data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d) => d?.msg).filter(Boolean).join(", ") || fallback;
  return fallback;
};

async function postJson(path, body) {
  const res = await fetch(`${BACKEND_URL}/api/auth${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(readError(data, "Something went wrong. Please try again."));
  return data;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const started = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/auth/me`, { credentials: "include" });
      if (!res.ok) throw new Error("Not signed in");
      const data = await res.json();
      setUser(data);
      return data;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    refresh();
  }, [refresh]);

  const login = useCallback(async ({ email, password }) => {
    const data = await postJson("/login", { email, password });
    setUser(data.user);
    setLoading(false);
    return data.user;
  }, []);

  const register = useCallback(async ({ name, email, password }) => {
    const data = await postJson("/register", { name: name?.trim() || undefined, email, password });
    setUser(data.user);
    setLoading(false);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    setUser(null);
    try {
      await postJson("/logout", {});
    } catch {
      // Drop local state even if the server is unreachable.
    }
  }, []);

  const clearSession = useCallback(() => setUser(null), []);

  const value = useMemo(
    () => ({ user, loading, login, register, logout, refresh, clearSession }),
    [user, loading, login, register, logout, refresh, clearSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
