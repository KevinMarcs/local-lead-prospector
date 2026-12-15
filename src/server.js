// Servidor local do sistema de prospecção.
//
// Serve a interface e faz as duas coisas que o navegador não pode fazer
// sozinho: guardar a chave do Google fora do front e falar com o WhatsApp.

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import express from 'express';

import {
  PASTA_DADOS,
  db,
  ESTAGIOS,
  MASCARA,
  aplicarConfiguracoes,
  cotaAtual,
  migrarConta,
  migrarChaveGoogle,
  registrarMensagem,
  registrarRequisicoes,
  salvar,
} from './store.js';
import { classificarSite, pontuar, SITE_PROPRIO } from './score.js';
import { conferirVarios, ESPERA_NA_BUSCA, SITE_QUEBRADO } from './site.js';
import { buscar, buscarPorLink, testarChave } from './places.js';
import * as leads from './leads.js';
import * as fila from './fila.js';
import * as agenda from './agenda.js';
import * as whatsapp from './whatsapp.js';
import * as atendente from './atendente.js';
import * as cloud from './cloud.js';
import { formatarBR, normalizarTelefone } from './phone.js';
import { pareceAutonomo } from './nome.js';
import { CATEGORIAS, CATEGORIAS_AUTONOMOS, AUTONOMOS_QUENTES } from './categorias.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORTA = Number(process.env.PORT) || 5757;

const app = express();
// O túnel (cloudflared) entrega tudo ao servidor vindo de 127.0.0.1, então
// `apenasLocal` e o bind local deixam de proteger: sem isto, a URL do túnel
// abre o painel inteiro — leads, configurações, simulador — para a internet.
// Pedido que passou pela Cloudflare chega com `cf-connecting-ip`; desses, só
// o webhook existe. Vale para o túnel de teste e para um túnel nomeado.
app.use((req, res, next) => {
  if (req.get('cf-connecting-ip') && !req.path.startsWith('/webhook/')) return res.sendStatus(404);
  // Qualquer outro túnel (ngrok etc.) e ataques de DNS rebinding chegam com um
  // Host que não é local: só o webhook pode ser alcançado assim.
  const host = String(req.get('host') || '');
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host) && !req.path.startsWith('/webhook/')) {
    return res.sendStatus(404);
  }
  next();
});
// `verify` guarda o corpo cru: a assinatura do webhook da Meta é calculada
// sobre os bytes exatos, e o JSON reserializado não bate.
app.use(express.json({ limit: '5mb', verify: (req, res, buf) => { req.corpoCru = buf; } }));
app.use(express.text({ limit: '10mb', type: 'text/csv' }));
app.use(express.static(path.join(RAIZ, 'public')));
// O mapa vem do node_modules, não de CDN: assim a tela abre igual mesmo sem
// internet e sem depender de um domínio de terceiro continuar no ar.
app.use('/vendor/leaflet', express.static(path.join(RAIZ, 'node_modules/leaflet/dist')));

/**
 * Envolve a rota para que erro vire resposta, não processo derrubado.
 *
 * O try/catch em volta da chamada não é redundante com o .catch: `fn` que
 * lança de forma síncrona nunca chega a virar promessa, então o .catch sozinho
 * deixava passar — e o responsável via "Erro 500" no lugar de "esse telefone já está
 * na base". Toda rota que valida entrada antes de qualquer await caía nisso.
 */
const rota = (fn) => (req, res) => {
  const falhou = (erro) => {
    console.error('[api]', erro);
    if (!res.headersSent) res.status(400).json({ erro: erro.message });
  };
  try {
    Promise.resolve(fn(req, res)).catch(falhou);
  } catch (erro) {
    falhou(erro);
  }
};

function chaveGoogle() {
  return db.configuracoes.googleApiKey || process.env.GOOGLE_MAPS_API_KEY || '';
}

// ---------------------------------------------------------------- estado geral

app.get('/api/estado', (req, res) => {
  const todos = Object.values(db.leads);
  res.json({
    totais: {
      leads: todos.length,
      semSite: todos.filter((l) => l.tipoSite === 'nenhum').length,
      quentes: todos.filter((l) => l.score >= 75).length,
      porEstagio: Object.fromEntries(
        ESTAGIOS.map((e) => [e, todos.filter((l) => l.estagio === e).length]),
      ),
    },
    fila: fila.situacaoFila(),
    whatsapp: whatsapp.situacao(),
    temChaveGoogle: !!chaveGoogle(),
    cota: cotaAtual(),
    estagios: ESTAGIOS,
  });
});

// -------------------------------------------------------------------- busca

// Teto de regiões por busca. Não é limite técnico: é freio de cota, porque cada
// região multiplica a busca inteira — dez categorias em três regiões são noventa
// requisições de uma vez, quase 10% do mês.
const MAXIMO_REGIOES = 3;

