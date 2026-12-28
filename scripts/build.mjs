#!/usr/bin/env node
// Assembles public/*.html from templates/ + src/pages/*.html +
// src/pages.config.mjs + src/site.config.mjs. Run `npm run build` after
// editing anything in templates/ or src/, and commit the regenerated
// public/*.html — Cloudflare serves that directory as-is.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { NAV, FOOTER_NAV, PAGES } from '../src/pages.config.mjs';
import { SITE } from '../src/site.config.mjs';
import { CHURCHES } from '../src/churches.config.mjs';
import { JOURNEY, SKETCHES } from '../src/journey.config.mjs';
import { renderJourneyNav } from './ridge.mjs';
import { resolveBuildDate } from './build-date.mjs';
import { CLERGY, PTO_CLERGY, CHURCH_OFFICERS } from '../src/people.config.mjs';
import { NEWSLETTER_ISSUES } from '../src/newsletter.config.mjs';
import { ONE_OFF_EVENTS, expandEvents, placeFor, formatEventTime, formatEventDate } from '../src/events.config.mjs';
import { ensureSectionIds, extractSearchEntries, isSearchablePage, isIndexable, isHelpPage } from './build-search-index.mjs';
import { splitNewsletterIssues, formatIssueMonth } from './newsletter-issues.mjs';
import { renderNoticeArchive, withoutNoticeArchive } from './notice-archive.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

// The parishes' real domain, live since 6 September 2026 — used for
// canonical links, Open Graph/Twitter Card URLs and images (absolute URLs
// are required for both), and every sitemap entry. Was the workers.dev
// preview URL for this build's proof-of-concept phase; see
// pages.config.mjs's own note on the noindex pages that remain.
const SITE_URL = 'https://www.kingtonparishes.org.uk';

// The public address of a page: clean, with no ".html" ("/contact", and "/"
// for the home page). Cloudflare serves the clean form with a 200 and sends
// the ".html" form to it with a 307, so canonical tags, og:url, the sitemap
// and structured data must all name the clean one (a canonical or sitemap
// URL that redirects sends search engines mixed signals).
function publicUrl(slug) {
  return slug === 'index' ? `${SITE_URL}/` : `${SITE_URL}/${slug}`;
}

// Rewrites every internal link to a page ("x.html", "/x.html#frag") to its
// clean address ("/x#frag", and "/" for the home page), so a click is one
// 200 instead of a 307 hop. Done once, on each page's finished HTML, so the
// source pages, templates and configs can keep the ".html" names they use to
// refer to files (and `active` matching in the nav keeps working). Links with
// a scheme ("https://…") or that aren't a page name are left alone.
const INTERNAL_PAGE_LINK = /(<a\b[^>]*?\bhref=")\/?([a-z0-9][a-z0-9/-]*)\.html((?:[#?][^"]*)?")/g;
function cleanInternalLinks(html) {
  return html.replace(INTERNAL_PAGE_LINK, (_m, before, slug, after) => `${before}${slug === 'index' ? '/' : `/${slug}`}${after}`);
}

// Falls back for any page that doesn't set its own `image` — the flagship
// aerial shot of St Mary's, Kington, representative of the benefice as a
// whole.
const DEFAULT_OG_IMAGE = '/img/our-churches/kington.webp';
// Today's date, used to filter the calendar's Event structured data down to
// what's still upcoming — Google penalizes Event rich results that list
// events that have already happened, and this list only gets regenerated on
// a rebuild, so "upcoming" means "as of this build" until the next one.
const todayStr = resolveBuildDate(); // London date, or BUILD_DATE (see scripts/build-date.mjs)

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const pageTemplate = read('templates/page.html');
const headerTemplate = read('templates/header.html').trimEnd();
const footerTemplate = read('templates/footer.html').trimEnd();
// The emergency box, "if you're worried" text and officer/council contact
// cards are identical on the homepage's own safeguarding section and on
// safeguarding.html itself — one shared partial via a
// {{SAFEGUARDING_ESSENTIALS}} token (see renderSafeguardingEssentials below)
// instead of hand-duplicating officer names/numbers across both pages.
const safeguardingEssentialsTemplate = read('templates/safeguarding-essentials.html').trim();
// The newsletter signup form is identical wherever it appears (newsletter.html
// and the homepage, so far) — one shared partial via a {{NEWSLETTER_SIGNUP_FORM}}
// token, rather than hand-duplicating the form/its ids across pages.
const newsletterSignupFormPartial = read('templates/newsletter-signup-form.html').trim();
// Leaflet's own stylesheet + script, needed by every page with a map (the
// homepage and each church portal page) — one {{LEAFLET}} token rather than
// the same two tags hand-copied onto each. Each page still loads its own
// map script (churches-map.js or church-map.js) after it.
const leafletPartial = read('templates/leaflet.html').trim();

