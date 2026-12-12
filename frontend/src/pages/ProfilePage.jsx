import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { signOut } from "../api/domus.js";
import { useAuth } from "../features/auth/AuthProvider.jsx";

export default function ProfilePage() {
  const { session, loading, refreshSession } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState("");

  async function logout() {
    setError("");
    try {
      await signOut();
      await refreshSession();
      navigate("/");
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  if (loading) return <div className="page-loading" role="status">Loading your account…</div>;
  if (!session?.authenticated) {
    return (
      <section className="account-page">
        <p className="eyebrow">Your Domus account</p>
        <h1>Sign in to continue</h1>
        <Link className="button button-dark" to="/login">Sign in</Link>
      </section>
    );
  }

  const { user } = session;
  return (
    <section className="account-page profile-page">
      <p className="eyebrow">Your Domus account</p>
      <h1>Hello, {user.username}</h1>
      <dl className="profile-details">
        <div><dt>Email</dt><dd>{user.email}</dd></div>
        <div><dt>Verification</dt><dd>{user.emailVerified ? "Verified" : "Not verified"}</dd></div>
      </dl>
      {!user.emailVerified && <Link className="text-link" to={`/verify-email?${new URLSearchParams({ email: user.email })}`}>Verify your email to unlock bookings and hosting</Link>}
      <nav className="profile-links" aria-label="Account pages">
        <Link to="/bookings">Guest booking history</Link>
        <Link to="/host/bookings">Host reservations</Link>
        <Link to="/host/listings">Your listings</Link>
      </nav>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-dark" type="button" onClick={logout}>Sign out</button>
    </section>
  );
}
