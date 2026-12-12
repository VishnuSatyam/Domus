import { useState } from "react";
import { ArrowRight, Heart, House, Search } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useFavorites } from "../features/favorites/FavoritesProvider.jsx";
import { useAuth } from "../features/auth/AuthProvider.jsx";

export function SiteHeader() {
  const navigate = useNavigate();
  const { favoriteIds } = useFavorites();
  const { session, error: sessionError } = useAuth();
  const [destination, setDestination] = useState("");

  function submitSearch(event) {
    event.preventDefault();
    const query = new URLSearchParams();
    if (destination.trim()) query.set("where", destination.trim());
    navigate(`/search${query.size ? `?${query}` : ""}`);
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link className="brand" to="/" aria-label="Domus home">
          <span className="brand-mark"><House size={21} strokeWidth={2.2} /></span>
          <span>domus</span>
        </Link>
        <form className="header-search" onSubmit={submitSearch} role="search">
          <label className="sr-only" htmlFor="header-destination">Search destinations</label>
          <input
            id="header-destination"
            value={destination}
            onChange={(event) => setDestination(event.target.value)}
            placeholder="Where do you want to go?"
          />
          <button type="submit" aria-label="Search">
            <Search size={17} />
          </button>
        </form>
        <nav className="header-actions" aria-label="Main navigation">
          <Link className="host-link" to="/search">Explore stays <ArrowRight size={15} /></Link>
          <Link className="saved-link" to="/saved" aria-label={`Saved stays, ${favoriteIds.length} saved`}>
            <Heart size={18} />
            <span>Saved</span>
            {favoriteIds.length > 0 && <span className="saved-count">{favoriteIds.length}</span>}
          </Link>
          {session?.authenticated
            ? <Link className="account-link" to="/profile">{session.user.username}</Link>
            : <Link className="sign-in-link" to="/login">Sign in</Link>}
        </nav>
      </div>
      {sessionError && <p className="header-status" role="status">Account status unavailable: {sessionError}</p>}
    </header>
  );
}
