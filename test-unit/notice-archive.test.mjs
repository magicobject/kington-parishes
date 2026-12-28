import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderNoticeArchive, withoutNoticeArchive } from '../scripts/notice-archive.mjs';

const card = (expires, dateLine, extra = '') => `      <div class="noticeboard-card reveal"${expires ? ` data-expires="${expires}"` : ''}>
        <a class="thumb" href="/img/a.webp"><img src="/img/a.webp" alt="A"></a>
        <div class="body"><h3>A</h3><div class="date">${dateLine}</div>${extra}</div>
      </div>
`;

describe('renderNoticeArchive', () => {
  test('copies each dated card, hidden until main.js reveals it', () => {
    const archive = renderNoticeArchive(card('2026-10-17', 'Friday 16 October, 11:00am'));
    assert.match(archive, /<div class="noticeboard-card" data-expires="2026-10-17" style="display:none;">/);
    assert.match(archive, /<h3>A<\/h3>/);
  });

  test('leaves out notices with no expiry date', () => {
    assert.equal(renderNoticeArchive(card('', '3rd Saturday of every month')), '');
  });

  test('lists the most recent first', () => {
    const archive = renderNoticeArchive(card('2026-09-13', 'x') + card('2026-12-26', 'y'));
    assert.ok(archive.indexOf('2026-12-26') < archive.indexOf('2026-09-13'));
  });

  test('adds the year to a date that has none, taken from the day before expiry', () => {
    assert.match(renderNoticeArchive(card('2027-01-01', 'Thursday 31 December, 7pm')), /31 December 2026, 7pm/);
    assert.match(renderNoticeArchive(card('2026-12-26', '24–25 December — all five churches')), /24–25 December 2026 —/);
  });

  test('does not add a second year', () => {
    const archive = renderNoticeArchive(card('2026-10-22', 'Wednesday 21 October 2026, 3:30pm'));
    assert.doesNotMatch(archive, /2026 2026/);
  });

  test('drops the current-works notice, which would be out of date once archived', () => {
    const archive = renderNoticeArchive(card('2027-03-31', 'Grant', '<p class="works-notice"><strong>Building work continues.</strong></p>'));
    assert.doesNotMatch(archive, /works-notice|Building work/);
  });

  test('ends the date line at the venue, dropping invitations and booking links', () => {
    const archive = renderNoticeArchive(card('2027-01-09', 'Friday 8 January, 7pm — St. Mary\'s, Kington. Free event; <a href="x">book by email</a>'));
    assert.match(archive, /<div class="date">Friday 8 January 2027, 7pm — St\. Mary's, Kington<\/div>/);
  });

  test('leaves out a card that has been commented out', () => {
    assert.equal(renderNoticeArchive(`<!--\n${card('2026-10-17', 'x')}-->\n`), '');
  });

  test('can be removed from a page again, so archived cards are not searchable', () => {
    const page = `<h2>Archive</h2>\n${renderNoticeArchive(card('2026-10-17', 'x'))}\n<p>after</p>`;
    assert.equal(withoutNoticeArchive(page), '<h2>Archive</h2>\n\n<p>after</p>');
  });

  test('every dated notice on the real home page is in the archive', () => {
    const homePage = readFileSync(new URL('../src/pages/index.html', import.meta.url), 'utf8');
    const expiryDates = (html) => [...html.matchAll(/data-expires="([^"]+)"/g)].map((match) => match[1]).sort();
    assert.ok(expiryDates(homePage).length > 0);
    assert.deepEqual(expiryDates(renderNoticeArchive(homePage)), expiryDates(homePage));
  });

  test('fails loudly on a dated card it cannot read, rather than dropping it', () => {
    assert.throws(() => renderNoticeArchive('<div class="card" data-expires="2026-10-17">x</div>'), /noticeboard card/);
  });
});
