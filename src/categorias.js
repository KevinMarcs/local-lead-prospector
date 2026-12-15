// Catálogo de categorias para a busca.
//
// A lista existe para tirar da cabeça do responsável o "o que eu procuro hoje?".
// O recorte é o perfil de cliente ideal da ferramenta: comércio e serviço local, com movimento de
// cliente e com dono acessível — não indústria pesada, não franquia grande,
// não negócio que já tem agência cuidando dele.
//
// Cada item vira uma consulta separada no Google e consome cota, então a lista
// é larga de propósito: é melhor ter o nicho aqui e não usar do que descobrir
// no meio da semana que ele não estava.

export const CATEGORIAS = [
  {
    grupo: 'Saúde',
    itens: [
      'Clínica médica', 'Dentista', 'Clínica odontológica', 'Ortodontista',
      'Implante dentário', 'Dermatologista', 'Ginecologista', 'Obstetra',
      'Pediatra', 'Cardiologista', 'Ortopedista', 'Neurologista',
      'Otorrinolaringologista', 'Oftalmologista', 'Urologista',
      'Endocrinologista', 'Gastroenterologista', 'Reumatologista',
      'Psicólogo', 'Psiquiatra', 'Psicanalista', 'Terapeuta',
      'Nutricionista', 'Nutrólogo', 'Fisioterapeuta', 'Fonoaudiólogo',
      'Terapia ocupacional', 'Quiropraxia', 'Acupuntura', 'Podologia',
      'Laboratório de análises', 'Clínica de imagem', 'Clínica de vacinação',
      'Farmácia', 'Farmácia de manipulação', 'Ótica',
      'Home care', 'Casa de repouso', 'Clínica de reabilitação',
      'Consultório de enfermagem', 'Clínica de fertilização',
    ],
  },
  {
    grupo: 'Estética e bem-estar',
    itens: [
      'Clínica de estética', 'Cirurgia plástica', 'Harmonização facial',
      'Depilação a laser', 'Clínica de depilação', 'Limpeza de pele',
      'Micropigmentação', 'Design de sobrancelhas', 'Lash designer',
      'Salão de beleza', 'Cabeleireiro', 'Barbearia', 'Manicure',
      'Esmalteria', 'Instituto de beleza', 'Maquiadora',
      'Estúdio de tatuagem', 'Body piercing', 'Massoterapia', 'Spa',
      'Bronzeamento', 'Clínica de emagrecimento',
    ],
  },
  {
    grupo: 'Academia e esporte',
    itens: [
      'Academia', 'Crossfit', 'Pilates', 'Studio de yoga', 'Personal trainer',
      'Escola de natação', 'Artes marciais', 'Jiu-jitsu', 'Muay thai',
      'Box de treino funcional', 'Escola de dança', 'Quadra society',
      'Beach tennis', 'Clube esportivo', 'Loja de suplementos',
      'Loja de artigos esportivos', 'Bicicletaria',
    ],
  },
  {
    grupo: 'Direito, contabilidade e finanças',
    itens: [
      'Advogado', 'Escritório de advocacia', 'Advogado trabalhista',
      'Advogado previdenciário', 'Advogado de família', 'Advogado criminalista',
      'Advogado tributarista', 'Advogado imobiliário', 'Correspondente jurídico',
      'Contador', 'Escritório de contabilidade', 'Consultoria fiscal',
      'Consultoria financeira', 'Corretor de seguros', 'Corretora de câmbio',
      'Despachante', 'Despachante documentalista', 'Cartório',
      'Assessoria empresarial', 'Cobrança e recuperação de crédito',
      'Correspondente bancário', 'Casa lotérica',
    ],
  },
  {
    grupo: 'Pet',
    itens: [
      'Pet shop', 'Clínica veterinária', 'Veterinário', 'Banho e tosa',
      'Hotel para pets', 'Creche para cães', 'Adestrador',
      'Veterinário 24 horas', 'Agropecuária e pet', 'Aquarismo',
      'Funerária para animais',
    ],
  },
  {
    grupo: 'Automotivo',
    itens: [
      'Oficina mecânica', 'Auto elétrica', 'Funilaria e pintura',
      'Lava jato', 'Estética automotiva', 'Borracharia', 'Alinhamento e balanceamento',
      'Troca de óleo', 'Som automotivo', 'Insulfilm', 'Blindagem de veículos',
      'Auto peças', 'Concessionária', 'Revenda de veículos', 'Revenda de motos',
      'Oficina de motos', 'Locadora de veículos', 'Estacionamento',
      'Guincho', 'Despachante veicular', 'Vistoria veicular',
      'Oficina de caminhões', 'Retífica de motores', 'Adesivagem e envelopamento',
    ],
  },
  {
    grupo: 'Alimentação',
    itens: [
      'Restaurante', 'Restaurante self service', 'Pizzaria', 'Hamburgueria',
      'Churrascaria', 'Comida japonesa', 'Sushi', 'Comida árabe',
      'Comida italiana', 'Comida caseira', 'Marmitaria', 'Lanchonete',
      'Padaria', 'Confeitaria', 'Doceria', 'Cafeteria', 'Sorveteria',
      'Açaí', 'Casa de sucos', 'Pastelaria', 'Espetinho', 'Food truck',
      'Bar', 'Pub', 'Adega', 'Distribuidora de bebidas', 'Buffet',
      'Empório', 'Mercearia', 'Supermercado', 'Hortifrúti', 'Peixaria',
      'Açougue', 'Casa de carnes', 'Frigorífico', 'Loja de produtos naturais',
    ],
  },
  {
    grupo: 'Casa, obra e reforma',
    itens: [
      'Arquiteto', 'Engenheiro civil', 'Designer de interiores',
      'Construtora', 'Empreiteira', 'Material de construção',
      'Loja de tintas', 'Loja de pisos e revestimentos', 'Marmoraria',
      'Marcenaria', 'Serralheria', 'Vidraçaria', 'Esquadrias de alumínio',
      'Gesso e drywall', 'Loja de iluminação', 'Loja de móveis',
      'Móveis planejados', 'Colchoaria', 'Loja de eletrodomésticos',
      'Piscinas', 'Paisagismo', 'Jardinagem', 'Dedetizadora',
      'Ar-condicionado', 'Refrigeração', 'Energia solar', 'Elétrica predial',
      'Eletricista', 'Encanador', 'Empresa de mudanças', 'Limpeza pós-obra',
      'Impermeabilização', 'Automação residencial', 'Portões automáticos',
    ],
  },
  {
    grupo: 'Educação',
    itens: [
      'Escola particular', 'Educação infantil', 'Berçário', 'Creche',
      'Curso de idiomas', 'Curso técnico', 'Curso preparatório',
      'Reforço escolar', 'Aulas particulares', 'Autoescola',
      'Escola de música', 'Escola de informática', 'Escola de robótica',
      'Faculdade', 'Pós-graduação', 'Curso profissionalizante',
      'Treinamento corporativo',
    ],
  },
  {
    grupo: 'Comércio e varejo',
    itens: [
      'Loja de roupas', 'Moda feminina', 'Moda masculina', 'Moda infantil',
      'Moda praia', 'Moda fitness', 'Loja de calçados', 'Loja de bolsas',
      'Joalheria', 'Relojoaria', 'Bijuteria', 'Perfumaria',
      'Loja de cosméticos', 'Papelaria', 'Livraria', 'Loja de brinquedos',
      'Loja de presentes', 'Loja de artigos para festa', 'Floricultura',
      'Loja de instrumentos musicais', 'Loja de informática',
      'Loja de celulares', 'Assistência técnica de celular',
      'Assistência técnica de eletrodomésticos', 'Loja de games',
      'Bazar', 'Brechó', 'Armarinho', 'Loja de tecidos',
      'Loja de utilidades domésticas', 'Distribuidora de embalagens',
    ],
  },
  {
    grupo: 'Serviços para empresas',
    itens: [
      'Gráfica', 'Gráfica rápida', 'Comunicação visual', 'Serigrafia',
      'Empresa de segurança', 'Monitoramento por câmeras', 'Portaria remota',
      'Empresa de limpeza', 'Terceirização de mão de obra',
      'Consultoria de RH', 'Agência de empregos', 'Coworking',
      'Assessoria de imprensa', 'Empresa de TI', 'Suporte técnico',
      'Provedor de internet', 'Telefonia empresarial',
      'Manutenção predial', 'Locação de equipamentos', 'Transportadora',
      'Logística e entregas', 'Motoboy', 'Guarda-móveis',
    ],
  },
  {
    grupo: 'Eventos e turismo',
    itens: [
      'Cerimonial e eventos', 'Buffet de festas', 'Casa de festas',
      'Espaço para eventos', 'Aluguel de brinquedos', 'Decoração de festas',
      'Fotógrafo', 'Filmagem e vídeo', 'Estúdio fotográfico', 'DJ',
      'Banda para eventos', 'Locação de som e iluminação',
      'Agência de viagens', 'Hotel', 'Pousada', 'Motel', 'Hostel',
      'Chácara para eventos', 'Aluguel de trajes',
    ],
  },
  {
    grupo: 'Imobiliário',
    itens: [
      'Imobiliária', 'Corretor de imóveis', 'Administradora de condomínios',
      'Loteadora', 'Incorporadora', 'Avaliação de imóveis',
      'Vistoria de imóveis', 'Aluguel de temporada',
    ],
  },
  {
    grupo: 'Agro e rural',
    itens: [
      'Agropecuária', 'Loja de insumos agrícolas', 'Revenda de defensivos',
      'Assistência técnica agrícola', 'Agrônomo', 'Consultoria agronômica',
      'Máquinas agrícolas', 'Peças para máquinas agrícolas',
      'Oficina de máquinas agrícolas', 'Armazém de grãos',
      'Transporte de grãos', 'Sementeira', 'Irrigação',
      'Veterinário de grande porte', 'Casa de rações', 'Loja de pesca',
      'Piscicultura', 'Avicultura', 'Laticínio', 'Cooperativa agrícola',
      'Drone agrícola', 'Topografia e georreferenciamento',
    ],
  },
  {
    grupo: 'Serviços pessoais',
    itens: [
      'Lavanderia', 'Costureira', 'Alfaiate', 'Sapataria', 'Chaveiro',
      'Funerária', 'Plano funerário', 'Cuidador de idosos',
      'Diarista', 'Personal organizer', 'Serviço de tosa em domicílio',
      'Manutenção de computadores em domicílio', 'Aulas de direção',
      'Despachante de trânsito',
    ],
  },
];

