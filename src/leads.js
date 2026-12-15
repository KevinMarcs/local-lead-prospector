// Regras de lead: importação com deduplicação, atualização e CSV.

import { db, ESTAGIOS, salvar } from './store.js';
import { pontuar } from './score.js';
import { normalizarTelefone } from './phone.js';
import { nomeDeTratamento, pareceAutonomo } from './nome.js';

const COLUNAS = [
  'id', 'nome', 'nomeCurto', 'categoria', 'telefone', 'site', 'tipoSite', 'score', 'estagio',
  'cidade', 'bairro', 'uf', 'endereco', 'nota', 'avaliacoes', 'mapsUrl',
  'instagram', 'email', 'demoUrl', 'notas', 'origem', 'criadoEm', 'contatadoEm',
  'favorito', 'sitePronto', 'siteStatus', 'siteConferidoEm', 'autonomo', 'reuniaoEm',
];

function indicePorTelefone() {
  const indice = new Map();
  for (const lead of Object.values(db.leads)) {
    const tel = normalizarTelefone(lead.telefone);
    if (tel) indice.set(tel.e164, lead.id);
  }
  return indice;
}

/** Aplica a pontuação e devolve o próprio lead, já normalizado. */
export function recalcular(lead) {
  // O nome de tratamento é recalculado a cada importação, exceto quando o
  // responsável corrigiu na mão: correção manual vence heurística, sempre.
  if (!lead.nomeEditado) lead.nomeCurto = nomeDeTratamento(lead.nome, lead.cidade);
  const { score, tipoSite } = pontuar(lead);
  lead.score = score;
  lead.tipoSite = tipoSite;
  const tel = normalizarTelefone(lead.telefone);
  lead.jid = tel?.jid || null;
  lead.temWhatsapp = !!tel?.movel;
  // Recorte, não nota: autônomo não é lead melhor nem pior, e por isso o selo
  // fica fora da pontuação. Sai do nome do Google, não do de tratamento, porque
  // a limpeza já tirou de lá justamente a forma jurídica que serve de sinal.
  lead.autonomo = pareceAutonomo(lead.nome);
  return lead;
}

/**
 * Preenche, uma vez, o campo que passou a existir depois de o lead ser gravado.
 *
 * `recalcular` só roda na importação e na edição, então lead antigo fica sem o
 * campo novo até alguém encostar nele — e o filtro de autônomos abria vazio numa
 * base de 216 leads, parecendo quebrado quando só estava em branco.
 *
 * Escreve **apenas** o campo faltante, de propósito. Rodar o `recalcular` inteiro
 * aqui recomputaria nome de tratamento e pontuação de toda a base de uma vez, e
 * mudança silenciosa de score é o tipo de coisa que ninguém pediu.
 */
export function preencherAutonomo() {
  const alvos = Object.values(db.leads).filter((l) => l.autonomo === undefined);
  if (!alvos.length) return 0;
  for (const lead of alvos) lead.autonomo = pareceAutonomo(lead.nome);
  salvar();
  return alvos.length;
}

/**
 * Importa resultados de busca. Lead repetido não vira lead novo: os dados do
 * Google são atualizados, mas estágio, notas e histórico são preservados.
 */
