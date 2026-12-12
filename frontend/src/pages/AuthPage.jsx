import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { signIn, signUp } from "../api/domus.js";
import { useAuth } from "../features/auth/AuthProvider.jsx";
import { safeReturnTo } from "../features/auth/returnTo.js";

export default function AuthPage({ mode }) {
  const isSignup = mode === "signup";
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { refreshSession } = useAuth();
  const returnTo = safeReturnTo(searchParams.get("returnTo"));
  const [values, setValues] = useState({ username: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function updateField(event) {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (isSignup) {
        await signUp(values);
        await refreshSession();
        const query = new URLSearchParams({ email: values.email.trim().toLowerCase() });
        if (returnTo) query.set("returnTo", returnTo);
        navigate(`/verify-email?${query}`);
        return;
      }
      const result = await signIn({ username: values.username, password: values.password });
      await refreshSession();
      if (!result.user.emailVerified) {
        const query = new URLSearchParams({ email: result.user.email });
        if (returnTo) query.set("returnTo", returnTo);
        navigate(`/verify-email?${query}`);
        return;
      }
      navigate(returnTo || "/profile");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-page">
      <p className="eyebrow">{isSignup ? "Join Domus" : "Welcome back"}</p>
      <h1>{isSignup ? "Create your account" : "Sign in to Domus"}</h1>
      {returnTo && <p className="muted-copy">Your selected stay and dates will be here when you return.</p>}
      <form className="account-form" onSubmit={submit}>
        {isSignup && (
          <>
            <label>Username
              <input name="username" value={values.username} onChange={updateField} autoComplete="username" minLength="3" maxLength="30" required />
            </label>
            <label>Email
              <input name="email" type="email" value={values.email} onChange={updateField} autoComplete="email" required />
            </label>
          </>
        )}
        {!isSignup && (
          <label>Username
            <input name="username" value={values.username} onChange={updateField} autoComplete="username" required />
          </label>
        )}
        <label>Password
          <input name="password" type="password" value={values.password} onChange={updateField} autoComplete={isSignup ? "new-password" : "current-password"} minLength={isSignup ? 8 : undefined} required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-dark" type="submit" disabled={busy}>
          {busy ? "Please wait…" : isSignup ? "Create account" : "Sign in"}
        </button>
      </form>
      <p className="account-switch">
        {isSignup ? "Already have an account?" : "New to Domus?"}{" "}
        <Link to={isSignup ? `/login${returnTo ? `?${new URLSearchParams({ returnTo })}` : ""}` : `/signup${returnTo ? `?${new URLSearchParams({ returnTo })}` : ""}`}>
          {isSignup ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </section>
  );
}
