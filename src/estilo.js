// Filtro de estilo do atendente.
//
// Confere se uma resposta pronta soa como o responsável escreve e não fura a
// constituição, antes de sair pro lead. Só audita — quem decide escrever
// certo é o próprio modelo, guiado por `atendente/estilo.md`. Isto aqui é a
// rede de segurança para quando ele não escuta.

// Termos que a constituição proíbe dizer (lista de exemplo: ajuste ao seu negócio). Casa por substring em minúsculo,
// então "agência" e "agencia" caem juntos.
export const PALAVRAS_PROIBIDAS = [
  'agencia', 'agência', 'trafego', 'tráfego', 'branding', 'marketing digital',
  'nossa equipe', 'nosso time', 'nossos designers', 'nossos desenvolvedores',
];

// Promessa de resultado é o que as regras do atendente proíbem: vender por dor
// ou por garantia, nunca por reconhecimento.
const PADROES_PROMESSA = [
  /vai (trazer|gerar|atrair) (mais )?client/i,
  /vai aparecer (no|em cima do) google/i,
  /vai vender mais/i,
  /garanto que/i,
  /com certeza vai/i,
  /prazo de \d+ dias?/i,
];

function frases(texto) {
  return String(texto || '')
    .split(/(?<=[.!?])\s+/)
    .map((f) => f.trim())
    .filter(Boolean);
}

/**
 * Devolve a lista de avisos que o texto acende. Lista vazia é resposta limpa.
 * Nunca lança — texto vazio ou estranho só não acende nada.
 */
export function avaliarEstilo(texto, palavrasProibidas = PALAVRAS_PROIBIDAS) {
  const t = String(texto || '');
  const avisos = [];

  if (t.includes(':')) avisos.push('dois-pontos');
  if (/!!+/.test(t)) avisos.push('exclamacao-dupla');
  if (/^\s*[-*•]\s+/m.test(t) || /^\s*\d+[.)]\s+/m.test(t)) avisos.push('lista');
  if (/\*\*[^*]+\*\*|__[^_]+__/.test(t)) avisos.push('negrito');

  const listaFrases = frases(t);
  if (listaFrases.length > 3) avisos.push('mais-de-3-frases');
  if (listaFrases.some((frase) => (frase.match(/,/g) || []).length > 1)) {
    avisos.push('mais-de-uma-virgula');
  }

  const minusculo = t.toLowerCase();
  if (palavrasProibidas.some((p) => minusculo.includes(p))) avisos.push('palavra-proibida');
  if (PADROES_PROMESSA.some((p) => p.test(t))) avisos.push('promessa');

  return avisos;
}