// Dois catálogos: o de casas e o de quem trabalha por conta própria. O modo
// troca a lista inteira em vez de filtrar a de sempre, porque garimpar autônomo
// entre 341 chips de clínica e loja é justamente o problema que a chave resolve.
// O campo `quentes` acompanha o grupo em vez de mudar a forma de `itens`: o
// front que ainda lê só `itens` continua funcionando, e o catálogo de empresas
// simplesmente não traz o campo.
app.get('/api/categorias', (req, res) => {
  if (req.query.modo !== 'autonomos') return res.json(CATEGORIAS);
  return res.json(
    CATEGORIAS_AUTONOMOS.map((g) => ({
      ...g,
      quentes: g.itens.filter((i) => AUTONOMOS_QUENTES.has(i)),
    })),
  );
});

app.post(
  '/api/google/testar',
  rota(async (req, res) => res.json(await testarChave(chaveGoogle()))),
);

// Um veredicto de site vale por um mês. Depois disso, site apodrece: quem
// estava no ar em agosto pode estar fora em setembro.
const DIAS_RECONFERIR = 30;

/**
 * O mesmo estabelecimento já cadastrado, pelo identificador ou pelo telefone.
 *
 * O telefone entra porque a importação dedupe por ele: sem isso, lead que veio
 * de CSV ou de cadastro manual aparecia na busca como novidade, o responsável marcava
 * e o resumo dizia "atualizado" em vez de "novo".
 */
function leadEquivalente(resultado) {
  if (db.leads[resultado.id]) return db.leads[resultado.id];
  const tel = normalizarTelefone(resultado.telefone);
  if (!tel) return null;
  return (
    Object.values(db.leads).find((l) => normalizarTelefone(l.telefone)?.e164 === tel.e164) || null
  );
}

/**
 * Confere os sites dos resultados antes de pontuar.
 *
 * Roda aqui, e não depois da importação, porque é esta tela que ordena por
 * score e diz quantos estão sem site. Conferir só na base conserta o lead
 * depois de o responsável já ter decidido por um número errado.
 *
 * Só encosta em quem declara site próprio — quem não tem site não tem o que
 * conferir —, e reaproveita veredicto recente sobre a mesma URL.
 */
async function conferirSitesDaBusca(resultados) {
  const resumo = { conferidos: 0, reaproveitados: 0, quebrados: 0 };
  const aConferir = [];

  for (const r of resultados) {
    if (classificarSite(r.site) !== SITE_PROPRIO) continue;
    const antigo = leadEquivalente(r);
    const recente =
      antigo?.siteStatus &&
      antigo.siteConferido === r.site &&
      Date.now() - Date.parse(antigo.siteConferidoEm || 0) < DIAS_RECONFERIR * 86400000;

    if (recente) {
      Object.assign(r, {
        siteStatus: antigo.siteStatus,
        siteDetalhe: antigo.siteDetalhe,
        siteConferido: antigo.siteConferido,
        siteConferidoEm: antigo.siteConferidoEm,
      });
      resumo.reaproveitados += 1;
      if (r.siteStatus === SITE_QUEBRADO) resumo.quebrados += 1;
      continue;
    }
    aConferir.push({ resultado: r, url: r.site });
  }

  await conferirVarios(
    aConferir,
    (alvo, veredicto) => {
      Object.assign(alvo.resultado, {
        siteStatus: veredicto.status,
        siteDetalhe: veredicto.detalhe,
        siteConferido: alvo.resultado.site,
        siteConferidoEm: new Date().toISOString(),
      });
      resumo.conferidos += 1;
      if (veredicto.status === SITE_QUEBRADO) resumo.quebrados += 1;
    },
    { simultaneos: 6, espera: ESPERA_NA_BUSCA },
  );

  return resumo;
}

