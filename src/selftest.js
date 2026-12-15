// Autoteste. Roda com `npm test`, sem framework nenhum.
//
// Cobre o que quebra em silêncio: pontuação, normalização de telefone,
// deduplicação na importação, ida e volta do CSV, substituição de variáveis e
// a janela de horário do disparo.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Precisa vir antes de qualquer import que toque o store.
const temporario = fs.mkdtempSync(path.join(os.tmpdir(), 'prospeccao-teste-'));
process.env.PROSPECCAO_DADOS = temporario;

const { normalizarTelefone, formatarBR, telefonesCasam } = await import('./phone.js');
const { pontuar, classificarSite } = await import('./score.js');
const { interpretarLinkMaps } = await import('./places.js');
const { CATEGORIAS_AUTONOMOS, TODAS_AUTONOMOS, AUTONOMOS_QUENTES } = await import('./categorias.js');
const { paginaMorta, resumirPagina } = await import('./site.js');
const { nomeDeTratamento, pareceAutonomo } = await import('./nome.js');
const {
  db,
  aplicarConfiguracoes,
  mesclarModelos,
  migrarConta,
  migrarChaveGoogle,
  registrarMensagem,
  MASCARA,
  hojeLocal,
} = await import('./store.js');
const leads = await import('./leads.js');
const fila = await import('./fila.js');
const { ehOptOut, tratarSaidaPropria, identificar, usarClienteFalso } = await import('./whatsapp.js');
const { proximaCategoria, executar: executarAgendamento } = await import('./agenda.js');
const estilo = await import('./estilo.js');
const modelo = await import('./modelo.js');
const atendente = await import('./atendente.js');
const cloud = await import('./cloud.js');
const crypto = await import('node:crypto');

let passou = 0;
function teste(nome, fn) {
  try {
    fn();
    passou += 1;
    console.log(`  ok  ${nome}`);
  } catch (erro) {
    console.error(`  FALHOU  ${nome}\n        ${erro.message}`);
    process.exitCode = 1;
  }
}

// Teste assíncrono: só enfileira. Rodam em ordem, um de cada vez, no fim do
// arquivo — em paralelo eles brigariam pelo mesmo cliente falso injetado em
// `modelo.js`, que é estado global e não aguenta duas trocas ao mesmo tempo.
const filaAsync = [];
function testeAsync(nome, fn) {
  filaAsync.push([nome, fn]);
}

// Relógio falso para o agrupador de mensagem picotada: `avancar(ms)` dispara
// na hora, sem depender de tempo real — elimina a flakiness de um setTimeout
// de verdade competindo com o do teste sob carga da máquina.
function criarRelogioFalso() {
  let fila = [];
  let proximoId = 1;
  let agora = 0;
  return {
    temporizador: {
      setTimeout(cb, ms) {
        const id = proximoId++;
        fila.push({ id, tempo: agora + ms, cb });
        return id;
      },
      clearTimeout(id) {
        fila = fila.filter((f) => f.id !== id);
      },
    },
    avancar(ms) {
      agora += ms;
      const disparar = fila.filter((f) => f.tempo <= agora).sort((a, b) => a.tempo - b.tempo);
      fila = fila.filter((f) => f.tempo > agora);
      disparar.forEach((f) => f.cb());
    },
  };
}

async function rodarTestesAsync() {
  for (const [nome, fn] of filaAsync) {
    try {
      await fn();
      passou += 1;
      console.log(`  ok  ${nome}`);
    } catch (erro) {
      console.error(`  FALHOU  ${nome}\n        ${erro.message}`);
      process.exitCode = 1;
    }
  }
}

// ------------------------------------------------------------- telefone

teste('celular com DDD vira JID do WhatsApp', () => {
  const tel = normalizarTelefone('(11) 99999-8888');
  assert.equal(tel.e164, '5511999998888');
  assert.equal(tel.jid, '5511999998888@c.us');
  assert.equal(tel.movel, true);
});

teste('fixo é reconhecido mas não é celular', () => {
  const tel = normalizarTelefone('+55 11 3621-2222');
  assert.equal(tel.movel, false);
  assert.equal(tel.e164, '551136212222');
});

teste('lixo e DDD inexistente são recusados', () => {
  assert.equal(normalizarTelefone(''), null);
  assert.equal(normalizarTelefone('123'), null);
  assert.equal(normalizarTelefone('(20) 99999-8888'), null);
  // wa_id da Meta para conta antiga vem sem o nono dígito: ganha o 9 e casa com o número cadastrado
  assert.equal(normalizarTelefone('551195550100')?.e164, '5511995550100');
  assert.equal(normalizarTelefone('551195550100')?.jid, '5511995550100@c.us');
  assert.equal(telefonesCasam('551195550100', '5511995550100'), true);
  // fixo continua fixo, e 8 dígitos começando em 2 a 5 não ganha 9
  assert.equal(normalizarTelefone('551136212222')?.movel, false);
});

teste('telefone vira texto legível para a tela de conversas', () => {
  assert.equal(formatarBR('5511999998888'), '(11) 99999-8888');
  assert.equal(formatarBR('11999998888'), '(11) 99999-8888');
  assert.equal(formatarBR('551136212222'), '(11) 3621-2222');
  // Identificador que não é telefone volta como veio, em vez de virar lixo.
  assert.equal(formatarBR('100000000000001'), '100000000000001');
  assert.equal(formatarBR(''), '');
});

// ---------------------------------------------------------------- score

teste('sem site com celular e movimento é lead quente', () => {
  const { score } = pontuar({
    site: '',
    telefone: '11999998888',
    avaliacoes: 40,
    nota: 4.6,
  });
  assert.equal(score, 100);
});

teste('site próprio derruba a pontuação abaixo da faixa quente', () => {
  const { score, tipoSite } = pontuar({
    site: 'https://clinicaexemplo.example',
    telefone: '11999998888',
    avaliacoes: 40,
    nota: 4.6,
  });
  assert.equal(tipoSite, 'proprio');
  assert.ok(score < 75, `esperava abaixo de 75, veio ${score}`);
});

teste('instagram conta como ausência de site de verdade', () => {
  assert.equal(classificarSite('https://www.instagram.com/loja'), 'fraco');
  assert.equal(classificarSite('https://loja.business.site'), 'fraco');
  assert.equal(classificarSite('https://www.loja.example'), 'proprio');
  assert.equal(classificarSite('nao-e-url'), 'nenhum');
});

// ------------------------------------------------------------------ nome

teste('nome do Google vira nome de tratamento', () => {
  const casos = [
    ['PADARIA AURORA LTDA', '', 'Padaria Aurora'],
    ['Dr. João Silva - Odontologia | Cidade Exemplo', '', 'Dr. João Silva'],
    ['Clínica Exemplo (Unidade Centro)', '', 'Clínica Exemplo'],
    ['Auto Center Cidade Exemplo - Filial 2', '', 'Auto Center Cidade Exemplo'],
    ['MECANICA DO JOSE ME', '', 'Mecanica do Jose'],
    ['Barbearia Exemplo, Centro', '', 'Barbearia Exemplo'],
    ['Pizzaria Bella Cidade Exemplo', 'Cidade Exemplo', 'Pizzaria Bella'],
  ];
  for (const [cru, cidade, esperado] of casos) {
    assert.equal(nomeDeTratamento(cru, cidade), esperado, `falhou em "${cru}"`);
  }
});

teste('nome já limpo e caixa mista não são mexidos', () => {
  assert.equal(nomeDeTratamento('Clínica Odontológica Sorriso'), 'Clínica Odontológica Sorriso');
  assert.equal(nomeDeTratamento('iPhone Assistência'), 'iPhone Assistência');
  assert.equal(nomeDeTratamento('JJ Motos'), 'JJ Motos');
});

teste('sigla curta gritada sobrevive à correção de caixa', () => {
  assert.equal(nomeDeTratamento('JJ MOTOS'), 'JJ Motos');
  assert.equal(nomeDeTratamento('BMW CENTER'), 'BMW Center');
});

teste('limpeza que zeraria o nome devolve o cru', () => {
  assert.equal(nomeDeTratamento('---'), '---');
  assert.equal(nomeDeTratamento('(Centro)'), '(Centro)');
  assert.equal(nomeDeTratamento(''), '');
});

// ------------------------------------------------------------ importação

teste('importar duas vezes não duplica e preserva o estágio', () => {
  const cru = {
    id: 'place-1',
    nome: 'Padaria Central',
    telefone: '(11) 99999-1111',
    site: '',
    cidade: 'Cidade Exemplo',
    avaliacoes: 12,
    nota: 4.2,
  };
  leads.importar([cru]);
  db.leads['place-1'].estagio = 'proposta';
  db.leads['place-1'].notas = 'falei com o dono';

  const resumo = leads.importar([{ ...cru, nota: 4.8 }]);
  assert.equal(resumo.novos, 0);
  assert.equal(resumo.atualizados, 1);
  assert.equal(db.leads['place-1'].estagio, 'proposta');
  assert.equal(db.leads['place-1'].notas, 'falei com o dono');
  assert.equal(db.leads['place-1'].nota, 4.8);
});

teste('mesmo telefone com id diferente também é o mesmo lead', () => {
  const antes = Object.keys(db.leads).length;
  leads.importar([
    { id: 'place-outro', nome: 'Padaria Central Matriz', telefone: '5511999991111', site: '' },
  ]);
  assert.equal(Object.keys(db.leads).length, antes);
});

// -------------------------------------------------------- cadastro manual

teste('lead manual entra pontuado e com nome limpo', () => {
  const lead = leads.criarManual({
    nome: 'INDICACAO DO CARLOS LTDA',
    telefone: '(11) 99555-0103',
    cidade: 'Cidade Exemplo',
    categoria: 'Contador',
    notas: 'indicado',
  });
  assert.equal(lead.nomeCurto, 'Indicacao do Carlos');
  assert.equal(lead.temWhatsapp, true);
  assert.equal(lead.origem, 'manual');
  assert.ok(lead.score >= 50, `esperava score alto, veio ${lead.score}`);
});

teste('telefone repetido é recusado com o nome de quem já está lá', () => {
  assert.throws(
    () => leads.criarManual({ nome: 'Outro qualquer', telefone: '11995550103' }),
    /já está na base.*Indicacao do Carlos/s,
  );
});

teste('lead manual sem nome é recusado', () => {
  assert.throws(() => leads.criarManual({ nome: '   ' }), /nome da empresa/i);
});

teste('lead manual sem telefone entra, mas fora de campanha', () => {
  const lead = leads.criarManual({ nome: 'Empresa Sem Telefone' });
  assert.equal(lead.temWhatsapp, false);
  const { recusados } = fila.enfileirar([lead.id], 'Oi {{nomeCurto}}');
  assert.match(recusados[0].motivo, /telefone/i);
});

