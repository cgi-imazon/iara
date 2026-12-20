// Modelo de DEMONSTRAÇÃO dos recursos do formato que Tailândia não usa e os
// outros três papéis usam. Não é papel de secretaria nenhuma e não entra no
// registro (`index.ts`): serve ao teste e de exemplo para quem for escrever
// Altamira, Paragominas e Ulianópolis.
//
//   - cabeçalho em tabela com logo, slot e "Página X de Y" (Paragominas)
//   - moldura de cantos arredondados e faixa de duas cores com texto (Ulianópolis)
//   - marca d'água atrás do texto e filete em degradê (Altamira)
//   - moldura da página
//   - barra de título sombreada, com e sem borda (Ulianópolis)
//   - índice como TEXTO FIXO, com tabulação direita e pontilhado (Ulianópolis)
//   - caixa de bordas que atravessa página (Paragominas)
//   - lista do escritório repetida em parágrafos e em linhas de tabela, com
//     trechos em vermelho e linha de TOTAL (a multa de Ulianópolis)
//   - célula com hachura (legenda do mapa de Ulianópolis)
//   - grade de fotos 2 x N com borda, foto recortada para encher a célula e
//     numeração a partir de 2 (Altamira); grade sem legenda só de retratos

import type { Modelo } from './tipos.ts'
import { celula, fio, grade, linha, n, p, secao, slot, t, tab, vazio } from './construir.ts'

const mm = (v: number) => Math.round((v * 72 / 25.4) * 100) / 100
const VERMELHO = 'C00000'

