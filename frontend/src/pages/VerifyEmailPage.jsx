import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { requestEmailCode, verifyEmailCode } from "../api/domus.js";
import { useAuth } from "../features/auth/AuthProvider.jsx";
import { safeReturnTo } from "../features/auth/returnTo.js";

export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { session, refreshSession } = useAuth();
  const returnTo = safeReturnTo(searchParams.get("returnTo"));
  const [email, setEmail] = useState(searchParams.get("email") || "");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!email && session?.user?.email) setEmail(session.user.email);
  }, [email, session?.user?.email]);

  async function requestCode(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const result = await requestEmailCode(email);
      setMessage(result.message);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      await verifyEmailCode(email, code);
      await refreshSession();
      navigate(returnTo || "/profile");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-page">
      <p className="eyebrow">One more step</p>
      <h1>Verify your email</h1>
      <p className="muted-copy">Enter your email to receive a one-time verification code. Codes expire after five minutes.</p>
      <form className="account-form" onSubmit={requestCode}>
        <label>Email
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required />
        </label>
        <button className="button button-dark" type="submit" disabled={busy}>Send verification code</button>
      </form>
      <form className="account-form verify-form" onSubmit={verifyCode}>
        <label>Six-digit code
          <input inputMode="numeric" pattern="[0-9]{6}" maxLength="6" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} required />
        </label>
        <button className="button button-red" type="submit" disabled={busy || code.length !== 6}>Verify email</button>
      </form>
      {message && <p className="form-success" role="status">{message}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <p className="account-switch"><Link to={`/login${returnTo ? `?${new URLSearchParams({ returnTo })}` : ""}`}>Back to sign in</Link></p>
    </section>
  );
}