app.post(
  '/api/buscar',
  rota(async (req, res) => {
    const {
      categorias = [],
      termo = '',
      cidade = '',
      bairro = '',
      lat = null,
      lng = null,
      regioes = [],
      raio = 5000,
      maximo = 40,
      somenteComTelefone = false,
    } = req.body || {};

    // Categoria escolhida na lista ou termo digitado à mão — os dois viram a
    // mesma coisa daqui para baixo.
    const alvos = (categorias.length ? categorias : [termo])
      .map((c) => String(c).trim())
      .filter(Boolean);
    if (!alvos.length) throw new Error('Marque ao menos uma categoria.');

    // Regiões do mapa. O `lat`/`lng` solto é a forma antiga da chamada e
    // continua valendo: vira uma região só. Sem nenhuma das duas, a busca é
    // pelo texto da cidade, e aí a lista tem um lugar nulo para o laço rodar
    // uma vez.
    const pontos = (Array.isArray(regioes) ? regioes : [])
      .filter((p) => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)))
      .slice(0, MAXIMO_REGIOES)
      .map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) }));
    if (!pontos.length && lat != null && lng != null) pontos.push({ lat, lng });

    if (!cidade.trim() && !pontos.length) {
      throw new Error('Escreva a cidade ou finque um ponto no mapa.');
    }

    const areas = pontos.length ? pontos : [null];

    const cota = cotaAtual();
    const paginas = Math.min(3, Math.max(1, Math.ceil(maximo / 20)));
    // Cada região multiplica a busca inteira. É o fator que estoura cota sem
    // avisar: dez categorias em três regiões são noventa requisições.
    const previsto = alvos.length * paginas * areas.length;
    if (previsto > cota.restantes) {
      const conta =
        `${alvos.length} ${alvos.length === 1 ? 'categoria' : 'categorias'}` +
        ` × ${areas.length} regiões`;
      throw new Error(
        `Esta busca gastaria ${previsto} requisições` +
          (areas.length > 1 ? ` (${conta})` : '') +
          ` e sobram ${cota.restantes} na cota do mês.`,
      );
    }

    const porId = new Map();
    let gastas = 0;
    const falhas = [];

    for (const area of areas) {
      for (const alvo of alvos) {
        try {
          const r = await buscar({
            chave: chaveGoogle(),
            termo: alvo,
            cidade,
            bairro,
            lat: area?.lat ?? null,
            lng: area?.lng ?? null,
            raio: Number(raio) || 5000,
            maximo: Number(maximo) || 40,
          });
          gastas += r.requisicoes;
          // Um mesmo estabelecimento aparece em mais de uma categoria e em mais
          // de uma região quando os círculos se tocam; fica só a primeira
          // ocorrência, com a categoria que o encontrou.
          for (const lead of r.resultados) {
            if (!porId.has(lead.id)) porId.set(lead.id, { ...lead, buscadoPor: alvo });
          }
        } catch (erro) {
          falhas.push({ categoria: alvo, erro: erro.message });
        }
      }
    }

    const encontrados = [...porId.values()].filter((r) => !somenteComTelefone || !!r.telefone);

    // Antes de pontuar: o score que vai aparecer na tela precisa já saber quem
    // tem site no papel e nada no ar.
    const conferencia = await conferirSitesDaBusca(encontrados);

    const enriquecidos = encontrados
      .map((r) => {
        const { score, tipoSite, motivos } = pontuar(r);
        const tel = normalizarTelefone(r.telefone);
        return {
          ...r,
          score,
          tipoSite,
          motivos,
          temWhatsapp: !!tel?.movel,
          // Recorte, não nota: o selo aparece já na busca para o responsável decidir o
          // que importar, mas não entra na pontuação.
          autonomo: pareceAutonomo(r.nome),
          jaExiste: !!leadEquivalente(r),
        };
      })
      .sort((a, b) => b.score - a.score);

    const cotaNova = registrarRequisicoes(gastas);
    db.buscas.unshift({
      ts: new Date().toISOString(),
      consulta: alvos.join(' · '),
      cidade,
      encontrados: enriquecidos.length,
      requisicoes: gastas,
    });
    db.buscas = db.buscas.slice(0, 50);
    salvar();

    if (!enriquecidos.length && falhas.length) throw new Error(falhas[0].erro);

    res.json({
      consulta: alvos.join(' · '),
      resultados: enriquecidos,
      cota: cotaNova,
      requisicoes: gastas,
      conferencia,
      repetidos: enriquecidos.filter((r) => r.jaExiste).length,
      falhas,
    });
  }),
);

app.get('/api/buscas', (req, res) => res.json(db.buscas));

// -------------------------------------------------------------------- leads

/** Converte "1"/"true" do querystring em booleano de verdade. */
const ligado = (v) => v === 'true' || v === '1';

app.get('/api/leads', (req, res) => {
  const {
    busca = '',
    estagio = '',
    categoria = '',
    cidade = '',
    scoreMin = 0,
    scoreMax = 100,
    semSite = '',
    comWhatsapp = '',
    semContato = '',
    favoritos = '',
    sitePronto = '',
    soAutonomos = '',
  } = req.query;
  res.json(
    leads.listar({
      busca,
      estagio,
      categoria,
      cidade,
      scoreMin: Number(scoreMin) || 0,
      scoreMax: Number(scoreMax) || 100,
      semSite: ligado(semSite),
      comWhatsapp: ligado(comWhatsapp),
      semContato: ligado(semContato),
      favoritos: ligado(favoritos),
      sitePronto,
      soAutonomos: ligado(soAutonomos),
    }),
  );
});

app.get('/api/leads/facetas', (req, res) => res.json(leads.facetas()));

/**
 * Um lead a partir do link da ficha no Google Maps.
 *
 * Só busca e devolve: quem grava é o cadastro manual, depois de o responsável olhar.
 * A conferência antes de salvar existe porque link sem identificador é
 * resolvido por nome e posição, e nome e posição podem trazer o vizinho.
 */
