<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo.svg">
    <img alt="Local Lead Prospector" src="public/logo-claro.svg" width="320">
  </picture>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Node.js 20 or newer" src="https://img.shields.io/badge/node-%3E%3D20-339933.svg">
</p>

# Local Lead Prospector

**English** · [Português](README.pt-BR.md) · [Español](README.es.md)

A local-first tool that finds local businesses on Google Places, scores them by digital maturity (businesses with no website rank highest), keeps your sales funnel, and can send first-contact messages over WhatsApp. It runs on your own computer at `http://127.0.0.1:5757` and the data it collects stays on your machine (apart from what passes through the services you choose to turn on, listed below).

<p align="center"><img alt="Leads screen of Local Lead Prospector with fictional sample data" src="docs/screenshot.png" width="900"></p>

> The interface is in Brazilian Portuguese. The tool works anywhere Google Places has data, but the default message templates, category list and phone-number handling are written for Brazil.

## Responsible use (read this first)

- WhatsApp access uses [`whatsapp-web.js`](https://www.npmjs.com/package/whatsapp-web.js), which is **unofficial**. WhatsApp can **ban the number** you connect. Use a number you can afford to lose.
- Automatic sending is **off by default and starts off every time the program starts**, even if you left it on last time. Nothing is sent until you press **Iniciar disparo** (start sending) on the Automação screen.
- The pacing limits stay in force: a random interval between messages (40–60 s by default), a daily cap (15 by default), a business-hours window (09:00–18:00, weekdays by default) and an opt-out list. People who answer asking to stop are added to the opt-out list automatically. The server enforces hard floors and caps (at least 5 seconds between messages, at most 200 per day). Every message sent by the queue gets an opt-out line appended ("Se não quiser receber mensagens, responda SAIR." by default; editable under *Saída* in Automação). Raising the limits raises the risk of a ban.
- **You** are responsible for complying with the [Google Maps Platform terms](https://cloud.google.com/maps-platform/terms), the [WhatsApp terms of service](https://www.whatsapp.com/legal/terms-of-service) and the data-protection law of your country (LGPD in Brazil, GDPR in the EU, and so on). Cold outreach is regulated in many places.
- The optional AI auto-reply types with a human-like delay but answers honestly when someone asks whether it is a bot (see `atendente/constituicao.md`). Decide for yourself whether to disclose the automation up front; it may be a legal requirement where you live.
- Collected data stays on your computer, in the `dados/` folder (git-ignored). The only outside services the tool talks to are the ones you turn on: Google Places (searches), WhatsApp Web (messages), and optionally OpenAI (AI auto-reply) and Meta's WhatsApp Cloud API. Your browser also downloads map tiles from OpenStreetMap, which sees your IP address.

## What it does

- **Search** (*Buscar leads*): pick an area on the map and business categories, and the tool queries Google Places (Text Search) and imports the results.
- **Score**: every lead gets 0–100 points (see [How scoring works](#how-scoring-works)). Hot leads are the ones most likely to need a website.
- **Funnel** (*Leads*): stages from `novo` (new) to `fechado` (won) or `perdido` (lost), notes, favorites, manual entry, CSV import/export.
- **Outreach** (*Automação* and *WhatsApp*): message templates with variables and variations, a paced sending queue, schedules, and a conversation view.
- **Opt-out**: a do-not-contact list, fed automatically when someone asks to stop.
- **Optional AI auto-reply** (*Atendente*): off by default and, when on, it sends the conversation text (with phone numbers and e-mails masked) to OpenAI; needs your own `OPENAI_API_KEY`, and you must rewrite `atendente/constituicao.md` and `atendente/estilo.md` for your business first.

## Requirements

- [Node.js](https://nodejs.org) 20 or newer.
- A Google Cloud project with billing enabled and the **Places API (New)** turned on (see below).
- Google Chrome installed, **only if you want to use WhatsApp**. The tool looks for it in the usual install paths; set `CHROME_PATH` in `.env` if yours is elsewhere.

## Install

```bash
git clone https://github.com/KevinMarcs/local-lead-prospector.git
cd local-lead-prospector
npm ci
```

`whatsapp-web.js` depends on Puppeteer, which downloads its own Chromium during install. To skip that download and use your installed Chrome instead, set `PUPPETEER_SKIP_DOWNLOAD=1` before `npm ci` (in PowerShell: `$env:PUPPETEER_SKIP_DOWNLOAD=1; npm ci`).

Optional: copy `.env.example` to `.env` and fill only what you need. Variables are read at startup.

| Variable | Purpose |
| --- | --- |
| `GOOGLE_MAPS_API_KEY` | Places API key (alternative to pasting it in the interface) |
| `PORT` | Server port (default `5757`) |
| `PROSPECCAO_DADOS` | Folder for the database and WhatsApp session (default `./dados`) |
| `CHROME_PATH` | Path to Chrome, if it is not found automatically |
| `OPENAI_API_KEY` | Only for the optional AI auto-reply |
| `META_*` | Only for the optional WhatsApp Cloud API channel |

Never commit `.env`; it is already in `.gitignore`.

## Get a Google Places API key

1. In the [Google Cloud Console](https://console.cloud.google.com), create or pick a project and **enable billing** for it. Without billing the Places API refuses requests even inside the free allowance.
2. Go to **APIs & Services → Library**, search for **Places API (New)** and enable it. (The older "Places API" is a different product and will not work.)
3. Go to **APIs & Services → Credentials → Create credentials → API key**.
4. Restrict the key. Open it and set:
   - **API restrictions** → *Restrict key* → select only **Places API (New)**.
   - **Application restrictions** → *None*, or *IP addresses* if your connection has a fixed IP. Do **not** use *Websites (HTTP referrers)*: the requests come from the local server, not from a browser page, so Google would reject them.
5. Set a **budget alert** (Billing → Budgets & alerts), so unexpected usage is noticed.
6. Open the tool, go to **Configurações → Google Places**, paste the key, click **Salvar chave** and then **Testar conexão**. The key is stored in `dados/db.json` on your machine (or read from `GOOGLE_MAPS_API_KEY`). It never reaches the browser page: searches go through the local server.

If the test fails, the message tells you which of these is wrong: API not enabled, invalid key, restriction blocking the call, or billing off.

### What a search costs

Each page of up to 20 results is one Places Text Search request. The tool asks for contact fields (phone, website, rating), which can put each request in a more expensive Google pricing tier than a basic search. The **Profundidade** option sets how many pages per category: *Raso* = 1, *Médio* = 2, *Fundo* = 3 (Google returns at most 3 pages), and the screen shows the predicted number of requests before you search. The tool keeps a local monthly counter, assuming a free allowance of 1,000 requests (editable in the database as `limiteMensal`), but **Google's prices and free allowances change and the counter is only an estimate**: check the [current Places pricing](https://developers.google.com/maps/billing-and-pricing/pricing) and your own billing report.

## Run

```bash
npm start
```

Open <http://127.0.0.1:5757>. The server listens only on `127.0.0.1`, so other machines on your network cannot reach it. Stop it with `Ctrl+C`. Set `ABRIR_NAVEGADOR=1` to have it open your browser automatically.

### Typical workflow

1. **Configurações**: save and test the Google key.
2. **Buscar leads**: type the city, optionally mark an area on the map, choose categories, keep *Só com telefone*, press **Buscar**, and import the results you want.
3. **Leads**: review scores and reasons, favorite the good ones, add notes, move them through the stages.
4. **Automação**: review the message templates (the bundled ones are generic examples with a `[seu nome]` placeholder: rewrite them), check the pacing, add leads to the queue.
5. **WhatsApp**: press **Conectar**, scan the QR code with the number you are willing to risk (the session is saved in `dados/sessao/`, so you scan once).
6. Back in **Automação**, press **Iniciar disparo** only when you are ready. Stop it any time with the same button.

## How scoring works

Maximum 100 points (`src/score.js`):

| Signal | Points |
| --- | --- |
| No website | +50 |
| Website that does not load (checked by the tool) | +50 |
| Only a social profile or free site builder (Instagram, Facebook, Linktree, Wix, etc.) | +35 |
| Has its own website | +0 |
| Mobile phone (can be reached on WhatsApp) | +20 |
| Landline only | +8 |
| 30 or more reviews / 10–29 / 3–9 / 1–2 | +15 / +12 / +8 / +4 |
| Rating 4.3 or more / 3.8–4.29 / below | +10 / +6 / +2 |
| Business is operational | +5 |

Score bands: **quente** (hot) 75+, **morno** (warm) 50–74, **frio** (cold) below 50.

## Troubleshooting

- **"Sem a chave do Google Places"**: save a key in Configurações or set `GOOGLE_MAPS_API_KEY`.
- **Test connection fails with HTTP 403 / billing**: enable billing on the project and make sure Places API (New) is enabled.
- **Restriction error**: the key is restricted by HTTP referrer or to other APIs; see step 4 above.
- **WhatsApp will not connect / Chrome not found**: install Chrome or set `CHROME_PATH`. If you used `PUPPETEER_SKIP_DOWNLOAD=1`, an installed Chrome is required.
- **Nothing is sent**: sending is off until you press *Iniciar disparo*; also check the business-hours window, the weekdays-only option, the daily cap and that WhatsApp shows as connected.
- **Port already in use**: set `PORT` in `.env`.
- **Reset everything**: stop the server and delete the `dados/` folder (this erases your leads and the WhatsApp session).

## Development

```bash
npm test      # runs the self-test suite (no network, no WhatsApp)
```

The server only answers requests addressed to `127.0.0.1`/`localhost`, so exposing it through a tunnel (ngrok, Cloudflare, etc.) does not open the panel; only the optional Meta webhook path is reachable that way.

There is no build step. The code is plain Node.js (ES modules) and static front-end files in `public/`.

## License

MIT, see [LICENSE](LICENSE). This project is not affiliated with Google or WhatsApp.
