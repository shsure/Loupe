import { access } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { hideLogin, isWebAddress, withoutHash } from './address.js';
import { isExcepted } from './config.js';
import { capturePage, openPage, runAxe, withDeadline } from './page.js';

const viewportHeight = 900;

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

async function visit(context, { url, width, timeoutMs, capture }) {
  const { page, isSettled } = await openPage(context, url, timeoutMs);
  if (!isWebAddress(page.url())) {
    throw new Error('The page moved to an address that is not http or https');
  }
  const { axeResult, uncheckedFrames } = await runAxe(page);
  const captured = capture ? await capturePage(page, width) : {};
  return { axeResult, uncheckedFrames, captured, isSettled, finalUrl: hideLogin(page.url()) };
}

export async function scan({
  urls,
  widths,
  exceptions = [],
  timeoutMs = 30000,
  capture = false,
}) {
  const result = { findings: [], errors: [], uncheckedFrames: [], pages: [], excepted: 0 };
  const browser = await launchChrome();
  try {
    for (const url of urls) {
      const shownUrl = hideLogin(url);
      for (const width of widths) {
        if (!isWebAddress(url)) {
          const message = 'Only http and https addresses can be scanned';
          result.errors.push({ page: shownUrl, width, message });
          continue;
        }
        let context;
        try {
          context = await browser.newContext({ viewport: { width, height: viewportHeight } });
          const { axeResult, uncheckedFrames, captured, isSettled, finalUrl } = await withDeadline(
            visit(context, { url, width, timeoutMs, capture }),
            timeoutMs,
          );
          const findings = [
            ...toFindings(axeResult.violations, 'fail', shownUrl, width),
            ...toFindings(axeResult.incomplete, 'needs-person', shownUrl, width),
          ];
          const { pathname } = new URL(url);
          const kept = findings.filter(({ rule }) => !isExcepted(rule, pathname, exceptions));
          result.findings.push(...kept);
          result.excepted += findings.length - kept.length;
          result.uncheckedFrames.push(
            ...uncheckedFrames.map((frame) => ({ page: shownUrl, width, frame: hideLogin(frame) })),
          );
          result.pages.push({
            page: shownUrl,
            width,
            ...(withoutHash(finalUrl) !== withoutHash(shownUrl) && { redirectedTo: finalUrl }),
            ...(!isSettled && { stillChanging: true }),
            ...captured,
          });
        } catch (error) {
          const [firstLine] = error.message.split('\n');
          const message = hideLogin(`${url}: ${firstLine}`);
          result.errors.push({ page: shownUrl, width, message });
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
