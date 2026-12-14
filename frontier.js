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
    dir: 'out', date: null, q: '', sort: 'time', gwOnly: true, nonstop: false, topOnly: false, top: [], sheet: null,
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
      (r[0].routes || []).forEach(function (x) { S.routes[x.code] = x; if (x.top) S.top.push(x.code); });
      (r[1].peakDays || []).forEach(function (p) { S.peaks.set(p.date, p.period); });
      S.rules = r[2];
    });
  }

  function loadLive() {
    return getJson('data/frontier.json', true)
      .then(function (d) { S.data = d && typeof d === 'object' ? d : { flights: [], pages: {} }; if (Array.isArray(S.data.top) && S.data.top.length) S.top = S.data.top; })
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
  function isTop(code) { return S.top.indexOf(code) >= 0; }
  function laneKey(o, d, date) { return o + '-' + d + '-' + date; }
  function laneEnds(code) { return S.dir === 'out' ? [ORIGIN, code] : [code, ORIGIN]; }
  function pageInfo(code, date) { var e = laneEnds(code); return ((S.data && S.data.pages) || {})[laneKey(e[0], e[1], date)] || null; }
  function laneFlights(code, date) {
    var e = laneEnds(code);
    return ((S.data && S.data.flights) || []).filter(function (f) { return f.date === date && f.o === e[0] && f.d === e[1]; });
  }
  function laneWindowOpens(code, date) {
    var r = S.routes[code];
    var days = r && r.type === 'International' ? intlDays() : domDays();
    return addDays(date, -days);
  }
  function shortClock(stamp) {
    if (!stamp) return '';
    var h = +stamp.slice(11, 13), m = stamp.slice(14, 16);
    return (h % 12 || 12) + ':' + m + (h < 12 ? 'a' : 'p');
  }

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
    set.add(addDays(t, domDays()));
    if (S.date && S.date >= t) set.add(S.date);
    return Array.from(set).sort();
  }

  function drawDates() {
    var box = $('dates');
    var dates = availableDates();
    var flyNow = addDays(today(), domDays());
    if (!S.date || S.date < today()) S.date = flyNow;
    box.textContent = '';
    dates.forEach(function (d) {
      var label = d === today() ? 'Today' : d === flyNow ? 'Tomorrow · Fly now' : fmtLong(d);
      if (S.peaks.has(d)) label += ' $';
      var b = el('button', null, label);
      b.type = 'button';
      b.setAttribute('aria-pressed', d === S.date ? 'true' : 'false');
      b.addEventListener('click', function () { S.date = d; drawLive(); });
      box.appendChild(b);
    });
    var any = $('any-date');
    any.min = today();
    any.value = S.date;
  }

  function seatsPill(f, short) {
    if (f.gw === null) return el('span', 'pill muted', short ? '—' : 'No GoWild');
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

  // Every lane for the chosen direction and date, with what the last scan found.
  function buildLanes(date) {
    var codes = new Set(Object.keys(S.routes));
    S.top.forEach(function (c) { codes.add(c); });
    pagesFor(S.dir).forEach(function (p) { if (p.date === date) codes.add(S.dir === 'out' ? p.d : p.o); });
    ((S.data && S.data.flights) || []).forEach(function (f) {
      if (f.date !== date) return;
      if (S.dir === 'out' && f.o === ORIGIN) codes.add(f.d);
      if (S.dir === 'back' && f.d === ORIGIN) codes.add(f.o);
    });
    codes.delete(ORIGIN);
    return Array.from(codes).map(function (code) {
      var all = laneFlights(code, date);
      var list = all.filter(function (f) { return !S.nonstop || f.stops === 0; });
      var gw = list.filter(function (f) { return f.gw !== null; });
      return {
        code: code, top: isTop(code), info: pageInfo(code, date), all: all,
        list: S.gwOnly ? gw : list, gw: gw,
        low: gw.length ? Math.min.apply(null, gw.map(function (f) { return f.gw; })) : null,
        seats: gw.reduce(function (n, f) { return n + (f.gwSeats == null ? 9 : f.gwSeats); }, 0),
        first: gw.length ? gw[0].dep : (list[0] ? list[0].dep : '9'),
      };
    });
  }

  function drawHeadliner(lanes) {
    var box = $('headliner');
    if (!S.top.length) { box.hidden = true; return; }
    box.hidden = false;
    var tops = lanes.filter(function (l) { return l.top; });
    var open = tops.filter(function (l) { return l.gw.length; });
    var checked = tops.filter(function (l) { return l.info; });
    $('top-count').textContent = String(open.length);
    $('top-label').textContent = (open.length === 1 ? 'top destination lane' : 'top destination lanes') + ' available';
    var dirWord = S.dir === 'out' ? 'from DFW' : 'back to DFW';
    $('top-sub').textContent = fmtLong(S.date) + ', ' + dirWord + '. ' + checked.length + ' of ' + tops.length + ' top lanes checked' +
      (checked.length < tops.length ? '; the rest open later or are still in the queue.' : '.');
    var chips = $('top-chips');
    chips.textContent = '';
    tops.sort(function (a, b) { return (b.gw.length ? 1 : 0) - (a.gw.length ? 1 : 0) || (a.low || 1e9) - (b.low || 1e9) || (a.code < b.code ? -1 : 1); });
    tops.forEach(function (l) {
      var b = el('button', 'head-chip' + (l.gw.length ? '' : ' off'));
      b.type = 'button';
      b.appendChild(document.createTextNode(l.code + ' '));
      b.appendChild(el('small', null, l.gw.length ? money(l.low) : (l.info ? 'none' : 'not checked')));
      b.title = place(l.code);
      b.addEventListener('click', function () { openSheet(l.code, S.date); });
      chips.appendChild(b);
    });
  }

  function drawBoard() {
    var dests = $('dests');
    var noneCard = $('none-card');
    var noneList = $('none-list');
    dests.textContent = '';
    noneList.textContent = '';
    var date = S.date;
    var lanes = buildLanes(date);
    drawHeadliner(lanes);

    var q = S.q;
    var shown = [];
    var without = [];
    lanes.forEach(function (l) {
      if (S.topOnly && !l.top) return;
      if (q) {
        var hay = (l.code + ' ' + place(l.code) + ' ' + ((S.routes[l.code] || {}).region || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return;
      }
      if (l.list.length) shown.push(l); else without.push(l);
    });

    shown.sort(function (a, b) {
      if (a.top !== b.top) return a.top ? -1 : 1;
      if (S.sort === 'price') return (a.low == null ? 1e9 : a.low) - (b.low == null ? 1e9 : b.low) || (a.first < b.first ? -1 : 1);
      if (S.sort === 'seats') return b.seats - a.seats || (a.first < b.first ? -1 : 1);
      return a.first < b.first ? -1 : a.first > b.first ? 1 : 0;
    });

    var checkedLanes = lanes.filter(function (l) { return l.info; });
    var summary = $('summary');
    summary.textContent = '';
    if (!checkedLanes.length) {
      summary.textContent = fmtLong(date) + ' hasn\'t been checked yet. Tap any route below to search it on Frontier.';
    } else {
      var times = checkedLanes.map(function (l) { return l.info.checkedAt; }).filter(Boolean).sort();
      var withGw = lanes.filter(function (l) { return l.gw.length; }).length;
      summary.appendChild(el('b', null, String(withGw)));
      summary.appendChild(document.createTextNode(' of ' + checkedLanes.length + ' checked routes have GoWild seats on ' + fmtLong(date) + '. Oldest check ' + ago(times[0]) + '.'));
    }
    if (!shown.length && checkedLanes.length) {
      dests.appendChild(el('p', 'empty', S.gwOnly ? 'No GoWild seats matched at the last check. Seats open and close all day, so check back.' : 'No flights match these filters.'));
    }

    shown.forEach(function (l) {
      var card = el('article', 'card dest' + (l.top ? ' is-top' : ''));
      var top = el('div', 'dest-top');
      top.appendChild(el('span', 'code-chip', l.code));
      if (l.top) top.appendChild(el('span', 'star', '★'));
      card.appendChild(top);
      var r = S.routes[l.code];
      card.appendChild(el('div', 'dest-city', r ? r.city : l.code));
      if (l.low != null) {
        var price = el('div', 'dest-price');
        price.appendChild(el('small', null, 'from'));
        price.appendChild(document.createTextNode(money(l.low)));
        card.appendChild(price);
      }
      var ul = el('ul', 'mini');
      l.list.slice(0, 5).forEach(function (f) {
        var li = el('li', f.gw === null ? 'no-gw' : null);
        li.appendChild(el('span', 't', shortClock(f.dep)));
        li.appendChild(seatsPill(f, true));
        ul.appendChild(li);
      });
      card.appendChild(ul);
      var btn = el('button', 'see-all', 'See all ' + l.code + ' (' + l.all.length + ')');
      btn.type = 'button';
      btn.addEventListener('click', function () { openSheet(l.code, date); });
      card.appendChild(btn);
      dests.appendChild(card);
    });

    without.sort(function (a, b) { return (a.top !== b.top ? (a.top ? -1 : 1) : 0) || (a.code < b.code ? -1 : 1); });
    noneCard.hidden = !without.length;
    $('none-title').textContent = checkedLanes.length ? (S.gwOnly ? 'No GoWild seats at the last check' : 'No flights found') : 'Not checked for this date';
    var noneNote = $('none-note');
    noneNote.hidden = !!checkedLanes.length;
    noneNote.textContent = 'The scanner checks tomorrow and today for every route, the next 10 days for international and top destinations. Tap a route to open it, change its date or search it on Frontier.';
    without.forEach(function (l) {
      var b = el('button', 'none-item');
      b.type = 'button';
      b.appendChild(document.createTextNode((l.top ? '★ ' : '') + l.code + ' '));
      var note = !l.info ? 'not checked' : l.info.status === 'ok' ? ago(l.info.checkedAt) : l.info.status === 'blocked' ? 'blocked' : 'error';
      b.appendChild(el('small', null, note));
      b.title = place(l.code);
      b.addEventListener('click', function () { openSheet(l.code, date); });
      noneList.appendChild(b);
    });
  }

  function drawLive() { drawDates(); drawBoard(); if (S.sheet) drawSheet(); }

  // ---------- one lane, any date ----------
  function openSheet(code, date) {
    S.sheet = { code: code, date: date };
    drawSheet();
    var dlg = $('sheet');
    if (dlg.showModal && !dlg.open) dlg.showModal(); else dlg.setAttribute('open', '');
  }

  function drawSheet() {
    var sh = S.sheet;
    if (!sh) return;
    var code = sh.code, date = sh.date;
    var e = laneEnds(code);
    var r = S.routes[code];
    $('sheet-code').textContent = code;
    $('sheet-title').textContent = place(code);
    $('sheet-meta').textContent = (r ? r.region + (r.type === 'International' ? ' · International' : '') + (r.connecting ? ' · Connecting flights only' : '') : 'Connection') + (isTop(code) ? ' · ★ Top destination' : '');
    $('sheet-dir').textContent = e[0] + ' → ' + e[1];
    var input = $('sheet-date');
    input.min = today();
    input.value = date;
    var info = pageInfo(code, date);
    var flights = laneFlights(code, date).filter(function (f) { return !S.nonstop || f.stops === 0; });
    var opens = laneWindowOpens(code, date);
    var status = $('sheet-status');
    if (!info) {
      status.textContent = fmtLong(date) + ' hasn\'t been checked for this route. ' +
        (opens > today() ? 'Standard GoWild booking opens ' + fmtLong(opens) + '. Earlier GoWild seats can show up with an early-booking charge, so search it on Frontier to see.' : 'Search it on Frontier to see seats now.');
    } else {
      var gwCount = flights.filter(function (f) { return f.gw !== null; }).length;
      status.textContent = 'Checked ' + ago(info.checkedAt) + (info.status !== 'ok' ? ' (Frontier ' + (info.status === 'blocked' ? 'blocked' : 'errored on') + ' the last try)' : '') + '. ' +
        gwCount + ' of ' + flights.length + ' flights had GoWild seats.' + (opens > today() ? ' Standard booking opens ' + fmtLong(opens) + ', so any GoWild price before then includes an early-booking charge.' : '');
    }
    var ul = $('sheet-flights');
    ul.textContent = '';
    flights.forEach(function (f) {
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
    $('sheet-search').href = frontierUrl(e[0], e[1], date);
    $('sheet-search').textContent = 'Search ' + e[0] + ' → ' + e[1] + ' on Frontier';
    $('sheet-return').href = frontierUrl(e[1], e[0], date);
    $('sheet-return').textContent = 'Return ' + e[1] + ' → ' + e[0];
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
    drawLive();
    drawCalendar();
    drawDetail();
    drawPeakList();
  }

  document.querySelectorAll('#dir button').forEach(function (b) {
    b.addEventListener('click', function () {
      S.dir = b.getAttribute('data-dir');
      document.querySelectorAll('#dir button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      drawLive();
    });
  });
  $('any-date').addEventListener('change', function (e) { if (e.target.value && e.target.value >= today()) { S.date = e.target.value; drawLive(); } });
  $('q').addEventListener('input', function (e) { S.q = e.target.value.trim().toLowerCase(); drawBoard(); });
  $('sort').addEventListener('change', function (e) { S.sort = e.target.value; drawBoard(); });
  $('gw-only').addEventListener('change', function (e) { S.gwOnly = e.target.checked; drawBoard(); });
  $('nonstop').addEventListener('change', function (e) { S.nonstop = e.target.checked; drawBoard(); if (S.sheet) drawSheet(); });
  $('top-only').addEventListener('change', function (e) { S.topOnly = e.target.checked; drawBoard(); });
  $('sheet-date').addEventListener('change', function (e) { if (S.sheet && e.target.value && e.target.value >= today()) { S.sheet.date = e.target.value; drawSheet(); } });
  $('sheet-close').addEventListener('click', function () { var d = $('sheet'); if (d.close) d.close(); else d.removeAttribute('open'); });
  $('sheet').addEventListener('close', function () { S.sheet = null; });
  $('sheet').addEventListener('click', function (e) { if (e.target === $('sheet') && $('sheet').close) $('sheet').close(); });
  $('cal-prev').addEventListener('click', function () { S.calMonth = shiftMonth(S.calMonth, -1); drawCalendar(); });
  $('cal-next').addEventListener('click', function () { S.calMonth = shiftMonth(S.calMonth, 1); drawCalendar(); });

  loadStatic().then(loadLive).then(function () {
    drawAll();
    tick();
    setInterval(tick, 1000);
    // New scans land about every 30 minutes; look for them every 5.
    setInterval(function () { loadLive().then(function () { drawStatus(); drawLede(); drawLive(); }); }, 5 * 60000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') loadLive().then(function () { drawStatus(); drawLede(); drawLive(); });
    });
  });
})();
