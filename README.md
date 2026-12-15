# Local Lead Prospector

A local-first tool that finds local businesses on Google Places, scores them by
digital maturity (businesses without a website rank higher), keeps your sales
funnel, and can send first-contact messages over WhatsApp. It runs on your own
computer at `http://127.0.0.1:5757`; everything it collects stays on your machine.

> Status: early release. The interface is in Brazilian Portuguese.

## Quick start

Requires Node.js 20 or newer.

```bash
npm ci
npm start
```

Then open http://127.0.0.1:5757, paste your Google Places API (New) key in
**Configurações**, and search. Run `npm test` to run the self-test suite.

## Responsible use

- WhatsApp access uses `whatsapp-web.js`, which is **unofficial** and can get the
  number you connect **banned**. Use a number you can afford to lose.
- Automatic sending is **off by default**. It only starts when you press
  "Iniciar disparo", and the built-in pacing limits (random interval, daily cap,
  business-hours window, opt-out list) stay in force.
- You are responsible for complying with the Google Places and WhatsApp terms of
  service and with the data-protection law of your country (LGPD in Brazil).
- Collected data is stored only in the local `dados/` folder, which is git-ignored.

More documentation is coming: full guides in English, Portuguese and Spanish.

## License

MIT, see [LICENSE](LICENSE).
