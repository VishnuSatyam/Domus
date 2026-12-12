const FALLBACKS = {
  title: "Listing details unavailable",
  location: "Location unavailable",
  country: "Country unavailable",
  imageUrl: null,
  date: "Date unavailable",
  number: "Unavailable",
};

function validDate(value) {
  if (!(value instanceof Date) && typeof value !== "string" && typeof value !== "number") {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function presentDate(value) {
  const date = validDate(value);
  if (!date) return { iso: null, label: FALLBACKS.date };

  const iso = date.toISOString();
  return { iso, label: iso.slice(0, 10) };
}

function presentSnapshot(snapshot) {
  const safeSnapshot = snapshot && typeof snapshot === "object" ? snapshot : {};
  const text = (value, fallback) => (
    typeof value === "string" && value.trim() ? value : fallback
  );

  return {
    title: text(safeSnapshot.title, FALLBACKS.title),
    location: text(safeSnapshot.location, FALLBACKS.location),
    country: text(safeSnapshot.country, FALLBACKS.country),
    imageUrl: text(safeSnapshot.imageUrl, FALLBACKS.imageUrl),
  };
}

function presentNumber(value, formatter = (number) => number.toLocaleString("en-IN")) {
  return typeof value === "number" && Number.isFinite(value)
    ? formatter(value)
    : FALLBACKS.number;
}

function presentGuest(guest) {
  const safeGuest = guest && typeof guest === "object" ? guest : {};
  const text = (value, fallback) => (
    typeof value === "string" && value.trim() ? value : fallback
  );

  return {
    username: text(safeGuest.username, "Guest details unavailable"),
    email: text(safeGuest.email, "Email unavailable"),
  };
}

function presentBooking(booking) {
  const status = ["pending", "confirmed", "cancelled"].includes(booking.status)
    ? booking.status
    : "unknown";

  return {
    id: booking._id ? booking._id.toString() : "",
    listingId: booking.listing ? booking.listing.toString() : "",
    snapshot: presentSnapshot(booking.listingSnapshot),
    checkIn: presentDate(booking.checkIn),
    checkOut: presentDate(booking.checkOut),
    createdAt: presentDate(booking.createdAt),
    guests: presentNumber(booking.guests, String),
    nights: presentNumber(booking.nights, String),
    nightlyPrice: presentNumber(booking.nightlyPrice),
    totalPrice: presentNumber(booking.totalPrice),
    status,
    guest: presentGuest(booking.guest),
  };
}

module.exports = { presentBooking };
