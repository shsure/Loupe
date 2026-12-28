import { landedElsewhere } from './address.js';

const limits =
  'Automated checks find only part of all accessibility problems. This report is not a statement of legal compliance.';

const escapeText = (text) =>
  text
    .replace(/\s+/g, ' ')
    .replace(/[\\`*_[\]|~#]/g, '\\$&')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

function toCode(text) {
  const line = text.replace(/\s+/g, ' ');
  const longestRun = Math.max(0, ...(line.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longestRun + 1);
  const padding = /^`|`$/.test(line) ? ' ' : '';
  return `${fence}${padding}${line}${padding}${fence}`;
}

const toWidths = (widths) => `${widths.join(', ')} px`;

// Joins entries that differ only by width.
function groupByWidth(entries, toKey) {
  const groups = new Map();
  for (const entry of entries) {
    const key = JSON.stringify(toKey(entry));
    if (groups.has(key)) {
      groups.get(key).widths.push(entry.width);
    } else {
      groups.set(key, { ...entry, widths: [entry.width] });
    }
  }
  return [...groups.values()];
}

const section = (title, lines) => (lines.length > 0 ? [`## ${title}`, lines.join('\n')] : []);

function findingLines(findings) {
  return groupByWidth(findings, ({ rule, page, element }) => [rule, page, element]).map(
    ({ rule, impact, wcag, message, element, page, widths }) =>
      [
        `- **${escapeText(rule)}**`,
        impact ? ` (${impact})` : '',
        wcag.length > 0 ? `, WCAG ${wcag.join(', ')}` : '',
        `: ${escapeText(message)}`,
        `\n  ${toCode(element)} on ${toCode(page)} at ${toWidths(widths)}`,
      ].join(''),
  );
}

const findingSection = (title, findings) => {
  const lines = findingLines(findings);
  return section(`${title} (${lines.length})`, lines);
};

function failureSections(failures, comparison, isComplete) {
  if (!comparison) {
    return failures.length === 0 && isComplete
      ? ['No failures found by the automated checks.']
      : findingSection('Failures', failures);
  }
  const { added, known, fixed } = comparison;
  const fixedLines = groupByWidth(fixed, ({ rule, path, element }) => [rule, path, element]).map(
    ({ rule, path, element, widths }) =>
      `- **${escapeText(rule)}**: ${toCode(element)} on ${toCode(path)} at ${toWidths(widths)}`,
  );
  return [
    ...findingSection('New failures', added),
    ...(added.length === 0 && isComplete ? ['No new failures since the baseline.'] : []),
    ...findingSection('Known failures', known),
    ...section(`Fixed since the baseline (${fixedLines.length})`, fixedLines),
  ];
}

export function toMarkdown(
  { findings, errors, uncheckedFrames = [], pages, excepted = 0 },
  comparison,
) {
  const failures = findings.filter(({ status }) => status === 'fail');
  const uncertain = findings.filter(({ status }) => status === 'needs-person');
  const redirected = pages.filter(landedElsewhere);
  const missed = [
    ...groupByWidth(errors, ({ page, message }) => [page, message]).map(
      ({ page, message, widths }) => `- ${toCode(page)} at ${toWidths(widths)}: ${escapeText(message)}`,
    ),
    ...groupByWidth(redirected, ({ page, redirectedTo }) => [page, redirectedTo]).map(
      ({ page, redirectedTo, widths }) =>
        `- ${toCode(page)} at ${toWidths(widths)}: it redirected to ${toCode(redirectedTo)}, which was scanned instead. If that is the right page, list its address.`,
    ),
    ...groupByWidth(uncheckedFrames, ({ page, frame }) => [page, frame]).map(
      ({ page, frame, widths }) =>
        `- An embedded frame, ${toCode(frame)}, on ${toCode(page)} at ${toWidths(widths)}`,
    ),
  ];
  const checked = groupByWidth(pages, ({ page, redirectedTo, stillChanging }) => [
    page,
    redirectedTo,
    stillChanging,
  ]).map(({ page, redirectedTo, stillChanging, widths }) =>
    [
      `- ${toCode(page)} at ${toWidths(widths)}`,
      redirectedTo ? `, redirected to ${toCode(redirectedTo)}` : '',
      stillChanging ? ', still changing when it was scanned, so later content may be missing' : '',
    ].join(''),
  );

  return [
    '# Loupe scan',
    ...section(`Not checked (${missed.length})`, missed),
    ...failureSections(failures, comparison, missed.length === 0),
    ...findingSection('Needs a person', uncertain),
    ...section('Checked', checked),
    ...(excepted > 0 ? [`${excepted} results hidden by exceptions in \`.loupe.json\`.`] : []),
    limits,
  ]
    .join('\n\n')
    .concat('\n');
}
