// WhatsApp pela API oficial da Meta (Cloud API).
//
// Segundo canal do atendente, ao lado do `whatsapp.js` (WhatsApp Web, não
// oficial). A Meta entrega cada mensagem recebida num webhook HTTP e recebe o
// envio numa chamada REST; não existe sessão, QR nem Chrome. O que entra por
// aqui fica marcado com `canal: 'cloud'` em `db.contatos`, e é essa marca que
// faz a resposta do atendente voltar pelo mesmo caminho.
//
// Configuração, toda por variável de ambiente (nunca no banco nem em arquivo
// versionado):
//   META_TOKEN            token permanente de usuário do sistema
//   META_PHONE_NUMBER_ID  id do número (de teste ou real) na conta
//   META_APP_SECRET       "Chave secreta do app", valida a assinatura do webhook
//   META_VERIFY_TOKEN     sequência inventada; a Meta ecoa na verificação do
//                         webhook e ela também compõe o caminho da rota

import crypto from 'node:crypto';
import { db, registrarMensagem, salvar } from './store.js';
import { normalizarTelefone } from './phone.js';

const VERSAO_API = 'v22.0';

let buscar = globalThis.fetch;

/** Só para o selftest: troca o `fetch` por um falso. */
export function usarFetchFalso(falso) {
  buscar = falso || globalThis.fetch;
}

function ambiente() {
  return {
    token: process.env.META_TOKEN || '',
    phoneNumberId: process.env.META_PHONE_NUMBER_ID || '',
    appSecret: process.env.META_APP_SECRET || '',
    verifyToken: process.env.META_VERIFY_TOKEN || '',
  };
}

/** Configurado = dá para receber e responder. Sem os quatro, a rota nem sobe. */
export function configurado() {
  const env = ambiente();
  return Boolean(env.token && env.phoneNumberId && env.appSecret && env.verifyToken);
}

export function verifyToken() {
  return ambiente().verifyToken;
}

/** Conversa que chegou pela Cloud API responde pela Cloud API. */
export function ehCanalCloud(alvo) {
  return db.contatos?.[alvo]?.canal === 'cloud';
}

/**
 * `X-Hub-Signature-256` é HMAC-SHA256 do corpo cru com a chave secreta do
 * app. Sem isso qualquer um que descubra a URL injeta "mensagem recebida".
 * Falha fechada: sem segredo configurado, nada é aceito.
 */
export function assinaturaConfere(corpoCru, cabecalho, appSecret = ambiente().appSecret) {
  if (!appSecret || !corpoCru || !cabecalho) return false;
  const esperado = 'sha256=' + crypto.createHmac('sha256', appSecret).update(corpoCru).digest('hex');
  const a = Buffer.from(esperado);
  const b = Buffer.from(String(cabecalho));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Tira do corpo do webhook só o que o atendente entende: texto e áudio, com o
 * telefone de quem mandou e o nome de perfil. Recibos de entrega e leitura
 * (`statuses`) e tipos que não tratamos (imagem, figurinha, reação) ficam de
 * fora — o corpo é da Meta, mas o conteúdo é do remetente, e nada dele vira
 * instrução.
 */
export function extrairMensagens(corpo) {
  const saida = [];
  for (const entrada of corpo?.entry || []) {
    for (const mudanca of entrada.changes || []) {
      const valor = mudanca.value || {};
      if (mudanca.field !== 'messages' || !Array.isArray(valor.messages)) continue;
      const nomes = new Map((valor.contacts || []).map((c) => [c.wa_id, c.profile?.name || '']));
      for (const m of valor.messages) {
        const tipo = m.type === 'text' ? 'texto' : m.type === 'audio' ? 'audio' : null;
        if (!tipo) continue;
        saida.push({
          id: m.id,
          de: String(m.from || ''),
          nome: nomes.get(m.from) || '',
          tipo,
          texto: tipo === 'texto' ? String(m.text?.body || '') : '',
        });
      }
    }
  }
  return saida;
}

// Cada mensagem chega com id, e a Meta reentrega quando o webhook demora a
// responder 200. Lembrar os últimos ids evita responder duas vezes ao mesmo
// "oi". ponytail: só em memória; reinício no meio de uma reentrega vale uma
// resposta repetida, não um bug de dado.
const idsVistos = new Set();
function jaVisto(id) {
  if (!id) return false;
  if (idsVistos.has(id)) return true;
  idsVistos.add(id);
  if (idsVistos.size > 500) idsVistos.delete(idsVistos.values().next().value);
  return false;
}

/**
 * Entrega cada mensagem do webhook ao mesmo funil de entrada do WhatsApp Web
 * (`entradaDeContato`): mesmo registro, mesmo opt-out, mesmo atendente. Só o
 * "quem mandou" muda de forma — aqui o telefone já vem pronto, sem LID.
 */
export async function tratarWebhook(corpo) {
  const whatsapp = await import('./whatsapp.js');
  let tratadas = 0;
  for (const m of extrairMensagens(corpo)) {
    if (jaVisto(m.id)) continue;
    const tel = normalizarTelefone(m.de);
    const quem = { jid: tel ? tel.jid : `${m.de}@c.us`, numero: tel?.e164 || m.de, nome: m.nome };
    await whatsapp.entradaDeContato(quem, { tipo: m.tipo, texto: m.texto, canal: 'cloud' });
    tratadas += 1;
  }
  return tratadas;
}

/**
 * Texto livre para um número. Só vale dentro da janela de 24h aberta pela
 * última mensagem do cliente; fora dela a Meta exige template aprovado, e
 * isso devolve erro 131047 — que sobe daqui como exceção, para o atendente
 * marcar a conversa como precisando de humano em vez de fingir que mandou.
 */
export async function enviar(numeroOuJid, texto) {
  const env = ambiente();
  if (!configurado()) throw new Error('Cloud API não configurada (.env).');
  const para = String(numeroOuJid).replace(/@.*$/, '').replace(/\D/g, '');
  const resposta = await buscar(`https://graph.facebook.com/${VERSAO_API}/${env.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: para, type: 'text', text: { body: texto } }),
  });
  if (!resposta.ok) {
    let detalhe = '';
    try {
      const erro = await resposta.json();
      detalhe = erro?.error?.message || '';
    } catch {
      /* corpo não é JSON */
    }
    throw new Error(`Cloud API respondeu ${resposta.status}${detalhe ? ': ' + detalhe : ''}`);
  }
  return resposta.json();
}

/** Guarda a saída no histórico da conversa, do jeito que o `whatsapp.js` faz. */
export function registrarSaida(alvo, texto, extra = {}) {
  registrarMensagem(alvo, 'saida', texto, new Date(), { canal: 'cloud', ...extra });
  salvar();
}