export function importar(resultados, origem = 'busca') {
  const porTelefone = indicePorTelefone();
  let novos = 0;
  let atualizados = 0;

  for (const cru of resultados) {
    const tel = normalizarTelefone(cru.telefone);
    const idExistente = db.leads[cru.id] ? cru.id : (tel && porTelefone.get(tel.e164)) || null;

    if (idExistente) {
      const lead = db.leads[idExistente];
      // Só os campos que vêm do Google. Estágio e notas são do responsável.
      Object.assign(lead, {
        nome: cru.nome || lead.nome,
        endereco: cru.endereco || lead.endereco,
        cidade: cru.cidade || lead.cidade,
        bairro: cru.bairro || lead.bairro,
        uf: cru.uf || lead.uf,
        telefone: cru.telefone || lead.telefone,
        site: cru.site ?? lead.site,
        nota: cru.nota ?? lead.nota,
        avaliacoes: cru.avaliacoes ?? lead.avaliacoes,
        mapsUrl: cru.mapsUrl || lead.mapsUrl,
        categoria: cru.categoria || lead.categoria,
        situacao: cru.situacao || lead.situacao,
        // Veredicto de site vindo da busca é mais novo que o guardado, então
        // vence. Sem isso, a conferência que a busca acabou de fazer se perdia
        // na importação e o lead voltava a valer o palpite antigo.
        ...(cru.siteStatus
          ? {
              siteStatus: cru.siteStatus,
              siteDetalhe: cru.siteDetalhe || '',
              siteConferido: cru.siteConferido || cru.site || '',
              siteConferidoEm: cru.siteConferidoEm || new Date().toISOString(),
            }
          : {}),
        atualizadoEm: new Date().toISOString(),
      });
      // Endereço novo invalida a conferência: o veredicto era sobre o site
      // anterior, e mantê-lo daria a este uma pontuação que ninguém verificou.
      if (lead.siteStatus && lead.siteConferido !== lead.site) {
        lead.siteStatus = '';
        lead.siteDetalhe = '';
        lead.siteConferidoEm = '';
      }
      recalcular(lead);
      atualizados += 1;
      continue;
    }

    const agora = new Date().toISOString();
    const lead = recalcular({
      ...cru,
      // Planilha que já traz estágio e observação não perde esse trabalho.
      estagio: ESTAGIOS.includes(cru.estagio) ? cru.estagio : 'novo',
      notas: cru.notas || '',
      origem,
      respondeu: false,
      criadoEm: agora,
      atualizadoEm: agora,
    });
    db.leads[lead.id] = lead;
    if (tel) porTelefone.set(tel.e164, lead.id);
    novos += 1;
  }

  salvar();
  return { novos, atualizados, total: Object.keys(db.leads).length };
}

export function atualizar(id, campos) {
  const lead = db.leads[id];
  if (!lead) return null;
  for (const chave of [
    'estagio', 'notas', 'telefone', 'site', 'nome', 'cidade', 'bairro',
    'categoria', 'instagram', 'email', 'demoUrl',
  ]) {
    if (chave in campos) lead[chave] = campos[chave];
  }
  // A estrela. Vem do navegador como booleano e é o único critério da lista de
  // favoritos, então entra coagida: string vazia do CSV não pode virar favorito.
  if ('favorito' in campos) lead.favorito = !!campos.favorito;
  // Site entregue. Vive dentro do favorito: marca quem já virou cliente e sai
  // da lista de quem ainda espera abordagem.
  if ('sitePronto' in campos) lead.sitePronto = !!campos.sitePronto;
  if ('siteStatus' in campos) {
    lead.siteStatus = campos.siteStatus || '';
    lead.siteDetalhe = campos.siteDetalhe || '';
    lead.siteConferidoEm = campos.siteStatus ? new Date().toISOString() : '';
    // A URL conferida fica gravada: se o Google trocar o endereço depois, o
    // veredicto velho passa a ser sobre outro site e tem que ser descartado.
    lead.siteConferido = lead.site || '';
  }
  if ('nomeCurto' in campos) {
    const escolhido = String(campos.nomeCurto || '').trim();
    // Campo esvaziado volta a seguir a heurística, em vez de ficar em branco.
    lead.nomeEditado = !!escolhido;
    lead.nomeCurto = escolhido;
  }
  if (campos.estagio && !ESTAGIOS.includes(campos.estagio)) {
    throw new Error(`Estágio inválido: ${campos.estagio}`);
  }
  // Reunião marcada. Data e hora, ou nulo para desmarcar — não muda o
  // estágio sozinho, é registro à parte de quando a conversa virou reunião.
  if ('reuniaoEm' in campos) {
    const bruto = campos.reuniaoEm;
    if (!bruto) {
      lead.reuniaoEm = null;
    } else {
      const data = new Date(bruto);
      if (Number.isNaN(data.getTime())) throw new Error(`Data de reunião inválida: ${bruto}`);
      lead.reuniaoEm = data.toISOString();
    }
  }
  lead.atualizadoEm = new Date().toISOString();
  recalcular(lead);
  salvar();
  return lead;
}

