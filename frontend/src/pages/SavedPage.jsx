import { useEffect, useState } from "react";
import { getListing } from "../api/domus.js";
import { PropertyGrid } from "../components/PropertyGrid.jsx";
import { EmptyState, RequestError } from "../components/RequestState.jsx";
import { useFavorites } from "../features/favorites/FavoritesProvider.jsx";

export default function SavedPage() {
  const { favoriteIds } = useFavorites();
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    Promise.all(favoriteIds.map(async (id) => (await getListing(id)).listing))
      .then((items) => { if (active) setListings(items); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [favoriteIds]);

  return (
    <section className="search-page">
      <p className="eyebrow">Your shortlist</p>
      <h1>Saved stays</h1>
      <p className="muted-copy">A personal list on this device. Saved stays are not synced to an account.</p>
      {loading && <div className="page-loading" role="status">Loading your saved stays…</div>}
      {error && <RequestError message={error} />}
      {!loading && !error && listings.length > 0 && <PropertyGrid listings={listings} />}
      {!loading && !error && listings.length === 0 && (
        <EmptyState title="Nothing saved yet" message="Tap the heart on a stay to keep it close." />
      )}
    </section>
  );
}
