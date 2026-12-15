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

[English](README.md) · **Português** · [Español](README.es.md)

Ferramenta local que encontra empresas do seu bairro ou cidade no Google Places, pontua cada uma pela maturidade digital (quem não tem site sobe na lista), guarda o seu funil de vendas e pode enviar a primeira mensagem por WhatsApp. Roda no seu computador em `http://127.0.0.1:5757` e os dados que ela coleta ficam na sua máquina (exceto o que passa pelos serviços que você ligar, listados abaixo).

<p align="center"><img alt="Tela de leads do Local Lead Prospector com dados fictícios de exemplo" src="docs/screenshot.png" width="900"></p>

> A interface está em português do Brasil. Os modelos de mensagem, a lista de categorias e o tratamento de telefones foram escritos para o Brasil.

## Uso responsável (leia antes de tudo)

- O acesso ao WhatsApp usa a biblioteca [`whatsapp-web.js`](https://www.npmjs.com/package/whatsapp-web.js), que **não é oficial**. O WhatsApp pode **banir o número** conectado. Use um número que você possa perder.
- O envio automático nasce **desligado e começa desligado toda vez que o programa abre**, mesmo que você o tenha deixado ligado da última vez. Nada é enviado até você apertar **Iniciar disparo** na tela Automação.
- Os limites de ritmo continuam valendo: intervalo aleatório entre mensagens (40 a 60 s por padrão), teto diário (15 por padrão), janela de horário comercial (09h às 18h, só dias úteis por padrão) e lista de descadastro. Quem responde pedindo para parar entra sozinho na lista. O servidor impõe pisos e tetos (no mínimo 5 segundos entre mensagens, no máximo 200 por dia). Toda mensagem enviada pela fila sai com uma linha de saída no fim ("Se não quiser receber mensagens, responda SAIR." por padrão; editável em *Saída*, na Automação). Aumentar os limites aumenta o risco de banimento.
- **Você** responde pelos [termos do Google Maps Platform](https://cloud.google.com/maps-platform/terms), pelos [termos de uso do WhatsApp](https://www.whatsapp.com/legal/terms-of-service) e pela lei de proteção de dados do seu país (no Brasil, a LGPD). Abordagem fria é regulada em muitos lugares.
- O atendente de IA opcional digita com atraso humano, mas responde com honestidade quando perguntam se é um robô (veja `atendente/constituicao.md`). Decida por conta própria se vai avisar da automação logo de início; pode ser exigência legal onde você mora.
- Os dados coletados ficam no seu computador, na pasta `dados/` (ignorada pelo git). Os únicos serviços externos com que a ferramenta fala são os que você liga: Google Places (buscas), WhatsApp Web (mensagens) e, opcionalmente, a OpenAI (atendente de IA) e a Cloud API da Meta. O seu navegador também baixa os blocos do mapa do OpenStreetMap, que enxerga o seu IP.

## O que ela faz

- **Busca** (*Buscar leads*): marque uma região no mapa e as categorias; a ferramenta consulta o Google Places (Text Search) e importa os resultados.
- **Pontuação**: cada lead recebe de 0 a 100 pontos (veja [Como funciona a pontuação](#como-funciona-a-pontuação)). Os leads quentes são os que mais provavelmente precisam de um site.
- **Funil** (*Leads*): estágios de `novo` a `fechado` ou `perdido`, anotações, favoritos, cadastro manual, importação e exportação de CSV.
- **Abordagem** (*Automação* e *WhatsApp*): modelos de mensagem com variáveis e variações, fila de envio com ritmo, agendamentos e tela de conversas.
- **Descadastro**: lista de quem não quer ser contatado, alimentada automaticamente.
- **Atendente de IA opcional** (*Atendente*): desligado por padrão e, quando ligado, envia o texto da conversa (com telefones e e-mails mascarados) para a OpenAI; exige a sua própria `OPENAI_API_KEY`, e antes de ligar você deve reescrever `atendente/constituicao.md` e `atendente/estilo.md` para o seu negócio.

## Requisitos

- [Node.js](https://nodejs.org) 20 ou mais novo.
- Um projeto no Google Cloud com faturamento ativo e a **Places API (New)** ligada (veja abaixo).
- Google Chrome instalado, **só se for usar o WhatsApp**. A ferramenta procura o Chrome nos locais comuns de instalação; defina `CHROME_PATH` no `.env` se o seu estiver em outro lugar.

## Instalação

```bash
git clone https://github.com/KevinMarcs/local-lead-prospector.git
cd local-lead-prospector
npm ci
```

O `whatsapp-web.js` depende do Puppeteer, que baixa um Chromium próprio na instalação. Para pular esse download e usar o Chrome já instalado, defina `PUPPETEER_SKIP_DOWNLOAD=1` antes do `npm ci` (no PowerShell: `$env:PUPPETEER_SKIP_DOWNLOAD=1; npm ci`).

Opcional: copie `.env.example` para `.env` e preencha só o que precisar. As variáveis são lidas na inicialização.

| Variável | Para que serve |
| --- | --- |
| `GOOGLE_MAPS_API_KEY` | Chave da Places API (alternativa a colar na interface) |
| `PORT` | Porta do servidor (padrão `5757`) |
| `PROSPECCAO_DADOS` | Pasta do banco e da sessão do WhatsApp (padrão `./dados`) |
| `CHROME_PATH` | Caminho do Chrome, se não for achado sozinho |
| `OPENAI_API_KEY` | Só para o atendente de IA opcional |
| `META_*` | Só para o canal opcional da Cloud API do WhatsApp |

Nunca versione o `.env`; ele já está no `.gitignore`.

## Como criar a chave da Places API

1. No [Google Cloud Console](https://console.cloud.google.com), crie ou escolha um projeto e **ative o faturamento**. Sem faturamento a Places API recusa as chamadas, mesmo dentro da cota gratuita.
2. Vá em **APIs e serviços → Biblioteca**, procure **Places API (New)** e ative. (A "Places API" antiga é outro produto e não funciona aqui.)
3. Vá em **APIs e serviços → Credenciais → Criar credenciais → Chave de API**.
4. Restrinja a chave. Abra-a e configure:
   - **Restrições de API** → *Restringir chave* → marque somente **Places API (New)**.
   - **Restrições de aplicativo** → *Nenhuma*, ou *Endereços IP* se a sua conexão tiver IP fixo. **Não** use *Sites (referenciadores HTTP)*: as chamadas saem do servidor local, não de uma página no navegador, e o Google as recusaria.
5. Crie um **alerta de orçamento** (Faturamento → Orçamentos e alertas) para notar qualquer consumo inesperado.
6. Abra a ferramenta, vá em **Configurações → Google Places**, cole a chave, clique em **Salvar chave** e depois em **Testar conexão**. A chave fica em `dados/db.json`, na sua máquina (ou é lida de `GOOGLE_MAPS_API_KEY`). Ela nunca chega à página no navegador: as buscas passam pelo servidor local.

Se o teste falhar, a mensagem diz qual é o problema: API não ativada, chave inválida, restrição bloqueando a chamada ou faturamento desligado.

### Quanto custa uma busca

Cada página de até 20 resultados é uma requisição de Text Search. A ferramenta pede campos de contato (telefone, site, nota), o que pode colocar cada requisição numa faixa de preço do Google mais cara que a de uma busca básica. A opção **Profundidade** define quantas páginas por categoria: *Raso* = 1, *Médio* = 2, *Fundo* = 3 (o Google devolve no máximo 3), e a tela mostra a previsão de requisições antes de buscar. A ferramenta mantém um contador mensal local, supondo uma franquia gratuita de 1.000 requisições (editável no banco como `limiteMensal`), mas **os preços e franquias do Google mudam e o contador é só uma estimativa**: consulte a [tabela de preços atual](https://developers.google.com/maps/billing-and-pricing/pricing) e o seu relatório de faturamento.

## Como rodar

```bash
npm start
```

Abra <http://127.0.0.1:5757>. O servidor escuta só em `127.0.0.1`, então outras máquinas da sua rede não o alcançam. Pare com `Ctrl+C`. Defina `ABRIR_NAVEGADOR=1` para ele abrir o navegador sozinho.

### Fluxo típico

1. **Configurações**: salve e teste a chave do Google.
2. **Buscar leads**: digite a cidade, marque uma região no mapa se quiser, escolha as categorias, mantenha *Só com telefone*, aperte **Buscar** e importe os resultados que interessam.
3. **Leads**: confira a pontuação e os motivos, favorite os bons, anote e mova pelos estágios.
4. **Automação**: revise os modelos de mensagem (os que vêm no projeto são exemplos genéricos com `[seu nome]`: reescreva-os), confira o ritmo e coloque leads na fila.
5. **WhatsApp**: aperte **Conectar** e leia o QR code com o número que você aceita arriscar (a sessão fica em `dados/sessao/`, então a leitura é uma vez só).
6. De volta à **Automação**, aperte **Iniciar disparo** só quando estiver pronto. O mesmo botão para o envio a qualquer momento.

## Como funciona a pontuação

Máximo de 100 pontos (`src/score.js`):

| Sinal | Pontos |
| --- | --- |
| Sem site | +50 |
| Site que não abre (conferido pela ferramenta) | +50 |
| Só rede social ou construtor gratuito (Instagram, Facebook, Linktree, Wix etc.) | +35 |
| Tem site próprio | +0 |
| Celular (dá para chamar no WhatsApp) | +20 |
| Só telefone fixo | +8 |
| 30 ou mais avaliações / 10 a 29 / 3 a 9 / 1 a 2 | +15 / +12 / +8 / +4 |
| Nota 4,3 ou mais / 3,8 a 4,29 / abaixo | +10 / +6 / +2 |
| Estabelecimento em operação | +5 |

Faixas: **quente** 75 ou mais, **morno** de 50 a 74, **frio** abaixo de 50.

## Problemas comuns

- **"Sem a chave do Google Places"**: salve uma chave em Configurações ou defina `GOOGLE_MAPS_API_KEY`.
- **Teste de conexão falha com HTTP 403 / faturamento**: ative o faturamento do projeto e confirme que a Places API (New) está ligada.
- **Erro de restrição**: a chave está restrita por referenciador HTTP ou a outras APIs; veja o passo 4 acima.
- **WhatsApp não conecta / Chrome não encontrado**: instale o Chrome ou defina `CHROME_PATH`. Se usou `PUPPETEER_SKIP_DOWNLOAD=1`, o Chrome instalado é obrigatório.
- **Nada é enviado**: o envio fica desligado até apertar *Iniciar disparo*; confira também a janela de horário, a opção de só dias úteis, o teto diário e se o WhatsApp aparece como conectado.
- **Porta em uso**: defina `PORT` no `.env`.
- **Recomeçar do zero**: pare o servidor e apague a pasta `dados/` (isso apaga seus leads e a sessão do WhatsApp).

## Desenvolvimento

```bash
npm test      # roda os autotestes (sem rede, sem WhatsApp)
```

O servidor só responde a requisições endereçadas a `127.0.0.1`/`localhost`; expor a porta por um túnel (ngrok, Cloudflare etc.) não abre o painel, só o caminho do webhook opcional da Meta.

Não há etapa de build. O código é Node.js puro (módulos ES) e arquivos estáticos de front-end em `public/`.

## Licença

MIT, veja [LICENSE](LICENSE). Este projeto não tem vínculo com o Google nem com o WhatsApp.