app.post(
  '/api/leads/do-maps',
  rota(async (req, res) => {
    const cota = cotaAtual();
    if (cota.restantes < 1) {
      throw new Error('Acabou a cota de requisições do mês. O contador zera na virada.');
    }

    const { lead, requisicoes, via } = await buscarPorLink({
      chave: chaveGoogle(),
      link: req.body?.link || '',
    });

    const { score, tipoSite, motivos } = pontuar(lead);
    const tel = normalizarTelefone(lead.telefone);
    const repetido =
      db.leads[lead.id] ||
      (tel && Object.values(db.leads).find((l) => normalizarTelefone(l.telefone)?.e164 === tel.e164));

    return res.json({
      lead: { ...lead, score, tipoSite, motivos, temWhatsapp: !!tel?.movel },
      via,
      jaExiste: repetido ? repetido.nomeCurto || repetido.nome : '',
      cota: registrarRequisicoes(requisicoes),
    });
  }),
);

app.post(
  '/api/leads/manual',
  rota((req, res) => res.json(leads.criarManual(req.body || {}))),
);

app.post(
  '/api/leads/importar',
  rota((req, res) => res.json(leads.importar(req.body?.resultados || []))),
);

app.patch(
  '/api/leads/:id',
  rota((req, res) => {
    const lead = leads.atualizar(req.params.id, req.body || {});
    if (!lead) return res.status(404).json({ erro: 'Lead não encontrado.' });
    return res.json(lead);
  }),
);

/**
 * Confere se o site dos leads marcados está no ar.
 *
 * Não passa pelo Google, então não gasta cota. Roda em série de cinco e grava
 * o veredicto em cada lead, o que faz a pontuação ser recalculada: site que
 * não abre vale o mesmo que site nenhum.
 */
app.post(
  '/api/leads/conferir-sites',
  rota(async (req, res) => {
    const ids = (req.body?.ids || []).filter((id) => db.leads[id]);
    const alvos = ids
      .map((id) => ({ id, url: db.leads[id].site }))
      .filter((a) => a.url && a.url.trim());

    const contagem = { conferidos: 0, quebrados: 0, ok: 0, incertos: 0 };
    await conferirVarios(alvos, (alvo, veredicto) => {
      leads.atualizar(alvo.id, {
        siteStatus: veredicto.status,
        siteDetalhe: veredicto.detalhe,
      });
      contagem.conferidos += 1;
      if (veredicto.status === 'quebrado') contagem.quebrados += 1;
      else if (veredicto.status === 'ok') contagem.ok += 1;
      else contagem.incertos += 1;
    });

    return res.json({ ...contagem, semSite: ids.length - alvos.length });
  }),
);

/**
 * A abordagem pronta para um lead, já com as variáveis trocadas.
 *
 * Existe como rota, e não como cópia da substituição no navegador, para o
 * modelo ter um dono só: o mesmo `renderizar` que a fila usa.
 *
 * Escolhe o modelo pelo estado real do lead. Dizer "acho que seu site caiu"
 * para quem nunca teve site é o mesmo erro de mandar "ou você não tem um": o
 * leitor percebe na hora que ninguém olhou antes de mandar.
 */
app.get(
  '/api/leads/:id/mensagem',
  rota((req, res) => {
    const lead = db.leads[req.params.id];
    if (!lead) return res.status(404).json({ erro: 'Lead não encontrado.' });

    const escolhido =
      req.query.modeloId ||
      (lead.tipoSite === 'quebrado' ? 'modelo-site-caido' : 'modelo-sem-site');
    const modelo = db.modelos.find((m) => m.id === escolhido) || db.modelos[0];
    if (!modelo) return res.status(404).json({ erro: 'Nenhum modelo cadastrado.' });

    const falta = fila.faltaParaMensagem(modelo.texto, lead);
    if (falta.length) {
      return res.status(400).json({
        erro: `O modelo usa {{${falta[0]}}} e este lead não tem. Preencha o site de demonstração antes.`,
      });
    }

    const tel = normalizarTelefone(lead.telefone);
    if (!tel?.movel) {
      return res.status(400).json({ erro: 'Este lead não tem celular para abrir conversa.' });
    }

    // A fila já confere descadastro (fila.js:126); este botão avulso não
    // passava pela fila e mandava mensagem pronta pra quem já tinha pedido
    // pra sair — mesmo risco de LGPD, só que fora do freio que já existia.
    if (db.optout.includes(tel.e164)) {
      return res.status(409).json({ erro: 'Este contato pediu pra não receber mais mensagens.' });
    }

    return res.json({
      texto: fila.renderizar(modelo.texto, lead),
      modelo: modelo.nome,
      jid: tel.jid,
      numero: tel.e164,
    });
  }),
);

app.post(
  '/api/leads/remover',
  rota((req, res) => res.json({ total: leads.remover(req.body?.ids || []) })),
);

app.get('/api/leads/csv', (req, res) => {
  const arquivo = 'leads-' + new Date().toISOString().slice(0, 10) + '.csv';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="' + arquivo + '"');
  res.send(leads.paraCsv(leads.listar(req.query)));
});

app.post(
  '/api/leads/csv',
  rota((req, res) => res.json(leads.importarCsv(req.body || ''))),
);