/** Lista achatada, para validar o que o front mandou. */
export const TODAS = CATEGORIAS.flatMap((c) => c.itens);

// ---------------------------------------------------------------- autônomos

// O recorte de quem trabalha por conta própria e atende com o próprio nome.
//
// Existe separado do catálogo principal porque a lista grande é de casas —
// clínica, escritório, loja — e procurar autônomo lá dentro obriga a garimpar
// entre 341 chips. Aqui só entra nicho onde autônomo de fato existe e costuma
// ter ficha própria no Google.
//
// Isto estreita a consulta, mas não a garante: o Google não tem o conceito de
// autônomo, e "Manicure" devolve salão e autônoma no mesmo saco. Quem separa os
// dois é o selo de `pareceAutonomo`, em `nome.js`, aplicado no resultado.
export const CATEGORIAS_AUTONOMOS = [
  {
    grupo: 'Beleza e estética',
    itens: [
      'Manicure', 'Pedicure', 'Cabeleireiro', 'Barbeiro', 'Maquiadora',
      'Designer de sobrancelhas', 'Lash designer', 'Depiladora',
      'Esteticista', 'Massoterapeuta', 'Podóloga', 'Micropigmentadora',
      'Trancista', 'Tatuador',
    ],
  },
  {
    grupo: 'Saúde e terapia',
    itens: [
      'Psicólogo', 'Nutricionista', 'Fisioterapeuta', 'Fonoaudiólogo',
      'Terapeuta ocupacional', 'Personal trainer', 'Acupunturista',
      'Quiropraxista', 'Enfermeira domiciliar', 'Cuidador de idosos',
      'Doula', 'Terapeuta holístico',
    ],
  },
  {
    grupo: 'Profissional liberal',
    itens: [
      'Advogado autônomo', 'Contador autônomo', 'Arquiteto', 'Designer de interiores',
      'Engenheiro civil autônomo', 'Corretor de imóveis', 'Corretor de seguros',
      'Despachante', 'Tradutor', 'Redator', 'Designer gráfico',
      'Social media', 'Fotógrafo', 'Videomaker',
    ],
  },
  {
    grupo: 'Obra e manutenção',
    itens: [
      'Eletricista', 'Encanador', 'Pedreiro', 'Pintor residencial',
      'Marceneiro', 'Serralheiro', 'Gesseiro', 'Vidraceiro',
      'Montador de móveis', 'Técnico em ar condicionado',
      'Técnico em informática', 'Chaveiro', 'Jardineiro', 'Piscineiro',
      'Dedetizador',
    ],
  },
  {
    grupo: 'Casa e cuidado',
    itens: [
      'Diarista', 'Passadeira', 'Lavanderia domiciliar', 'Costureira',
      'Babá', 'Passeador de cães', 'Banho e tosa domiciliar',
    ],
  },
  {
    grupo: 'Ensino e aula particular',
    itens: [
      'Professor particular', 'Aula de inglês', 'Aula de música',
      'Professor de violão', 'Aula de matemática', 'Instrutor de autoescola',
      'Personal organizer', 'Coach', 'Aula de dança',
    ],
  },
  {
    grupo: 'Alimentação por conta própria',
    itens: [
      'Confeiteira', 'Bolo caseiro', 'Salgadeira', 'Marmita caseira',
      'Doceria caseira', 'Cozinheira particular', 'Churrasqueiro',
      'Barman para eventos', 'Food truck',
    ],
  },
  {
    grupo: 'Eventos e serviço avulso',
    itens: [
      'Decorador de festas', 'Cerimonialista', 'DJ', 'Músico para eventos',
      'Recreador infantil', 'Aluguel de brinquedos', 'Motorista particular',
      'Frete e mudança', 'Motoboy',
    ],
  },
];

