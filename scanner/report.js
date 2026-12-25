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

function findingLines(findings, status) {
  const matching = findings.filter((finding) => finding.status === status);
  return groupByWidth(matching, ({ rule, page, element }) => [rule, page, element]).map(
    ({ rule, impact, wcag, message, element, page, widths }) =>
      [
        `- **${escapeText(rule)}**`,
        impact ? ` (${impact})` : '',
        wcag.length > 0 ? `, WCAG ${wcag.join(', ')}` : '',
        `: ${escapeText(message)}`,
        `\n  ${toCode(element)} on ${toCode(page)} at ${widths.join(', ')} px`,
      ].join(''),
  );
}

export function toMarkdown({ findings, errors, pages, excepted = 0 }) {
  const failures = findingLines(findings, 'fail');
  const uncertain = findingLines(findings, 'needs-person');
  const missed = groupByWidth(errors, ({ page, message }) => [page, message]).map(
    ({ page, message, widths }) =>
      `- ${toCode(page)} at ${widths.join(', ')} px: ${escapeText(message)}`,
  );
  const checked = groupByWidth(pages, ({ page, redirectedTo }) => [page, redirectedTo]).map(
    ({ page, redirectedTo, widths }) =>
      `- ${toCode(page)} at ${widths.join(', ')} px${
        redirectedTo ? `, redirected to ${toCode(redirectedTo)}` : ''
      }`,
  );

  return [
    '# Loupe scan',
    ...section(`Not checked (${missed.length})`, missed),
    ...section(`Failures (${failures.length})`, failures),
    ...(failures.length === 0 && missed.length === 0
      ? ['No failures found by the automated checks.']
      : []),
    ...section(`Needs a person (${uncertain.length})`, uncertain),
    ...section('Checked', checked),
    ...(excepted > 0 ? [`${excepted} results hidden by exceptions in \`.loupe.json\`.`] : []),
    limits,
  ]
    .join('\n\n')
    .concat('\n');
}
