// Cliente do modelo do atendente de IA.
//
// gpt-4o pela API de chat completions da OpenAI, com fetch puro — sem
// dependência nova, a chave é `process.env.OPENAI_API_KEY`, lida a cada
// chamada (não muda em runtime, então não precisa de cache). Erro do
// provedor nunca vaza pro lead nem pro log: o log leva só metadado.

const MODELO = 'gpt-4o';
const TIMEOUT_MS = 30000;
const URL_OPENAI = 'https://api.openai.com/v1/chat/completions';

/** Cliente de verdade. Trocado nos testes por `usarClienteFalso`. */
async function chamarOpenAI({ sistema, historico, mensagem }) {
  const chave = process.env.OPENAI_API_KEY;
  if (!chave) throw Object.assign(new Error('sem OPENAI_API_KEY'), { codigo: 'SEM_CHAVE' });

  const controlador = new AbortController();
  const corte = setTimeout(() => controlador.abort(), TIMEOUT_MS);
  try {
    const resposta = await fetch(URL_OPENAI, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chave}` },
      body: JSON.stringify({
        model: MODELO,
        messages: [
          { role: 'system', content: sistema },
          ...historico.map((h) => ({
            role: h.direcao === 'saida' ? 'assistant' : 'user',
            content: h.texto,
          })),
          { role: 'user', content: mensagem },
        ],
      }),
      signal: controlador.signal,
    });
    if (!resposta.ok) {
      throw Object.assign(new Error(`provedor respondeu ${resposta.status}`), {
        codigo: `HTTP_${resposta.status}`,
      });
    }
    const dados = await resposta.json();
    const texto = dados?.choices?.[0]?.message?.content;
    if (!texto) throw Object.assign(new Error('resposta sem conteúdo'), { codigo: 'VAZIO' });
    return texto;
  } finally {
    clearTimeout(corte);
  }
}

let cliente = chamarOpenAI;

/** Troca o cliente por um falso, só para teste. Sem argumento, volta ao real. */
export function usarClienteFalso(fn) {
  cliente = fn || chamarOpenAI;
}

// Metadado da última chamada (tempo e código de erro), para o diagnóstico do
// atendente ler sem precisar duplicar o try/catch. Estado global de propósito:
// é ferramenta de uso pessoal e local, uma chamada de cada vez.
let ultima = { ms: 0, codigo: null };

/** Tempo e código de erro (ou null) da última chamada a `responder()`. */
export function ultimaChamada() {
  return { ...ultima };
}

function mascarar(jid) {
  const digitos = String(jid || '').replace(/\D/g, '');
  return digitos.slice(-4) || '----';
}

/**
 * Log de auditoria do atendente — nunca o corpo da conversa, nunca a
 * mensagem de erro do provedor. Só o que basta para saber se algo travou.
 */
function logar({ jid, entrada, saida, ms, codigo }) {
  const data = new Date().toISOString();
  const erro = codigo ? ` erro=${codigo}` : '';
  console.log(`[atendente] ${data} jid=***${mascarar(jid)} entrada=${entrada}c saida=${saida}c ${ms}ms${erro}`);
}

/**
 * Chama o modelo e devolve o texto da resposta, ou `null` se falhar.
 * Falha inclui: sem chave, timeout, erro HTTP, resposta vazia — todos viram
 * "sem resposta" para quem chamou, que decide passar a conversa pro responsável.
 */
export async function responder({ sistema, historico = [], mensagem, jid = '' }) {
  const inicio = Date.now();
  const entrada = String(sistema || '').length + historico.reduce((n, h) => n + String(h.texto || '').length, 0) + String(mensagem || '').length;
  try {
    const texto = await cliente({ sistema, historico, mensagem });
    const ms = Date.now() - inicio;
    ultima = { ms, codigo: null };
    logar({ jid, entrada, saida: String(texto || '').length, ms });
    return texto;
  } catch (erro) {
    const ms = Date.now() - inicio;
    const codigo = erro.codigo || erro.name || 'ERRO';
    ultima = { ms, codigo };
    logar({ jid, entrada, saida: 0, ms, codigo });
    return null;
  }
}
