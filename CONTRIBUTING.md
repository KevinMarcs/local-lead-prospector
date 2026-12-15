# Contributing

Thanks for your interest. This is a small project; keep changes focused.

## Setup

```bash
git clone https://github.com/KevinMarcs/local-lead-prospector.git
cd local-lead-prospector
npm ci
npm test
```

Node.js 20 or newer. Set `PUPPETEER_SKIP_DOWNLOAD=1` before `npm ci` if you do not need the bundled Chromium.

## Before you open a pull request

- Run `npm test`; it must pass. Add a test in `src/selftest.js` for behavior you change.
- Do not commit secrets, a `.env` file, or anything from `dados/`. Use only fictional data in tests and examples (invented names, `(11) 9555x-xxxx` style phones, `.example` domains).
- Keep the responsible-use defaults: automatic sending and the AI auto-reply stay off until the user turns them on, and the pacing limits stay enforced on the server.
- The interface and comments are in Brazilian Portuguese; documentation is kept in English, Portuguese and Spanish. If you change a README or a guide in `docs/`, update the other two languages.

## Reporting problems

Open an issue with the steps to reproduce, your Node.js version and operating system. Never paste API keys, phone numbers or lead data from real people.