// Cache-busting for every same-origin stylesheet, script and icon a page
// loads: `<link href="/css/style.css">` becomes
// `<link href="/css/style.css?v=<hash>">`, where the hash is taken from that
// file's own content. A page's HTML therefore only changes when something it
// actually loads has changed — unlike the old ?v=<build number>, which
// rewrote every page on every commit whether or not the CSS/JS had moved,
// and left browsers re-downloading unchanged files after each deploy.
// Runs over the finished HTML, so any <link href="/..."> or <script
// src="/..."> a page adds picks this up without anyone having to remember a
// ?v= — a reference to a file that doesn't exist fails the build instead.
const assetHashes = new Map();
function assetHash(publicPath) {
  if (!assetHashes.has(publicPath)) {
    const file = join(root, 'public', publicPath);
    if (!existsSync(file)) throw new Error(`build: page references ${publicPath}, which doesn't exist in public/`);
    assetHashes.set(publicPath, createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10));
  }
  return assetHashes.get(publicPath);
}

function versionAssetUrls(html) {
  return html.replace(/<(link|script)\b[^>]*>/g, (tag) =>
    tag.replace(/\b(href|src)="(\/(?!\/)[^"?#]+)"/, (_, attr, path) => `${attr}="${path}?v=${assetHash(path)}"`));
}

function readBuildNumber() {
  const file = join(root, 'build-number.json');
  if (!existsSync(file)) return '0000.00.00.000';
  const { date, build } = JSON.parse(readFileSync(file, 'utf8'));
  return `${date}.${String(build).padStart(3, '0')}`;
}

// camelCase site.config.mjs keys become {{UPPER_SNAKE_CASE}} tokens, e.g.
// phoneDisplay -> {{PHONE_DISPLAY}}. Every token is replaced everywhere it
// appears — in templates and in page content alike — so contact details,
// the donate link and other repeated facts only ever need to be typed once.
function tokensFromSite(site, buildNumber) {
  const tokens = { BUILD_NUMBER: buildNumber };
  for (const [key, value] of Object.entries(site)) {
    const token = key.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase();
    tokens[token] = value;
  }
  return tokens;
}

function replaceTokens(html, tokens) {
  let out = html;
  for (const [token, value] of Object.entries(tokens)) {
    out = out.replaceAll(`{{${token}}}`, value);
  }
  return out;
}

// Turns each character into a numeric HTML entity (e.g. "a" -> "&#97;").
// Browsers decode these back to plain text/attribute values automatically,
// so real visitors and the mailto: link both work exactly as normal — but
// the page's raw source never contains the literal email address, which
// stops the simple regex-over-raw-HTML scrapers most bulk email harvesters
// use. It does NOT stop a scraper that actually parses the HTML (anything
// using a real DOM/HTML parser sees the decoded value just like a browser
// does) — there's no way to hide a mailto: link from that class of scraper
// and still have it work as a link.
function encodeEntities(str) {
  return [...str].map((ch) => `&#${ch.codePointAt(0)};`).join('');
}

// Page content can write {{OBFUSCATE_MAILTO:someone@example.com}} instead of
// a plain mailto: href, and the build turns it into an entity-encoded one.
function obfuscateMailtoLinks(html) {
  return html.replace(/\{\{OBFUSCATE_MAILTO:([^}]+)\}\}/g, (_, email) => encodeEntities(`mailto:${email}`));
}

// Renders one clergy/officer card. Used via {{PEOPLE:clergy}} and
// {{PEOPLE:<church-slug>}} tokens (see renderPeopleTokens below) so Our
// People and each church's portal page share the exact same person data —
// add someone to src/people.config.mjs once, and every page that lists them
// picks it up.
// A person with a `photo` gets that portrait at the top of their card in place
// of the generic icon badge; everyone else keeps their icon.
function renderPersonCard({ iconSvg, photo, role, name, bio }) {
  const badge = photo
    ? `<img class="person-photo" src="${photo.src}" alt="${photo.alt}" loading="lazy" width="${photo.width}" height="${photo.height}">`
    : `<div class="icon-badge">${iconSvg}</div>`;
  return `        <div class="card reveal">
          ${badge}
          <div class="tags">${role}</div>
          <h3>${name}</h3>
          <p>${bio}</p>
        </div>`;
}

function renderPeopleCards(list) {
  return list.map(renderPersonCard).join('\n');
}

// {{PEOPLE:clergy}} -> everyone in CLERGY; {{PEOPLE:pto-clergy}} -> everyone
// in PTO_CLERGY (the combined Our People section); {{PEOPLE:pto-<slug>}} ->
// just the PTO_CLERGY entries tagged with that church, for that church's own
// portal page; {{PEOPLE:<slug>}} -> that church's entry in CHURCH_OFFICERS
// (empty/absent slugs just render nothing — a church with no officers listed
// yet simply gets no cards, not an error).
// Must run before ensureSectionIds/extractSearchEntries so each rendered
// person's <h3> is a real heading by the time anchors get injected and the
// search index gets built — not a token search can't see.
function renderPeopleTokens(html) {
  return html.replace(/\{\{PEOPLE:([a-z-]+)\}\}/g, (_, key) => {
    if (key === 'clergy') return renderPeopleCards(CLERGY);
    if (key === 'pto-clergy') return renderPeopleCards(PTO_CLERGY);
    if (key.startsWith('pto-')) return renderPeopleCards(PTO_CLERGY.filter((p) => p.church === key.slice(4)));
    return renderPeopleCards(CHURCH_OFFICERS[key] || []);
  });
}

// Must run before ensureSectionIds, same reasoning as renderPeopleTokens
// above — so the partial's own h3s are real headings by the time anchor ids
// get injected, not a token search can't see.
function renderSafeguardingEssentials(html) {
  return html.replace(/\{\{SAFEGUARDING_ESSENTIALS\}\}/g, () => safeguardingEssentialsTemplate);
}

// One card for {{NEWSLETTERS:recent}}/{{NEWSLETTERS:archive}} — see
// renderNewsletterTokens below.
function renderNewsletterCard({ slug, title, date, summary }) {
  return `        <div class="card reveal">
          <div class="meta">${formatIssueMonth(date)}</div>
          <h3>${title}</h3>
          <p>${summary}</p>
          <a class="pill-link" href="/${slug}">Read this issue</a>
        </div>`;
}

const NEWSLETTER_EMPTY_MESSAGES = {
  recent: 'No issues published yet — sign up below to be the first to know.',
  archive: 'No past issues yet — check back after a few more have gone out.',
};

// {{NEWSLETTERS:recent}} -> issues from the last six months (newest first);
// {{NEWSLETTERS:archive}} -> everything older. Split is computed once per
// build (see splitNewsletterIssues), not client-side — good enough for
// something that only moves a few times a year, and keeps every issue's
// listing entry in one place (src/newsletter.config.mjs) rather than
// duplicated by hand across both listing pages.
function renderNewsletterTokens(html) {
  const { recent, archive } = splitNewsletterIssues(NEWSLETTER_ISSUES);
  return html.replace(/\{\{NEWSLETTERS:(recent|archive)\}\}/g, (_, which) => {
    const issues = which === 'recent' ? recent : archive;
    if (issues.length === 0) {
      return `<p style="color:var(--ink-soft);">${NEWSLETTER_EMPTY_MESSAGES[which]}</p>`;
    }
    return issues.map(renderNewsletterCard).join('\n');
  });
}

// {{JOURNEY_NAV}} -> the home page's journey line: an elevation profile of the
// ride between the five churches, each church's sketch on it and linking to
// its section of Our Churches (see src/journey.config.mjs, scripts/ridge.mjs).
const JOURNEY_PROFILE = JSON.parse(read('src/journey-profile.json'));
function renderJourneyNavToken(html) {
  if (!html.includes('{{JOURNEY_NAV}}')) return html;
  const svg = renderJourneyNav({ churches: CHURCHES, journey: JOURNEY, profile: JOURNEY_PROFILE, sketches: SKETCHES });
  return html.replaceAll('{{JOURNEY_NAV}}', () => svg);
}

// {{CHURCHES_MAP}} -> the homepage's five-pin map; {{CHURCH_MAP:<slug>}} ->
// one church's single-pin map on its portal page. Both carry their pins as
// data-* attributes (read by public/js/churches-map.js / church-map.js —
// an inline <script> would be blocked by the site's CSP), generated from
// src/churches.config.mjs so a church's coordinates only live in one place.
function renderChurchMapTokens(html) {
  return html
    .replace(/\{\{CHURCHES_MAP\}\}/g, () => {
      const pins = CHURCHES.map(({ slug, name, lat, lng }) => ({ name, lat, lng, url: `/church-${slug}` }));
      return `<div id="churches-map" class="map-full-embed" role="region" aria-label="Map showing the locations of our five churches" data-churches="${escapeHtml(JSON.stringify(pins))}"></div>`;
    })
    .replace(/\{\{CHURCH_MAP:([a-z-]+)\}\}/g, (_, slug) => {
      const church = CHURCHES.find((c) => c.slug === slug);
      if (!church) throw new Error(`build: {{CHURCH_MAP:${slug}}} — no church with that slug in src/churches.config.mjs`);
      const name = escapeHtml(church.name);
      return `<div id="church-map" class="map-full-embed" role="region" aria-label="Map showing ${name}" data-lat="${church.lat}" data-lng="${church.lng}" data-name="${name}"></div>`;
    });
}

// {{NOTICE_ARCHIVE}} on services.html -> a hidden copy of every dated card on
// the home page's noticeboard (see scripts/notice-archive.mjs).
function renderNoticeArchiveToken(html) {
  return html.replaceAll('{{NOTICE_ARCHIVE}}', () => renderNoticeArchive(read('src/pages/index.html')));
}

// {{EVENTS_NOSCRIPT}} on calendar.html -> the same plain-text fallback list
// that used to be hand-typed there and hand-mirrored against ONE_OFF_EVENTS
// in public/js/calendar-events.js. Only one-off events, not the recurring
// series' individual occurrences — same scope the hand-written list always
// had. Must run before ensureSectionIds, same reasoning as
// renderPeopleTokens above (harmless here since this content lives inside
// <noscript>, but keeps the token pipeline's ordering rule uniform).
function renderEventsToken(html) {
  return html.replace(/\{\{EVENTS_NOSCRIPT\}\}/g, () =>
    ONE_OFF_EVENTS.map((e) => {
      const suffix = e.location ? ` — ${escapeHtml(e.location)}` : '';
      return `          <li>${formatEventDate(e.date)}${e.allDay ? '' : ', ' + formatEventTime(e)} — ${escapeHtml(e.title)}${suffix}</li>`;
    }).join('\n'));
}

// Event structured data for calendar.html — one schema.org Event per
// concrete occurrence (Google's structured data guidelines want individual
// dated Events, not one Event plus a recurrence rule). Filtered to events
// that haven't happened yet as of this build, so a stale rebuild doesn't
// keep listing events from months back.
function eventStructuredData(pageUrl) {
  const events = expandEvents()
    // A Sunday's liturgical name is a label, not an event anyone attends.
    .filter((e) => e.date >= todayStr && !e.liturgical)
    .map((e) => ({
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: e.title,
      // Whole-day events get a date-only startDate (valid ISO 8601, which
      // schema.org accepts) rather than a made-up time.
      startDate: e.allDay ? e.date : `${e.date}T${e.time}:00`,
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      eventStatus: 'https://schema.org/EventScheduled',
      location: placeFor(e.location),
      organizer: { '@type': 'Organization', name: SITE.orgName, url: SITE_URL },
      url: pageUrl,
    }));
  return events.length ? events : null;
}

// Structured data for the newsletter pages is computed here from
// NEWSLETTER_ISSUES (src/newsletter.config.mjs) rather than hand-authored
// per page in pages.config.mjs — a new issue only needs adding in one
// place, and its schema comes along for free instead of being one more
// thing to remember to keep in sync by hand.
function newsletterIssueStructuredData(issue) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: `InSpire Newsletter — ${issue.title}`,
    description: issue.summary,
    datePublished: issue.date,
    url: publicUrl(issue.slug),
    publisher: { '@type': 'Organization', name: SITE.orgName },
  };
}