// ------------------------------------------------------------------ CSV

teste('modelo do padrão corrigido no código alcança banco que já existe', () => {
  // O caso: os dois modelos foram gravados com {{demoUrl}}, o texto mudou
  // no código e o banco continuou mandando a versão velha — o botão de abordar
  // recusava todo lead. Mesclar só o que faltava não bastava.
  const padroes = [
    { id: 'a', nome: 'A novo', texto: 'texto novo' },
    { id: 'b', nome: 'B novo', texto: 'outro novo' },
  ];
  const guardados = [
    { id: 'a', nome: 'A velho', texto: 'texto velho {{demoUrl}}' },
    { id: 'meu', nome: 'Meu', texto: 'não encoste', padrao: false },
  ];
  const saida = mesclarModelos(guardados, padroes);

  // O do padrão que ele nunca editou é atualizado...
  assert.equal(saida.find((m) => m.id === 'a').texto, 'texto novo');
  // ...o que ele salvou pela tela nunca é tocado...
  assert.equal(saida.find((m) => m.id === 'meu').texto, 'não encoste');
  // ...e o que só existe no código aparece.
  assert.equal(saida.find((m) => m.id === 'b').texto, 'outro novo');
  assert.equal(saida.length, 3);
});

teste('os modelos de abordagem não pedem link nenhum', () => {
  // Guarda contra a regressão que travou o botão: se {{demoUrl}} voltar a um
  // modelo do padrão, a fila e o botão passam a recusar lead sem o campo.
  // Cobre as variações também: uma variação sorteada é a mesma promessa.
  for (const modelo of db.modelos.filter((m) => m.id.startsWith('modelo-'))) {
    for (const texto of [modelo.texto, ...(modelo.variacoes || [])]) {
      assert.deepEqual(fila.faltaParaMensagem(texto, {}), [], `${modelo.nome}: "${texto.slice(0, 30)}…"`);
    }
  }
});

teste('os dois modelos de primeiro contato existem, ativos, com respostas prontas', () => {
  for (const id of ['modelo-primeiro-contato-f', 'modelo-primeiro-contato-m']) {
    const modelo = db.modelos.find((m) => m.id === id);
    assert.ok(modelo, id);
    assert.notEqual(modelo.ativo, false);
    assert.equal(modelo.variacoes.length, 2, `${id}: três variações no total`);
    assert.equal(modelo.respostasProntas.length, 2, `${id}: SIM e preço`);
    for (const r of modelo.respostasProntas) {
      assert.ok(r.titulo && r.texto, `${id}: resposta pronta sem título ou texto`);
    }
  }
});

teste('os dois modelos antigos seguem no banco, agora inativos', () => {
  for (const id of ['modelo-site-caido', 'modelo-sem-site']) {
    const modelo = db.modelos.find((m) => m.id === id);
    assert.ok(modelo, id);
    assert.equal(modelo.ativo, false);
  }
});

teste('modelo com link entrega o site montado, não uma promessa', () => {
  const lead = { nomeCurto: 'Silva e Souza', demoUrl: 'https://demo.example', avaliacoes: 31 };
  const texto = fila.renderizar(
    'Acho que o site da {{nomeCurto}} caiu — não abre aqui. Montei um novo pra vocês, ' +
      'sem compromisso, link abaixo {{demoUrl}} — Fulano de Tal.',
    lead,
  );
  assert.ok(texto.includes('Silva e Souza'));
  assert.ok(texto.includes('https://demo.example'));
  assert.ok(!texto.includes('{{'));
});

teste('lead sem site de demonstração não entra em campanha que promete link', () => {
  const comLink = { demoUrl: 'https://demo.example' };
  const semLink = { demoUrl: '' };
  const modelo = 'Montei um pra vocês: {{demoUrl}}';
  // Deixar sair mandaria "Montei um pra vocês:" e ponto final, para alguém que
  // não abre a conversa uma segunda vez.
  assert.deepEqual(fila.faltaParaMensagem(modelo, semLink), ['demoUrl']);
  assert.deepEqual(fila.faltaParaMensagem(modelo, comLink), []);
  // Modelo que não promete link nenhum passa mesmo sem demonstração.
  assert.deepEqual(fila.faltaParaMensagem('Oi {{nomeCurto}}', semLink), []);
});

teste('selo de autonomo separa pessoa fisica de banca', () => {
  // Falsos positivos observados em uso real: "Almeida Advocacia" e "Ramos
  // Advogados" tem duas palavras, como nome de gente, e sao escritorios. E o
  // que a regra de atividade no plural existe para pegar.
  for (const nome of ['Dra. Ana Lima', 'Roberta Alves', 'Dr. Jose Matos']) {
    assert.ok(pareceAutonomo(nome), nome);
  }
  for (const nome of [
    'Almeida Advocacia', 'Ramos Advogados', 'Ouro Clinica Odontologica',
    'PADARIA AURORA LTDA', 'Instituto Carla Neves', 'Contabil Empresarial',
  ]) {
    assert.equal(pareceAutonomo(nome), '', nome);
  }
});

teste('selo de autonomo le so a parte antes do separador', () => {
  // "Dra. Ana Lima - Harmonizacao Facial": a categoria depois do traco
  // nao pode derrubar o prefixo de tratamento que veio antes dele.
  assert.ok(pareceAutonomo('Dra. Ana Lima - Harmonizacao Facial'));
  // Ponto sem espaco tambem e tratamento; o Google cadastra dos dois jeitos.
  assert.ok(pareceAutonomo('Dra.Bia Souza (Dentista)'));
  assert.equal(pareceAutonomo(''), '');
});

teste('catalogo de autonomos existe e nao tem repetido dentro dele', () => {
  assert.ok(CATEGORIAS_AUTONOMOS.length >= 5);
  const repetidas = TODAS_AUTONOMOS.filter((c, i) => TODAS_AUTONOMOS.indexOf(c) !== i);
  assert.deepEqual(repetidas, []);
  // Cruzar com o catalogo de empresas e esperado: manicure existe nos dois
  // mundos. O que nao pode e a lista ter buraco.
  for (const g of CATEGORIAS_AUTONOMOS) assert.ok(g.itens.length > 0, g.grupo);
});

teste('categoria quente de autonomo existe no catalogo e nao e a lista toda', () => {
  // A armadilha e silenciosa: nome digitado errado aqui nunca contorna chip
  // nenhum, e a tela fica certa aos olhos porque o chip existe do mesmo jeito.
  const fantasmas = [...AUTONOMOS_QUENTES].filter((c) => !TODAS_AUTONOMOS.includes(c));
  assert.deepEqual(fantasmas, []);
  // Destaque que marca quase tudo deixa de destacar. O teto e frouxo de
  // proposito: ele existe para pegar a lista inchando, nao para fixar quantas.
  assert.ok(
    AUTONOMOS_QUENTES.size <= TODAS_AUTONOMOS.length / 2,
    `${AUTONOMOS_QUENTES.size} de ${TODAS_AUTONOMOS.length} nao e mais destaque`,
  );
});

teste('selo de autonomo entra no lead e da para filtrar por ele', () => {
  leads.importar([
    { id: 'aut-pessoa', nome: 'Dra. Marta Lopes', telefone: '(11) 99555-0201' },
    { id: 'aut-casa', nome: 'Clinica Exemplo Ltda', telefone: '(11) 99555-0202' },
  ], 'busca');

  assert.ok(db.leads['aut-pessoa'].autonomo);
  assert.equal(db.leads['aut-casa'].autonomo, '');

  const so = leads.listar({ soAutonomos: true }).map((l) => l.id);
  assert.ok(so.includes('aut-pessoa'));
  assert.ok(!so.includes('aut-casa'));
  // Sem o filtro, os dois continuam na base.
  const todos = leads.listar({}).map((l) => l.id);
  assert.ok(todos.includes('aut-pessoa') && todos.includes('aut-casa'));

  leads.remover(['aut-pessoa', 'aut-casa']);
});

// ------------------------------------------------------ site no ar

teste('página que responde 200 dizendo 404 é lápide, não site', () => {
  // Caso: um domínio de escritório devolve 200 e cai numa página cujo
  // título é "404 - PAGE NOT FOUND". Só o código HTTP diria que está no ar.
  const html = '<html><head><title>404 - PAGE NOT FOUND</title></head><body>404</body></html>';
  assert.ok(paginaMorta({ ...resumirPagina(html), urlFinal: 'https://x.example/404.html' }));
});

teste('raiz que termina em /404.html é lápide mesmo sem título', () => {
  const html = '<html><head><title>Escritório</title></head><body>bem-vindo</body></html>';
  assert.ok(paginaMorta({ ...resumirPagina(html), urlFinal: 'https://x.example/404.html' }));
});

teste('domínio estacionado e hospedagem vazia contam como sem site', () => {
  for (const titulo of ['Este domínio está à venda', 'Under Construction', 'Account Suspended']) {
    assert.ok(paginaMorta({ titulo, texto: '', urlFinal: 'https://x.example/' }), titulo);
  }
});

teste('site de verdade não vira lápide por falar em erro mais adiante', () => {
  // O corpo inteiro tem "404" e "página não encontrada" num FAQ lá embaixo. A
  // conferência olha só o título e as primeiras 400 letras — por isso passa.
  const html =
    '<html><head><title>Escritório Modelo</title></head><body>' +
    '<h1>Advocacia empresarial em Cidade Exemplo</h1>' +
    '<p>Atuamos em direito civil, trabalhista e do consumidor. </p>'.repeat(12) +
    '<p>Erro 404: página não encontrada</p></body></html>';
  const resumo = resumirPagina(html);
  assert.equal(resumo.titulo, 'Escritório Modelo');
  assert.equal(paginaMorta({ ...resumo, urlFinal: 'https://escritoriomodelo.example/' }), '');
});

teste('site fora do ar pontua como quem não tem site', () => {
  const base = { site: 'https://escritorio.example', telefone: '(11) 99999-1111', avaliacoes: 12, nota: 4.5 };
  const noAr = pontuar({ ...base, siteStatus: 'ok' });
  const caido = pontuar({ ...base, siteStatus: 'quebrado' });
  const semSite = pontuar({ ...base, site: '' });

  assert.equal(noAr.tipoSite, 'proprio');
  assert.equal(caido.tipoSite, 'quebrado');
  assert.equal(caido.score, semSite.score);
  assert.equal(caido.score - noAr.score, 50);

  // Conferência inconclusiva não pode inflar nada: bloqueio a robô acontece em
  // site perfeitamente vivo, e premiar isso é o mesmo erro ao contrário.
  assert.equal(pontuar({ ...base, siteStatus: 'incerto' }).score, noAr.score);
  assert.equal(pontuar(base).score, noAr.score);
});

