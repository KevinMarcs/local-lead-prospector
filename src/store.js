// Armazenamento local em arquivo JSON.
//
// Local-first de verdade: nenhum banco, nenhum SaaS, nenhum login. Tudo vive
// em dados/db.json, dentro da máquina do responsável. A escrita é adiada e atômica
// para não corromper o arquivo quando a fila de disparo grava em rajada.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// PROSPECCAO_DADOS existe para o autoteste rodar num diretório descartável
// sem encostar no banco real.
export const PASTA_DADOS = process.env.PROSPECCAO_DADOS || path.join(RAIZ, 'dados');
const ARQUIVO = path.join(PASTA_DADOS, 'db.json');

export const ESTAGIOS = [
  'novo',
  'contatado',
  // Segunda abordagem de quem não respondeu. Sem esse degrau, quem sumiu ficava
  // parado em "contatado" junto com quem acabou de receber a primeira mensagem.
  'follow-up',
  'proposta',
  'negociando',
  'fechado',
  'perdido',
  'arquivado',
];

const PADRAO = {
  versao: 1,
  configuracoes: {
    // Chave do Google Places. Fica aqui, nunca no navegador.
    googleApiKey: '',
    // Ritmo de disparo. Os valores vieram da decisão do responsável: uma mensagem a
    // cada 40 a 60 segundos, no máximo 15 por dia, para reduzir o risco de
    // bloqueio do número.
    intervaloMinSeg: 40,
    intervaloMaxSeg: 60,
    tetoDiario: 15,
    janelaInicio: '09:00',
    janelaFim: '18:00',
    apenasDiasUteis: true,
    // Anexado ao fim de todo disparo. Vazio é uma escolha válida: mensagem
    // curta de teste não precisa dela.
    textoOptOut: 'Se não quiser receber mensagens, responda SAIR.',
    // O atendente de IA que responde quem já foi abordado. Nasce desligado —
    // ligar é ação de propósito, igual à esteira. `somenteNumeros` preenchido
    // é o modo de teste: só esses números recebem resposta, não importa o
    // estágio. A chave da OpenAI não mora aqui — vive só em `process.env`.
    atendente: {
      ativo: false,
      somenteNumeros: [],
      maxRespostasPorHora: 20,
      maxRespostasPorConversaPorDia: 8,
      atrasoMinSeg: 5,
      atrasoMaxSeg: 20,
      // Número que recebe aviso curto quando o atendente para numa conversa.
      // Vazio: o sistema só marca a conversa, ninguém é avisado por fora.
      avisarNumero: '',
    },
  },
  // A esteira nasce desligada e o estado é gravado. Antes ela vivia numa
  // variável em memória que começava ligada: pôr lead na fila já disparava, e
  // fechar a janela ressuscitava o disparo na próxima abertura. Disparo é
  // ação com consequência — tem que ser ligado por alguém, de propósito.
  // `proximoEnvioEm` (epoch ms) acompanha a esteira ligada: sem persistir e
  // recalcular na subida, reiniciar o processo zerava o intervalo em memória
  // e o primeiro tick disparava assim que o WhatsApp reconectasse, pulando o
  // intervalo sorteado — o padrão que o WhatsApp bloqueia.
  esteira: { ligada: false, ligadaEm: null, proximoEnvioEm: null },
  // Abertura com o site já pronto. O link vai na mesma mensagem, nunca um
  // "depois eu te mando". Abrem com o que foi observado e assinam no fim:
  // anunciar-se na primeira linha gasta a única linha que a prévia do WhatsApp
  // mostra, que é onde o leitor decide se abre.
  //
  // São dois porque dizer "acho que seu site caiu" para quem nunca teve site
  // entrega que a mensagem foi disparada sem ninguém olhar. O botão da tela
  // Site pronto escolhe entre eles pelo estado real do lead.
  //
  // O link não é variável: o responsável cola à mão na conversa antes de enviar. Por
  // isso a mensagem termina em quebra de linha, com o cursor onde ele cola.
  // Até três variações por modelo (`texto` + `variacoes`). A fila sorteia uma
  // a cada envio — quinze mensagens idênticas é o padrão que o WhatsApp
  // reconhece e bloqueia; três variações do mesmo conteúdo não é.
  //
  // `ativo: false` tira o modelo das listas de escolha (campanha, resposta
  // rápida) sem apagar: os dois primeiros abaixo ficam desligados por padrão, mas servem para quem já tem site — fora do ar ou
  // nunca teve — porque o `demoUrl` já existe e o link pode ir na mensagem.
  modelos: [
    {
      id: 'modelo-site-caido',
      nome: 'Exemplo — site fora do ar',
      ativo: false,
      texto:
        'Olá! Tentei abrir o site da {{nomeCurto}} e ele não carregou. ' +
        'Trabalho com sites e fiz uma versão de exemplo, sem compromisso. Posso te mandar o link?\n',
      variacoes: [
        'Oi, tudo bem? Fui ver o site da {{nomeCurto}} e ele parece fora do ar. ' +
          'Montei uma versão de exemplo, sem compromisso. Quer dar uma olhada?\n',
        'Olá, tudo bem? O site da {{nomeCurto}} não abriu aqui. ' +
          'Preparei uma proposta de site novo, sem compromisso. Posso enviar?\n',
      ],
    },
    {
      id: 'modelo-sem-site',
      nome: 'Exemplo — empresa sem site',
      ativo: false,
      texto:
        'Olá! Procurei a {{nomeCurto}} no Google e não encontrei um site. ' +
        'Trabalho com sites e montei um exemplo, sem compromisso. Posso te mandar o link?\n',
      variacoes: [
        'Oi, tudo bem? Vi que a {{nomeCurto}} ainda não tem site. ' +
          'Fiz uma versão de exemplo, sem compromisso. Quer ver?\n',
        'Olá! Reparei que a {{nomeCurto}} não tem site no ar. ' +
          'Preparei um exemplo, sem compromisso. Posso enviar?\n',
      ],
    },
    // Os dois modelos de primeiro contato abaixo são exemplos genéricos: troque
    // pelo seu texto antes de usar. A mensagem só avisa que existe um exemplo
    // pronto e pergunta o canal de entrega. Nenhuma variação usa `{{demoUrl}}`,
    // e a guarda que trava mensagem sem link fica desarmada para eles
    // (autoteste "os modelos de abordagem não pedem link nenhum" cobre
    // qualquer modelo `modelo-*`, este incluído).
    {
      id: 'modelo-primeiro-contato-f',
      nome: 'Exemplo — primeiro contato (tratamento no feminino)',
      texto:
        'Oi {{nomeCurto}}, tudo bem? Aqui é [seu nome].\n' +
        'Vi que {{nomeCurto}} ainda não tem site. Como eu trabalho com isso, montei um exemplo para você ver como ficaria.\n' +
        'Posso te mandar por aqui ou prefere por e-mail?',
      variacoes: [
        'Oi {{nomeCurto}}, tudo bem? [Seu nome] aqui.\n' +
          'Procurei o site de {{nomeCurto}} no Google e não achei. Fiz um exemplo de como poderia ser, sem compromisso nenhum.\n' +
          'Quer que eu mande por aqui ou por e-mail?',
        'Oi {{nomeCurto}}! Tudo bem? Sou [seu nome].\n' +
          'Reparei que {{nomeCurto}} está sem site e montei um exemplo, só para você ver.\n' +
          'Te mando por aqui ou por e-mail? Você decide.',
      ],
      // Não passam pela fila nem pelo botão de abordar: são texto de apoio
      // pra tela de conversa, copiado à mão depois que ela responder.
      respostasProntas: [
        {
          titulo: 'Quando ela disser SIM',
          texto:
            'Legal! Vou te mandar agora. Só confirma por favor se o WhatsApp que aparece para os seus clientes é este mesmo.',
        },
        {
          titulo: 'Quando ela perguntar preço antes de ver',
          texto:
            'O valor depende do que você precisa. Dá uma olhada no exemplo primeiro e, se gostar, conversamos sobre as opções e os preços.',
        },
      ],
    },
    {
      id: 'modelo-primeiro-contato-m',
      nome: 'Exemplo — primeiro contato (tratamento no masculino)',
      texto:
        'Oi {{nomeCurto}}, tudo bem? Aqui é [seu nome].\n' +
        'Vi que {{nomeCurto}} ainda não tem site. Como eu trabalho com isso, montei um exemplo para você ver como ficaria.\n' +
        'Posso mandar por aqui ou por e-mail?',
      variacoes: [
        'Oi {{nomeCurto}}, tudo bem? [Seu nome] aqui.\n' +
          'Procurei o site de {{nomeCurto}} e não achei. Fiz um exemplo de como poderia ser, sem compromisso.\n' +
          'Te mando por aqui ou prefere e-mail?',
        'Oi {{nomeCurto}}! Tudo bem? Sou [seu nome].\n' +
          'Reparei que {{nomeCurto}} ainda não tem site e montei um exemplo só para você dar uma olhada.\n' +
          'Mando por aqui ou por e-mail? Você decide.',
      ],
      respostasProntas: [
        {
          titulo: 'Quando ele disser SIM',
          texto:
            'Show! Vou te mandar agora. Só me confirma: o WhatsApp que aparece para os clientes é este mesmo ou é outro?',
        },
        {
          titulo: 'Quando ele perguntar preço antes de ver',
          texto:
            'Depende do que você precisa. Vê o exemplo primeiro e, se gostar, conversamos sobre as opções e os preços.',
        },
      ],
    },
  ],
  // A cota gratuita do Google é mensal, então o contador zera sozinho quando
  // o mês vira. Guardar o mês junto evita depender de um agendador para isso.
  cota: { mes: '', requisicoes: 0, limiteMensal: 1000 },
  leads: {},
  // Número do WhatsApp conectado agora (`cliente.info.wid.user`), gravado por
  // whatsapp.js a cada 'ready'. É o que `registrarMensagem` carimba em cada
  // mensagem como `conta`, para a tela não misturar conversa do número
  // conectado antes com a do número de hoje.
  contaAtual: null,
  // Nome e número de quem escreveu, para a tela não mostrar identificador cru
  // de quem ainda não é lead.
  contatos: {},
  conversas: {},
  // Estado do atendente por conversa: se ela precisa do responsável, por quê, e se
  // já mandou o aviso de "não ouço áudio". Runtime da esteira de disparo
  // (temporizador de agrupamento) não mora aqui — não sobrevive a reinício e
  // não precisa sobreviver.
  atendenteConversas: {},
  // Histórico dos envios do atendente, no mesmo formato de `envios` da fila —
  // é o que sustenta o teto por hora, o teto por conversa e o "nunca repete
  // texto no mesmo dia".
  atendenteEnvios: [],
  fila: [],
  envios: [],
  optout: [],
  agendamentos: [],
  buscas: [],
};