function newsletterListStructuredData(issues, pageUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    url: pageUrl,
    itemListElement: issues.map((issue, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: publicUrl(issue.slug),
      name: issue.title,
    })),
  };
}

// Falls back to a computed value for the newsletter pages when the page
// config itself doesn't set structuredData — see the two functions above.
function structuredDataFor(page, pageUrl) {
  if (page.structuredData) return page.structuredData;
  const issue = NEWSLETTER_ISSUES.find((i) => i.slug === page.slug);
  if (issue) return newsletterIssueStructuredData(issue);
  const { recent, archive } = splitNewsletterIssues(NEWSLETTER_ISSUES);
  if (page.slug === 'newsletter') return newsletterListStructuredData(recent, pageUrl);
  if (page.slug === 'newsletter-archive') return newsletterListStructuredData(archive, pageUrl);
  if (page.slug === 'calendar') return eventStructuredData(pageUrl);
  return null;
}

function renderNavItems(links, activeHref) {
  return links
    .map(({ href, label }) => {
      const current = href === activeHref ? ' aria-current="page"' : '';
      return `      <a href="${href}"${current}>${label}</a>`;
    })
    .join('\n');
}

const footerNavItems = FOOTER_NAV.map(({ href, label }) => {
  const external = /^https?:\/\//.test(href);
  const attrs = external ? ' target="_blank" rel="noopener"' : '';
  return `<a href="${href}"${attrs}>${label}</a>`;
}).join('<br>\n        ');

