// Cliente do Google Places API (New).
//
// A chave nunca chega ao navegador: o front pede ao servidor local, o servidor
// chama o Google. É por isso que existe servidor mesmo na parte de busca.

const BASE = 'https://places.googleapis.com/v1/places:searchText';

const CAMPOS = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.shortFormattedAddress',
  'places.addressComponents',
  'places.nationalPhoneNumber',
  'places.internationalPhoneNumber',
  'places.websiteUri',
  'places.rating',
  'places.userRatingCount',
  'places.googleMapsUri',
  'places.primaryTypeDisplayName',
  'places.location',
  'places.businessStatus',
  'nextPageToken',
].join(',');

function componente(place, tipos) {
  const achado = (place.addressComponents || []).find((c) =>
    (c.types || []).some((t) => tipos.includes(t)),
  );
  return achado?.longText || '';
}

/** Converte o formato do Google no formato de lead usado aqui. */
function paraLead(place) {
  return {
    id: place.id,
    nome: place.displayName?.text || '(sem nome)',
    endereco: place.shortFormattedAddress || place.formattedAddress || '',
    cidade: componente(place, ['administrative_area_level_2', 'locality']),
    bairro: componente(place, ['sublocality_level_1', 'sublocality', 'neighborhood']),
    uf: componente(place, ['administrative_area_level_1']),
    telefone: place.nationalPhoneNumber || place.internationalPhoneNumber || '',
    site: place.websiteUri || '',
    nota: place.rating || 0,
    avaliacoes: place.userRatingCount || 0,
    mapsUrl: place.googleMapsUri || '',
    categoria: place.primaryTypeDisplayName?.text || '',
    lat: place.location?.latitude ?? null,
    lng: place.location?.longitude ?? null,
    situacao: place.businessStatus || 'OPERATIONAL',
  };
}

/**
 * Converte centro e raio no retângulo que o Text Search exige.
 *
 * O retângulo circunscreve o círculo, então a área é ~27% maior que o raio
 * pedido — resultado no canto pode cair um pouco fora. É o preço de o Google
 * não aceitar círculo como restrição, e ainda assim é infinitamente melhor que
 * o viés anterior, que não restringia nada.
 */
export function retanguloDoRaio(lat, lng, raioMetros) {
  const grauLat = raioMetros / 111320;
  // Meridianos se aproximam conforme sobe a latitude; sem o cosseno o
  // retângulo fica estreito demais perto dos polos e largo demais no equador.
  const grauLng = raioMetros / (111320 * Math.cos((lat * Math.PI) / 180));
  return {
    low: { latitude: lat - grauLat, longitude: lng - grauLng },
    high: { latitude: lat + grauLat, longitude: lng + grauLng },
  };
}

/**
 * Busca empresas no Google Places.
 *
 * Cada página é uma requisição faturada e traz no máximo 20 resultados. A API
 * não devolve mais que 3 páginas por consulta, então 60 é o teto real por
 * categoria — pedir mais que isso exige fatiar a área em sub-regiões, o que
 * ainda não existe aqui.
 *
 * Devolve também quantas requisições foram gastas, para o contador de cota.
 */
export async function buscar({
  chave,
  termo,
  cidade = '',
  bairro = '',
  lat = null,
  lng = null,
  raio = 5000,
  maximo = 40,
}) {
  if (!chave) throw new Error('Chave do Google Places não configurada.');
  if (!termo?.trim()) throw new Error('Informe a categoria ou o que procurar.');

  // Ponto no mapa manda sozinho. Deixar a cidade no texto junto com o ponto era
  // o defeito: no Text Search o texto vence, então marcar outra cidade no mapa com
  // "Cidade Exemplo" escrito no campo continuava devolvendo Cidade Exemplo.
  const porMapa = lat != null && lng != null;
  const consulta = porMapa ? termo : [termo, bairro, cidade].filter(Boolean).join(', ');
  const paginas = Math.min(3, Math.max(1, Math.ceil(maximo / 20)));
  const resultados = [];
  let requisicoes = 0;
  let pageToken;

  for (let i = 0; i < paginas; i += 1) {
    const corpo = {
      textQuery: consulta,
      languageCode: 'pt-BR',
      regionCode: 'BR',
      pageSize: 20,
    };
    if (pageToken) corpo.pageToken = pageToken;
    if (porMapa) {
      // `locationRestriction` corta de verdade; `locationBias` era só uma
      // preferência que o texto atropelava. O Text Search do Google aceita
      // restrição apenas como retângulo, nunca como círculo — por isso a
      // conversão abaixo.
      corpo.locationRestriction = { rectangle: retanguloDoRaio(lat, lng, raio) };
    }

    const resposta = await fetch(BASE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': chave,
        'X-Goog-FieldMask': CAMPOS,
      },
      body: JSON.stringify(corpo),
    });
    requisicoes += 1;

    if (!resposta.ok) {
      const detalhe = await resposta.text();
      throw new Error(`Google Places respondeu ${resposta.status}: ${detalhe.slice(0, 400)}`);
    }

    const dados = await resposta.json();
    for (const place of dados.places || []) resultados.push(paraLead(place));

    pageToken = dados.nextPageToken;
    if (!pageToken || resultados.length >= maximo) break;
  }

  return { consulta, resultados: resultados.slice(0, maximo), requisicoes };
}

