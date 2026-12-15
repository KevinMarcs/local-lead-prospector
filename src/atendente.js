// O atendente de IA do chip de prospecção.
//
// Responde no lugar do responsável quando um lead já abordado escreve de volta.
// Não importa whatsapp.js estaticamente — usa `import()` dinâmico só na hora
// de enviar ou avisar, porque whatsapp.js importa este módulo para chamar
// `receberMensagem`/`receberAudio`/`consumirEcoAtendente`, e um import
// estático nos dois sentidos criaria um ciclo.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, salvar, registrarMensagem, hojeLocal } from './store.js';
import { formatarBR, normalizarTelefone, telefonesCasam } from './phone.js';
import { responder, ultimaChamada } from './modelo.js';
import { avaliarEstilo, PALAVRAS_PROIBIDAS } from './estilo.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA_ATENDENTE = path.join(RAIZ, 'atendente');

export const FORA_DA_CONSTITUICAO = '[fora-da-constituicao]';
const MENSAGEM_AUDIO = 'posso te responder por texto? não consigo ouvir áudio agora';
// As duas falas que não passam pelo modelo: a resposta a "é robô?" (decisão
// 18) e a confirmação de que o responsável foi chamado. Vêm do código para serem
// sempre verdadeiras, e em variantes para não parecerem carimbo — mesmo
// sentido, formalidade diferente. A regra de não repetir texto entre leads
// não vale para elas: são iguais por desenho.
export const FRASES_ROBO = [
  'É o assistente do responsável, mas se quiser posso chamar ele agora mesmo.',
  'Sou o assistente do responsável. Se preferir falar direto com ele, chamo ele agora.',
  'Aqui é o assistente do responsável, mas posso chamar ele agora se vc quiser.',
  'É o assistente do responsável sim. Quer que eu chame ele pra continuar com vc?',
];
export const CONFIRMACOES_CHAMAR = [
  'Só um minuto, já chamei ele. Jaja ele te chama por aqui.',
  'Beleza, já chamei ele. Daqui a pouco ele te responde por aqui.',
  'Show, avisei ele agora. Ele te chama aqui no WhatsApp em instantes.',
  'Tá, já passei pra ele. Logo logo ele te responde.',
];
const FRASES_FIXAS = new Set([...FRASES_ROBO, ...CONFIRMACOES_CHAMAR]);
const sortear = (lista) => lista[Math.floor(Math.random() * lista.length)];
// "é robô?", "é uma IA?", "é bot?", "é você mesmo?", "é automático?". O "ia"
// solto fica de fora de propósito: "eu ia mandar" não é pergunta de robô.
export const PERGUNTA_ROBO = /rob[oô]|\bbot\b|automa[çc][aã]o|autom[aá]tic|intelig[eê]ncia artificial|\b(é|eh|e|uma|um)\s+ia\b|m[aá]quina|(voc[eê]|vc) mesm[oa]/i;

// ------------------------------------------------------------- constituição

let sistemaCache = null;

/** Lê constituição + estilo do disco uma vez, junta num prompt de sistema. */
export function montarSistema() {
  if (sistemaCache) return sistemaCache;
  const constituicao = fs.readFileSync(path.join(PASTA_ATENDENTE, 'constituicao.md'), 'utf8');
  const estilo = fs.readFileSync(path.join(PASTA_ATENDENTE, 'estilo.md'), 'utf8');
  sistemaCache = `${constituicao}\n\n---\n\n${estilo}`;
  return sistemaCache;
}

// ---------------------------------------------------------------- elegível

/**
 * Se o atendente deve sequer olhar para esta mensagem.
 *
 * Com `somenteNumeros` preenchido (modo de teste), só esses números recebem
 * resposta — o estágio do lead não importa, é assim que o responsável testa com o
 * próprio número antes de abrir para a base inteira. Vazio, vale a regra de
 * produção: só quem já foi abordado pela fila (estágio diferente de "novo").
 */
export function deveAtender(config, { estagioAntes, numero } = {}) {
  if (!config?.ativo) return false;
  const lista = (config.somenteNumeros || []).filter(Boolean);
  if (lista.length) return lista.some((n) => telefonesCasam(n, numero));
  return !!estagioAntes && estagioAntes !== 'novo';
}

/** Por que `deveAtender` recusou — só chamado depois de já ter dado `false`,
 * reconstrói o motivo repetindo os mesmos três ramos, para o diagnóstico. */
