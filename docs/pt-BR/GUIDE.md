# Local Lead Prospector: guia passo a passo

[English](../en/GUIDE.md) · **Português** · [Español](../es/GUIDE.md) · [Voltar ao README](../../README.pt-BR.md)

Este guia leva você de "nada instalado" até o sistema funcionando, no **Windows** ou no **macOS**, sem precisar saber programar. Siga os passos numerados na ordem.

**O que foi e o que não foi testado.** A instalação, o `npm test` e a subida do servidor com banco vazio são conferidos automaticamente no Windows, no macOS e no Linux pelo [workflow do GitHub Actions](../../.github/workflows/ci.yml) do projeto. O resto foi conferido no código e na documentação oficial do Google, **sem execução manual**:

- uma busca real no Google Places (precisa da sua chave e do faturamento): **não testada**;
- conectar o WhatsApp e enviar uma mensagem: **não testado**;
- os passos do macOS não foram executados num Mac de verdade, só no runner automático de macOS.

Onde um passo depende de um site cujas telas mudam (Google Cloud), o nome dos botões pode ser um pouco diferente do que você vê.

## Índice

1. [Instalar o que falta](#1-instalar-o-que-falta)
2. [Baixar o projeto e instalar](#2-baixar-o-projeto-e-instalar)
3. [Google Cloud do zero: conta, projeto, faturamento, chave, limites](#3-google-cloud-do-zero)
4. [Criar o arquivo `.env`](#4-criar-o-arquivo-env)
5. [Rodar, primeira busca, pontuação e funil](#5-rodar-primeira-busca-pontuação-e-funil)
6. [Conectar o WhatsApp e ligar o envio](#6-conectar-o-whatsapp-e-ligar-o-envio)
7. [Onde ficam os dados: cópia e exclusão](#7-onde-ficam-os-dados-cópia-e-exclusão)
8. [Atualizar para uma versão nova](#8-atualizar-para-uma-versão-nova)
9. [Problemas comuns](#9-problemas-comuns)

## 1. Instalar o que falta

Você precisa do **Node.js 20 ou mais novo** e do **Google Chrome**. O Git é opcional.

1. **Node.js.** Acesse <https://nodejs.org>, baixe o instalador **LTS** do seu sistema e execute, aceitando as opções padrão.
2. **Confira.** Abra um terminal:
   - Windows: aperte a tecla Windows, digite `PowerShell` e tecle Enter.
   - macOS: aperte `Cmd + Espaço`, digite `Terminal` e tecle Enter.

   Digite e tecle Enter:

   ```bash
   node -v
   ```

   Deve aparecer `v20.` ou mais (por exemplo `v22.11.0`). Se disser que o comando não foi encontrado, feche e abra o terminal de novo; se continuar, reinstale o Node.
3. **Google Chrome.** Instale em <https://www.google.com/chrome> se ainda não tiver. Ele só é usado para conectar o WhatsApp; o sistema em si abre em qualquer navegador.
4. **Git (opcional).** Windows: <https://git-scm.com/download/win>. macOS: digitar `git --version` no Terminal oferece instalar as ferramentas de desenvolvimento. Sem Git, você baixa um ZIP na próxima seção.

## 2. Baixar o projeto e instalar

1. **Pegue os arquivos**, de um destes jeitos:
   - Com Git: no terminal, rode
     ```bash
     git clone https://github.com/KevinMarcs/local-lead-prospector.git
     cd local-lead-prospector
     ```
   - Sem Git: abra <https://github.com/KevinMarcs/local-lead-prospector>, clique no botão verde **Code** e em **Download ZIP**. Descompacte, depois entre na pasta pelo terminal, por exemplo `cd Downloads/local-lead-prospector-main`.
2. **Instale as dependências** (dentro da pasta do projeto). Por padrão o projeto baixa um navegador embutido que você não precisa, porque o sistema usa o seu Chrome, então pule esse download:
   - Windows (PowerShell):
     ```powershell
     $env:PUPPETEER_SKIP_DOWNLOAD=1; npm ci
     ```
   - macOS:
     ```bash
     PUPPETEER_SKIP_DOWNLOAD=1 npm ci
     ```

   Leva um ou dois minutos e termina com uma linha como `added 301 packages`. Algumas linhas `npm warn` são normais.
3. **Atalho opcional.** Em vez de digitar comandos depois, dê dois cliques num iniciador na pasta do projeto. Ele instala as dependências na primeira vez e liga o sistema:
   - Windows: `iniciar.bat`.
   - macOS: `iniciar.command`. Na primeira vez, no Terminal, rode `chmod +x iniciar.command`; se o macOS bloquear, clique com o botão direito no arquivo, escolha **Abrir** e **Abrir** de novo.

   Os iniciadores foram escritos para este guia, mas **não foram executados à mão** numa máquina de verdade.

## 3. Google Cloud do zero

O sistema encontra empresas pela **Places API (New)** do Google. Você precisa da sua própria chave. O Google cobra pelo uso depois de uma franquia gratuita mensal, então leia a parte de custo antes de buscar.

1. **Crie ou entre numa conta Google** e abra o [Google Cloud Console](https://console.cloud.google.com). Aceite os termos.
2. **Crie um projeto.** Clique no seletor de projeto no topo, depois em **Novo projeto**, dê um nome (por exemplo `lead-prospector`) e clique em **Criar**. Confirme que ele é o projeto selecionado.
3. **Ative o faturamento.** No menu, abra **Faturamento**, crie uma conta de faturamento (pede uma forma de pagamento) e vincule ao projeto. Sem faturamento a Places API recusa as chamadas, mesmo dentro da franquia gratuita.
4. **Ative a Places API (New).** Menu **APIs e serviços → Biblioteca**, procure **Places API (New)**, abra e clique em **Ativar**. A "Places API" antiga é outro produto e não funciona com esta ferramenta.
5. **Crie a chave.** Menu **APIs e serviços → Credenciais → Criar credenciais → Chave de API**. Copie a chave e mantenha em segredo: quem a tiver pode gastar o seu dinheiro.
6. **Restrinja a chave.** Clique no nome da chave e então:
   - **Restrições de API → Restringir chave**, marque somente **Places API (New)**.
   - **Restrições de aplicativo:** escolha **Nenhuma**, ou **Endereços IP** e adicione o seu IP público se ele for fixo (pesquise "qual é o meu IP"; IP residencial costuma mudar, e aí a chave para de funcionar, que é o preço dessa segurança extra). **Não** escolha **Sites (referenciadores HTTP)**: as chamadas saem do servidor local, não de uma página web, e o Google as recusaria.
   - Clique em **Salvar**.
7. **Crie um alerta de orçamento.** Menu **Faturamento → Orçamentos e alertas → Criar orçamento**, defina um valor baixo e alertas em 50%, 90% e 100%. O orçamento só **avisa**; ele não interrompe o gasto.
8. **Reduza a cota (o mais próximo de um teto de gasto).** Menu **APIs e serviços → Places API (New) → Cotas e limites do sistema** e reduza o limite de requisições por dia do método de busca para um número que você aceite pagar. Os nomes das cotas mudam com o tempo: confira o que a página mostra.

### Quanto custa uma busca

Tabela de preços do Google, **consultada em 15/12/2026**: <https://developers.google.com/maps/billing-and-pricing/pricing#places-pricing>.

- A ferramenta pede ao Google telefone, site e nota. O Google cobra a requisição pelo campo de maior preço que ela contém ([detalhes dos SKUs](https://developers.google.com/maps/billing-and-pricing/sku-details/places)), e esses campos entram em **Text Search Enterprise**.
- Nessa data a tabela mostrava **1.000 requisições gratuitas por mês** nessa faixa e **US$ 35,00 por 1.000 requisições** depois, no primeiro nível de volume. Preços, faixas e franquias mudam: confira sempre a página.
- Uma requisição devolve até 20 empresas (uma página). A opção **Profundidade** escolhe 1, 2 ou 3 páginas por categoria (*Raso*, *Médio*, *Fundo*), e a tela mostra a previsão de requisições antes de você apertar **Buscar**. Conta de cabeça: 3 categorias em *Médio* = 6 requisições.
- O contador mensal da própria ferramenta supõe 1.000 requisições gratuitas e é **só uma estimativa**. A cobrança real está no Google Cloud, em **Faturamento → Relatórios**.

## 4. Criar o arquivo `.env`

O arquivo `.env` guarda configurações opcionais. Você pode pular e colar a chave do Google na tela (passo 5). Se quiser usá-lo:

1. Na pasta do projeto, copie `.env.example` para um arquivo novo chamado `.env`:
   - Windows (PowerShell): `Copy-Item .env.example .env`
   - macOS: `cp .env.example .env`
2. Abra o `.env` num editor de texto (Bloco de Notas, TextEdit em modo texto simples, VS Code) e preencha só o que precisar. Cada linha é `NOME=valor`, sem espaços e sem aspas:

| Campo | O que colocar |
| --- | --- |
| `GOOGLE_MAPS_API_KEY` | A chave do passo 3. Deixe vazio se for colar na interface |
| `PORT` | Outra porta, só se a `5757` estiver ocupada. Vazio caso contrário |
| `PROSPECCAO_DADOS` | Outra pasta para os dados. Vazio usa `dados/` |
| `CHROME_PATH` | Caminho completo do Chrome, só se o WhatsApp disser que não o encontra (passo 9) |
| `OPENAI_API_KEY` | Deixe vazio. Só para o atendente de IA opcional |
| `META_TOKEN`, `META_PHONE_NUMBER_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_WABA_ID` | Deixe vazio. Só para o canal opcional da Cloud API oficial do WhatsApp |

3. Salve. Nunca compartilhe nem envie este arquivo; o git já o ignora.

## 5. Rodar, primeira busca, pontuação e funil

1. **Ligue o sistema** na pasta do projeto:
   ```bash
   npm start
   ```
   Ele imprime `Local Lead Prospector rodando em http://127.0.0.1:5757`. Deixe o terminal aberto: fechá-lo desliga o sistema. (Os iniciadores do passo 2 fazem isso por você e abrem o navegador.)
2. **Abra** <http://127.0.0.1:5757> no navegador. A interface está em português do Brasil.
3. **Salve a chave** (pule se ela está no `.env`): **Configurações → Google Places**, cole a chave, clique em **Salvar chave** e depois em **Testar conexão**. Uma mensagem de sucesso significa que funciona. Se não, veja o passo 9.
4. **Primeira busca:** **Buscar leads**.
   - Digite a cidade em **Cidade** (por exemplo `Campinas, SP`). Se quiser, clique no mapa para marcar uma área e ajuste o **Raio**.
   - Em **O que procurar**, marque uma ou duas categorias.
   - Mantenha **Só com telefone** e **Médio**. Confira a linha de custo previsto.
   - Aperte **Buscar**, selecione os resultados que quer e aperte **Importar selecionados**.
5. **Pontuação.** Cada lead recebe de 0 a 100 pontos (`src/score.js`):

   | Sinal | Pontos |
   | --- | --- |
   | Sem site | +50 |
   | Site que não abre (conferido pela ferramenta) | +50 |
   | Só rede social ou construtor gratuito (Instagram, Facebook, Linktree, Wix e similares) | +35 |
   | Tem site próprio | +0 |
   | Celular (dá para chamar no WhatsApp) | +20 |
   | Só telefone fixo | +8 |
   | 30 ou mais avaliações / 10 a 29 / 3 a 9 / 1 a 2 | +15 / +12 / +8 / +4 |
   | Nota 4,3 ou mais / 3,8 a 4,29 / menor | +10 / +6 / +2 |
   | Estabelecimento em operação | +5 |

   Faixas: **quente** 75 ou mais, **morno** de 50 a 74, **frio** abaixo de 50.
6. **Funil.** Em **Leads**, use o menu de estágio de cada linha para movê-lo: `novo` → `contatado` → `follow-up` → `proposta` → `negociando` → `fechado` (ganho) ou `perdido`. Use a estrela para favoritar, **Novo lead** para cadastrar à mão, **Exportar CSV** e **Importar CSV** para levar dados para dentro e para fora.

## 6. Conectar o WhatsApp e ligar o envio

**Leia isto antes de conectar qualquer coisa.**

- A conexão usa o `whatsapp-web.js`, que **não é oficial**. O WhatsApp pode **banir o número** conectado. Use um número que você possa perder, nunca o seu principal.
- Você responde pelos termos do Google Maps Platform, pelos termos do WhatsApp e pela lei de proteção de dados do seu país (LGPD no Brasil). Mensagem comercial não solicitada é regulada em muitos lugares.

Passos:

1. Vá em **WhatsApp** e aperte **Conectar**. Aparece um QR code.
2. No celular: WhatsApp → **Configurações → Dispositivos conectados → Conectar um dispositivo** e leia o código. A sessão fica salva em `dados/sessao/`, então a leitura é uma só. O celular precisa ficar com internet.
3. Se disser que o Chrome não foi encontrado, veja o passo 9.
4. Revise o texto em **Automação → Mensagem**. Os modelos que vêm no projeto são exemplos genéricos com `[seu nome]`: **reescreva-os** com as suas palavras e mantenha algumas variações, porque mensagens idênticas bloqueiam números.
5. Confira o **Ritmo do disparo**. Padrões: de 40 a 60 segundos aleatórios entre mensagens, 15 por dia, das 09:00 às 18:00, só dias úteis. O servidor impõe pisos e tetos (no mínimo 5 segundos entre mensagens, no máximo 200 por dia). Aumentar os limites aumenta o risco de banimento.
6. O texto de **Saída** é colado no fim de toda mensagem enviada pela fila (padrão: "Se não quiser receber mensagens, responda SAIR."). Quem responde pedindo para parar entra sozinho em **Quem pediu para sair** e nunca mais recebe nada.
7. Em **Leads**, selecione leads e aperte **Adicionar à fila**.
8. **O envio vem desligado.** Ele começa desligado toda vez que o programa abre. Só quando estiver pronto, vá em **Automação** e aperte **Iniciar disparo**. O mesmo botão para o envio.

O envio e a conexão com o WhatsApp **não foram testados** à mão.

## 7. Onde ficam os dados: cópia e exclusão

- Tudo fica na pasta `dados/` dentro do projeto (ou na pasta definida em `PROSPECCAO_DADOS`): `db.json` (leads, funil, configurações e a chave do Google, se você a colou na interface) e `sessao/` (a sessão do WhatsApp). Quem obtiver esta pasta pode usar sua sessão do WhatsApp e sua chave: não compartilhe nem envie para a internet.
- **Cópia de segurança:** pare o sistema (`Ctrl+C` no terminal) e copie a pasta `dados/` inteira para um lugar seguro. Para restaurar, coloque-a de volta.
- **Apagar tudo:** pare o sistema e apague a pasta `dados/`. Para remover também o programa, apague a pasta do projeto. Para só desconectar o WhatsApp, aperte **Desconectar** na tela WhatsApp antes.
- Nada é enviado para fora, exceto aos serviços que você ligar: Google (buscas), WhatsApp (mensagens) e, se ativar, OpenAI e Meta. Seu navegador também carrega os blocos do mapa do OpenStreetMap.

## 8. Atualizar para uma versão nova

1. Pare o sistema e **faça cópia da pasta `dados/`** (passo 7).
2. Com Git, dentro da pasta do projeto:
   ```bash
   git pull
   ```
   e reinstale (comando do passo 2.2). Sem Git, baixe o ZIP novo, descompacte em outro lugar, copie para ele a sua pasta `dados/` antiga e o `.env`, e instale lá.
3. Ligue de novo. Veja as versões e os commits no GitHub para notas antes de atualizar.

## 9. Problemas comuns

| O que aparece | Causa e solução |
| --- | --- |
| `node` não é reconhecido / `command not found: node` | O Node não está instalado ou o terminal foi aberto antes da instalação. Instale o Node (passo 1) e abra um terminal novo |
| `npm warn EBADENGINE` ou erros de sintaxe ao ligar | O Node é anterior ao 20. Rode `node -v` e atualize |
| `Error: listen EADDRINUSE: address already in use 127.0.0.1:5757` | Outra cópia está rodando ou outro programa usa a porta. Feche o outro terminal, ou defina `PORT` no `.env` com outro número e abra essa porta |
| A página não abre | O terminal foi fechado ou o servidor parou. Ligue de novo e use exatamente `http://127.0.0.1:5757` |
| `Sem a chave do Google Places a busca não roda.` | Nenhuma chave salva. Passo 5.3 ou `.env` |
| `Chave do Google Places não configurada.` | O mesmo que acima |
| `HTTP 403.` em **Testar conexão** | Faturamento desligado ou a chave sem acesso à Places API (New). Passos 3.3, 3.4 e 3.6 |
| `A Places API (New) não está ativa no projeto.` | Ative-a (passo 3.4) |
| `A chave não existe ou foi apagada.` | A chave foi copiada errada ou apagada. Copie de novo em Credenciais |
| `A chave existe mas tem restrição que bloqueia esta chamada.` | A restrição de aplicativo é referenciador HTTP, ou o IP mudou. Use **Nenhuma** ou atualize o IP (passo 3.6) |
| `O faturamento do projeto não está ativo.` | Ative o faturamento (passo 3.3) |
| `Google Places respondeu 429` | Requisições demais ou uma cota que você reduziu. Espere, ou aumente a cota |
| `Google Chrome não encontrado. Instale o Chrome ou aponte a variável CHROME_PATH no .env.` | Instale o Chrome. Se ele está num lugar fora do padrão, defina `CHROME_PATH` no `.env` com o caminho completo, por exemplo `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` no macOS ou `C:\Program Files\Google\Chrome\Application\chrome.exe` no Windows |
| `WhatsApp não está conectado.` | Conecte primeiro na tela **WhatsApp** |
| O QR code não aparece ou expira | Aperte **Desconectar** e depois **Conectar** de novo. Apague `dados/sessao/` se continuar falhando |
| Nada é enviado | O envio fica desligado até apertar **Iniciar disparo**. Confira também a janela de horário, a opção de só dias úteis, o teto diário, se o WhatsApp aparece conectado e se o lead não está na lista de quem pediu para sair |
| O macOS diz que não consegue abrir o `.command` | `chmod +x iniciar.command` e depois botão direito → Abrir |
| Quer recomeçar do zero | Pare o sistema e apague `dados/` |

Ainda travado? Abra uma issue no GitHub com os passos que seguiu e o texto do erro. Nunca cole sua chave de API, seu `.env` ou dados de pessoas reais.
