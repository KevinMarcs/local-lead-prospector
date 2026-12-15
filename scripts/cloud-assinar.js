// Inscreve a conta do WhatsApp Business (WABA) no app da Meta.
//
// O webhook fica cadastrado no app, mas cada conta precisa dizer "manda os
// meus eventos para esse app" — sem isso a Meta verifica a URL, marca tudo
// verde e nunca entrega mensagem nenhuma. Roda uma vez por conta (a de teste e,
// depois, a de produção):
//
//   node scripts/cloud-assinar.js
//
// Lê META_TOKEN e META_WABA_ID do .env. Nunca imprime o token.

import 'dotenv/config';

const token = process.env.META_TOKEN;
const waba = process.env.META_WABA_ID;
if (!token || !waba) {
  console.error('Faltam META_TOKEN ou META_WABA_ID no .env.');
  process.exit(1);
}

const url = `https://graph.facebook.com/v22.0/${waba}/subscribed_apps`;
const cabecalhos = { Authorization: `Bearer ${token}` };

async function ler() {
  const r = await fetch(url, { headers: cabecalhos });
  const corpo = await r.json();
  if (!r.ok) throw new Error(`${r.status}: ${corpo?.error?.message || JSON.stringify(corpo)}`);
  return corpo.data || [];
}

const antes = await ler();
console.log('Apps inscritos antes:', antes.length ? antes.map((a) => a.whatsapp_business_api_data?.name || a.whatsapp_business_api_data?.id).join(', ') : 'nenhum');

// O POST inscreve o app dono do token; repetir não duplica. A conta de teste
// já vem inscrita num app interno da Meta ("WA DevX Webhook Events"), que não
// é o nosso — por isso não basta a lista estar não vazia.
const r = await fetch(url, { method: 'POST', headers: cabecalhos });
const corpo = await r.json();
if (!r.ok) throw new Error(`${r.status}: ${corpo?.error?.message || JSON.stringify(corpo)}`);
console.log('Inscrição feita:', JSON.stringify(corpo));
const depois = await ler();
console.log('Apps inscritos agora:', depois.map((a) => a.whatsapp_business_api_data?.name || a.whatsapp_business_api_data?.id).join(', ') || 'nenhum');
