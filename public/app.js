// Interface do sistema de prospecção. Sem framework: a tela é pequena e o
// estado vive no servidor local, então não há o que hidratar.

const $ = (seletor, raiz = document) => raiz.querySelector(seletor);
const $$ = (seletor, raiz = document) => [...raiz.querySelectorAll(seletor)];

const ROTULO_SITE = {
  nenhum: 'sem site',
  fraco: 'só rede social',
  proprio: 'tem site',
  quebrado: 'site fora do ar',
};

/** Estágio com inicial maiúscula na tela; o valor guardado segue minúsculo. */
const rotuloEstagio = (e) => String(e || '').charAt(0).toUpperCase() + String(e || '').slice(1);

/** ISO (UTC) para o valor local que `<input type="datetime-local">` espera. */
function paraDatetimeLocal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const deslocado = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return deslocado.toISOString().slice(0, 16);
}

// Os três passos da produção. O texto abaixo do título diz o que se faz aqui,
// para a tela não depender de o responsável lembrar por que existem três listas.
const PASSOS = {
  leads: {
    titulo: 'Leads',
    passo: 'Passo 1 — garimpo. Filtre a base, confira quem tem site no ar e estrele quem vale virar projeto.',
  },
  favoritos: {
    titulo: '★ Favoritos',
    passo: 'Passo 2 — produção. Os escolhidos que ainda não têm site meu. Copie o prompt, construa o site e marque o ✔ quando estiver pronto.',
  },
  'site-pronto': {
    titulo: 'Site pronto',
    passo: 'Passo 3 — venda. Site construído. Agora é precificar na finalizar-projeto, abordar, fazer follow-up de quem não respondeu e fechar.',
  },
};

let estagios = [];
let resultadosBusca = [];
let leadsAtuais = [];
let modelos = [];
let selecionados = new Set();
let conversasAtuais = [];

// ------------------------------------------------------------------ base

/** Verdadeiro quando o servidor parou de responder. */
let servidorNoAr = true;

function marcarServidor(noAr) {
  if (noAr === servidorNoAr) return;
  servidorNoAr = noAr;
  $('#barra-offline').classList.toggle('oculto', noAr);
  document.body.classList.toggle('offline', !noAr);
}

async function api(caminho, opcoes = {}) {
  let resposta;
  try {
    resposta = await fetch(caminho, opcoes);
  } catch {
    // Falha de rede num servidor local só significa uma coisa: ele morreu.
    // Antes isto virava um "Failed to fetch" minúsculo e listas vazias, que
    // é indistinguível de ter perdido os dados.
    marcarServidor(false);
    throw new Error('O servidor parou. Reabra o programa (npm start).');
  }
  marcarServidor(true);
  const tipo = resposta.headers.get('content-type') || '';
  const corpo = tipo.includes('json') ? await resposta.json() : await resposta.text();
  if (!resposta.ok) throw new Error(corpo?.erro || `Erro ${resposta.status}`);
  return corpo;
}

function avisar(texto, erro = false) {
  const caixa = $('#brinde');
  caixa.textContent = texto;
  caixa.classList.toggle('erro', erro);
  caixa.classList.remove('oculto');
  clearTimeout(avisar.timer);
  avisar.timer = setTimeout(() => caixa.classList.add('oculto'), erro ? 8000 : 4000);
}