// --------------------------------------------------------------- conversas

/** Endereço que nunca foi conversa de prospecção: grupo, status, newsletter. */
function ehRuido(chave) {
  return (
    chave.endsWith('@g.us') ||
    chave.endsWith('@newsletter') ||
    chave.startsWith('status@')
  );
}

/**
 * Com quem a conversa é, na ordem do que o responsável reconhece.
 *
 * Lead na base primeiro, depois o nome que a pessoa usa no WhatsApp, depois o
 * telefone escrito de forma legível. Identificador cru só aparece quando nada
 * disso existe — e aí é sinal de que a conversa não deveria estar aqui.
 */
function quemE(chave) {
  const lead = db.leads[chave];
  if (lead) return { nome: lead.nomeCurto || lead.nome, tipo: 'lead' };

  const contato = db.contatos[chave];
  if (contato?.nome) return { nome: contato.nome, tipo: 'contato' };

  const numero = contato?.numero || chave.replace(/@.*/, '');
  const bonito = formatarBR(numero);
  return { nome: bonito, tipo: bonito === numero ? 'desconhecido' : 'numero' };
}

/**
 * Endereço `@lid` sem telefone resolvido por trás, ou contato sem `numero`
 * gravado. Lead da base sempre tem telefone (veio do Google), então nunca
 * entra aqui. É o que faz a tela avisar em vez de esconder silenciosamente
 * uma conversa que a fila e o atendente também não conseguem casar.
 */
function semTelefoneResolvido(chave) {
  if (db.leads[chave]) return false;
  if (chave.endsWith('@lid')) return true;
  return !db.contatos[chave]?.numero;
}

/**
 * `?conta=atual|todas` — atual (padrão) mostra só quem conversou com o número
 * hoje conectado; todas devolve o histórico inteiro, inclusive o que veio de
 * um número que já esteve conectado aqui antes. Sem conta conhecida (nunca
 * conectou nesta instalação), não dá para separar, e tudo aparece: ausência
 * de sinal não é motivo para esconder conversa.
 */
app.get('/api/conversas', (req, res) => {
  const contaConectada = db.contaAtual || whatsapp.situacao().numero || null;
  const lista = Object.entries(db.conversas)
    .filter(([chave]) => !ehRuido(chave))
    .map(([leadId, mensagens]) => ({
      leadId,
      ...quemE(leadId),
      mensagens: mensagens.length,
      ultima: mensagens.at(-1)?.ts || null,
      // Conta de quem falou por último: é o que decide se a conversa é de
      // hoje ou de um número que já esteve conectado.
      conta: mensagens.at(-1)?.conta || 'desconhecida',
      // "sem telefone resolvido": LID que nenhuma das três tentativas
      // conseguiu traduzir. Fila e atendente nunca casam esta conversa.
      semTelefone: semTelefoneResolvido(leadId),
      // Marcador "precisa de você": o atendente parou aqui e espera o responsável.
      ...atendente.situacaoConversa(leadId),
    }))
    .sort((a, b) => String(b.ultima).localeCompare(String(a.ultima)));

  const daContaAtual = (c) => !contaConectada || c.conta === contaConectada;
  const porConta = req.query.conta === 'todas' ? lista : lista.filter(daContaAtual);

  // `soLeads` deixa na tela apenas quem está na base — as conversas que este
  // sistema abriu. É o equivalente a uma etiqueta no celular, e não
  // depende do WhatsApp: quem manda é a base, não uma etiqueta lá.
  const soLeads = ligado(req.query.soLeads);
  const filtrada = soLeads ? porConta.filter((c) => c.tipo === 'lead') : porConta;
  res.json({
    conversas: filtrada,
    total: filtrada.length,
    deLeads: filtrada.filter((c) => c.tipo === 'lead').length,
    contaAtual: contaConectada,
    // Quantas ficaram de fora do filtro "atual" — para a tela avisar sem
    // precisar buscar tudo de novo.
    outrasContas: contaConectada ? lista.filter((c) => !daContaAtual(c)).length : 0,
  });
});

/** Quantas conversas guardadas não são de prospecção. */
app.get('/api/conversas/ruido', (req, res) => {
  const chaves = Object.keys(db.conversas).filter(ehRuido);
  res.json({
    conversas: chaves.length,
    mensagens: chaves.reduce((t, c) => t + db.conversas[c].length, 0),
  });
});

/**
 * Preenche o nome das conversas antigas perguntando ao WhatsApp.
 *
 * Roda uma vez, sob demanda. Cada endereço que falhar é contado em vez de
 * derrubar o lote: um contato apagado do celular não pode impedir que os
 * outros dez sejam identificados.
 */
