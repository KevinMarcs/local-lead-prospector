// Importa o CSV convertido direto no banco, com o servidor parado.
//
// Existe porque a importação pela tela não sabe mexer na lista de descadastro,
// e uma planilha antiga carrega o dado mais caro que existe: quem já
// disse não. Esse nome não pode voltar para a fila por descuido.
//
// Uso, com o servidor FECHADO:
//
//     node scripts/importar-planilha.mjs dados/leads.csv
//
// Faz backup do banco antes de escrever. Rodar duas vezes não duplica nada:
// lead repetido é atualizado e número já descadastrado não entra de novo.

import fs from 'node:fs';
import path from 'node:path';
import { db, gravarAgora, PASTA_DADOS } from '../src/store.js';
import { importarCsv } from '../src/leads.js';
import { normalizarTelefone } from '../src/phone.js';

const arquivo = process.argv[2];
if (!arquivo) {
  console.error('Informe o CSV. Exemplo:\n  node scripts/importar-planilha.mjs dados/leads.csv');
  process.exit(1);
}

// Backup primeiro. O banco é a operação inteira.
const banco = path.join(PASTA_DADOS, 'db.json');
if (fs.existsSync(banco)) {
  const carimbo = new Date().toISOString().replace(/[:.]/g, '-');
  const copia = path.join(PASTA_DADOS, `db.backup-${carimbo}.json`);
  fs.copyFileSync(banco, copia);
  console.log(`backup: ${path.basename(copia)}`);
}

const antes = Object.keys(db.leads).length;
const resumo = importarCsv(fs.readFileSync(arquivo, 'utf8'));

// Quem está marcado como perdido na planilha já recusou. Vai para a lista de
// descadastro, que é o que impede o disparo — mudar o estágio não impede.
let descadastrados = 0;
for (const lead of Object.values(db.leads)) {
  if (lead.estagio !== 'perdido') continue;
  const tel = normalizarTelefone(lead.telefone);
  if (!tel || db.optout.includes(tel.e164)) continue;
  db.optout.push(tel.e164);
  lead.optout = true;
  descadastrados += 1;
}

gravarAgora();

console.log(`leads: ${antes} antes, ${Object.keys(db.leads).length} depois`);
console.log(`  ${resumo.novos} novos, ${resumo.atualizados} atualizados`);
console.log(`descadastrados adicionados: ${descadastrados}`);
console.log(`lista de descadastro agora: ${db.optout.length} números`);
