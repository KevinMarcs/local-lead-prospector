// Fila de disparo do WhatsApp.
//
// O ritmo é a parte mais importante do arquivo. Disparo em rajada queima o
// número: o WhatsApp bloqueia contas que mandam muita mensagem fria de uma vez.
// Por isso existe intervalo aleatório entre mensagens, teto diário, janela de
// horário comercial e lista de descadastro — nenhum deles é decorativo.

import { db, enviosHoje, registrarEnvio, registrarMensagem, salvar } from './store.js';
import { normalizarTelefone } from './phone.js';
import { conectado, enviar, resolverDestino } from './whatsapp.js';

const INTERVALO_TICK = 5000;

let proximoEnvioEm = 0;
let ultimoErro = null;
let timer = null;

/**
 * Variáveis cuja ausência estraga a mensagem em vez de só deixá-la mais pobre.
 *
 * `{{cidade}}` vazia deixa a frase estranha e passa; `{{demoUrl}}` vazia manda
 * "montei um pra vocês:" e ponto final, que é pior do que não ter mandado.
 */
const OBRIGATORIAS = ['demoUrl'];

/** Diz qual variável essencial o modelo pede e o lead não tem. */
export function faltaParaMensagem(textoModelo, lead) {
  const usadas = [...String(textoModelo || '').matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]);
  return OBRIGATORIAS.filter((v) => usadas.includes(v) && !String(lead[v] || '').trim());
}

/** Substitui as variáveis do modelo pelos dados do lead. */
export function renderizar(texto, lead) {
  const primeiro = String(lead.nome || '').trim().split(/\s+/)[0] || '';
  const valores = {
    // O nome de tratamento é o que deve aparecer numa mensagem. `nome` continua
    // existindo porque às vezes o cadastro completo é justamente o certo.
    nomeCurto: lead.nomeCurto || lead.nome || '',
    nome: lead.nome || '',
    primeiroNome: primeiro,
    cidade: lead.cidade || '',
    bairro: lead.bairro || '',
    categoria: lead.categoria || '',
    endereco: lead.endereco || '',
    // O link do site que já foi montado para aquele lead. É o que a abordagem
    // entrega antes de pedir qualquer coisa, então vale mais que o texto.
    demoUrl: lead.demoUrl || '',
    site: lead.site || '',
    avaliacoes: String(lead.avaliacoes ?? 0),
    nota: String(lead.nota || '—'),
  };
  return String(texto || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (bruto, chave) =>
    Object.hasOwn(valores, chave) ? valores[chave] : bruto,
  );
}

/**
 * Sorteia uma das variações de texto de um modelo.
 *
 * Existe para a fila não mandar a mensagem idêntica quinze vezes seguidas —
 * texto repetido em massa é justamente o padrão que o WhatsApp reconhece e
 * bloqueia. Aceita string solta (modelo sem variação, compatibilidade com
 * quem já chamava `enfileirar` assim) ou lista. `rng` é injetável só para o
 * autoteste conseguir fixar qual variação sai.
 */
export function sortearTexto(textos, rng = Math.random) {
  const lista = (Array.isArray(textos) ? textos : [textos]).filter((t) => String(t || '').trim());
  if (!lista.length) return '';
  const indice = Math.min(lista.length - 1, Math.floor(rng() * lista.length));
  return lista[indice];
}

function comOptOut(texto) {
  const aviso = db.configuracoes.textoOptOut?.trim();
  if (!aviso) return texto;
  return texto.includes(aviso) ? texto : `${texto}\n\n${aviso}`;
}

