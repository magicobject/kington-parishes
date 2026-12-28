// Builds the "past events" archive on the Services page from the dated cards
// on the home page's noticeboard, so a poster is only ever written once.
// Each copy starts hidden; public/js/main.js reveals it once its
// data-expires date has passed (and hides the home page original).

// A card ends at the first </div> indented the same as its opening tag.
const DATED_CARD = /^([ \t]*)<div class="noticeboard-card[^"]*" data-expires="(\d{4}-\d{2}-\d{2})">\r?\n[\s\S]*?^\1<\/div>/gm;

const FIRST_DATE_WITHOUT_YEAR = /(<div class="date">[^<]*?\d{1,2} (?:January|February|March|April|May|June|July|August|September|October|November|December))(?! \d{4})/;

// Everything after the venue ("All welcome.", "book by email") invites people
// to an event that is over. "St." is not the end of a sentence.
const AFTER_THE_VENUE = /(<div class="date">(?:(?!<\/div>)[\s\S])*?)(?<!\bSt)\. (?=[A-Z])(?:(?!<\/div>)[\s\S])*/;

const ARCHIVE_START = '<!-- notice-archive -->';
const ARCHIVE_END = '<!-- /notice-archive -->';

// For the search index: hidden copies must not be found, least of all those of
// events that have not happened yet.
export function withoutNoticeArchive(html) {
  return html.replace(new RegExp(`${ARCHIVE_START}[\\s\\S]*?${ARCHIVE_END}`, 'g'), '');
}

// A card expires the day after its event, so the event's year is the year of
// the day before.
function eventYear(expiresIsoDate) {
  const expires = new Date(`${expiresIsoDate}T00:00:00Z`);
  expires.setUTCDate(expires.getUTCDate() - 1);
  return expires.getUTCFullYear();
}

function toArchiveCard(cardHtml, expiresIsoDate) {
  return cardHtml
    .replace(/^([ \t]*<div class=")[^"]*("[^>]*)>/, '$1noticeboard-card$2 style="display:none;">')
    // "Building work continues…" is news about now, not part of the past event.
    .replace(/<p class="works-notice">[\s\S]*?<\/p>/g, '')
    .replace(AFTER_THE_VENUE, '$1')
    .replace(FIRST_DATE_WITHOUT_YEAR, `$1 ${eventYear(expiresIsoDate)}`);
}

export function renderNoticeArchive(homePageSource) {
  const homePageHtml = homePageSource.replace(/<!--[\s\S]*?-->/g, '');
  const cards = [...homePageHtml.matchAll(DATED_CARD)].map((match) => ({ html: match[0], expires: match[2] }));
  const datedNoticeCount = (homePageHtml.match(/data-expires="/g) ?? []).length;
  if (cards.length !== datedNoticeCount) {
    throw new Error(`build: the home page has ${datedNoticeCount} data-expires dates but only ${cards.length} readable noticeboard cards. Each must be <div class="noticeboard-card …" data-expires="YYYY-MM-DD">, closed by a </div> at the same indent.`);
  }
  if (cards.length === 0) return '';
  const archiveCards = cards
    .sort((a, b) => b.expires.localeCompare(a.expires))
    .map((card) => toArchiveCard(card.html, card.expires))
    .join('\n');
  return `${ARCHIVE_START}\n${archiveCards}\n${ARCHIVE_END}`;
}
