// Agendamento de busca e de campanha por data e hora.
//
// Um agendamento de busca garimpa sozinho e já pontua. Um de campanha pega os
// leads que passam no critério e joga na fila — a fila continua respeitando o
// intervalo entre mensagens e o teto diário, então agendar não fura o ritmo.

import { db, salvar } from './store.js';
import { buscar } from './places.js';
import { importar, listar } from './leads.js';
import { enfileirar } from './fila.js';

const INTERVALO_TICK = 30000;
let timer = null;

export function criar({ tipo, quando, repetir = 'nao', payload = {} }) {
  if (!['busca', 'campanha'].includes(tipo)) throw new Error(`Tipo inválido: ${tipo}`);
  if (!quando || Number.isNaN(Date.parse(quando))) throw new Error('Data e hora inválidas.');

  const item = {
    id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    tipo,
    quando: new Date(quando).toISOString(),
    repetir,
    payload,
    status: 'pendente',
    criadoEm: new Date().toISOString(),
  };
  db.agendamentos.push(item);
  salvar();
  return item;
}

export function remover(id) {
  db.agendamentos = db.agendamentos.filter((a) => a.id !== id);
  salvar();
}

function reagendar(item) {
  const passo = { diario: 1, semanal: 7 }[item.repetir];
  if (!passo) {
    item.status = 'feito';
    return;
  }
  const proximo = new Date(item.quando);
  proximo.setDate(proximo.getDate() + passo);
  item.quando = proximo.toISOString();
  item.status = 'pendente';
}

/**
 * Escolhe a próxima categoria de uma lista rotativa e já avança o índice.
 *
 * Separada de `executarBusca` para o autoteste conferir a rotação sem rede: é
 * lógica pura, o índice é o único estado, e `payload` é mutado por referência
 * — quem chama grava o item depois.
 */
export function proximaCategoria(payload) {
  const lista = Array.isArray(payload.categorias) && payload.categorias.length
    ? payload.categorias
    : [payload.termo];
  const indice = (((Number(payload.indice) || 0) % lista.length) + lista.length) % lista.length;
  payload.indice = (indice + 1) % lista.length;
  return lista[indice];
}

/**
 * Busca agendada, somando o resultado de uma ou mais cidades na mesma rodada.
 *
 * Reaproveita a deduplicação que já existe em `importar()` — o mesmo
 * estabelecimento achado em duas cidades, ou já presente na base, entra uma
 * vez só. Não usa `regioes` por ponto de mapa como o `/api/buscar` da tela:
 * o agendamento roda sem ninguém ali para fincar o círculo, então a região
 * aqui é a cidade em texto.
 */
async function executarBusca(payload) {
  const chave = db.configuracoes.googleApiKey || process.env.GOOGLE_MAPS_API_KEY;
  const termo = proximaCategoria(payload);
  const cidades = Array.isArray(payload.cidades) && payload.cidades.length
    ? payload.cidades
    : [payload.cidade || ''];

  const porId = new Map();
  let requisicoes = 0;
  for (const cidade of cidades) {
    const r = await buscar({ chave, termo, cidade, maximo: payload.maximo || 40 });
    requisicoes += r.requisicoes;
    for (const lead of r.resultados) {
      if (!porId.has(lead.id)) porId.set(lead.id, lead);
    }
  }

  const resumo = importar([...porId.values()], 'agendamento');
  db.buscas.push({
    ts: new Date().toISOString(),
    origem: 'agendamento',
    termo,
    cidades,
    requisicoes,
    ...resumo,
  });
  return { termo, cidades, requisicoes, ...resumo };
}

/** Exportado para o autoteste chamar direto, sem esperar o `setInterval`. */
export async function executar(item) {
  if (item.tipo === 'busca') return executarBusca(item.payload);

  const { texto, textos, filtro = {} } = item.payload;
  const limite = Number(filtro.limite) || 20;
  const alvos = listar(filtro)
    .filter((l) => l.temWhatsapp && !l.optout && l.estagio === 'novo')
    .slice(0, limite)
    .map((l) => l.id);
  const { aceitos, recusados } = enfileirar(alvos, textos?.length ? textos : texto);
  return { enfileirados: aceitos.length, recusados: recusados.length };
}

async function tick() {
  const agora = Date.now();
  for (const item of db.agendamentos) {
    if (item.status !== 'pendente' || Date.parse(item.quando) > agora) continue;
    item.status = 'rodando';
    try {
      item.resultado = await executar(item);
      item.erro = null;
    } catch (erro) {
      item.erro = erro.message;
      item.status = 'erro';
      salvar();
      continue;
    }
    item.executadoEm = new Date().toISOString();
    reagendar(item);
    salvar();
  }
}

export function iniciarAgenda() {
  if (timer) return;
  timer = setInterval(() => {
    tick().catch((erro) => console.error('[agenda]', erro.message));
  }, INTERVALO_TICK);
  timer.unref?.();
}