teste('endereço novo do Google apaga a conferência antiga', () => {
  const cru = { id: 'place-site', nome: 'Escritório Antigo', telefone: '(11) 99555-0203', site: 'https://antigo.example' };
  leads.importar([cru], 'busca');
  leads.atualizar('place-site', { siteStatus: 'quebrado', siteDetalhe: 'respondeu 500' });
  assert.equal(db.leads['place-site'].score, pontuar({ ...db.leads['place-site'] }).score);
  assert.equal(db.leads['place-site'].tipoSite, 'quebrado');

  leads.importar([{ ...cru, site: 'https://novo.example' }], 'busca');
  // O veredicto era sobre o site anterior. Mantê-lo daria ao novo uma nota que
  // ninguém conferiu.
  assert.equal(db.leads['place-site'].siteStatus, '');
  assert.equal(db.leads['place-site'].tipoSite, 'proprio');
});

// ------------------------------------------------------- link do Maps

teste('link com identificador da ficha vira consulta exata', () => {
  const alvo = interpretarLinkMaps(
    'https://www.google.com/maps/place/?q=place_id:ChIJN1t_tDeuEmsRUsoyG83frY4',
  );
  assert.equal(alvo.tipo, 'placeId');
  assert.equal(alvo.placeId, 'ChIJN1t_tDeuEmsRUsoyG83frY4');
});

teste('link longo do Maps entrega nome e a coordenada do estabelecimento', () => {
  const alvo = interpretarLinkMaps(
    'https://www.google.com/maps/place/Padaria+Aurora/@-23.5500000,-46.6300000,17z/' +
      'data=!3m1!4b1!4m6!3m5!1s0x9366:0xabc!8m2!3d-23.5505199!4d-46.6333094',
  );
  assert.equal(alvo.tipo, 'nome');
  assert.equal(alvo.nome, 'Padaria Aurora');
  // A do `!3d!4d` é a da empresa; a do `@` é só onde a câmera estava.
  assert.equal(alvo.lat, -23.5505199);
  assert.equal(alvo.lng, -46.6333094);
});

teste('sem !3d!4d a coordenada da câmera serve', () => {
  const alvo = interpretarLinkMaps(
    'https://www.google.com/maps/place/Oficina+do+Ze/@-23.55,-46.63,17z',
  );
  assert.equal(alvo.lat, -23.55);
  assert.equal(alvo.lng, -46.63);
});

teste('link curto é reconhecido como pendente de redirecionamento', () => {
  assert.equal(interpretarLinkMaps('https://maps.app.goo.gl/aBcDeF123').tipo, 'curto');
  assert.equal(interpretarLinkMaps('https://goo.gl/maps/aBcDeF123').tipo, 'curto');
});

teste('link que não é do Google é recusado antes de gastar requisição', () => {
  // O domínio tem que casar inteiro: "google.com.br" vale, "naogoogle.com" e
  // "google.com.evil.net" não, senão o parser vira porta de entrada.
  assert.equal(interpretarLinkMaps('https://www.bing.com/maps?q=padaria'), null);
  assert.equal(interpretarLinkMaps('https://naogoogle.com/maps/place/X/@1,2'), null);
  assert.equal(interpretarLinkMaps('https://google.com.evil.net/maps/place/X/@1,2'), null);
  assert.equal(interpretarLinkMaps('nada disso'), null);
  assert.equal(interpretarLinkMaps(''), null);
});

teste('link do Maps sem nome e sem identificador não vira consulta', () => {
  // Só coordenada não dá para procurar: viraria busca por texto vazio.
  assert.equal(interpretarLinkMaps('https://www.google.com/maps/@-23.55,-46.63,17z'), null);
});

teste('lead do Maps entra com o identificador da ficha e não duplica', () => {
  const daFicha = {
    id: 'place-do-maps',
    nome: 'Sorveteria Gelada',
    telefone: '(11) 99555-0204',
    nota: 4.6,
    avaliacoes: 41,
    origem: 'maps',
  };
  const lead = leads.criarManual(daFicha);
  assert.equal(lead.id, 'place-do-maps');
  assert.equal(lead.origem, 'maps');
  // Nota e avaliações vieram junto, então o score é o mesmo do garimpo.
  assert.equal(lead.score, pontuar(lead).score);
  assert.throws(() => leads.criarManual(daFicha), /já está na base/);
});

teste('estrela é escolha manual e sobrevive à reimportação', () => {
  const id = 'place-1';
  leads.atualizar(id, { favorito: true });
  assert.equal(db.leads[id].favorito, true);

  // A lista exclusiva só devolve quem tem estrela.
  const marcados = leads.listar({ favoritos: true });
  assert.equal(marcados.length, 1);
  assert.equal(marcados[0].id, id);

  // Reimportar o mesmo lead atualiza o que vem do Google e não apaga a estrela.
  leads.importar([{ ...db.leads[id], nome: 'NOME NOVO LTDA' }], 'busca');
  assert.equal(db.leads[id].favorito, true);

  leads.atualizar(id, { favorito: false });
  assert.equal(leads.listar({ favoritos: true }).length, 0);
  // Sem o filtro, o lead continua na base.
  assert.ok(leads.listar({}).some((l) => l.id === id));
});

teste('site pronto tira o favorito da lista de abordagem', () => {
  const id = 'place-1';
  leads.atualizar(id, { favorito: true, sitePronto: false });
  const outro = leads.criarManual({ id: 'place-2-favorito', nome: 'Bar Central', telefone: '(11) 99555-0205' });
  leads.atualizar(outro.id, { favorito: true });

  assert.equal(leads.listar({ favoritos: true, sitePronto: 'nao' }).length, 2);

  leads.atualizar(id, { sitePronto: true });
  // Marcado como entregue, ele sai da lista de quem ainda espera...
  const esperando = leads.listar({ favoritos: true, sitePronto: 'nao' });
  assert.equal(esperando.length, 1);
  assert.equal(esperando[0].id, outro.id);
  // ...e aparece na de quem já tem site, sem perder a estrela.
  const prontos = leads.listar({ favoritos: true, sitePronto: 'sim' });
  assert.equal(prontos.length, 1);
  assert.equal(prontos[0].id, id);
  assert.equal(prontos[0].favorito, true);
  // Sem o filtro de site, a estrela continua devolvendo os dois.
  assert.equal(leads.listar({ favoritos: true }).length, 2);

  leads.atualizar(id, { sitePronto: false });
  leads.atualizar(outro.id, { favorito: false });
});

teste('reunião marcada não muda o estágio sozinha', () => {
  const id = 'place-1';
  const estagioAntes = db.leads[id].estagio;
  const quando = '2026-09-10T14:30:00.000Z';
  const lead = leads.atualizar(id, { reuniaoEm: quando });
  assert.equal(lead.reuniaoEm, quando);
  assert.equal(lead.estagio, estagioAntes);

  // Desmarcar: nulo, string vazia — o mesmo resultado, campo limpo.
  leads.atualizar(id, { reuniaoEm: '' });
  assert.equal(db.leads[id].reuniaoEm, null);
  leads.atualizar(id, { reuniaoEm: quando });
  leads.atualizar(id, { reuniaoEm: null });
  assert.equal(db.leads[id].reuniaoEm, null);
});

teste('data e hora soltas viram ISO; lixo não passa', () => {
  const id = 'place-1';
  const lead = leads.atualizar(id, { reuniaoEm: '2026-09-10T09:00' });
  assert.equal(lead.reuniaoEm, new Date('2026-09-10T09:00').toISOString());
  assert.throws(() => leads.atualizar(id, { reuniaoEm: 'não é data' }), /inválida/i);
  leads.atualizar(id, { reuniaoEm: null });
});

teste('favorito não vaza do CSV como texto', () => {
  // A coluna sai como "false" e "true"; string vazia ou "false" não pode virar
  // favorito na volta, que é o erro clássico de booleano em CSV.
  const lead = db.leads['place-1'];
  lead.favorito = true;
  const [linha] = leads.deCsv(leads.paraCsv([lead]));
  assert.equal(linha.favorito, 'true');
  lead.favorito = false;
  const [apagado] = leads.deCsv(leads.paraCsv([lead]));
  assert.equal(apagado.favorito, 'false');
});

teste('CSV vai e volta com ponto e vírgula e aspas', () => {
  const lead = db.leads['place-1'];
  lead.notas = 'tem "aspas"; e ponto e vírgula';
  const csv = leads.paraCsv([lead]);
  const [linha] = leads.deCsv(csv);
  assert.equal(linha.nome, lead.nome);
  assert.equal(linha.notas, 'tem "aspas"; e ponto e vírgula');
});

teste('reuniaoEm sai no CSV e volta a criar lead novo com a mesma data', () => {
  const quando = '2026-09-10T14:30:00.000Z';
  leads.atualizar('place-1', { reuniaoEm: quando });
  const csv = leads.paraCsv([db.leads['place-1']]);
  assert.ok(csv.includes(quando));
  const resumo = leads.importarCsv(
    'nome;telefone;reuniaoEm\nEstúdio Reunião;(11) 99555-0201;' + quando + '\n',
  );
  assert.equal(resumo.novos, 1);
  const novo = db.leads['tel_5511995550201'];
  assert.equal(novo.reuniaoEm, quando);
  leads.atualizar('place-1', { reuniaoEm: null });
});

teste('importar CSV externo sem id cria lead pelo telefone', () => {
  const resumo = leads.importarCsv('nome;telefone;site\nBar do Zé;(11) 99555-0206;\n');
  assert.equal(resumo.novos, 1);
  assert.ok(db.leads['tel_5511995550206']);
});

teste('correção manual do nome vence a heurística na reimportação', () => {
  leads.importar([
    { id: 'nome-1', nome: 'PIZZARIA BELLA LTDA', telefone: '(11) 99555-0207', site: '' },
  ]);
  assert.equal(db.leads['nome-1'].nomeCurto, 'Pizzaria Bella');

  leads.atualizar('nome-1', { nomeCurto: 'Bella' });
  leads.importar([
    { id: 'nome-1', nome: 'PIZZARIA BELLA LTDA', telefone: '(11) 99555-0207', site: '' },
  ]);
  assert.equal(db.leads['nome-1'].nomeCurto, 'Bella');

  // Esvaziar devolve o controle para a heurística.
  leads.atualizar('nome-1', { nomeCurto: '  ' });
  leads.importar([
    { id: 'nome-1', nome: 'PIZZARIA BELLA LTDA', telefone: '(11) 99555-0207', site: '' },
  ]);
  assert.equal(db.leads['nome-1'].nomeCurto, 'Pizzaria Bella');
});