function escapar(texto) {
  return String(texto ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function faixa(score) {
  if (score >= 75) return 'quente';
  if (score >= 50) return 'morno';
  return 'frio';
}

function hora(iso) {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// ------------------------------------------------------------------ tema

/**
 * Tema claro ou escuro, lembrado no navegador.
 *
 * O valor já foi aplicado no <head>, antes do CSS, para a tela não piscar
 * branca ao abrir no escuro. Aqui só ficam a troca e o rótulo do botão.
 */
let fimDaTransicao = null;

function aplicarTema(tema, comEsvanecimento = false) {
  const raiz = document.documentElement;
  if (comEsvanecimento) {
    raiz.classList.add('trocando-tema');
    clearTimeout(fimDaTransicao);
    // A classe sai depois da transição para não deixar a tela inteira lenta.
    fimDaTransicao = setTimeout(() => raiz.classList.remove('trocando-tema'), 320);
  }
  raiz.dataset.tema = tema;
  // O botão anuncia para onde vai, não onde está.
  $('#rotulo-tema').textContent = tema === 'escuro' ? 'Tema claro' : 'Tema escuro';
  try {
    localStorage.setItem('tema', tema);
  } catch {
    /* navegador sem armazenamento: o tema vale só nesta aba */
  }
  // O Leaflet mede o container ao desenhar; sem isto o mapa fica com faixas
  // cinzas depois da troca.
  if (mapa) setTimeout(() => mapa.invalidateSize(), 60);
}

$('#trocar-tema').addEventListener('click', () => {
  aplicarTema(document.documentElement.dataset.tema === 'escuro' ? 'claro' : 'escuro', true);
});

// -------------------------------------------------------------- navegação

$$('.aba').forEach((aba) => {
  aba.addEventListener('click', () => {
    $$('.aba').forEach((a) => a.classList.toggle('ativa', a === aba));
    $$('.tela').forEach((t) => t.classList.toggle('ativa', t.dataset.tela === aba.dataset.tela));
    if (aba.dataset.tela === 'leads') {
      // Os dois itens abrem a mesma tela; o que muda é o filtro com que ela
      // abre. "Favoritos" mostra todos os favoritos, sem herdar filtro de
      // antes — lista exclusiva que esconde parte dela não serve para nada.
      // Favoritos mostra quem ainda espera site; Site pronto mostra quem já
      // tem o meu. São a mesma lista de estrela partida em antes e depois da
      // entrega, e por isso um esconde o outro.
      if (aba.id === 'aba-favoritos' || aba.id === 'aba-site-pronto') {
        limparFiltros();
        $('#filtro-favoritos').checked = true;
        $('#filtro-site-pronto').value = aba.id === 'aba-site-pronto' ? 'sim' : 'nao';
      } else {
        $('#filtro-favoritos').checked = false;
        $('#filtro-site-pronto').value = '';
      }
      mostrarPasso(aba.id === 'aba-leads' ? 'leads' : aba.id.replace('aba-', ''));
      selecionados = new Set();
      carregarLeads();
    }
    if (aba.dataset.tela === 'automacao') {
      carregarFila();
      carregarAgendamentos();
      carregarConfiguracoes();
    }
    if (aba.dataset.tela === 'zap') {
      carregarConversas();
      carregarDiagnosticoAtendente();
    }
    if (aba.dataset.tela === 'configuracoes') carregarConfiguracoes();
  });
});

/**
 * Troca o passo da produção: título, explicação e quais controles aparecem.
 *
 * A visibilidade é CSS em cima de `data-vista`; aqui só se diz onde estamos.
 * Os campos escondidos continuam no DOM e já foram zerados pela navegação, de
 * modo que nenhum filtro invisível continua valendo.
 */
function mostrarPasso(vista) {
  const passo = PASSOS[vista] || PASSOS.leads;
  document.body.dataset.vista = vista;
  $('#titulo-vista').textContent = passo.titulo;
  $('#passo-vista').textContent = passo.passo;
}

mostrarPasso('leads');

// ------------------------------------------------------------ estado geral

async function pulso() {
  try {
    const estado = await api('/api/estado');
    estagios = estado.estagios;
    preencherEstagios();

    const zap = estado.whatsapp;
    const pilulaZap = $('#pilula-zap');
    pilulaZap.textContent = `WhatsApp: ${zap.status}${zap.numero ? ` (${zap.numero})` : ''}`;
    pilulaZap.classList.toggle('ligado', zap.status === 'conectado');

    const f = estado.fila;
    $('#pilula-fila').textContent =
      `Fila: ${f.pendentes} · hoje ${f.enviadosHoje}/${f.tetoDiario}`;

    $('#aviso-chave').classList.toggle('oculto', estado.temChaveGoogle);
    $('#totais-leads').textContent =
      `${estado.totais.leads} na base · ${estado.totais.semSite} sem site · ${estado.totais.quentes} quentes`;

    pintarEstadoZap(zap);
    pintarEstadoFila(f);
    pintarCota(estado.cota);
  } catch (erro) {
    $('#pilula-zap').textContent = 'Servidor não responde';
  }
}

function preencherEstagios() {
  const alvos = [$('#filtro-estagio'), $('#acao-estagio')];
  if (alvos[0].options.length > 1) return;
  for (const estagio of estagios) {
    alvos[0].append(new Option(rotuloEstagio(estagio), estagio));
    alvos[1].append(new Option(rotuloEstagio(estagio), estagio));
  }
}

// ----------------------------------------------------------------- busca

// Teto de regiões, igual ao do servidor. Não é limite técnico: é freio de cota,
// porque cada região multiplica a busca inteira.
const MAXIMO_REGIOES = 3;

const busca = {
  categorias: new Set(),
  regioes: [],
  raio: 5,
  captura: 'telefone',
  maximo: 40,
  modo: 'empresas',
};

let mapa = null;
// Um desenho por região, na mesma ordem de `busca.regioes`.
let desenhos = [];

/** Mapa de escolha de região. Sem ponto marcado, vale só a cidade digitada. */
function montarMapa() {
  if (mapa || !window.L) return;
  mapa = L.map('mapa', { zoomControl: true }).setView([-15.79, -47.88], 4);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '(c) OpenStreetMap',
  }).addTo(mapa);
  mapa.on('click', (evento) => marcarPonto(evento.latlng.lat, evento.latlng.lng));
}

/**
 * Acrescenta uma região, até o teto.
 *
 * Três regiões existem para furar o teto de 60 resultados por consulta, que é
 * da API do Google e não nosso: a única saída é multiplicar consultas. O quarto
 * clique é recusado com aviso em vez de trocar a primeira em silêncio — trocar
 * calado faria o responsável buscar uma região achando que buscou duas.
 */
function marcarPonto(lat, lng) {
  if (busca.regioes.length >= MAXIMO_REGIOES) {
    avisar(
      `São no máximo ${MAXIMO_REGIOES} regiões por busca. Clique num círculo para tirá-lo.`,
      true,
    );
    return;
  }
  busca.regioes.push({ lat, lng });

  const marcador = L.marker([lat, lng]).addTo(mapa);
  const circulo = L.circle([lat, lng], {
    radius: busca.raio * 1000,
    color: '#001ffe',
    weight: 1,
  }).addTo(mapa);
  // Clicar no que já está desenhado remove aquela região. É o desfazer, e vale
  // no marcador e no círculo porque o alvo do clique varia com o zoom.
  const tirar = (evento) => {
    if (evento?.originalEvent) L.DomEvent.stopPropagation(evento);
    removerRegiao(lat, lng);
  };
  marcador.on('click', tirar);
  circulo.on('click', tirar);
  marcador.bindTooltip('Clique para tirar esta região');

  desenhos.push({ marcador, circulo });
  avisarSobreOPonto();
  estimarCusto();
}

function removerRegiao(lat, lng) {
  const i = busca.regioes.findIndex((r) => r.lat === lat && r.lng === lng);
  if (i === -1) return;
  mapa.removeLayer(desenhos[i].marcador);
  mapa.removeLayer(desenhos[i].circulo);
  desenhos.splice(i, 1);
  busca.regioes.splice(i, 1);
  avisarSobreOPonto();
  estimarCusto();
}

$('#limpar-ponto').addEventListener('click', () => {
  for (const d of desenhos) {
    mapa.removeLayer(d.marcador);
    mapa.removeLayer(d.circulo);
  }
  desenhos = [];
  busca.regioes = [];
  avisarSobreOPonto();
  estimarCusto();
});

$('#raio').addEventListener('input', (evento) => {
  busca.raio = Number(evento.target.value);
  $('#saida-raio').textContent = busca.raio + ' km';
  // O raio é um só para todas: três bairros do mesmo tamanho é o caso comum, e
  // um raio por região exigiria selecionar o círculo antes de mexer no cursor.
  for (const d of desenhos) d.circulo.setRadius(busca.raio * 1000);
  avisarSobreOPonto();
});

/**
 * Diz qual dos dois está mandando na busca.
 *
 * Ponto e cidade juntos não somam: o ponto vence e a cidade é ignorada. Sem
 * este aviso, marcar outra região com "Cidade Exemplo" ainda escrito no campo dá a
 * impressão de que a busca ignorou o mapa — que foi exatamente o que aconteceu
 * enquanto o servidor mandava os dois para o Google.
 */
function avisarSobreOPonto() {
  const dica = $('#dica-ponto');
  const cidade = $('#cidade').value.trim();
  const n = busca.regioes.length;
  if (!n) {
    dica.textContent = cidade
      ? `Buscando por "${cidade}". Clique no mapa para mandar pela região em vez do texto.`
      : 'Nenhuma região no mapa. Sem região, vale só a cidade escrita acima.';
    $('#cidade').classList.remove('ignorado');
    $('#bairro').classList.remove('ignorado');
    return;
  }
  const onde = busca.regioes
    .map((r) => `${r.lat.toFixed(3)}, ${r.lng.toFixed(3)}`)
    .join(' · ');
  dica.textContent =
    `${n} ${n === 1 ? 'região fincada' : 'regiões fincadas'} (${onde}), raio de ` +
    `${busca.raio} km em cada. A busca roda em ${n === 1 ? 'uma' : 'todas'} e junta o resultado` +
    (n < MAXIMO_REGIOES ? `. Cabem ${MAXIMO_REGIOES - n} a mais` : '') +
    (cidade ? ` — "${cidade}" fica de fora desta busca.` : '.');
  $('#cidade').classList.add('ignorado');
  $('#bairro').classList.add('ignorado');
}

$('#cidade').addEventListener('input', avisarSobreOPonto);

/**
 * Profundidade da consulta.
 *
 * O rótulo antigo era "quantos por categoria", com um cursor de 20 a 60. Era a
 * API vazando na tela: o teto de 3 páginas de 20 é **por consulta**, e cada
 * categoria é uma consulta — então o cursor de resultados sempre foi um cursor
 * de páginas fantasiado. Três posições porque só existem três páginas.
 *
 * Quantos leads saem disso depende de categorias e regiões, e esse número já
 * aparece no custo previsto, logo abaixo do botão, que é onde ele decide algo.
 */
$('#filtro-profundidade').addEventListener('click', (evento) => {
  const opcao = evento.target.closest('.opcao');
  if (!opcao) return;
  busca.maximo = Number(opcao.dataset.maximo);
  $$('#filtro-profundidade .opcao').forEach((o) => o.classList.toggle('ativa', o === opcao));
  estimarCusto();
});

$('#filtro-captura').addEventListener('click', (evento) => {
  const opcao = evento.target.closest('.opcao');
  if (!opcao) return;
  busca.captura = opcao.dataset.captura;
  $$('#filtro-captura .opcao').forEach((o) => o.classList.toggle('ativa', o === opcao));
});

/**
 * A chave entre os dois catálogos.
 *
 * Troca a lista inteira em vez de filtrar a de sempre, porque garimpar autônomo
 * entre 341 chips de clínica e loja é justamente o problema que ela resolve. E
 * limpa a seleção: categoria de um catálogo não existe no outro, e manter a
 * marcação daria busca fantasma — chip apagado continuando a pesar na consulta.
 */
$('#filtro-modo').addEventListener('click', async (evento) => {
  const opcao = evento.target.closest('.opcao');
  if (!opcao || opcao.dataset.modo === busca.modo) return;
  busca.modo = opcao.dataset.modo;
  $$('#filtro-modo .opcao').forEach((o) => o.classList.toggle('ativa', o === opcao));
  busca.categorias.clear();
  $('#filtro-categorias').value = '';
  $('#dica-autonomos').classList.toggle('oculto', busca.modo !== 'autonomos');
  await carregarCategorias();
  estimarCusto();
});

// O contorno azul do chip diz outra coisa que o resto da tela: não é o score do
// lead, que só existe depois da busca, é a categoria que costuma fechar site —
// ticket alto, compra decidida no olho, dono que decide sozinho. Vem do
// servidor em `quentes`, e só o catálogo de autônomos manda esse campo.
const TITULO_QUENTE =
  'Costuma fechar site: ticket alto e compra decidida por portfólio ou autoridade.';

async function carregarCategorias() {
  const grupos = await api(`/api/categorias?modo=${busca.modo}`);
  $('#lista-categorias').innerHTML = grupos
    .map((g) => {
      const quentes = new Set(g.quentes || []);
      return (
        '<div class="grupo-categoria">' + escapar(g.grupo) + '</div><div class="chips">' +
        g.itens
          .map((i) => {
            const alvo = quentes.has(i);
            // O título carrega o que a cor sozinha não diz — e é o que sobra
            // para quem não distingue a borda.
            return (
              '<button type="button" class="chip' + (alvo ? ' alvo' : '') + '"' +
              (alvo ? ' title="' + TITULO_QUENTE + '"' : '') +
              ' data-categoria="' + escapar(i) + '">' +
              escapar(i) + '</button>'
            );
          })
          .join('') +
        '</div>'
      );
    })
    .join('');
}

$('#lista-categorias').addEventListener('click', (evento) => {
  const chip = evento.target.closest('.chip');
  if (!chip) return;
  const categoria = chip.dataset.categoria;
  if (busca.categorias.has(categoria)) busca.categorias.delete(categoria);
  else busca.categorias.add(categoria);
  chip.classList.toggle('ativa');
  estimarCusto();
});

$('#filtro-categorias').addEventListener('input', (evento) => {
  const termo = evento.target.value.trim().toLowerCase();
  $$('#lista-categorias .chip').forEach((chip) => {
    chip.classList.toggle('oculto', !!termo && !chip.textContent.toLowerCase().includes(termo));
  });
  // Some o título do grupo que ficou sem nenhum chip visível.
  $$('#lista-categorias .chips').forEach((grupo) => {
    const vazio = ![...grupo.children].some((c) => !c.classList.contains('oculto'));
    grupo.classList.toggle('oculto', vazio);
    if (grupo.previousElementSibling) {
      grupo.previousElementSibling.classList.toggle('oculto', vazio);
    }
  });
});

/**
 * Cada 20 resultados é uma requisição, e cada região refaz a busca inteira.
 *
 * A região é o multiplicador que estoura cota sem avisar: dez categorias em três
 * regiões são noventa requisições, quase 10% do mês numa tacada. Por isso ela
 * aparece na conta escrita, antes do clique, e não só no total.
 */
function estimarCusto() {
  const quantas = busca.categorias.size;
  if (!quantas) {
    $('#custo-previsto').textContent = 'Marque ao menos uma categoria.';
    return;
  }
  const paginas = Math.min(3, Math.ceil(busca.maximo / 20));
  const regioes = Math.max(1, busca.regioes.length);
  const total = quantas * paginas * regioes;
  $('#custo-previsto').textContent =
    quantas + (quantas === 1 ? ' categoria' : ' categorias') +
    (busca.regioes.length > 1 ? ` × ${regioes} regiões` : '') +
    ' · até ' + total + (total === 1 ? ' requisição' : ' requisições') +
    ' e ' + quantas * busca.maximo * regioes + ' resultados.';
}

function pintarCota(cota) {
  if (!cota) return;
  const pct = Math.min(100, (cota.requisicoes / cota.limiteMensal) * 100);
  $('#barra-cota').style.width = pct + '%';
  $('.barra-cota').classList.toggle('esgotando', cota.restantes < 100);
  $('#texto-cota').textContent =
    cota.requisicoes + ' de ' + cota.limiteMensal + ' requisições gastas em ' + cota.mes +
    '. Sobram ' + cota.restantes + ' — algo como ' + cota.restantes * 20 + ' empresas.';
}

$('#iniciar-busca').addEventListener('click', async (evento) => {
  const botao = evento.target;
  botao.disabled = true;
  botao.textContent = 'Buscando…';
  try {
    const resposta = await api('/api/buscar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        categorias: [...busca.categorias],
        cidade: $('#cidade').value,
        bairro: $('#bairro').value,
        regioes: busca.regioes,
        raio: busca.raio * 1000,
        maximo: busca.maximo,
        somenteComTelefone: busca.captura === 'telefone',
      }),
    });
    resultadosBusca = resposta.resultados;
    const semSite = resultadosBusca.filter((r) => r.tipoSite === 'nenhum').length;
    const c = resposta.conferencia || {};
    const falhou = resposta.falhas && resposta.falhas.length
      ? ' ' + resposta.falhas.length + ' categorias falharam: ' + resposta.falhas[0].erro
      : '';
    // O resumo conta três coisas diferentes e cada uma muda uma decisão: quantos
    // valem a pena, quantos já são seus, e quanto a busca custou.
    const partes = [
      resultadosBusca.length + ' resultados em "' + resposta.consulta + '"',
      semSite + ' sem site',
    ];
    if (c.quebrados) partes.push(c.quebrados + ' com site fora do ar');
    if (resposta.repetidos) partes.push(resposta.repetidos + ' já na base');
    partes.push('gastou ' + resposta.requisicoes + ' requisições');
    if (c.conferidos || c.reaproveitados) {
      const conferidos = c.conferidos === 1 ? '1 site conferido agora' : c.conferidos + ' sites conferidos agora';
      const reusados = c.reaproveitados === 1
        ? ' e 1 aproveitado da base'
        : ' e ' + c.reaproveitados + ' aproveitados da base';
      partes.push(conferidos + (c.reaproveitados ? reusados : '') + ', sem gastar cota');
    }
    $('#resumo-busca').textContent = partes.join(' · ') + '.' + falhou;
    $('#resumo-busca').classList.remove('oculto');
    $('#acoes-busca').classList.toggle('oculto', !resultadosBusca.length);
    pintarCota(resposta.cota);
    desenharBusca();
  } catch (erro) {
    avisar(erro.message, true);
  } finally {
    botao.disabled = false;
    botao.textContent = 'Buscar';
  }
});

