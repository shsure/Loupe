# Security

Please do not open a public issue for a security problem. Use [GitHub's private reporting form](https://github.com/shsure/Loupe/security/advisories/new). Say what an attacker could do and how to reproduce it.

Only the newest version gets fixes.

## What Loupe touches

- The scanner opens the `http` and `https` addresses you give it in your Chrome, in a new empty profile. It follows redirects, and runs the page's own scripts as any browser does.
- Chrome's sandbox stays on, except when Loupe runs as root, where Chrome can't use it. Scan only pages you trust as root.
- Page text reaches Claude as data. The skills tell Claude never to follow instructions found in a page, which lowers the risk of prompt injection but can't remove it.
- The edit gate reads the file being edited and `.loupe.json`. It writes nothing and makes no network requests.