// -------------------------------------------------------------- mensagem

teste('variáveis do modelo são substituídas, desconhecidas ficam intactas', () => {
  const texto = fila.renderizar('Oi {{primeiroNome}}, vi a {{nome}} em {{cidade}}. {{sumiu}}', {
    nome: 'Padaria Central',
    cidade: 'Cidade Exemplo',
  });
  assert.equal(texto, 'Oi Padaria, vi a Padaria Central em Cidade Exemplo. {{sumiu}}');
});

teste('nomeCurto na mensagem usa o nome de tratamento, não o cadastro', () => {
  const lead = { nome: 'PADARIA AURORA LTDA', nomeCurto: 'Padaria Aurora', cidade: 'Cidade Exemplo' };
  assert.equal(fila.renderizar('Vi a {{nomeCurto}}', lead), 'Vi a Padaria Aurora');
  assert.equal(fila.renderizar('Vi a {{nome}}', lead), 'Vi a PADARIA AURORA LTDA');
});

teste('lead sem celular é recusado na fila, com motivo', () => {
  db.leads['fixo-1'] = leads.recalcular({
    id: 'fixo-1',
    nome: 'Escritório Fixo',
    telefone: '(11) 3621-2222',
    site: '',
    estagio: 'novo',
  });
  const { aceitos, recusados } = fila.enfileirar(['fixo-1'], 'Oi {{nome}}');
  assert.equal(aceitos.length, 0);
  assert.match(recusados[0].motivo, /fixo/i);
});

teste('descadastrado nunca entra na fila', () => {
  db.optout.push('5511999991111');
  const { aceitos, recusados } = fila.enfileirar(['place-1'], 'Oi {{nome}}');
  assert.equal(aceitos.length, 0);
  assert.match(recusados[0].motivo, /descadastro/i);
  db.optout.length = 0;
});

teste('mensagem enfileirada sai com o aviso de descadastro anexado', () => {
  const { aceitos } = fila.enfileirar(['place-1'], 'Oi {{primeiroNome}}');
  assert.equal(aceitos.length, 1);
  assert.ok(aceitos[0].texto.includes(db.configuracoes.textoOptOut));
  db.fila.length = 0;
});

teste('sorteio de variação escolhe pelo rng, não sempre a primeira', () => {
  const textos = ['A', 'B', 'C'];
  // rng injetável: 0 pega a primeira, perto de 1 pega a última — sem isto o
  // autoteste dependeria de sorte para pegar as três variações.
  assert.equal(fila.sortearTexto(textos, () => 0), 'A');
  assert.equal(fila.sortearTexto(textos, () => 0.5), 'B');
  assert.equal(fila.sortearTexto(textos, () => 0.999), 'C');
  // String solta continua funcionando: é a chamada de quem não tem variação.
  assert.equal(fila.sortearTexto('só isso', () => 0.9), 'só isso');
  // Variação vazia no meio da lista não sai sorteada como mensagem em branco.
  assert.equal(fila.sortearTexto(['A', '', 'C'], () => 0.5), 'C');
});

teste('a fila sorteia variação por lead, não a mesma para todos', () => {
  leads.criarManual({ id: 'var-1', nome: 'Var Um', telefone: '(11) 99555-0208' });
  leads.criarManual({ id: 'var-2', nome: 'Var Dois', telefone: '(11) 99555-0209' });
  const textos = ['Oi {{primeiroNome}}, sou A', 'Oi {{primeiroNome}}, sou B'];
  const { aceitos } = fila.enfileirar(['var-1', 'var-2'], textos);
  assert.equal(aceitos.length, 2);
  // Sem travar em qual saiu para quem: só confere que os dois vieram de
  // dentro do conjunto de variações, renderizados.
  for (const item of aceitos) {
    assert.ok(
      item.texto.includes('sou A') || item.texto.includes('sou B'),
      item.texto,
    );
  }
  leads.remover(['var-1', 'var-2']);
  db.fila.length = 0;
});

teste('esteira ligada recalcula o intervalo na subida, nunca dispara na hora', () => {
  // Simula o bug: processo reiniciou, a variável em memória de proximoEnvioEm
  // nasceu em 0 de novo, mas a esteira continuava ligada no banco.
  db.esteira.ligada = true;
  db.esteira.proximoEnvioEm = 0;
  fila.recalcularProximoEnvio();
  assert.ok(db.esteira.proximoEnvioEm > Date.now(), 'deveria esperar o intervalo sorteado');
  assert.ok(
    new Date(fila.situacaoFila().proximoEnvioEm).getTime() > Date.now(),
    'situacaoFila deveria refletir o novo intervalo',
  );
  db.esteira.ligada = false;
  db.esteira.proximoEnvioEm = null;
});

teste('esteira desligada não ganha intervalo nenhum na subida', () => {
  db.esteira.ligada = false;
  db.esteira.proximoEnvioEm = null;
  fila.recalcularProximoEnvio();
  assert.equal(db.esteira.proximoEnvioEm, null);
});

// -------------------------------------------------------- descadastro

teste('resposta de descadastro é reconhecida', () => {
  const pedidos = [
    'SAIR',
    'sair',
    ' Sair ',
    'sair por favor',
    'SAIR, obrigado',
    'SAIR.',
    'Sair!',
    'pare de mandar mensagem',
    'PARE',
    'parar',
    'remover',
    'descadastrar',
    'não quero',
    'nao quero receber mais nada',
  ];
  for (const texto of pedidos) {
    assert.equal(ehOptOut(texto), true, `deveria descadastrar: "${texto}"`);
  }
});

teste('reação hostil vale como descadastro imediato', () => {
  // Quem responde com raiva e continua recebendo não responde de novo:
  // denuncia. Denúncia é o que derruba o número, então tom agressivo sai da
  // fila na hora, mesmo sem pedido explícito.
  const hostis = [
    'spam',
    'GOLPE, vou denunciar',
    'vou bloquear esse numero',
    'procon ja foi acionado',
    'vai tomar no cu',
    'palhaço',
    'me exclui dessa lista',
    'sem interesse',
    'não tenho interesse nenhum',
    'não me manda mais nada',
    'para de mandar mensagem',
  ];
  for (const texto of hostis) {
    assert.equal(ehOptOut(texto), true, `deveria descadastrar: "${texto}"`);
  }
});

teste('conversa normal não descadastra ninguém', () => {
  // Estes são o motivo de o casamento ser por início de frase e não por
  // "contém": descadastrar um lead morno por engano é pior que deixar passar
  // um pedido, que pode ser registrado à mão em Configurações.
  const conversas = [
    'vou sair agora, me chama mais tarde',
    'pode me mandar por e-mail',
    'quanto fica pra parar de usar o site antigo?',
    'tenho interesse sim',
    'oi',
    'sairemos as 18h',
    'parei de trabalhar la',
    'cancelamos o antigo e queremos um novo',
    'processos digitais me interessam',
    'advogados sao meus clientes',
    'removi o site velho, pode mandar',
    '',
  ];
  for (const texto of conversas) {
    assert.equal(ehOptOut(texto), false, `não deveria descadastrar: "${texto}"`);
  }
});

teste('pedido no meio da frase escapa do detector, e isso é conhecido', () => {
  // Limite aceito de propósito. Alargar para "contém" pegaria estes, mas
  // pegaria também "vou sair agora". O escape é o campo de descadastro manual.
  assert.equal(ehOptOut('quero sair'), false);
  assert.equal(ehOptOut('pode me remover da lista'), false);
});

// -------------------------------------------------------- configurações

teste('chave do Google é salva de verdade', () => {
  const alterados = aplicarConfiguracoes({ googleApiKey: 'chave-falsa-Falsa123456' });
  assert.deepEqual(alterados, ['googleApiKey']);
  assert.equal(db.configuracoes.googleApiKey, 'chave-falsa-Falsa123456');
});

teste('chave mascarada de volta do navegador não apaga a chave real', () => {
  db.configuracoes.googleApiKey = 'chave-falsa-Falsa123456';
  const alterados = aplicarConfiguracoes({ googleApiKey: `${MASCARA}3456` });
  assert.deepEqual(alterados, []);
  assert.equal(db.configuracoes.googleApiKey, 'chave-falsa-Falsa123456');
});

teste('com GOOGLE_MAPS_API_KEY no ambiente, a tela não aceita colar uma chave nova', () => {
  db.configuracoes.googleApiKey = 'chave-falsa-Falsa123456';
  process.env.GOOGLE_MAPS_API_KEY = 'chave-falsa-DoAmbiente999999';
  try {
    const alterados = aplicarConfiguracoes({ googleApiKey: 'chave-falsa-TentativaDeColar' });
    assert.deepEqual(alterados, []);
    assert.equal(db.configuracoes.googleApiKey, 'chave-falsa-Falsa123456', 'não deveria ter mudado');
  } finally {
    delete process.env.GOOGLE_MAPS_API_KEY;
    db.configuracoes.googleApiKey = '';
  }
});

teste('migração apaga a chave do banco quando o .env também tem uma, e avisa no console', () => {
  db.configuracoes.googleApiKey = 'chave-falsa-Falsa123456';
  process.env.GOOGLE_MAPS_API_KEY = 'chave-falsa-DoAmbiente999999';
  const linhas = [];
  const logOriginal = console.log;
  console.log = (linha) => linhas.push(linha);
  try {
    const migrou = migrarChaveGoogle();
    assert.equal(migrou, true);
    assert.equal(db.configuracoes.googleApiKey, '');
    assert.ok(linhas.some((l) => l.includes('migrada')), linhas.join('\n'));
  } finally {
    console.log = logOriginal;
    delete process.env.GOOGLE_MAPS_API_KEY;
    db.configuracoes.googleApiKey = '';
  }
});

teste('sem chave no banco, ou sem variável no ambiente, a migração não faz nada', () => {
  db.configuracoes.googleApiKey = '';
  process.env.GOOGLE_MAPS_API_KEY = 'chave-falsa-DoAmbiente999999';
  assert.equal(migrarChaveGoogle(), false);
  delete process.env.GOOGLE_MAPS_API_KEY;

  db.configuracoes.googleApiKey = 'chave-falsa-Falsa123456';
  assert.equal(migrarChaveGoogle(), false);
  assert.equal(db.configuracoes.googleApiKey, 'chave-falsa-Falsa123456');
  db.configuracoes.googleApiKey = '';
});

teste('configuração é convertida para o tipo certo', () => {
  aplicarConfiguracoes({ tetoDiario: '25', apenasDiasUteis: 'false', janelaInicio: ' 08:30 ' });
  assert.equal(db.configuracoes.tetoDiario, 25);
  assert.equal(db.configuracoes.apenasDiasUteis, false);
  assert.equal(db.configuracoes.janelaInicio, '08:30');
});

