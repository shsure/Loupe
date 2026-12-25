---
name: setup
description: Creates Loupe's project settings file and, if wanted, a GitHub Actions check. Use when someone wants to configure Loupe, change the edit gate, or add the accessibility check to CI.
allowed-tools: Read, Grep, Glob, LS
---

# Set up Loupe in this project

## 1. Look first

Read `.loupe.json` and the files in `.github/workflows/` if they exist. Find out how the project is built and started, and on which port, from its own scripts.

## 2. Ask once

Ask these in one message, with your suggestion for each:

1. **Edit gate:** `warn` shows new failures and lets the edit through. `block` stops the edit. `off` does nothing. Suggest `warn`.
2. **Pages:** which `http` or `https` addresses to scan. Suggest the local address you found. Pages behind a login are not supported.
3. **CI:** whether to add the GitHub Actions check.

## 3. Show the files

Show each file in full before writing anything. If a file exists, show the difference and keep every setting the user did not ask to change.

`.loupe.json`, with the user's answers:

```json
{
  "gate": "warn",
  "widths": [390, 1024, 1440],
  "urls": ["http://localhost:3000"],
  "baseline": ".loupe-baseline.json",
  "exceptions": []
}
```

An exception needs a `rule`, a `path` and a `reason`. `path` is a file path for the edit gate and an address path, such as `/checkout`, for scans.

`.github/workflows/loupe.yml`, only if the user wants CI. Replace the install and start lines with the project's own, and wait for the address the project really uses:

```yaml
name: Loupe
on: pull_request
permissions:
  contents: read
jobs:
  accessibility:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm ci
      - run: npm start &
      - run: curl --silent --output /dev/null --retry 30 --retry-delay 1 --retry-all-errors http://localhost:3000
      - uses: shsure/Loupe@main
```

Tell the user that `@main` follows the newest version, and that a release tag or commit is safer once there is one.

## 4. Write after a yes

Write only the files the user approved. If they say no, or can't answer in this session, write nothing and leave the files in your reply.

## 5. Explain the backlog

Without a baseline, CI fails on every existing failure. To accept today's failures and fail only on new ones, the user starts the project, runs this, and commits the file it writes:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scanner/cli.js" --project . --update-baseline
```

Do not create a baseline unless the user asks. It hides existing failures from CI, so that is their decision.
