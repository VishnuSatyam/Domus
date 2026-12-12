export function safeReturnTo(candidate) {
  if (typeof candidate !== "string" || candidate.length > 512) return "";
  let url;
  try {
    url = new URL(candidate, "https://domus.local");
  } catch {
    return "";
  }
  if (url.origin !== "https://domus.local") return "";
  const stayPath = /^\/stays\/[a-f\d]{24}$/i.test(url.pathname);
  const accountPath = /^\/(?:profile|bookings|host\/bookings|host\/listings)$/.test(url.pathname)
    || /^\/(?:bookings|host\/bookings)\/[a-f\d]{24}$/i.test(url.pathname)
    || /^\/host\/listings\/(?:new|[a-f\d]{24}\/edit)$/i.test(url.pathname);
  if (!stayPath && !accountPath) return "";

  const query = new URLSearchParams();
  if (stayPath) {
    const checkIn = url.searchParams.get("checkIn") || "";
    const checkOut = url.searchParams.get("checkOut") || "";
    const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value)
      && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`))
      && new Date(`${value}T00:00:00.000Z`).toISOString().startsWith(value);
    if (validDate(checkIn) && validDate(checkOut)) {
      query.set("checkIn", checkIn);
      query.set("checkOut", checkOut);
    }
    const guests = Number(url.searchParams.get("guests"));
    if (Number.isInteger(guests) && guests >= 1 && guests <= 30) query.set("guests", String(guests));
  }
  return `${url.pathname}${query.size ? `?${query}` : ""}`;
}