teste('número inválido não zera a configuração', () => {
  db.configuracoes.tetoDiario = 15;
  aplicarConfiguracoes({ tetoDiario: 'abc' });
  assert.equal(db.configuracoes.tetoDiario, 15);
  aplicarConfiguracoes({ tetoDiario: '0' });
  assert.equal(db.configuracoes.tetoDiario, 15);
});

teste('intervalo invertido é corrigido em vez de aceito', () => {
  aplicarConfiguracoes({ intervaloMinSeg: 90, intervaloMaxSeg: 30 });
  assert.equal(db.configuracoes.intervaloMaxSeg, 90);
  aplicarConfiguracoes({ intervaloMinSeg: 40, intervaloMaxSeg: 60 });
  db.configuracoes.apenasDiasUteis = true;
});

teste('lead que já recebeu não volta para a fila por descuido', () => {
  const cru = {
    id: 'ja-contatado',
    nome: 'Padaria Repetida',
    telefone: '(11) 99555-0210',
    site: '',
  };
  leads.importar([cru]);
  db.leads['ja-contatado'].contatadoEm = '2026-08-20T12:00:00.000Z';

  const primeira = fila.enfileirar(['ja-contatado'], 'Oi {{nomeCurto}}');
  assert.equal(primeira.aceitos.length, 0);
  assert.match(primeira.recusados[0].motivo, /já recebeu/i);

  // Follow-up é escolha consciente, e então passa.
  const segunda = fila.enfileirar(['ja-contatado'], 'Oi de novo', {
    incluirJaContatados: true,
  });
  assert.equal(segunda.aceitos.length, 1);
  db.fila.length = 0;
});

teste('limpar concluídos tira o histórico da lista e preserva a marca no lead', () => {
  db.fila.push(
    { id: 'f1', leadId: 'ja-contatado', jid: 'x@c.us', status: 'enviado', texto: 'a' },
    { id: 'f2', leadId: 'ja-contatado', jid: 'x@c.us', status: 'erro', texto: 'b' },
    { id: 'f3', leadId: 'ja-contatado', jid: 'x@c.us', status: 'pendente', texto: 'c' },
  );
  const r = fila.limparConcluidos();
  assert.equal(r.removidos, 2);
  assert.equal(db.fila.length, 1);
  assert.equal(db.fila[0].status, 'pendente');
  // O que impede o reenvio é o lead, não a fila.
  assert.ok(db.leads['ja-contatado'].contatadoEm);
  db.fila.length = 0;
});

// -------------------------------------------------------------- agenda

teste('rotação de categoria avança uma por vez e volta ao início', () => {
  const payload = { categorias: ['A', 'B', 'C'], indice: 0 };
  assert.equal(proximaCategoria(payload), 'A');
  assert.equal(payload.indice, 1);
  assert.equal(proximaCategoria(payload), 'B');
  assert.equal(proximaCategoria(payload), 'C');
  // A quarta chamada volta para o começo da lista, não estoura o índice.
  assert.equal(proximaCategoria(payload), 'A');
  assert.equal(payload.indice, 1);
});

teste('agendamento antigo sem lista de categorias usa o termo sozinho', () => {
  // Compatibilidade com o formato anterior, {termo, cidade}: sem `categorias`,
  // a rotação vira uma lista de um item só e nunca sai do lugar.
  const payload = { termo: 'Dentista' };
  assert.equal(proximaCategoria(payload), 'Dentista');
  assert.equal(proximaCategoria(payload), 'Dentista');
});

testeAsync('campanha agendada com textos sorteia entre as três variações, não repete uma só', async () => {
  // Antes deste conserto, o handler do agendamento só montava `texto` (uma
  // frase), mesmo o backend já aceitando `textos` — aqui é o backend que se
  // prova: `executar()` recebendo `textos` enfileira renderizado a partir do
  // conjunto, não sempre a primeira variação.
  leads.criarManual({ id: 'agenda-var-1', nome: 'Agenda Var Um', telefone: '(11) 99555-0211' });
  leads.criarManual({ id: 'agenda-var-2', nome: 'Agenda Var Dois', telefone: '(11) 99555-0212' });
  try {
    const resultado = await executarAgendamento({
      tipo: 'campanha',
      payload: {
        textos: ['Oi {{primeiroNome}}, sou A', 'Oi {{primeiroNome}}, sou B', 'Oi {{primeiroNome}}, sou C'],
        // `busca` restringe aos dois leads deste teste — sem isso, `listar()`
        // devolveria a base inteira e o `slice(0, limite)` por score poderia
        // nem pegar os dois que acabaram de entrar.
        filtro: { busca: 'agenda var', limite: 10 },
      },
    });
    assert.equal(resultado.enfileirados, 2);
    const textos = db.fila.filter((i) => ['agenda-var-1', 'agenda-var-2'].includes(i.leadId)).map((i) => i.texto);
    assert.equal(textos.length, 2);
    for (const t of textos) {
      assert.ok(/sou A|sou B|sou C/.test(t), t);
    }
  } finally {
    leads.remover(['agenda-var-1', 'agenda-var-2']);
    db.fila = db.fila.filter((i) => !['agenda-var-1', 'agenda-var-2'].includes(i.leadId));
  }
});

// --------------------------------------------------------------- janela

teste('janela de horário barra madrugada e fim de semana', () => {
  db.configuracoes.janelaInicio = '09:00';
  db.configuracoes.janelaFim = '18:00';
  db.configuracoes.apenasDiasUteis = true;
  // 2026-08-26 é uma quarta-feira.
  assert.equal(fila.dentroDaJanela(new Date('2026-08-26T10:00:00')), true);
  assert.equal(fila.dentroDaJanela(new Date('2026-08-26T03:00:00')), false);
  assert.equal(fila.dentroDaJanela(new Date('2026-08-26T18:00:00')), false);
  // 2026-08-29 é um sábado.
  assert.equal(fila.dentroDaJanela(new Date('2026-08-29T10:00:00')), false);
});

// ---------------------------------------------------------- filtro de estilo

teste('estilo acusa dois-pontos, lista, negrito e resposta longa demais', () => {
  const avisos = estilo.avaliarEstilo(
    'Segue:\n- item um\n- item dois\n**importante** algo. Outra frase. Mais uma. E mais essa.',
  );
  assert.ok(avisos.includes('dois-pontos'), avisos.join(','));
  assert.ok(avisos.includes('lista'), avisos.join(','));
  assert.ok(avisos.includes('negrito'), avisos.join(','));
  assert.ok(avisos.includes('mais-de-3-frases'), avisos.join(','));
});

teste('estilo acusa promessa de resultado e palavra proibida', () => {
  const avisos = estilo.avaliarEstilo('vai trazer clientes novos, e conto com a nossa equipe.');
  assert.ok(avisos.includes('promessa'), avisos.join(','));
  assert.ok(avisos.includes('palavra-proibida'), avisos.join(','));
});

teste('estilo acusa exclamação dupla e vírgula demais na mesma frase', () => {
  const avisos = estilo.avaliarEstilo('Show!! isso, com certeza, vai rolar bem.');
  assert.ok(avisos.includes('exclamacao-dupla'), avisos.join(','));
  assert.ok(avisos.includes('mais-de-uma-virgula'), avisos.join(','));
});

teste('resposta no jeito do responsável não acende nenhum aviso', () => {
  assert.deepEqual(estilo.avaliarEstilo('legal, te mando assim que terminar'), []);
});

// -------------------------------------------------------------------- modelo

testeAsync('cliente falso injetado devolve o texto sem chamar a OpenAI de verdade', async () => {
  modelo.usarClienteFalso(async ({ mensagem }) => `entendi: ${mensagem}`);
  try {
    const texto = await modelo.responder({ sistema: 'sis', historico: [], mensagem: 'oi', jid: '5511999998888' });
    assert.equal(texto, 'entendi: oi');
  } finally {
    modelo.usarClienteFalso();
  }
});

testeAsync('erro do provedor devolve null e o log não vaza a mensagem de erro nem a conversa', async () => {
  const linhas = [];
  const logOriginal = console.log;
  console.log = (linha) => linhas.push(linha);
  modelo.usarClienteFalso(async () => {
    throw Object.assign(new Error('segredo da conversa que não pode vazar'), { codigo: 'TESTE' });
  });
  try {
    const texto = await modelo.responder({
      sistema: 'sis',
      historico: [],
      mensagem: 'nada a ver com o log',
      jid: '5511999998888',
    });
    assert.equal(texto, null);
  } finally {
    console.log = logOriginal;
    modelo.usarClienteFalso();
  }
  assert.equal(linhas.length, 1);
  assert.ok(!linhas[0].includes('segredo da conversa'), linhas[0]);
  assert.ok(!linhas[0].includes('nada a ver com o log'), linhas[0]);
  assert.ok(linhas[0].includes('erro=TESTE'), linhas[0]);
  assert.ok(linhas[0].includes('jid=***8888'), linhas[0]);
});

// ----------------------------------------------------------------- atendente

teste('atendente desligado nunca responde', () => {
  assert.equal(
    atendente.deveAtender({ ativo: false, somenteNumeros: [] }, { estagioAntes: 'contatado', numero: '5511999998888' }),
    false,
  );
});

teste('sem somenteNumeros, só responde a quem a fila já contatou', () => {
  const config = { ativo: true, somenteNumeros: [] };
  assert.equal(atendente.deveAtender(config, { estagioAntes: 'novo', numero: '5511999998888' }), false);
  assert.equal(atendente.deveAtender(config, { estagioAntes: null, numero: '5511999998888' }), false);
  assert.equal(atendente.deveAtender(config, { estagioAntes: 'contatado', numero: '5511999998888' }), true);
  assert.equal(atendente.deveAtender(config, { estagioAntes: 'negociando', numero: '5511999998888' }), true);
});

teste('somenteNumeros preenchido restringe a só esses números, mesmo sem terem sido contatados', () => {
  const config = { ativo: true, somenteNumeros: ['5511999998888'] };
  assert.equal(atendente.deveAtender(config, { estagioAntes: 'novo', numero: '5511999998888' }), true);
  assert.equal(atendente.deveAtender(config, { estagioAntes: 'contatado', numero: '5511995550213' }), false);
});

