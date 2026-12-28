import { readFile, writeFile } from 'node:fs/promises';
import { landedElsewhere } from './address.js';

const version = 1;

export class BaselineError extends Error {
  name = 'BaselineError';
}

// Frameworks create ids afresh on each load: radix-12, :r1a:, _r_3_, f-zm4nb9. A short name
// with a number keeps its name. A longer mix of letters and digits is taken as random.
const hideGenerated = (id) =>
  id
    .replace(/(\\?:r|«r|_r_)[0-9a-z]+(\\?:|»|_)/g, '$1#$2')
    .replace(/[a-z0-9]*\d[a-z0-9]*/gi, (part) =>
      /^[a-z]{0,3}\d+$/i.test(part) && (part.length < 5 || /^\d+$/.test(part))
        ? part.replace(/\d+/, '#')
        : '#',
    );

const toStableElement = (element) =>
  element
    .replace(/#(?:\\[0-9a-f]{1,6}\s?|\\.|[\w-]|[^\x00-\x7f])+/gi, hideGenerated)
    .replace(/="[^"]*"/g, hideGenerated);

const toEntry = ({ rule, page, width, element }) => ({
  rule,
  path: new URL(page).pathname,
  width,
  element: toStableElement(element),
});
const toKey = ({ rule, path, width, element }) => JSON.stringify([rule, path, width, element]);

const failuresIn = ({ findings }) => findings.filter(({ status }) => status === 'fail');

export function toBaseline(result) {
  const entries = new Map();
  for (const failure of failuresIn(result)) {
    const entry = toEntry(failure);
    const key = toKey(entry);
    entries.set(key, { ...entry, count: (entries.get(key)?.count ?? 0) + 1 });
  }
  const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, entry]) => entry);
  return { version, entries: sorted };
}

export function compare(result, baseline) {
  const entries = baseline?.entries ?? [];
  const remaining = new Map(entries.map((entry) => [toKey(entry), entry.count]));
  const added = [];
  const known = [];
  for (const failure of failuresIn(result)) {
    const key = toKey(toEntry(failure));
    const count = remaining.get(key) ?? 0;
    if (count > 0) {
      remaining.set(key, count - 1);
      known.push(failure);
    } else {
      added.push(failure);
    }
  }

  const toVisit = (path, width) => JSON.stringify([path, width]);
  const visited = new Set(
    result.pages
      .filter((visit) => !landedElsewhere(visit))
      .map(({ page, width }) => toVisit(new URL(page).pathname, width)),
  );
  const fixed = entries
    .map((entry) => ({ ...entry, count: remaining.get(toKey(entry)) }))
    .filter(({ path, width, count }) => count > 0 && visited.has(toVisit(path, width)));
  return { added, known, fixed };
}

const isEntry = (entry) =>
  ['rule', 'path', 'element'].every((key) => typeof entry?.[key] === 'string') &&
  Number.isInteger(entry.width) &&
  Number.isInteger(entry.count) &&
  entry.count > 0;

// Returns null when there is no baseline yet.
export async function readBaseline(path) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw new BaselineError(`${path} could not be read: ${error.message}`);
  }
  let baseline;
  try {
    baseline = JSON.parse(text);
  } catch (error) {
    throw new BaselineError(`${path} is not valid JSON: ${error.message}`);
  }
  const isValid =
    baseline?.version === version &&
    Array.isArray(baseline.entries) &&
    baseline.entries.every(isEntry);
  if (!isValid) {
    throw new BaselineError(`${path} is not a Loupe baseline. Create it again with --update-baseline.`);
  }
  return baseline;
}

export async function writeBaseline(path, baseline) {
  await writeFile(path, `${JSON.stringify(baseline, null, 2)}\n`);
}
