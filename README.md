<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo.svg">
    <img alt="Local Lead Prospector" src="public/logo-claro.svg" width="320">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/KevinMarcs/local-lead-prospector/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/KevinMarcs/local-lead-prospector/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Node.js 20 or newer" src="https://img.shields.io/badge/node-%3E%3D20-339933.svg">
</p>

# Local Lead Prospector

**English** · [Português](README.pt-BR.md) · [Español](README.es.md)

A local-first tool that finds local businesses on Google Places, scores them by digital maturity (businesses with no website rank highest), keeps your sales funnel, and can send first-contact messages over WhatsApp. It runs on your own computer at `http://127.0.0.1:5757`, and the data it collects stays on your machine (apart from what passes through the services you choose to turn on).

<p align="center"><img alt="Leads screen with fictional sample data" src="docs/screenshot.png" width="900"></p>

> The interface is in Brazilian Portuguese. The default message templates, category list and phone handling are written for Brazil.

## Full guide

**[Step-by-step guide (English)](docs/en/GUIDE.md)**: install Node and Chrome, download the project, Google Cloud account, project, billing, key and spending limits, `.env`, first search, scoring, WhatsApp, backup and deletion, updating, and troubleshooting with the exact error messages. It assumes no programming knowledge and covers Windows and macOS.

## Quick start

Requires Node.js 20 or newer and, for WhatsApp, Google Chrome.

```bash
git clone https://github.com/KevinMarcs/local-lead-prospector.git
cd local-lead-prospector
npm ci
npm start
```

Then open <http://127.0.0.1:5757> and add your Google Places API (New) key under **Configurações**. Non-programmers: double-click `iniciar.bat` (Windows) or `iniciar.command` (macOS) instead; the guide explains how.

## Windows, macOS and Linux

A [GitHub Actions workflow](.github/workflows/ci.yml) runs `npm ci`, `npm test` and starts the server with an empty database on Windows, macOS and Linux. That automatic run is the **only** macOS verification: it was not run by hand on a real Mac, and connecting WhatsApp on macOS and Linux is **untested**.

## Responsible use

- WhatsApp access uses the **unofficial** `whatsapp-web.js`. WhatsApp can **ban the number** you connect. Use a number you can afford to lose.
- Automatic sending is **off by default and starts off every time the program opens**. It only runs after you press **Iniciar disparo**. Pacing limits (random interval, daily cap, business-hours window, opt-out list) stay enforced.
- **You** answer for the Google Maps Platform terms, the WhatsApp terms and your country's data-protection law (LGPD in Brazil, GDPR in the EU).
- Collected data stays in the local `dados/` folder (git-ignored). Optional services (OpenAI auto-reply, Meta Cloud API) are off by default and send data to those providers when enabled.

## License

MIT, see [LICENSE](LICENSE). Contributions: [CONTRIBUTING.md](CONTRIBUTING.md). Not affiliated with Google or WhatsApp.