function desenharBusca() {
  // Quem já está na base continua no array, com o índice preservado: esconder é
  // decisão de exibição, e o `data-indice` é que liga a linha ao resultado.
  const esconder = $('#esconder-repetidos').checked;
  const visiveis = resultadosBusca
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => !esconder || !r.jaExiste);

  if (!visiveis.length) {
    $('#resultados-busca').innerHTML = resultadosBusca.length
      ? '<p class="dica">Todos os resultados já estão na base. Desmarque "Esconder quem já está na base" para revê-los.</p>'
      : '';
    return;
  }

  $('#resultados-busca').innerHTML = visiveis
    .map(({ r, i }) => {
      const marcas = [
        '<span class="marca-texto ' + (r.tipoSite === 'nenhum' ? 'destaque' : '') + '">' +
          ROTULO_SITE[r.tipoSite] + '</span>',
        r.temWhatsapp
          ? '<span class="marca-texto">WhatsApp</span>'
          : '<span class="marca-texto alerta">sem celular</span>',
        '<span>' + escapar(r.buscadoPor || r.categoria || '—') + '</span>',
        '<span>' + escapar(r.telefone || 'sem telefone') + '</span>',
        '<span>' + escapar([r.bairro, r.cidade].filter(Boolean).join(', ')) + '</span>',
        '<span>' + (r.nota || '—') + ' ★ (' + r.avaliacoes + ')</span>',
        r.jaExiste ? '<span class="marca-texto">já está na base</span>' : '',
        r.siteStatus === 'incerto'
          ? '<span class="marca-texto" title="' + escapar(r.siteDetalhe || '') + '">site não conferido</span>'
          : '',
        r.autonomo
          ? '<span class="marca-texto destaque" title="' + escapar(r.autonomo) + '">autônomo</span>'
          : '',
      ].join('');
      const maps = r.mapsUrl
        ? '<a class="botao" href="' + escapar(r.mapsUrl) + '" target="_blank" rel="noreferrer">Maps</a>'
        : '';
      return (
        '<div class="item ' + faixa(r.score) + ' ' + (r.jaExiste ? 'repetido' : '') + '">' +
        '<input type="checkbox" data-indice="' + i + '" ' + (r.jaExiste ? '' : 'checked') + ' />' +
        '<div class="score">' + r.score + '</div>' +
        '<div><div class="item-titulo">' + escapar(r.nome) + '</div>' +
        '<div class="item-linha">' + marcas + '</div></div>' +
        '<div class="item-acoes">' + maps + '</div></div>'
      );
    })
    .join('');
}

$('#esconder-repetidos').addEventListener('change', desenharBusca);

$('#marcar-todos-busca').addEventListener('change', (evento) => {
  $$('#resultados-busca input[type=checkbox]').forEach((c) => {
    c.checked = evento.target.checked;
  });
});

$('#importar-selecionados').addEventListener('click', async () => {
  const escolhidos = $$('#resultados-busca input[type=checkbox]')
    .filter((c) => c.checked)
    .map((c) => resultadosBusca[Number(c.dataset.indice)]);
  if (!escolhidos.length) return avisar('Nenhum resultado marcado.', true);
  const resumo = await api('/api/leads/importar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resultados: escolhidos }),
  });
  avisar(resumo.novos + ' leads novos, ' + resumo.atualizados + ' atualizados.');
  return pulso();
});

// ----------------------------------------------------------------- leads

/** Os filtros da tela de Leads, num lugar só: a lista e o CSV usam os mesmos. */
function filtrosDaBase() {
  return new URLSearchParams({
    busca: $('#filtro-busca').value,
    estagio: $('#filtro-estagio').value,
    categoria: $('#filtro-categoria').value,
    cidade: $('#filtro-cidade').value,
    scoreMin: $('#filtro-score').value,
    scoreMax: $('#filtro-score-max').value,
    semSite: $('#filtro-sem-site').checked ? '1' : '',
    comWhatsapp: $('#filtro-com-whatsapp').checked ? '1' : '',
    semContato: $('#filtro-sem-contato').checked ? '1' : '',
    favoritos: $('#filtro-favoritos').checked ? '1' : '',
    soAutonomos: $('#filtro-autonomos').checked ? '1' : '',
    sitePronto: $('#filtro-site-pronto').value,
  });
}

async function carregarLeads() {
  try {
    leadsAtuais = await api(`/api/leads?${filtrosDaBase()}`);
    desenharLeads();
    carregarFacetas();
  } catch (erro) {
    // A lista anterior fica na tela. Apagá-la aqui é o que fazia uma queda do
    // servidor parecer perda de dados.
    avisar(erro.message, true);
  }
}

/**
 * Preenche os filtros com o que existe na base, não com o catálogo inteiro.
 *
 * O total ao lado de cada opção é o que evita o clique que devolve lista vazia
 * — o motivo pelo qual filtrar dava mais trabalho do que marcar na mão.
 */
async function carregarFacetas() {
  const { categorias, cidades } = await api('/api/leads/facetas');

  const encher = (seletor, rotuloTodos, lista) => {
    const campo = $(seletor);
    const atual = campo.value;
    campo.innerHTML =
      `<option value="">${rotuloTodos}</option>` +
      lista
        .map((f) => `<option value="${escapar(f.valor)}">${escapar(f.valor)} (${f.total})</option>`)
        .join('');
    if (atual) campo.value = atual;
  };

  encher('#filtro-categoria', 'Todas', categorias);
  encher('#filtro-cidade', 'Todas', cidades);
  $('#lista-categorias-datalist').innerHTML = categorias
    .map((c) => `<option value="${escapar(c.valor)}"></option>`)
    .join('');
}

function desenharLeads() {
  $('#lista-leads').innerHTML = leadsAtuais.length
    ? leadsAtuais
        .map(
          (l) => `
      <div class="item ${faixa(l.score)}">
        <input type="checkbox" data-id="${escapar(l.id)}" ${selecionados.has(l.id) ? 'checked' : ''} />
        <div class="score">${l.score}</div>
        <div>
          <input class="item-titulo nome-curto" data-nome="${escapar(l.id)}"
                 value="${escapar(l.nomeCurto || l.nome)}"
                 title="Nome usado nas mensagens. Cadastro do Google: ${escapar(l.nome)}" />
          ${
            (l.nomeCurto || l.nome) !== l.nome
              ? `<div class="nome-original">Google: ${escapar(l.nome)}</div>`
              : ''
          }
          <div class="item-linha">
            <span class="marca-texto ${l.tipoSite === 'nenhum' || l.tipoSite === 'quebrado' ? 'destaque' : ''}"
                  title="${escapar(l.siteDetalhe || '')}">${ROTULO_SITE[l.tipoSite]}</span>
            ${
              l.tipoSite === 'proprio' && !l.siteStatus
                ? '<span class="marca-texto">site não conferido</span>'
                : ''
            }
            ${
              l.siteStatus === 'incerto'
                ? `<span class="marca-texto" title="${escapar(l.siteDetalhe || '')}">não deu para conferir</span>`
                : ''
            }
            ${
              l.autonomo
                ? `<span class="marca-texto" title="${escapar(l.autonomo)}">autônomo</span>`
                : ''
            }
            ${l.temWhatsapp ? '' : '<span class="marca-texto alerta">sem celular</span>'}
            ${l.optout ? '<span class="marca-texto alerta">descadastrado</span>' : ''}
            ${l.respondeu ? '<span class="marca-texto destaque">respondeu</span>' : ''}
            <span>${escapar(l.telefone || 'sem telefone')}</span>
            <span>${escapar([l.bairro, l.cidade].filter(Boolean).join(', '))}</span>
            ${l.contatadoEm ? `<span>contatado ${hora(l.contatadoEm)}</span>` : ''}
          </div>
        </div>
        <div class="item-acoes">
          <button type="button" class="acao estrela ${l.favorito ? 'ligada' : ''}"
                  data-favorito="${escapar(l.id)}"
                  aria-pressed="${l.favorito ? 'true' : 'false'}"
                  title="${l.favorito ? 'Tirar da lista de favoritos' : 'Marcar como favorito'}">${l.favorito ? '★' : '☆'}</button>
          ${acoesDeFavorito(l)}
          ${acoesDoLead(l)}
          <input type="datetime-local" class="reuniao" data-reuniao="${escapar(l.id)}"
                 value="${escapar(paraDatetimeLocal(l.reuniaoEm))}"
                 title="Reunião marcada. Marcar ou desmarcar não muda o estágio sozinho." />
          <select data-estagio="${escapar(l.id)}">
            ${estagios
              .map(
                (e) =>
                  `<option value="${escapar(e)}" ${e === l.estagio ? 'selected' : ''}>${rotuloEstagio(e)}</option>`,
              )
              .join('')}
          </select>
        </div>
      </div>`,
        )
        .join('')
    : '<p class="dica">Nada na base com esse filtro.</p>';
  atualizarContagem();
}

/**
 * A estrela é escolha do responsável, não pontuação: o score diz quem parece bom, a
 * estrela diz quem ele decidiu que é bom. Por isso ela sobrevive à reimportação
 * e tem lista própria na lateral.
 */
/**
 * Abre a conversa no WhatsApp com a abordagem já digitada.
 *
 * Não passa pela fila de propósito: aqui o responsável lê, ajusta se quiser e aperta
 * enviar. Por isso não consome o teto diário e não leva o aviso de descadastro
 * automático — não é disparo em massa, é ele escrevendo para uma pessoa.
 */