function motivoNaoElegivel(config, { estagioAntes, numero } = {}) {
  if (!config?.ativo) return 'ignorado: desligado';
  const lista = (config.somenteNumeros || []).filter(Boolean);
  if (lista.length) return 'ignorado: fora de somenteNumeros';
  return 'ignorado: estágio novo';
}

// --------------------------------------------------------- gatilhos de humano

const GATILHO_PESSOA = /falar com (uma pessoa|algu[eé]m|humano|atendente)|pessoa de verdade|falar com (o )?respons[aá]vel|chamar? (ele|o respons[aá]vel)|pode chamar/i;
// Depois que o atendente ofereceu "posso chamar ele agora mesmo", um "sim"
// curto do lead é aceite — e aceite vira passagem pro responsável, não outra resposta.
const OFERTA_DE_CHAMAR = /assistente d[oa] respons[aá]vel/i;
const ACEITE_CURTO = /^\s*(sim|pode|quero|por favor|bora|chama|isso|ok|claro|manda|beleza)\b/i;
const GATILHO_PRECO_FECHADO = /pre[cç]o fechado|valor fechado|quanto fica (exato|no total)|fecha por quanto|qual (o )?valor final/i;
const GATILHO_REUNIAO = /reuni[aã]o|marcar (uma )?call|hor[aá]rio (voc[eê]|vc) tem|que horas (voc[eê]|vc)/i;

/**
 * Motivo para devolver ao responsável, lido do que o LEAD escreveu — ou null.
 * `ultimaSaida` é a última mensagem que o atendente mandou: se foi a oferta de
 * chamar o responsável, um aceite curto também conta como pedido de pessoa.
 */
export function motivoParaHumano(texto, ultimaSaida = '') {
  const t = String(texto || '');
  if (GATILHO_PESSOA.test(t)) return 'pediu para falar com uma pessoa';
  if (OFERTA_DE_CHAMAR.test(String(ultimaSaida || '')) && ACEITE_CURTO.test(t)) return 'aceitou que o responsável assumisse';
  if (GATILHO_PRECO_FECHADO.test(t)) return 'pediu preço fechado';
  if (GATILHO_REUNIAO.test(t)) return 'pediu reunião ou horário';
  return null;
}

// ---------------------------------------------------------------- diagnóstico

/**
 * Última decisão do atendente para cada mensagem que chegou, em memória —
 * não sobrevive a reinício, é para ver o processo rodando agora, não
 * histórico. Nunca guarda o texto da mensagem nem da resposta, só metadado:
 * é isso que existe hoje só no console de uma janela que ninguém lê.
 */
const MAX_DIAGNOSTICO = 50;
const diagnostico = [];

function mascararFim(valor) {
  const digitos = String(valor || '').replace(/\D/g, '');
  return digitos ? `***${digitos.slice(-4)}` : '(vazio)';
}

export function registrarDiagnostico({ jid, numero, estagioAntes, decisao, tempoMs, codigoErro }) {
  const entrada = {
    data: new Date().toISOString(),
    jid: mascararFim(jid),
    numero: mascararFim(numero),
    estagioAntes: estagioAntes || null,
    decisao,
    tempoMs: tempoMs ?? null,
    codigoErro: codigoErro || null,
  };
  diagnostico.push(entrada);
  if (diagnostico.length > MAX_DIAGNOSTICO) diagnostico.shift();
  console.log(
    `[atendente] ${entrada.data} jid=${entrada.jid} numero=${entrada.numero} ` +
      `estagioAntes=${entrada.estagioAntes || '-'} decisao=${decisao}` +
      (tempoMs != null ? ` ${tempoMs}ms` : '') +
      (codigoErro ? ` erro=${codigoErro}` : ''),
  );
  return entrada;
}

/** Últimas linhas, mais recente primeiro — para `GET /api/atendente/diagnostico`. */
export function situacaoDiagnostico() {
  return [...diagnostico].reverse();
}

// ------------------------------------------------------------ estado runtime

function estadoConversa(alvo) {
  return (db.atendenteConversas[alvo] ||= {
    precisaHumano: false,
    motivoHumano: '',
    audioAvisoEnviado: false,
  });
}