/** Achatada, como a `TODAS`, para validar o que o front mandou. */
export const TODAS_AUTONOMOS = CATEGORIAS_AUTONOMOS.flatMap((c) => c.itens);

// ------------------------------------------------- autônomos de alto ticket

// O recorte de quem, dentro do catálogo de autônomos, costuma fechar site.
//
// Isto não é o `score` e não tem nada a ver com ele. O score olha um lead
// concreto e mede maturidade digital — sem site, com celular, com movimento. O
// selo aqui olha a categoria inteira, antes de existir lead nenhum, e mede
// outra coisa: capacidade e vontade de pagar. Um esteticista com site próprio
// bonito tem score baixo e continua sendo categoria quente; um chaveiro sem
// site nenhum tem score 100 e continua sendo categoria fria.
//
// Um nome entra aqui quando cumpre as três condições ao mesmo tempo:
//
// 1. O ticket é alto, ou a recorrência é mensal. Sobra margem para o site.
// 2. A compra é decidida no olho — portfólio, antes e depois, obra pronta,
//    autoridade. Perfil de rede social não fecha sozinho.
// 3. Quem decide é quem atende. Sem franqueadora, sem sócio, sem agência já
//    tomando conta da presença digital.
//
// Ficam de fora, de propósito: serviço de emergência barata (chaveiro,
// encanador), serviço doméstico de ticket baixo (diarista, passadeira) e quem
// resolve a própria presença (designer gráfico, social media).
//
// A lista é curadoria, não medição — está aqui para ser editada quando a rua
// disser outra coisa. Nome escrito errado não passa no `npm test`.
export const AUTONOMOS_QUENTES = new Set([
  // Beleza: procedimento caro, decidido por portfólio.
  'Maquiadora', 'Lash designer', 'Esteticista', 'Micropigmentadora', 'Tatuador',

  // Saúde: pacote de sessões ou acompanhamento mensal, comprado por autoridade.
  'Psicólogo', 'Nutricionista', 'Fisioterapeuta', 'Personal trainer',
  'Quiropraxista', 'Doula',

  // Liberal: honorário alto e cliente que pesquisa antes de ligar.
  'Advogado autônomo', 'Contador autônomo', 'Arquiteto', 'Designer de interiores',
  'Engenheiro civil autônomo', 'Corretor de imóveis', 'Fotógrafo',

  // Obra: projeto de valor alto que se vende mostrando o que já ficou pronto.
  'Marceneiro', 'Técnico em ar condicionado',

  // Mentoria, encomenda e evento: o site é a própria vitrine.
  'Coach', 'Confeiteira', 'Decorador de festas', 'Cerimonialista', 'DJ',
]);