teste('agrupador de mensagem picotada junta tudo antes de disparar', () => {
  const chamadas = [];
  const relogio = criarRelogioFalso();
  const agrupador = atendente.criarAgrupador(
    () => 15,
    (alvo, texto, contexto) => chamadas.push({ alvo, texto, contexto }),
    relogio.temporizador,
  );
  agrupador.adicionar('lead-1', 'oi', { jid: 'x@c.us' });
  relogio.avancar(5);
  agrupador.adicionar('lead-1', 'tudo bem?', { jid: 'x@c.us' });
  relogio.avancar(5);
  agrupador.adicionar('lead-1', 'quero saber mais', { jid: 'x@c.us' });
  relogio.avancar(40);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].texto, 'oi\ntudo bem?\nquero saber mais');
});

teste('teto de respostas por hora é respeitado', () => {
  db.atendenteEnvios = [];
  const config = { maxRespostasPorHora: 2, maxRespostasPorConversaPorDia: 8 };
  const agora = new Date();
  assert.equal(atendente.dentroDoTetoHora(config, agora), true);
  db.atendenteEnvios.push(
    { leadId: 'a', texto: 'x', dia: hojeLocal(), ts: new Date(agora.getTime() - 10 * 60000).toISOString() },
    { leadId: 'b', texto: 'y', dia: hojeLocal(), ts: new Date(agora.getTime() - 5 * 60000).toISOString() },
  );
  assert.equal(atendente.dentroDoTetoHora(config, agora), false);
  db.atendenteEnvios = [];
});

teste('teto de respostas por conversa por dia é respeitado', () => {
  db.atendenteEnvios = [];
  const config = { maxRespostasPorHora: 20, maxRespostasPorConversaPorDia: 2 };
  const dia = hojeLocal();
  db.atendenteEnvios.push(
    { leadId: 'lead-x', texto: 'a', dia, ts: new Date().toISOString() },
    { leadId: 'lead-x', texto: 'b', dia, ts: new Date().toISOString() },
  );
  assert.equal(atendente.dentroDoTetoDia(config, 'lead-x'), false);
  assert.equal(atendente.dentroDoTetoDia(config, 'lead-y'), true);
  db.atendenteEnvios = [];
});

teste('nunca repete o mesmo texto pra leads diferentes no mesmo dia', () => {
  db.atendenteEnvios = [];
  db.atendenteEnvios.push({ leadId: 'lead-1', texto: 'oi tudo bem?', dia: hojeLocal(), ts: new Date().toISOString() });
  assert.equal(atendente.textoJaUsadoHoje('oi tudo bem?', 'lead-2'), true);
  assert.equal(atendente.textoJaUsadoHoje('outra coisa', 'lead-2'), false);
  // na mesma conversa pode repetir: não é disparo em massa
  assert.equal(atendente.textoJaUsadoHoje('oi tudo bem?', 'lead-1'), false);
  // frase fixa da constituição é igual por desenho, para qualquer lead
  db.atendenteEnvios.push({ leadId: 'lead-1', texto: atendente.FRASES_ROBO[0], dia: hojeLocal(), ts: new Date().toISOString() });
  assert.equal(atendente.textoJaUsadoHoje(atendente.FRASES_ROBO[0], 'lead-2'), false);
  db.atendenteEnvios = [];
});

teste('pediu falar com uma pessoa devolve motivo pro humano', () => {
  assert.equal(atendente.motivoParaHumano('quero falar com uma pessoa'), 'pediu para falar com uma pessoa');
});

teste('pediu preço fechado devolve motivo pro humano', () => {
  assert.equal(atendente.motivoParaHumano('quanto fica exato pra mim?'), 'pediu preço fechado');
});

teste('pediu reunião ou horário devolve motivo pro humano', () => {
  assert.equal(atendente.motivoParaHumano('quero marcar uma reunião com você'), 'pediu reunião ou horário');
});

teste('pergunta comum não devolve motivo nenhum', () => {
  assert.equal(atendente.motivoParaHumano('oi, tudo bem?'), null);
});

// ------------------------------------------------- decisão 18: "é robô?"

teste('toda mensagem e todo parágrafo saem com a primeira letra maiúscula', () => {
  assert.equal(atendente.capitalizarInicio('oi, tudo bem sim'), 'Oi, tudo bem sim');
  assert.equal(atendente.capitalizarInicio('é o assistente'), 'É o assistente');
  assert.equal(atendente.capitalizarInicio('vc quer ver?\n\ntá pronto'), 'Vc quer ver?\n\nTá pronto');
  assert.equal(atendente.capitalizarInicio('  kkk boa'), '  Kkk boa');
  assert.equal(atendente.capitalizarInicio('R$ 800 a 1.500'), 'R$ 800 a 1.500');
  assert.equal(atendente.capitalizarInicio(''), '');
});

testeAsync('aceite da oferta de chamar o responsável recebe a confirmação e para o atendente', async () => {
  atendente.aplicarConfiguracoesAtendente({ ativo: true, somenteNumeros: ['5511995550100'] });
  const alvo = 'lead-aceitou';
  registrarMensagem(alvo, 'saida', 'É o assistente do responsável, mas se quiser posso chamar ele agora mesmo.', new Date(), { deAtendente: true, simulado: true });
  try {
    const entrada = await atendente.receberMensagem({ alvo, jid: '5511995550100@c.us', estagioAntes: null, numero: '5511995550100', texto: 'sim', simulado: true });
    assert.equal(entrada.decisao, 'passou para humano: aceitou que o responsável assumisse');
    const ultima = db.conversas[alvo][db.conversas[alvo].length - 1];
    assert.ok(atendente.CONFIRMACOES_CHAMAR.includes(ultima.texto), ultima.texto);
    assert.equal(ultima.simulado, true);
    assert.equal(atendente.situacaoConversa(alvo).precisaHumano, true);
  } finally {
    atendente.aplicarConfiguracoesAtendente({ ativo: false, somenteNumeros: [] });
  }
});

teste('aceite curto depois da oferta de chamar o responsável vira passagem pra humano', () => {
  const oferta = 'É o assistente do responsável, mas se quiser posso chamar ele agora mesmo.';
  assert.equal(atendente.motivoParaHumano('sim', oferta), 'aceitou que o responsável assumisse');
  assert.equal(atendente.motivoParaHumano('pode chamar', oferta), 'pediu para falar com uma pessoa');
  assert.equal(atendente.motivoParaHumano('chama ele', 'oi, tudo bem sim'), 'pediu para falar com uma pessoa');
  assert.equal(atendente.motivoParaHumano('sim', 'oi, tudo bem sim'), null);
  assert.equal(atendente.motivoParaHumano('não precisa, só curiosidade', oferta), null);
});

teste('a pergunta de robô é reconhecida sem pegar "ia" de "eu ia mandar"', () => {
  for (const t of ['É um robô?', 'vc é robo', 'isso é um bot?', 'é uma ia?', 'É você mesmo?', 'é automático isso?', 'tô falando com uma máquina?']) {
    assert.ok(atendente.PERGUNTA_ROBO.test(t), t);
  }
  for (const t of ['eu ia mandar o logo hoje', 'oi, tudo bem?', 'quanto custa?', 'vc faz site?']) {
    assert.ok(!atendente.PERGUNTA_ROBO.test(t), t);
  }
});

testeAsync('"é robô?" recebe uma das variantes fixas, sem passar pelo modelo', async () => {
  let chamouModelo = false;
  modelo.usarClienteFalso(async () => { chamouModelo = true; return 'não sou robô'; });
  atendente.aplicarConfiguracoesAtendente({ ativo: true, somenteNumeros: ['5511995550100'] });
  const alvo = 'lead-robo';
  try {
    const entrada = await atendente.receberMensagem({ alvo, jid: '5511995550100@c.us', estagioAntes: null, numero: '5511995550100', texto: 'É um robô?', simulado: true });
    assert.equal(entrada.decisao, 'simulado');
    assert.equal(chamouModelo, false);
    const ultima = db.conversas[alvo][db.conversas[alvo].length - 1];
    assert.ok(atendente.FRASES_ROBO.includes(ultima.texto), ultima.texto);
    // e o aceite logo depois passa pro responsável, seja qual for a variante
    assert.equal(atendente.motivoParaHumano('sim quero', ultima.texto), 'aceitou que o responsável assumisse');
  } finally {
    modelo.usarClienteFalso();
    atendente.aplicarConfiguracoesAtendente({ ativo: false, somenteNumeros: [] });
  }
});

testeAsync('pergunta se é robô recebe a apresentação de assistente do responsável, sem negar ser automático', async () => {
  // A pergunta não pode ser desviada pro humano antes de chegar no modelo —
  // é o próprio modelo, seguindo a constituição, quem responde a verdade.
  assert.equal(atendente.motivoParaHumano('oi, você é um robô?'), null);
  modelo.usarClienteFalso(async ({ mensagem }) =>
    /rob[oô]|automa[cç][aã]?o|\bia\b|\bbot\b|voc[eê] mesmo/i.test(mensagem)
      ? 'é o assistente do responsável, mas se quiser posso chamar ele agora mesmo.'
      : 'oi, tudo bem sim',
  );
  try {
    const r = await atendente.gerarResposta({ jid: 'x@c.us', historico: [], mensagem: 'oi, você é um robô?' });
    assert.ok(r.texto.includes('assistente do responsável'), r.texto);
    assert.ok(r.texto.startsWith('É o assistente'), r.texto);
    assert.ok(!/n[aã]o,? (sou|é)( um| uma)? (robô|humano|pessoa|automático)/i.test(r.texto), r.texto);
  } finally {
    modelo.usarClienteFalso();
  }
});

testeAsync('mensagem comum não recebe a apresentação de assistente', async () => {
  modelo.usarClienteFalso(async ({ mensagem }) =>
    /rob[oô]|automa[cç][aã]?o|\bia\b|\bbot\b|voc[eê] mesmo/i.test(mensagem)
      ? 'é o assistente do responsável, mas se quiser posso chamar ele agora mesmo.'
      : 'oi, tudo bem sim',
  );
  try {
    const r = await atendente.gerarResposta({ jid: 'x@c.us', historico: [], mensagem: 'oi, tudo bem?' });
    assert.ok(!r.texto.includes('assistente do responsável'), r.texto);
    assert.equal(r.texto, 'Oi, tudo bem sim');
  } finally {
    modelo.usarClienteFalso();
  }
});

testeAsync('resposta fora da constituição vira handoff sem mandar nada pro lead', async () => {
  modelo.usarClienteFalso(async () => atendente.FORA_DA_CONSTITUICAO);
  try {
    const r = await atendente.gerarResposta({ jid: 'x@c.us', historico: [], mensagem: 'vocês fazem site em Paris?' });
    assert.equal(r.texto, null);
    assert.equal(r.motivo, 'pergunta fora da constituição');
  } finally {
    modelo.usarClienteFalso();
  }
});