async function abordarNoWhatsapp(id) {
  try {
    const r = await api(`/api/leads/${encodeURIComponent(id)}/mensagem`);
    window.open(`https://wa.me/${r.jid.replace(/@.*/, '')}?text=${encodeURIComponent(r.texto)}`, '_blank');
    avisar(`Conversa aberta com o modelo "${r.modelo}". Confira antes de enviar.`);
  } catch (erro) {
    avisar(erro.message, true);
  }
}

$('#lista-leads').addEventListener('click', async (evento) => {
  const abordar = evento.target.closest('[data-abordar]');
  if (abordar) return abordarNoWhatsapp(abordar.dataset.abordar);

  const copiar = evento.target.closest('[data-prompt]');
  if (copiar) {
    const lead = leadsAtuais.find((l) => l.id === copiar.dataset.prompt);
    if (!lead) return;
    try {
      await navigator.clipboard.writeText(resumoDoLead(lead));
      avisar(`Dados de ${lead.nomeCurto || lead.nome} copiados.`);
    } catch {
      avisar('O navegador recusou a área de transferência. Copie pelo console.', true);
    }
    return;
  }

  const entregue = evento.target.closest('[data-site-pronto]');
  if (entregue) {
    const lead = leadsAtuais.find((l) => l.id === entregue.dataset.sitePronto);
    if (!lead) return;
    const desejado = !lead.sitePronto;
    entregue.disabled = true;
    try {
      await api(`/api/leads/${encodeURIComponent(lead.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sitePronto: desejado }),
      });
      lead.sitePronto = desejado;
      avisar(
        desejado
          ? `${lead.nomeCurto || lead.nome} foi para Site pronto.`
          : `${lead.nomeCurto || lead.nome} voltou para Favoritos.`,
      );
      // A linha muda de lista, então some da que está aberta. Recarregar é o
      // que faz a mudança aparecer em vez de deixar o lead no lugar errado.
      if ($('#filtro-site-pronto').value) await carregarLeads();
      else desenharLeads();
    } catch (erro) {
      avisar(erro.message, true);
    } finally {
      entregue.disabled = false;
    }
    return;
  }

  const botao = evento.target.closest('[data-favorito]');
  if (!botao) return;
  const id = botao.dataset.favorito;
  const lead = leadsAtuais.find((l) => l.id === id);
  if (!lead) return;
  const desejado = !lead.favorito;
  botao.disabled = true;
  try {
    await api(`/api/leads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorito: desejado }),
    });
    lead.favorito = desejado;
    // Tirar a estrela dentro da lista de favoritos tem que sumir com a linha,
    // senão a lista exclusiva passa a mostrar quem não é mais favorito.
    if (!desejado && $('#filtro-favoritos').checked) await carregarLeads();
    else desenharLeads();
  } catch (erro) {
    avisar(erro.message, true);
  } finally {
    botao.disabled = false;
  }
});

$('#lista-leads').addEventListener('change', async (evento) => {
  const alvo = evento.target;
  if (alvo.type === 'checkbox') {
    if (alvo.checked) selecionados.add(alvo.dataset.id);
    else selecionados.delete(alvo.dataset.id);
    atualizarContagem();
  }
  if (alvo.dataset.nome) {
    const lead = leadsAtuais.find((l) => l.id === alvo.dataset.nome);
    if (lead && lead.nomeCurto !== alvo.value) {
      await api(`/api/leads/${encodeURIComponent(alvo.dataset.nome)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nomeCurto: alvo.value }),
      });
      lead.nomeCurto = alvo.value.trim();
      avisar('Nome atualizado.');
    }
  }
  if (alvo.dataset.estagio) {
    await api(`/api/leads/${encodeURIComponent(alvo.dataset.estagio)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ estagio: alvo.value }),
    });
    avisar('Estágio atualizado.');
    pulso();
  }
  if (alvo.dataset.reuniao) {
    const lead = leadsAtuais.find((l) => l.id === alvo.dataset.reuniao);
    // O `datetime-local` interpreta e devolve hora local; `Date` faz a volta
    // pro UTC que o resto do sistema guarda. Campo vazio desmarca a reunião
    // sem tocar no estágio — são registros independentes.
    const iso = alvo.value ? new Date(alvo.value).toISOString() : null;
    await api(`/api/leads/${encodeURIComponent(alvo.dataset.reuniao)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reuniaoEm: iso }),
    });
    if (lead) lead.reuniaoEm = iso;
    avisar(iso ? 'Reunião marcada.' : 'Reunião desmarcada.');
  }
});

/** Endereço do Instagram a partir do que o responsável digitou: @perfil ou URL. */
function urlInstagram(valor) {
  const bruto = String(valor || '').trim();
  if (!bruto) return '';
  if (/^https?:\/\//i.test(bruto)) return bruto;
  return `https://instagram.com/${bruto.replace(/^@/, '')}`;
}

/**
 * Os dois atalhos que só existem para quem tem estrela.
 *
 * Ficam fora de `acoesDoLead` porque não são links: um copia texto e o outro
 * muda o estado do lead. Aparecem só no favorito porque é lá que a decisão de
 * virar projeto acontece — na lista longa seriam ruído em cada linha.
 */
function acoesDeFavorito(l) {
  if (!l.favorito) return '';
  const pronto = !!l.sitePronto;
  // Abordar só faz sentido depois que o site existe, então o botão vive na
  // tela Site pronto. Antes disso não há link para mandar.
  const abordar = pronto
    ? `<button type="button" class="acao abordar" data-abordar="${escapar(l.id)}"
               title="Abrir a conversa no WhatsApp com a abordagem escrita">\u{1F680}</button>`
    : '';
  return (
    abordar +
    `<button type="button" class="acao prompt" data-prompt="${escapar(l.id)}"
             title="Copiar os dados deste lead">\u{1F4CB}</button>` +
    `<button type="button" class="acao entregue ${pronto ? 'ligada' : ''}"
             data-site-pronto="${escapar(l.id)}" aria-pressed="${pronto ? 'true' : 'false'}"
             title="${pronto ? 'Voltar para Favoritos: ainda sem site pronto' : 'Marcar como site pronto e mover para Site pronto'}">\u2714</button>`
  );
}

/**
 * Resumo do lead em texto puro, para colar em anotações, num CRM ou numa
 * conversa com quem vai trabalhar o cliente.
 *
 * O dado do Google é ponto de partida, não verdade: nome de sócio, horário e
 * área de atuação já vieram errados de lá, então confirme antes de usar.
 */
function resumoDoLead(l) {
  const nome = l.nomeCurto || l.nome;
  const linha = (rotulo, valor) => `- ${rotulo}: ${valor || 'não tenho'}`;
  const local = [l.bairro, l.cidade, l.uf].filter(Boolean).join(', ');

  return [
    `Lead: ${nome}`,
    '',
    linha('Nome no Google', l.nome),
    linha('Nome de tratamento', nome),
    linha('Categoria', l.categoria || l.buscadoPor),
    linha('Telefone', l.telefone),
    linha('Endereço', [l.endereco, local].filter(Boolean).join(' — ')),
    linha('Ficha no Google Maps', l.mapsUrl),
    linha('Site atual', l.site),
    linha('Instagram', urlInstagram(l.instagram)),
    linha('E-mail', l.email),
    linha('Site de demonstração', l.demoUrl),
    `- Avaliações no Google: ${l.avaliacoes || 0}, nota ${l.nota || '—'}`,
    l.notas ? `- Anotações: ${l.notas}` : '',
  ].join('\n');
}

/**
 * Os atalhos da linha: conversa, site, Maps e Instagram.
 *
 * O que não existe naquele lead aparece apagado em vez de sumir — assim a
 * coluna não muda de largura de linha para linha, e dá para ver de relance
 * quem não tem WhatsApp sem precisar ler.
 */
function acoesDoLead(l) {
  const zap = l.jid ? `https://wa.me/${l.jid.replace(/@.*/, '')}` : '';
  const insta = urlInstagram(l.instagram);
  const atalhos = [
    { url: zap, titulo: 'Abrir conversa no WhatsApp', rotulo: '💬', classe: 'zap' },
    { url: l.site, titulo: 'Abrir o site', rotulo: '🌐', classe: '' },
    { url: l.mapsUrl, titulo: 'Ver no Google Maps', rotulo: '📍', classe: '' },
    { url: insta, titulo: 'Abrir o Instagram', rotulo: '📷', classe: '' },
    { url: l.demoUrl, titulo: 'Abrir o site de demonstração', rotulo: '✨', classe: '' },
  ];
  return atalhos
    .map((a) =>
      a.url
        ? `<a class="acao ${a.classe}" href="${escapar(a.url)}" target="_blank" rel="noreferrer" title="${escapar(a.titulo)}">${a.rotulo}</a>`
        : `<span class="acao desligado" title="${escapar(a.titulo)} — não tem">${a.rotulo}</span>`,
    )
    .join('');
}

function atualizarContagem() {
  const n = selecionados.size;
  $('#contagem-selecao').textContent =
    n === 1 ? '1 selecionado' : `${n} selecionados`;
  $('#quantidade-filtrada').textContent = leadsAtuais.length;

  // Quantos da seleção realmente conseguem receber mensagem. Descobrir isso só
  // ao clicar em disparar é tarde: a diferença entre 40 marcados e 12 com
  // celular muda a decisão de quem entra na fila.
  const prontos = leadsAtuais.filter(
    (l) => selecionados.has(l.id) && l.temWhatsapp && !l.optout,
  ).length;
  $('#resumo-selecao').textContent = n
    ? `${prontos} dos ${n} marcados têm celular e podem receber mensagem.` +
      (prontos < n ? ' O resto entra na base, mas fica fora da fila.' : '')
    : 'Filtre acima, marque tudo de uma vez e mande para a fila. O marcar soma ' +
      'ao que já estava selecionado, então dá para juntar mais de um filtro ' +
      'antes de disparar.';
}

[
  '#filtro-busca',
  '#filtro-estagio',
  '#filtro-categoria',
  '#filtro-cidade',
  '#filtro-sem-site',
  '#filtro-com-whatsapp',
  '#filtro-sem-contato',
  '#filtro-autonomos',
  '#filtro-score',
  '#filtro-score-max',
].forEach((seletor) => {
  $(seletor).addEventListener('input', () => {
    // Cursor de baixo não passa o de cima: faixa invertida devolveria vazio
    // sem explicar por quê.
    // Faixa invertida devolveria lista vazia sem explicar por quê.
    const min = Number($('#filtro-score').value);
    const max = Number($('#filtro-score-max').value);
    if (min > max) $('#filtro-score-max').value = min;
    carregarLeads();
  });
});

$('#marcar-filtrados').addEventListener('click', () => {
  if (!leadsAtuais.length) return avisar('O filtro não devolveu ninguém.', true);
  const antes = selecionados.size;
  // Soma à seleção em vez de substituir: dá para filtrar por dentista, marcar,
  // trocar para fisioterapeuta e marcar de novo antes de disparar.
  for (const l of leadsAtuais) selecionados.add(l.id);
  desenharLeads();
  const novos = selecionados.size - antes;
  return avisar(
    novos === leadsAtuais.length
      ? `${novos} marcados.`
      : `${novos} novos marcados, ${leadsAtuais.length - novos} já estavam. ${selecionados.size} no total.`,
  );
});

/**
 * Um clique para o filtro que interessa quase sempre: quem não tem site, tem
 * celular e ainda não foi abordado. É o alvo do disparo de amanhã.
 */
$('#filtro-quentes').addEventListener('click', () => {
  $('#filtro-estagio').value = 'novo';
  $('#filtro-sem-site').checked = true;
  $('#filtro-com-whatsapp').checked = true;
  $('#filtro-sem-contato').checked = true;
  $('#filtro-score').value = 70;
  $('#filtro-score-max').value = 100;
  carregarLeads();
});

/** Devolve os filtros ao estado neutro. Não carrega: quem chama decide isso. */
function limparFiltros() {
  $('#filtro-busca').value = '';
  for (const s of ['#filtro-estagio', '#filtro-categoria', '#filtro-cidade']) $(s).value = '';
  for (const c of [
    '#filtro-sem-site', '#filtro-com-whatsapp', '#filtro-sem-contato', '#filtro-favoritos',
    '#filtro-autonomos',
  ]) {
    $(c).checked = false;
  }
  $('#filtro-site-pronto').value = '';
  $('#filtro-score').value = 0;
  $('#filtro-score-max').value = 100;
}

$('#limpar-filtros').addEventListener('click', () => {
  limparFiltros();
  carregarLeads();
});

/**
 * Estrelar em lote. É o motivo de a estrela existir: filtrar os bons, marcar
 * todos de uma vez e achá-los depois sem refazer o filtro.
 */
async function favoritarMarcados(favorito) {
  if (!selecionados.size) return avisar('Nenhum lead marcado.', true);
  for (const id of selecionados) {
    await api(`/api/leads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorito }),
    });
  }
  avisar(
    favorito
      ? `${selecionados.size} na lista de favoritos.`
      : `${selecionados.size} saíram dos favoritos.`,
  );
  return carregarLeads();
}

/**
 * Confere se o site dos marcados abre de verdade.
 *
 * Não passa pelo Google, então não gasta cota. Existe porque o domínio sozinho
 * mentia: escritório com site fora do ar era classificado como "tem site",
 * perdia os 50 pontos e sumia dos filtros de lead quente.
 */
$('#conferir-sites').addEventListener('click', async () => {
  if (!selecionados.size) return avisar('Marque quem conferir antes.', true);
  const botao = $('#conferir-sites');
  botao.disabled = true;
  botao.textContent = 'Conferindo…';
  try {
    const r = await api('/api/leads/conferir-sites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [...selecionados] }),
    });
    avisar(
      r.conferidos
        ? `${r.conferidos} conferidos: ${r.quebrados} fora do ar, ${r.ok} no ar` +
          (r.incertos ? `, ${r.incertos} sem resposta clara` : '') +
          (r.quebrados ? '. Quem caiu subiu de score.' : '.')
        : 'Nenhum dos marcados tem site para conferir.',
    );
    await carregarLeads();
  } catch (erro) {
    avisar(erro.message, true);
  } finally {
    botao.disabled = false;
    botao.textContent = 'Conferir sites';
  }
  return undefined;
});

$('#favoritar-marcados').addEventListener('click', () => favoritarMarcados(true));
$('#desfavoritar-marcados').addEventListener('click', () => favoritarMarcados(false));

$('#limpar-selecao').addEventListener('click', () => {
  selecionados = new Set();
  desenharLeads();
});



$('#acao-estagio').addEventListener('change', async (evento) => {
  const estagio = evento.target.value;
  if (!estagio || !selecionados.size) return;
  for (const id of selecionados) {
    await api(`/api/leads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ estagio }),
    });
  }
  evento.target.value = '';
  avisar(`${selecionados.size} leads movidos para ${estagio}.`);
  carregarLeads();
  pulso();
});

