import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  cancelGuestBooking,
  cancelHostBooking,
  confirmHostBooking,
  getGuestBooking,
  getHostBooking,
} from "../api/domus.js";
import { AccessPrompt, RequestError } from "../components/RequestState.jsx";

function money(value) {
  return `₹${value}`;
}

export default function BookingDetailPage({ host = false }) {
  const { bookingId } = useParams();
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [access, setAccess] = useState(null);

  const loadBooking = useCallback(async () => {
    setLoading(true);
    setError("");
    setAccess(null);
    try {
      const result = host ? await getHostBooking(bookingId) : await getGuestBooking(bookingId);
      setBooking(result.booking);
    } catch (requestError) {
      setError(requestError.message);
      if (requestError.status === 401 || requestError.code === "EMAIL_UNVERIFIED") {
        setAccess({
          verificationRequired: requestError.code === "EMAIL_UNVERIFIED",
          returnTo: `/${host ? "host/" : ""}bookings/${bookingId}`,
        });
      }
    } finally {
      setLoading(false);
    }
  }, [bookingId, host]);

  useEffect(() => { loadBooking(); }, [loadBooking]);

  async function perform(action) {
    setBusy(true);
    setError("");
    try {
      await action();
      await loadBooking();
    } catch (requestError) {
      setError(requestError.message);
      if (requestError.status === 401 || requestError.code === "EMAIL_UNVERIFIED") {
        setAccess({
          verificationRequired: requestError.code === "EMAIL_UNVERIFIED",
          returnTo: `/${host ? "host/" : ""}bookings/${bookingId}`,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page-loading" role="status">Loading booking details…</div>;
  if (error && !booking) {
    if (access) return <AccessPrompt message={error} {...access} />;
    return <RequestError message={error} onRetry={loadBooking} />;
  }
  if (!booking) return null;

  return (
    <section className="account-page booking-detail-page">
      <Link className="back-link" to={host ? "/host/bookings" : "/bookings"}>← Back to {host ? "host reservations" : "booking history"}</Link>
      <p className="eyebrow">{host ? "Reservation details" : "Your booking"}</p>
      <h1>{booking.snapshot.title}</h1>
      <p className="muted-copy">{booking.snapshot.location}, {booking.snapshot.country}</p>
      <dl className="profile-details">
        <div><dt>Status</dt><dd><span className={`booking-status status-${booking.status}`}>{booking.status}</span></dd></div>
        <div><dt>Check in</dt><dd>{booking.checkIn.label}</dd></div>
        <div><dt>Check out</dt><dd>{booking.checkOut.label}</dd></div>
        <div><dt>Guests</dt><dd>{booking.guests}</dd></div>
        <div><dt>Nights</dt><dd>{booking.nights}</dd></div>
        <div><dt>Nightly price</dt><dd>{money(booking.nightlyPrice)}</dd></div>
        <div><dt>Total</dt><dd>{money(booking.totalPrice)}</dd></div>
        {host && <div><dt>Guest</dt><dd>{booking.guest.username} · {booking.guest.email}</dd></div>}
      </dl>
      {access && <AccessPrompt message={error} {...access} />}
      {error && !access && <p className="form-error" role="alert">{error}</p>}
      {booking.status !== "cancelled" && (
        <div className="booking-actions">
          {host && booking.status === "pending" && (
            <button className="button button-dark" type="button" disabled={busy} onClick={() => perform(() => confirmHostBooking(booking.id))}>
              {busy ? "Updating…" : "Confirm reservation"}
            </button>
          )}
          <button
            className="button button-red"
            type="button"
            disabled={busy}
            onClick={() => perform(() => (host ? cancelHostBooking(booking.id) : cancelGuestBooking(booking.id)))}
          >
            {busy ? "Updating…" : "Cancel booking"}
          </button>
        </div>
      )}
      {!host && booking.listingId && <Link className="text-link" to={`/stays/${encodeURIComponent(booking.listingId)}`}>View stay</Link>}
    </section>
  );
}
