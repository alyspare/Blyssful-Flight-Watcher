// Decides which searches are due and merges new results into the saved data.
// Pure functions, so they can be tested without a browser.

const DAY_MS = 86400000;

// Today's date (YYYY-MM-DD) in the given time zone.
export function todayIn(timeZone, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY_MS).toISOString().slice(0, 10);
}

export function pageKey(o, d, date) {
  return `${o}-${d}-${date}`;
}

function airportsFor(side, config) {
  if (side === 'origin') return [config.origin];
  if (side === 'domestic') return config.destinations.domestic;
  if (side === 'international') return config.destinations.international;
  if (side === 'top') return config.destinations.top ?? [];
  if (side === 'all') return [...config.destinations.domestic, ...config.destinations.international];
  return Array.isArray(side) ? side : [side];
}

// Every search the tiers ask for, with whether it is due now.
export function planPages(config, previous, now = new Date()) {
  const today = todayIn(config.timeZone, now);
  const seen = new Set();
  const pages = [];
  config.tiers.forEach((tier, tierIndex) => {
    tier.daysAhead.forEach((ahead, dayOrder) => {
      const date = addDays(today, ahead);
      for (const o of airportsFor(tier.from, config)) {
        for (const d of airportsFor(tier.to, config)) {
          if (o === d) continue;
          const key = pageKey(o, d, date);
          if (seen.has(key)) continue;
          seen.add(key);
          const last = previous?.pages?.[key];
          const ageMin = last?.checkedAt ? (now - new Date(last.checkedAt)) / 60000 : Infinity;
          const wait = last && last.status !== 'ok' ? Math.min(15, tier.everyMinutes) : tier.everyMinutes;
          pages.push({ key, o, d, date, tier: tier.name, tierIndex, ahead, dayOrder, due: ageMin >= wait - 3, ageMin });
        }
      }
    });
  });
  // Tiers in config order, then each tier's dates in the order listed; among equals, the stalest page.
  pages.sort((a, b) => a.tierIndex - b.tierIndex || a.dayOrder - b.dayOrder || b.ageMin - a.ageMin || a.key.localeCompare(b.key));
  return { today, pages };
}

// Fold one run's results into what was published before.
// results: [{page, status, flights, message, checkedAt}]
export function mergeResults(previous, results, { today, keepHistoryPoints = 48, runInfo = {} } = {}) {
  const pages = {};
  for (const [key, p] of Object.entries(previous?.pages ?? {})) {
    if (key.slice(-10) >= today) pages[key] = p;
  }
  const flights = new Map();
  for (const f of previous?.flights ?? []) {
    if (f.date >= today) flights.set(f.key, f);
  }

  let ok = 0;
  let blocked = 0;
  let errors = 0;
  for (const r of results) {
    const { page } = r;
    if (r.status === 'ok') ok += 1;
    else if (r.status === 'blocked') blocked += 1;
    else errors += 1;

    if (r.status !== 'ok') {
      // Keep the last good flights for this page; just note the failed check.
      pages[page.key] = { ...(pages[page.key] ?? {}), lastAttemptAt: r.checkedAt, status: r.status, message: r.message ?? null };
      if (!pages[page.key].checkedAt) pages[page.key].checkedAt = r.checkedAt;
      continue;
    }

    const before = new Map();
    for (const [k, f] of flights) {
      if (f.page === page.key) {
        before.set(k, f);
        flights.delete(k);
      }
    }
    for (const f of r.flights) {
      const old = before.get(f.key);
      const history = old?.history ? old.history.slice() : [];
      const lastPoint = history[history.length - 1];
      if (!lastPoint || lastPoint[1] !== f.gwSeats || lastPoint[2] !== f.gw) {
        history.push([r.checkedAt, f.gwSeats, f.gw]);
      }
      flights.set(f.key, {
        ...f,
        page: page.key,
        checkedAt: r.checkedAt,
        firstSeenAt: old?.firstSeenAt ?? r.checkedAt,
        gwOpenedAt: f.gw !== null ? old?.gwOpenedAt ?? r.checkedAt : null,
        history: history.slice(-keepHistoryPoints),
      });
    }
    pages[page.key] = {
      checkedAt: r.checkedAt,
      status: 'ok',
      count: r.flights.length,
      gwCount: r.flights.filter((f) => f.gw !== null).length,
    };
  }

  const prevStatus = previous?.status ?? {};
  const runAt = runInfo.finishedAt ?? new Date().toISOString();
  const status = {
    lastRunAt: runAt,
    lastOkAt: ok ? runAt : prevStatus.lastOkAt ?? null,
    lastBlockedAt: blocked ? runAt : prevStatus.lastBlockedAt ?? null,
    pagesPlanned: runInfo.planned ?? results.length,
    pagesDue: runInfo.due ?? results.length,
    pagesChecked: results.length,
    ok,
    blocked,
    errors,
    stoppedEarly: runInfo.stoppedEarly ?? null,
  };

  const list = [...flights.values()].sort((a, b) => (a.dep < b.dep ? -1 : a.dep > b.dep ? 1 : 0));
  return { generatedAt: runAt, origin: previous?.origin, today, status, pages, flights: list };
}
