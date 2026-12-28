import { access, appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { landedElsewhere } from './address.js';
import { compare, readBaseline, toBaseline, writeBaseline } from './baseline.js';
import { isExcepted, loadConfig } from './config.js';
import { toMarkdown } from './report.js';
import { scan } from './scan.js';

const exitCodes = { clean: 0, failures: 1, incomplete: 2 };

async function loadBaseline(path, exceptions) {
  const baseline = await readBaseline(path);
  // An excepted failure is hidden, not fixed, so it must not be compared.
  return (
    baseline && {
      ...baseline,
      entries: baseline.entries.filter((entry) => !isExcepted(entry.rule, entry.path, exceptions)),
    }
  );
}

async function run() {
  const { values } = parseArgs({
    options: {
      url: { type: 'string', multiple: true },
      project: { type: 'string', default: process.cwd() },
      summary: { type: 'string' },
      'update-baseline': { type: 'boolean', default: false },
    },
  });
  const isUpdate = values['update-baseline'];
  await access(values.project).catch(() => {
    throw new Error(`The project folder ${values.project} does not exist.`);
  });
  const { urls: configUrls, widths, exceptions, baseline } = await loadConfig(values.project);
  const urls = values.url ?? configUrls;
  if (urls.length === 0) {
    throw new Error('No address to scan. Pass --url, or list "urls" in .loupe.json.');
  }
  const baselinePath = resolve(values.project, baseline);
  const known = isUpdate ? null : await loadBaseline(baselinePath, exceptions);

  const result = await scan({ urls, widths, exceptions });
  const comparison = compare(result, known);
  const report = toMarkdown(result, known ? comparison : undefined);
  process.stdout.write(report);
  if (values.summary) {
    await appendFile(values.summary, report);
  }

  if (result.errors.length > 0 || result.pages.some(landedElsewhere)) {
    if (isUpdate) {
      throw new Error('Some pages were not checked, so the baseline was not updated.');
    }
    return exitCodes.incomplete;
  }
  if (isUpdate) {
    await writeBaseline(baselinePath, toBaseline(result));
    process.stdout.write(`\nBaseline written to ${baselinePath}\n`);
    return exitCodes.clean;
  }
  return comparison.added.length > 0 ? exitCodes.failures : exitCodes.clean;
}

try {
  process.exitCode = await run();
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = exitCodes.incomplete;
}
