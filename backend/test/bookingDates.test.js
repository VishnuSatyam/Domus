const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  BookingDateError,
  MAX_BOOKING_NIGHTS,
  calculateNights,
  createStay,
  generateOccupiedNights,
  parseCalendarDate,
} = require("../utils/bookingDates.js");

test("calendar dates normalize to UTC midnight", () => {
  const date = parseCalendarDate("2028-02-29");

  assert.equal(date.toISOString(), "2028-02-29T00:00:00.000Z");
  assert.equal(date.getUTCHours(), 0);
});

test("invalid date formats and invalid calendar dates are rejected", () => {
  for (const value of ["2028-2-29", "2027-02-29", "2027-04-31", "2027-02-30", "2027-05-01T12:00:00Z"]) {
    assert.throws(() => parseCalendarDate(value), BookingDateError);
  }
});

test("leap years are handled as calendar dates", () => {
  assert.doesNotThrow(() => parseCalendarDate("2028-02-29"));
  assert.throws(() => parseCalendarDate("2029-02-29"), BookingDateError);
});

test("stay validation rejects reversed and zero-night ranges", () => {
  assert.throws(() => createStay("2027-05-10", "2027-05-10"), BookingDateError);
  assert.throws(() => createStay("2027-05-11", "2027-05-10"), BookingDateError);
});

test("stay validation enforces the maximum length", () => {
  const validCheckout = new Date(Date.UTC(2027, 4, 1 + MAX_BOOKING_NIGHTS));
  const invalidCheckout = new Date(Date.UTC(2027, 4, 2 + MAX_BOOKING_NIGHTS));

  assert.equal(createStay("2027-05-01", validCheckout.toISOString().slice(0, 10)).nights, MAX_BOOKING_NIGHTS);
  assert.throws(
    () => createStay("2027-05-01", invalidCheckout.toISOString().slice(0, 10)),
    BookingDateError,
  );
});

test("occupied nights include check-in and exclude check-out", () => {
  const stay = createStay("2027-05-10", "2027-05-13");
  const occupied = generateOccupiedNights(stay.checkIn, stay.checkOut);

  assert.equal(calculateNights(stay.checkIn, stay.checkOut), 3);
  assert.deepEqual(
    occupied.map((night) => night.toISOString().slice(0, 10)),
    ["2027-05-10", "2027-05-11", "2027-05-12"],
  );
});
