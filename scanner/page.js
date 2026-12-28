import axe from 'axe-core';
import { setTimeout as delay } from 'node:timers/promises';

const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const loadMs = 10000;
const quietMs = 1000;
const settleMs = 5000;
const frameMs = 2000;
const captureHeight = 4000;
const outlineLength = 20000;

export function withDeadline(work, timeoutMs) {
  let timer;
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Timed out after ${timeoutMs / 1000} seconds`)),
      timeoutMs,
    );
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

function watchRequests(page) {
  const requests = { active: new Set(), changedAt: Date.now() };
  const update = (method) => (request) => {
    requests.active[method](request);
    requests.changedAt = Date.now();
  };
  page.on('request', update('add'));
  page.on('requestfinished', update('delete'));
  page.on('requestfailed', update('delete'));
  return requests;
}

// Waits until nothing is loading and no elements are being added. Gives up after a while,
// because some pages never stop. Returns whether the page went quiet.
async function waitUntilQuiet(page, requests) {
  const elements = await page.evaluateHandle(() => {
    const state = { changedAt: performance.now() };
    new MutationObserver((changes) => {
      const isNewElement = changes.some(({ addedNodes }) =>
        [...addedNodes].some(({ nodeType }) => nodeType === Node.ELEMENT_NODE),
      );
      if (isNewElement) state.changedAt = performance.now();
    }).observe(document, { childList: true, subtree: true });
    return state;
  });
  const deadline = Date.now() + settleMs;
  while (Date.now() < deadline) {
    const sinceElement = await elements.evaluate((state) => performance.now() - state.changedAt);
    const sinceRequest = requests.active.size > 0 ? 0 : Date.now() - requests.changedAt;
    if (Math.min(sinceElement, sinceRequest) >= quietMs) {
      return true;
    }
    await delay(100);
  }
  return false;
}

export async function openPage(context, url, timeoutMs) {
  const page = await context.newPage();
  const requests = watchRequests(page);
  const response = await page.goto(url, { waitUntil: 'commit', timeout: timeoutMs });
  if (response && response.status() >= 400) {
    throw new Error(`The server answered with HTTP ${response.status()}`);
  }
  const isLoaded = await page.waitForLoadState('load', { timeout: loadMs }).then(
    () => true,
    () => false,
  );
  // Lazy frames below the fold stay empty in a scan, because nobody scrolls to them.
  await page.evaluate(() => {
    for (const frame of document.querySelectorAll('iframe[loading="lazy"]')) {
      frame.loading = 'eager';
    }
  });
  const isQuiet = await waitUntilQuiet(page, requests);
  return { page, isSettled: isLoaded && isQuiet };
}

async function addAxe(frame) {
  await frame.evaluate(
    `${axe.source}; axe.configure({ allowedOrigins: ['<unsafe_all_origins>'] });`,
  );
  // Timers don't run in a frame that blocks scripts, and axe can't reach one either.
  await frame.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function isShown(frame) {
  const element = await frame.frameElement();
  return element.isVisible();
}

export async function runAxe(page) {
  const childFrames = page.frames().filter((frame) => frame !== page.mainFrame());
  const [, ...reached] = await Promise.all([
    addAxe(page.mainFrame()),
    ...childFrames.map((frame) =>
      withDeadline(addAxe(frame), frameMs).then(
        () => true,
        () => false,
      ),
    ),
  ]);
  const uncheckedFrames = [];
  for (const [index, frame] of childFrames.entries()) {
    // A frame that has gone, or that nobody can see, leaves nothing to check.
    if (!reached[index] && (await withDeadline(isShown(frame), frameMs).catch(() => false))) {
      uncheckedFrames.push(frame.url() || 'a frame without an address');
    }
  }
  const axeResult = await page.evaluate(
    (tags) =>
      globalThis.axe.run(document, {
        runOnly: { type: 'tag', values: tags },
        // axe leaves this WCAG 2.2 rule off unless it is asked for.
        rules: { 'target-size': { enabled: true } },
        resultTypes: ['violations', 'incomplete'],
      }),
    wcagTags,
  );
  return { axeResult, uncheckedFrames };
}

// Shows a reviewer what is on the page: a picture, and the names and roles assistive technology gets.
export async function capturePage(page, width) {
  // The outline would show a password that the page itself masks.
  await page.locator('input[type="password"]').evaluateAll((inputs) => {
    for (const input of inputs) input.value = '';
  });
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
