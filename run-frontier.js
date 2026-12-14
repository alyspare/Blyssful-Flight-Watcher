#!/usr/bin/env node
// Checks Frontier's public search for GoWild seats on the routes in config/frontier.json
// and writes the results the board reads (_site/data/frontier.json).
//
//   node run-frontier.js                         scan whatever is due
//   node run-frontier.js --plan                  list what would be scanned, touch nothing
//   node run-frontier.js --route=DFW-LAS --date=2026-12-15   check one route now
//
// Options: --config=path --prev=path (last published data) --out=path --headed

import fs from 'node:fs';
import path from 'node:path';
import { planPages, mergeResults, pageKey, todayIn } from './schedule.js';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);

const configPath = args.config || 'frontier-config.json';
const prevPath = args.prev || 'prev-frontier.json';
const outPath = args.out || '_site/data/frontier.json';
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

function readJson(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

const previous = readJson(prevPath);
if (previous.demo) {
  // Never carry sample data into real results.
  delete previous.flights;
  delete previous.pages;
  delete previous.status;
}

const now = new Date();
const { today, pages } = planPages(config, previous, now);

let queue;
if (args.route) {
  const [o, d] = String(args.route).toUpperCase().split('-');
  const dates = args.date ? String(args.date).split(',') : [todayIn(config.timeZone, now)];
  queue = dates.map((date) => ({ key: pageKey(o, d, date), o, d, date, tier: 'manual' }));
} else {
  queue = pages.filter((p) => p.due).slice(0, config.maxPagesPerRun);
}

console.log(`Today in ${config.timeZone}: ${today}. ${pages.length} searches in the plan, ${pages.filter((p) => p.due).length} due, checking ${queue.length}.`);

if (args.plan) {
  for (const p of queue) console.log(`  ${p.tier.padEnd(22)} ${p.key}`);
  process.exit(0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [minDelay, maxDelay] = config.delayMs;
const deadline = Date.now() + config.maxMinutes * 60000;

const { FrontierClient } = await import('./frontier-client.js');
const client = new FrontierClient({ headless: !args.headed, timeZone: config.timeZone });
const results = [];
let stoppedEarly = null;
let blockedInARow = 0;

try {
  await client.open();
  for (const page of queue) {
    if (Date.now() > deadline) {
      stoppedEarly = 'time';
      break;
    }
    const r = await client.search(page.o, page.d, page.date);
    const checkedAt = new Date().toISOString();
    results.push({ page, ...r, checkedAt });
    const gw = r.flights.filter((f) => f.gw !== null).length;
    console.log(`${r.status.padEnd(7)} ${page.key}  ${r.flights.length} flights, ${gw} with GoWild${r.message ? `  (${r.message})` : ''}`);
    blockedInARow = r.status === 'blocked' ? blockedInARow + 1 : 0;
    if (blockedInARow >= config.abortAfterConsecutiveBlocks) {
      stoppedEarly = 'blocked';
      console.log('Frontier is blocking these searches right now, so this run stops early.');
      break;
    }
    await sleep(minDelay + Math.random() * (maxDelay - minDelay));
  }
} finally {
  await client.close();
}

const merged = mergeResults({ ...previous, origin: config.origin }, results, {
  today,
  keepHistoryPoints: config.keepHistoryPoints,
  runInfo: { planned: pages.length, due: pages.filter((p) => p.due).length, stoppedEarly, finishedAt: new Date().toISOString() },
});

merged.top = config.destinations.top ?? [];

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(merged));
const s = merged.status;
console.log(`Done: ${s.ok} ok, ${s.blocked} blocked, ${s.errors} errors. ${merged.flights.length} flights saved to ${outPath}.`);