export function remover(ids) {
  for (const id of ids) delete db.leads[id];
  db.fila = db.fila.filter((i) => !ids.includes(i.leadId) || i.status !== 'pendente');
  salvar();
  return Object.keys(db.leads).length;
}

export function listar({
  busca = '',
  estagio = '',
  categoria = '',
  cidade = '',
  scoreMin = 0,
  scoreMax = 100,
  semSite = false,
  comWhatsapp = false,
  semContato = false,
  favoritos = false,
  sitePronto = '',
  soAutonomos = false,
} = {}) {
  const termo = busca.trim().toLowerCase();
  return Object.values(db.leads)
    .filter((l) => {
      if (estagio && l.estagio !== estagio) return false;
      if (categoria && (l.buscadoPor || l.categoria) !== categoria) return false;
      if (cidade && (l.cidade || '') !== cidade) return false;
      // Quem já recebeu mensagem não deve voltar para a fila por descuido.
      if (semContato && l.contatadoEm) return false;
      if (l.score < scoreMin || l.score > scoreMax) return false;
      if (semSite && l.tipoSite === 'proprio') return false;
      if (comWhatsapp && !l.temWhatsapp) return false;
      if (favoritos && !l.favorito) return false;
      // 'sim' e 'nao' separam quem já tem site entregue de quem ainda espera.
      // Vazio não filtra nada, que é como a tela de Leads abre.
      if (sitePronto === 'sim' && !l.sitePronto) return false;
      if (sitePronto === 'nao' && l.sitePronto) return false;
      if (soAutonomos && !l.autonomo) return false;
      if (!termo) return true;
      return [l.nome, l.nomeCurto, l.cidade, l.bairro, l.categoria, l.telefone, l.notas]
        .join(' ')
        .toLowerCase()
        .includes(termo);
    })
    .sort((a, b) => b.score - a.score || a.nome.localeCompare(b.nome));
}

