import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const fileName = '.loupe.json';
const gateModes = ['off', 'warn', 'block'];

export const defaults = {
  gate: 'warn',
  widths: [390, 1024, 1440],
  urls: [],
  baseline: '.loupe-baseline.json',
  exceptions: [],
};

export class ConfigError extends Error {
  name = 'ConfigError';
}

export function isWebAddress(address) {
  return URL.canParse(address) && ['http:', 'https:'].includes(new URL(address).protocol);
}

export function areWidths(widths) {
  return (
    Array.isArray(widths) &&
    widths.length > 0 &&
    widths.every((width) => Number.isInteger(width) && width >= 200 && width <= 4000)
  );
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function findProblem(settings) {
  if (!isObject(settings)) {
    return 'must contain a JSON object';
  }
  const unknownKey = Object.keys(settings).find((key) => !Object.hasOwn(defaults, key));
  if (unknownKey) {
    return `has an unknown setting "${unknownKey}". Known settings: ${Object.keys(defaults).join(', ')}`;
  }
  const { gate, widths, urls, baseline, exceptions } = { ...defaults, ...settings };
  if (!gateModes.includes(gate)) {
    return `"gate" must be one of: ${gateModes.join(', ')}`;
  }
  if (!areWidths(widths)) {
    return '"widths" must be a list of whole numbers from 200 to 4000';
  }
  if (!Array.isArray(urls) || !urls.every(isWebAddress)) {
    return '"urls" must be a list of http or https addresses';
  }
  if (!isText(baseline)) {
    return '"baseline" must be a file name';
  }
  if (!Array.isArray(exceptions)) {
    return '"exceptions" must be a list';
  }
  for (const [index, exception] of exceptions.entries()) {
    const missing = ['rule', 'path', 'reason'].find((key) => !isText(exception?.[key]));
    if (missing) {
      return `exception ${index + 1} needs a "${missing}"`;
    }
  }
  return null;
}

export async function loadConfig(projectDir) {
  const path = join(projectDir, fileName);
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return structuredClone(defaults);
    }
    throw new ConfigError(`${path} could not be read: ${error.message}`);
  }

  let settings;
  try {
    settings = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`${path} is not valid JSON: ${error.message}`);
  }
  const problem = findProblem(settings);
  if (problem) {
    throw new ConfigError(`${path} ${problem}.`);
  }
  return { ...structuredClone(defaults), ...settings };
}

function toPattern(glob) {
  const source = glob
    .split(/(\*\*\/|\*\*|\*)/)
    .map((part) => {
      if (part === '**/') return '(?:.*/)?';
      if (part === '**') return '.*';
      if (part === '*') return '[^/]*';
      return part.replace(/[\\^$.+?()[\]{}|]/g, '\\$&');
    })
    .join('');
  return new RegExp(`^${source}$`);
}

export function isExcepted(rule, path, exceptions) {
  return exceptions.some(
    (exception) => exception.rule === rule && toPattern(exception.path).test(path),
  );
}
