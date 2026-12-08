// The /loop display page: a never-ending carousel for a screen on a wall.
// It shows every current "What's coming up" noticeboard poster from the home
// page, then every calendar event in the next three weeks, each for ten
// seconds, then starts again.
//
// Nothing here is a second copy of the content: the posters are read from
// the home page's own markup (so a new poster or an expired one needs no
// change here) and the events from window.CALENDAR_EVENTS, the generated file
// the Calendar page uses. The list is re-read every 15 minutes, so a screen
// left running for days stays right without anyone touching it.
//
// URL option for testing only: /loop?seconds=2 sets the seconds per slide.
(function () {
  var DEFAULT_SECONDS_PER_SLIDE = 10;
  var LOOKAHEAD_DAYS = 21;
  var REFRESH_EVERY_MS = 15 * 60 * 1000;
  var IDLE_CURSOR_HIDE_MS = 3000;

  var stage = document.getElementById('loop-stage');
  var main = document.querySelector('main.loop');
  var barFill = document.getElementById('loop-bar-fill');
  var countLabel = document.getElementById('loop-count');
  var fullscreenButton = document.getElementById('loop-fullscreen');
  if (!stage || !main || !barFill || !countLabel || !fullscreenButton) return;

  var slideMs = readSlideMs();
  var slides = [];
  var shownIndex = -1;
  var advanceTimer = null;

  function readSlideMs() {
    var requested = Number(new URLSearchParams(location.search).get('seconds'));
    var seconds = requested >= 1 && requested <= 120 ? requested : DEFAULT_SECONDS_PER_SLIDE;
    return seconds * 1000;
  }

  // ---------- dates ----------

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function isoDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function startOfToday() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function parseIsoDate(iso) { return new Date(iso + 'T00:00:00'); }

  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function formatLongDate(iso) {
    var d = parseIsoDate(iso);
    return DAY_NAMES[d.getDay()] + ' ' + d.getDate() + ' ' + MONTH_NAMES[d.getMonth()];
  }

  // "19:00" -> "7:00pm", "10:30" -> "10:30am", "12:00" -> "12:00noon"
  function formatTime(hhmm) {
    var parts = hhmm.split(':');
    var hour = Number(parts[0]);
    var minutes = parts[1];
    if (hour === 12 && minutes === '00') return '12:00noon';
    var suffix = hour >= 12 ? 'pm' : 'am';
    return ((hour + 11) % 12 + 1) + ':' + minutes + suffix;
  }

  // ---------- reading the content ----------

  function normaliseTitle(title) {
    return title.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/&/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function readPosterSlides(homePageHtml) {
    var homePage = new DOMParser().parseFromString(homePageHtml, 'text/html');
    var today = startOfToday();
    var posterSlides = [];
    homePage.querySelectorAll('#noticeboard .noticeboard-card').forEach(function (card) {
      var expires = card.getAttribute('data-expires');
      if (expires && today >= parseIsoDate(expires)) return;
      var image = card.querySelector('img');
      var title = card.querySelector('h3');
      var when = card.querySelector('.date');
      if (!image || !title) return;
      posterSlides.push({
        kind: 'poster',
        imageUrl: image.getAttribute('src'),
        imageAlt: image.getAttribute('alt') || '',
        title: title.textContent.trim(),
        when: when ? when.textContent.trim().replace(/\.\s*Free event;.*$/, '') : ''
      });
    });
    return posterSlides;
  }

  function readEventSlides(posterSlides) {
    var all = window.CALENDAR_EVENTS || [];
    var first = isoDate(startOfToday());
    var lastDay = startOfToday();
    lastDay.setDate(lastDay.getDate() + LOOKAHEAD_DAYS);
    var last = isoDate(lastDay);

    // An event that already has its own poster slide is not shown twice.
    var posterTitles = posterSlides.map(function (poster) { return normaliseTitle(poster.title); });
    function hasPoster(eventTitle) {
      var plain = normaliseTitle(eventTitle);
      return plain !== '' && posterTitles.some(function (posterTitle) { return posterTitle.indexOf(plain) !== -1; });
    }

    return all
      .filter(function (ev) { return ev.date >= first && ev.date <= last && !ev.liturgical && !hasPoster(ev.title); })
      .sort(function (a, b) { return a.date === b.date ? (a.time || '').localeCompare(b.time || '') : a.date.localeCompare(b.date); })
      .map(function (ev) {
        return { kind: 'event', date: ev.date, time: ev.allDay || !ev.time ? '' : formatTime(ev.time), title: ev.title, location: ev.location || '' };
      });
  }

  function loadSlides() {
    return fetch('/', { cache: 'no-cache' })
      .then(function (response) { return response.ok ? response.text() : ''; })
      .catch(function () { return ''; })
      .then(function (homePageHtml) {
        // If the home page can't be read, keep what we already have rather
        // than dropping the posters from the loop.
        var posterSlides = homePageHtml ? readPosterSlides(homePageHtml) : slides.filter(function (s) { return s.kind === 'poster'; });
        return posterSlides.concat(readEventSlides(posterSlides));
      });
  }

  // ---------- drawing a slide ----------

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function buildSlide(slide) {
    var node = el('article', 'loop-slide loop-slide-' + slide.kind);
    if (slide.kind === 'poster') {
      var image = el('img', 'loop-poster');
      image.src = slide.imageUrl;
      image.alt = slide.imageAlt;
      var text = el('div', 'loop-text');
      text.appendChild(el('p', 'loop-kicker', "What's coming up"));
      text.appendChild(el('h2', 'loop-title', slide.title));
      if (slide.when) text.appendChild(el('p', 'loop-when', slide.when));
      node.appendChild(image);
      node.appendChild(text);
    } else {
      var body = el('div', 'loop-text loop-text-centred');
      body.appendChild(el('p', 'loop-kicker', 'In the next three weeks'));
      body.appendChild(el('p', 'loop-day', formatLongDate(slide.date)));
      if (slide.time) body.appendChild(el('p', 'loop-time', slide.time));
      body.appendChild(el('h2', 'loop-title', slide.title));
      if (slide.location) body.appendChild(el('p', 'loop-where', slide.location));
      node.appendChild(body);
    }
    return node;
  }

  function restartProgressBar() {
    barFill.style.transition = 'none';
    barFill.style.width = '0';
    void barFill.offsetWidth; // let the reset take effect before animating
    barFill.style.transition = 'width ' + slideMs + 'ms linear';
    barFill.style.width = '100%';
  }

  function showNothingPlanned() {
    stage.replaceChildren(buildEmptySlide());
    countLabel.textContent = '';
    main.setAttribute('data-state', 'ready');
  }

  function buildEmptySlide() {
    var node = el('article', 'loop-slide loop-slide-event');
    var body = el('div', 'loop-text loop-text-centred');
    body.appendChild(el('h2', 'loop-title', 'Kington Parishes'));
    body.appendChild(el('p', 'loop-when', 'Nothing is booked in the next three weeks. See kingtonparishes.org.uk for services and news.'));
    node.appendChild(body);
    return node;
  }

  function showNext() {
    if (slides.length === 0) {
      showNothingPlanned();
      barFill.style.transition = 'none';
      barFill.style.width = '0';
    } else {
      shownIndex = (shownIndex + 1) % slides.length;
      var node = buildSlide(slides[shownIndex]);
      node.classList.add('loop-enter');
      stage.replaceChildren(node);
      requestAnimationFrame(function () { requestAnimationFrame(function () { node.classList.remove('loop-enter'); }); });
      countLabel.textContent = (shownIndex + 1) + ' of ' + slides.length;
      main.setAttribute('data-state', 'ready');
      main.setAttribute('data-slide-index', String(shownIndex));
      restartProgressBar();
    }
    advanceTimer = setTimeout(showNext, slideMs);
  }

  function refreshSlides() {
    loadSlides().then(function (fresh) {
      slides = fresh;
      if (shownIndex >= slides.length) shownIndex = slides.length - 1;
    });
  }

  // ---------- full screen, wake lock, idle cursor ----------

  function isFullscreen() { return !!document.fullscreenElement; }
  function syncFullscreenButton() { fullscreenButton.hidden = isFullscreen() || !document.documentElement.requestFullscreen; }

  function enterFullscreen() {
    if (isFullscreen() || !document.documentElement.requestFullscreen) return;
    document.documentElement.requestFullscreen().catch(function () { /* the browser said no: the button stays */ });
  }

  // Browsers only allow full screen from a click or key press, so a page
  // can't take over the screen by itself on load. The first click or key
  // press anywhere does it; so does the button, and F.
  fullscreenButton.addEventListener('click', enterFullscreen);
  document.addEventListener('click', enterFullscreen);
  document.addEventListener('keydown', function (event) { if (event.key === 'f' || event.key === 'F' || event.key === 'Enter') enterFullscreen(); });
  document.addEventListener('fullscreenchange', syncFullscreenButton);
  syncFullscreenButton();

  function keepScreenAwake() {
    if (!navigator.wakeLock) return;
    navigator.wakeLock.request('screen').catch(function () { /* not allowed right now: carry on */ });
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') keepScreenAwake(); });
  keepScreenAwake();

  var idleTimer = null;
  function wakeCursor() {
    main.classList.remove('loop-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { main.classList.add('loop-idle'); }, IDLE_CURSOR_HIDE_MS);
  }
  document.addEventListener('mousemove', wakeCursor);
  wakeCursor();

  // ---------- go ----------

  loadSlides().then(function (firstSlides) {
    slides = firstSlides;
    showNext();
    setInterval(refreshSlides, REFRESH_EVERY_MS);
  });
})();
