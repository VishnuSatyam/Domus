import { Link } from "react-router-dom";

export default function NotFoundPage() {
  return (
    <section className="not-found-page">
      <p className="eyebrow">404 · A wrong turn</p>
      <h1>This page isn’t here.</h1>
      <p className="muted-copy">Let’s find a place that is.</p>
      <Link className="button button-dark" to="/">Return to Domus</Link>
    </section>
  );
}