/** Marca a conversa como fora do atendente e avisa o responsável, se configurado. */
export function marcarPrecisaHumano(alvo, motivo) {
  const estado = estadoConversa(alvo);
  if (estado.precisaHumano) return;
  estado.precisaHumano = true;
  estado.motivoHumano = motivo || 'motivo não identificado';
  salvar();
  avisarResponsavel(alvo, estado.motivoHumano).catch((erro) => {
    console.error('[atendente] falha ao avisar o responsável:', erro.message);
  });
}

/** Botão "devolver ao atendente" da tela de Conversas. */
export function devolverAoAtendente(alvo) {
  const estado = estadoConversa(alvo);
  estado.precisaHumano = false;
  estado.motivoHumano = '';
  estado.audioAvisoEnviado = false;
  salvar();
}

export function situacaoConversa(alvo) {
  return { ...estadoConversa(alvo) };
}

/**
 * Manda o aviso curto pro responsável quando o atendente devolve uma conversa.
 *
 * Registra o mesmo eco que uma resposta normal do atendente registra, e
 * antes de checar a conexão: sem isso, este aviso volta pelo listener
 * `message_create` do WhatsApp como se fosse o responsável digitando à mão, e
 * `tratarSaidaPropria` fecha a conversa errada — a de quem recebeu o aviso,
 * não a do lead que motivou ele.
 *
 * Exportado para o autoteste chamar direto, sem precisar de WhatsApp conectado.
 */
export async function avisarResponsavel(alvo, motivo) {
  const numero = db.configuracoes.atendente?.avisarNumero;
  if (!numero) return;
  const tel = normalizarTelefone(numero);
  if (!tel) return;
  const lead = db.leads[alvo];
  const contato = db.contatos?.[alvo];
  const nome = lead?.nomeCurto || lead?.nome || contato?.nome || formatarBR(contato?.numero) || alvo;
  const texto = `Atendente parou numa conversa (${nome}): ${motivo}.`;
  registrarEco(tel.jid, texto);
  const whatsapp = await import('./whatsapp.js');
  if (!whatsapp.conectado()) {
    // Sem o WhatsApp Web, o aviso tenta a Cloud API — que só entrega se o
    // responsável falou com esse número nas últimas 24h (texto livre não abre
    // conversa). Falhou, fica no diagnóstico em vez de sumir.
    const cloud = await import('./cloud.js');
    if (!cloud.configurado()) return;
    try {
      await cloud.enviar(tel.e164, texto);
      registrarDiagnostico({ jid: tel.jid, numero: tel.e164, estagioAntes: null, decisao: 'aviso ao responsável enviado (cloud)' });
    } catch (erro) {
      registrarDiagnostico({ jid: tel.jid, numero: tel.e164, estagioAntes: null, decisao: `falha ao avisar o responsável: ${erro.message}` });
    }
    return;
  }
  // Mandar direto para "@c.us" devolve "No LID for user" desde a migração do
  // WhatsApp para LID; o destino certo se pergunta antes. O resultado entra no
  // diagnóstico, porque aviso que falha em silêncio é o responsável achando que o
  // atendente ainda está na conversa.
  try {
    const destino = (await whatsapp.resolverDestino(tel.e164)) || tel.jid;
    if (destino !== tel.jid) registrarEco(destino, texto);
    await whatsapp.enviar(destino, texto);
    registrarDiagnostico({ jid: destino, numero: tel.e164, estagioAntes: null, decisao: 'aviso ao responsável enviado' });
  } catch (erro) {
    registrarDiagnostico({ jid: tel.jid, numero: tel.e164, estagioAntes: null, decisao: `falha ao avisar o responsável: ${erro.message}` });
    throw erro;
  }
}

// -------------------------------------------------------------------- tetos

/** Quantas respostas o atendente já mandou na última hora, em toda a base. */
export function respostasNaUltimaHora(agora = new Date()) {
  const corte = agora.getTime() - 3600000;
  return db.atendenteEnvios.filter((e) => Date.parse(e.ts) >= corte).length;
}

export function dentroDoTetoHora(config, agora = new Date()) {
  return respostasNaUltimaHora(agora) < (Number(config?.maxRespostasPorHora) || 20);
}

export function dentroDoTetoDia(config, alvo, agora = new Date()) {
  const dia = hojeLocal(agora);
  const hoje = db.atendenteEnvios.filter((e) => e.leadId === alvo && e.dia === dia).length;
  return hoje < (Number(config?.maxRespostasPorConversaPorDia) || 8);
}

