// Opens Frontier's public flight search in a headless Chrome and reads the results.
// No Frontier account is used: these search pages don't need a login.
// Frontier's bot check turns away plain HTTP requests, so a real browser is needed.

import { chromium } from 'playwright';
import { readSelectPage, looksBlocked } from './parse.js';
import { searchUrl } from './links.js';

export { searchUrl };

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export class FrontierClient {
  constructor({ headless = true, timeZone = 'America/Chicago' } = {}) {
    this.headless = headless;
    this.timeZone = timeZone;
  }

  async open() {
    this.browser = await chromium.launch({ headless: this.headless, args: ['--disable-blink-features=AutomationControlled'] });
    this.context = await this.browser.newContext({
      userAgent: USER_AGENT,
      locale: 'en-US',
      timezoneId: this.timeZone,
      viewport: { width: 1366, height: 900 },
    });
    // Only the page and its scripts are needed, so skip images, fonts and video.
    await this.context.route('**/*', (route) => {
      const type = route.request().resourceType();
      return type === 'image' || type === 'media' || type === 'font' ? route.abort() : route.continue();
    });
    // Arrive through the home page first, as a person would.
    try {
      const page = await this.context.newPage();
      await page.goto('https://www.flyfrontier.com/', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(1500);
      await page.close();
    } catch {
      // not fatal
    }
  }

  async close() {
    await this.browser?.close();
  }

  // -> {status:'ok'|'blocked'|'error', flights, message?}
  async search(origin, destination, iso) {
    const page = await this.context.newPage();
    try {
      const response = await page.goto(searchUrl(origin, destination, iso), { waitUntil: 'domcontentloaded', timeout: 45000 });
      const httpStatus = response?.status() ?? 0;
      try {
        await page.waitForFunction(
          () => typeof window.FlightData !== 'undefined' || Boolean(document.querySelector('#px-captcha')),
          null,
          { timeout: 20000 },
        );
      } catch {
        // fall back to reading the HTML below
      }
      const rawFlightData = await page.evaluate(() => (typeof window.FlightData === 'undefined' ? null : window.FlightData));
      const html = rawFlightData === null ? await page.content() : '';
      if (rawFlightData === null && looksBlocked(html, httpStatus)) return { status: 'blocked', flights: [] };
      return readSelectPage(html, { httpStatus, date: iso, rawFlightData: rawFlightData ?? undefined });
    } catch (e) {
      return { status: 'error', flights: [], message: String(e?.message || e).slice(0, 200) };
    } finally {
      await page.close().catch(() => {});
    }
  }
}
