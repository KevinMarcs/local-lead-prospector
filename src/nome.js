// Nome de tratamento do lead.
//
// O Google devolve a razão de cadastro, não o nome pelo qual a empresa é
// chamada: "PADARIA AURORA LTDA", "Dr. João Silva - Odontologia | Cidade Exemplo",
// "Clínica Sorriso (Unidade Centro)". Nenhum desses serve numa mensagem de
// abordagem — o primeiro parece cobrança, o segundo parece robô.
//
// Nome completo erra por excesso, primeiro nome erra por falta. Isto aqui é o
// meio: corta o que é cadastro e mantém o que é marca. Como heurística nenhuma
// acerta sempre, o resultado é editável por lead.

// Tudo depois de um destes é quase sempre categoria, cidade ou unidade.
const SEPARADORES = /\s[-–—|•·]\s|\s{2,}|,\s/;

// Formas jurídicas e afins, só quando aparecem no fim do nome.
const SUFIXO_JURIDICO =
  /[\s.,-]+(ltda|ltda\.|me|m\.e\.|epp|eireli|mei|s\/a|s\.a\.?|sa|cia|cia\.|e\s+cia)\.?$/i;

// Marcadores de unidade, também só no fim.
const SUFIXO_UNIDADE =
  /[\s.,-]+(matriz|filial|unidade|loja|sede|centro\s+automotivo)\s*\d*$/i;

// ------------------------------------------------------------- autônomo

// Prefixo de tratamento. É o sinal mais limpo de que o cadastro é de uma pessoa
// e não de uma casa: quem escreve "Dra." no Google está vendendo a si mesma.
const TRATAMENTO = /^(dr|dra|drª|prof|profa|profª|sr|sra|srta)(\.\s*|\s+)/i;

// Palavra que só existe porque há uma organização por trás. Uma pessoa física
// não se chama "Instituto", e a que se chama já não está vendendo a si mesma.
const ORGANIZACAO =
  /\b(cl[íi]nica|centro|instituto|escrit[óo]rio|grupo|studio|est[úu]dio|espa[çc]o|casa|rede|cl[íi]nicas|consult[óo]rio|laborat[óo]rio|academia|sal[ãa]o|loja|com[ée]rcio|distribuidora|assessoria|associa[çc][ãa]o|sociedade|cooperativa|corporate|company)\b/i;

// Atividade no plural é banca, não pessoa. É o que separa "Ramos Advogados"
// de "Dra. Ana Lima" — as duas têm duas palavras e só esta regra as
// distingue. Foi um falso positivo observado em uso real.
const COLETIVO =
  /\b(advogados|advocacia|associados|associadas|consultores|contadores|arquitetos|engenheiros|corretores|odontologia|odontol[óo]gica|m[ée]dicos|psic[óo]logos|nutricionistas|servi[çc]os|solu[çc][õo]es|contabilidade|cont[áa]bil|empresarial|empreendimentos|representa[çc][õo]es|neg[óo]cios)\b/i;

/**
 * Diz se o cadastro parece de pessoa física, e por quê.
 *
 * Devolve string vazia quando não parece, ou o motivo quando parece — o motivo
 * vira o `title` do selo na tela, para a decisão ser auditável em vez de mágica.
 *
 * Existe porque o Google não tem o conceito de autônomo: buscar "Manicure"
 * devolve salão e autônoma no mesmo saco, e a lista de categorias sozinha não
 * separa os dois. Lê só o nome, de propósito — endereço e contagem de avaliações
 * também apontam, mas cada um erra sozinho e somá-los viraria um segundo sistema
 * de pontuação.
 */
