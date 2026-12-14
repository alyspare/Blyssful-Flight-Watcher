# Blyssful Flight Watcher

Flight boards for trips out of DFW, styled like the Blyssful Content Planner.

- **Frontier GoWild** (`site/frontier.html`): GoWild seats and prices from DFW, rechecked about every 30 minutes, plus booking windows, a peak-day calendar and costs.
- **American Airlines**: a spot for a future regular fare board (see "Adding another airline").

No airline login is used anywhere. The scanner reads Frontier's public search pages, which don't need an account, so nothing is tied to your GoWild Pass.

> Not affiliated with Frontier Airlines. Seats can change within seconds, so always confirm on flyfrontier.com before you go. Automated searching may go against Frontier's site terms. Keep the volume personal, as the settings here do.

## How it works

```
GitHub Actions, about every 30 minutes
  └─ scraper/run-frontier.js ── headless Chrome ──▶ Frontier's flight search (no login)
        reads each route's results: GoWild price, seats left, times
        ▼
  site/data/frontier.json ──▶ published with the site to GitHub Pages
```

Each run checks the searches that are due, in this order (set in `config/frontier.json`):

| Tier | What it checks | How often |
|---|---|---|
| fly-now | DFW to every domestic nonstop, tomorrow and today | every 30 min |
| fly-now-returns | Every domestic nonstop back to DFW, tomorrow | every hour |
| international | DFW to Cancún, Guatemala City, San José and San Salvador, the next 10 days | every 6 hours |
| international-returns | Those four back to DFW, the next 10 days | every 6 hours |

A run checks at most 80 searches and stops early if Frontier starts blocking. Results aren't committed to the repo. Each run fetches the data the site already shows, adds what it found, and publishes the site again, so the repo never grows.

## Setup (one time, about 10 minutes, easiest on a computer)

1. **Create the repo.** Go to <https://github.com/new>. Name it `Blyssful-Flight-Watcher`, choose **Public**, leave "Add a README" unchecked, and click **Create repository**.
   Public keeps GitHub Pages and the scheduled runs free.
