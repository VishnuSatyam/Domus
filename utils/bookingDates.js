const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_BOOKING_NIGHTS = 30;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

class BookingDateError extends Error {
  constructor(message) {
    super(message);
    this.name = "BookingDateError";
  }
}

function parseCalendarDate(value, fieldName = "date") {
  if (typeof value !== "string") {
    throw new BookingDateError(`${fieldName} must use YYYY-MM-DD format.`);
  }

  const match = DATE_PATTERN.exec(value);
  if (!match) {
    throw new BookingDateError(`${fieldName} must use YYYY-MM-DD format.`);
  }

  const [, yearValue, monthValue, dayValue] = match;
  const year = Number(yearValue);
  const month = Number(monthValue);
  const day = Number(dayValue);

  if (year < 2000 || year > 2100) {
    throw new BookingDateError(`${fieldName} must be between 2000 and 2100.`);
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new BookingDateError(`${fieldName} must be a valid calendar date.`);
  }

  return date;
}

function assertUtcMidnight(date, fieldName) {
  if (
    !(date instanceof Date) ||
    Number.isNaN(date.getTime()) ||
    date.getUTCHours() !== 0 ||
    date.getUTCMinutes() !== 0 ||
    date.getUTCSeconds() !== 0 ||
    date.getUTCMilliseconds() !== 0
  ) {
    throw new BookingDateError(`${fieldName} must be a UTC-midnight calendar date.`);
  }
}

function calculateNights(checkIn, checkOut) {
  assertUtcMidnight(checkIn, "check-in");
  assertUtcMidnight(checkOut, "check-out");

  const nights = (checkOut.getTime() - checkIn.getTime()) / MILLISECONDS_PER_DAY;
  if (!Number.isInteger(nights) || nights < 1) {
    throw new BookingDateError("check-out must be after check-in.");
  }

  return nights;
}

function generateOccupiedNights(checkIn, checkOut) {
  const nights = calculateNights(checkIn, checkOut);
  return Array.from(
    { length: nights },
    (_, index) => new Date(checkIn.getTime() + (index * MILLISECONDS_PER_DAY)),
  );
}

function createStay(checkInValue, checkOutValue) {
  const checkIn = parseCalendarDate(checkInValue, "check-in");
  const checkOut = parseCalendarDate(checkOutValue, "check-out");
  const nights = calculateNights(checkIn, checkOut);

  if (nights > MAX_BOOKING_NIGHTS) {
    throw new BookingDateError(`A stay cannot exceed ${MAX_BOOKING_NIGHTS} nights.`);
  }

  return {
    checkIn,
    checkOut,
    nights,
    occupiedNights: generateOccupiedNights(checkIn, checkOut),
  };
}

module.exports = {
  BookingDateError,
  MAX_BOOKING_NIGHTS,
  calculateNights,
  createStay,
  generateOccupiedNights,
  parseCalendarDate,
};