/**
 * Nunca duas respostas com o mesmo texto para leads DIFERENTES no mesmo dia —
 * é padrão de disparo em massa. Repetir na mesma conversa não é isso, e as
 * frases fixas da constituição são iguais por desenho.
 */
export function textoJaUsadoHoje(texto, alvo = null, agora = new Date()) {
  if (FRASES_FIXAS.has(String(texto).trim())) return false;
  const dia = hojeLocal(agora);
  return db.atendenteEnvios.some((e) => e.dia === dia && e.texto === texto && e.leadId !== alvo);
}

function registrarEnvioAtendente(alvo, jid, texto, agora = new Date()) {
  db.atendenteEnvios.push({ leadId: alvo, jid, texto, dia: hojeLocal(agora), ts: agora.toISOString() });
  const corte = Date.now() - 30 * 24 * 60 * 60 * 1000;
  db.atendenteEnvios = db.atendenteEnvios.filter((e) => Date.parse(e.ts) >= corte);
  salvar();
}

// --------------------------------------------------------------------- atraso

/**
 * Atraso humano antes de enviar: sorteado dentro da faixa configurada, mais
 * um tanto proporcional ao tamanho da resposta — resposta maior demora mais
 * a "ser digitada", até 30s a mais.
 */
export function calcularAtraso(tamanhoTexto, min = 5, max = 20) {
  const base = min + Math.random() * (max - min);
  const extra = Math.min(10, tamanhoTexto / 15);
  return (base + extra) * 1000;
}

function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ------------------------------------------------------------ anonimização

