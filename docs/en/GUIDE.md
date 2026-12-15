# Local Lead Prospector: step-by-step guide

**English** · [Português](../pt-BR/GUIDE.md) · [Español](../es/GUIDE.md) · [Back to the README](../../README.md)

This guide takes you from nothing installed to a working system, on **Windows** or **macOS**, with no programming knowledge. Follow the numbered steps in order.

**What was and was not tested.** Installing, `npm test` and starting the server with an empty database are checked automatically on Windows, macOS and Linux by the project's [GitHub Actions workflow](../../.github/workflows/ci.yml). Everything else was checked against the code and Google's official documentation, **not executed by hand**:

- a real Google Places search (needs your key and billing): **not tested**;
- connecting WhatsApp and sending a message: **not tested**;
- the macOS steps were not run on a real Mac, only on the automatic macOS runner.

Where a step depends on a website whose screens change (Google Cloud), the button names may differ slightly from what you see.

## Contents

1. [Install what is missing](#1-install-what-is-missing)
2. [Download the project and install it](#2-download-the-project-and-install-it)
3. [Google Cloud from zero: account, project, billing, key, limits](#3-google-cloud-from-zero)
4. [Create the `.env` file](#4-create-the-env-file)
5. [Run it, first search, scoring and funnel](#5-run-it-first-search-scoring-and-funnel)
6. [Connect WhatsApp and turn sending on](#6-connect-whatsapp-and-turn-sending-on)
7. [Where your data lives: backup and delete](#7-where-your-data-lives-backup-and-delete)
8. [Update to a new version](#8-update-to-a-new-version)
9. [Common problems](#9-common-problems)

## 1. Install what is missing

You need **Node.js 20 or newer** and **Google Chrome**. Git is optional.

1. **Node.js.** Go to <https://nodejs.org>, download the **LTS** installer for your system and run it, accepting the defaults.
2. **Check it.** Open a terminal:
   - Windows: press the Windows key, type `PowerShell`, press Enter.
   - macOS: press `Cmd + Space`, type `Terminal`, press Enter.

   Type this and press Enter:

   ```bash
   node -v
   ```

   It must print `v20.` or higher (for example `v22.11.0`). If it says the command is not found, close and reopen the terminal; if it still fails, reinstall Node.
3. **Google Chrome.** Install it from <https://www.google.com/chrome> if you do not have it. It is only used to connect WhatsApp; the system itself opens in any browser.
4. **Git (optional).** Windows: <https://git-scm.com/download/win>. macOS: typing `git --version` in Terminal offers to install the developer tools. If you skip Git, you will download a ZIP in the next section.

## 2. Download the project and install it

1. **Get the files**, either way:
   - With Git: in the terminal run
     ```bash
     git clone https://github.com/KevinMarcs/local-lead-prospector.git
     cd local-lead-prospector
     ```
   - Without Git: open <https://github.com/KevinMarcs/local-lead-prospector>, click the green **Code** button, then **Download ZIP**. Unzip it, then in the terminal go into the folder, for example `cd Downloads/local-lead-prospector-main`.
2. **Install the dependencies** (inside the project folder). The project downloads a bundled browser by default, which you do not need because it uses your own Chrome, so skip it:
   - Windows (PowerShell):
     ```powershell
     $env:PUPPETEER_SKIP_DOWNLOAD=1; npm ci
     ```
   - macOS:
     ```bash
     PUPPETEER_SKIP_DOWNLOAD=1 npm ci
     ```

   It takes a minute or two and ends with a line like `added 301 packages`. Some `npm warn` lines are normal.
3. **Optional shortcut.** Instead of typing commands later, you can double-click a launcher in the project folder. It installs the dependencies the first time and starts the system:
   - Windows: `iniciar.bat`.
   - macOS: `iniciar.command`. The first time, in Terminal run `chmod +x iniciar.command`; if macOS blocks it, right-click the file, choose **Open**, then **Open** again.

   The launchers were written for this guide but **not run by hand** on a real machine.

## 3. Google Cloud from zero

The system finds businesses through Google's **Places API (New)**. You need your own key. Google charges for usage after a free monthly allowance, so read the cost part before searching.

1. **Create or sign in to a Google account** and open the [Google Cloud Console](https://console.cloud.google.com). Accept the terms.
2. **Create a project.** Click the project selector at the top, then **New project**, give it a name (for example `lead-prospector`) and click **Create**. Make sure it is the selected project.
3. **Turn on billing.** Open **Billing** from the menu, create a billing account (it asks for a payment method) and link it to the project. Without billing, the Places API refuses requests even inside the free allowance.
4. **Turn on the Places API (New).** Menu **APIs & Services → Library**, search for **Places API (New)**, open it and click **Enable**. The older "Places API" is a different product and does not work with this tool.
5. **Create the key.** Menu **APIs & Services → Credentials → Create credentials → API key**. Copy the key and keep it private: anyone with it can spend your money.
6. **Restrict the key.** Click the key name, then:
   - **API restrictions → Restrict key**, tick only **Places API (New)**.
   - **Application restrictions:** choose **None**, or **IP addresses** and add your public IP if it is fixed (search "what is my IP"; home IPs often change, and then the key stops working, which is the price of this extra safety). Do **not** choose **Websites (HTTP referrers)**: the calls come from the local server, not from a web page, so Google would reject them.
   - Click **Save**.
7. **Set a budget alert.** Menu **Billing → Budgets & alerts → Create budget**, set a small amount and alerts at 50%, 90% and 100%. A budget only **notifies**; it does not stop spending.
8. **Lower the quota (the closest thing to a spending cap).** Menu **APIs & Services → Places API (New) → Quotas & System Limits**, and lower the requests-per-day limit for the search method to a number you are comfortable paying for. Quota names change over time: check what the page shows.

### What a search costs

Google's price table, **consulted on 2026-12-15**: <https://developers.google.com/maps/billing-and-pricing/pricing#places-pricing>.

- The tool asks Google for phone number, website and rating. Google bills a request by the highest-priced field it contains ([SKU details](https://developers.google.com/maps/billing-and-pricing/sku-details/places)), and those fields fall under **Text Search Enterprise**.
- On that date the table showed **1,000 free requests per month** for that tier and **US$35.00 per 1,000 requests** after that, at the first volume level. Prices, tiers and free allowances change: always check the page.
- One request returns up to 20 businesses (one page). The **Profundidade** setting chooses 1, 2 or 3 pages per category (*Raso*, *Médio*, *Fundo*), and the screen shows the predicted number of requests before you press **Buscar**. Rough arithmetic: 3 categories at *Médio* = 6 requests.
- The tool's own monthly counter assumes 1,000 free requests and is **only an estimate**. Your real bill is in Google Cloud under **Billing → Reports**.

## 4. Create the `.env` file

The `.env` file holds optional settings. You can skip it completely and paste the Google key in the screen instead (step 5). If you want it:

1. In the project folder, copy `.env.example` to a new file named `.env`:
   - Windows (PowerShell): `Copy-Item .env.example .env`
   - macOS: `cp .env.example .env`
2. Open `.env` in a text editor (Notepad, TextEdit in plain-text mode, VS Code) and fill only what you need. Each line is `NAME=value`, with no spaces and no quotes:

| Field | What to put |
| --- | --- |
| `GOOGLE_MAPS_API_KEY` | The key from step 3. Leave empty if you will paste it in the interface |
| `PORT` | A different port, only if `5757` is taken. Leave empty otherwise |
| `PROSPECCAO_DADOS` | A different folder for the data. Leave empty to use `dados/` |
| `CHROME_PATH` | Full path to Chrome, only if WhatsApp says it cannot find it (see step 9) |
| `OPENAI_API_KEY` | Leave empty. Only for the optional AI auto-reply |
| `META_TOKEN`, `META_PHONE_NUMBER_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_WABA_ID` | Leave empty. Only for the optional official WhatsApp Cloud API channel |

3. Save. Never share or upload this file; it is already ignored by git.

## 5. Run it, first search, scoring and funnel

1. **Start the system** in the project folder:
   ```bash
   npm start
   ```
   It prints `Local Lead Prospector rodando em http://127.0.0.1:5757`. Leave the terminal open: closing it stops the system. (The launchers from step 2 do this for you and open the browser.)
2. **Open** <http://127.0.0.1:5757> in your browser. The interface is in Brazilian Portuguese; the screen names below are the ones you will see.
3. **Save the key** (skip if it is in `.env`): **Configurações → Google Places**, paste the key, click **Salvar chave**, then **Testar conexão**. A success message means it works. Otherwise see step 9.
4. **First search:** **Buscar leads**.
   - Type the city in **Cidade** (for example `Campinas, SP`). Optionally click the map to mark an area and set **Raio**.
   - In **O que procurar**, tick one or two categories.
   - Keep **Só com telefone** and **Médio**. Check the predicted cost line.
   - Press **Buscar**, then select the results you want and press **Importar selecionados**.
5. **Scoring.** Each lead gets 0 to 100 points (`src/score.js`):

   | Signal | Points |
   | --- | --- |
   | No website | +50 |
   | Website that does not load (checked by the tool) | +50 |
   | Only a social profile or free site builder (Instagram, Facebook, Linktree, Wix and similar) | +35 |
   | Has its own website | +0 |
   | Mobile phone (reachable on WhatsApp) | +20 |
   | Landline only | +8 |
   | 30 or more reviews / 10 to 29 / 3 to 9 / 1 to 2 | +15 / +12 / +8 / +4 |
   | Rating 4.3 or more / 3.8 to 4.29 / lower | +10 / +6 / +2 |
   | Business is operational | +5 |

   Bands: **quente** (hot) 75 and up, **morno** (warm) 50 to 74, **frio** (cold) below 50.
6. **Funnel.** On **Leads**, open the stage menu on each row to move it: `novo` → `contatado` → `follow-up` → `proposta` → `negociando` → `fechado` (won) or `perdido` (lost). Use the star to favorite, **Novo lead** to add one by hand, **Exportar CSV** and **Importar CSV** to move data in and out.

## 6. Connect WhatsApp and turn sending on

**Read this before you connect anything.**

- The connection uses `whatsapp-web.js`, which is **unofficial**. WhatsApp can **ban the number** you connect. Use a number you can afford to lose, never your main one.
- You are responsible for the Google Maps Platform terms, the WhatsApp terms and your country's data-protection law (LGPD in Brazil, GDPR in the EU). Unsolicited commercial messages are regulated in many places.

Steps:

1. Go to **WhatsApp** and press **Conectar**. A QR code appears.
2. On the phone: WhatsApp → **Settings → Linked devices → Link a device** and scan the code. The session is saved in `dados/sessao/`, so you scan only once. The phone must stay online.
3. If it says Chrome was not found, see step 9.
4. Review the message in **Automação → Mensagem**. The bundled templates are generic examples with a `[seu nome]` placeholder: **rewrite them** in your own words and keep a few variations, because identical messages get numbers blocked.
5. Check **Ritmo do disparo**. Defaults: a random 40 to 60 seconds between messages, 15 per day, 09:00 to 18:00, weekdays only. The server enforces floors and caps (at least 5 seconds between messages, at most 200 per day). Raising the limits raises the ban risk.
6. The text in **Saída** is appended to every message sent by the queue (default: "Se não quiser receber mensagens, responda SAIR."). People who answer asking to stop are added to **Quem pediu para sair** automatically and never receive anything again.
7. On **Leads**, select leads and press **Adicionar à fila**.
8. **Sending is off.** It starts off every time the program opens. Only when you are ready, go to **Automação** and press **Iniciar disparo**. The same button stops it.

Sending and the WhatsApp connection were **not tested** by hand.

## 7. Where your data lives: backup and delete

- Everything is in the `dados/` folder inside the project (or the folder you set in `PROSPECCAO_DADOS`): `db.json` (leads, funnel, settings, and the Google key if you pasted it in the interface) and `sessao/` (the WhatsApp session). Anyone who gets this folder can use your WhatsApp session and key: do not share or upload it.
- **Backup:** stop the system (`Ctrl+C` in the terminal) and copy the whole `dados/` folder somewhere safe. To restore, put it back in place.
- **Delete everything:** stop the system, then delete the `dados/` folder. To also remove the program, delete the project folder. To only disconnect WhatsApp, press **Desconectar** on the WhatsApp screen first.
- Nothing is sent anywhere except to the services you turn on: Google (searches), WhatsApp (messages) and, if you enable them, OpenAI and Meta. Your browser also loads map tiles from OpenStreetMap.

## 8. Update to a new version

1. Stop the system and **back up `dados/`** (step 7).
2. With Git, inside the project folder:
   ```bash
   git pull
   ```
   then reinstall (step 2.2 command). Without Git, download the new ZIP, unzip it somewhere new, copy your old `dados/` folder and `.env` into it, and install there.
3. Start it again. Check the releases and commits on GitHub for notes before updating.

## 9. Common problems

| What you see | Cause and fix |
| --- | --- |
| `node` is not recognized / `command not found: node` | Node is not installed or the terminal was opened before installing it. Install Node (step 1) and open a new terminal |
| `npm warn EBADENGINE` or syntax errors on start | Node is older than 20. Run `node -v` and update |
| `Error: listen EADDRINUSE: address already in use 127.0.0.1:5757` | Another copy is running or another program uses the port. Close the other terminal, or set `PORT` in `.env` to another number and open that port |
| The page does not open | The terminal was closed or the server stopped. Start it again and use the exact address `http://127.0.0.1:5757` |
| `Sem a chave do Google Places a busca não roda.` | No key saved. Step 5.3 or `.env` |
| `Chave do Google Places não configurada.` | Same as above |
| `HTTP 403.` in **Testar conexão** | Billing is off or the key lacks access to Places API (New). Steps 3.3, 3.4 and 3.6 |
| `A Places API (New) não está ativa no projeto.` | Enable it (step 3.4) |
| `A chave não existe ou foi apagada.` | The key was copied wrong or deleted. Copy it again from Credentials |
| `A chave existe mas tem restrição que bloqueia esta chamada.` | Application restriction is HTTP referrer, or the IP changed. Use **None** or update the IP (step 3.6) |
| `O faturamento do projeto não está ativo.` | Turn on billing (step 3.3) |
| `Google Places respondeu 429` | Too many requests or a quota you lowered. Wait, or raise the quota |
| `Google Chrome não encontrado. Instale o Chrome ou aponte a variável CHROME_PATH no .env.` | Install Chrome. If it is installed in a non-standard place, set `CHROME_PATH` in `.env` to its full path, for example `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` on macOS or `C:\Program Files\Google\Chrome\Application\chrome.exe` on Windows |
| `WhatsApp não está conectado.` | Connect on the **WhatsApp** screen first |
| QR code never appears or expires | Press **Desconectar**, then **Conectar** again. Delete `dados/sessao/` if it keeps failing |
| Nothing is sent | Sending is off until you press **Iniciar disparo**. Also check the time window, the weekdays-only option, the daily cap, that WhatsApp shows connected, and that the lead is not in the opt-out list |
| macOS says the `.command` file cannot be opened | `chmod +x iniciar.command`, then right-click → Open |
| You want to start from zero | Stop the system, delete `dados/` |

Still stuck? Open an issue on GitHub with the steps you followed and the text of the error. Never paste your API key, your `.env` or real people's data.
