import { Outlet, ScrollRestoration } from "react-router-dom";
import { SiteHeader } from "./components/SiteHeader.jsx";
import { SiteFooter } from "./components/SiteFooter.jsx";
import { FavoritesProvider } from "./features/favorites/FavoritesProvider.jsx";
import { AuthProvider } from "./features/auth/AuthProvider.jsx";

export default function App() {
  return (
    <AuthProvider>
      <FavoritesProvider>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <SiteHeader />
        <main id="main-content" className="page-shell">
          <Outlet />
        </main>
        <SiteFooter />
        <ScrollRestoration />
      </FavoritesProvider>
    </AuthProvider>
  );
}
