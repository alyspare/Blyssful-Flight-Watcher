// Turns Frontier's flight-select page into a plain list of flights.
// Pure functions only (no browser, no network) so they can be tested offline.
//
// Frontier's search results page embeds its results as an HTML-entity-encoded
// JSON string assigned to `FlightData`. Each journey holds flights, and each
// flight holds its legs plus fare fields such as goWildFare,
// isGoWildFareEnabled and goWildFareSeatsRemaining.

const NAMED_ENTITIES = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ' };

export function decodeEntities(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    const value = NAMED_ENTITIES[body.toLowerCase()];
    return value === undefined ? whole : value;
  });
}

// Pull the raw FlightData string out of the page HTML.
export function findFlightDataInHtml(html) {
  const single = /FlightData\s*=\s*'([\s\S]*?)'\s*;/.exec(html);
  if (single) return single[1];
  const double = /FlightData\s*=\s*"([\s\S]*?)"\s*;/.exec(html);
  return double ? double[1] : null;
}

// `otpData` is an array stored as a string. Once entities are decoded its inner
// quotes are no longer escaped and break JSON.parse. We don't use it, so drop it.
function dropOtpData(text) {
  return text.replace(/"otpData"\s*:\s*"\[[\s\S]*?\]"(?=\s*[,}])/g, '"otpData":null');
}

export function parseFlightData(raw) {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('No FlightData on the page');
  const text = raw.trim();
  const decoded = decodeEntities(text);
  for (const candidate of [text, decoded, dropOtpData(decoded)]) {
    try {
      let value = JSON.parse(candidate);
      if (typeof value === 'string') value = JSON.parse(value);
      if (value && typeof value === 'object') return value;
    } catch {
      // try the next form
    }
  }
  throw new Error('FlightData is not valid JSON');
}

export function looksBlocked(html, httpStatus) {
  if (httpStatus === 403 || httpStatus === 429) return true;
  return /px-captcha|_pxCaptcha|perimeterx|Access to this page has been denied|Press (&amp;|&) Hold/i.test(html || '');
}

export function money(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// "2 Seats Left!" -> 2. No number means Frontier didn't show a count.
export function seatsFrom(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const m = /(\d+)/.exec(String(value));
  return m ? Number(m[1]) : null;
}

// "2h 05m", "2 hrs 5 min", "02:05" or "45m" -> minutes
export function durationMinutes(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return value;
  const s = String(value);
  let m = /(\d+)\s*h(?:ours?|rs?)?\s*(?:(\d+)\s*m)?/i.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2] || 0);
  m = /^(\d+):(\d{2})/.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d+)\s*m/i.exec(s);
  return m ? Number(m[1]) : null;
}

// "2026-12-15T07:05:00" or "2026-12-15 07:05" -> "2026-12-15T07:05"
function localStamp(value) {
  if (!value) return '';
  return String(value).replace(' ', 'T').slice(0, 16);
}

// Normalise every Frontier-operated outbound itinerary on the page.
export function normalizeFlights(data, date) {
  const out = [];
  const journeys = data?.journeys ?? data?.Journeys ?? [];
  for (const journey of journeys) {
    if (journey?.isReturnTrip) continue;
    for (const f of journey?.flights ?? []) {
      const legs = (f.legs ?? f.segments ?? []).map((l) => ({
        carrier: l.carrierCode ?? 'F9',
        number: String(l.flightNumber ?? '').trim(),
        from: l.departureStation ?? l.origin ?? '',
        to: l.arrivalStation ?? l.destination ?? '',
        dep: localStamp(l.departureDate ?? l.std),
        arr: localStamp(l.arrivalDate ?? l.sta),
      }));
      if (!legs.length || legs.some((l) => l.carrier !== 'F9')) continue;
      const first = legs[0];
      const last = legs[legs.length - 1];
      const gwPrice = money(f.goWildFare);
      const enabled = f.isGoWildFareEnabled;
      const gwOpen = gwPrice !== null && (enabled === true || ((enabled === undefined || enabled === null) && f.goWildFareKey !== ''));
      out.push({
        key: `${first.from}-${last.to}-${(first.dep || date).slice(0, 10)}-${legs.map((l) => l.number).join('+')}`,
        date,
        o: first.from,
        d: last.to,
        dep: first.dep,
        arr: last.arr,
        dur: durationMinutes(f.duration ?? f.durationFormatted),
        stops: legs.length - 1,
        via: legs.slice(0, -1).map((l) => l.to),
        flightNos: legs.map((l) => `F9 ${l.number}`),
        gw: gwOpen ? gwPrice : null,
        gwSeats: gwOpen ? seatsFrom(f.goWildFareSeatsRemaining) : null,
        gwSeatsText: gwOpen && f.goWildFareSeatsRemaining ? String(f.goWildFareSeatsRemaining) : null,
        den: money(f.discountDenFare),
        std: money(f.standardFare),
      });
    }
  }
  return out.sort((a, b) => (a.dep < b.dep ? -1 : a.dep > b.dep ? 1 : 0));
}

// Whole page in, flights out. Returns {status:'ok'|'blocked'|'error', flights, message}
export function readSelectPage(html, { httpStatus = 200, date, rawFlightData } = {}) {
  const raw = rawFlightData ?? findFlightDataInHtml(html || '');
  if (raw === null || raw === undefined) {
    if (looksBlocked(html, httpStatus)) return { status: 'blocked', flights: [] };
    return { status: 'error', flights: [], message: `No FlightData on the page (HTTP ${httpStatus})` };
  }
  try {
    const data = parseFlightData(raw);
    return { status: 'ok', flights: normalizeFlights(data, date), outOfRange: Boolean(data?.isGoWildOutOfRange) };
  } catch (e) {
    return { status: 'error', flights: [], message: String(e?.message || e).slice(0, 200) };
  }
}
