import { apiRequest } from "./client.js";

function queryString(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

export function getSession() {
  return apiRequest("/session");
}

export function getListings(params) {
  return apiRequest(`/listings${queryString(params)}`);
}

export function getListing(id, params) {
  return apiRequest(`/listings/${encodeURIComponent(id)}${queryString(params)}`);
}

export function createBooking(listingId, booking) {
  return apiRequest(`/listings/${encodeURIComponent(listingId)}/bookings`, {
    method: "POST",
    body: { booking },
  });
}

export function signIn(credentials) {
  return apiRequest("/auth/login", { method: "POST", body: credentials });
}

export function signUp(credentials) {
  return apiRequest("/auth/signup", { method: "POST", body: credentials });
}

export function signOut() {
  return apiRequest("/auth/logout", { method: "POST" });
}

export function requestEmailCode(email) {
  return apiRequest("/auth/otp/request", { method: "POST", body: { email } });
}

export function verifyEmailCode(email, code) {
  return apiRequest("/auth/otp/verify", { method: "POST", body: { email, code } });
}

export function getGuestBookings() {
  return apiRequest("/bookings");
}

export function getGuestBooking(bookingId) {
  return apiRequest(`/bookings/${encodeURIComponent(bookingId)}`);
}

export function cancelGuestBooking(bookingId) {
  return apiRequest(`/bookings/${encodeURIComponent(bookingId)}/cancel`, { method: "POST" });
}

export function getHostBookings() {
  return apiRequest("/host/bookings");
}

export function getHostBooking(bookingId) {
  return apiRequest(`/host/bookings/${encodeURIComponent(bookingId)}`);
}

export function confirmHostBooking(bookingId) {
  return apiRequest(`/host/bookings/${encodeURIComponent(bookingId)}/confirm`, { method: "POST" });
}

export function cancelHostBooking(bookingId) {
  return apiRequest(`/host/bookings/${encodeURIComponent(bookingId)}/cancel`, { method: "POST" });
}

export function getHostListings() {
  return apiRequest("/host/listings");
}

export function createListing(listing) {
  return apiRequest("/listings", { method: "POST", body: listing });
}

export function updateListing(listingId, listing) {
  return apiRequest(`/listings/${encodeURIComponent(listingId)}`, { method: "PUT", body: listing });
}

export function deleteListing(listingId) {
  return apiRequest(`/listings/${encodeURIComponent(listingId)}`, { method: "DELETE" });
}

export function createReview(listingId, review) {
  return apiRequest(`/listings/${encodeURIComponent(listingId)}/reviews`, {
    method: "POST",
    body: { review },
  });
}

export function deleteReview(listingId, reviewId) {
  return apiRequest(`/listings/${encodeURIComponent(listingId)}/reviews/${encodeURIComponent(reviewId)}`, {
    method: "DELETE",
  });
}