function clonarPadrao() {
  return JSON.parse(JSON.stringify(PADRAO));
}

/**
 * Junta os modelos guardados com os do código.
 *
 * Modelo do padrão acompanha o código enquanto o responsável não o edita; assim que
 * ele salva pela tela, ganha `padrao: false` e nunca mais é tocado.
 *
 * A primeira versão disto só acrescentava o que faltava, e por isso correção de
 * texto no código nunca chegava a quem já tinha banco: o arquivo vencia, e a
 * tela seguia mandando a versão velha. Foi assim que os dois modelos de
 * abordagem continuaram pedindo um link que tinha sido tirado deles.
 */
export function mesclarModelos(guardados, padroes) {
  const modelos = [...(guardados || padroes)];
  for (const padrao of padroes) {
    const i = modelos.findIndex((m) => m.id === padrao.id);
    if (i === -1) modelos.push({ ...padrao });
    else if (modelos[i].padrao !== false) modelos[i] = { ...padrao };
  }
  return modelos;
}

function carregar() {
  try {
    const cru = JSON.parse(fs.readFileSync(ARQUIVO, 'utf8'));
    // Mescla rasa com o padrão para que chaves novas apareçam em bancos antigos.
    const base = clonarPadrao();
    const configuracoes = { ...base.configuracoes, ...(cru.configuracoes || {}) };
    // Ajuste que o código não lê mais some do arquivo em vez de ficar
    // acumulando. Sem isto, toda configuração removida vira lixo permanente no
    // banco de quem já usava a versão anterior.
    for (const chave of Object.keys(configuracoes)) {
      if (!(chave in base.configuracoes)) delete configuracoes[chave];
    }
    // `atendente` é objeto aninhado — a mescla rasa de cima o substitui
    // inteiro quando existe no arquivo, e um campo novo (como `avisarNumero`)
    // sumiria de banco antigo até alguém salvar a tela de novo.
    configuracoes.atendente = { ...base.configuracoes.atendente, ...(cru.configuracoes?.atendente || {}) };
    return {
      ...base,
      ...cru,
      configuracoes,
      modelos: mesclarModelos(cru.modelos, base.modelos),
      atendenteConversas: { ...(cru.atendenteConversas || {}) },
      atendenteEnvios: cru.atendenteEnvios || [],
    };
  } catch (erro) {
    if (erro.code !== 'ENOENT') {
      console.error('[store] db.json ilegível, começando do zero:', erro.message);
    }
    return clonarPadrao();
  }
}

