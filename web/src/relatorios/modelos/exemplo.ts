// Modelo de EXEMPLO: o relatório de fiscalização de uma secretaria fictícia,
// a "Secretaria Municipal de Meio Ambiente" do "Município de Exemplo".
//
// Não é o papel de nenhuma secretaria real. Serve para três coisas:
//   - ponto de partida para quem vai recriar o papel da própria secretaria
//     (copie este arquivo, troque cabeçalho, rodapé, quadro e seções pelos do
//     seu documento oficial e registre em `municipios/index.ts`);
//   - prévia sem banco (`/previa-modelos.html?modelo=exemplo`);
//   - teste: `modelos.test.ts` gera o .docx dele e confere tela e arquivo.
//
// Os logos são marcadores neutros em `web/public/modelos/exemplo/`. Troque
// pelos da sua secretaria, com autorização de uso do brasão municipal.
// Todo nome, número, endereço e caso abaixo é inventado.

import type { Modelo } from './tipos.ts'
import { celula, grade, linha, n, p, secao, slot, t, titulo, vazio } from './construir.ts'

const DIR = 'modelos/exemplo'
const cm = (v: number) => Math.round((v * 72 / 2.54) * 100) / 100

export const exemplo: Modelo = {
  id: 'exemplo',
  municipio: 'Município de Exemplo',
  orgao: 'Secretaria Municipal de Meio Ambiente',
  nome: 'Relatório de Fiscalização Ambiental',
  original: '(fictício: não reproduz documento de nenhuma secretaria)',
  versao: 1,

  // A4, margens de 2,5 cm e 3 cm à esquerda (as de um ofício comum).
  pagina: {
    largura: cm(21), altura: cm(29.7),
    margens: { topo: cm(2.5), direita: cm(2.5), base: cm(2.5), esquerda: cm(3) },
    cabecalho: cm(1.2), rodape: cm(1.2),
  },

  estilos: {
    padrao: { texto: { fonte: 'Arial', tam: 11 }, depois: 6, entrelinha: 1.15 },
    tabela: { depois: 0, entrelinha: 1 },
    cabecalho: { alinhar: 'centro', depois: 0, entrelinha: 1, texto: { b: true, tam: 10 } },
    rodape: { alinhar: 'centro', depois: 0, entrelinha: 1, texto: { tam: 9 } },
    secao: { entrelinha: 1.5, antes: 6, texto: { b: true } },
    corpo: { entrelinha: 1.5, alinhar: 'justificado', recuo: { primeira: cm(1.25) }, texto: { tam: 12 } },
    resposta: { alinhar: 'justificado', texto: { tam: 12 } },
    fim: { entrelinha: 1, depois: 0 },
    legenda: { entrelinha: 1, depois: 0, antes: 3, texto: { tam: 10 } },
  },

  cabecalho: [
    { tipo: 'imagem', src: `${DIR}/brasao.png`, alt: 'Brasão do município', largura: 40, altura: 46.67,
      flutuante: { x: cm(3), y: cm(1.2) } },
    { tipo: 'imagem', src: `${DIR}/logo.png`, alt: 'Logo da secretaria', largura: 85, altura: 26.92,
      flutuante: { x: cm(21 - 2.5) - 85, y: cm(1.2) + 10 } },
    p([t('PREFEITURA MUNICIPAL DE EXEMPLO')], { estilo: 'cabecalho' }),
    p([t('SECRETARIA MUNICIPAL DE MEIO AMBIENTE')], { estilo: 'cabecalho' }),
    p([t('DEPARTAMENTO DE FISCALIZAÇÃO AMBIENTAL')], { estilo: 'cabecalho' }),
    vazio({ estilo: 'cabecalho' }),
  ],

  rodape: [
    p([t('Rua das Palmeiras, 100, Centro, Município de Exemplo - UF, CEP 00000-000')], { estilo: 'rodape' }),
    p([t('meio.ambiente@exemplo.invalid')], { estilo: 'rodape' }),
  ],

  corpo: [
    // ------------------------------------------------ quadro de identificação
    {
      tipo: 'tabela', alinhar: 'centro', estilo: 'tabela', bordas: grade(0.5),
      margemCelula: { esquerda: 5.4, direita: 5.4 },
      colunas: [cm(5.5), cm(5.5), cm(4.5)],
      linhas: [
        linha([celula(3, [titulo([n('RELATÓRIO DE FISCALIZAÇÃO AMBIENTAL')], { alinhar: 'centro' })], { valign: 'centro' })], { altura: cm(1) }),
        linha([
          celula(1, [p([n('Nº '), slot('numero', { b: true })])]),
          celula(2, [p([n('Processo: '), slot('processo')])]),
        ]),
        linha([celula(3, [secao({ id: 'atendimento', numero: '1.', titulo: 'ATENDIMENTO', nivel: 1, manterComProximo: false })])]),
        linha([
          celula(1, [p([n('Data: '), slot('data')])]),
          celula(1, [p([n('Início: '), slot('inicio')])]),
          celula(1, [p([n('Término: '), slot('termino')])]),
        ]),
        linha([celula(3, [secao({ id: 'identificacao', numero: '2.', titulo: 'IDENTIFICAÇÃO', nivel: 1, manterComProximo: false })])]),
        linha([
          celula(2, [p([n('Nome ou razão social: '), slot('autuado_nome')])]),
          celula(1, [p([n('CPF/CNPJ: '), slot('autuado_cpf')])]),
        ]),
        linha([celula(3, [p([n('Endereço: '), slot('autuado_endereco')])])]),
        linha([celula(3, [p([n('Equipe: '), slot('equipe')])])]),
        linha([celula(3, [secao({ id: 'local', numero: '3.', titulo: 'LOCAL DA INSPEÇÃO', nivel: 1, manterComProximo: false })])]),
        linha([celula(3, [p([n('Local: '), slot('local')])])]),
        linha([
          celula(1, [p([n('Latitude: '), slot('latitude')])]),
          celula(1, [p([n('Longitude: '), slot('longitude')])]),
          celula(1, [p([n('Datum: SIRGAS 2000')])]),
        ]),
      ],
    },

    // --------------------------------------------------------------- corpo
    vazio({ estilo: 'corpo' }),
    secao({ id: 'historico', numero: '4.', titulo: 'HISTÓRICO', nivel: 1, estilo: 'secao' }),
    { tipo: 'prosa', slot: 'historico', estilo: 'corpo' },
    secao({ id: 'descritivo', numero: '5.', titulo: 'DESCRITIVO DA INSPEÇÃO', nivel: 1, estilo: 'secao' }),
    { tipo: 'prosa', slot: 'descritivo', estilo: 'corpo' },
    secao({ id: 'conclusao', numero: '6.', titulo: 'CONCLUSÃO', nivel: 1, estilo: 'secao' }),
    { tipo: 'prosa', slot: 'conclusao', estilo: 'corpo' },
    secao({ id: 'auto', numero: '7.', titulo: 'DOCUMENTOS LAVRADOS', nivel: 1, estilo: 'secao' }),
    p([slot('auto_infracao')], { estilo: 'resposta' }),
    secao({ id: 'anexos', numero: '8.', titulo: 'ANEXOS', nivel: 1, estilo: 'secao' }),
    p([slot('anexos')], { estilo: 'resposta' }),
    vazio(),
    { tipo: 'data_local', estilo: 'fim', alinhar: 'direita', trechos: [t('Município de Exemplo, '), slot('data_emissao'), t('.')] },
    vazio(), vazio(),
    {
      tipo: 'assinaturas', colunas: 2, estilo: 'fim', formato: { alinhar: 'centro' }, espacoAntes: [],
      entre: [],
      itens: [
        { linha: '______________________________', rotulos: [[t('Agente de fiscalização')]] },
        { linha: '______________________________', rotulos: [[t('Agente de fiscalização')]] },
      ],
    },

    // ---------------------------------------------------- anexo fotográfico
    { tipo: 'quebra' },
    titulo([n('ANEXO FOTOGRÁFICO')], { estilo: 'fim', alinhar: 'centro' }),
    vazio({ estilo: 'fim' }),
    {
      tipo: 'fotos', slot: 'fotos', colunas: 1, largura: cm(15.5), altura: cm(8.7), espacoV: 24,
      legenda: { prefixo: 'Foto', digitos: 2, separador: ' - ', final: '.', numero: { b: true }, estilo: 'legenda' },
    },
    {
      tipo: 'figura', slot: 'mapa', legendaSlot: 'mapa_legenda', numero: 1, largura: cm(15.5), altura: cm(11), espacoAntes: 24,
      legenda: { prefixo: 'Mapa', digitos: 2, separador: ' - ', final: '.', numero: { b: true }, estilo: 'legenda' },
    },
  ],

  slots: {
    numero: { tipo: 'escritorio', rotulo: 'número do relatório', exemplo: '001/2026' },
    processo: { tipo: 'escritorio', rotulo: 'processo', sugestoes: ['Não se aplica.'], exemplo: 'Não se aplica.' },
    data: { tipo: 'campo_app', rotulo: 'data', fonte: 'data_inicio', formato: 'data_curta', exemplo: '03/06/2026' },
    inicio: { tipo: 'campo_app', rotulo: 'hora de início', fonte: 'hora_inicio', formato: 'hora_h_min', exemplo: '09h:15min' },
    termino: { tipo: 'campo_app', rotulo: 'hora de término', fonte: 'hora_termino', formato: 'hora_h_min', exemplo: '10h:30min' },
    autuado_nome: { tipo: 'campo_app', rotulo: 'nome ou razão social', fonte: 'autuado_nome', formato: 'lista_e', sugestoes: ['Não identificado.'] },
    autuado_cpf: { tipo: 'campo_app', rotulo: 'CPF ou CNPJ', fonte: 'autuado_cpf_cnpj', formato: 'lista_e' },
    autuado_endereco: { tipo: 'campo_app', rotulo: 'endereço', fonte: 'autuado_endereco', formato: 'texto' },
    equipe: { tipo: 'campo_app', rotulo: 'equipe', fonte: 'equipe', formato: 'lista_e', exemplo: 'Ana Souza e Bruno Lima' },
    local: { tipo: 'campo_app', rotulo: 'local da inspeção', fonte: 'local', formato: 'texto', exemplo: 'Estrada Vicinal 3, km 12, zona rural.' },
    latitude: { tipo: 'campo_app', rotulo: 'latitude', fonte: 'coordenada', formato: 'latitude_gms', exemplo: `03° 10' 20.00"` },
    longitude: { tipo: 'campo_app', rotulo: 'longitude', fonte: 'coordenada', formato: 'longitude_gms', exemplo: `48° 50' 30.00"` },

    historico: {
      tipo: 'prosa', rotulo: 'Histórico: a redigir a partir das ocorrências', secao: '4. HISTÓRICO',
      fatos: { secoes: ['objetivo'], app: ['data_inicio', 'ordem_fiscalizacao', 'alerta', 'categoria'] },
      guia: {
        oQue: 'O que levou a equipe ao local: a origem da demanda (denúncia, alerta de desmatamento, ordem de fiscalização) e o dia da ida a campo. O que se viu no local fica para o Descritivo.',
        paragrafos: [1, 1], palavras: [25, 70],
        tom: 'Terceira pessoa, pretérito perfeito, registro formal de servidor público.',
        aberturas: [
          'No dia [data por extenso], os agentes de fiscalização desta Secretaria dirigiram-se ao local a fim de verificar [a demanda].',
          'Em razão do alerta de [categoria] nº [número], os agentes de fiscalização desta Secretaria dirigiram-se ao local no dia [data por extenso].',
        ],
        citar: 'Data por extenso. Documento de origem pelo nome e número, só como está nos fatos; o que faltar entra como lacuna entre colchetes ("[documento de origem da demanda]").',
        nunca: [
          'descrever o que foi encontrado no local (é do Descritivo)',
          'inventar número, protocolo ou data que não esteja nos fatos',
          'citar lei, qualificar a conduta ou apontar responsável',
          'copiar o exemplo: ele mostra o jeito de escrever, não o caso',
        ],
        exemplos: [
          'No dia 2 de março de 2026, em razão do alerta de desmatamento nº 1234, os agentes de fiscalização desta Secretaria dirigiram-se ao local a fim de verificar a supressão de vegetação apontada.',
        ],
      },
    },
    descritivo: {
      tipo: 'prosa', rotulo: 'Descritivo da inspeção: a redigir a partir das ocorrências', secao: '5. DESCRITIVO DA INSPEÇÃO',
      fatos: { secoes: ['localizacao', 'constatacoes'], app: ['hora_inicio', 'hora_termino', 'local', 'area_ha'] },
      guia: {
        oQue: 'A inspeção em ordem cronológica: a chegada, o que a equipe fez, o que encontrou e a hora em que a vistoria se encerrou.',
        paragrafos: [2, 5], palavras: [35, 110],
        tom: 'Terceira pessoa, pretérito, narrativa sóbria, um acontecimento por parágrafo. Relato de terceiros entra como relato, nunca como fato apurado.',
        aberturas: [
          'Por volta das [hora], os agentes chegaram ao local com o objetivo de verificar [a demanda].',
          'Durante a vistoria, [o que a equipe constatou].',
          'A vistoria foi encerrada por volta das [hora].',
        ],
        citar: 'Hora como "09h15min". Área em hectares com vírgula ("4,2 ha"). Coordenada só se o fato trouxer.',
        nunca: [
          'concluir se houve infração ou enquadrar em lei (é da Conclusão)',
          'inventar hora, área, nome, fala ou ação que não esteja nos fatos',
          'copiar os exemplos',
        ],
        exemplos: [
          'Por volta das 09h15min, os agentes chegaram ao local com o objetivo de verificar a supressão de vegetação apontada pelo alerta.',
          'Durante a vistoria, a equipe percorreu a área e constatou a retirada recente de vegetação nativa em cerca de 4,2 ha, com restos de madeira empilhados junto à estrada.',
          'A vistoria foi encerrada por volta das 10h30min.',
        ],
      },
    },
    conclusao: {
      tipo: 'prosa', rotulo: 'Conclusão: a redigir a partir das ocorrências', secao: '6. CONCLUSÃO',
      fatos: { secoes: ['conclusoes'], app: ['documentos_lavrados', 'autos_de_infracao', 'termos_de_embargo'] },
      guia: {
        oQue: 'O desfecho: os documentos lavrados no local, com número, e o encaminhamento. O que é decisão do escritório e não está nos fatos entra como lacuna ("[encaminhamento]").',
        paragrafos: [1, 2], palavras: [25, 90],
        tom: 'Formal e impessoal, pretérito, frases que registram atos, sem juízo.',
        aberturas: [
          'Diante do constatado, foi lavrado o [documento] nº [número].',
          'O caso foi encaminhado a [destino].',
        ],
        citar: 'Documento lavrado com tipo e número, como o fato traz. Lei, artigo e valor só se estiverem nos fatos.',
        nunca: [
          'citar lei, artigo, prazo ou multa que não esteja nos fatos',
          'decidir encaminhamento que não esteja nos fatos (é lacuna)',
          'repetir o Descritivo',
          'copiar o exemplo',
        ],
        exemplos: [
          'Diante do constatado, foi lavrado o Auto de Infração nº 0001/2026 e a área foi embargada pelo Termo de Embargo nº 0001/2026. O caso segue para análise do setor jurídico.',
        ],
      },
    },
    auto_infracao: { tipo: 'campo_app', rotulo: 'documentos lavrados', fonte: 'autos_de_infracao', formato: 'lista_e', sugestoes: ['Nenhum.'], exemplo: 'Nenhum.' },
    anexos: { tipo: 'escritorio', rotulo: 'anexos', sugestoes: ['Anexo fotográfico.', 'Nenhum.'], exemplo: 'Anexo fotográfico.' },
    data_emissao: { tipo: 'campo_app', rotulo: 'data de emissão', fonte: 'data_emissao', formato: 'data_extenso', exemplo: '10 de junho de 2026' },
    fotos: { tipo: 'fotos', rotulo: 'Fotos das ocorrências', secao: 'ANEXO FOTOGRÁFICO' },
    mapa: { tipo: 'escritorio', rotulo: 'Mapa de localização (imagem do escritório)' },
    mapa_legenda: { tipo: 'escritorio', rotulo: 'título do mapa', exemplo: 'Mapa de localização da área vistoriada' },
  },
}
