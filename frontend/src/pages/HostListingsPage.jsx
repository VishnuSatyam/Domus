import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { deleteListing, getHostListings } from "../api/domus.js";
import { AccessPrompt, EmptyState, RequestError } from "../components/RequestState.jsx";

export default function HostListingsPage() {
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [access, setAccess] = useState(null);

  const loadListings = useCallback(async () => {
    setLoading(true);
    setError("");
    setAccess(null);
    try {
      const result = await getHostListings();
      setListings(result.items);
    } catch (requestError) {
      setError(requestError.message);
      if (requestError.status === 401 || requestError.code === "EMAIL_UNVERIFIED") {
        setAccess({
          verificationRequired: requestError.code === "EMAIL_UNVERIFIED",
          returnTo: "/host/listings",
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadListings(); }, [loadListings]);

  async function removeListing(id) {
    if (!window.confirm("Delete this listing? This cannot be undone.")) return;
    setError("");
    try {
      await deleteListing(id);
      await loadListings();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <section className="search-page dashboard-page">
      <div className="section-heading">
        <div><p className="eyebrow">Your hosting</p><h1>Your listings</h1></div>
        <Link className="button button-dark" to="/host/listings/new">Add a listing</Link>
      </div>
      {loading && <div className="page-loading" role="status">Loading your listings…</div>}
      {access && <AccessPrompt message={error} {...access} />}
      {error && !access && <RequestError message={error} onRetry={loadListings} />}
      {!loading && !error && listings.length > 0 && (
        <div className="dashboard-list">
          {listings.map((listing) => (
            <article className="host-listing-row" key={listing.id}>
              {listing.imageUrl
                ? <img src={listing.imageUrl} alt="" onError={(event) => { event.currentTarget.src = "/stay-fallback.svg"; }} />
                : <img src="/stay-fallback.svg" alt="" />}
              <div className="booking-row-main">
                <strong>{listing.title}</strong>
                <span>{listing.location}, {listing.country}</span>
                <span>₹{Number(listing.price).toLocaleString("en-IN")} per night · {listing.maxGuests} guests</span>
              </div>
              <div className="host-listing-actions">
                <Link className="text-link" to={`/host/listings/${listing.id}/edit`}>Edit</Link>
                <button className="text-link danger-link" type="button" onClick={() => removeListing(listing.id)}>Delete</button>
              </div>
            </article>
          ))}
        </div>
      )}
      {!loading && !error && listings.length === 0 && (
        <EmptyState title="No listings yet" message="Create a listing to welcome your first guests." action="Create a listing" to="/host/listings/new" />
      )}
    </section>
  );
}
