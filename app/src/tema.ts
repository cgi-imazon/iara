// Tokens visuais do design system B3, "Colete de campo" (02/12/2026), o mesmo
// da web (web/src/estilos.css). Simulador aprovado em
// uxui/redesign-iara/b3-colete-de-campo.html.
//
// O que mudou em relação ao "Orvalho da Mata" (20/08): sai o papel osso e todo
// laranja, que eram o estilo da casa do Claude Design e não uma escolha de
// campo. Entram o quase branco neutro (fundo branco é o que mais separa a
// letra da tela sob sol forte), os verdes do kit da Iara, o azul-aço para o
// que ainda está no aparelho e o verde-limão de colete refletivo no botão do
// meio e nas chamadas. Os NOMES dos tokens ficam (secundaria continua sendo
// "fila e atenção sem gravidade"); só os valores mudam.
//
// Regra que não muda: nada de ler cor direto do HTML do canvas. Este arquivo é
// a única fonte da verdade de cor, tipografia e medida do aplicativo.

export const cores = {
  // superfícies, do fundo da tela até o cartão
  fundoCanvas: '#E2E5E1', // moldura, fora da área útil
  superficie: '#F7F8F6', // quase branco neutro: fundo de toda tela
  superficieMinima: '#ffffff', // cartão
  superficieBaixa: '#ECEEEA', // campo de entrada, chip, caixa embutida
  superficieMedia: '#E4E7E3', // emblema de dado (MB, contagem)
  superficieAlta: '#D9DDD8', // cabeçalho de grupo, estado pressionado
  superficieInversa: '#1F3D33',
  sobreSuperficie: '#1F3D33', // tinta principal (verde do kit)
  sobreSuperficieVariante: '#3F4C44', // texto secundário (escurecido para o sol, APP-02)
  sobreSuperficieSuave: '#5D6862', // texto terciário, marca d'água (5,6:1 sobre o fundo)
  sobreSuperficieInversa: '#F7F8F6',

  // primária: verde do kit, identidade e ação
  primaria: '#2E5446',
  primariaEscura: '#24473B', // pressionado
  primariaProfunda: '#274A3F', // "No Servidor", situação regular
  sobrePrimaria: '#ffffff',
  primariaContainer: '#DCE7DE',
  primariaContainerBorda: '#A9C7B2',
  sobrePrimariaContainer: '#1A2E26',

  // secundária: azul-aço. Fila no aparelho, atenção sem gravidade.
  secundaria: '#3B5B8C',
  secundariaEscura: '#2B4670',
  secundariaContainer: '#E3E9F2',
  secundariaContainerBorda: '#B9C6DB',
  sobreSecundariaContainer: '#2B4670',
  sobreSecundariaContainerSuave: '#3B5B8C',

  // erro: tijolo queimado
  erro: '#A03B28',
  sobreErro: '#ffffff',
  erroContainer: '#F3DED8',
  erroContainerSuave: '#FBF3EF', // fundo do cartão que falhou
  sobreErroContainer: '#7A2A1C',

  // tela de entrada, igual à web: verde do kit, chamada em verde-limão
  entradaFundo: '#1F3D33',
  entradaDestaque: '#C6DE3A', // botão Entrar: tinta sobreChamada
  entradaTexto: '#C9D6CE', // rótulo e ícone sobre o verde
  entradaApoio: '#AFC2B7', // texto de apoio sobre o verde
  entradaClaro: '#EEF0EC', // link sobre o verde
  entradaFolha: '#CDE6BF', // estado da rede sobre o verde
  entradaCampo: 'rgba(255,255,255,0.09)',
  entradaBorda: 'rgba(255,255,255,0.26)',
  entradaErro: '#F2C4AE', // texto do erro: o tijolo do tema some no verde
  entradaErroBorda: '#E9A27F', // borda e ícone do erro sobre o verde

  contorno: '#D3D7D2',
  contornoVariante: '#E2E5E1',

  // chamada principal: verde-limão do colete refletivo (B3). Só fundo, sempre
  // com sobreChamada por cima (10,4:1); limão nunca é cor de texto no claro.
  chamada: '#C6DE3A',
  chamadaPressionada: '#B5CC2E',
  sobreChamada: '#13271F',
  // barra de abas: a única faixa escura das telas de trabalho, para o botão
  // limão do meio aparecer com toda força
  barraFundo: '#1F3D33',
  barraTexto: '#C5D3CA', // aba inativa: 9,5:1
  barraAtiva: '#D4EA4F', // aba ativa e rótulo REGISTRAR
  // menu lateral: o mesmo verde-escuro da barra lateral da web (B3)
  gavetaFundo: '#1F3D33',
  gavetaTexto: '#FFFFFF',
  gavetaTextoSuave: '#C5D3CA', // 9,5:1
  gavetaLinha: 'rgba(255,255,255,0.15)',
  gavetaCaixa: 'rgba(255,255,255,0.06)',
  gavetaAtivoFundo: 'rgba(198,222,58,0.14)',
  gavetaAtivoTexto: '#DCEE7A',
  entradaAtencao: '#B9C6DB', // "sem sinal" na entrada: o limão leria como positivo
  // aviso que não é erro nem pendência (autorização SINAFLOR na caixa do alerta)
  avisoContainer: '#FBF1D3',
  sobreAvisoContainer: '#6B4F0B', // 8,1:1 sobre o container
  // ícone de categoria: verde-folha do kit, o mesmo para todas (simulador B3).
  // Quem diferencia a categoria é o ícone e o nome; a cor do cartão é o envio.
  categoria: '#4E8A34',
} as const;