function escapar(valor) {
  const texto = valor == null ? '' : String(valor);
  return /[",\n;]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

export function paraCsv(leads) {
  const linhas = [COLUNAS.join(';')];
  for (const lead of leads) {
    linhas.push(COLUNAS.map((c) => escapar(lead[c])).join(';'));
  }
  return `﻿${linhas.join('\r\n')}`;
}

/**
 * O que existe na base para preencher os filtros.
 *
 * Sai daqui e não do catálogo: filtro que oferece 341 categorias onde só 12
 * têm lead é ruído, e o mesmo vale para cidade. O total ao lado de cada opção
 * evita o clique que devolve lista vazia.
 */
function contar(campo) {
  const conta = new Map();
  for (const lead of Object.values(db.leads)) {
    const v = String(campo(lead) || '').trim();
    if (v) conta.set(v, (conta.get(v) || 0) + 1);
  }
  return [...conta.entries()]
    .map(([valor, total]) => ({ valor, total }))
    .sort((a, b) => b.total - a.total || a.valor.localeCompare(b.valor));
}

export function facetas() {
  return {
    categorias: contar((l) => l.buscadoPor || l.categoria),
    cidades: contar((l) => l.cidade),
    estagios: contar((l) => l.estagio),
  };
}

/**
 * Cadastra um lead na mão.
 *
 * Existe para indicação, cartão recebido e empresa que não está no Maps — o
 * caminho por onde entra o lead que costuma ser o melhor de todos.
 */
export function criarManual(campos = {}) {
  const nome = String(campos.nome || '').trim();
  if (!nome) throw new Error('O nome da empresa é obrigatório.');

  const tel = normalizarTelefone(campos.telefone);
  const agora = new Date().toISOString();
  // Quem veio do Google traz o identificador da ficha e o guarda: é ele que
  // evita o mesmo estabelecimento entrar duas vezes quando o garimpo passar
  // por cima dele depois, e o telefone sozinho não cobre quem não tem telefone.
  const id =
    String(campos.id || '').trim() || (tel ? `tel_${tel.e164}` : `man_${Date.now().toString(36)}`);
  if (db.leads[id]) {
    const dono = db.leads[id];
    throw new Error(`Esse lead já está na base, em "${dono.nomeCurto || dono.nome}".`);
  }
  const existente = tel
    ? Object.values(db.leads).find((l) => normalizarTelefone(l.telefone)?.e164 === tel.e164)
    : null;
  if (existente) {
    throw new Error(`Esse telefone já está na base, em "${existente.nomeCurto || existente.nome}".`);
  }

  const lead = recalcular({
    id,
    nome,
    telefone: campos.telefone || '',
    site: campos.site || '',
    instagram: campos.instagram || '',
    email: campos.email || '',
    demoUrl: campos.demoUrl || '',
    cidade: campos.cidade || '',
    bairro: campos.bairro || '',
    uf: campos.uf || '',
    endereco: campos.endereco || '',
    categoria: campos.categoria || '',
    nota: Number(campos.nota) || 0,
    avaliacoes: Number(campos.avaliacoes) || 0,
    mapsUrl: campos.mapsUrl || '',
    lat: campos.lat ?? null,
    lng: campos.lng ?? null,
    situacao: campos.situacao || 'OPERATIONAL',
    estagio: campos.estagio || 'novo',
    notas: campos.notas || '',
    origem: campos.origem || 'manual',
    respondeu: false,
    criadoEm: agora,
    atualizadoEm: agora,
  });
  db.leads[lead.id] = lead;
  salvar();
  return lead;
}

/** Parser de CSV pequeno o bastante para não justificar dependência. */
export function deCsv(texto) {
  const limpo = texto.replace(/^﻿/, '');
  const separador = (limpo.split('\n')[0].match(/;/g) || []).length >= 1 ? ';' : ',';
  const linhas = [];
  let campo = '';
  let linha = [];
  let dentroDeAspas = false;

  for (let i = 0; i < limpo.length; i += 1) {
    const c = limpo[i];
    if (dentroDeAspas) {
      if (c === '"' && limpo[i + 1] === '"') {
        campo += '"';
        i += 1;
      } else if (c === '"') {
        dentroDeAspas = false;
      } else {
        campo += c;
      }
    } else if (c === '"') {
      dentroDeAspas = true;
    } else if (c === separador) {
      linha.push(campo);
      campo = '';
    } else if (c === '\n') {
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = '';
    } else if (c !== '\r') {
      campo += c;
    }
  }
  if (campo || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }

  const cabecalho = (linhas.shift() || []).map((h) => h.trim());
  return linhas
    .filter((l) => l.some((v) => v.trim()))
    .map((l) => Object.fromEntries(cabecalho.map((h, i) => [h, (l[i] ?? '').trim()])));
}

/** Importa CSV externo. Sem id, gera um a partir do telefone ou do nome. */
export function importarCsv(texto) {
  const linhas = deCsv(texto);
  const resultados = linhas.map((linha) => {
    const telefone = linha.telefone || linha.Telefone || linha.phone || '';
    const nome = linha.nome || linha.Nome || linha.name || '(sem nome)';
    const tel = normalizarTelefone(telefone);
    return {
      id: linha.id || (tel ? `tel_${tel.e164}` : `csv_${nome.toLowerCase().replace(/\W+/g, '-')}`),
      nome,
      telefone,
      site: linha.site || linha.Site || linha.website || '',
      cidade: linha.cidade || linha.Cidade || '',
      bairro: linha.bairro || linha.Bairro || '',
      uf: linha.uf || linha.UF || '',
      endereco: linha.endereco || linha.Endereco || '',
      categoria: linha.categoria || linha.Categoria || '',
      nota: Number(String(linha.nota || 0).replace(',', '.')) || 0,
      avaliacoes: Number(linha.avaliacoes || 0) || 0,
      mapsUrl: linha.mapsUrl || '',
      instagram: linha.instagram || linha.Instagram || '',
      email: linha.email || linha.Email || linha['e-mail'] || '',
      demoUrl: linha.demoUrl || '',
      notas: linha.notas || linha.Notas || linha.observacao || '',
      estagio: linha.estagio || linha.Estagio || '',
      favorito: String(linha.favorito || '').toLowerCase() === 'true',
      sitePronto: String(linha.sitePronto || '').toLowerCase() === 'true',
      reuniaoEm: linha.reuniaoEm || null,
      situacao: 'OPERATIONAL',
    };
  });
  return importar(resultados, 'csv');
}
