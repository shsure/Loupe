# Contributing

Thanks for helping. Small, focused pull requests are easiest to review. For anything large, open an issue first.

## Set up

You need Node 22.18 or later in the 22 series, or 24.11 or later, and Google Chrome.

```bash
git clone https://github.com/shsure/Loupe.git
cd Loupe
npm ci
npm test
claude --plugin-dir .
```

If Chrome is not in its usual place, set `LOUPE_CHROME_PATH` to a Chromium browser.

## Where things are

| Folder | What it holds |
|---|---|
| `reference/tenets/` | One Markdown file for each tenet. No code needed. |
| `skills/` | What Claude does for each command. |
| `scanner/` | The page scanner, its command line, MCP server, report and baseline. |
| `hooks/` | The edit gate and its rules. |
| `tests/` | Tests for all of the above. |
| `evals/` | Checks on what Claude writes in a review. |

## Change a tenet

Edit its file, give a reason and a source in the pull request, and add the source to `CREDITS.md` with the same line. Explain ideas in your own words. Give a title and an author only if the work's own page shows them. Never guess.

## Add a rule to the edit gate

A rule must be certain from one file. If spread props, a custom component or another file could make the code correct, the rule stays silent. Add at least one sample that must fail and one that must pass to `tests/static-rules.test.js`, and write a message that says how to fix the problem.

## Run the evals

```bash
claude plugin eval . --ablation none --no-publish
```

This uses your own Claude usage. The page scan is mocked, so no browser is needed. Run it when you change a skill, a tenet or the scoring.

## Principles

- No claim of legal compliance, and no pass without evidence.
- No telemetry, account or key.
- No new dependency without discussing it in an issue first.

By contributing, you agree that your work is released under the [MIT license](LICENSE). Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
