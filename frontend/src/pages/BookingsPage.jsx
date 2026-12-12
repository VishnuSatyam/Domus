import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getGuestBookings, getHostBookings } from "../api/domus.js";
import { AccessPrompt, EmptyState, RequestError } from "../components/RequestState.jsx";

export default function BookingsPage({ host = false }) {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [access, setAccess] = useState(null);

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError("");
    setAccess(null);
    try {
      const result = host ? await getHostBookings() : await getGuestBookings();
      setBookings(result.items);
    } catch (requestError) {
      setError(requestError.message);
      if (requestError.status === 401 || requestError.code === "EMAIL_UNVERIFIED") {
        setAccess({
          verificationRequired: requestError.code === "EMAIL_UNVERIFIED",
          returnTo: host ? "/host/bookings" : "/bookings",
        });
      }
    } finally {
      setLoading(false);
    }
  }, [host]);

  useEffect(() => { loadBookings(); }, [loadBookings]);

  const title = host ? "Host reservations" : "Guest booking history";
  return (
    <section className="search-page dashboard-page">
      <p className="eyebrow">{host ? "Your hosting" : "Your trips"}</p>
      <h1>{title}</h1>
      {loading && <div className="page-loading" role="status">Loading reservations…</div>}
      {access && <AccessPrompt message={error} {...access} />}
      {error && !access && <RequestError message={error} onRetry={loadBookings} />}
      {!loading && !error && bookings.length > 0 && (
        <div className="dashboard-list">
          {bookings.map((booking) => (
            <Link className="booking-row" to={`/${host ? "host/" : ""}bookings/${booking.id}`} key={booking.id}>
              {booking.snapshot.imageUrl
                ? <img src={booking.snapshot.imageUrl} alt="" onError={(event) => { event.currentTarget.src = "/stay-fallback.svg"; }} />
                : <img src="/stay-fallback.svg" alt="" />}
              <span className="booking-row-main">
                <strong>{booking.snapshot.title}</strong>
                <span>{booking.snapshot.location}, {booking.snapshot.country}</span>
                <span>{booking.checkIn.label} – {booking.checkOut.label} · {booking.nights} nights</span>
              </span>
              <span className={`booking-status status-${booking.status}`}>{booking.status}</span>
            </Link>
          ))}
        </div>
      )}
      {!loading && !error && bookings.length === 0 && (
        <EmptyState
          title={host ? "No reservations yet" : "No bookings yet"}
          message={host ? "Guest reservations for your stays will appear here." : "Your confirmed and pending stays will appear here."}
          action="Explore stays"
        />
      )}
    </section>
  );
}