app.post(
  '/api/conversas/resolver-nomes',
  rota(async (req, res) => {
    const pendentes = Object.keys(db.conversas).filter(
      (c) => !ehRuido(c) && !db.leads[c] && !db.contatos[c]?.nome && c.includes('@'),
    );
    let resolvidos = 0;
    const falhas = [];
    for (const jid of pendentes) {
      try {
        const { nome, numero } = await whatsapp.nomeDoContato(jid);
        if (nome || numero) {
          db.contatos[jid] = { ...(db.contatos[jid] || {}), nome, numero, jid };
          if (nome) resolvidos += 1;
        }
      } catch (erro) {
        falhas.push({ jid, erro: erro.message });
      }
    }
    salvar();
    res.json({ tentados: pendentes.length, resolvidos, falhas: falhas.length });
  }),
);

app.post('/api/conversas/limpar-ruido', (req, res) => {
  const chaves = Object.keys(db.conversas).filter(ehRuido);
  for (const chave of chaves) delete db.conversas[chave];
  salvar();
  res.json({ removidas: chaves.length });
});

app.get('/api/conversas/:id', (req, res) => res.json(db.conversas[req.params.id] || []));

/** Botão "devolver ao atendente" — tira o marcador "precisa de você". */
app.post('/api/conversas/:id/devolver-ao-atendente', (req, res) => {
  atendente.devolverAoAtendente(req.params.id);
  res.json({ ok: true });
});

app.post(
  '/api/conversas/:id',
  rota(async (req, res) => {
    const chave = req.params.id;
    const lead = db.leads[chave];
    // A conversa pode ser de quem ainda não virou lead: nesse caso a própria
    // chave já é o endereço do WhatsApp.
    const destino = lead?.jid || (chave.includes('@') ? chave : null);
    if (!destino) throw new Error('Essa conversa não tem WhatsApp válido.');
    const texto = String(req.body?.texto || '').trim();
    if (!texto) throw new Error('Mensagem vazia.');
    if (db.optout.includes(String(destino).replace(/@.*/, ''))) {
      throw new Error('Este número está na lista de descadastro e não recebe mensagens.');
    }
    // Resposta manual dentro de uma conversa já aberta não é abordagem fria,
    // então não consome o teto diário — mas fica registrada igual.
    await whatsapp.enviar(destino, texto);
    registrarMensagem(chave, 'saida', texto);
    res.json({ ok: true });
  }),
);

// -------------------------------------------------------------------- fila

app.get('/api/fila', (req, res) =>
  res.json({ ...fila.situacaoFila(), itens: db.fila.slice(-200).reverse() }),
);

app.post(
  '/api/fila',
  rota((req, res) => {
    const { leadIds = [], texto = '', textos, incluirJaContatados = false } = req.body || {};
    // Até três variações. `texto` sozinho continua valendo — é a chamada de
    // quem ainda manda uma frase só.
    const lista = (Array.isArray(textos) && textos.length ? textos : [texto])
      .map((t) => String(t || '').trim())
      .filter(Boolean)
      .slice(0, 3);
    if (!lista.length) throw new Error('Escreva a mensagem antes de adicionar à fila.');
    res.json(fila.enfileirar(leadIds, lista, { incluirJaContatados }));
  }),
);

app.post('/api/fila/ligar', (req, res) => res.json(fila.ligar(req.body?.ligada)));

/**
 * Confere, sem mandar nada, se o WhatsApp aceita falar com quem está na fila.
 *
 * Existe para separar dois problemas que na tela parecem o mesmo: número que
 * não tem WhatsApp e endereço que o WhatsApp não resolve. Descobrir isso
 * gastando o teto do dia é caro; aqui não custa mensagem nenhuma.
 */
app.post(
  '/api/fila/conferir',
  rota(async (req, res) => {
    const pendentes = db.fila.filter((i) => i.status === 'pendente');
    const semWhatsapp = [];
    const falhas = [];
    let ok = 0;

    for (const item of pendentes.slice(0, 60)) {
      try {
        const destino = await whatsapp.resolverDestino(item.jid);
        if (destino) {
          ok += 1;
        } else {
          semWhatsapp.push(db.leads[item.leadId]?.nomeCurto || item.jid);
        }
      } catch (erro) {
        falhas.push(String(erro.message).split(String.fromCharCode(10))[0].slice(0, 90));
      }
    }
    res.json({
      conferidos: Math.min(pendentes.length, 60),
      pendentes: pendentes.length,
      ok,
      semWhatsapp,
      falhas: [...new Set(falhas)],
    });
  }),
);
app.post('/api/fila/limpar', (req, res) => res.json(fila.limparFila()));
app.post('/api/fila/limpar-concluidos', (req, res) => res.json(fila.limparConcluidos()));

app.post(
  '/api/fila/previa',
  rota((req, res) => {
    const lead = db.leads[req.body?.leadId] || Object.values(db.leads)[0];
    if (!lead) throw new Error('Nada na base para pré-visualizar.');
    res.json({ lead: lead.nome, texto: fila.renderizar(req.body?.texto || '', lead) });
  }),
);

// ---------------------------------------------------------------- whatsapp

