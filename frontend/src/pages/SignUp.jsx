import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";

const FIELD_CLASS =
  "h-10 w-full rounded-md border border-slate-800 bg-[#0B0F17] px-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-[#00F0FF]/50 focus:outline-none focus:ring-1 focus:ring-[#00F0FF]/40";

export default function SignUp() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    if (!email.trim()) {
      setError("Enter your email address.");
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      await register({ name, email: email.trim(), password });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(err.message || "Could not create your account.");
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-md">
      <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl backdrop-blur-md">
        <p className="font-mono text-xs uppercase tracking-widest text-[#00F0FF]">// get started</p>
        <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-white">Create your account</h1>
        <p className="mt-1 text-sm text-slate-400">Start building apps from a single sentence.</p>

        <form className="mt-7 space-y-4" onSubmit={onSubmit} noValidate>
          {error && (
            <div data-testid="auth-error" role="alert" className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {error}
            </div>
          )}
          <div className="space-y-1.5">
            <label htmlFor="signup-name" className="font-mono text-[11px] uppercase tracking-widest text-slate-400">Name <span className="normal-case text-slate-600">(optional)</span></label>
            <input id="signup-name" data-testid="signup-name" type="text" autoComplete="name" placeholder="Ada Lovelace"
              value={name} onChange={(e) => setName(e.target.value)} className={FIELD_CLASS} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="signup-email" className="font-mono text-[11px] uppercase tracking-widest text-slate-400">Email</label>
            <input id="signup-email" data-testid="signup-email" type="email" autoComplete="email" placeholder="you@example.com"
              value={email} onChange={(e) => setEmail(e.target.value)} className={FIELD_CLASS} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="signup-password" className="font-mono text-[11px] uppercase tracking-widest text-slate-400">Password</label>
            <input id="signup-password" data-testid="signup-password" type="password" autoComplete="new-password" placeholder="At least 8 characters"
              value={password} onChange={(e) => setPassword(e.target.value)} className={FIELD_CLASS} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="signup-confirm-password" className="font-mono text-[11px] uppercase tracking-widest text-slate-400">Confirm password</label>
            <input id="signup-confirm-password" data-testid="signup-confirm-password" type="password" autoComplete="new-password" placeholder="Repeat your password"
              value={confirm} onChange={(e) => setConfirm(e.target.value)} className={FIELD_CLASS} />
          </div>
          <button data-testid="signup-submit" type="submit" disabled={submitting}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#00F0FF] text-sm font-semibold text-[#0B0F17] transition-shadow hover:shadow-[0_0_20px_rgba(0,240,255,0.4)] disabled:cursor-not-allowed disabled:opacity-60">
            {submitting ? (<><Loader2 className="h-4 w-4 animate-spin" /> Creating account…</>) : "Create account"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-400">
          Already have an account? <Link to="/sign-in" className="text-[#00F0FF] hover:underline">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