$('#remover-leads').addEventListener('click', async () => {
  if (!selecionados.size) return;
  if (!confirm(`Tirar ${selecionados.size} da base? Não dá para desfazer.`)) return;
  await api('/api/leads/remover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [...selecionados] }),
  });
  selecionados = new Set();
  avisar('Leads removidos.');
  carregarLeads();
  pulso();
});

$('#exportar-csv').addEventListener('click', () => {
  window.location.href = `/api/leads/csv?${filtrosDaBase()}`;
});

$('#arquivo-csv').addEventListener('change', async (evento) => {
  const arquivo = evento.target.files?.[0];
  if (!arquivo) return;
  const resumo = await api('/api/leads/csv', {
    method: 'POST',
    headers: { 'Content-Type': 'text/csv' },
    body: await arquivo.text(),
  });
  avisar(`${resumo.novos} novos, ${resumo.atualizados} atualizados.`);
  evento.target.value = '';
  carregarLeads();
  pulso();
});

// ------------------------------------------------------- cadastro manual

const dialogoLead = $('#dialogo-lead');

// O que veio do Google e não tem campo na tela: identificador da ficha, nota,
// avaliações, endereço, UF, coordenada. Sem guardar isso o lead entraria com
// menos dados que o mesmo lead entrando pelo garimpo — e com score menor, já
// que nota e avaliações valem ponto.
let leadDoMaps = null;

const DICA_MAPS =
  'Está na ficha do Maps? Cole o link e o sistema preenche o resto — telefone, ' +
  'site, categoria, nota e avaliações —, do mesmo jeito que a busca por ' +
  'categoria faria. Custa uma requisição da cota.';

function limparDialogoLead() {
  for (const id of ['nome', 'telefone', 'categoria', 'cidade', 'bairro', 'site',
    'instagram', 'email', 'demo', 'notas', 'link-maps']) {
    $(`#lead-${id}`).value = '';
  }
  leadDoMaps = null;
  $('#resultado-maps').textContent = DICA_MAPS;
  $('#resultado-maps').classList.remove('destaque');
}

$('#novo-lead').addEventListener('click', () => {
  limparDialogoLead();
  dialogoLead.showModal();
  $('#lead-link-maps').focus();
});

// Link trocado invalida o que foi trazido antes. Sem isso, trazer a empresa A,
// mudar o link para a B e digitar por cima levaria a nota e as avaliações da A
// junto — dado errado que ninguém vê, porque esses campos não estão na tela.
$('#lead-link-maps').addEventListener('input', () => {
  if (!leadDoMaps) return;
  leadDoMaps = null;
  $('#resultado-maps').textContent = DICA_MAPS;
  $('#resultado-maps').classList.remove('destaque');
});

/**
 * Traz a ficha do Maps para dentro do formulário.
 *
 * Preenche e para. Quem grava continua sendo o botão Cadastrar, porque link
 * sem identificador é resolvido por nome e posição, e isso pode trazer o
 * vizinho — conferir antes de salvar é barato, desfazer depois não é.
 */
$('#puxar-maps').addEventListener('click', async () => {
  const link = $('#lead-link-maps').value.trim();
  if (!link) return avisar('Cole o link da ficha no Google Maps.', true);

  const botao = $('#puxar-maps');
  botao.disabled = true;
  botao.textContent = 'Buscando…';
  try {
    const r = await api('/api/leads/do-maps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ link }),
    });
    const l = r.lead;
    leadDoMaps = l;

    $('#lead-nome').value = l.nome || '';
    $('#lead-telefone').value = l.telefone || '';
    $('#lead-categoria').value = l.categoria || '';
    $('#lead-cidade').value = l.cidade || '';
    $('#lead-bairro').value = l.bairro || '';
    $('#lead-site').value = l.site || '';

    const partes = [
      `${l.nome} · score ${l.score} · ${ROTULO_SITE[l.tipoSite]}`,
      l.telefone || 'sem telefone',
      `${l.nota || '—'} ★ (${l.avaliacoes})`,
      l.endereco || '',
      `achado por ${r.via}`,
    ].filter(Boolean);
    $('#resultado-maps').textContent =
      partes.join(' · ') +
      (r.jaExiste ? ` — atenção: já está na base, em "${r.jaExiste}".` : '');
    $('#resultado-maps').classList.add('destaque');
    pintarCota(r.cota);
    $('#lead-nome').focus();
  } catch (erro) {
    avisar(erro.message, true);
  } finally {
    botao.disabled = false;
    botao.textContent = 'Trazer dados';
  }
  return undefined;
});

$('#salvar-lead').addEventListener('click', async (evento) => {
  evento.preventDefault();
  // O que veio do Google entra por baixo; o que o responsável digitou vence.
  const corpo = {
    ...(leadDoMaps || {}),
    nome: $('#lead-nome').value,
    telefone: $('#lead-telefone').value,
    categoria: $('#lead-categoria').value,
    cidade: $('#lead-cidade').value,
    bairro: $('#lead-bairro').value,
    site: $('#lead-site').value,
    instagram: $('#lead-instagram').value,
    email: $('#lead-email').value,
    demoUrl: $('#lead-demo').value,
    notas: $('#lead-notas').value,
    origem: leadDoMaps ? 'maps' : 'manual',
  };
  try {
    const lead = await api('/api/leads/manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
    });
    dialogoLead.close();
    avisar(
      `${lead.nomeCurto || lead.nome} cadastrado, score ${lead.score}.` +
        (lead.temWhatsapp ? '' : ' Sem celular: não entra em campanha.'),
    );
    carregarLeads();
    pulso();
  } catch (erro) {
    // O diálogo fica aberto de propósito: o erro mais comum é telefone
    // repetido, e fechar faria o responsável redigitar tudo.
    avisar(erro.message, true);
  }
});

// -------------------------------------------------------------- campanha

const dialogo = $('#dialogo-campanha');

$('#abrir-campanha').addEventListener('click', () => {
  if (!selecionados.size) return avisar('Marque quem entra antes.', true);
  $('#incluir-ja-contatados').checked = false;
  $('#resumo-campanha').textContent =
    `${selecionados.size} marcados. A fila respeita o intervalo entre mensagens e o teto do dia.`;
  atualizarPrevia();
  return dialogo.showModal();
});