fs.mkdirSync(PASTA_DADOS, { recursive: true });

export const db = carregar();

let pendente = null;

/** Agenda a gravação do banco. Chamadas seguidas viram uma escrita só. */
export function salvar() {
  if (pendente) return;
  pendente = setTimeout(() => {
    pendente = null;
    gravarAgora();
  }, 250);
  pendente.unref?.();
}

/** Grava imediatamente. Usado no desligamento do processo. */
export function gravarAgora() {
  const temporario = `${ARQUIVO}.tmp`;
  fs.writeFileSync(temporario, JSON.stringify(db, null, 2));
  fs.renameSync(temporario, ARQUIVO);
}

process.on('exit', gravarAgora);
for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, () => {
    gravarAgora();
    process.exit(0);
  });
}

/** Data local no formato AAAA-MM-DD, base do teto diário de disparos. */
export function hojeLocal(agora = new Date()) {
  const deslocado = new Date(agora.getTime() - agora.getTimezoneOffset() * 60000);
  return deslocado.toISOString().slice(0, 10);
}

/** Quantos disparos já saíram hoje. */
export function enviosHoje(agora = new Date()) {
  const dia = hojeLocal(agora);
  return db.envios.filter((e) => e.dia === dia).length;
}

/** Registra um disparo e descarta o histórico com mais de 30 dias. */
export function registrarEnvio(leadId, agora = new Date()) {
  db.envios.push({ leadId, dia: hojeLocal(agora), ts: agora.toISOString() });
  const corte = Date.now() - 30 * 24 * 60 * 60 * 1000;
  db.envios = db.envios.filter((e) => new Date(e.ts).getTime() >= corte);
  salvar();
}