const REGEX_EMAIL = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
// Telefone: 8 dígitos ou mais, tolerando espaço, parêntese, traço ou ponto
// entre eles — pega tanto "11999998888" quanto "(11) 99999-8888".
const REGEX_TELEFONE = /\(?\d(?:[\s().-]*\d){7,}/g;

/**
 * Tira telefone e e-mail de um texto antes de ele ir pro provedor de IA. O
 * pedido é que nada que identifique o lead (telefone, LID, e-mail, nome do
 * cadastro) chegue no prompt — nome e LID já não entram (só o texto da
 * conversa é montado), isto cobre o que o próprio lead pode digitar dentro
 * da mensagem.
 */
export function sanitizarParaModelo(texto) {
  return String(texto || '').replace(REGEX_EMAIL, '[email]').replace(REGEX_TELEFONE, '[telefone]');
}

// ----------------------------------------------------------------- resposta

/**
 * Toda mensagem sai com a primeira letra em maiúscula, e cada parágrafo também.
 * É um padrão de digitação escolhido para o atendente, e garantir no
 * código é mais barato que torcer para o modelo obedecer o estilo.md.
 */
export function capitalizarInicio(texto) {
  return String(texto || '')
    .split(/(\n\s*\n)/)
    .map((parte) => parte.replace(/^(\s*)(\p{L})/u, (_, espaco, letra) => espaco + letra.toUpperCase()))
    .join('');
}

/** Exportado para o autoteste injetar cliente falso e checar os dois desvios. */
export async function gerarResposta({ jid, historico, mensagem }) {
  const sistema = montarSistema();
  let texto = await responder({ sistema, historico, mensagem, jid });
  if (texto === null) return { texto: null, motivo: 'erro do provedor' };
  if (texto.trim() === FORA_DA_CONSTITUICAO) return { texto: null, motivo: 'pergunta fora da constituição' };

  let avisos = avaliarEstilo(texto, PALAVRAS_PROIBIDAS);
  const furouRegra = avisos.includes('palavra-proibida') || avisos.includes('promessa');
  if (!furouRegra) return { texto: capitalizarInicio(texto), motivo: null };

  // Uma segunda chance, pedindo explicitamente para corrigir.
  const reforco = `${sistema}\n\n---\n\nSua resposta anterior violou uma regra da constituição (palavra proibida ou promessa de resultado). Responda de novo, sem isso.`;
  texto = await responder({ sistema: reforco, historico, mensagem, jid });
  if (texto === null) return { texto: null, motivo: 'erro do provedor' };
  if (texto.trim() === FORA_DA_CONSTITUICAO) return { texto: null, motivo: 'pergunta fora da constituição' };
  avisos = avaliarEstilo(texto, PALAVRAS_PROIBIDAS);
  if (avisos.includes('palavra-proibida') || avisos.includes('promessa')) {
    return { texto: null, motivo: 'resposta continuou fora da constituição' };
  }
  return { texto: capitalizarInicio(texto), motivo: null };
}

// --------------------------------------------------------------- envio real

// Eco do que o próprio atendente acabou de mandar, para o listener de
// `message_create` do WhatsApp não confundir isto com o responsável respondendo à
// mão. Uma entrada por jid+texto, consumida (removida) no primeiro match.
const ecosRecentes = new Map();

function registrarEco(jid, texto) {
  ecosRecentes.set(`${jid}::${texto}`, Date.now());
}

/** true = era eco do próprio atendente, e a entrada já foi consumida. */
export function consumirEcoAtendente(jid, texto) {
  const chave = `${jid}::${texto}`;
  if (!ecosRecentes.has(chave)) return false;
  ecosRecentes.delete(chave);
  return true;
}

/**
 * `simulado` vem do endpoint de teste manual: registra a saída como se
 * tivesse mandado, mas nunca chama o WhatsApp de verdade — é o que separa
 * "provei que a lógica decide certo" de "acabei de mandar mensagem real".
 */
export async function enviarComoAtendente(alvo, jid, texto, simulado = false) {
  if (simulado) {
    registrarMensagem(alvo, 'saida', texto, new Date(), { deAtendente: true, simulado: true });
    registrarEnvioAtendente(alvo, jid, texto);
    return;
  }
  // Conversa que chegou pela Cloud API volta pela Cloud API. Não tem eco:
  // a Meta não reentrega ao webhook o que a própria conta enviou.
  const cloud = await import('./cloud.js');
  if (cloud.ehCanalCloud(alvo)) {
    await cloud.enviar(jid, texto);
    registrarMensagem(alvo, 'saida', texto, new Date(), { deAtendente: true, canal: 'cloud' });
    registrarEnvioAtendente(alvo, jid, texto);
    return;
  }
  const whatsapp = await import('./whatsapp.js');
  if (!whatsapp.conectado()) {
    marcarPrecisaHumano(alvo, 'WhatsApp desconectado na hora de responder');
    return;
  }
  registrarEco(jid, texto);
  await whatsapp.enviar(jid, texto);
  registrarMensagem(alvo, 'saida', texto, new Date(), { deAtendente: true });
  registrarEnvioAtendente(alvo, jid, texto);
}

// ------------------------------------------------------------- agrupamento

/**
 * Fábrica do agrupador de mensagem picotada: junta tudo que chegar do mesmo
 * `alvo` enquanto ele continuar escrevendo, e só dispara `aoDisparar` depois
 * de `sortearAtrasoMs()` de silêncio. `sortearAtrasoMs` é injetável para o
 * teste não precisar esperar 6 a 10 segundos de verdade, e `temporizador`
 * (setTimeout/clearTimeout) é injetável para o teste não depender de tempo
 * real nenhum — um relógio de verdade sob carga atrasa o suficiente pra
 * derrubar a suposição de ordem entre os `setTimeout` do teste e o do
 * agrupador.
 */
export function criarAgrupador(sortearAtrasoMs, aoDisparar, temporizador = { setTimeout, clearTimeout }) {
  const pendentes = new Map();
  return {
    adicionar(alvo, texto, contexto) {
      const atual = pendentes.get(alvo) || { textos: [] };
      if (atual.timer) temporizador.clearTimeout(atual.timer);
      atual.textos.push(texto);
      atual.contexto = contexto;
      atual.timer = temporizador.setTimeout(() => {
        pendentes.delete(alvo);
        aoDisparar(alvo, atual.textos.join('\n'), atual.contexto);
      }, sortearAtrasoMs());
      atual.timer.unref?.();
      pendentes.set(alvo, atual);
    },
    pendente(alvo) {
      return pendentes.has(alvo);
    },
  };
}

/**
 * `semAtraso` pula a espera de "digitando" — só o endpoint de simulação usa
 * isso, porque não faz sentido segurar uma chamada HTTP de teste por até
 * dois minutos esperando um atraso pensado pra parecer humano num chat real.
 */
async function processarGrupo(alvo, textoJunto, { jid, numero, estagioAntes, simulado = false, semAtraso = false } = {}) {
  const diag = (decisao, extra = {}) => registrarDiagnostico({ jid, numero, estagioAntes, decisao, ...extra });
  try {
    const estado = estadoConversa(alvo);
    if (estado.precisaHumano) return diag('ignorado: precisa de humano');

    const ultimaSaida = [...(db.conversas[alvo] || [])].reverse().find((m) => m.direcao === 'saida')?.texto || '';
    const gatilho = motivoParaHumano(textoJunto, ultimaSaida);
    if (gatilho) {
      const entrada = diag(`passou para humano: ${gatilho}`);
      marcarPrecisaHumano(alvo, gatilho);
      // Quem aceitou a oferta de chamar o responsável recebe uma confirmação, senão
      // o "sim" fica no vácuo até o responsável aparecer.
      if (gatilho === 'aceitou que o responsável assumisse') await enviarComoAtendente(alvo, jid, sortear(CONFIRMACOES_CHAMAR), simulado);
      return entrada;
    }

    const config = db.configuracoes.atendente;
    if (!dentroDoTetoHora(config)) {
      const entrada = diag('ignorado: teto');
      marcarPrecisaHumano(alvo, 'teto de respostas por hora atingido');
      return entrada;
    }
    if (!dentroDoTetoDia(config, alvo)) {
      const entrada = diag('ignorado: teto');
      marcarPrecisaHumano(alvo, 'teto de respostas por dia nesta conversa atingido');
      return entrada;
    }

    // "É robô?" não vai ao modelo: a resposta honesta é fixa (decisão 18) e
    // sai do código, numa das variantes, sem gastar chamada nem correr o risco
    // de o modelo negar ser automático.
    if (PERGUNTA_ROBO.test(textoJunto)) {
      const frase = sortear(FRASES_ROBO);
      if (!semAtraso) await esperar(calcularAtraso(frase.length, config.atrasoMinSeg, config.atrasoMaxSeg));
      if (estadoConversa(alvo).precisaHumano) return diag('ignorado: precisa de humano');
      await enviarComoAtendente(alvo, jid, frase, simulado);
      return diag(simulado ? 'simulado' : 'respondeu', { tempoMs: 0, codigoErro: null });
    }

    // `jid`/`numero`/o nome do lead nunca entram aqui — só o texto trocado,
    // e mesmo esse passa por `sanitizarParaModelo` antes de sair pro provedor.
    const historico = (db.conversas[alvo] || [])
      .slice(-20)
      .map((m) => ({ direcao: m.direcao, texto: sanitizarParaModelo(m.texto) }));
    const { texto, motivo } = await gerarResposta({ jid, historico, mensagem: sanitizarParaModelo(textoJunto) });
    const { ms: tempoMs, codigo: codigoErro } = ultimaChamada();
    if (!texto) {
      const decisao = motivo === 'erro do provedor' ? 'erro do modelo' : `passou para humano: ${motivo || 'sem resposta do modelo'}`;
      const entrada = diag(decisao, { tempoMs, codigoErro });
      marcarPrecisaHumano(alvo, motivo || 'sem resposta do modelo');
      return entrada;
    }

    if (textoJaUsadoHoje(texto, alvo)) {
      const entrada = diag('passou para humano: resposta repetiria texto já usado hoje', { tempoMs, codigoErro });
      marcarPrecisaHumano(alvo, 'resposta repetiria texto já usado hoje');
      return entrada;
    }

    if (!semAtraso) {
      await esperar(calcularAtraso(texto.length, config.atrasoMinSeg, config.atrasoMaxSeg));
      if (estadoConversa(alvo).precisaHumano) {
        return diag('ignorado: precisa de humano', { tempoMs, codigoErro }); // o responsável assumiu enquanto esperava
      }
    }

    await enviarComoAtendente(alvo, jid, texto, simulado);
    return diag(simulado ? 'simulado' : 'respondeu', { tempoMs, codigoErro });
  } catch (erro) {
    console.error('[atendente]', erro.message);
    const entrada = diag('passou para humano: erro interno do atendente');
    marcarPrecisaHumano(alvo, 'erro interno do atendente');
    return entrada;
  }
}

const agrupadorProducao = criarAgrupador(
  () => (6 + Math.random() * 4) * 1000,
  (alvo, textoJunto, contexto) => processarGrupo(alvo, textoJunto, contexto).catch((erro) => console.error('[atendente]', erro.message)),
);

/**
 * Ponto de entrada chamado por `whatsapp.js` a cada mensagem de texto
 * recebida — real ou simulada pelo endpoint de teste. `simulado` pula o
 * agrupador (não há por que esperar silêncio numa chamada de teste única) e
 * vai direto pro processamento, com `semAtraso`, devolvendo a promessa para
 * quem chamou poder mostrar o resultado na hora.
 */
export function receberMensagem({ alvo, jid, estagioAntes, numero, texto, simulado = false }) {
  const config = db.configuracoes.atendente;
  if (!deveAtender(config, { estagioAntes, numero })) {
    return registrarDiagnostico({ jid, numero, estagioAntes, decisao: motivoNaoElegivel(config, { estagioAntes, numero }) });
  }
  if (estadoConversa(alvo).precisaHumano) {
    return registrarDiagnostico({ jid, numero, estagioAntes, decisao: 'ignorado: precisa de humano' });
  }
  const contexto = { jid, numero, estagioAntes, simulado, semAtraso: simulado };
  if (simulado) return processarGrupo(alvo, texto, contexto);
  agrupadorProducao.adicionar(alvo, texto, contexto);
}

/**
 * Ponto de entrada para áudio. Não transcreve nesta versão: a primeira vez
 * manda o aviso fixo; a segunda devolve a conversa pro responsável.
 */
export function receberAudio({ alvo, jid, estagioAntes, numero }) {
  const config = db.configuracoes.atendente;
  if (!deveAtender(config, { estagioAntes, numero })) {
    return registrarDiagnostico({ jid, numero, estagioAntes, decisao: motivoNaoElegivel(config, { estagioAntes, numero }) });
  }
  const estado = estadoConversa(alvo);
  if (estado.precisaHumano) {
    return registrarDiagnostico({ jid, numero, estagioAntes, decisao: 'ignorado: precisa de humano' });
  }

  if (estado.audioAvisoEnviado) {
    const entrada = registrarDiagnostico({ jid, numero, estagioAntes, decisao: 'passou para humano: mandou áudio de novo depois do aviso' });
    marcarPrecisaHumano(alvo, 'mandou áudio de novo depois do aviso');
    return entrada;
  }
  estado.audioAvisoEnviado = true;
  salvar();
  esperar(calcularAtraso(MENSAGEM_AUDIO.length, config.atrasoMinSeg, config.atrasoMaxSeg))
    .then(() => enviarComoAtendente(alvo, jid, MENSAGEM_AUDIO))
    .then(() => registrarDiagnostico({ jid, numero, estagioAntes, decisao: 'respondeu' }))
    .catch((erro) => console.error('[atendente]', erro.message));
}

// --------------------------------------------------------------- configuração

const CAMPOS_NUMERICOS = [
  'maxRespostasPorHora',
  'maxRespostasPorConversaPorDia',
  'atrasoMinSeg',
  'atrasoMaxSeg',
];

/** Aplica `PUT /api/configuracoes/atendente`. Devolve os campos alterados. */
export function aplicarConfiguracoesAtendente(entrada = {}) {
  const alvo = db.configuracoes.atendente;
  const alterados = [];

  if ('ativo' in entrada) {
    const valor = entrada.ativo === true || entrada.ativo === 'true';
    if (alvo.ativo !== valor) {
      alvo.ativo = valor;
      alterados.push('atendente.ativo');
    }
  }

  for (const chave of CAMPOS_NUMERICOS) {
    if (!(chave in entrada)) continue;
    const valor = Number(entrada[chave]);
    if (!Number.isFinite(valor) || valor <= 0) continue;
    if (alvo[chave] === valor) continue;
    alvo[chave] = valor;
    alterados.push(`atendente.${chave}`);
  }
  if (alvo.atrasoMaxSeg < alvo.atrasoMinSeg) alvo.atrasoMaxSeg = alvo.atrasoMinSeg;

  if ('avisarNumero' in entrada) {
    const valor = String(entrada.avisarNumero || '').trim();
    if (alvo.avisarNumero !== valor) {
      alvo.avisarNumero = valor;
      alterados.push('atendente.avisarNumero');
    }
  }

  if ('somenteNumeros' in entrada) {
    const lista = Array.isArray(entrada.somenteNumeros)
      ? entrada.somenteNumeros
      : String(entrada.somenteNumeros || '').split(',');
    const normalizados = [...new Set(lista.map((n) => normalizarTelefone(n)?.e164).filter(Boolean))];
    if (JSON.stringify(normalizados) !== JSON.stringify(alvo.somenteNumeros)) {
      alvo.somenteNumeros = normalizados;
      alterados.push('atendente.somenteNumeros');
    }
  }

  salvar();
  return alterados;
}
