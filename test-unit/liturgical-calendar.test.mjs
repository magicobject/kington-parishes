import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { easterSunday, adventSunday, sundayName, sundayEntries } from '../src/liturgical-calendar.mjs';
import { expandEvents, SUNDAY_NAMES_FROM, SUNDAY_NAMES_UNTIL } from '../src/events.config.mjs';

describe('easterSunday and adventSunday', () => {
  test('Easter matches the published dates', () => {
    assert.equal(easterSunday(2026).toISOString().slice(0, 10), '2026-04-05');
    assert.equal(easterSunday(2027).toISOString().slice(0, 10), '2027-03-28');
    assert.equal(easterSunday(2028).toISOString().slice(0, 10), '2028-04-16');
  });

  test('Advent Sunday is the Sunday from 27 November to 3 December', () => {
    assert.equal(adventSunday(2026).toISOString().slice(0, 10), '2026-11-29');
    assert.equal(adventSunday(2027).toISOString().slice(0, 10), '2027-11-28');
    assert.equal(adventSunday(2028).toISOString().slice(0, 10), '2028-12-03');
  });
});

describe('sundayName', () => {
  test('names the Sundays the parish asked about', () => {
    assert.equal(sundayName('2026-11-29'), 'First Sunday of Advent');
    assert.equal(sundayName('2026-12-06'), 'Second Sunday of Advent');
    assert.equal(sundayName('2026-12-27'), 'First Sunday of Christmas');
    assert.equal(sundayName('2027-01-03'), 'Second Sunday of Christmas');
  });

  test('names the key Sundays of Lent, Easter and Trinity in 2027', () => {
    assert.equal(sundayName('2027-01-31'), 'Fourth Sunday of Epiphany');
    assert.equal(sundayName('2027-02-07'), 'Sunday next before Lent');
    assert.equal(sundayName('2027-02-14'), 'First Sunday of Lent');
    assert.equal(sundayName('2027-03-14'), 'Fifth Sunday of Lent');
    assert.equal(sundayName('2027-03-21'), 'Palm Sunday');
    assert.equal(sundayName('2027-03-28'), 'Easter Day');
    assert.equal(sundayName('2027-05-16'), 'Day of Pentecost (Whit Sunday)');
    assert.equal(sundayName('2027-05-23'), 'Trinity Sunday');
    assert.equal(sundayName('2027-05-30'), 'First Sunday after Trinity');
    assert.equal(sundayName('2027-10-24'), 'Last Sunday after Trinity');
    assert.equal(sundayName('2027-11-21'), 'Christ the King (Sunday next before Advent)');
  });

  test('a day that is not a Sunday has no name', () => {
    assert.equal(sundayName('2026-12-07'), null);
  });

  test('every Sunday over several years gets a name, and the names in a year are unique', () => {
    for (let year = 2026; year <= 2031; year++) {
      const entries = sundayEntries(`${year}-01-01`, `${year}-12-31`);
      assert.ok(entries.length >= 52);
      for (const entry of entries) {
        assert.ok(entry.title && !entry.title.includes('undefined'), `${entry.date}: ${entry.title}`);
      }
      const titles = entries.map((entry) => entry.title);
      assert.equal(new Set(titles).size, titles.length, `duplicate Sunday names in ${year}`);
    }
  });
});

describe('Sunday names on the calendar', () => {
  test('every Sunday from the start to the end of 2027 appears once, as an all-day entry', () => {
    const named = expandEvents().filter((e) => e.liturgical);
    assert.equal(named[0].date >= SUNDAY_NAMES_FROM, true);
    assert.equal(named.at(-1).date <= SUNDAY_NAMES_UNTIL, true);
    assert.equal(named.at(-1).date, '2027-12-26');
    for (const entry of named) {
      assert.equal(entry.allDay, true);
      assert.equal(new Date(`${entry.date}T00:00:00Z`).getUTCDay(), 0);
    }
    assert.equal(new Set(named.map((e) => e.date)).size, named.length);
  });
});