2. **Upload the files.** Unzip `Blyssful-Flight-Watcher.zip`. On the new repo's page, click **uploading an existing file**. Drag in everything inside the unzipped folder (`config`, `scraper`, `scripts`, `site`, `test`, `package.json`, `package-lock.json`, `README.md`), then click **Commit changes**. The hidden `.gitignore` is optional.
3. **Turn on Pages.** Go to **Settings → Pages**. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. **Add the workflow file.** Your computer probably hides the `.github` folder, so add this one by hand: click **Add file → Create new file**, type the name `.github/workflows/frontier.yml` (the slashes create the folders), paste in the text from [The workflow file](#the-workflow-file) at the bottom of this README (use the copy button on the code box), and click **Commit changes**.
   Adding it publishes the site once, with no seat data yet.
5. **Run the first scan.** Go to the **Actions** tab, then **Frontier GoWild scan → Run workflow** (leave both boxes blank) **→ Run workflow**. It takes about 5 to 10 minutes.
6. **Open the board** at `https://<your-github-username>.github.io/Blyssful-Flight-Watcher/`. On a phone, use **Share → Add to Home Screen**.

After that it runs on its own about every 30 minutes, plus just after midnight DFW time, when the next day's GoWild seats open.

**Quick test:** in step 5, type `DFW-LAS` in the route box to check a single route.

## Reading the board

- **Status pill (top right):** "Updated 12 min ago" is normal. Amber means scans may be paused. Red means Frontier blocked the last scan, and the board is showing the last good data.
- **Seats:** "3 left" is the count Frontier showed. **Open** means GoWild seats were on sale but Frontier didn't show a count. Amber means 2 or fewer.
- **Search on Frontier** opens the same search in your own browser. Sign in there to book.

## If something stops working

- **Frontier blocks GitHub's servers.** Bot protection sometimes blocks the data-center addresses GitHub runs on. If the pill stays red, run the scanner from your own computer, which has a home internet address:
  ```bash
  npm ci && npx playwright install chromium
  curl -o site/data/frontier.json https://<your-github-username>.github.io/Blyssful-Flight-Watcher/data/frontier.json
  npm run scan:frontier
  ```
  Then upload the new `site/data/frontier.json` to the repo, which republishes the site.
- **Scans stop after a couple of months.** GitHub pauses scheduled workflows in repos with no activity for 60 days. Re-enable it from the **Actions** tab, or commit any small change.
- **Frontier changes its search page.** Runs will show errors in the Actions log, and `scraper/parse.js` may need updating.

## Changing routes or timing

Edit `config/frontier.json` on GitHub (pencil icon):

- `destinations` lists the airports to watch. Add or remove airport codes.
- `tiers` sets which dates are checked and how often (`everyMinutes`).
- `maxPagesPerRun`, `delayMs` and `abortAfterConsecutiveBlocks` set how gently it searches.

Peak days and costs shown on the board are in `site/data/peak-days.json` and `site/data/gowild-rules.json`. Update them when Frontier publishes new dates.

## Adding another airline (e.g. American)

Each airline is its own page, scanner and workflow, sharing the same look:

1. `site/american.html` and `site/assets/american.js`: copy the Frontier page as a starting point and use `site/assets/brand.css`.
2. `scraper/run-american.js` writes `site/data/american.json`.
3. `.github/workflows/american.yml` runs it on a schedule and publishes the site.
4. Turn the "American" tab in the nav and the card on `site/index.html` into links.

Data source: American's website doesn't publish its fares in a page that's easy to read. A flight-price API is the practical route. Some Google Flights APIs have small free monthly quotas. Keep any API key in **Settings → Secrets and variables → Actions**, never in a file in the repo.

## Develop

```bash
npm test                                  # parser and scheduling tests (offline, uses a made-up sample page)
npm run plan:frontier                     # list what the next scan would check, without touching Frontier
npm run demo -- --out=/tmp/frontier-demo.json   # MADE-UP sample data for previewing the board
node scraper/run-frontier.js --route=DFW-LAS --date=2026-12-20 --headed   # watch one real search
```

To preview the board with sample data, copy the demo file over `site/data/frontier.json` locally (don't commit it) and run `npx serve site` or `python3 -m http.server -d site`.

## Credits

The approach (Frontier's search page carries its results as JSON in `FlightData`, and a real browser is needed to load it) is documented by the open-source trackers [dylanott18/go_wild](https://github.com/dylanott18/go_wild) and [skylerspaeth/FrontierTracker](https://github.com/skylerspaeth/FrontierTracker). The code here was written separately.

Fonts: DM Sans and Instrument Serif, SIL Open Font License (see `site/assets/fonts`).

## The workflow file

The same text as `.github/workflows/frontier.yml` in the zip, for setup step 4:

```yaml
name: Frontier GoWild scan

on:
  schedule:
    # About every 30 minutes (times are UTC).
    - cron: '7,37 * * * *'
    # Just after midnight DFW time, when the next day's GoWild seats open
    # (05:xx UTC in daylight time, 06:xx UTC in standard time).
    - cron: '2 5,6 * * *'
  workflow_dispatch:
    inputs:
      route:
        description: 'Check one route now, e.g. DFW-LAS (blank = whatever is due)'
        required: false
      date:
        description: 'Date for that route, YYYY-MM-DD (blank = today)'
        required: false
  push:
    branches: [main]
    paths: ['site/**', '.github/workflows/frontier.yml']

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  scan-and-publish:
    runs-on: ubuntu-latest
    timeout-minutes: 35
    environment:
      name: github-pages
      url: ${{ steps.deploy.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4

      - id: pages
        uses: actions/configure-pages@v5

      - name: Get the data the site shows now
        run: |
          curl -fsSL "${{ steps.pages.outputs.base_url }}/data/frontier.json" -o prev-frontier.json \
            || cp site/data/frontier.json prev-frontier.json

      - uses: actions/setup-node@v4
        if: github.event_name != 'push'
        with:
          node-version: 22
          cache: npm

      - name: Install the scanner
        if: github.event_name != 'push'
        run: |
          npm ci --no-audit --no-fund
          npx playwright install --with-deps chromium

      - name: Check Frontier for GoWild seats
        id: scan
        if: github.event_name != 'push'
        continue-on-error: true
        env:
          ROUTE: ${{ inputs.route }}
          DATE: ${{ inputs.date }}
        run: |
          ARGS="--prev=prev-frontier.json --out=site/data/frontier.json"
          if [ -n "$ROUTE" ]; then ARGS="$ARGS --route=$ROUTE"; [ -n "$DATE" ] && ARGS="$ARGS --date=$DATE"; fi
          node scraper/run-frontier.js $ARGS

      - name: Keep the last data when nothing new was scanned
        if: github.event_name == 'push' || steps.scan.outcome == 'failure'
        run: cp prev-frontier.json site/data/frontier.json

      - uses: actions/upload-pages-artifact@v3
        with:
          path: site

      - id: deploy
        uses: actions/deploy-pages@v4
```
