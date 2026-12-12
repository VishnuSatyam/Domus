import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowUpRight, CalendarDays, MapPin, Users } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ApiError } from "../api/client.js";
import { createBooking, createReview, deleteReview, getListing } from "../api/domus.js";
import { EmptyState, RequestError } from "../components/RequestState.jsx";
import { useAuth } from "../features/auth/AuthProvider.jsx";

function nightsBetween(startDate, endDate) {
  if (!startDate || !endDate) return 0;
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  const nights = (end - start) / 86400000;
  return Number.isInteger(nights) && nights > 0 && nights <= 30 ? nights : 0;
}

function money(value) {
  return `₹${Number(value).toLocaleString("en-IN")}`;
}

export default function StayPage() {
  const { listingId } = useParams();
  const [searchParams] = useSearchParams();
  const { session } = useAuth();
  const [listing, setListing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [checkIn, setCheckIn] = useState(() => searchParams.get("checkIn") || "");
  const [checkOut, setCheckOut] = useState(() => searchParams.get("checkOut") || "");
  const [guests, setGuests] = useState(() => searchParams.get("guests") || "1");
  const [availability, setAvailability] = useState(null);
  const [booking, setBooking] = useState(null);
  const [bookingError, setBookingError] = useState("");
  const [busy, setBusy] = useState(false);
  const [signInRequired, setSignInRequired] = useState(false);
  const [verificationRequired, setVerificationRequired] = useState(false);
  const [reviewRating, setReviewRating] = useState("5");
  const [reviewComment, setReviewComment] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);

  const loadListing = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await getListing(listingId);
      setListing(result.listing);
      const requestedGuests = Number(searchParams.get("guests")) || 1;
      setGuests(String(Math.min(Math.max(requestedGuests, 1), result.listing.maxGuests)));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [listingId, searchParams]);

  useEffect(() => { loadListing(); }, [loadListing]);

  async function checkAvailability() {
    setAvailability(null);
    setBooking(null);
    setBookingError("");
    setSignInRequired(false);
    setVerificationRequired(false);
    const nights = nightsBetween(checkIn, checkOut);
    if (!nights) {
      setBookingError("Choose valid dates for a stay of 1–30 nights.");
      return;
    }
    try {
      const result = await getListing(listingId, { startDate: checkIn, endDate: checkOut, guests });
      setListing(result.listing);
      setAvailability(result.listing.availability);
      if (!result.listing.availability?.available) setBookingError("These dates are not available for this group size.");
    } catch (requestError) {
      setBookingError(requestError.message);
    }
  }

  async function checkDates(event) {
    event.preventDefault();
    await checkAvailability();
  }

  async function reserveStay() {
    setBusy(true);
    setBookingError("");
    try {
      const result = await createBooking(listingId, { checkIn, checkOut, guests: Number(guests) });
      setBooking(result.booking);
      setAvailability({ available: false, guests: Number(guests), nights: result.booking.nights });
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 401) {
        setSignInRequired(true);
        setBookingError("Sign in to reserve this stay.");
      } else if (requestError instanceof ApiError && requestError.status === 403) {
        setVerificationRequired(requestError.code === "EMAIL_UNVERIFIED");
        setBookingError(requestError.message);
      } else {
        setBookingError(requestError.message);
      }
    } finally {
      setBusy(false);
    }
  }

  function signInHref() {
    const returnParams = new URLSearchParams();
    if (checkIn) returnParams.set("checkIn", checkIn);
    if (checkOut) returnParams.set("checkOut", checkOut);
    if (guests) returnParams.set("guests", guests);
    const returnTo = `/stays/${encodeURIComponent(listingId)}${returnParams.size ? `?${returnParams}` : ""}`;
    return `/login?${new URLSearchParams({ returnTo })}`;
  }

  function verifyEmailHref() {
    const returnTo = new URL(signInHref(), "https://domus.local").searchParams.get("returnTo");
    const query = new URLSearchParams({ returnTo });
    if (session?.user?.email) query.set("email", session.user.email);
    return `/verify-email?${query}`;
  }

  async function submitReview(event) {
    event.preventDefault();
    setReviewError("");
    setReviewBusy(true);
    try {
      const result = await createReview(listingId, {
        rating: Number(reviewRating),
        comment: reviewComment,
      });
      setListing((current) => ({
        ...current,
        reviews: [result.review, ...current.reviews],
        reviewCount: current.reviewCount + 1,
        rating: current.rating === null
          ? Number(reviewRating)
          : Math.round(((current.rating * current.reviewCount + Number(reviewRating)) / (current.reviewCount + 1)) * 10) / 10,
      }));
      setReviewComment("");
    } catch (requestError) {
      setReviewError(requestError.message);
    } finally {
      setReviewBusy(false);
    }
  }

  async function removeReview(reviewId) {
    setReviewError("");
    try {
      await deleteReview(listingId, reviewId);
      setListing((current) => {
        const reviews = current.reviews.filter((review) => review.id !== reviewId);
        const ratings = reviews.map((review) => review.rating).filter(Number.isFinite);
        return {
          ...current,
          reviews,
          reviewCount: reviews.length,
          rating: ratings.length
            ? Math.round((ratings.reduce((sum, value) => sum + value, 0) / ratings.length) * 10) / 10
            : null,
        };
      });
    } catch (requestError) {
      setReviewError(requestError.message);
    }
  }

  const nights = nightsBetween(checkIn, checkOut);
  if (loading) return <div className="page-loading" role="status">Finding this stay…</div>;
  if (error) return <RequestError message={error} onRetry={loadListing} />;
  if (!listing) return <EmptyState title="This stay is no longer available" message="Browse the collection for another place." />;

  return (
    <article className="stay-page">
      <Link className="back-link" to="/search"><ArrowLeft size={16} /> Back to stays</Link>
      <div className="stay-title-row">
        <div>
          <p className="eyebrow">{listing.isDemo ? "Domus demo stay" : "The Domus collection"}</p>
          <h1>{listing.title}</h1>
          <p className="stay-location"><MapPin size={16} /> {listing.location}, {listing.country}</p>
        </div>
        <span className="stay-rating">{listing.rating ? `${listing.rating.toFixed(1)} · ${listing.reviewCount} reviews` : "New stay"}</span>
      </div>
      <div className="stay-gallery">
        {listing.images[0]
          ? <img src={listing.images[0]} alt={listing.title} onError={(event) => { event.currentTarget.src = "/stay-fallback.svg"; }} />
          : <img src="/stay-fallback.svg" alt="" />}
        <span className="gallery-caption">A preview of this home</span>
      </div>

      <div className="stay-layout">
        <section className="stay-details">
          <div className="host-summary">
            <div className="host-avatar" aria-hidden="true">{listing.host?.username?.slice(0, 1).toUpperCase() || "D"}</div>
            <div><h2>Hosted by {listing.host?.username || "a Domus host"}</h2><p>{listing.maxGuests} guests · {listing.category}</p></div>
          </div>
          <p className="stay-description">{listing.description}</p>
          <div className="stay-info-grid">
            <div><Users size={18} /><span>Up to {listing.maxGuests} guests</span></div>
            <div><CalendarDays size={18} /><span>Up to 30 nights</span></div>
          </div>
          <section className="reviews-section">
            <p className="eyebrow">Guest notes</p>
            <h2>{listing.reviews.length ? "What guests have shared" : "A new stay to discover"}</h2>
            {listing.reviews.length
              ? <div className="review-list">{listing.reviews.map((review) => (
                <article className="review-card" key={review.id}>
                  <div className="review-heading">
                    <strong>{review.author?.username || "Guest"}</strong>
                    <span>★ {review.rating}</span>
                  </div>
                  <p>{review.comment}</p>
                  {review.author?.id === session?.user?.id && (
                    <button className="text-link danger-link" type="button" onClick={() => removeReview(review.id)}>Delete your review</button>
                  )}
                </article>
              ))}</div>
              : <p className="muted-copy">There are no guest reviews yet. Ratings appear only after genuine reviews are submitted.</p>}
            {session?.authenticated && session.user.emailVerified && (
              <form className="account-form review-form" onSubmit={submitReview}>
                <h3>Share your experience</h3>
                <label>Rating
                  <select value={reviewRating} onChange={(event) => setReviewRating(event.target.value)}>
                    {[5, 4, 3, 2, 1].map((rating) => <option value={rating} key={rating}>{rating} stars</option>)}
                  </select>
                </label>
                <label>Your review
                  <textarea value={reviewComment} onChange={(event) => setReviewComment(event.target.value)} maxLength="2000" required />
                </label>
                {reviewError && <p className="form-error" role="alert">{reviewError}</p>}
                <button className="button button-dark" type="submit" disabled={reviewBusy}>{reviewBusy ? "Submitting…" : "Submit review"}</button>
              </form>
            )}
            {session?.authenticated && !session.user.emailVerified && (
              <p className="muted-copy">Verify your email before leaving a review. <Link className="text-link" to="/verify-email">Verify email</Link></p>
            )}
            {!session?.authenticated && (
              <p className="muted-copy"><Link className="text-link" to={`/login?${new URLSearchParams({ returnTo: `/stays/${listingId}` })}`}>Sign in</Link> to share a review.</p>
            )}
          </section>
        </section>

        <aside className="booking-card" aria-label="Reserve this stay">
          <p className="booking-price"><strong>{money(listing.price)}</strong> <span>/ night</span></p>
          <form onSubmit={checkDates}>
            <div className="booking-dates">
              <label>Check in              <input type="date" value={checkIn} onChange={(event) => { setCheckIn(event.target.value); setAvailability(null); setBooking(null); setSignInRequired(false); setVerificationRequired(false); }} required /></label>
              <label>Check out<input type="date" value={checkOut} onChange={(event) => { setCheckOut(event.target.value); setAvailability(null); setBooking(null); setSignInRequired(false); setVerificationRequired(false); }} required /></label>
            </div>
            <label className="booking-guests">Guests
              <select value={guests} onChange={(event) => { setGuests(event.target.value); setAvailability(null); setBooking(null); setSignInRequired(false); setVerificationRequired(false); }}>
                {Array.from({ length: listing.maxGuests }, (_, index) => <option value={index + 1} key={index}>{index + 1} {index === 0 ? "guest" : "guests"}</option>)}
              </select>
            </label>
            <button className="button button-red booking-submit" type="submit">Check availability</button>
          </form>
          {availability?.available && nights > 0 && (
            <button className="button button-dark booking-submit reserve-button" type="button" onClick={reserveStay} disabled={busy || signInRequired}>
              {busy ? "Reserving…" : "Reserve this stay"}
            </button>
          )}
          {bookingError && <p className="booking-message error-message" role="alert">{bookingError}</p>}
          {signInRequired && <Link className="text-link booking-sign-in" to={signInHref()}>Sign in to continue <ArrowUpRight size={15} /></Link>}
          {verificationRequired && <Link className="text-link booking-sign-in" to={verifyEmailHref()}>Verify email to continue <ArrowUpRight size={15} /></Link>}
          {booking && <div className="booking-success" role="status"><strong>Reservation requested</strong><span>{booking.nights} nights · {money(booking.totalPrice)} total</span><Link to="/bookings">View booking details</Link></div>}
          {!booking && nights > 0 && <div className="price-summary"><span>{money(listing.price)} × {nights} nights</span><strong>{money(listing.price * nights)}</strong><small>Final price is confirmed by the server when you reserve.</small></div>}
          {!availability && <p className="booking-hint">You won’t be charged by checking dates.</p>}
        </aside>
      </div>
    </article>
  );
}