/** Mês corrente no formato AAAA-MM. */
function mesAtual(agora = new Date()) {
  return hojeLocal(agora).slice(0, 7);
}

/** Requisições gastas no mês corrente, já zerando quando o mês virou. */
export function cotaAtual(agora = new Date()) {
  const mes = mesAtual(agora);
  if (db.cota.mes !== mes) {
    db.cota.mes = mes;
    db.cota.requisicoes = 0;
    salvar();
  }
  const limite = db.cota.limiteMensal || 1000;
  return {
    mes,
    requisicoes: db.cota.requisicoes,
    limiteMensal: limite,
    restantes: Math.max(0, limite - db.cota.requisicoes),
  };
}

/** Soma requisições gastas numa busca. */
export function registrarRequisicoes(quantas, agora = new Date()) {
  cotaAtual(agora);
  db.cota.requisicoes += quantas;
  salvar();
  return cotaAtual(agora);
}

/**
 * Campos aceitos em `PUT /api/configuracoes`, com o tipo de cada um.
 *
 * A lista é explícita de propósito. A versão anterior varria as chaves que já
 * existiam em `db.configuracoes`, então qualquer campo ausente do padrão era
 * descartado em silêncio — foi assim que a chave do Google era jogada fora
 * enquanto a tela dizia "Configurações salvas".
 */
const CAMPOS_CONFIGURACAO = {
  googleApiKey: 'texto',
  intervaloMinSeg: 'numero',
  intervaloMaxSeg: 'numero',
  tetoDiario: 'numero',
  janelaInicio: 'hora',
  janelaFim: 'hora',
  apenasDiasUteis: 'booleano',
  textoOptOut: 'texto',
};

/** Prefixo que o servidor devolve no lugar da chave real. */
export const MASCARA = '****';

/**
 * Aplica as configurações recebidas do front e devolve o que mudou.
 *
 * Devolver a lista de campos alterados não é enfeite: é o que permite provar,
 * num teste, que a chave realmente entrou.
 */
