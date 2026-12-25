# Loupe: design

Status: approved by the owner on 2026-12-25.
Name: Loupe, chosen by the owner. Repository: https://github.com/shsure/Loupe

## Intent

A public, open-source Claude Code plugin that reviews a product's interface for both usability and accessibility. It scores screens and flows against UX tenets, ties each finding to WCAG 2.2, checks real pages with its own scanner, stops bad edits as they are made, and runs in CI.

**For:** designers and product teams who build with Claude Code, and contributors who want to improve the rules.

**Good enough for v1:** someone can install it from GitHub, review a page, get findings with evidence, and add the check to a pull request without help from us.

## Goals

1. One review that covers usability and accessibility, with evidence for every finding.
2. A scanner that runs on the user's machine, with no account, key or telemetry.
3. An edit gate that blocks only definite failures that the edit itself introduces.
4. A CI check that fails on new problems, not on a project's existing backlog.
5. A repository that outside contributors can understand and test.

## Not in v1

- Automatic fixes. A user can ask Claude to fix a finding; there is no dedicated command.
- PDF, Office, ePub, native mobile and email checks.
- Real screen reader automation.
- Vue, Svelte and server templates in the edit gate. The page scanner still covers the pages they produce.
- Scanning pages behind a login.
- Clients other than Claude Code.

## What would make this a failure

- Claiming legal compliance, or reporting a pass without evidence.
- A high tenet score that hides a WCAG failure.
- An edit gate so noisy that people switch it off.

## Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| WCAG checker only | Smallest, but little reason to switch from existing plugins | Not chosen |
| Tenet review using other people's scanners | About 15 files, but no gate or CI | Not chosen |
| Accessibility spec before coding | About 10 files, designer-focused | Not chosen |
| **Full suite** | Most useful in one install; largest build and upkeep; competes with a 113-skill project | **Chosen by the owner** |

For the scanner, writing a new rule engine was rejected. `axe-core` is maintained by specialists, so "our own scanner" means our own tool built on that engine.

## What users get

| Command | What it does |
|---|---|
| `/loupe:review` | Reviews a page, screenshot or source file against the tenets and WCAG 2.2 A and AA. |
| `/loupe:scan` | Runs the scanner on a URL and explains the results. |
| `/loupe:setup` | Creates the project settings file and, if wanted, the CI workflow. Shows both before writing. |

Example review:

```text
Checkout, 390 px wide

WCAG failures (2)
  FAIL  Card number has no label       3.3.2, 4.1.2   scanner: input#card
  FAIL  Error text is only red         1.4.1          screenshot, line below Expiry

Tenets
  Error handling     0.5 / 3   States the error, gives no next step
  Wayfinding         2 / 2     Step 2 of 3 shown; next step named
  Positioning        not assessed   No target audience given

Needs a person (1)
  Does focus move to the error summary after Pay?
```

## Components

### 1. Tenets and WCAG map

All 15 playbook tenets are included, in two groups.

**Group 1: judged from a screen or flow (8)**

| Tenet | WCAG 2.2 criteria |
|---|---|
| Error handling | 3.3.1, 3.3.3, 3.3.4, 4.1.3 |
| Wayfinding | 2.4.2, 2.4.3, 2.4.4, 2.4.5, 2.4.6, 2.4.11 |
| Ease of first use | 1.3.5, 3.3.2, 3.3.7 |
| Base familiarity | 3.2.1, 3.2.2, 4.1.2 |
| Consistency | 3.2.3, 3.2.4, 3.2.6 |
| Sensorial aesthetics | 1.4.1, 1.4.3, 1.4.4, 1.4.10, 1.4.11, 1.4.12, 2.2.2, 2.3.1 |
| Task lifecycle | 2.1.1, 2.1.2, 2.2.1, 2.5.7, 2.5.8 |
| Security and privacy | 3.3.8 |

A and AA criteria outside this table are listed under "Other WCAG findings", so the map never limits the review.

**Group 2: needs context from the team (7)**

These have no direct WCAG criteria, so they are scored for usability only.

| Tenet | Evidence the review asks for |
|---|---|
| Positioning | Target audience and the main value the product promises |
| False promises | Claims, prices and terms shown before sign-up or payment, compared with what users get. Misleading patterns visible on screen are judged without asking. |
| Steepness of learning curve | Help content, and how a beginner becomes an advanced user |
| Value of prolonged use | What improves for a returning user |
| Depth of personalisation | What adapts to a role or a person |
| Unintended consequences | Known side effects, and how user feedback is collected |
| Secret sauce | What the team believes makes the product different |

`review` asks for this context once, in one short set of questions, and the user can skip any of them. A skipped tenet is "not assessed", never guessed. Answers from the team are labelled "stated by the team", so they are not mistaken for something the review observed. The answers are not saved.

**Scoring:** each question scores 0, 0.5 or 1, as in the playbook. A question without evidence is "not assessed" and leaves the total. WCAG failures are always listed first and are never averaged into a score.

Each tenet is one Markdown file, so contributors can edit one without touching code.

### 2. Scanner

