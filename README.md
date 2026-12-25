# Loupe

Loupe is a Claude Code plugin that reviews a product's interface for usability and accessibility together. It judges screens and flows against 15 UX tenets, ties findings to WCAG 2.2 level A and AA, and scans real pages in the Chrome you already have.

It runs on your machine. There is no account, key or telemetry.

**Loupe can't certify compliance.** Automated checks find only part of all accessibility problems, and a review is not a legal statement. Test with people who use assistive technology.

## Install

In Claude Code:

```text
/plugin install loupe --marketplace shsure/Loupe
```

You need:

- Google Chrome, or another Chromium browser named in `LOUPE_CHROME_PATH`. Loupe never downloads a browser.
- Node 22.18 or later in the 22 series, or 24.11 or later.

## Commands

| Command | What it does |
|---|---|
| `/loupe:review <URL, screenshot or file>` | Reviews an interface against the tenets and WCAG 2.2 A and AA. |
| `/loupe:scan <URL>` | Scans a page and explains each failure. |
| `/loupe:setup` | Creates the settings file and, if you want it, a CI workflow. Shows both before writing. |

## What a review looks like

Shortened from a review of a test page with problems planted in it:

```text
Checkout, 390, 1024 and 1440 px

WCAG failures (5)
  FAIL  Card number box has no label              4.1.2, 1.3.1   scanner: #card
  FAIL  "We never store your card" is 1.91:1      1.4.3          scanner: .hint
  FAIL  Error names no field; red border only     3.3.1, 1.4.1   screenshot
  ...

Tenets
  Error handling    0.5 / 2, 1 not assessed   No next step is given
  Wayfinding        2 / 2                     Heading and next action are clear
  Positioning       not assessed              No team answer on audience or value
  ...

Needs a person (6)
  Does a screen reader announce the error when it appears?
  ...
```

Eight tenets are judged from the screen. The other seven, such as positioning, need answers from your team. Skip any you like: Loupe marks them "not assessed" and never guesses. Tenet scores are Claude's judgement and can shift between runs. Use them to start a discussion, not to rank products.

## Edit gate

When Claude edits an `.html`, `.jsx` or `.tsx` file, Loupe checks for five failures that the edit itself adds:

- an image without alternative text
- a form field without a name
- a button or link without a name
- a click handler that works only with a mouse
- a positive `tabindex`

It stays silent about failures that were already there, and about anything it can't be sure of, such as spread props or custom components. If it still flags correct code, add an exception and please [report it](https://github.com/shsure/Loupe/issues). By default it warns and lets the edit through. It does not see files changed by shell commands.

## Settings

`.loupe.json` in your project. Every setting is optional:

```json
{
  "gate": "warn",
  "widths": [390, 1024, 1440],
  "urls": ["http://localhost:3000"],
  "baseline": ".loupe-baseline.json",
  "exceptions": [
    { "rule": "image-alt", "path": "src/legacy/**", "reason": "Removed in the next release" }
  ]
}
```

- `gate` is `warn`, `block` or `off`.
- An exception needs a reason. Its `path` is a file path for the edit gate and an address path, such as `/checkout`, for scans.

## CI

The GitHub Action scans the pages in `.loupe.json` and fails only on failures that are not in your baseline. It needs Node and Chrome on the runner, no secrets, and read access only.

```yaml
permissions:
  contents: read
steps:
  - uses: actions/checkout@v7
  - uses: actions/setup-node@v7
    with:
      node-version: 24
  # install and start your site here
  - uses: shsure/Loupe@main
```

To accept today's failures as the baseline, start your site, run this from a clone of Loupe after `npm ci`, and commit the file it writes:

```bash
node scanner/cli.js --project /path/to/your/project --update-baseline
```

The command exits with 0 when there is nothing new, 1 on new failures, and 2 when something could not be checked.

A page that redirects to a different path, such as a sign-in form, counts as not checked. If the redirect is expected, list the final address.

## Limits

- The scanner waits up to 5 seconds for a page to settle after it loads. Content that arrives later, or only after a click, is not scanned. Reports mark pages that were still changing.
- Embedded frames that block scripts can't be scanned. Reports list them, and they do not change the exit code.
- The baseline and the edit gate compare counts. If one failure is fixed and a near-identical one appears in the same change, the new one can count as known.
- Ids made only of random letters look new on every load. Give those elements a fixed id, or add an exception.
- Pages behind a login, PDFs, native apps and email are not supported.
- The edit gate does not read Vue, Svelte or server templates. The scanner still covers the pages they produce.
- No automatic fixes. Ask Claude to fix a finding.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). You can improve a tenet without writing code. Report security problems [privately](SECURITY.md). What Loupe does with data is in [PRIVACY.md](PRIVACY.md).

## Credits

The tenets come from the Heuristic Playbook by Suresh Veeramachaneni, which builds on the work of many other writers. See [CREDITS.md](CREDITS.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE)