export function aplicarConfiguracoes(entrada = {}) {
  const alterados = [];

  for (const [chave, tipo] of Object.entries(CAMPOS_CONFIGURACAO)) {
    if (!(chave in entrada)) continue;
    const bruto = entrada[chave];

    if (chave === 'googleApiKey') {
      // A chave mascarada voltando do navegador não pode apagar a chave real.
      if (String(bruto).startsWith(MASCARA)) continue;
      // O .env é a fonte quando existe; a tela só aceita colar uma chave
      // nova quando ele não tem `GOOGLE_MAPS_API_KEY` — colar por cima
      // recriaria a cópia em texto puro que a migração acabou de apagar.
      if (process.env.GOOGLE_MAPS_API_KEY) continue;
    }

    let valor;
    if (tipo === 'hora') {
      valor = String(bruto).trim();
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(valor)) continue;
    } else if (tipo === 'numero') {
      valor = Number(bruto);
      if (!Number.isFinite(valor) || valor <= 0) continue;
      // Tetos de segurança do ritmo valem aqui, no servidor, e não só na tela.
      if (chave === 'tetoDiario') valor = Math.min(200, Math.max(1, Math.floor(valor)));
      if (chave === 'intervaloMinSeg' || chave === 'intervaloMaxSeg') valor = Math.max(5, valor);
    } else if (tipo === 'booleano') {
      valor = bruto === true || bruto === 'true';
    } else {
      valor = String(bruto).trim();
    }

    if (db.configuracoes[chave] === valor) continue;
    db.configuracoes[chave] = valor;
    alterados.push(chave);
  }

  // Intervalo invertido faria o sorteio de espera devolver sempre o mínimo.
  if (db.configuracoes.intervaloMaxSeg < db.configuracoes.intervaloMinSeg) {
    db.configuracoes.intervaloMaxSeg = db.configuracoes.intervaloMinSeg;
    alterados.push('intervaloMaxSeg');
  }

  salvar();
  return alterados;
}

/**
 * `extra` carrega metadado opcional da mensagem — hoje só `deAtendente: true`,
 * para a tela de Conversas distinguir o que o atendente de IA mandou do que
 * saiu da fila ou da mão do responsável.
 *
 * `conta` é carimbada aqui, no ponto por onde toda mensagem passa (fila,
 * atendente, resposta manual pelo painel, entrada do WhatsApp), com o número
 * conectado no momento da gravação. Sem isso, trocar de chip mistura a
 * conversa do número antigo com a de hoje na mesma tela.
 */
export function registrarMensagem(leadId, direcao, texto, agora = new Date(), extra = {}) {
  (db.conversas[leadId] ||= []).push({
    direcao,
    texto,
    ts: agora.toISOString(),
    ...extra,
    conta: db.contaAtual || 'desconhecida',
  });
  salvar();
}

/**
 * Marca `conta: 'desconhecida'` em conversa e contato gravados antes de este
 * campo existir. Roda uma vez na subida do servidor (como `preencherAutonomo`
 * em leads.js): sem isso, mensagem antiga sem `conta` bateria por engano com
 * qualquer número que viesse a se conectar depois.
 */
export function migrarConta() {
  let tocados = 0;
  for (const mensagens of Object.values(db.conversas)) {
    for (const m of mensagens) {
      if (!('conta' in m)) {
        m.conta = 'desconhecida';
        tocados += 1;
      }
    }
  }
  for (const contato of Object.values(db.contatos)) {
    if (!('conta' in contato)) {
      contato.conta = 'desconhecida';
      tocados += 1;
    }
  }
  if (tocados) salvar();
  return tocados;
}

/**
 * Migra a chave do Google Places do banco para o `.env`, quando os dois
 * existem ao mesmo tempo — o `.env` passa a ser a fonte. Não move o valor:
 * só apaga o campo do banco, porque este processo não lê o `.env` sozinho, é
 * o responsável quem cola o valor lá. Roda uma vez na subida do servidor.
 */
export function migrarChaveGoogle() {
  if (!db.configuracoes.googleApiKey || !process.env.GOOGLE_MAPS_API_KEY) return false;
  db.configuracoes.googleApiKey = '';
  salvar();
  console.log('[store] chave do Google migrada de dados/db.json para o .env.');
  return true;
}