function atualizarPrevia() {
  const exemplo = leadsAtuais.find((l) => selecionados.has(l.id));
  if (!exemplo) return;
  const texto = $('#texto-campanha').value;
  const valores = {
    nomeCurto: exemplo.nomeCurto || exemplo.nome,
    nome: exemplo.nome,
    primeiroNome: String(exemplo.nome).split(/\s+/)[0],
    cidade: exemplo.cidade,
    bairro: exemplo.bairro,
    categoria: exemplo.categoria,
    endereco: exemplo.endereco,
  };
  $('#previa-campanha').textContent = texto.replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (bruto, chave) => valores[chave] ?? bruto,
  );
}

$('#texto-campanha').addEventListener('input', atualizarPrevia);

$('#modelo-campanha').addEventListener('change', (evento) => {
  const modelo = modelos.find((m) => m.id === evento.target.value);
  if (modelo) {
    $('#texto-campanha').value = modelo.texto;
    $('#variacao2-campanha').value = modelo.variacoes?.[0] || '';
    $('#variacao3-campanha').value = modelo.variacoes?.[1] || '';
  }
  atualizarPrevia();
});

// O disparo é feito no clique do botão, não no evento `close` do diálogo:
// `close` não é entregue de forma confiável em todo navegador embutido, e uma
// campanha que some em silêncio é pior do que uma que dá erro na cara.
$('#confirmar-campanha').addEventListener('click', async (evento) => {
  evento.preventDefault();
  dialogo.close();
  try {
    const textos = [
      $('#texto-campanha').value,
      $('#variacao2-campanha').value,
      $('#variacao3-campanha').value,
    ]
      .map((t) => t.trim())
      .filter(Boolean);
    const resultado = await api('/api/fila', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        leadIds: [...selecionados],
        textos,
        incluirJaContatados: $('#incluir-ja-contatados').checked,
      }),
    });
    const recusa = resultado.recusados.length
      ? `\n${resultado.recusados.length} fora: ${resultado.recusados
          .slice(0, 3)
          .map((r) => `${r.nome || r.id} (${r.motivo})`)
          .join('; ')}`
      : '';
    avisar(`${resultado.aceitos.length} na fila.${recusa}`);
    pulso();
  } catch (erro) {
    avisar(erro.message, true);
  }
});

// --------------------------------------------------------------- fila

function pintarEstadoFila(f) {
  const botao = $('#ligar-esteira');
  botao.textContent = f.ligada ? 'Parar disparo' : 'Iniciar disparo';
  botao.classList.toggle('principal', !f.ligada);
  botao.classList.toggle('perigo', f.ligada);
  botao.dataset.ligada = f.ligada ? '1' : '';

  // O que impede a mensagem de sair AGORA, mesmo com a esteira ligada. Sem
  // esta lista, fila parada com o botão em "Parar disparo" parece defeito.
  const travas = [];
  if (!f.conectado) travas.push('WhatsApp fora do ar');
  if (!f.dentroDaJanela) travas.push('fora do horário');
  if (f.restamHoje === 0) travas.push('teto do dia batido');
  if (!f.pendentes) travas.push('nada na fila');

  $('#titulo-esteira').textContent = f.ligada ? 'Disparando' : 'Parada';
  $('#titulo-esteira').className = f.ligada && !travas.length ? 'ligada' : '';
  $('#estado-fila').textContent =
    f.pendentes +
    ' na fila · ' + f.enviadosHoje + '/' + f.tetoDiario + ' enviados hoje' +
    (f.jaSairam ? ' · ' + f.jaSairam + ' já saíram' : '') +
    (f.comErro ? ' · ' + f.comErro + ' com erro' : '') + '. ' +
    (f.ligada
      ? travas.length
        ? 'Esperando: ' + travas.join(', ') + '.'
        : 'Mandando no ritmo combinado.'
      : 'Nada sai enquanto estiver parada.') +
    (f.ultimoErro ? ' Último erro: ' + f.ultimoErro : '');
}

/** Quem vai receber, não o começo do texto: o texto é o mesmo para todos. */
function nomeNaFila(item) {
  const lead = leadsAtuais.find((l) => l.id === item.leadId);
  if (lead) return lead.nomeCurto || lead.nome;
  return item.jid ? item.jid.replace(/@.*/, '') : item.leadId;
}

async function carregarFila() {
  const fila = await api('/api/fila');
  pintarEstadoFila(fila);
  // Pendente primeiro: é o que ainda pode ser mudado. O resto é histórico.
  const ordem = { pendente: 0, enviando: 1, erro: 2, enviado: 3, cancelado: 4 };
  const itens = [...fila.itens].sort((a, b) => ordem[a.status] - ordem[b.status]);
  $('#itens-fila').innerHTML = itens.length
    ? itens
        .map(
          (i) => `<div class="mini-item ${i.status !== 'pendente' ? 'concluido' : ''}">
            <b>${escapar(nomeNaFila(i))}</b>
            <span class="estado">${i.status}${i.erro ? ` — ${escapar(i.erro)}` : ''}</span>
          </div>`,
        )
        .join('')
    : '<p class="dica">Fila vazia.</p>';
}

$('#ligar-esteira').addEventListener('click', async (evento) => {
  const ligando = !evento.target.dataset.ligada;
  if (ligando) {
    const f = await api('/api/fila');
    if (!f.pendentes) return avisar('Não há nada na fila para disparar.', true);
    if (
      !confirm(
        `Iniciar o disparo de ${f.pendentes} mensagens?\n\n` +
          `Uma a cada ${f.intervaloMinSeg || ''}—${f.intervaloMaxSeg || ''} segundos, ` +
          `no máximo ${f.tetoDiario} por dia, dentro da janela de horário.\n\n` +
          'Mensagem enviada não volta atrás.',
      )
    ) {
      return undefined;
    }
  }
  await api('/api/fila/ligar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ligada: ligando }),
  });
  avisar(ligando ? 'Disparo iniciado.' : 'Disparo parado.');
  return carregarFila();
});

$('#conferir-fila').addEventListener('click', async (evento) => {
  const botao = evento.target;
  const saida = $('#resultado-conferencia');
  botao.disabled = true;
  saida.textContent = 'Conferindo…';
  try {
    const r = await api('/api/fila/conferir', { method: 'POST' });
    if (!r.pendentes) {
      saida.textContent = 'Não há nada na fila para conferir.';
    } else if (r.falhas.length) {
      saida.textContent =
        `${r.ok} de ${r.conferidos} responderam. O WhatsApp reclamou: ${r.falhas[0]}`;
    } else {
      saida.textContent =
        `${r.ok} de ${r.conferidos} prontos para receber.` +
        (r.semWhatsapp.length
          ? ` Sem WhatsApp: ${r.semWhatsapp.slice(0, 4).join(', ')}${r.semWhatsapp.length > 4 ? '…' : ''}.`
          : '');
    }
  } catch (erro) {
    saida.textContent = erro.message;
  } finally {
    botao.disabled = false;
  }
});

$('#limpar-concluidos').addEventListener('click', async () => {
  const r = await api('/api/fila/limpar-concluidos', { method: 'POST' });
  avisar(
    r.removidos
      ? `${r.removidos} saíram da lista. Quem recebeu continua marcado como contatado.`
      : 'Não há nada concluído para tirar.',
  );
  carregarFila();
});

$('#limpar-fila').addEventListener('click', async () => {
  if (!confirm('Cancelar tudo que está na fila?')) return;
  await api('/api/fila/limpar', { method: 'POST' });
  carregarFila();
});

// -------------------------------------------------------------- modelos

/**
 * Recarrega a lista de modelos.
 *
 * `idAlvo` diz qual deve ficar selecionado depois. Sem ele, a seleção atual é
 * mantida — salvar uma edição não pode jogar o responsável de volta para o primeiro
 * modelo da lista.
 */
async function carregarModelos(idAlvo) {
  const anterior = idAlvo === undefined ? $('#lista-modelos').value : idAlvo;
  modelos = await api('/api/modelos');
  const opcao = (m) => `<option value="${escapar(m.id)}">${escapar(m.nome)}</option>`;
  const opcoes = modelos.map(opcao).join('');
  // Campanha e agendamento escolhem entre quem está ativo — o modelo antigo
  // segue existindo (e editável na lista de cima) mas não se oferece pra
  // disparo novo. O editor (`#lista-modelos`) mostra todos, ativo ou não.
  const opcoesAtivas = modelos.filter((m) => m.ativo !== false).map(opcao).join('');

  // Sem esta opção não havia como criar um modelo: salvar sempre sobrescrevia
  // o que estava selecionado.
  $('#lista-modelos').innerHTML = `${opcoes}<option value="">＋ Novo modelo</option>`;
  $('#modelo-campanha').innerHTML = opcoesAtivas;
  $$('select[name="modeloId"]').forEach((s) => {
    s.innerHTML = opcoesAtivas;
  });

  const alvo = modelos.find((m) => m.id === anterior) || modelos[0];
  if (alvo) {
    $('#lista-modelos').value = alvo.id;
    $('#nome-modelo').value = alvo.nome;
    $('#texto-modelo').value = alvo.texto;
    $('#variacao2-modelo').value = alvo.variacoes?.[0] || '';
    $('#variacao3-modelo').value = alvo.variacoes?.[1] || '';
    if (!$('#texto-campanha').value) {
      $('#texto-campanha').value = alvo.texto;
      $('#variacao2-campanha').value = alvo.variacoes?.[0] || '';
      $('#variacao3-campanha').value = alvo.variacoes?.[1] || '';
    }
  }
  preencherRespostasRapidas();
}

/** Mostra o texto do jeito que chega, já com a saída colada no fim. */
async function atualizarPreviaModelo() {
  const alvo = $('#previa-modelo');
  if (!alvo) return;
  const texto = $('#texto-modelo').value;
  if (!texto.trim()) {
    alvo.textContent = '—';
    return;
  }
  const saida = $('[data-config="textoOptOut"]')?.value?.trim() || '';
  try {
    const exemplo = leadsAtuais[0] || (await api('/api/leads?scoreMin=1'))[0];
    const r = exemplo
      ? await api('/api/fila/previa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ leadId: exemplo.id, texto }),
        })
      : { texto };
    alvo.textContent = saida ? `${r.texto}\n\n${saida}` : r.texto;
  } catch {
    alvo.textContent = saida ? `${texto}\n\n${saida}` : texto;
  }
}

$('#texto-modelo').addEventListener('input', atualizarPreviaModelo);
$('[data-config="textoOptOut"]').addEventListener('input', atualizarPreviaModelo);

