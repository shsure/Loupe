import { access } from 'node:fs/promises';
import axe from 'axe-core';
import { chromium } from 'playwright-core';
import { isExcepted, isWebAddress } from './config.js';

const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const settleMs = 500;
const viewportHeight = 900;
const captureHeight = 4000;
const outlineLength = 20000;

export class ChromeMissingError extends Error {
  name = 'ChromeMissingError';
}

async function launchChrome() {
  const executablePath = process.env.LOUPE_CHROME_PATH;
  if (executablePath) {
    try {
      await access(executablePath);
    } catch {
      throw new ChromeMissingError(
        `Chrome was not found at LOUPE_CHROME_PATH (${executablePath}). Nothing was scanned.`,
      );
    }
  }
  try {
    return await chromium.launch({
      ...(executablePath ? { executablePath } : { channel: 'chrome' }),
      // Chrome refuses to start its sandbox as root, which is how most containers run.
      chromiumSandbox: process.getuid?.() !== 0,
    });
  } catch (error) {
    if (!executablePath && /is not found at/.test(error.message)) {
      throw new ChromeMissingError(
        'Google Chrome is not installed. Install it, or set LOUPE_CHROME_PATH to a Chromium browser. Nothing was scanned.',
      );
    }
    throw error;
  }
}

function withDeadline(work, timeoutMs) {
  let timer;
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Timed out after ${timeoutMs / 1000} seconds`)),
      timeoutMs,
    );
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

const toCriteria = (tags) =>
  tags
    .map((tag) => /^wcag(\d)(\d)(\d+)$/.exec(tag))
    .filter(Boolean)
    .map(([, principle, guideline, criterion]) => `${principle}.${guideline}.${criterion}`);

function toFindings(rules, status, page, width) {
  return rules.flatMap((rule) =>
    rule.nodes.map((node) => {
      const reason = [...node.any, ...node.all, ...node.none][0]?.message;
      return {
        rule: rule.id,
        status,
        impact: node.impact ?? rule.impact,
        wcag: toCriteria(rule.tags),
        message: reason ? `${rule.help}: ${reason}` : rule.help,
        // axe nests a list inside the target for shadow DOM, and adds one entry per frame.
        element: node.target.flat().join(' >>> '),
        page,
        width,
      };
    }),
  );
}

async function runAxe(page) {
  for (const frame of page.frames()) {
    // Frames can disappear while the page runs. The main frame must work.
    const injected = frame.evaluate(
      `${axe.source}; axe.configure({ allowedOrigins: ['<unsafe_all_origins>'] });`,
    );
    await (frame === page.mainFrame() ? injected : injected.catch(() => {}));
  }
  return page.evaluate(
    (tags) =>
      globalThis.axe.run(document, {
        runOnly: { type: 'tag', values: tags },
        // axe leaves this WCAG 2.2 rule off unless it is asked for.
        rules: { 'target-size': { enabled: true } },
        resultTypes: ['violations', 'incomplete'],
      }),
    wcagTags,
  );
}

// Shows a reviewer what is on the page: a picture, and the names and roles assistive technology gets.
async function capturePage(page, width) {
  const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  const screenshot = await page.screenshot({
    type: 'jpeg',
    quality: 70,
    fullPage: true,
    clip: { x: 0, y: 0, width, height: Math.min(Math.max(pageHeight, 1), captureHeight) },
  });
  const outline = await page.locator('body').ariaSnapshot();
  return {
    screenshot,
    outline: outline.slice(0, outlineLength),
    captureCut: pageHeight > captureHeight || outline.length > outlineLength,
  };
}

async function visit(context, { url, width, timeoutMs, capture }) {
  const page = await context.newPage();
  const response = await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
  await page.waitForTimeout(settleMs);
  if (!isWebAddress(page.url())) {
    throw new Error('The page moved to an address that is not http or https');
  }
  if (response && response.status() >= 400) {
    throw new Error(`The server answered with HTTP ${response.status()}`);
  }
  return {
    axeResult: await runAxe(page),
    captured: capture ? await capturePage(page, width) : {},
    finalUrl: page.url(),
  };
}

const withoutHash = (address) => new URL(address).href.replace(/#.*$/, '');

export async function scan({ urls, widths, exceptions = [], timeoutMs = 30000, capture = false }) {
  const result = { findings: [], errors: [], pages: [], excepted: 0 };
  const browser = await launchChrome();
  try {
    for (const url of urls) {
      for (const width of widths) {
        if (!isWebAddress(url)) {
          const message = 'Only http and https addresses can be scanned';
          result.errors.push({ page: url, width, message });
          continue;
        }
        let context;
        try {
          context = await browser.newContext({ viewport: { width, height: viewportHeight } });
          const { axeResult, captured, finalUrl } = await withDeadline(
            visit(context, { url, width, timeoutMs, capture }),
            timeoutMs,
          );
          const findings = [
            ...toFindings(axeResult.violations, 'fail', url, width),
            ...toFindings(axeResult.incomplete, 'needs-person', url, width),
          ];
          const { pathname } = new URL(url);
          const kept = findings.filter(({ rule }) => !isExcepted(rule, pathname, exceptions));
          result.findings.push(...kept);
          result.excepted += findings.length - kept.length;
          result.pages.push({
            page: url,
            width,
            ...(withoutHash(finalUrl) !== withoutHash(url) && { redirectedTo: finalUrl }),
            ...captured,
          });
        } catch (error) {
          const [firstLine] = error.message.split('\n');
          result.errors.push({ page: url, width, message: `${url}: ${firstLine}` });
        } finally {
          // A page stuck in a loop can hold up closing. Closing the browser ends it anyway.
          await withDeadline(context?.close(), 3000).catch(() => {});
        }
      }
    }
  } finally {
    await browser.close();
  }
  return result;
}