app.get('/api/whatsapp', (req, res) => res.json(whatsapp.situacao()));
app.post('/api/whatsapp/conectar', rota(async (req, res) => res.json(await whatsapp.conectar())));
app.post('/api/whatsapp/sair', rota(async (req, res) => res.json(await whatsapp.sair())));

// ------------------------------------------------------------- agendamentos

app.get('/api/agendamentos', (req, res) => res.json(db.agendamentos));
app.post('/api/agendamentos', rota((req, res) => res.json(agenda.criar(req.body || {}))));
app.delete('/api/agendamentos/:id', (req, res) => {
  agenda.remover(req.params.id);
  res.json({ ok: true });
});

// ------------------------------------------------------------------ modelos

app.get('/api/modelos', (req, res) => res.json(db.modelos));
app.post(
  '/api/modelos',
  rota((req, res) => {
    const { id, nome, texto, variacoes } = req.body || {};
    if (!nome?.trim() || !texto?.trim()) throw new Error('Modelo precisa de nome e texto.');
    // Até duas variações além do texto principal — três no total.
    const extras = (Array.isArray(variacoes) ? variacoes : [])
      .map((v) => String(v || '').trim())
      .filter(Boolean)
      .slice(0, 2);
    const existente = id && db.modelos.find((m) => m.id === id);
    if (existente) {
      // Salvou pela tela: o modelo passa a ser dele, e atualização do padrão
      // no código não escreve mais por cima.
      Object.assign(existente, { nome, texto, variacoes: extras, padrao: false });
    } else {
      db.modelos.push({ id: 'm_' + Date.now(), nome, texto, variacoes: extras, padrao: false });
    }
    salvar();
    res.json(db.modelos);
  }),
);
app.delete('/api/modelos/:id', (req, res) => {
  db.modelos = db.modelos.filter((m) => m.id !== req.params.id);
  salvar();
  res.json(db.modelos);
});

// ------------------------------------------------------------ configurações

function configuracoesPublicas() {
  const chave = chaveGoogle();
  return {
    ...db.configuracoes,
    // A chave nunca volta inteira para o navegador.
    googleApiKey: chave ? MASCARA + chave.slice(-4) : '',
    chaveVemDoAmbiente: !db.configuracoes.googleApiKey && !!process.env.GOOGLE_MAPS_API_KEY,
    optout: db.optout,
    // A chave da OpenAI não tem campo na tela — só existe no .env. Isto aqui
    // é o que a seção "Atendente" usa para dizer se ela está lá.
    atendenteTemChaveOpenAI: !!process.env.OPENAI_API_KEY,
  };
}

app.get('/api/configuracoes', (req, res) => res.json(configuracoesPublicas()));

app.put(
  '/api/configuracoes',
  rota((req, res) => {
    const alterados = aplicarConfiguracoes(req.body || {});
    res.json({ ...configuracoesPublicas(), alterados });
  }),
);

/** Seção "Atendente" de Configurações — objeto aninhado, rota própria. */
app.put(
  '/api/configuracoes/atendente',
  rota((req, res) => {
    const alterados = atendente.aplicarConfiguracoesAtendente(req.body || {});
    res.json({ ...configuracoesPublicas(), alterados });
  }),
);

/** Últimas decisões do atendente — tela "WhatsApp", bloco Diagnóstico do atendente. */
app.get('/api/atendente/diagnostico', (req, res) => res.json(atendente.situacaoDiagnostico()));

/**
 * Defesa em profundidade: o servidor já só escuta em `127.0.0.1`
 * (`app.listen` no fim do arquivo), então isto nunca rejeita nada em uso
 * normal — mas se o bind mudar um dia, o teste de atendente continua preso à
 * própria máquina.
 */
function apenasLocal(req, res, next) {
  const ip = String(req.ip || req.socket?.remoteAddress || '');
  if (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) return next();
  res.status(403).json({ erro: 'só localhost' });
}

/**
 * Teste manual do atendente sem depender do celular: passa por
 * `whatsapp.tratarEntrada` com um `msg` falso, mesmo caminho de decisão de
 * uma mensagem real. Nunca manda nada de verdade — `enviarComoAtendente`
 * registra a saída como `simulado` em vez de chamar o WhatsApp.
 */
app.post(
  '/api/atendente/simular',
  apenasLocal,
  rota(async (req, res) => {
    const numero = normalizarTelefone(req.body?.numero);
    if (!numero) throw new Error('numero inválido');
    const texto = String(req.body?.texto || '').trim();
    if (!texto) throw new Error('texto vazio');
    const msgFalso = {
      from: numero.jid,
      body: texto,
      type: 'chat',
      isStatus: false,
      simulado: true,
      getContact: async () => ({ number: numero.e164 }),
    };
    const diagnostico = (await whatsapp.tratarEntrada(msgFalso)) || null;
    res.json({ ok: true, diagnostico });
  }),
);