export const recursos: Modelo = {
  id: 'recursos',
  municipio: 'Demonstração',
  orgao: 'Secretaria de Demonstração',
  nome: 'Relatório de demonstração dos recursos do formato',
  original: '(nenhum)',
  versao: 1,
  pagina: {
    largura: mm(210), altura: mm(297),
    margens: { topo: mm(47), direita: mm(12), base: mm(27), esquerda: mm(19) },
    cabecalho: mm(5), rodape: mm(9),
    borda: { topo: fio(0.5), base: fio(0.5), esquerda: fio(0.5), direita: fio(0.5), distancia: 18 },
  },
  estilos: {
    padrao: { texto: { fonte: 'Cambria', tam: 12 }, entrelinha: 1 },
    barra: { alinhar: 'centro', fundo: 'EBD7AA', recuo: { esquerda: -3, direita: -3 }, texto: { b: true, caixaAlta: true } },
    indice: { entrelinha: 1.5, tabs: [{ pos: mm(179), tipo: 'direita', guia: 'pontos' }], texto: { tam: 10 } },
    tabela: { entrelinha: 1, texto: { tam: 9 } },
  },
  marcaDagua: { tipo: 'imagem', src: 'modelos/exemplo/brasao.png', alt: 'marca d\'água', largura: mm(91), altura: mm(104),
    flutuante: { x: mm(59.5), y: mm(94), atras: true, opacidade: 0.15 } },
  cabecalho: [
    { tipo: 'forma', x: mm(10.7), y: mm(5), largura: mm(190.6), altura: mm(21), raio: mm(4), traco: { estilo: 'simples', espessura: 2.25, cor: '333333' } },
    {
      tipo: 'tabela', alinhar: 'centro', colunas: [mm(20.2), mm(140), mm(20.2)],
      bordas: { topo: fio(1.5), base: fio(1.5), esquerda: fio(1.5), direita: fio(1.5), dentroH: fio(0.5), dentroV: fio(0.5) },
      linhas: [
        linha([
          celula(1, [{ tipo: 'imagem', src: 'modelos/exemplo/logo.png', alt: 'logo', largura: mm(15), altura: mm(4.8), alinhar: 'centro' }], { mesclarV: 'inicio' }),
          celula(1, [p([n('SECRETARIA DE DEMONSTRAÇÃO')], { alinhar: 'centro', texto: { fonte: 'Times New Roman', tam: 11 } })], { valign: 'centro' }),
          celula(1, [vazio()], { mesclarV: 'inicio' }),
        ], { altura: mm(9.6) }),
        linha([
          celula(1, [vazio()], { mesclarV: 'continua' }),
          celula(1, [p([n('RELATÓRIO Nº '), slot('numero', { b: true })], { alinhar: 'centro', texto: { fonte: 'Arial', tam: 11 } })]),
          celula(1, [p([n('Página '), { campo: 'pagina', b: true }, n(' de '), { campo: 'paginas', b: true }], { alinhar: 'centro', texto: { fonte: 'Arial', tam: 7 } })], { mesclarV: 'continua', valign: 'base' }),
        ], { altura: mm(5.9) }),
      ],
    },
  ],
  rodape: [
    { tipo: 'forma', x: mm(13), y: mm(276.7), largura: mm(94), altura: mm(11.3), fundo: { faixas: [{ cor: '4472C4', ate: 0.52 }, { cor: 'EE3B4B', ate: 1 }] },
      valign: 'centro', margem: 1, paragrafos: [
        p([n('Rua das Palmeiras n° 100, Centro')], { alinhar: 'centro', texto: { fonte: 'Arial Narrow', tam: 10, cor: 'FFFFFF' } }),
        p([n('Fone: (00) 0000-0000   e-mail: contato@exemplo.invalid')], { alinhar: 'centro', texto: { fonte: 'Arial Narrow', tam: 10, cor: 'FFFFFF' } }),
      ] },
    { tipo: 'forma', x: 0, y: mm(292), largura: mm(205), altura: mm(0.5), fundo: { degrade: ['79B3CC', '82A08E'] } },
    p([t('Página '), { campo: 'pagina', b: true }, t(' de '), { campo: 'paginas', b: true }], { alinhar: 'direita', texto: { fonte: 'Calibri', tam: 10, cor: 'A6A6A6' } }),
  ],
  corpo: [
    p([t('1. ÍNDICE')], { estilo: 'barra' }),
    p([t('OBJETIVO'), tab, t('1.1')], { estilo: 'indice' }),
    p([t('HISTÓRICO'), tab, t('02')], { estilo: 'indice' }),
    vazio(),
    secao({ id: 'objetivo', numero: '1.1.', titulo: 'OBJETIVO', nivel: 1, estilo: 'barra', bordas: { topo: fio(0.5), base: fio(0.5), esquerda: fio(0.5), direita: fio(0.5) } }),
    {
      tipo: 'caixa', afastamento: 4, bordas: { topo: fio(0.5), base: fio(0.5), esquerda: fio(0.5), direita: fio(0.5) },
      blocos: [
        secao({ id: 'historico', numero: '02.', titulo: 'HISTÓRICO', nivel: 1, texto: { b: true } }),
        { tipo: 'prosa', slot: 'historico', alinhar: 'justificado', entrelinha: 1.5, recuo: { primeira: mm(12.5) } },
      ],
    },
    vazio(),
    { tipo: 'repetir', slot: 'multa', blocos: [
      p([t('Pela infração '), slot('multa.tipificacao'), t(': multa de '), slot('multa.valor', { cor: VERMELHO }), t(';', { cor: VERMELHO })], { alinhar: 'justificado', recuo: { esquerda: mm(10.5), direita: mm(22.5) }, depois: 12 }),
    ] },
    {
      tipo: 'tabela', estilo: 'tabela', bordas: grade(0.5), colunas: [mm(59.5), mm(67), mm(42.5)],
      linhas: [
        linha([celula(3, [p([slot('imovel', { b: true, caixaAlta: true })], { alinhar: 'centro' })], { fundo: 'D9D9D9' })]),
        linha([
          celula(1, [p([slot('multa.artigo')])]),
          celula(1, [p([slot('multa.unitario')], { alinhar: 'centro' })]),
          celula(1, [p([slot('multa.valor')], { alinhar: 'centro' })]),
        ], { repetir: 'multa' }),
        linha([
          celula(1, [p([n('TOTAL')], { alinhar: 'centro' })], { fundo: 'D9D9D9' }),
          celula(2, [p([slot('multa_total', { b: true, cor: VERMELHO })], { alinhar: 'centro' })], { fundo: 'D9D9D9' }),
        ]),
        linha([
          celula(1, [vazio()], { fundo: 'E8394A', hachura: { tipo: 'diagonal', cor: 'FFFFFF' } }),
          celula(2, [p([t('QUEIMA AREA FLORESTA –21,1500hectares')], { texto: { fonte: 'Calibri', tam: 10, b: true } })]),
        ]),
      ],
    },
    { tipo: 'quebra' },
    p([n('RELATÓRIO FOTOGRÁFICO')], { alinhar: 'centro', texto: { tam: 14 } }),
    { tipo: 'fotos', slot: 'fotos', colunas: 2, largura: mm(85), altura: mm(58), ajuste: 'cobrir', orientacao: 'paisagem', numeroInicial: 2,
      grade: grade(0.5), alturaLinha: mm(68),
      legenda: { prefixo: 'Figura', digitos: 1, separador: ' - ', final: '.', formato: { alinhar: 'centro', antes: 8, texto: { fonte: 'Times New Roman', tam: 9 } } } },
    { tipo: 'fotos', slot: 'fotos', colunas: 3, largura: mm(45), altura: mm(60), orientacao: 'retrato', espacoH: mm(9.5), espacoV: mm(4) },
  ],
  slots: {
    numero: { tipo: 'escritorio', rotulo: 'nº do relatório' },
    historico: { tipo: 'prosa', rotulo: 'Histórico: a redigir', secao: '02. HISTÓRICO' },
    multa: { tipo: 'escritorio', rotulo: 'infrações e valores', lista: {
      tipificacao: { rotulo: 'tipificação' }, artigo: { rotulo: 'artigo' }, unitario: { rotulo: 'valor por hectare' }, valor: { rotulo: 'valor' },
    } },
    multa_total: { tipo: 'escritorio', rotulo: 'total' },
    imovel: { tipo: 'escritorio', rotulo: 'nome do imóvel' },
    fotos: { tipo: 'fotos', rotulo: 'Fotos das ocorrências' },
  },
}
