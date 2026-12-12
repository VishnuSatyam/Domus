import { Link } from "react-router-dom";

export function RequestError({ message, onRetry }) {
  return (
    <section className="request-state" role="alert">
      <h2>We couldn’t load these stays</h2>
      <p>{message}</p>
      {onRetry && <button className="button button-dark" type="button" onClick={onRetry}>Try again</button>}
    </section>
  );
}

export function EmptyState({ title, message, action = "Browse stays", to = "/search", onAction }) {
  return (
    <section className="request-state">
      <h2>{title}</h2>
      <p>{message}</p>
      {onAction
        ? <button className="button button-dark" type="button" onClick={onAction}>{action}</button>
        : <Link className="button button-dark" to={to}>{action}</Link>}
    </section>
  );
}

export function AccessPrompt({ message, returnTo, verificationRequired = false }) {
  const path = verificationRequired
    ? `/verify-email${returnTo ? `?${new URLSearchParams({ returnTo })}` : ""}`
    : `/login${returnTo ? `?${new URLSearchParams({ returnTo })}` : ""}`;
  return (
    <section className="request-state" role="alert">
      <h2>{verificationRequired ? "Verify your email to continue" : "Sign in to continue"}</h2>
      <p>{message}</p>
      <Link className="button button-dark" to={path}>{verificationRequired ? "Verify email" : "Sign in"}</Link>
    </section>
  );
}