- One Node module with two entry points: a local MCP server for Claude and a command line for CI.
- Uses `axe-core` in the user's installed Chrome through `playwright-core`. If Chrome is missing, it says so and stops. It does not download a browser.
- Scans at 390, 1024 and 1440 px by default.
- Returns rule, WCAG criteria, element, page and width for each result, plus axe's "incomplete" results as "needs a person".
- On request, also returns a screenshot and an outline of roles and names at each width, so a review of a URL can judge the page and not only the scan results. Very long pages are cut, and the result says so.
- Waits for the page to go quiet, for up to 5 seconds after it loads, and marks pages that never did. Lists embedded frames it could not check. A redirect to a different path counts as not checked.
- Reports redirects and the number of results hidden by exceptions, so neither reads as a clean pass.
- Opens only `http` and `https` addresses that the user supplies.

Every report states that automated checks find only part of all accessibility problems.

### 3. Edit gate

A hook that runs before Claude edits or writes `.html`, `.jsx` or `.tsx` files.

- It builds the file as it would be after the edit, checks before and after, and acts only on **new** failures.
- v1 rules: image without alternative text, form field without an accessible name, button or link without a name, click handler on a non-interactive element with no role or keyboard support, and positive `tabindex`.
- Anything it can't determine, such as spread props or a custom component, is never blocked.
- Modes: `off`, `warn` (default) and `block`.
- If the gate itself crashes, the edit continues and the user sees the error.
- Known limit: it does not see files changed through shell commands. CI is the backstop.

### 4. CI

- A reusable GitHub Action that runs the scanner on URLs the project lists.
- Compares results with a baseline file in the repository and fails only on new failures.
- Writes a summary to the job page. It needs no secrets and posts no comments.

### 5. Project settings

`.loupe.json` in the user's project:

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

An exception without a reason is an error. A broken settings file is reported, never ignored.

## Repository layout

```text
.claude-plugin/     plugin.json, marketplace.json
skills/             review, scan, setup
reference/          tenets/ (15 files), scoring.md, wcag-map.md
scanner/            server, command line, scan, report, baseline
hooks/              hooks.json, gate, static rules
action.yml          reusable GitHub Action
tests/              unit tests and sample pages with known failures
evals/              review cases with expected findings
.github/            CI, issue forms, pull request template
README.md  LICENSE  CONTRIBUTING.md  CODE_OF_CONDUCT.md
SECURITY.md  PRIVACY.md  CHANGELOG.md  CREDITS.md
THIRD_PARTY_NOTICES.md
```

About 58 files.

## Dependencies

| Package | Why | License |
|---|---|---|
| `axe-core` | Accessibility rules | MPL-2.0 |
| `playwright-core` | Drives installed Chrome | Apache-2.0 |
| `@modelcontextprotocol/sdk` | Connects the scanner to Claude | MIT |
| `parse5`, `@babel/parser` | Read HTML and JSX in the gate | MIT |

Exact versions are pinned with a lockfile, which Claude Code installs along with the plugin. Installing them during the build needs the owner's approval.

## License and contributions

MIT for the plugin. Dependencies keep their own licenses, listed in `THIRD_PARTY_NOTICES.md`. `axe-core` is used unmodified as a dependency.

Contributors work through pull requests. A new gate rule needs one sample that must fail and one that must pass. A tenet change needs a reason and a source. All contributions come in under MIT.

## Publishing

1. **GitHub first.** The repository is its own marketplace, so no submission is needed.
2. **Anthropic's directory later.** Its checklist says plugins that run npm packages need an organization with Verified status, and that lockfile installs are held for a reviewer. v1 does not depend on being listed there.

The repository exists. Merging to `main`, tagging a release and submitting to the directory each need the owner's explicit approval.

## Playbook ownership and credits

The owner confirmed on 2026-12-25 that the playbook is theirs: the framing is their own, and the underlying concepts come from other authors, who are to be credited.

- Tenet names, questions and scoring are adapted from the owner's playbook and released under MIT.
- Text, images and diagrams from the referenced works are not copied. Concepts are explained in our own words.
- `CREDITS.md` lists each referenced work by tenet, with title, author or publisher, and link. Each tenet file ends with its own sources.
- A credit is written only after the source page has been checked. A dead link is marked as unavailable, and an unknown author is never guessed.
- The credits state that the authors have not endorsed this plugin.

## Testing

- **Gate:** a must-fail and a must-pass sample for each rule, plus existing failures, spread props, broken syntax and a crash.
- **Scanner:** local sample pages with known failures at all three widths, missing Chrome and an unreachable page.
- **CI:** new failure, unchanged backlog, fixed failure.
- **Reviews:** eval cases check that seeded failures are found that no pass appears without evidence, and that skipped context gives "not assessed" rather than a score.
- **Plugin:** `claude plugin validate --strict`, then a real install from a local marketplace.

## Build order and effort

1. Repository, manifests, license and test setup
2. Scanner and command line
3. Tenets, WCAG map, `review` and `scan`
4. Edit gate
5. CI action, baseline and `setup`
6. Contributor docs, evals, full install test

Six tasks, each usable and reviewed before the next. Rough estimate: 2 to 3.5 hours of Claude's working time, including the seven tenets added on request, excluding the owner's reviews. There is no comparable past build to check that figure against.

The smallest useful release is tasks 1 to 3. Tasks 4 and 5 can follow without rework.

## Calls made without asking

- The gate defaults to `warn`, so a first install never blocks work.
- Seven tenets rely on answers from the team, and stay "not assessed" without them.
- WCAG 2.2 A and AA, not AAA.
- GitHub Actions only for CI.
- No automatic fixes in v1.
