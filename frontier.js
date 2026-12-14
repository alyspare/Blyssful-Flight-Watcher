// Frontier GoWild board. Reads the JSON files in ../data and draws the page.
(function () {
  'use strict';

  var TZ = 'America/Chicago';
  var ORIGIN = 'DFW';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // ---------- dates (always DFW time) ----------
  var partsFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  function ctParts() { var o = {}; partsFmt.formatToParts(new Date()).forEach(function (p) { o[p.type] = p.value; }); return o; }
  function today() { var p = ctParts(); return p.year + '-' + p.month + '-' + p.day; }
  function toDate(iso) { var a = iso.split('-').map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2] || 1)); }
  function addDays(iso, n) { var d = toDate(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function diffDays(a, b) { return Math.round((toDate(b) - toDate(a)) / 86400000); }
  function fmtLong(iso) { var d = toDate(iso); return DAYS[d.getUTCDay()] + ', ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate(); }
  function fmtShort(iso) { var d = toDate(iso); return MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate(); }
  function fmtMonth(ym) { var d = toDate(ym + '-01'); return MONTHS_LONG[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); }
  function fmtClock(stamp) {
    if (!stamp) return '';
    var h = +stamp.slice(11, 13), m = stamp.slice(14, 16);
    return (h % 12 || 12) + ':' + m + (h < 12 ? ' AM' : ' PM');
  }
  function secsToMidnight() { var p = ctParts(); return 86400 - ((+p.hour % 24) * 3600 + (+p.minute) * 60 + (+p.second)); }
  function ago(isoStamp) {
    if (!isoStamp) return 'never';
    var mins = Math.max(0, Math.round((Date.now() - new Date(isoStamp)) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + ' min ago';
    var h = Math.round(mins / 60);
    return h < 48 ? h + ' h ago' : Math.round(h / 24) + ' days ago';
  }
  function frontierUrl(o, d, iso) {
    var t = toDate(iso);
    var dd = MONTHS[t.getUTCMonth()] + ' ' + String(t.getUTCDate()).padStart(2, '0') + ', ' + t.getUTCFullYear();
    return 'https://booking.flyfrontier.com/Flight/InternalSelect?o1=' + o + '&d1=' + d + '&dd1=' + encodeURIComponent(dd) + '&ADT=1&mon=true&promo=';
  }
  function money(v) { return v == null ? '—' : '$' + (v < 1 ? v.toFixed(2) : (Math.round(v * 100) / 100).toFixed(2).replace(/\.00$/, '')); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function $(id) { return document.getElementById(id); }

  // ---------- state ----------
  var S = {
    data: null, routes: {}, peaks: new Map(), rules: null,
    dir: 'out', date: null, q: '', sort: 'time', gwOnly: true, nonstop: false,
    calMonth: today().slice(0, 7), calSel: null, day: today(),
  };

  function domDays() { return S.rules ? S.rules.windows.domesticDaysBefore : 1; }
  function intlDays() { return S.rules ? S.rules.windows.internationalDaysBefore : 10; }
  function place(code) { var r = S.routes[code]; return r ? r.city + ', ' + r.place : code; }

  // ---------- loading ----------
  function getJson(path, fresh) {
    return fetch(path, { cache: fresh ? 'no-store' : 'default' }).then(function (r) { if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); });
  }

  function loadStatic() {
    return Promise.all([
      getJson('data/routes-dfw.json').catch(function () { return { routes: [] }; }),
      getJson('data/peak-days.json').catch(function () { return { peakDays: [] }; }),
      getJson('data/gowild-rules.json').catch(function () { return null; }),
    ]).then(function (r) {
      (r[0].routes || []).forEach(function (x) { S.routes[x.code] = x; });
      (r[1].peakDays || []).forEach(function (p) { S.peaks.set(p.date, p.period); });
      S.rules = r[2];
    });
  }

  function loadLive() {
    return getJson('data/frontier.json', true)
      .then(function (d) { S.data = d && typeof d === 'object' ? d : { flights: [], pages: {} }; })
      .catch(function () { S.data = { flights: [], pages: {}, missing: true }; });
  }

  // ---------- header status + lede ----------
  function drawStatus() {
    var pill = $('scan-status');
    var label = pill.querySelector('span');
    var st = (S.data && S.data.status) || {};
    pill.className = 'sync';
    if (S.data && S.data.demo) { label.textContent = 'Sample data, not live'; pill.classList.add('stale'); return; }
    if (!st.lastRunAt) { label.textContent = 'Waiting for the first scan'; pill.classList.add('stale'); return; }
    var lastOk = st.lastOkAt;
    var mins = lastOk ? (Date.now() - new Date(lastOk)) / 60000 : Infinity;
    if (st.blocked && !st.ok) {
      label.textContent = 'Frontier blocked the last scan · data from ' + ago(lastOk);
      pill.classList.add('off');
    } else if (mins > 90) {
      label.textContent = 'Updated ' + ago(lastOk) + ' · scans may be paused';
      pill.classList.add('stale');
    } else {
      label.textContent = 'Updated ' + ago(lastOk);
    }
  }

  function drawLede() {
    var flyNow = addDays(today(), domDays());
    var lede = $('lede');
    lede.textContent = '';
    var flights = (S.data && S.data.flights) || [];
    var dests = new Set(flights.filter(function (f) { return f.o === ORIGIN && f.date === flyNow && f.gw !== null; }).map(function (f) { return f.d; }));
    var checked = Object.keys((S.data && S.data.pages) || {}).some(function (k) { return k.indexOf(ORIGIN + '-') === 0 && k.slice(-10) === flyNow; });
    lede.appendChild(document.createTextNode('You can book GoWild seats now on domestic flights leaving '));
    lede.appendChild(el('b', null, fmtLong(flyNow)));
    if (checked) {
      lede.appendChild(document.createTextNode('. At the last check, '));
      lede.appendChild(el('b', null, dests.size + (dests.size === 1 ? ' destination' : ' destinations')));
      lede.appendChild(document.createTextNode(' had GoWild seats from DFW that day.'));
    } else {
      lede.appendChild(document.createTextNode('. That date hasn\'t been checked yet.'));
    }
    if (S.peaks.has(flyNow)) lede.appendChild(document.createTextNode(' It\'s a peak day, so a peak-day charge is added.'));
  }

  // ---------- booking windows ----------
  function drawWindows() {
    var t = today();
    var dom = addDays(t, domDays());
    $('t-dom').textContent = fmtLong(dom);
    $('t-dom-days').textContent = String(domDays());
    $('t-intl').textContent = 'Through ' + fmtShort(addDays(t, intlDays()));
    $('t-intl-days').textContent = String(intlDays());
    $('t-next').textContent = fmtLong(addDays(dom, 1));
    var pk = $('t-dom-peak');
    pk.textContent = '';
    var pill = S.peaks.has(dom) ? el('span', 'pill warn', 'Peak day · ' + S.peaks.get(dom)) : el('span', 'pill ok', 'No peak charge');
    pk.appendChild(pill);
    if (S.rules) {
      var c = S.rules.charges;
      ['pk-low', 'c-pk-low'].forEach(function (id) { $(id).textContent = String(c.peakDayLow); });
      ['pk-high', 'c-pk-high'].forEach(function (id) { $(id).textContent = String(c.peakDayHigh); });
      $('c-fare').textContent = c.fare.toFixed(2);
      $('c-early').textContent = String(c.earlyBookingFrom);
    }
  }

  function tick() {
    var s = secsToMidnight();
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    $('t-count').textContent = h + 'h ' + String(m).padStart(2, '0') + 'm ' + String(sec).padStart(2, '0') + 's';
    if (today() !== S.day) {
      S.day = today();
      S.date = null;
      drawAll();
    }
  }

  // ---------- live board ----------
  function pagesFor(dir) {
    var pages = (S.data && S.data.pages) || {};
    return Object.keys(pages).filter(function (k) {
      var parts = k.split('-');
      return dir === 'out' ? parts[0] === ORIGIN : parts[1] === ORIGIN;
    }).map(function (k) { var p = k.split('-'); return { key: k, o: p[0], d: p[1], date: k.slice(-10), info: pages[k] }; });
  }

  function availableDates() {
    var t = today();
    var set = new Set(pagesFor(S.dir).map(function (p) { return p.date; }).filter(function (d) { return d >= t; }));
    var flyNow = addDays(t, domDays());
    set.add(flyNow);
    return Array.from(set).sort();
  }

  function drawDates() {
    var box = $('dates');
    var dates = availableDates();
    var flyNow = addDays(today(), domDays());
    if (!S.date || dates.indexOf(S.date) < 0) S.date = dates.indexOf(flyNow) >= 0 ? flyNow : dates[0];
    box.textContent = '';
    dates.forEach(function (d) {
      var label = d === today() ? 'Today' : d === flyNow ? 'Tomorrow · Fly now' : fmtLong(d);
      if (S.peaks.has(d)) label += ' $';
      var b = el('button', null, label);
      b.type = 'button';
      b.setAttribute('aria-pressed', d === S.date ? 'true' : 'false');
      b.addEventListener('click', function () { S.date = d; drawDates(); drawBoard(); });
      box.appendChild(b);
    });
  }

  function seatsPill(f) {
    if (f.gw === null) return el('span', 'pill muted', 'No GoWild');
    if (f.gwSeats === null || f.gwSeats === undefined) return el('span', 'pill ok', 'Open');
    return el('span', 'pill ' + (f.gwSeats <= 2 ? 'warn' : 'ok'), f.gwSeats + ' left');
  }

  function trendText(f) {
    var h = f.history || [];
    if (h.length < 2 || f.gw === null) return '';
    var prev = h[h.length - 2];
    if (prev[1] === f.gwSeats) return '';
    if (prev[2] === null) return 'just opened ' + ago(h[h.length - 1][0]);
    if (prev[1] != null && f.gwSeats != null) return (f.gwSeats < prev[1] ? '↓' : '↑') + ' from ' + prev[1] + ' left';
    return '';
  }

  function drawBoard() {
    var dests = $('dests');
    var noneCard = $('none-card');
    var noneList = $('none-list');
    dests.textContent = '';
    noneList.textContent = '';

    var date = S.date;
    var pages = pagesFor(S.dir).filter(function (p) { return p.date === date; });
    var flights = ((S.data && S.data.flights) || []).filter(function (f) {
      return f.date === date && (S.dir === 'out' ? f.o === ORIGIN : f.d === ORIGIN);
    });

    var groups = new Map();
    pages.forEach(function (p) {
      var other = S.dir === 'out' ? p.d : p.o;
      groups.set(other, { code: other, page: p, flights: [] });
    });
    flights.forEach(function (f) {
      var other = S.dir === 'out' ? f.d : f.o;
      if (!groups.has(other)) groups.set(other, { code: other, page: null, flights: [] });
      groups.get(other).flights.push(f);
    });

    var q = S.q;
    var shown = [];
    var without = [];
    groups.forEach(function (g) {
      if (q) {
        var hay = (g.code + ' ' + place(g.code) + ' ' + ((S.routes[g.code] || {}).region || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return;
      }
      var list = g.flights.filter(function (f) { return !S.nonstop || f.stops === 0; });
      var gw = list.filter(function (f) { return f.gw !== null; });
      g.list = S.gwOnly ? gw : list;
      g.gw = gw;
      g.low = gw.length ? Math.min.apply(null, gw.map(function (f) { return f.gw; })) : null;
      g.seats = gw.reduce(function (n, f) { return n + (f.gwSeats == null ? 9 : f.gwSeats); }, 0);
      g.first = gw.length ? gw[0].dep : (list[0] ? list[0].dep : '9');
      if (g.list.length && (!S.gwOnly || gw.length)) shown.push(g); else without.push(g);
    });

    shown.sort(function (a, b) {
      if (S.sort === 'price') return (a.low == null ? 1e9 : a.low) - (b.low == null ? 1e9 : b.low) || (a.first < b.first ? -1 : 1);
      if (S.sort === 'seats') return b.seats - a.seats || (a.first < b.first ? -1 : 1);
      return a.first < b.first ? -1 : a.first > b.first ? 1 : 0;
    });

    var totalGwFlights = shown.reduce(function (n, g) { return n + g.gw.length; }, 0);
    var summary = $('summary');
    summary.textContent = '';
    var checkedTimes = pages.map(function (p) { return p.info && p.info.checkedAt; }).filter(Boolean).sort();
    if (!pages.length) {
      summary.textContent = fmtLong(date) + ' hasn\'t been checked yet. Scans start with the fly-now date and fill in through the day.';
    } else {
      summary.appendChild(el('b', null, String(shown.filter(function (g) { return g.gw.length; }).length)));
      summary.appendChild(document.createTextNode(' of ' + groups.size + ' routes have GoWild seats on ' + fmtLong(date) + ' (' + totalGwFlights + ' flights). Oldest check ' + ago(checkedTimes[0]) + '.'));
    }

    if (!shown.length && pages.length) {
      dests.appendChild(el('p', 'empty', S.gwOnly ? 'No GoWild seats matched at the last check. Seats open and close all day, so check back.' : 'No flights match these filters.'));
    }

    shown.forEach(function (g) {
      var card = el('article', 'card dest');
      var head = el('div', 'dest-head');
      head.appendChild(el('span', 'code-chip', g.code));
      var name = el('div', 'dest-name');
      name.appendChild(el('div', 'dest-city', S.dir === 'out' ? place(g.code) : place(g.code) + ' → DFW'));
      var r = S.routes[g.code];
      name.appendChild(el('div', 'dest-meta', (r ? r.region : 'Connection') + (r && r.type === 'International' ? ' · International' : '')));
      head.appendChild(name);
      if (g.low != null) {
        var low = el('div', 'dest-low');
        low.appendChild(el('div', 'from', 'GoWild from'));
        low.appendChild(el('div', 'price', money(g.low)));
        head.appendChild(low);
      }
      card.appendChild(head);

      var ul = el('ul', 'flights');
      g.list.forEach(function (f) {
        var li = el('li', 'flight' + (f.gw === null ? ' no-gw' : ''));
        var left = el('div');
        left.appendChild(el('div', 'flight-times', fmtClock(f.dep) + ' → ' + fmtClock(f.arr)));
        var stops = f.stops === 0 ? 'Nonstop' : f.stops + ' stop' + (f.stops > 1 ? 's' : '') + ' · ' + (f.via || []).join(', ');
        left.appendChild(el('div', 'flight-sub', (f.flightNos || []).join(' + ') + ' · ' + stops));
        var tr = trendText(f);
        if (tr) left.appendChild(el('div', 'trend', tr));
        var right = el('div', 'flight-fare');
        if (f.gw !== null) right.appendChild(el('span', 'gw', money(f.gw)));
        right.appendChild(seatsPill(f));
        var other = [];
        if (f.den != null) other.push('Den ' + money(f.den));
        if (f.std != null) other.push('Std ' + money(f.std));
        if (other.length) right.appendChild(el('span', 'other', other.join(' · ')));
        li.appendChild(left);
        li.appendChild(right);
        ul.appendChild(li);
      });
      card.appendChild(ul);

      var foot = el('div', 'dest-foot');
      var checked = g.page && g.page.info ? 'Checked ' + ago(g.page.info.checkedAt) : 'Not checked yet';
      foot.appendChild(el('span', null, checked));
      var o = S.dir === 'out' ? ORIGIN : g.code;
      var d = S.dir === 'out' ? g.code : ORIGIN;
      var a = el('a', 'btn primary sm', 'Search on Frontier');
      a.href = frontierUrl(o, d, date);
      a.target = '_blank';
      a.rel = 'noopener';
      foot.appendChild(a);
      card.appendChild(foot);
      dests.appendChild(card);
    });

    without.sort(function (a, b) { return a.code < b.code ? -1 : 1; });
    noneCard.hidden = !without.length || !S.gwOnly;
    without.forEach(function (g) {
      var o = S.dir === 'out' ? ORIGIN : g.code;
      var d = S.dir === 'out' ? g.code : ORIGIN;
      var a = el('a', 'none-item');
      a.href = frontierUrl(o, d, date);
      a.target = '_blank';
      a.rel = 'noopener';
      a.appendChild(document.createTextNode(g.code + ' '));
      var info = g.page && g.page.info;
      var note = !info ? 'not checked' : info.status === 'ok' ? ago(info.checkedAt) : info.status === 'blocked' ? 'blocked' : 'error';
      a.appendChild(el('small', null, note));
      a.title = place(g.code);
      noneList.appendChild(a);
    });
  }

  // ---------- peak calendar ----------
  function drawCalendar() {
    var t = today();
    var first = t.slice(0, 7);
    $('cal-prev').disabled = S.calMonth <= first;
    $('cal-next').disabled = S.calMonth >= '2027-12';
    $('cal-month').textContent = fmtMonth(S.calMonth);
    var grid = $('cal-grid');
    grid.textContent = '';
    ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].forEach(function (d) { grid.appendChild(el('div', 'dow', d)); });
    var lead = toDate(S.calMonth + '-01').getUTCDay();
    for (var i = 0; i < lead; i++) grid.appendChild(el('span', 'day blank'));
    var flyNow = addDays(t, domDays()), intlEnd = addDays(t, intlDays());
    for (var cur = S.calMonth + '-01'; cur.slice(0, 7) === S.calMonth; cur = addDays(cur, 1)) {
      (function (iso) {
        var b = el('button', 'day', String(+iso.slice(8)));
        b.type = 'button';
        var label = fmtLong(iso);
        if (iso < t) b.classList.add('past');
        if (iso === t) b.classList.add('today');
        if (iso >= t && iso <= intlEnd) b.classList.add('intl');
        if (iso === flyNow) { b.classList.add('flynow'); label += ', fly now'; }
        if (S.peaks.has(iso)) { b.classList.add('peak'); label += ', peak day'; }
        if (iso === S.calSel) b.classList.add('sel');
        b.setAttribute('aria-label', label);
        b.addEventListener('click', function () { S.calSel = iso; drawCalendar(); drawDetail(); });
        grid.appendChild(b);
      })(cur);
    }
  }

  function drawDetail() {
    var box = $('cal-detail');
    var sel = S.calSel;
    if (!sel) { box.textContent = 'Tap a date to see when GoWild booking opens for it.'; return; }
    var t = today();
    box.textContent = '';
    box.appendChild(el('strong', null, fmtLong(sel) + ': '));
    if (sel < t) { box.appendChild(document.createTextNode('this date has passed.')); return; }
    function when(open) { return open <= t ? 'open now' : 'opens ' + fmtLong(open); }
    var text = 'domestic ' + when(addDays(sel, -domDays())) + '; international ' + when(addDays(sel, -intlDays())) + '. ';
    if (S.peaks.has(sel)) {
      var c = S.rules ? S.rules.charges : { peakDayLow: 59, peakDayHigh: 229 };
      text += 'Peak day (' + S.peaks.get(sel) + '): add $' + c.peakDayLow + '–$' + c.peakDayHigh + ' per segment.';
    } else {
      text += 'Not a peak day.';
    }
    box.appendChild(document.createTextNode(text));
  }

  function drawPeakList() {
    var list = $('peaklist');
    list.textContent = '';
    var t = today();
    var rows = Array.from(S.peaks.keys()).filter(function (d) { return d >= t; }).sort();
    var groups = [];
    rows.forEach(function (d) {
      var g = groups[groups.length - 1];
      var period = S.peaks.get(d);
      if (g && g.period === period && diffDays(g.dates[g.dates.length - 1], d) <= 3) g.dates.push(d);
      else groups.push({ period: period, dates: [d] });
    });
    groups.slice(0, 7).forEach(function (g) {
      var runs = [];
      g.dates.forEach(function (d) { var r = runs[runs.length - 1]; if (r && diffDays(r[1], d) === 1) r[1] = d; else runs.push([d, d]); });
      var prev = null;
      var text = runs.map(function (r) {
        var s = r[0].slice(0, 7) === prev ? String(+r[0].slice(8)) : fmtShort(r[0]);
        if (r[1] !== r[0]) s += '–' + (r[1].slice(0, 7) === r[0].slice(0, 7) ? String(+r[1].slice(8)) : fmtShort(r[1]));
        prev = r[1].slice(0, 7);
        return s;
      }).join(', ');
      var li = el('li');
      li.appendChild(el('span', 'when', text));
      li.appendChild(el('span', 'what', g.period));
      list.appendChild(li);
    });
    if (!groups.length) list.appendChild(el('li', null, 'No more peak days on file.'));
  }

  function shiftMonth(ym, n) { var d = toDate(ym + '-01'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); }

  // ---------- wiring ----------
  function drawAll() {
    drawStatus();
    drawLede();
    drawWindows();
    drawDates();
    drawBoard();
    drawCalendar();
    drawDetail();
    drawPeakList();
  }

  document.querySelectorAll('#dir button').forEach(function (b) {
    b.addEventListener('click', function () {
      S.dir = b.getAttribute('data-dir');
      document.querySelectorAll('#dir button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      S.date = null;
      drawDates();
      drawBoard();
    });
  });
  $('q').addEventListener('input', function (e) { S.q = e.target.value.trim().toLowerCase(); drawBoard(); });
  $('sort').addEventListener('change', function (e) { S.sort = e.target.value; drawBoard(); });
  $('gw-only').addEventListener('change', function (e) { S.gwOnly = e.target.checked; drawBoard(); });
  $('nonstop').addEventListener('change', function (e) { S.nonstop = e.target.checked; drawBoard(); });
  $('cal-prev').addEventListener('click', function () { S.calMonth = shiftMonth(S.calMonth, -1); drawCalendar(); });
  $('cal-next').addEventListener('click', function () { S.calMonth = shiftMonth(S.calMonth, 1); drawCalendar(); });

  loadStatic().then(loadLive).then(function () {
    drawAll();
    tick();
    setInterval(tick, 1000);
    // New scans land about every 30 minutes; look for them every 5.
    setInterval(function () { loadLive().then(function () { drawStatus(); drawLede(); drawDates(); drawBoard(); }); }, 5 * 60000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') loadLive().then(function () { drawStatus(); drawLede(); drawDates(); drawBoard(); });
    });
  });
})();