// Nomes das famílias como o expo-font as registra. Antes de `carregarFontes()`
// resolver, o React Native cai no padrão do sistema: nunca deixar a interface
// depender de a fonte já estar carregada.
export const fontes = {
  regular: 'Mulish_400Regular',
  media: 'Mulish_500Medium',
  semi: 'Mulish_600SemiBold',
  negrito: 'Mulish_700Bold',
  extra: 'Mulish_800ExtraBold',
  // Roboto Slab (serifada, do kit da Iara) é só título e nome próprio de coisa: ocorrência,
  // seção, tela. Nunca corpo de texto.
  serifMedia: 'RobotoSlab_500Medium',
  serifSemi: 'RobotoSlab_600SemiBold',
  serifNegrito: 'RobotoSlab_700Bold',
  // coordenada, horário, código e tamanho de arquivo
  mono: 'GeistMono_500Medium',
  // descritor da marca ("Inteligência Artificial para Relatórios Ambientais")
  descritor: 'Quicksand_500Medium',
} as const;

// Corpo nunca abaixo de 15px: é leitura ao sol, em pé, às vezes dentro de
// carro andando. APP-01 e APP-02 do Imazon (19/09): fonte maior e mais grossa
// para ler ao sol. Desde 18/10 o corpo é 18 em peso médio (era 16 regular) e
// o texto de apoio é 14 (era 12,5). Vale para todos, sem interruptor: em campo
// todo mundo está no sol, e opção desligada por padrão ninguém liga.
export const tipografia = {
  displaySerif: { fontFamily: fontes.serifSemi, fontSize: 32, lineHeight: 40, letterSpacing: -0.32 },
  tituloSerifG: { fontFamily: fontes.serifSemi, fontSize: 26, lineHeight: 32, letterSpacing: -0.26 },
  tituloSerifM: { fontFamily: fontes.serifSemi, fontSize: 22, lineHeight: 28 },
  tituloSerifP: { fontFamily: fontes.serifSemi, fontSize: 20, lineHeight: 25 },
  tituloSerifMini: { fontFamily: fontes.serifSemi, fontSize: 17, lineHeight: 22 },

  corpoG: { fontFamily: fontes.media, fontSize: 20, lineHeight: 28 },
  corpoM: { fontFamily: fontes.media, fontSize: 18, lineHeight: 26 },
  corpoP: { fontFamily: fontes.media, fontSize: 15, lineHeight: 21 },
  apoio: { fontFamily: fontes.media, fontSize: 14, lineHeight: 20 },

  rotulo: { fontFamily: fontes.semi, fontSize: 17, lineHeight: 22 },
  rotuloForte: { fontFamily: fontes.negrito, fontSize: 18, lineHeight: 23 },
  rotuloP: { fontFamily: fontes.semi, fontSize: 14, lineHeight: 18 },

  // rótulo de seção e de pílula: caixa alta, entreletra aberta
  secao: {
    fontFamily: fontes.negrito,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.66,
    textTransform: 'uppercase' as const,
  },
  secaoM: {
    fontFamily: fontes.negrito,
    fontSize: 13,
    lineHeight: 17,
    letterSpacing: 0.6,
    textTransform: 'uppercase' as const,
  },
  pilula: {
    fontFamily: fontes.negrito,
    fontSize: 12,
    lineHeight: 14,
    letterSpacing: 0.6,
    textTransform: 'uppercase' as const,
  },

  dado: { fontFamily: fontes.mono, fontSize: 15, lineHeight: 20 },
  dadoP: { fontFamily: fontes.mono, fontSize: 14, lineHeight: 19 },
} as const;

export const espacamento = {
  alvoMinimo: 48, // mínimo tocável
  alvoCampo: 56, // botão de campo, para uso com luva
  margemTela: 16,
  medianiz: 24,
  pilha: 16, // ritmo vertical dentro de um cartão
  secao: 26, // entre blocos distintos
} as const;

// O canvas arredonda tudo em 12px e reserva 999 para pílula e emblema.
export const raio = {
  mini: 6, // emblema de dado
  pequeno: 8, // miniatura
  medio: 10, // quadrado de ícone
  grande: 12, // cartão, botão, campo
  folha: 16, // bandeja e cartão sobreposto ao mapa
  gaveta: 18, // topo da folha que sobe de baixo
  total: 999,
} as const;

// Sombra baixa e espalhada: dá camada sob sol forte sem embarrar a transição.
export const elevacao = {
  cartao: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  flutuante: {
    shadowColor: '#3E6659',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 8,
  },
  sobreMapa: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 5,
  },
} as const;