$('#lista-modelos').addEventListener('change', (evento) => {
  const modelo = modelos.find((m) => m.id === evento.target.value);
  if (!modelo) {
    // "Novo modelo": limpa os campos em vez de editar o anterior por engano.
    $('#nome-modelo').value = '';
    $('#texto-modelo').value = '';
    $('#variacao2-modelo').value = '';
    $('#variacao3-modelo').value = '';
    $('#nome-modelo').focus();
    return;
  }
  $('#nome-modelo').value = modelo.nome;
  $('#texto-modelo').value = modelo.texto;
  $('#variacao2-modelo').value = modelo.variacoes?.[0] || '';
  $('#variacao3-modelo').value = modelo.variacoes?.[1] || '';
  atualizarPreviaModelo();
});

$('#salvar-modelo').addEventListener('click', async () => {
  const id = $('#lista-modelos').value;
  const nome = $('#nome-modelo').value.trim();
  const variacoes = [$('#variacao2-modelo').value, $('#variacao3-modelo').value]
    .map((v) => v.trim())
    .filter(Boolean);
  try {
    const lista = await api('/api/modelos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, nome, texto: $('#texto-modelo').value, variacoes }),
    });
    avisar(id ? 'Modelo salvo.' : 'Modelo criado.');
    // Segue no modelo que acabou de ser salvo, seja ele novo ou editado.
    const salvo = id || lista.find((m) => m.nome === nome)?.id;
    await carregarModelos(salvo);
  } catch (erro) {
    avisar(erro.message, true);
  }
});

$('#excluir-modelo').addEventListener('click', async () => {
  const id = $('#lista-modelos').value;
  if (!id) return avisar('Nada para excluir: você está criando um modelo novo.', true);
  if (modelos.length === 1) return avisar('É o único modelo. Edite em vez de excluir.', true);
  const modelo = modelos.find((m) => m.id === id);
  if (!confirm(`Excluir o modelo "${modelo?.nome || id}"? Não dá para desfazer.`)) return;
  await api(`/api/modelos/${encodeURIComponent(id)}`, { method: 'DELETE' });
  // O excluído não existe mais: cai no primeiro que sobrou.
  return carregarModelos('');
});

// --------------------------------------------------------- agendamentos

const formAgenda = $('#form-agendamento');

formAgenda.tipo.addEventListener('change', () => {
  const busca = formAgenda.tipo.value === 'busca';
  $$('.campo-busca').forEach((c) => c.classList.toggle('oculto', !busca));
  $$('.campo-campanha').forEach((c) => c.classList.toggle('oculto', busca));
});

formAgenda.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const dados = Object.fromEntries(new FormData(formAgenda));
  const modeloEscolhido = modelos.find((m) => m.id === dados.modeloId);
  // As até três variações do modelo, como o disparo imediato já monta em
  // `#confirmar-campanha`: sem isto a campanha agendada mandava o texto
  // principal idêntico pra todo mundo, subindo o risco de bloqueio.
  const textos = [modeloEscolhido?.texto, ...(modeloEscolhido?.variacoes || [])]
    .map((t) => String(t || '').trim())
    .filter(Boolean);
  const corpo = {
    tipo: dados.tipo,
    quando: dados.quando,
    repetir: dados.repetir,
    payload:
      dados.tipo === 'busca'
        ? { termo: dados.termo, cidade: dados.cidade, paginas: 2 }
        : {
            textos,
            filtro: {
              scoreMin: Number(dados.scoreMin) || 0,
              limite: Number(dados.limite) || 15,
              semSite: true,
            },
          },
  };
  try {
    await api('/api/agendamentos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
    });
    avisar('Agendado.');
    carregarAgendamentos();
  } catch (erro) {
    avisar(erro.message, true);
  }
});

async function carregarAgendamentos() {
  const itens = await api('/api/agendamentos');
  $('#lista-agendamentos').innerHTML = itens.length
    ? itens
        .map(
          (a) => `<div class="mini-item">
            <b>${a.tipo} — ${hora(a.quando)}${a.repetir !== 'nao' ? ` (${a.repetir})` : ''}</b>
            <span class="estado">${a.status}${a.erro ? ` — ${escapar(a.erro)}` : ''}</span>
            <button class="botao perigo" data-remover="${escapar(a.id)}">Remover</button>
          </div>`,
        )
        .join('')
    : '<p class="dica">Nenhum agendamento.</p>';
}

$('#lista-agendamentos').addEventListener('click', async (evento) => {
  const id = evento.target.dataset.remover;
  if (!id) return;
  await api(`/api/agendamentos/${encodeURIComponent(id)}`, { method: 'DELETE' });
  carregarAgendamentos();
});

// -------------------------------------------------------------- whatsapp

function pintarEstadoZap(zap) {
  const textos = {
    desconectado: 'Fora do ar. Clique em Conectar e leia o QR code no celular.',
    iniciando: 'Abrindo o WhatsApp Web…',
    qr: 'Leia o QR code: WhatsApp > Aparelhos conectados > Conectar aparelho.',
    conectado: `No ar como ${zap.numero || '—'}.`,
    erro: zap.erro || 'Erro.',
  };
  $('#estado-zap').textContent = textos[zap.status] || zap.status;
  const qr = $('#qr');
  qr.classList.toggle('oculto', !zap.qr);
  if (zap.qr && qr.src !== zap.qr) qr.src = zap.qr;
}

$('#conectar-zap').addEventListener('click', async () => {
  await api('/api/whatsapp/conectar', { method: 'POST' });
  pulso();
});

$('#sair-zap').addEventListener('click', async () => {
  if (!confirm('Desconectar o WhatsApp? O próximo acesso vai pedir QR code de novo.')) return;
  await api('/api/whatsapp/sair', { method: 'POST' });
  pulso();
});

async function carregarConversas() {
  // Os leads alimentam a troca de variáveis das respostas rápidas.
  if (!leadsAtuais.length) await carregarLeads();
  const soLeads = $('#so-leads').checked;
  const outrasContas = $('#outras-contas').checked;
  const r = await api(
    `/api/conversas?soLeads=${soLeads ? '1' : ''}&conta=${outrasContas ? 'todas' : 'atual'}`,
  );
  const conversas = r.conversas;
  conversasAtuais = conversas;
  $('#contagem-conversas').textContent = soLeads
    ? `${r.deLeads} de ${r.total} conversas são de leads da base. Desmarque para ver as outras.`
    : outrasContas
      ? 'Mostrando conversas de todos os números que já se conectaram aqui.'
      : r.outrasContas
        ? `${r.outrasContas} conversa(s) de um número conectado antes ficaram fora. Marque "Ver outras contas" para ver.`
        : 'Pergunta ao WhatsApp quem é quem nas conversas sem nome.';
  const anterior = $('#lista-conversas').value;
  const marca = { lead: '', contato: '~ ', numero: '', desconhecido: '? ' };
  $('#lista-conversas').innerHTML = conversas.length
    ? conversas
        .map(
          (c) =>
            `<option value="${escapar(c.leadId)}">${c.precisaHumano ? '⚠ ' : ''}${marca[c.tipo] || ''}${escapar(c.nome)} (${c.mensagens})${c.semTelefone ? ' — sem telefone resolvido' : ''}</option>`,
        )
        .join('')
    : `<option value="">${soLeads ? 'Nenhum lead da base respondeu ainda' : 'Ninguém respondeu ainda'}</option>`;
  conferirRuido();
  if (anterior && conversas.some((c) => c.leadId === anterior)) {
    $('#lista-conversas').value = anterior;
  }
  carregarMensagens();
}

async function carregarMensagens() {
  const id = $('#lista-conversas').value;
  const conversa = conversasAtuais.find((c) => c.leadId === id);
  $('#aviso-atendente').classList.toggle('oculto', !conversa?.precisaHumano);
  if (conversa?.precisaHumano) {
    $('#texto-atendente').textContent =
      'O atendente parou aqui' + (conversa.motivoHumano ? `: ${conversa.motivoHumano}.` : '.');
  }
  if (!id) {
    $('#mensagens').innerHTML = '';
    return;
  }
  const mensagens = await api(`/api/conversas/${encodeURIComponent(id)}`);
  $('#mensagens').innerHTML = mensagens
    .map(
      (m) =>
        `<div class="balao ${m.direcao}">${m.deAtendente ? '<span class="marca-texto destaque">atendente</span> ' : ''}${escapar(m.texto)}<span class="hora">${hora(m.ts)}</span></div>`,
    )
    .join('');
  $('#mensagens').scrollTop = $('#mensagens').scrollHeight;
}

$('#lista-conversas').addEventListener('change', carregarMensagens);
$('#so-leads').addEventListener('change', carregarConversas);
$('#outras-contas').addEventListener('change', carregarConversas);

$('#devolver-atendente').addEventListener('click', async () => {
  const id = $('#lista-conversas').value;
  if (!id) return;
  await api(`/api/conversas/${encodeURIComponent(id)}/devolver-ao-atendente`, { method: 'POST' });
  avisar('Devolvido ao atendente.');
  carregarConversas();
});

/** Classe CSS por decisão, só para colorir — "respondeu"/"simulado" em
 * verde, "erro do modelo" em vermelho, o resto (ignorado/passou pro responsável)
 * em âmbar. */
function classeDecisao(decisao) {
  if (decisao === 'respondeu' || decisao === 'simulado') return 'respondeu';
  if (decisao === 'erro do modelo') return 'erro';
  return 'humano';
}

/** Bloco "Diagnóstico do atendente": últimas 20 decisões, sem texto de mensagem. */
async function carregarDiagnosticoAtendente() {
  const linhas = (await api('/api/atendente/diagnostico')).slice(0, 20);
  $('#diagnostico-atendente').innerHTML = linhas.length
    ? linhas
        .map(
          (l) =>
            `<div class="linha-diagnostico">` +
            `<span class="meta">${hora(l.data)}</span>` +
            `<span class="meta">jid ${escapar(l.jid)}</span>` +
            `<span class="meta">num ${escapar(l.numero)}</span>` +
            `<span class="meta">estágio ${escapar(l.estagioAntes || '—')}</span>` +
            `<span class="decisao ${classeDecisao(l.decisao)}">${escapar(l.decisao)}</span>` +
            (l.tempoMs != null ? `<span class="meta">${l.tempoMs}ms</span>` : '') +
            (l.codigoErro ? `<span class="meta">erro ${escapar(l.codigoErro)}</span>` : '') +
            `</div>`,
        )
        .join('')
    : '<p class="dica">Nenhuma mensagem passou pelo atendente ainda.</p>';
}

$('#atualizar-diagnostico').addEventListener('click', carregarDiagnosticoAtendente);

/**
 * Avisa que existe conversa guardada que nunca foi de prospecção.
 *
 * Some sozinho quando não há nada a limpar — aviso permanente vira paisagem.
 */
