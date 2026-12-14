# Blyssful Flight Watcher

Flight boards for trips out of DFW, styled like the Blyssful Content Planner. The Frontier GoWild board shows GoWild seats and prices from DFW, rechecked about every 30 minutes by GitHub Actions. No airline login is used.

> Not affiliated with Frontier Airlines. Seats change within seconds, so always confirm on flyfrontier.com. Automated searching may go against Frontier's site terms, so keep the volume personal, as the settings here do.

## Files (all at the top of the repo)

| File | What it is |
|---|---|
| `index.html`, `frontier.html` | The home page and the GoWild board |
| `brand.css`, `frontier.css`, `frontier.js` | The look and the board's code |
| `dm-sans-wght.woff2`, `instrument-serif-italic.woff2` | Fonts (SIL Open Font License) |
| `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `manifest.webmanifest` | The plane app icon and Home Screen app settings |
| `gowild-rules.json`, `peak-days.json`, `routes-dfw.json` | Booking windows and costs, peak days, DFW routes |
| `frontier-config.json` | Which routes and dates get checked, and how often |
| `run-frontier.js`, `frontier-client.js`, `parse.js`, `schedule.js`, `links.js` | The scanner |
| `package.json`, `package-lock.json` | What the scanner needs installed |
| `.github/workflows/frontier.yml` | The schedule: scan, put the site together, publish |

Each run puts the site together in a `_site` folder on GitHub's side (pages in `/`, look and fonts in `/assets`, data in `/data`), adds the newest seat data and publishes it to GitHub Pages. Nothing gets committed back to the repo.

## Setup

1. **Settings → Pages → Source: GitHub Actions.**
2. Upload all the files above to the top of the repo.
3. Create `.github/workflows/frontier.yml` with **Add file → Create new file** and paste in the workflow text (also in `workflow-frontier.yml.txt`).
4. **Actions → Frontier GoWild scan → Run workflow.** It takes about 5–10 minutes.
5. Open `https://<your-username>.github.io/Blyssful-Flight-Watcher/frontier.html`. On iPhone, tap **Share → Add to Home Screen**.

## Reading the board

- **Status pill:** "Updated X min ago" is normal. Red means Frontier blocked the last scan, and the board is showing the last good data.
- **Seats:** "3 left" is Frontier's count. **Open** means GoWild seats were on sale with no count shown. Amber means 2 or fewer.
- **Headliner:** how many of your top destination lanes have GoWild seats on the chosen date. Tap a code to open that lane.
- **Route cards:** show the first 5 flights. **See all** opens the lane with every flight, a date picker for any date, and buttons to search it (or the return trip) on Frontier.
- **Dates:** the chips are the dates that have been checked. **Other date** picks any date; routes not checked for it can still be opened and searched on Frontier.
- **Search on Frontier** opens the same search in your own browser, where you sign in and book.

## If something stops working

- **Frontier blocks GitHub's servers:** run the scanner from your own computer with `npm ci`, `npx playwright install chromium`, then `npm run scan:frontier`, and upload the result.
- **Scans stop after about 60 days of no activity in the repo:** re-enable the workflow from the Actions tab.
- **Frontier changes its search page:** `parse.js` may need updating.

## Changing routes or timing

Edit `frontier-config.json`: `destinations` holds the airports to watch (`top` is your top destinations: they get the ★, the headliner count and checks 10 days ahead; also set `"top": true` on them in `routes-dfw.json` so the board shows them before the next scan), `tiers` sets which dates get checked and how often, and `maxPagesPerRun` / `delayMs` set how gently it searches. Edit `peak-days.json` and `gowild-rules.json` when Frontier publishes new dates or charges.

## Credits

The approach (Frontier's search page carries its results as JSON in `FlightData`, and a real browser is needed to load it) is documented by the open-source trackers [dylanott18/go_wild](https://github.com/dylanott18/go_wild) and [skylerspaeth/FrontierTracker](https://github.com/skylerspaeth/FrontierTracker). The code here was written separately.