/**
 * Webhook da Cloud API da Meta. Só existe com as quatro variáveis no `.env`.
 * O caminho leva o verify token como componente aleatório, e o POST ainda
 * exige a assinatura HMAC do app — as duas travas básicas para
 * endpoint público. Responde 200 antes de processar: a Meta reentrega tudo
 * que não recebe 200 em poucos segundos, e o atendente demora de propósito.
 */
if (cloud.configurado()) {
  const caminho = `/webhook/meta/${cloud.verifyToken()}`;
  app.get(caminho, (req, res) => {
    const ok = req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === cloud.verifyToken();
    if (!ok) return res.sendStatus(403);
    res.type('text/plain').send(String(req.query['hub.challenge'] || ''));
  });
  app.post(caminho, (req, res) => {
    if (!cloud.assinaturaConfere(req.corpoCru, req.get('x-hub-signature-256'))) {
      console.error('[cloud] webhook recusado: assinatura não confere (META_APP_SECRET errado?)');
      return res.sendStatus(401);
    }
    res.sendStatus(200);
    cloud.tratarWebhook(req.body)
      .then((n) => console.log(`[cloud] webhook recebido: ${n} mensagem(ns) tratada(s)`))
      .catch((erro) => console.error('[cloud]', erro.message));
  });
}

app.post('/api/optout', (req, res) => {
  const numero = normalizarTelefone(req.body?.numero)?.e164;
  if (numero && !db.optout.includes(numero)) db.optout.push(numero);
  // Marca também os leads com esse telefone: o atendente só olha `lead.optout`.
  if (numero) {
    for (const lead of Object.values(db.leads)) {
      if (normalizarTelefone(lead.telefone)?.e164 === numero) lead.optout = true;
    }
  }
  salvar();
  res.json(db.optout);
});

/**
 * Rede de segurança final. Corpo JSON malformado nunca chega a nenhuma rota —
 * o `express.json()` já lança antes disso, fora do wrapper `rota()` — e
 * qualquer exceção síncrona escapando de um `app.use`/rota sem o wrapper cai
 * aqui também. Sem isto o Express devolve HTML com stack trace e o caminho
 * absoluto do disco.
 */
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  console.error('[api] erro não tratado', err);
  const corpoInvalido = err.type === 'entity.parse.failed' || err instanceof SyntaxError;
  res
    .status(corpoInvalido ? 400 : 500)
    .json({ erro: corpoInvalido ? 'Corpo da requisição inválido.' : 'Erro interno do servidor.' });
});

fila.iniciarFila();
agenda.iniciarAgenda();

/**
 * Abre o navegador na interface.
 *
 * Quem sabe a hora certa é o servidor, não um vigia externo: aqui já estamos
 * dentro do callback do listen. É por isso que o atalho da área de trabalho não
 * precisa de uma segunda janela esperando a porta subir.
 *
 * Só age quando ABRIR_NAVEGADOR=1, para `npm start` no terminal não sequestrar
 * a tela de quem só queria ver o log.
 */
function abrirNavegador(url) {
  if (process.env.ABRIR_NAVEGADOR !== '1') return;
  const comando =
    process.platform === 'win32'
      ? `start "" "${url}"`
      : process.platform === 'darwin'
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(comando, (erro) => {
    if (erro) console.log(`  Nao consegui abrir o navegador. Acesse ${url}`);
  });
}

app.listen(PORTA, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + PORTA;
  console.log('\n  Local Lead Prospector rodando em ' + url + '\n');
  console.log('  Aviso: o WhatsApp via whatsapp-web.js não é oficial e o número pode ser banido.');
  console.log('  O disparo automático começa desligado. Você responde pelos termos do Google/WhatsApp e pela LGPD.\n');
  // Campo novo em base antiga. Roda uma vez e depois nao acha mais nada.
  const preenchidos = leads.preencherAutonomo();
  if (preenchidos) console.log('  Selo de autonomo calculado em ' + preenchidos + ' leads.\n');
  const migrados = migrarConta();
  if (migrados) console.log('  ' + migrados + ' conversa(s)/contato(s) antigos marcados como conta desconhecida.\n');
  migrarChaveGoogle();
  if (!chaveGoogle()) {
    console.log('  Sem chave do Google Places. Configure em Configuracoes ou no .env.\n');
  }
  console.log(cloud.configurado()
    ? '  Cloud API da Meta: webhook em /webhook/meta/<META_VERIFY_TOKEN>. Precisa de tunel publico para a Meta alcancar.\n'
    : '  Cloud API da Meta desligada: faltam META_TOKEN, META_PHONE_NUMBER_ID, META_APP_SECRET ou META_VERIFY_TOKEN no .env.\n');
  // Sessao do WhatsApp ja salva em disco: sobe sozinho, sem o clique em
  // "conectar" a cada reinicio. Sem sessao, continua esperando o QR pela tela.
  if (fs.existsSync(path.join(PASTA_DADOS, 'sessao', 'session'))) {
    whatsapp.conectar().catch((erro) => console.error('[whatsapp] falha ao reconectar:', erro.message));
  }
  abrirNavegador(url);
});