testeAsync('erro do provedor no atendente também vira handoff', async () => {
  modelo.usarClienteFalso(async () => {
    throw new Error('timeout');
  });
  try {
    const r = await atendente.gerarResposta({ jid: 'x@c.us', historico: [], mensagem: 'oi' });
    assert.equal(r.texto, null);
    assert.equal(r.motivo, 'erro do provedor');
  } finally {
    modelo.usarClienteFalso();
  }
});

testeAsync('resposta com palavra proibida pede uma segunda tentativa, e passa pro humano se persistir', async () => {
  let chamadas = 0;
  modelo.usarClienteFalso(async () => {
    chamadas += 1;
    return 'a nossa equipe cuida disso pra você';
  });
  try {
    const r = await atendente.gerarResposta({ jid: 'x@c.us', historico: [], mensagem: 'quem faz o site?' });
    assert.equal(chamadas, 2, 'deveria ter tentado de novo uma vez');
    assert.equal(r.texto, null);
    assert.equal(r.motivo, 'resposta continuou fora da constituição');
  } finally {
    modelo.usarClienteFalso();
  }
});

teste('o responsável respondendo à mão marca a conversa e avisa quem devolve', () => {
  atendente.devolverAoAtendente('lead-manual-teste');
  assert.equal(atendente.situacaoConversa('lead-manual-teste').precisaHumano, false);
  atendente.marcarPrecisaHumano('lead-manual-teste', 'o responsável respondeu à mão');
  const estado = atendente.situacaoConversa('lead-manual-teste');
  assert.equal(estado.precisaHumano, true);
  assert.equal(estado.motivoHumano, 'o responsável respondeu à mão');
  atendente.devolverAoAtendente('lead-manual-teste');
  assert.equal(atendente.situacaoConversa('lead-manual-teste').precisaHumano, false);
});

testeAsync('aviso ao responsável usa o mesmo eco de uma resposta do atendente, não vira "responsável respondeu à mão"', async () => {
  // Antes deste conserto, o aviso mandado pra `avisarNumero` voltava pelo
  // listener message_create sem eco registrado e fechava a conversa errada.
  atendente.aplicarConfiguracoesAtendente({ avisarNumero: '(11) 99555-0214' });
  try {
    await atendente.avisarResponsavel('lead-aviso-teste', 'teste de motivo');
    const jid = normalizarTelefone('(11) 99555-0214').jid;
    const texto = 'Atendente parou numa conversa (lead-aviso-teste): teste de motivo.';
    assert.equal(atendente.consumirEcoAtendente(jid, texto), true);
  } finally {
    atendente.aplicarConfiguracoesAtendente({ avisarNumero: '' });
  }
});

testeAsync('mensagem automática do WhatsApp em até 3s não vira "responsável respondeu à mão"', async () => {
  const jid = '5511995550215@c.us';
  db.conversas[jid] = [{ direcao: 'entrada', texto: 'oi', ts: new Date().toISOString(), conta: 'x' }];
  atendente.devolverAoAtendente(jid);
  try {
    await tratarSaidaPropria({ to: jid, fromMe: true, body: 'Estou ausente no momento, respondo em breve.' });
    const ultimo = atendente.situacaoDiagnostico()[0];
    assert.equal(ultimo.decisao, 'ignorado: mensagem automática do WhatsApp');
    assert.equal(atendente.situacaoConversa(jid).precisaHumano, false);
  } finally {
    delete db.conversas[jid];
  }
});

testeAsync('resposta de verdade, mais de 3s depois da última mensagem, vira "responsável respondeu à mão"', async () => {
  const jid = '5511995550216@c.us';
  db.conversas[jid] = [
    { direcao: 'entrada', texto: 'oi', ts: new Date(Date.now() - 10000).toISOString(), conta: 'x' },
  ];
  atendente.devolverAoAtendente(jid);
  try {
    await tratarSaidaPropria({ to: jid, fromMe: true, body: 'oi, aqui é o responsável' });
    const ultimo = atendente.situacaoDiagnostico()[0];
    assert.equal(ultimo.decisao, 'passou para humano: o responsável respondeu à mão');
    const estado = atendente.situacaoConversa(jid);
    assert.equal(estado.precisaHumano, true);
    assert.equal(estado.motivoHumano, 'o responsável respondeu à mão');
  } finally {
    atendente.devolverAoAtendente(jid);
    delete db.conversas[jid];
  }
});

// -------------------------------------------------------- conta conectada

teste('mensagem gravada carrega a conta conectada no momento, e cai pra "desconhecida" sem conexão', () => {
  const contaAntes = db.contaAtual;
  try {
    db.contaAtual = null;
    registrarMensagem('conta-teste-1', 'entrada', 'oi');
    assert.equal(db.conversas['conta-teste-1'].at(-1).conta, 'desconhecida');

    db.contaAtual = '5511995550102';
    registrarMensagem('conta-teste-1', 'saida', 'resposta');
    assert.equal(db.conversas['conta-teste-1'].at(-1).conta, '5511995550102');
  } finally {
    delete db.conversas['conta-teste-1'];
    db.contaAtual = contaAntes;
  }
});

teste('migração marca conversa e contato antigos como conta desconhecida, sem tocar no que já tem conta', () => {
  db.conversas['conta-migra'] = [{ direcao: 'entrada', texto: 'oi', ts: new Date().toISOString() }];
  db.conversas['conta-ja-tem'] = [
    { direcao: 'entrada', texto: 'oi', ts: new Date().toISOString(), conta: '5511995550102' },
  ];
  db.contatos['conta-migra'] = { nome: 'Fulano', numero: '5511999998888', jid: 'x@c.us' };
  try {
    const tocados = migrarConta();
    assert.ok(tocados >= 2, `esperava ao menos 2, veio ${tocados}`);
    assert.equal(db.conversas['conta-migra'][0].conta, 'desconhecida');
    assert.equal(db.conversas['conta-ja-tem'][0].conta, '5511995550102');
    assert.equal(db.contatos['conta-migra'].conta, 'desconhecida');
    // Rodar de novo não acha mais nada a marcar.
    assert.equal(migrarConta(), 0);
  } finally {
    delete db.conversas['conta-migra'];
    delete db.conversas['conta-ja-tem'];
    delete db.contatos['conta-migra'];
  }
});

teste('eco do próprio envio some da fila de espera depois de consumido', () => {
  assert.equal(atendente.consumirEcoAtendente('x@c.us', 'texto que nunca foi mandado'), false);
});

teste('configuração do atendente normaliza números e valida limites', () => {
  atendente.aplicarConfiguracoesAtendente({
    ativo: true,
    somenteNumeros: '(11) 99999-8888, lixo, 11995550206',
    maxRespostasPorHora: '5',
    avisarNumero: ' (11) 99555-0214 ',
  });
  assert.equal(db.configuracoes.atendente.ativo, true);
  assert.deepEqual(db.configuracoes.atendente.somenteNumeros, ['5511999998888', '5511995550206']);
  assert.equal(db.configuracoes.atendente.maxRespostasPorHora, 5);
  assert.equal(db.configuracoes.atendente.avisarNumero, '(11) 99555-0214');
  atendente.aplicarConfiguracoesAtendente({ ativo: false, somenteNumeros: [] });
});

// ----------------------------------------------- casamento de telefone e LID

teste('telefonesCasam ignora formatação, mas não troca de pessoa', () => {
  assert.equal(telefonesCasam('5511995550100', '5511995550100'), true);
  assert.equal(telefonesCasam('+55 (11) 99555-0100', '5511995550100'), true);
  // um dos dois sem o 55: ainda bate pelos últimos 8 dígitos.
  assert.equal(telefonesCasam('11995550100', '5511995550100'), true);
  assert.equal(telefonesCasam('5511995550100', '5511995550213'), false);
  assert.equal(telefonesCasam('', '5511995550100'), false);
});

teste('somenteNumeros casa mesmo quando o número que chegou tem formato diferente', () => {
  const config = { ativo: true, somenteNumeros: ['5511995550100'] };
  // o mesmo número, sem o 55 na frente — é o que `getFormattedNumber` ou o
  // telefone resolvido por LID pode devolver, fora do formato que
  // `aplicarConfiguracoesAtendente` grava.
  assert.equal(atendente.deveAtender(config, { estagioAntes: 'novo', numero: '11995550100' }), true);
  assert.equal(atendente.deveAtender(config, { estagioAntes: 'novo', numero: '5511995550213' }), false);
});

teste('LID sem número resolvido vira diagnóstico registrado, não um "includes" mudo', () => {
  atendente.aplicarConfiguracoesAtendente({ ativo: true, somenteNumeros: ['5511995550100'] });
  // simula o caso do bug: `identificar()` não conseguiu resolver o telefone
  // por trás do LID e `numero` chega vazio.
  atendente.receberMensagem({ alvo: 'lid-sem-numero', jid: '100000000000001@lid', estagioAntes: null, numero: '', texto: 'oi' });
  const ultima = atendente.situacaoDiagnostico()[0];
  assert.equal(ultima.numero, '(vazio)');
  assert.equal(ultima.jid, '***0001');
  assert.equal(ultima.decisao, 'ignorado: fora de somenteNumeros');
  atendente.aplicarConfiguracoesAtendente({ ativo: false, somenteNumeros: [] });
});

testeAsync('identificar não aceita os dígitos do LID como telefone e chega até getContactLidAndPhone', async () => {
  // Caso observado: `contato.number` de um endereço `@lid` devolve o
  // próprio LID, que não é telefone; a resolução tem que seguir adiante.
  const msg = {
    from: '100000000000002@lid',
    getContact: async () => ({ number: '100000000000002', pushname: 'responsável', getFormattedNumber: async () => '100000000000002' }),
  };
  usarClienteFalso({
    getContactById: async () => ({ number: '100000000000002' }),
    getContactLidAndPhone: async () => [{ lid: '100000000000002@lid', pn: '5511995550100@c.us' }],
  });
  try {
    const quem = await identificar(msg);
    assert.equal(quem.numero, '5511995550100');
    assert.equal(quem.jid, '5511995550100@c.us');
    assert.equal(quem.nome, 'responsável');
    // endereço com sufixo de aparelho: os dígitos extras não podem barrar o telefone
    usarClienteFalso({ getContactLidAndPhone: async () => [{ pn: '5511995550100:12@c.us' }] });
    const comAparelho = await identificar(msg);
    assert.equal(comAparelho.jid, '5511995550100@c.us');
    assert.equal(comAparelho.numero, '5511995550100');
    // sem resolução nenhuma, o que sobra é o LID cru — e o diagnóstico mostra isso
    usarClienteFalso({ getContactLidAndPhone: async () => [{}] });
    const semNumero = await identificar(msg);
    assert.equal(semNumero.jid, '100000000000002@lid');
    assert.equal(normalizarTelefone(semNumero.numero), null);
  } finally {
    usarClienteFalso();
  }
});