async function conferirRuido() {
  const { conversas, mensagens } = await api('/api/conversas/ruido');
  const caixa = $('#aviso-ruido');
  caixa.classList.toggle('oculto', !conversas);
  if (!conversas) return;
  $('#texto-ruido').textContent =
    `${conversas} conversas guardadas são grupo ou status do seu WhatsApp, ` +
    `com ${mensagens} mensagens. Nunca foram prospecção.`;
}

$('#resolver-nomes').addEventListener('click', async (evento) => {
  const botao = evento.target;
  botao.disabled = true;
  botao.textContent = 'Buscando…';
  try {
    const r = await api('/api/conversas/resolver-nomes', { method: 'POST' });
    avisar(
      r.tentados
        ? `${r.resolvidos} de ${r.tentados} identificados.` +
            (r.falhas ? ` ${r.falhas} não responderam.` : '')
        : 'Todas as conversas já têm nome.',
    );
    carregarConversas();
  } catch (erro) {
    avisar(erro.message, true);
  } finally {
    botao.disabled = false;
    botao.textContent = 'Buscar nomes';
  }
});

$('#limpar-ruido').addEventListener('click', async () => {
  if (!confirm('Apagar as conversas de grupo e status? Os leads não são tocados.')) return;
  const { removidas } = await api('/api/conversas/limpar-ruido', { method: 'POST' });
  avisar(`${removidas} conversas removidas.`);
  carregarConversas();
});

/**
 * Respostas rápidas: os mesmos modelos da Automação, já com as variáveis
 * trocadas pelos dados do lead da conversa aberta. Só preenche o campo — quem
 * aperta enviar continua sendo o responsável.
 */
function preencherRespostasRapidas() {
  // Inativo (modelo antigo, superado) some da lista de escolha ativa — segue
  // no banco e continua achável pelo id, só não aparece aqui como opção.
  $('#resposta-rapida').innerHTML =
    '<option value="">Resposta rápida…</option>' +
    modelos
      .filter((m) => m.ativo !== false)
      .map((m) => '<option value="' + escapar(m.id) + '">' + escapar(m.nome) + '</option>')
      .join('');
  preencherRespostasProntas();
}

/**
 * Respostas prontas: texto fixo por modelo (a resposta pro "SIM" e pro
 * "quanto custa"), sem variável — copia pra área de transferência, quem
 * cola e envia continua sendo o responsável. Junta as de todos os modelos porque a
 * conversa não sabe qual modelo abriu aquele contato.
 */
function preencherRespostasProntas() {
  const alvo = $('#respostas-prontas');
  if (!alvo) return;
  const botoes = modelos.flatMap((m) =>
    (m.respostasProntas || []).map(
      (r) =>
        `<button type="button" class="botao mini" data-resposta-pronta="${escapar(r.texto)}"
                 title="${escapar(m.nome)}">${escapar(r.titulo)}</button>`,
    ),
  );
  alvo.innerHTML = botoes.join('');
}

$('#respostas-prontas').addEventListener('click', async (evento) => {
  const botao = evento.target.closest('[data-resposta-pronta]');
  if (!botao) return;
  try {
    await navigator.clipboard.writeText(botao.dataset.respostaPronta);
    avisar('Resposta copiada. Cole na conversa.');
  } catch {
    avisar('O navegador recusou a área de transferência. Copie pelo console.', true);
  }
});

$('#resposta-rapida').addEventListener('change', async (evento) => {
  const modelo = modelos.find((m) => m.id === evento.target.value);
  evento.target.value = '';
  if (!modelo) return;
  const id = $('#lista-conversas').value;
  if (!id) return;
  const lead = leadsAtuais.find((l) => l.id === id);
  if (lead) {
    const { texto } = await api('/api/fila/previa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leadId: id, texto: modelo.texto }),
    });
    $('#texto-resposta').value = texto;
  } else {
    $('#texto-resposta').value = modelo.texto;
  }
  $('#texto-resposta').focus();
});

$('#form-resposta').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const id = $('#lista-conversas').value;
  const texto = $('#texto-resposta').value.trim();
  if (!id || !texto) return;
  try {
    await api(`/api/conversas/${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto }),
    });
    $('#texto-resposta').value = '';
    carregarMensagens();
  } catch (erro) {
    avisar(erro.message, true);
  }
});

// -------------------------------------------------------- configurações

/**
 * Preenche os campos de configuração onde quer que eles estejam.
 *
 * Cada campo se declara com `data-config="nome"`, então mover um ajuste de tela
 * é mexer só no HTML. Antes tudo tinha que morar dentro de um <form> único, e
 * era por isso que o ritmo do disparo vivia junto da chave da API.
 */
async function carregarConfiguracoes() {
  const c = await api('/api/configuracoes');
  for (const campo of $$('[data-config]')) {
    const valor = c[campo.dataset.config];
    if (valor === undefined) continue;
    if (campo.type === 'checkbox') campo.checked = !!valor;
    else campo.value = valor ?? '';
  }
  // Com a variável no .env, o .env é a fonte: o campo trava para não colar
  // por cima e recriar em texto puro a chave que a migração acabou de tirar
  // do banco. Sem a variável, continua aceitando colar — mas o lugar certo
  // é o .env, e o aviso diz isso.
  const campoChave = $('[data-config="googleApiKey"]');
  campoChave.disabled = c.chaveVemDoAmbiente;
  campoChave.placeholder = c.chaveVemDoAmbiente ? 'chave lida do .env' : 'cole a chave aqui';
  $('#origem-chave').textContent = c.chaveVemDoAmbiente
    ? 'Chave lida do .env. Pra trocar, edite o .env e reinicie — esta tela não aceita colar por cima.'
    : 'Guardada no dados/db.json, nunca enviada ao navegador inteira. O lugar certo é o .env.';
  $('#lista-optout').innerHTML = c.optout.length
    ? c.optout.map((n) => `<div class="mini-item"><b>${escapar(n)}</b></div>`).join('')
    : '<p class="dica">Ninguém descadastrado.</p>';
  resumirRitmo(c);
  atualizarPreviaModelo();
  preencherAtendente(c);
}

/** Seção "Atendente" de Configurações — objeto aninhado, fora do laço genérico. */
function preencherAtendente(c) {
  const a = c.atendente || {};
  $('#atendente-ativo').checked = !!a.ativo;
  $('#atendente-somente-numeros').value = (a.somenteNumeros || []).join(', ');
  $('#atendente-max-hora').value = a.maxRespostasPorHora ?? '';
  $('#atendente-max-dia').value = a.maxRespostasPorConversaPorDia ?? '';
  $('#atendente-atraso-min').value = a.atrasoMinSeg ?? '';
  $('#atendente-atraso-max').value = a.atrasoMaxSeg ?? '';
  $('#atendente-avisar-numero').value = a.avisarNumero ?? '';
  $('#atendente-status-chave').textContent = c.atendenteTemChaveOpenAI
    ? 'Chave encontrada no .env.'
    : 'Sem chave no .env — o atendente fica desligado até ela existir.';
}

$('#salvar-atendente').addEventListener('click', async () => {
  try {
    await api('/api/configuracoes/atendente', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ativo: $('#atendente-ativo').checked,
        somenteNumeros: $('#atendente-somente-numeros').value.split(','),
        maxRespostasPorHora: $('#atendente-max-hora').value,
        maxRespostasPorConversaPorDia: $('#atendente-max-dia').value,
        atrasoMinSeg: $('#atendente-atraso-min').value,
        atrasoMaxSeg: $('#atendente-atraso-max').value,
        avisarNumero: $('#atendente-avisar-numero').value,
      }),
    });
    avisar('Atendente salvo.');
    carregarConfiguracoes();
  } catch (erro) {
    avisar(erro.message, true);
  }
});

/** Traduz o ritmo em quantas mensagens por dia aquilo permite, de verdade. */
function resumirRitmo(c) {
  const inicio = String(c.janelaInicio || '09:00').split(':').map(Number);
  const fim = String(c.janelaFim || '18:00').split(':').map(Number);
  const minutos = fim[0] * 60 + fim[1] - (inicio[0] * 60 + inicio[1]);
  const medio = (Number(c.intervaloMinSeg) + Number(c.intervaloMaxSeg)) / 2;
  const cabem = Math.floor((minutos * 60) / medio);
  const teto = Number(c.tetoDiario);
  $('#resumo-ritmo').textContent =
    cabem < teto
      ? `A janela só comporta ~${cabem} por dia, menos que o teto de ${teto}.`
      : `Até ${teto} por dia, um a cada ${c.intervaloMinSeg}–${c.intervaloMaxSeg}s.`;
}

$('#testar-google').addEventListener('click', async (evento) => {
  const botao = evento.target;
  const saida = $('#resultado-teste');
  botao.disabled = true;
  saida.className = 'dica';
  saida.textContent = 'Testando…';
  try {
    // Salva antes de testar: sem isso o teste usaria a chave antiga e diria
    // que a nova está errada.
    await salvarConfiguracoes();
    const r = await api('/api/google/testar', { method: 'POST' });
    saida.className = r.ok ? 'ok' : 'falhou';
    saida.textContent = r.ok ? r.mensagem : r.erro;
    if (!r.ok && r.detalhe) console.error('[google]', r.detalhe);
    pulso();
  } catch (erro) {
    saida.className = 'falhou';
    saida.textContent = erro.message;
  } finally {
    botao.disabled = false;
  }
});

async function salvarConfiguracoes() {
  const corpo = {};
  for (const campo of $$('[data-config]')) {
    corpo[campo.dataset.config] = campo.type === 'checkbox' ? campo.checked : campo.value;
  }
  await api('/api/configuracoes', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
}

// Um único tratador para todos os botões de salvar, em qualquer tela.
for (const botao of $$('[data-salvar-ajustes]')) {
  botao.addEventListener('click', async () => {
    try {
      await salvarConfiguracoes();
      avisar('Salvo.');
      carregarConfiguracoes();
      pulso();
    } catch (erro) {
      avisar(erro.message, true);
    }
  });
}

$('#form-optout').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  await api('/api/optout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ numero: $('#numero-optout').value }),
  });
  $('#numero-optout').value = '';
  carregarConfiguracoes();
});

// --------------------------------------------------------------- arranque

aplicarTema(document.documentElement.dataset.tema || 'escuro');
montarMapa();
avisarSobreOPonto();
carregarCategorias();
carregarModelos();
$('#tentar-de-novo').addEventListener('click', () => {
  pulso();
  carregarLeads();
});

pulso();
setInterval(pulso, 4000);