function minutosDoDia(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** A janela existe para não mandar mensagem comercial de madrugada. */
export function dentroDaJanela(agora = new Date()) {
  const { janelaInicio, janelaFim, apenasDiasUteis } = db.configuracoes;
  const dia = agora.getDay();
  if (apenasDiasUteis && (dia === 0 || dia === 6)) return false;
  const atual = agora.getHours() * 60 + agora.getMinutes();
  return atual >= minutosDoDia(janelaInicio) && atual < minutosDoDia(janelaFim);
}

function sorteioIntervalo() {
  const { intervaloMinSeg, intervaloMaxSeg } = db.configuracoes;
  const min = Math.max(5, Number(intervaloMinSeg) || 40);
  const max = Math.max(min, Number(intervaloMaxSeg) || 60);
  return (min + Math.random() * (max - min)) * 1000;
}

/**
 * Coloca leads na fila. Devolve o que entrou e o que foi recusado, com motivo —
 * o front mostra isso para o responsável saber por que um lead não vai receber nada.
 *
 * `textoModelo` aceita uma string (um texto só) ou uma lista de até três
 * variações — cada lead sorteia a sua na hora de entrar na fila.
 */
export function enfileirar(leadIds, textoModelo, { incluirJaContatados = false } = {}) {
  const aceitos = [];
  const recusados = [];

  for (const id of leadIds) {
    const lead = db.leads[id];
    if (!lead) {
      recusados.push({ id, motivo: 'Não está mais na base.' });
      continue;
    }
    const tel = normalizarTelefone(lead.telefone);
    if (!tel) {
      recusados.push({ id, nome: lead.nome, motivo: 'Sem telefone brasileiro válido.' });
      continue;
    }
    if (!tel.movel) {
      recusados.push({ id, nome: lead.nome, motivo: 'Telefone fixo, não tem WhatsApp.' });
      continue;
    }
    if (db.optout.includes(tel.e164)) {
      recusados.push({ id, nome: lead.nome, motivo: 'Pediu descadastro.' });
      continue;
    }
    if (db.fila.some((i) => i.leadId === id && i.status === 'pendente')) {
      recusados.push({ id, nome: lead.nome, motivo: 'Já está na fila.' });
      continue;
    }
    // A guarda que faltava. Antes só olhava a fila pendente, então quem já
    // tinha recebido voltava para o disparo se fosse marcado de novo — e a
    // mesma pessoa receber a mesma abordagem duas vezes é o caminho curto
    // para a denúncia.
    if (lead.contatadoEm && !incluirJaContatados) {
      const quando = new Date(lead.contatadoEm).toLocaleDateString('pt-BR');
      recusados.push({ id, nome: lead.nome, motivo: `Já recebeu em ${quando}.` });
      continue;
    }
    // Sorteia a variação antes de checar: cada lead pode cair numa frase
    // diferente, e é a frase sorteada que precisa ter o que o lead tem.
    const textoEscolhido = sortearTexto(textoModelo);

    // O modelo promete um link que este lead não tem. Deixar sair mandaria uma
    // frase truncada para alguém que nunca mais abre a conversa.
    const faltando = faltaParaMensagem(textoEscolhido, lead);
    if (faltando.length) {
      recusados.push({
        id,
        nome: lead.nome,
        motivo: `O modelo usa {{${faltando[0]}}} e este lead não tem. Monte o site antes.`,
      });
      continue;
    }

    lead.jid = tel.jid;
    const item = {
      id: `f_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      leadId: id,
      jid: tel.jid,
      texto: comOptOut(renderizar(textoEscolhido, lead)),
      status: 'pendente',
      tentativas: 0,
      criadoEm: new Date().toISOString(),
    };
    db.fila.push(item);
    aceitos.push(item);
  }

  salvar();
  return { aceitos, recusados };
}

export function situacaoFila() {
  const pendentes = db.fila.filter((i) => i.status === 'pendente').length;
  const jaSairam = db.fila.filter((i) => i.status === 'enviado').length;
  const comErro = db.fila.filter((i) => i.status === 'erro').length;
  const enviados = enviosHoje();
  return {
    pendentes,
    jaSairam,
    comErro,
    enviadosHoje: enviados,
    tetoDiario: db.configuracoes.tetoDiario,
    restamHoje: Math.max(0, db.configuracoes.tetoDiario - enviados),
    ligada: !!db.esteira.ligada,
    ligadaEm: db.esteira.ligadaEm,
    dentroDaJanela: dentroDaJanela(),
    conectado: conectado(),
    proximoEnvioEm: proximoEnvioEm ? new Date(proximoEnvioEm).toISOString() : null,
    ultimoErro,
  };
}

/**
 * Liga ou desliga a esteira.
 *
 * Ligar não dispara na hora: o primeiro envio ainda espera o intervalo
 * sorteado, a janela de horário e o teto do dia. Desligar para na próxima
 * mensagem, nunca no meio de uma.
 */
export function ligar(valor) {
  db.esteira.ligada = !!valor;
  db.esteira.ligadaEm = valor ? new Date().toISOString() : null;
  proximoEnvioEm = valor ? Date.now() + sorteioIntervalo() : 0;
  db.esteira.proximoEnvioEm = proximoEnvioEm || null;
  salvar();
  return situacaoFila();
}

/**
 * Recalcula o intervalo de espera na subida do processo, quando a esteira já
 * estava ligada. Sem isto, reiniciar o servidor zera `proximoEnvioEm` em
 * memória (a variável nasce em 0) e o primeiro `tick()` dispara assim que o
 * WhatsApp reconectar, pulando o intervalo sorteado — exatamente o padrão de
 * rajada que o WhatsApp bloqueia. Chamado uma vez por `iniciarFila()`.
 */
export function recalcularProximoEnvio() {
  if (!db.esteira.ligada) return;
  proximoEnvioEm = Date.now() + sorteioIntervalo();
  db.esteira.proximoEnvioEm = proximoEnvioEm;
  salvar();
}

export function limparFila() {
  db.fila = db.fila.filter((i) => i.status !== 'pendente');
  salvar();
  return situacaoFila();
}

/**
 * Tira da lista o que já saiu e o que falhou, deixando só o que ainda vai
 * sair. O histórico de quem recebeu não se perde: ele vive no lead, em
 * `contatadoEm`, que é o que impede o reenvio.
 */
export function limparConcluidos() {
  const antes = db.fila.length;
  db.fila = db.fila.filter((i) => i.status === 'pendente');
  salvar();
  return { removidos: antes - db.fila.length, ...situacaoFila() };
}

async function tick() {
  if (!db.esteira.ligada || !conectado()) return;
  if (Date.now() < proximoEnvioEm) return;
  if (!dentroDaJanela()) return;
  if (enviosHoje() >= db.configuracoes.tetoDiario) return;

  const item = db.fila.find((i) => i.status === 'pendente');
  if (!item) return;

  const numero = item.jid.replace(/@.*/, '');
  if (db.optout.includes(numero)) {
    item.status = 'cancelado';
    item.erro = 'Contato pediu descadastro.';
    salvar();
    return;
  }

  // Marcado antes do await para que um tick concorrente não pegue o mesmo item.
  item.status = 'enviando';

  try {
    // Pergunta ao WhatsApp o endereço real antes de mandar. Sem isto o envio
    // morre em "No LID for user" desde a migração de endereçamento.
    const destino = await resolverDestino(item.jid);
    if (!destino) {
      // Número que não existe no WhatsApp não é erro temporário: tentar de
      // novo a cada três minutos só queima a esteira.
      item.status = 'erro';
      item.erro = 'Esse número não tem WhatsApp.';
      const semZap = db.leads[item.leadId];
      if (semZap) {
        semZap.temWhatsapp = false;
        semZap.atualizadoEm = new Date().toISOString();
      }
      ultimoErro = null;
      salvar();
      return;
    }

    await enviar(destino, item.texto);
    item.status = 'enviado';
    item.enviadoEm = new Date().toISOString();
    registrarEnvio(item.leadId);
    registrarMensagem(item.leadId, 'saida', item.texto);

    const lead = db.leads[item.leadId];
    if (lead) {
      lead.contatadoEm = item.enviadoEm;
      lead.atualizadoEm = item.enviadoEm;
      if (lead.estagio === 'novo') lead.estagio = 'contatado';
    }
    ultimoErro = null;
  } catch (erro) {
    item.tentativas += 1;
    // A mensagem do WhatsApp vem com pilha e URL de script dentro. O que
    // interessa é a primeira linha; o resto vai para o log.
    const curto = String(erro.message || '').split('\n')[0].slice(0, 120);
    item.erro = curto;
    // Três tentativas e o item sai da fila, para não travar a esteira inteira
    // num número inválido.
    item.status = item.tentativas >= 3 ? 'erro' : 'pendente';
    ultimoErro = curto;
    console.error('[fila]', item.jid, erro.message);
  }

  proximoEnvioEm = Date.now() + sorteioIntervalo();
  db.esteira.proximoEnvioEm = proximoEnvioEm;
  salvar();
}

export function iniciarFila() {
  if (timer) return;
  // Disparo é ação com consequência: toda sessão começa parada, mesmo que a
  // anterior tenha terminado com a esteira ligada. Ligar é sempre um clique.
  if (db.esteira.ligada) {
    db.esteira.ligada = false;
    db.esteira.ligadaEm = null;
    db.esteira.proximoEnvioEm = null;
    salvar();
    console.log('  O disparo estava ligado na sessão anterior e foi desligado. Ligue de novo se quiser retomar.');
  }
  recalcularProximoEnvio();
  timer = setInterval(() => {
    tick().catch((erro) => {
      ultimoErro = erro.message;
    });
  }, INTERVALO_TICK);
  timer.unref?.();
}
