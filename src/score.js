// Pontuação de lead por maturidade digital.
//
// O critério é o mesmo que o responsável já usa na mão: empresa sem site, com
// telefone celular e movimento real de clientes (avaliações) é o alvo bom.
// Empresa com site próprio decente vale pouco como prospect de site.

import { normalizarTelefone } from './phone.js';

export const SITE_NENHUM = 'nenhum';
export const SITE_FRACO = 'fraco';
export const SITE_PROPRIO = 'proprio';
// Tem site próprio no papel, mas ele não abre. Vale como quem não tem — e a
// conferência que descobre isso mora em `site.js`.
export const SITE_QUEBRADO = 'quebrado';

// Domínios que não são um site de verdade: rede social, agregador, link na bio
// ou construtor gratuito. Quem está aqui continua sendo um bom prospect.
const DOMINIOS_FRACOS = [
  'instagram.com', 'facebook.com', 'fb.com', 'fb.me', 'm.facebook.com',
  'linktr.ee', 'linktree.com', 'beacons.ai', 'bio.link', 'linkbio',
  'wa.me', 'api.whatsapp.com', 'whatsapp.com',
  'linkedin.com', 'twitter.com', 'x.com', 'tiktok.com', 'youtube.com',
  'business.site', 'negocio.site', 'sites.google.com', 'google.com',
  'wixsite.com', 'my.canva.site', 'blogspot.com', 'wordpress.com',
  'ifood.com.br', 'doctoralia.com.br', 'sympla.com.br', 'jusbrasil.com.br',
];

/** Classifica a presença digital a partir da URL declarada no Google. */
export function classificarSite(url) {
  if (!url || typeof url !== 'string' || !url.trim()) return SITE_NENHUM;
  let host;
  try {
    host = new URL(url.trim()).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return SITE_NENHUM;
  }
  const fraco = DOMINIOS_FRACOS.some((d) => host === d || host.endsWith(`.${d}`));
  return fraco ? SITE_FRACO : SITE_PROPRIO;
}

/**
 * Devolve `{ score, tipoSite, motivos }` para um lead cru.
 *
 * A escala vai de 0 a 100. Os pesos somam 100 no melhor caso possível:
 * sem site (50) + celular (20) + reputação (15) + nota (10) + ativo (5).
 */
export function pontuar(lead = {}) {
  const motivos = [];
  let score = 0;

  // Site próprio que não abre é tratado como ausência de site. O veredicto vem
  // da conferência, nunca do palpite: só `quebrado` derruba o +0, e `incerto`
  // — bloqueio a robô, timeout — deixa a pontuação como estava.
  const declarado = classificarSite(lead.site);
  const tipoSite =
    declarado === SITE_PROPRIO && lead.siteStatus === SITE_QUEBRADO ? SITE_QUEBRADO : declarado;

  if (tipoSite === SITE_NENHUM) {
    score += 50;
    motivos.push('Sem site (+50)');
  } else if (tipoSite === SITE_QUEBRADO) {
    score += 50;
    motivos.push('Tem site, mas está fora do ar (+50)');
  } else if (tipoSite === SITE_FRACO) {
    score += 35;
    motivos.push('Só rede social ou construtor gratuito (+35)');
  } else {
    motivos.push('Já tem site próprio (+0)');
  }

  const tel = normalizarTelefone(lead.telefone);
  if (tel?.movel) {
    score += 20;
    motivos.push('Celular, dá para abordar no WhatsApp (+20)');
  } else if (tel) {
    score += 8;
    motivos.push('Só telefone fixo (+8)');
  } else {
    motivos.push('Sem telefone utilizável (+0)');
  }

  const avaliacoes = Number(lead.avaliacoes) || 0;
  if (avaliacoes >= 30) {
    score += 15;
    motivos.push(`${avaliacoes} avaliações, movimento real (+15)`);
  } else if (avaliacoes >= 10) {
    score += 12;
    motivos.push(`${avaliacoes} avaliações (+12)`);
  } else if (avaliacoes >= 3) {
    score += 8;
    motivos.push(`${avaliacoes} avaliações (+8)`);
  } else if (avaliacoes >= 1) {
    score += 4;
    motivos.push(`${avaliacoes} avaliação (+4)`);
  } else {
    motivos.push('Sem avaliações (+0)');
  }

  const nota = Number(lead.nota) || 0;
  if (nota >= 4.3) {
    score += 10;
    motivos.push(`Nota ${nota} (+10)`);
  } else if (nota >= 3.8) {
    score += 6;
    motivos.push(`Nota ${nota} (+6)`);
  } else if (nota > 0) {
    score += 2;
    motivos.push(`Nota ${nota} (+2)`);
  }

  if (!lead.situacao || lead.situacao === 'OPERATIONAL') {
    score += 5;
    motivos.push('Estabelecimento ativo (+5)');
  } else {
    motivos.push('Fechado ou temporariamente fechado (+0)');
  }

  return { score: Math.max(0, Math.min(100, score)), tipoSite, motivos };
}

/** Faixa legível, usada nas cores da interface. */
export function faixa(score) {
  if (score >= 75) return 'quente';
  if (score >= 50) return 'morno';
  return 'frio';
}
