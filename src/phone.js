// Normalização de telefone brasileiro para uso no WhatsApp.
//
// O Google Places devolve o telefone em formatos variados ("(11) 99999-8888",
// "+55 11 3333-2222"). O WhatsApp precisa de E.164 sem sinal de mais.

const DDD_VALIDOS = new Set([
  11, 12, 13, 14, 15, 16, 17, 18, 19,
  21, 22, 24, 27, 28,
  31, 32, 33, 34, 35, 37, 38,
  41, 42, 43, 44, 45, 46, 47, 48, 49,
  51, 53, 54, 55,
  61, 62, 63, 64, 65, 66, 67, 68, 69,
  71, 73, 74, 75, 77, 79,
  81, 82, 83, 84, 85, 86, 87, 88, 89,
  91, 92, 93, 94, 95, 96, 97, 98, 99,
]);

/**
 * Converte um telefone qualquer em dados utilizáveis para abordagem.
 *
 * Devolve null quando o número não é um telefone brasileiro reconhecível —
 * lead sem telefone válido não pode ser abordado e não deve entrar em fila.
 */
export function normalizarTelefone(bruto) {
  if (!bruto) return null;

  let digitos = String(bruto).replace(/\D/g, '');
  if (digitos.startsWith('0')) digitos = digitos.replace(/^0+/, '');
  if (digitos.startsWith('55') && digitos.length > 11) digitos = digitos.slice(2);
  if (digitos.length !== 10 && digitos.length !== 11) return null;

  const ddd = Number(digitos.slice(0, 2));
  if (!DDD_VALIDOS.has(ddd)) return null;

  let assinante = digitos.slice(2);
  // Celular no formato antigo, de antes do nono dígito: 8 números começando
  // em 6 a 9. A Meta ainda identifica contas brasileiras antigas assim
  // (`wa_id` 551195550100) e, sem o 9, o número era recusado como inválido e
  // a resposta saía num formato que a Meta não aceita. O 9 entra aqui, no
  // único lugar por onde todo telefone passa.
  if (assinante.length === 8 && /^[6-9]/.test(assinante)) {
    assinante = '9' + assinante;
    digitos = digitos.slice(0, 2) + assinante;
  }
  const movel = assinante.length === 9 && assinante[0] === '9';
  const fixo = assinante.length === 8 && /^[2-5]/.test(assinante);
  if (!movel && !fixo) return null;

  return {
    e164: `55${digitos}`,
    nacional: digitos,
    ddd,
    movel,
    // O WhatsApp identifica contatos brasileiros pelo JID nesse formato.
    jid: `55${digitos}@c.us`,
  };
}

/**
 * Escreve o número do jeito que se lê em voz alta.
 *
 * Existe para a tela de conversas: identificador cru do WhatsApp
 * ("100000000000001@lid") não diz para o responsável com quem ele está falando.
 */
export function formatarBR(bruto) {
  const tel = normalizarTelefone(bruto);
  if (!tel) return String(bruto || '');
  const n = tel.nacional;
  const ddd = n.slice(0, 2);
  const resto = n.slice(2);
  const meio = resto.length === 9 ? resto.slice(0, 5) : resto.slice(0, 4);
  const fim = resto.length === 9 ? resto.slice(5) : resto.slice(4);
  return `(${ddd}) ${meio}-${fim}`;
}

/**
 * Compara dois telefones tolerando formato.
 *
 * `somenteNumeros` guarda E.164 normalizado, mas o número que chega do
 * WhatsApp (via LID resolvido, `getFormattedNumber` etc.) nem sempre bate
 * dígito a dígito com isso — pode faltar o 55, sobrar um +, vir com traço.
 * Igualdade exata falha nesses casos e o teste com o próprio número do
 * responsável nunca casava. Aqui: iguais depois de tirar tudo que não é dígito,
 * ou um terminando com os últimos 8 dígitos do outro.
 */
export function telefonesCasam(a, b) {
  const da = String(a || '').replace(/\D/g, '');
  const db = String(b || '').replace(/\D/g, '');
  if (!da || !db) return false;
  if (da === db) return true;
  return da.endsWith(db.slice(-8)) || db.endsWith(da.slice(-8));
}
