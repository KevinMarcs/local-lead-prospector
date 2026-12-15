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

[English](README.md) · **Português** · [Español](README.es.md)

Ferramenta local que encontra empresas no Google Places, pontua cada uma pela maturidade digital (quem não tem site sobe na lista), guarda o seu funil de vendas e pode enviar a primeira mensagem por WhatsApp. Roda no seu computador em `http://127.0.0.1:5757`, e os dados que coleta ficam na sua máquina (exceto o que passa pelos serviços que você ligar).

<p align="center"><img alt="Tela de leads com dados fictícios de exemplo" src="docs/screenshot.png" width="900"></p>

> A interface está em português do Brasil. Os modelos de mensagem, a lista de categorias e o tratamento de telefones foram escritos para o Brasil.

## Guia completo

**[Guia passo a passo (português)](docs/pt-BR/GUIDE.md)**: instalar Node e Chrome, baixar o projeto, conta, projeto, faturamento, chave e limites de gasto no Google Cloud, `.env`, primeira busca, pontuação, WhatsApp, cópia e exclusão dos dados, atualização e problemas comuns com as mensagens de erro exatas. Não exige saber programar e cobre Windows e macOS.

## Início rápido

Exige Node.js 20 ou mais novo e, para o WhatsApp, Google Chrome.

```bash
git clone https://github.com/KevinMarcs/local-lead-prospector.git
cd local-lead-prospector
npm ci
npm start
```

Depois abra <http://127.0.0.1:5757> e cadastre a chave da Places API (New) em **Configurações**. Quem não programa: dê dois cliques em `iniciar.bat` (Windows) ou `iniciar.command` (macOS); o guia explica como.

## Windows, macOS e Linux

Um [workflow do GitHub Actions](.github/workflows/ci.yml) roda `npm ci`, `npm test` e sobe o servidor com banco vazio no Windows, no macOS e no Linux. Essa execução automática é a **única** verificação no macOS: não foi rodado à mão num Mac de verdade, e a conexão do WhatsApp no macOS e no Linux **não foi testada**.

## Uso responsável

- O acesso ao WhatsApp usa o `whatsapp-web.js`, **não oficial**. O WhatsApp pode **banir o número** conectado. Use um número que você possa perder.
- O envio automático nasce **desligado e começa desligado toda vez que o programa abre**. Só roda depois que você aperta **Iniciar disparo**. Os limites de ritmo (intervalo aleatório, teto diário, janela de horário, lista de descadastro) continuam valendo.
- **Você** responde pelos termos do Google Maps Platform, pelos termos do WhatsApp e pela lei de proteção de dados do seu país (LGPD no Brasil).
- Os dados coletados ficam na pasta local `dados/` (ignorada pelo git). Os serviços opcionais (atendente de IA da OpenAI, Cloud API da Meta) vêm desligados e enviam dados a esses provedores quando ativados.

## Licença

MIT, veja [LICENSE](LICENSE). Contribuições: [CONTRIBUTING.md](CONTRIBUTING.md). Sem vínculo com o Google nem com o WhatsApp.
