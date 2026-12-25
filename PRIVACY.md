# Privacy

Loupe has no server, account, key or telemetry. Its maintainers receive nothing from you.

- **Scans** run in the Chrome on your machine. The pages you scan see an ordinary visit.
- **Reviews and scans in Claude Code** add the results to your conversation with Claude: addresses, element selectors and messages. A review also adds a screenshot and an outline of the page, so anything visible on it is included. Password fields are emptied first, and a user name or password in an address is left out. Your agreement with Anthropic covers that data. Use test data on pages that show personal details.
- **Your answers about the product** stay in the conversation. Loupe does not save them.
- **The GitHub Action** writes page addresses and element selectors to the job summary. Anyone who can see the job can read it.
- **Files** in your project are `.loupe.json` and, if you create one, the baseline. The baseline holds page paths and element selectors.