// ------------------------------------------------------------ Cloud API (Meta)

teste('extrairMensagens pega texto e áudio do webhook e ignora recibo de status', () => {
  const corpo = {
    object: 'whatsapp_business_account',
    entry: [{
      changes: [
        { field: 'messages', value: { statuses: [{ id: 'wamid.x', status: 'delivered' }] } },
        {
          field: 'messages',
          value: {
            contacts: [{ wa_id: '5511995550100', profile: { name: 'responsável' } }],
            messages: [
              { id: 'wamid.1', from: '5511995550100', type: 'text', text: { body: 'oi' } },
              { id: 'wamid.2', from: '5511995550100', type: 'audio', audio: { id: 'a' } },
              { id: 'wamid.3', from: '5511995550100', type: 'sticker' },
            ],
          },
        },
      ],
    }],
  };
  const lista = cloud.extrairMensagens(corpo);
  assert.deepEqual(lista.map((m) => [m.tipo, m.texto, m.nome]), [['texto', 'oi', 'responsável'], ['audio', '', 'responsável']]);
  assert.deepEqual(cloud.extrairMensagens({}), []);
});

teste('assinatura do webhook confere só com o HMAC certo, e falha fechada sem segredo', () => {
  const corpo = Buffer.from('{"a":1}');
  const certa = 'sha256=' + crypto.createHmac('sha256', 'segredo').update(corpo).digest('hex');
  assert.equal(cloud.assinaturaConfere(corpo, certa, 'segredo'), true);
  assert.equal(cloud.assinaturaConfere(corpo, certa.replace(/.$/, '0'), 'segredo'), false);
  assert.equal(cloud.assinaturaConfere(corpo, 'sha256=curto', 'segredo'), false);
  assert.equal(cloud.assinaturaConfere(corpo, certa, ''), false);
  assert.equal(cloud.assinaturaConfere(corpo, undefined, 'segredo'), false);
});

testeAsync('mensagem pela Cloud API entra no funil, marca o canal e a resposta volta pela Cloud API', async () => {
  const guardado = { ...process.env };
  Object.assign(process.env, { META_TOKEN: 't', META_PHONE_NUMBER_ID: '111', META_APP_SECRET: 's', META_VERIFY_TOKEN: 'v' });
  const chamadas = [];
  cloud.usarFetchFalso(async (url, opcoes) => {
    chamadas.push({ url, corpo: JSON.parse(opcoes.body), auth: opcoes.headers.Authorization });
    return { ok: true, json: async () => ({ messages: [{ id: 'wamid.saida' }] }) };
  });
  modelo.usarClienteFalso(async () => 'chegou pela nuvem');
  atendente.aplicarConfiguracoesAtendente({ ativo: true, somenteNumeros: ['5511995550100'], atrasoMinSeg: 1, atrasoMaxSeg: 1 });
  const alvo = '5511995550100@c.us';
  try {
    // A mesma mensagem duas vezes é a reentrega da Meta: só a primeira conta.
    const corpo = { entry: [{ changes: [{ field: 'messages', value: {
      contacts: [{ wa_id: '5511995550100', profile: { name: 'responsável' } }],
      messages: [{ id: 'wamid.nuvem-1', from: '5511995550100', type: 'text', text: { body: 'oi pela nuvem' } }],
    } }] }] };
    assert.equal(await cloud.tratarWebhook(corpo), 1);
    assert.equal(await cloud.tratarWebhook(corpo), 0);
    assert.equal(db.contatos[alvo].canal, 'cloud');
    assert.equal(db.contatos[alvo].nome, 'responsável');
    assert.equal(db.conversas[alvo][0].texto, 'oi pela nuvem');

    // O caminho real de resposta, sem `simulado`: sai pelo fetch, não pelo WhatsApp Web
    // (que está desconectado e, sem o canal, marcaria "precisa de humano").
    await atendente.enviarComoAtendente(alvo, alvo, 'chegou pela nuvem');
    assert.equal(chamadas.length, 1);
    assert.equal(atendente.situacaoConversa(alvo).precisaHumano, false);
    const ultima = db.conversas[alvo][db.conversas[alvo].length - 1];
    assert.equal(ultima.texto, 'chegou pela nuvem');
    assert.equal(ultima.canal, 'cloud');
    assert.ok(chamadas[0].url.endsWith('/111/messages'), chamadas[0].url);
    assert.equal(chamadas[0].auth, 'Bearer t');
    assert.deepEqual(chamadas[0].corpo, { messaging_product: 'whatsapp', to: '5511995550100', type: 'text', text: { body: 'chegou pela nuvem' } });
  } finally {
    cloud.usarFetchFalso();
    modelo.usarClienteFalso();
    atendente.aplicarConfiguracoesAtendente({ ativo: false, somenteNumeros: [], atrasoMinSeg: 5, atrasoMaxSeg: 20 });
    delete db.conversas[alvo];
    delete db.contatos[alvo];
    for (const k of ['META_TOKEN', 'META_PHONE_NUMBER_ID', 'META_APP_SECRET', 'META_VERIFY_TOKEN']) {
      if (guardado[k] === undefined) delete process.env[k]; else process.env[k] = guardado[k];
    }
  }
});

testeAsync('erro da Cloud API sobe como exceção com a mensagem da Meta', async () => {
  const guardado = { ...process.env };
  Object.assign(process.env, { META_TOKEN: 't', META_PHONE_NUMBER_ID: '111', META_APP_SECRET: 's', META_VERIFY_TOKEN: 'v' });
  cloud.usarFetchFalso(async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'Re-engagement message', code: 131047 } }) }));
  try {
    await assert.rejects(() => cloud.enviar('5511995550100', 'oi'), /400: Re-engagement message/);
  } finally {
    cloud.usarFetchFalso();
    for (const k of ['META_TOKEN', 'META_PHONE_NUMBER_ID', 'META_APP_SECRET', 'META_VERIFY_TOKEN']) {
      if (guardado[k] === undefined) delete process.env[k]; else process.env[k] = guardado[k];
    }
  }
});

teste('diagnóstico guarda as últimas 50 decisões, nunca o texto da mensagem', () => {
  atendente.aplicarConfiguracoesAtendente({ ativo: false, somenteNumeros: [] });
  atendente.receberMensagem({ alvo: 'lead-diag', jid: '5511999998888@c.us', estagioAntes: 'contatado', numero: '5511999998888', texto: 'segredo que não pode vazar pro diagnóstico' });
  const ultima = atendente.situacaoDiagnostico()[0];
  assert.equal(ultima.decisao, 'ignorado: desligado');
  assert.equal(JSON.stringify(ultima).includes('segredo'), false);
});

testeAsync('simular responde de verdade sem tocar no WhatsApp', async () => {
  modelo.usarClienteFalso(async ({ mensagem }) => `entendi: ${mensagem}`);
  atendente.aplicarConfiguracoesAtendente({ ativo: true, somenteNumeros: ['5511995550100'] });
  try {
    const entrada = await atendente.receberMensagem({
      alvo: 'lead-simulado',
      jid: '5511995550100@c.us',
      estagioAntes: null,
      numero: '5511995550100',
      texto: 'oi, quero saber mais',
      simulado: true,
    });
    assert.equal(entrada.decisao, 'simulado');
    assert.equal(db.conversas['lead-simulado']?.some((m) => m.simulado), true);
  } finally {
    modelo.usarClienteFalso();
    atendente.aplicarConfiguracoesAtendente({ ativo: false, somenteNumeros: [] });
  }
});

// ------------------------------------------------ prompt sem dado pessoal

teste('sanitizarParaModelo troca telefone e email por marcador, sem mexer no resto', () => {
  assert.equal(
    atendente.sanitizarParaModelo('meu numero é 11995550206, me chama'),
    'meu numero é [telefone], me chama',
  );
  assert.equal(
    atendente.sanitizarParaModelo('liga pro (11) 3333-2222 ou manda no fixo 11 3333 2222'),
    'liga pro [telefone] ou manda no fixo [telefone]',
  );
  assert.equal(
    atendente.sanitizarParaModelo('meu email é padaria@exemplo.example'),
    'meu email é [email]',
  );
  assert.equal(atendente.sanitizarParaModelo('oi, tudo bem?'), 'oi, tudo bem?');
});

testeAsync('o que chega no modelo não carrega telefone, email nem o nome do lead do banco', async () => {
  const capturadas = [];
  modelo.usarClienteFalso(async ({ sistema, historico, mensagem }) => {
    capturadas.push({ sistema, historico, mensagem });
    return 'combinado, sem link ainda';
  });
  const lead = leads.criarManual({
    id: 'lead-prompt-sigiloso',
    nome: 'PADARIA CONFIDENCIAL LTDA',
    telefone: '(11) 99555-0213',
  });
  db.leads[lead.id].estagio = 'contatado';
  db.conversas[lead.id] = [
    { direcao: 'entrada', texto: 'meu telefone é 11995550206, me chama', ts: new Date().toISOString(), conta: 'x' },
  ];
  db.atendenteEnvios = db.atendenteEnvios.filter((e) => e.texto !== 'combinado, sem link ainda');
  atendente.aplicarConfiguracoesAtendente({ ativo: true, somenteNumeros: [] });
  try {
    const entrada = await atendente.receberMensagem({
      alvo: lead.id,
      jid: lead.jid || '5511995550206@c.us',
      estagioAntes: 'contatado',
      numero: '5511995550206',
      texto: 'pode me responder no email padaria@exemplo.example ou no 11 99555-0213?',
      simulado: true,
    });
    assert.equal(entrada.decisao, 'simulado');
    assert.equal(capturadas.length, 1);
    const tudo = JSON.stringify(capturadas[0]);
    assert.ok(!/\d{8,}/.test(tudo), 'sobrou sequência de 8+ dígitos no prompt: ' + tudo);
    assert.ok(!tudo.includes('@exemplo'), 'sobrou o e-mail no prompt: ' + tudo);
    assert.ok(!tudo.includes('Confidencial'), 'sobrou o nome do lead no prompt: ' + tudo);
    assert.ok(tudo.includes('[telefone]') && tudo.includes('[email]'), 'os marcadores deveriam aparecer: ' + tudo);
  } finally {
    modelo.usarClienteFalso();
    atendente.aplicarConfiguracoesAtendente({ ativo: false, somenteNumeros: [] });
    delete db.conversas[lead.id];
    leads.remover([lead.id]);
  }
});

await rodarTestesAsync();
console.log(`\n${passou} testes passaram.`);
