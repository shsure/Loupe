# Loupe

Loupe is a Claude Code plugin that reviews a product's interface for usability and accessibility together. It judges screens and flows against 15 UX tenets, ties findings to WCAG 2.2 level A and AA, and scans real pages in the Chrome you already have.

It runs on your machine. There is no account, key or telemetry.

**Loupe can't certify compliance.** Automated checks find only part of all accessibility problems, and a review is not a legal statement. Test with people who use assistive technology.

## Commands

| Command | What it does |
|---|---|
| `/loupe:review <URL, screenshot or file>` | Reviews an interface against the tenets and WCAG 2.2 A and AA. |
| `/loupe:scan <URL>` | Scans a page and explains each failure. |

Seven of the tenets need answers from your team. Skip any you like: Loupe marks them "not assessed" and never guesses.

## Requirements

- Google Chrome, or another Chromium browser named in `LOUPE_CHROME_PATH`. Loupe never downloads a browser.
- Node 22.18 or later in the 22 series, or 24.11 or later.

## Status

Early development. Nothing has been released yet.

## Credits

The tenets come from the Heuristic Playbook by Suresh Veeramachaneni, which builds on the work of many other writers. See [CREDITS.md](CREDITS.md).

## License

[MIT](LICENSE)