const buildNumber = readBuildNumber();
const tokens = tokensFromSite(SITE, buildNumber);
tokens.NEWSLETTER_SIGNUP_FORM = newsletterSignupFormPartial;
tokens.LEAFLET = leafletPartial;

const footer = replaceTokens(
  footerTemplate.replace('{{FOOTER_NAV_ITEMS}}', footerNavItems),
  tokens,
);

// public/js/calendar-events.js — generated from src/events.config.mjs, same
// "edit the source, not this file" rule as public/*.html. Written before the
// pages themselves, so calendar.html's ?v= hash (see versionAssetUrls) is
// taken from this build's copy, not the previous one. Pre-expanded here
// at build time rather than shipping the recurrence-expansion logic to the
// browser: calendar.js (hand-maintained, not generated) just reads the flat
// window.CALENDAR_EVENTS array.
const calendarEventsJs = `// AUTO-GENERATED — DO NOT EDIT THIS FILE.
// Generated from src/events.config.mjs by scripts/build.mjs on every build.
// Edit the arrays there instead, then run \`npm run build\`.
window.CALENDAR_EVENTS = ${JSON.stringify(expandEvents())};
`;
writeFileSync(join(root, 'public', 'js', 'calendar-events.js'), calendarEventsJs);
console.log('built public/js/calendar-events.js');

