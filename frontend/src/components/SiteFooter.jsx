import { Link } from "react-router-dom";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <Link className="footer-brand" to="/">domus</Link>
        <p>Thoughtful stays, rooted in place.</p>
        <span>© {new Date().getFullYear()} Domus</span>
      </div>
    </footer>
  );
}