export function pareceAutonomo(nomeCru) {
  const bruto = String(nomeCru || '').trim();
  if (!bruto) return '';

  // O que interessa é a parte antes do primeiro separador: depois dele vem
  // categoria, cidade ou unidade, e é lá que "Odontologia" aparece sem que o
  // cadastro deixe de ser de uma pessoa.
  const nome = bruto.split(SEPARADORES)[0].trim();

  if (SUFIXO_JURIDICO.test(nome)) return '';
  if (ORGANIZACAO.test(nome)) return '';
  if (COLETIVO.test(nome)) return '';

  if (TRATAMENTO.test(nome)) return 'prefixo de tratamento no nome';

  // Sem nenhum sinal de casa, nome curto é nome de gente. Quatro palavras ou
  // mais já costuma ser razão social.
  const palavras = nome.split(/\s+/).filter(Boolean);
  if (palavras.length >= 2 && palavras.length <= 3) {
    return 'nome de pessoa, sem marca de empresa';
  }
  return '';
}

// Palavras que ficam minúsculas no meio de um nome próprio em português.
const MINUSCULAS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'na', 'no', 'nas', 'nos',
  'a', 'o', 'as', 'os', 'para', 'por', 'com', 'di', 'du', 'del',
]);

/**
 * Aplica caixa de nome próprio, mas só quando o nome inteiro veio gritado.
 *
 * Nome com caixa mista já foi escrito por alguém e deve ser respeitado:
 * mexer nele estraga "iPhone Assistência" e "Studio Alfa".
 */
function ajustarCaixa(texto) {
  const temMinuscula = /[a-záàâãéêíóôõúç]/.test(texto);
  if (temMinuscula) return texto;

  return texto
    .toLowerCase()
    .split(/\s+/)
    .map((palavra, indice) => {
      if (indice > 0 && MINUSCULAS.has(palavra)) return palavra;
      // Token curto e gritado costuma ser sigla — mas só quando não tem vogal.
      // "JJ" e "BMW" são sigla; "ZE" e "LU" são gente, e viram Ze e Lu.
      const original = texto.split(/\s+/)[indice] || '';
      const sigla =
        original.length <= 3 &&
        /^[A-Z]+$/.test(original) &&
        !/[AEIOU]/.test(original);
      if (sigla) return original;
      return palavra.charAt(0).toUpperCase() + palavra.slice(1);
    })
    .join(' ');
}

/**
 * Reduz o nome do Google ao nome de tratamento.
 *
 * `cidade` entra porque muita empresa carimba a cidade no fim do cadastro, e
 * repetir a cidade de volta para o dono não acrescenta nada.
 */
export function nomeDeTratamento(nomeCru, cidade = '') {
  const bruto = String(nomeCru || '').trim();
  if (!bruto) return '';

  // 1. Corta na primeira separação: o que vem depois é categoria ou endereço.
  let nome = bruto.split(SEPARADORES)[0].trim();

  // 2. Tira parênteses e colchetes inteiros.
  nome = nome.replace(/\s*[([{][^)\]}]*[)\]}]\s*/g, ' ').trim();

  // 3. Tira forma jurídica e marcador de unidade, quantos houver no fim.
  let anterior;
  do {
    anterior = nome;
    nome = nome.replace(SUFIXO_JURIDICO, '').replace(SUFIXO_UNIDADE, '').trim();
  } while (nome !== anterior);

  // 4. Tira a cidade repetida no fim.
  const cidadeLimpa = String(cidade || '').split(',')[0].trim();
  if (cidadeLimpa.length > 2) {
    const padrao = new RegExp(
      `[\\s.,-]+(em\\s+)?${cidadeLimpa.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
      'i',
    );
    nome = nome.replace(padrao, '').trim();
  }

  // 5. Limpa pontuação solta nas pontas e espaço duplicado.
  nome = nome.replace(/^[\s.,;:|-]+|[\s.,;:|-]+$/g, '').replace(/\s{2,}/g, ' ');

  nome = ajustarCaixa(nome);

  // Se a limpeza comeu o nome, o cru é melhor que nada.
  return nome.length >= 2 ? nome : bruto;
}
