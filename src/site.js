// Confere se o site declarado no Google está realmente no ar.
//
// Existe porque o critério mais pesado da pontuação — 50 dos 100 pontos — era
// decidido só pelo domínio. Escritório com site quebrado caía para frio e
// desaparecia dos filtros, quando na verdade é o melhor lead que existe: já
// pagou por um site uma vez e está sendo mal servido.
//
// Nada aqui passa pela API do Google, então conferir não gasta cota.

export const SITE_OK = 'ok';
export const SITE_QUEBRADO = 'quebrado';
export const SITE_INCERTO = 'incerto';

const NAVEGADOR =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0 Safari/537.36';

// Conferência avulsa pode esperar; a que roda dentro da busca não, porque o
// responsável está olhando a tela. Por isso a espera é parâmetro.
export const ESPERA_AVULSA = 10000;
export const ESPERA_NA_BUSCA = 6000;

// Páginas que respondem 200 e mesmo assim estão mortas: erro do servidor
// servido como página, hospedagem vazia, domínio estacionado à venda. É o caso
// do Silva e Souza, cuja raiz devolve 200 com o título "404 - PAGE NOT
// FOUND" — sem isto aqui, ele passaria por site funcionando.
const MORTA = [
  /\b404\b/,
  /\b403\b/,
  /page not found/,
  /p[áa]gina n[ãa]o encontrada/,
  /not found/,
  /forbidden/,
  /account suspended/,
  /conta suspensa/,
  /bandwidth (limit )?exceeded/,
  /under construction/,
  /em constru[çc][ãa]o/,
  /coming soon/,
  /em breve/,
  /site n[ãa]o publicado/,
  /default web ?page/,
  /apache2? (ubuntu |debian )?default/,
  /welcome to nginx/,
  /index of \//,
  /dom[íi]nio (est[áa] )?[àa] venda/,
  /(this )?domain (is )?for sale/,
  /buy this domain/,
  /parked (free )?(at|by|domain)/,
];

/** Só o título e o começo do texto visível. O corpo inteiro dá falso positivo. */
export function resumirPagina(html) {
  const titulo = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '';
  const texto = String(html)
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { titulo: titulo.replace(/\s+/g, ' ').trim(), texto: texto.slice(0, 400) };
}

/**
 * Diz se uma resposta 200 é página viva ou lápide.
 *
 * Função pura, e é de propósito: é a parte que erra, então é a parte que
 * precisa de teste. Olha só o título e as primeiras 400 letras do texto —
 * procurar "404" no corpo inteiro condenaria qualquer site que tenha um FAQ.
 */
export function paginaMorta({ titulo = '', texto = '', urlFinal = '' } = {}) {
  const alvo = `${titulo} ${texto}`.toLowerCase();
  const motivo = MORTA.find((padrao) => padrao.test(alvo));
  if (motivo) return `a página responde, mas se declara ${titulo.trim() || 'inexistente'}`;

  // Raiz que termina caindo numa página de erro: o servidor devolveu 200, mas
  // o endereço final entrega o que aconteceu.
  if (/\/(404|403|erro|error)(\.\w+)?\/?$/i.test(urlFinal)) {
    return `o endereço termina em ${urlFinal.split('/').pop()}`;
  }
  return '';
}

/**
 * Confere uma URL e devolve um dos três veredictos.
 *
 * Os três existem porque errar para o lado otimista e errar para o pessimista
 * têm o mesmo tamanho. Firewall e proteção contra robô derrubam o pedido de
 * sites perfeitamente vivos; se isso virasse "quebrado", o lead subiria para
 * quente sendo frio — o mesmo estrago de hoje, na direção contrária. Timeout e
 * bloqueio saem como `incerto`, que não mexe na pontuação e fica visível.
 */
export async function conferirSite(url, espera = ESPERA_AVULSA) {
  const alvo = String(url || '').trim();
  if (!alvo) return { status: SITE_INCERTO, detalhe: 'sem endereço para conferir' };

  let endereco;
  try {
    endereco = new URL(/^https?:\/\//i.test(alvo) ? alvo : `https://${alvo}`);
  } catch {
    return { status: SITE_QUEBRADO, detalhe: 'endereço inválido' };
  }

  try {
    const resposta = await fetch(endereco.href, {
      redirect: 'follow',
      headers: { 'User-Agent': NAVEGADOR, 'Accept-Language': 'pt-BR,pt;q=0.9' },
      signal: AbortSignal.timeout(espera),
    });

    if (resposta.status >= 400) {
      await resposta.body?.cancel().catch(() => {});
      // 401, 403 e 429 são porta fechada para robô, não site morto.
      const barrado = [401, 403, 429].includes(resposta.status);
      return {
        status: barrado ? SITE_INCERTO : SITE_QUEBRADO,
        http: resposta.status,
        urlFinal: resposta.url,
        detalhe: barrado
          ? `respondeu ${resposta.status}, pode ser bloqueio a robô`
          : `respondeu ${resposta.status}`,
      };
    }

    const html = await resposta.text();
    const morta = paginaMorta({ ...resumirPagina(html), urlFinal: resposta.url });
    return {
      status: morta ? SITE_QUEBRADO : SITE_OK,
      http: resposta.status,
      urlFinal: resposta.url,
      detalhe: morta || 'no ar',
    };
  } catch (erro) {
    const codigo = erro?.cause?.code || '';
    // Domínio que não resolve e porta fechada são veredicto: não existe site.
    if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(codigo)) {
      return { status: SITE_QUEBRADO, detalhe: `domínio não responde (${codigo})` };
    }
    // Certificado vencido ou inválido: o visitante vê tela vermelha e volta.
    if (/CERT|SSL|ERR_TLS/i.test(codigo)) {
      return { status: SITE_QUEBRADO, detalhe: `certificado inválido (${codigo})` };
    }
    if (erro?.name === 'TimeoutError' || codigo === 'UND_ERR_CONNECT_TIMEOUT') {
      return { status: SITE_INCERTO, detalhe: 'demorou demais para responder' };
    }
    return { status: SITE_INCERTO, detalhe: `não deu para conferir: ${erro.message}` };
  }
}

/**
 * Confere vários, cinco por vez.
 *
 * O limite não é performance: é não abrir cinquenta conexões simultâneas para
 * a internet a partir da máquina do responsável, que é o tipo de comportamento que
 * provedor trata como varredura.
 */
export async function conferirVarios(urls, aoTerminar, { simultaneos = 5, espera } = {}) {
  const fila = [...urls];
  const trabalhador = async () => {
    for (let alvo = fila.shift(); alvo !== undefined; alvo = fila.shift()) {
      // eslint-disable-next-line no-await-in-loop
      await aoTerminar(alvo, await conferirSite(alvo.url, espera));
    }
  };
  await Promise.all(Array.from({ length: Math.min(simultaneos, fila.length) }, trabalhador));
}
