const { createStay } = require("./bookingDates.js");

const MAX_GUESTS = 30;

function getSingleQueryValue(value) {
  return typeof value === "string" ? value.trim() : "";
}

function parseGuestCount(value) {
  const guestValue = getSingleQueryValue(value);
  if (!/^\d+$/.test(guestValue)) return null;

  const guests = Number(guestValue);
  return guests >= 1 && guests <= MAX_GUESTS ? guests : null;
}

// Invalid or incomplete inputs deliberately produce no stay. Search remains
// usable instead of applying a misleading partial availability filter.
function parseAvailabilitySearch(query) {
  const startDate = getSingleQueryValue(query.startDate);
  const endDate = getSingleQueryValue(query.endDate);
  let stay = null;

  if (startDate && endDate) {
    try {
      stay = createStay(startDate, endDate);
    } catch {
      // createStay is the single source of truth for calendar-date validity.
    }
  }

  return {
    startDate,
    endDate,
    guests: parseGuestCount(query.guests),
    stay,
  };
}

function reservedNightFilter({ listing, stay }) {
  const filter = {
    night: {
      $gte: stay.checkIn,
      $lt: stay.checkOut,
    },
  };
  if (listing) filter.listing = listing;
  return filter;
}

module.exports = { parseAvailabilitySearch, reservedNightFilter };