// ------------------------------------------------------------ link do Maps

// Domínios que o Google usa para ficha de estabelecimento. Qualquer outro é
// recusado antes de gastar requisição: link de concorrente de mapa, de rede
// social ou encurtador de terceiro não tem ficha para trazer.
// O domínio casa inteiro e o sufixo é limitado ao formato de TLD: sem isso,
// `google.com.evil.net` passaria pelo `google.` e o campo viraria porta de
// entrada para o servidor abrir link de terceiro.
const DOMINIOS = /(^|\.)(google\.[a-z]{2,3}(\.[a-z]{2,3})?|goo\.gl)$/i;

// Encurtadores do Google. Não carregam nada além do código: só depois de
// seguir o redirecionamento é que existe nome, coordenada ou identificador.
const CURTOS = /(^|\.)(goo\.gl)$/i;

const NAVEGADOR =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0 Safari/537.36';

/**
 * Lê um link do Google Maps e diz o que dá para fazer com ele.
 *
 * Devolve `{ tipo: 'curto' }` quando o link ainda precisa ser aberto,
 * `{ tipo: 'placeId' }` quando carrega o identificador da ficha — o caminho
 * exato, sem chance de trazer o vizinho — e `{ tipo: 'nome' }` quando só dá
 * para procurar pelo nome dentro das coordenadas do próprio link. Devolve
 * `null` quando não é link do Maps.
 *
 * Função pura: não fala com o Google, e é por isso que dá para testar.
 */
export function interpretarLinkMaps(link) {
  const bruto = String(link || '').trim();
  if (!bruto) return null;

  let url;
  try {
    url = new URL(bruto);
  } catch {
    return null;
  }
  if (!DOMINIOS.test(url.hostname)) return null;
  if (CURTOS.test(url.hostname)) return { tipo: 'curto', href: url.href };

  // O identificador da ficha aparece com três nomes diferentes conforme a tela
  // que gerou o link, e ainda colado dentro do `q=`.
  const placeId =
    url.searchParams.get('place_id') ||
    url.searchParams.get('query_place_id') ||
    (/place_id:([A-Za-z0-9_-]+)/.exec(url.href) || [])[1] ||
    '';
  if (placeId) return { tipo: 'placeId', placeId };

  // `!3d!4d` é a coordenada do estabelecimento; o `@` é só onde a câmera do
  // mapa estava. Quando existem os dois, o primeiro é o certo.
  const exato = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(url.href);
  const camera = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(url.href);
  const coords = exato || camera;
  const lat = coords ? Number(coords[1]) : null;
  const lng = coords ? Number(coords[2]) : null;

  const noCaminho = /\/(?:place|search)\/([^/@?]+)/.exec(url.pathname);
  const nome = decodeURIComponent(
    noCaminho?.[1] || url.searchParams.get('q') || url.searchParams.get('query') || '',
  )
    .replace(/\+/g, ' ')
    .trim();

  if (!nome) return null;
  return { tipo: 'nome', nome, lat, lng };
}

/**
 * Abre o link curto só até saber para onde ele aponta.
 *
 * `redirect: 'manual'` em vez de deixar o fetch seguir sozinho porque o que
 * interessa é o cabeçalho `location`, não a página — e a página do Maps é
 * pesada e às vezes vem como tela de consentimento, que não tem os dados.
 */
async function seguirRedirecionamento(href, saltos = 5) {
  let atual = href;
  for (let i = 0; i < saltos; i += 1) {
    const resposta = await fetch(atual, {
      redirect: 'manual',
      headers: { 'User-Agent': NAVEGADOR, 'Accept-Language': 'pt-BR' },
    });
    // Sem cancelar, o corpo que não vamos ler segura o socket aberto.
    await resposta.body?.cancel().catch(() => {});
    const destino = resposta.headers.get('location');
    if (!destino) return atual;
    atual = new URL(destino, atual).href;
  }
  return atual;
}

// Mesmos campos da busca, sem o prefixo que só existe em resposta de lista.
// Derivado em vez de repetido: campo novo na busca entra aqui sozinho.
const CAMPOS_FICHA = CAMPOS.split(',')
  .filter((c) => c.startsWith('places.'))
  .map((c) => c.slice('places.'.length))
  .join(',');

