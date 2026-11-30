// The Common Worship name of each Sunday (Church of England calendar), worked
// out from the date rather than typed in, so it can never drift from the
// calendar. Everything hangs off two fixed points of the church year: Easter
// (the computus below) and Advent Sunday (the Sunday on or nearest 30 Nov).
//
// Choices where Common Worship leaves a parish a choice:
//  - Candlemas stays on 2 February (Common Worship also allows it to move to
//    the Sunday between 28 Jan and 3 Feb; this site does not), so Sundays up
//    to 1 February are numbered Sundays of Epiphany.
//  - The Baptism of Christ is the first Sunday after 6 January.
//  - All Saints' Sunday, Mothering Sunday and Remembrance Sunday are left out
//    of the names: they are optional or secular overlays, and the site lists
//    Remembrance Sunday itself as an event.
// Not a record of what is actually celebrated at each church: that is the
// service times and the events in src/events.config.mjs.

const DAY_MS = 24 * 60 * 60 * 1000;

const ORDINALS = [
  '', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth',
  'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth',
  'Eighteenth', 'Nineteenth', 'Twentieth', 'Twenty-first', 'Twenty-second', 'Twenty-third',
];

// Dates are handled as UTC midnights so daylight saving never shifts a day.
function utcDate(year, month1to12, day) {
  return new Date(Date.UTC(year, month1to12 - 1, day));
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, days) {
  return new Date(date.getTime() + days * DAY_MS);
}

function daysBetween(earlier, later) {
  return Math.round((later.getTime() - earlier.getTime()) / DAY_MS);
}

// Anonymous Gregorian algorithm (Meeus/Jones/Butcher) for Easter Day.
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utcDate(year, month, day);
}

// Advent Sunday: the Sunday falling between 27 November and 3 December.
export function adventSunday(year) {
  const nov27 = utcDate(year, 11, 27);
  return addDays(nov27, (7 - nov27.getUTCDay()) % 7);
}

// The Common Worship name for the Sunday on `isoDay` ("2026-12-06"), or null
// if that date is not a Sunday.
export function sundayName(isoDay) {
  const [year, month, day] = isoDay.split('-').map(Number);
  const date = utcDate(year, month, day);
  if (date.getUTCDay() !== 0) return null;

  const advent = adventSunday(year);
  const easter = easterSunday(year);

  // Advent and Christmas, from Advent Sunday to the end of the year.
  if (date >= advent) {
    if (month === 12 && day === 25) return 'Christmas Day';
    if (month === 12 && day > 25) return 'First Sunday of Christmas';
    const adventNumber = daysBetween(advent, date) / 7 + 1;
    return `${ORDINALS[adventNumber]} Sunday of Advent`;
  }

  // Christmas into January, before the Epiphany.
  if (month === 1 && day <= 5) {
    const previousSunday = addDays(date, -7);
    const previousWasAfterChristmasDay = previousSunday.getUTCMonth() === 11 && previousSunday.getUTCDate() >= 26;
    return previousWasAfterChristmasDay ? 'Second Sunday of Christmas' : 'First Sunday of Christmas';
  }
  if (month === 1 && day === 6) return 'The Epiphany';

  const lentStart = addDays(easter, -42);
  const daysBeforeLent = daysBetween(date, lentStart);
  const daysAfterEaster = daysBetween(easter, date);

  // After the Epiphany, up to Lent.
  if (date < lentStart) {
    if (month === 1 && day <= 13) return 'The Baptism of Christ';
    // Up to Candlemas (2 Feb) the Sundays are numbered from the Baptism of Christ.
    const isBeforeCandlemas = month === 1 || (month === 2 && day === 1);
    if (isBeforeCandlemas) {
      const baptismSunday = addDays(utcDate(year, 1, 7), (7 - utcDate(year, 1, 7).getUTCDay()) % 7);
      const epiphanyNumber = daysBetween(baptismSunday, date) / 7 + 1;
      return `${ORDINALS[epiphanyNumber]} Sunday of Epiphany`;
    }
    const sundaysBeforeLent = daysBeforeLent / 7;
    return sundaysBeforeLent === 1
      ? 'Sunday next before Lent'
      : `${ORDINALS[sundaysBeforeLent]} Sunday before Lent`;
  }

  // Lent, Holy Week and Easter.
  if (daysAfterEaster < 0) {
    if (daysAfterEaster === -7) return 'Palm Sunday';
    const lentNumber = daysBetween(lentStart, date) / 7 + 1;
    return `${ORDINALS[lentNumber]} Sunday of Lent`;
  }
  if (daysAfterEaster === 0) return 'Easter Day';
  if (daysAfterEaster < 49) {
    const easterNumber = daysAfterEaster / 7 + 1;
    return easterNumber === 7
      ? 'Seventh Sunday of Easter (Sunday after Ascension Day)'
      : `${ORDINALS[easterNumber]} Sunday of Easter`;
  }
  if (daysAfterEaster === 49) return 'Day of Pentecost (Whit Sunday)';
  if (daysAfterEaster === 56) return 'Trinity Sunday';

  // Ordinary Time: after Trinity, then the four Sundays before Advent.
  const sundaysBeforeAdvent = daysBetween(date, advent) / 7;
  if (sundaysBeforeAdvent === 1) return 'Christ the King (Sunday next before Advent)';
  if (sundaysBeforeAdvent <= 4) return `${ORDINALS[sundaysBeforeAdvent]} Sunday before Advent`;
  if (sundaysBeforeAdvent === 5) return 'Last Sunday after Trinity';
  return `${ORDINALS[(daysAfterEaster - 56) / 7]} Sunday after Trinity`;
}

// One all-day calendar entry for every Sunday from `fromIso` to `untilIso`
// inclusive, in the same shape as an events.config.mjs one-off event, flagged
// `liturgical` so the page's Event structured data can leave them out (a
// Sunday's name is not an event anyone attends).
export function sundayEntries(fromIso, untilIso) {
  const [fromYear, fromMonth, fromDay] = fromIso.split('-').map(Number);
  const until = untilIso;
  const entries = [];
  let cursor = utcDate(fromYear, fromMonth, fromDay);
  while (cursor.getUTCDay() !== 0) cursor = addDays(cursor, 1);
  for (; isoDate(cursor) <= until; cursor = addDays(cursor, 7)) {
    const date = isoDate(cursor);
    entries.push({ date, allDay: true, title: sundayName(date), location: '', liturgical: true });
  }
  return entries;
}
