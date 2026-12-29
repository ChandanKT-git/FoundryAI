import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";

const FIELD_CLASS =
  "h-10 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-[#00F0FF]/50 focus:outline-none focus:ring-1 focus:ring-[#00F0FF]/40";

export default function SignIn() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(err.message || "Could not sign in.");
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-md">
      <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl backdrop-blur-md">
        <p className="font-mono text-xs uppercase tracking-widest text-[#00F0FF]">// welcome back</p>
        <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-white">Sign in to FoundryAI</h1>
        <p className="mt-1 text-sm text-slate-400">Continue to your projects and workspaces.</p>

        <form className="mt-7 space-y-4" onSubmit={onSubmit} noValidate>
          {error && (
            <div data-testid="auth-error" role="alert" className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {error}
            </div>
          )}
          <div className="space-y-1.5">
            <label htmlFor="signin-email" className="font-mono text-[11px] uppercase tracking-widest text-slate-400">Email</label>
            <input id="signin-email" data-testid="signin-email" type="email" autoComplete="email" placeholder="you@example.com"
              value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD_CLASS} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="signin-password" className="font-mono text-[11px] uppercase tracking-widest text-slate-400">Password</label>
            <input id="signin-password" data-testid="signin-password" type="password" autoComplete="current-password" placeholder="••••••••"
              value={password} onChange={(e) => setPassword(e.target.value)} className={FIELD_CLASS} />
          </div>
          <button data-testid="signin-submit" type="submit" disabled={submitting}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#00F0FF] text-sm font-semibold text-[#0B0F17] transition-shadow hover:shadow-[0_0_20px_rgba(0,240,255,0.4)] disabled:cursor-not-allowed disabled:opacity-60">
            {submitting ? (<><Loader2 className="h-4 w-4 animate-spin" /> Signing in…</>) : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-400">
          New to FoundryAI? <Link to="/sign-up" className="text-[#00F0FF] hover:underline">Create an account</Link>
        </p>
      </div>
    </div>
  );
}