/** Ficha completa a partir do identificador. Uma requisição, sem ambiguidade. */
async function ficha(chave, placeId) {
  const resposta = await fetch(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=pt-BR&regionCode=BR`,
    { headers: { 'X-Goog-Api-Key': chave, 'X-Goog-FieldMask': CAMPOS_FICHA } },
  );
  if (!resposta.ok) {
    const detalhe = await resposta.text();
    throw new Error(`Google Places respondeu ${resposta.status}: ${detalhe.slice(0, 400)}`);
  }
  return resposta.json();
}

/**
 * Um lead só, a partir do link da ficha no Google Maps.
 *
 * Devolve o mesmo formato que a busca por categoria devolve — é de propósito:
 * o lead que entra por aqui tem os mesmos campos, e por consequência o mesmo
 * score, de quem entrou pelo garimpo.
 *
 * Custa uma requisição faturada, igual a uma página de busca.
 */
export async function buscarPorLink({ chave, link }) {
  if (!chave) throw new Error('Chave do Google Places não configurada.');

  let alvo = interpretarLinkMaps(link);
  if (!alvo) {
    throw new Error(
      'Isso não parece um link do Google Maps. Abra a ficha da empresa no Maps, ' +
        'use Compartilhar e cole o endereço que ele der.',
    );
  }

  if (alvo.tipo === 'curto') {
    const cheio = await seguirRedirecionamento(alvo.href);
    alvo = interpretarLinkMaps(cheio);
    if (!alvo || alvo.tipo === 'curto') {
      throw new Error('O link curto não levou a nenhuma ficha. Cole o endereço longo do Maps.');
    }
  }

  if (alvo.tipo === 'placeId') {
    return { lead: paraLead(await ficha(chave, alvo.placeId)), requisicoes: 1, via: 'ficha exata' };
  }

  // Sem identificador, sobra procurar o nome do link dentro do quarteirão dele.
  // É a mesma busca da tela de garimpo, só que com a caixa fechada em 200 m.
  const { resultados, requisicoes } = await buscar({
    chave,
    termo: alvo.nome,
    lat: alvo.lat,
    lng: alvo.lng,
    raio: 200,
    maximo: 20,
  });
  if (!resultados.length) {
    throw new Error(
      `Não achei "${alvo.nome}" na posição do link. Confira o link ou cadastre na mão.`,
    );
  }
  return {
    lead: resultados[0],
    requisicoes,
    via:
      alvo.lat == null
        ? `busca por "${alvo.nome}", sem coordenada no link — confira se é essa mesmo`
        : `busca por "${alvo.nome}" no endereço do link`,
  };
}

/**
 * Confere se a chave funciona, gastando uma requisição só.
 *
 * O erro do Google é devolvido inteiro de propósito: "PERMISSION_DENIED" e
 * "API not enabled" pedem ações diferentes, e adivinhar qual é atrapalha.
 */
export async function testarChave(chave) {
  if (!chave) return { ok: false, erro: 'Nenhuma chave configurada.' };
  try {
    const resposta = await fetch(BASE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': chave,
        'X-Goog-FieldMask': 'places.id',
      },
      body: JSON.stringify({
        textQuery: 'padaria em São Paulo, SP',
        languageCode: 'pt-BR',
        regionCode: 'BR',
        pageSize: 1,
      }),
    });

    if (resposta.ok) {
      const dados = await resposta.json();
      return {
        ok: true,
        mensagem: `Chave válida. O Google respondeu com ${(dados.places || []).length} resultado de teste.`,
      };
    }

    const detalhe = await resposta.text();
    // A ordem importa: "chave inválida" e "chave restrita" produzem o mesmo
    // HTTP 400, e mandar o responsável mexer em restrição quando o problema é a
    // chave errada faz ele perder a tarde no console do Google.
    let dica = '';
    if (/SERVICE_DISABLED|has not been used|not enabled/i.test(detalhe)) {
      dica = ' A Places API (New) não está ativa no projeto. Ative em console.cloud.google.com, em APIs e Serviços, Biblioteca.';
    } else if (/API_KEY_INVALID|expired|not valid/i.test(detalhe)) {
      dica = ' A chave não existe ou foi apagada. Copie de novo em APIs e Serviços, Credenciais.';
    } else if (/API_KEY_HTTP_REFERRER|referer|API_KEY_IP|IP address|API_KEY_SERVICE|restriction/i.test(detalhe)) {
      dica = ' A chave existe mas tem restrição que bloqueia esta chamada. Em Credenciais, deixe sem restrição de aplicativo ou libere a Places API (New).';
    } else if (/BILLING|billing/i.test(detalhe)) {
      dica = ' O faturamento do projeto não está ativo. Sem ele a Places API recusa até dentro da cota gratuita.';
    } else if (resposta.status === 403) {
      dica = ' Verifique se o faturamento do projeto está ativo e se a chave tem acesso à Places API (New).';
    }
    return { ok: false, erro: `HTTP ${resposta.status}.${dica}`, detalhe: detalhe.slice(0, 500) };
  } catch (erro) {
    return { ok: false, erro: `Não consegui falar com o Google: ${erro.message}` };
  }
}
