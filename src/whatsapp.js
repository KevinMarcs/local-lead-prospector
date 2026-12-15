// Conexão com o WhatsApp (a tela "WhatsApp" do sistema).
//
// Roda em cima do WhatsApp Web dentro de um Chrome headless local. A sessão
// fica gravada em dados/sessao/, então o QR code só é lido uma vez.

import fs from 'node:fs';
import path from 'node:path';
import qrcode from 'qrcode';
import pkg from 'whatsapp-web.js';
import { PASTA_DADOS, db, registrarMensagem, salvar } from './store.js';
import { normalizarTelefone } from './phone.js';
import * as atendente from './atendente.js';

const { Client, LocalAuth } = pkg;

// Locais padrão do Chrome/Chromium no Windows, macOS e Linux. `CHROME_PATH`
// vem primeiro e é a saída manual para qualquer instalação fora do padrão.
const CAMINHOS_CHROME = [
  process.env.CHROME_PATH,
  // Windows
  process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
  process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Google/Chrome/Application/chrome.exe'),
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  // macOS (instalação para todos os usuários e para o usuário atual)
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  process.env.HOME && path.join(process.env.HOME, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  // Linux
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
].filter(Boolean);

function acharChrome() {
  return CAMINHOS_CHROME.find((c) => {
    try {
      return fs.existsSync(c);
    } catch {
      return false;
    }
  });
}

// Palavras que valem como pedido de descadastro. Chegou uma dessas, o número
// sai da fila e nunca mais recebe disparo. Isso não é opcional: é o mínimo
// exigido pela LGPD em abordagem fria.
// Todas em minúscula e SEM acento: o texto recebido é normalizado antes da
// comparação, então "não quero" chega como "nao quero".
//
// A lista cobre dois tipos de resposta. O primeiro é o pedido educado. O
// segundo é a reação irritada — e essa importa mais, porque quem responde com
// raiva e continua recebendo não responde de novo: denuncia. Denúncia é o que
// derruba número, então tom agressivo vale como descadastro imediato.
const PALAVRAS_OPTOUT = [
  // Pedido direto
  'sair', 'pare', 'parar', 'para de', 'remover', 'remova', 'remove',
  'descadastrar', 'descadastre', 'descadastra', 'cancelar', 'cancele',
  'exclua', 'me exclui', 'me exclua', 'tira meu', 'tire meu', 'me tira',
  'me tire', 'me remova', 'me remove',

  // Recusa
  'nao quero', 'nao tenho interesse', 'sem interesse', 'nao me interessa',
  'nao interessa', 'nao preciso', 'nao obrigado', 'nao obrigada',

  // Pedido para não mandar mais
  'nao manda', 'nao mande', 'nao mandem', 'nao envie', 'nao envia',
  'nao me manda', 'nao me mande', 'nao me envie', 'nao insista',
  'nao perturbe', 'me deixa em paz', 'me deixe em paz', 'para com isso',

  // Reação hostil e ameaça — vale como saída na hora
  'spam', 'golpe', 'golpista', 'denuncio', 'vou denunciar', 'denunciar',
  'vou bloquear', 'bloqueado', 'procon', 'processo', 'advogado',
  'vai tomar', 'vai se', 'va se', 'foda-se', 'fodase', 'vtnc',
  'otario', 'idiota', 'palhaco', 'ladrao', 'safado', 'sem vergonha',
];

const estado = {
  status: 'desconectado', // desconectado | iniciando | qr | conectado | erro
  qr: null,
  numero: null,
  erro: null,
};

let cliente = null;

/** Só para o selftest: troca o cliente do WhatsApp por um objeto falso. */
export function usarClienteFalso(falso) {
  cliente = falso || null;
}

export function situacao() {
  return { ...estado, chrome: acharChrome() || null };
}

/**
 * Reconhece pedido de descadastro numa resposta recebida.
 *
 * Casa por igualdade ou por início de frase, nunca por "contém". A diferença
 * importa: "vou sair agora" e "pode parar de chover" são conversa normal, e
 * descadastrar um lead morno por engano custa mais do que deixar passar um
 * pedido — o número pode ser adicionado à mão em Configurações.
 */
export function ehOptOut(texto) {
  const limpo = String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  // O que vem depois da palavra tem que ser fim de frase ou pontuação, nunca
  // outra letra. Assim "SAIR, obrigado" e "SAIR." contam, "sairemos" e "parei"
  // não, e "vou sair agora" continua de fora porque não começa com a palavra.
  return PALAVRAS_OPTOUT.some((palavra) =>
    new RegExp(`^${palavra}(?![a-z0-9])`).test(limpo),
  );
}

function leadPorJid(jid) {
  return Object.values(db.leads).find((l) => l.jid === jid) || null;
}

/**
 * Endereços que não são conversa de prospecção.
 *
 * Sem este filtro o sistema guardava os grupos do responsável e as 176 atualizações
 * de status do dia como se fossem lead respondendo. Não é só sujeira na tela:
 * é conversa pessoal dele indo parar no banco de uma ferramenta de trabalho.
 */
function ehConversaDeVerdade(msg) {
  const de = String(msg.from || '');
  if (msg.isStatus) return false;
  return !(
    de.endsWith('@g.us') ||
    de.endsWith('@newsletter') ||
    de.startsWith('status@')
  );
}

/**
 * Descobre quem mandou, na melhor forma disponível.
 *
 * O WhatsApp passou a endereçar conversa individual por LID
 * ("100000000000001@lid"), que não contém o telefone: `contato.number` vem
 * `""`. A versão 1.34.7 do whatsapp-web.js tem três jeitos de tentar
 * resolver isso, testados nesta ordem porque só o terceiro é feito pra LID de
 * verdade — os dois primeiros existem pra quando o SDK mudar de novo:
 *
 * 1. `contato.getFormattedNumber()` — reformata `contato.id`, mas pra um
 *    endereço `@lid` isso vira lixo (`Client.getFormattedNumber` só sabe
 *    tratar `@c.us`/`@s.whatsapp.net`), então normalmente falha em silêncio.
 * 2. `cliente.getContactById(msg.from)` — mesma fonte de dados que
 *    `msg.getContact()`, então costuma vir com o `number` igualmente vazio;
 *    fica por precaução.
 * 3. `cliente.getContactLidAndPhone([msg.from])` — o único que resolve de
 *    verdade: pergunta ao WhatsApp o telefone por trás do LID
 *    (`WWebJS.enforceLidAndPnRetrieval` no injected script).
 *
 * Se nenhuma resolver, `numero` fica vazio — e isso passa a ficar registrado
 * no diagnóstico do atendente em vez de sumir num `deveAtender` que nunca
 * casa com nada.
 */
export async function identificar(msg) {
  let nome = '';
  let contato = null;
  try {
    contato = await msg.getContact();
    nome = contato?.pushname || contato?.name || contato?.shortName || '';
  } catch {
    /* contato indisponível: sobra o endereço cru */
  }

  // Cada tentativa só conta se devolver um telefone brasileiro válido. Para
  // um endereço `@lid`, `contato.number` devolve os dígitos do próprio LID
  // (ex.: 100000000000002): não é vazio, mas também não é telefone, e no
  // teste anterior esse valor barrou as outras tentativas e o atendente
  // ignorou o responsável com "fora de somenteNumeros".
  const tentativas = [
    () => contato?.number,
    () => contato?.getFormattedNumber?.(),
    async () => (await cliente?.getContactById?.(msg.from))?.number,
    async () => {
      const [{ pn } = {}] = await cliente.getContactLidAndPhone([msg.from]);
      return pn;
    },
  ];

  let tel = null;
  let numero = '';
  for (const tentar of tentativas) {
    try {
      const bruto = await tentar();
      if (!bruto) continue;
      // "5511995550100:12@c.us" carrega o aparelho depois dos dois-pontos; sem
      // cortar ali, os dígitos extras fazem o telefone certo ser recusado.
      numero = String(bruto).replace(/[:@].*$/, '');
      tel = normalizarTelefone(numero);
      if (tel) break;
    } catch {
      /* segue tentando; se nenhuma resolver, numero fica sem telefone válido e vai pro diagnóstico */
    }
  }

  return { jid: tel ? tel.jid : msg.from, numero: tel?.e164 || numero, nome };
}

/**
 * Exportado para `/api/atendente/simular` chamar com um `msg` falso — mesmo
 * caminho de decisão de uma mensagem real, sem depender do celular.
 */
export async function tratarEntrada(msg) {
  if (!ehConversaDeVerdade(msg)) return;

  const quem = await identificar(msg);
  const tipo = msg.type === 'ptt' || msg.type === 'audio' ? 'audio' : 'texto';
  return entradaDeContato(quem, { tipo, texto: msg.body || '', simulado: !!msg.simulado, jidOriginal: msg.from });
}

/**
 * O funil de entrada comum aos dois canais: WhatsApp Web (`tratarEntrada`,
 * acima) e Cloud API (`cloud.js`). Registra a conversa, promove o lead,
 * trata opt-out e entrega ao atendente. `quem` já vem identificado —
 * `{ jid, numero, nome }` — porque é só nessa parte que os canais diferem.
 */
export async function entradaDeContato(quem, { tipo = 'texto', texto = '', simulado = false, canal = 'web', jidOriginal = null } = {}) {
  const lead = leadPorJid(quem.jid) || (jidOriginal ? leadPorJid(jidOriginal) : null);
  const alvo = lead?.id || quem.jid;
  // Guardado antes da promoção de estágio abaixo: é o estágio de ANTES desta
  // mensagem que decide se o atendente pode responder — "contatado ou
  // posterior" perde o sentido se já virou "negociando" três linhas adiante.
  const estagioAntes = lead?.estagio || null;

  // O nome do contato fica guardado à parte para a tela não ter que mostrar
  // identificador cru quando o número ainda não virou lead. `canal` é o que
  // decide por onde a resposta volta.
  if (quem.nome || quem.numero) {
    db.contatos[alvo] = { nome: quem.nome, numero: quem.numero, jid: quem.jid, conta: db.contaAtual || 'desconhecida', canal };
  } else if (canal === 'cloud') {
    db.contatos[alvo] = { ...(db.contatos[alvo] || {}), jid: quem.jid, canal };
  }

  registrarMensagem(alvo, 'entrada', texto);

  if (lead) {
    lead.respondeu = true;
    lead.atualizadoEm = new Date().toISOString();
    if (lead.estagio === 'novo' || lead.estagio === 'contatado') {
      lead.estagio = 'negociando';
    }
  }

  const foiOptOut = ehOptOut(texto);
  if (foiOptOut) {
    const numero = quem.numero || quem.jid.replace(/@.*/, '');
    if (!db.optout.includes(numero)) db.optout.push(numero);
    db.fila = db.fila.filter(
      (item) => item.jid !== quem.jid || item.status !== 'pendente',
    );
    if (lead) {
      lead.estagio = 'arquivado';
      lead.optout = true;
    }
  }
  salvar();

  // O atendente nunca vê quem acabou de sair da lista.
  if (foiOptOut || lead?.optout) return;

  if (tipo === 'audio') {
    return atendente.receberAudio({ alvo, jid: quem.jid, estagioAntes, numero: quem.numero });
  }
  if (texto) {
    return atendente.receberMensagem({
      alvo,
      jid: quem.jid,
      estagioAntes,
      numero: quem.numero,
      texto,
      simulado,
    });
  }
}

// Mensagem `fromMe` que sai até este tanto depois da última mensagem
// recebida na mesma conversa é a saudação ou o aviso de ausência automático
// do WhatsApp Business — não o responsável digitando. Ninguém digita e envia uma
// resposta de verdade em menos de 3 segundos.
const JANELA_MENSAGEM_AUTOMATICA_MS = 3000;

/**
 * Mensagem que o próprio WhatsApp confirma ter saído deste número — inclui o
 * que o atendente mandou (e o próprio aviso que ele manda pra `avisarNumero`,
 * que passa pelo mesmo registro de eco) e o que o responsável digitou à mão, no
 * celular ou aqui dentro do painel. É por aqui que se descobre "o responsável
 * respondeu à mão": tudo que não é eco do atendente nem resposta automática
 * do aparelho devolve a conversa pra ele.
 *
 * Exportado para o autoteste chamar com um `msg` falso, sem depender do
 * WhatsApp de verdade.
 */
export async function tratarSaidaPropria(msg) {
  if (!msg.to || msg.to.endsWith('@g.us') || msg.to.endsWith('@newsletter')) return;
  if (atendente.consumirEcoAtendente(msg.to, msg.body || '')) return;

  const lead = leadPorJid(msg.to);
  const alvo = lead?.id || msg.to;
  const conversa = db.conversas[alvo];
  if (!conversa) return; // nunca foi conversa de prospecção

  const ultimaEntrada = [...conversa].reverse().find((m) => m.direcao === 'entrada');
  const agoraMs = msg.timestamp ? msg.timestamp * 1000 : Date.now();
  if (ultimaEntrada && agoraMs - Date.parse(ultimaEntrada.ts) <= JANELA_MENSAGEM_AUTOMATICA_MS) {
    atendente.registrarDiagnostico({
      jid: msg.to,
      numero: lead?.telefone || '',
      estagioAntes: lead?.estagio || null,
      decisao: 'ignorado: mensagem automática do WhatsApp',
    });
    return;
  }

  atendente.registrarDiagnostico({
    jid: msg.to,
    numero: lead?.telefone || '',
    estagioAntes: lead?.estagio || null,
    decisao: 'passou para humano: o responsável respondeu à mão',
  });
  atendente.marcarPrecisaHumano(alvo, 'o responsável respondeu à mão');
}

/** Sobe o cliente. Idempotente: chamar duas vezes não cria duas sessões. */
export async function conectar() {
  if (cliente) return situacao();

  const chrome = acharChrome();
  if (!chrome) {
    estado.status = 'erro';
    estado.erro =
      'Google Chrome não encontrado. Instale o Chrome ou aponte a variável CHROME_PATH no .env.';
    return situacao();
  }

  estado.status = 'iniciando';
  estado.erro = null;
  estado.qr = null;

  cliente = new Client({
    authStrategy: new LocalAuth({ dataPath: path.join(PASTA_DADOS, 'sessao') }),
    puppeteer: {
      headless: true,
      executablePath: chrome,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    },
  });

  cliente.on('qr', async (texto) => {
    estado.status = 'qr';
    estado.qr = await qrcode.toDataURL(texto, { margin: 1, width: 320 });
  });

  cliente.on('ready', () => {
    estado.status = 'conectado';
    estado.qr = null;
    estado.numero = cliente.info?.wid?.user || null;
    // Carimbado em `db` (não só na variável em memória) para sobreviver ao
    // reinício: é o que `registrarMensagem` lê para marcar cada mensagem, e o
    // que `/api/conversas` e `gerar-estado.py` usam para separar a conta
    // atual da que estava conectada antes.
    if (estado.numero && db.contaAtual !== estado.numero) {
      db.contaAtual = estado.numero;
      salvar();
    }
  });

  cliente.on('auth_failure', (m) => {
    estado.status = 'erro';
    estado.erro = `Falha de autenticação: ${m}`;
  });

  cliente.on('disconnected', (motivo) => {
    estado.status = 'desconectado';
    estado.numero = null;
    estado.erro = `Desconectado: ${motivo}`;
    cliente = null;
  });

  cliente.on('message', (msg) => {
    tratarEntrada(msg).catch((erro) => console.error('[whatsapp]', erro.message));
  });

  // 'message_create' dispara para toda mensagem que sai deste número, com
  // fromMe true — inclusive as que o próprio atendente manda. É o único jeito
  // de perceber que o responsável respondeu pelo celular, algo que 'message' não
  // vê.
  cliente.on('message_create', (msg) => {
    if (!msg.fromMe) return;
    tratarSaidaPropria(msg).catch((erro) => console.error('[whatsapp]', erro.message));
  });

  cliente.initialize().catch((erro) => {
    estado.status = 'erro';
    estado.erro = erro.message;
    cliente = null;
  });

  return situacao();
}

/** Derruba a sessão gravada. O próximo conectar() pede QR de novo. */
export async function sair() {
  if (!cliente) {
    estado.status = 'desconectado';
    return situacao();
  }
  try {
    await cliente.logout();
  } catch {
    try {
      await cliente.destroy();
    } catch {
      /* já estava fora */
    }
  }
  cliente = null;
  estado.status = 'desconectado';
  estado.qr = null;
  estado.numero = null;
  return situacao();
}

export function conectado() {
  return estado.status === 'conectado' && !!cliente;
}

/** Confere se o número existe no WhatsApp antes de gastar um disparo com ele. */
export async function numeroExiste(jid) {
  if (!conectado()) throw new Error('WhatsApp não está conectado.');
  return cliente.isRegisteredUser(jid);
}

/**
 * Pergunta ao WhatsApp quem é o dono de um endereço.
 *
 * Serve para as conversas guardadas antes de o sistema passar a anotar o nome
 * na chegada: sem isto, elas ficam para sempre como um identificador cru na
 * tela, e conversa que não dá para identificar não dá para responder.
 */
export async function nomeDoContato(jid) {
  if (!conectado()) throw new Error('WhatsApp não está conectado.');
  const contato = await cliente.getContactById(jid);
  return {
    nome: contato?.pushname || contato?.name || contato?.shortName || '',
    numero: contato?.number || '',
  };
}

/**
 * Descobre o endereço com que o WhatsApp aceita falar com aquele número.
 *
 * Mandar direto para "5511999998888@c.us" parou de funcionar: o WhatsApp
 * migrou para endereçamento por LID e devolve "No LID for user" quando não
 * consegue resolver o destino sozinho. Perguntar antes resolve os dois casos
 * de uma vez — devolve o endereço certo para quem tem WhatsApp, e null para
 * quem não tem.
 *
 * Devolver null é informação, não falha: número sem WhatsApp não adianta
 * tentar de novo daqui a três minutos.
 */
export async function resolverDestino(numeroOuJid) {
  if (!conectado()) throw new Error('WhatsApp não está conectado.');
  const numero = String(numeroOuJid).replace(/\D/g, '');
  if (!numero) return null;
  const id = await cliente.getNumberId(numero);
  return id?._serialized || null;
}

export async function enviar(jid, texto) {
  if (!conectado()) throw new Error('WhatsApp não está conectado.');
  await cliente.sendMessage(jid, texto);
}