const searchEntries = [];
const sitemapUrls = [];

for (const page of PAGES) {
  // {{PEOPLE:...}}/{{NEWSLETTERS:...}} tokens expand to real headings first,
  // so the anchor injection and search indexing below see actual content,
  // not unexpanded tokens. Every heading then gets a real, working anchor
  // before anything else touches this page's content — search results and
  // the page itself can never disagree about where a section actually is.
  const content = ensureSectionIds(renderJourneyNavToken(renderChurchMapTokens(renderEventsToken(renderNewsletterTokens(renderPeopleTokens(renderSafeguardingEssentials(renderNoticeArchiveToken(read(`src/pages/${page.slug}.html`).trimEnd()))))))));

  if (isIndexable(page)) {
    const resolvedForSearch = replaceTokens(withoutNoticeArchive(content), tokens);
    const entries = extractSearchEntries(resolvedForSearch, page);
    // Help-guide entries are indexed but kept in their own search scope —
    // public/js/search-ui.js only surfaces them while already on a help
    // page. See isHelpPage/isSearchablePage in build-search-index.mjs.
    if (isHelpPage(page)) entries.forEach((entry) => { entry.scope = 'help'; });
    searchEntries.push(...entries);
  }

  const pageUrl = publicUrl(page.slug);
  const pageImage = `${SITE_URL}${page.image || DEFAULT_OG_IMAGE}`;

  // Same "real content, not internal-only" test used for search — sitemap.xml
  // lists every page a visitor could actually land on, excluding the build
  // changelog and the 404 page. Listing a noindex page here is harmless (a
  // sitemap is a discovery hint, not an indexing override — Google drops
  // noindex pages from the index regardless of whether they're listed) so
  // this generates a real, complete sitemap now, ready for the day this
  // site's pages stop being noindex, rather than something to remember to
  // build later.
  if (isSearchablePage(page)) sitemapUrls.push(pageUrl);

  let extraHead = '';
  if (page.robots) extraHead += `<meta name="robots" content="${page.robots}">\n`;
  // Extra stylesheets/scripts for one page; versionAssetUrls adds their ?v= hashes.
  if (page.headHtml) extraHead += `${page.headHtml}\n`;
  if (page.canonical !== false) {
    extraHead += `<link rel="canonical" href="${pageUrl}">\n`;
  }
  // Open Graph / Twitter Card metadata — inert while the site stays
  // noindex, but correct and ready for the day it goes live on the
  // parishes' real domain (only SITE_URL needs to change).
  extraHead += `<meta property="og:type" content="website">\n`;
  extraHead += `<meta property="og:site_name" content="${SITE.orgName}">\n`;
  extraHead += `<meta property="og:title" content="${page.title}">\n`;
  extraHead += `<meta property="og:description" content="${page.description}">\n`;
  extraHead += `<meta property="og:url" content="${pageUrl}">\n`;
  extraHead += `<meta property="og:image" content="${pageImage}">\n`;
  extraHead += `<meta name="twitter:card" content="summary_large_image">\n`;
  extraHead += `<meta name="twitter:title" content="${page.title}">\n`;
  extraHead += `<meta name="twitter:description" content="${page.description}">\n`;
  extraHead += `<meta name="twitter:image" content="${pageImage}">\n`;
  const structuredData = structuredDataFor(page, pageUrl);
  if (structuredData) extraHead += `<script type="application/ld+json">${JSON.stringify(structuredData)}</script>\n`;

  const header = page.header
    ? replaceTokens(headerTemplate.replace('{{NAV_ITEMS}}', renderNavItems(NAV, page.active)), tokens)
    : '';
  const pageFooter = page.footer === false ? '' : footer;

  let html = pageTemplate
    .replace('{{TITLE}}', page.title)
    .replace('{{DESCRIPTION}}', page.description)
    .replace('{{EXTRA_HEAD}}', extraHead)
    .replace('{{HEADER}}', header)
    .replace('{{CONTENT}}', content)
    .replace('{{FOOTER}}', pageFooter);

  html = replaceTokens(html, tokens);
  html = obfuscateMailtoLinks(html);
  html = cleanInternalLinks(html);
  html = versionAssetUrls(html);

  mkdirSync(dirname(join(root, 'public', page.slug)), { recursive: true });
  writeFileSync(join(root, 'public', `${page.slug}.html`), html);
  console.log(`built public/${page.slug}.html`);
}

const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls
  .map((url) => `  <url>\n    <loc>${url}</loc>\n  </url>`)
  .join('\n')}\n</urlset>\n`;
writeFileSync(join(root, 'public', 'sitemap.xml'), sitemapXml);
console.log(`built public/sitemap.xml (${sitemapUrls.length} urls)`);

writeFileSync(join(root, 'public', 'search-index.json'), JSON.stringify(searchEntries));
console.log(`built public/search-index.json (${searchEntries.length} entries)`);

