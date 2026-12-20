// Caixa do que foi tocado no mapa: alerta, imóvel do CAR, embargo ou
// desembargo. Variação V2 de uxui/redesign-iara/caixa-do-alerta.html
// (escolhida em 03/12/2026): rótulo e fechar no topo, o nome como título, os
// achados em etiquetas e os dados numa tabela de rótulo e valor.
//
// ⚠ Sem caixa com tarja colorida à esquerda: a cor de um achado mora só na
// etiqueta. Toda linha começa com maiúscula; código (CAR, número) em fonte de
// dado, o resto em Mulish.
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { cores, espacamento, raio, tipografia } from '../tema';
import Icone from './Icone';
import type { Etiqueta, LinhaDaTabela, TomEtiqueta } from '../mapa/fichaDoAlerta';

const TOM: Record<TomEtiqueta, { fundo: string; texto: string }> = {
  agrava: { fundo: cores.erroContainer, texto: cores.sobreErroContainer },
  feito: { fundo: cores.secundariaContainer, texto: cores.sobreSecundariaContainer },
  atencao: { fundo: cores.avisoContainer, texto: cores.sobreAvisoContainer },
  contexto: { fundo: cores.superficieBaixa, texto: cores.sobreSuperficieVariante },
};

interface Props {
  /** "Alerta DETER", "Imóvel (CAR)", "Embargo" */
  rotulo: string;
  /** número ao lado do rótulo, em fonte de dado (o id do alerta) */
  codigo?: string;
  titulo: string;
  etiquetas?: Etiqueta[];
  linhas: LinhaDaTabela[];
  aoFechar: () => void;
  testIDFechar?: string;
  /** o botão de ação, quando houver */
  children?: ReactNode;
}

export default function CaixaDoAlvo({
  rotulo,
  codigo,
  titulo,
  etiquetas = [],
  linhas,
  aoFechar,
  testIDFechar,
  children,
}: Props) {
  return (
    <View style={estilos.caixa}>
      <View style={estilos.topo}>
        <Text style={estilos.rotulo} numberOfLines={1}>
          {rotulo}
          {codigo ? <Text style={estilos.codigoRotulo}> · {codigo}</Text> : null}
        </Text>
        <Pressable
          onPress={aoFechar}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Fechar"
          testID={testIDFechar}
        >
          <Icone nome="close" cor={cores.sobreSuperficieVariante} tamanho={22} />
        </Pressable>
      </View>
      <Text style={estilos.titulo} accessibilityRole="header">
        {titulo}
      </Text>
      {etiquetas.length > 0 ? (
        <View style={estilos.etiquetas}>
          {etiquetas.map((e) => (
            <View
              key={e.frase}
              style={[estilos.etiqueta, { backgroundColor: TOM[e.tom].fundo }]}
              accessible
              accessibilityLabel={e.frase}
            >
              <Icone nome={e.icone} cor={TOM[e.tom].texto} tamanho={16} />
              <Text style={[estilos.etiquetaTexto, { color: TOM[e.tom].texto }]}>{e.texto}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <ScrollView style={estilos.tabela}>
        {linhas.map((l) => (
          <View key={l.rotulo} style={estilos.linha}>
            <Text style={estilos.chave}>{l.rotulo}</Text>
            <View style={estilos.valorCaixa}>
              <Text style={l.codigo ? estilos.valorCodigo : estilos.valor} selectable={l.codigo}>
                {l.valor}
              </Text>
              {l.nota ? <Text style={estilos.nota}>{l.nota}</Text> : null}
            </View>
          </View>
        ))}
      </ScrollView>
      {children ? <View style={estilos.acao}>{children}</View> : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: {
    backgroundColor: cores.superficieMinima,
    borderRadius: raio.folha + 4,
    paddingTop: 12,
    paddingBottom: espacamento.pilha,
    paddingHorizontal: 18,
  },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rotulo: { ...tipografia.secao, color: cores.sobreSuperficieVariante, flex: 1 },
  codigoRotulo: {
    fontFamily: tipografia.dadoP.fontFamily,
    letterSpacing: 0,
    textTransform: 'none',
  },
  titulo: {
    ...tipografia.tituloSerifP,
    fontSize: 21,
    lineHeight: 26,
    color: cores.sobreSuperficie,
    marginTop: 4,
    marginBottom: 10,
  },
  etiquetas: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  etiqueta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 30,
    paddingLeft: 9,
    paddingRight: 11,
    borderRadius: 15,
  },
  etiquetaTexto: { ...tipografia.rotuloP, fontSize: 14 },
  tabela: { maxHeight: 200, flexGrow: 0 },
  linha: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: cores.contornoVariante,
  },
  chave: { ...tipografia.corpoP, fontSize: 15.5, color: cores.sobreSuperficieVariante },
  valorCaixa: { flexShrink: 1, alignItems: 'flex-end' },
  valor: { ...tipografia.rotulo, fontSize: 15.5, color: cores.sobreSuperficie, textAlign: 'right' },
  valorCodigo: {
    ...tipografia.dadoP,
    fontSize: 13.5,
    color: cores.sobreSuperficie,
    textAlign: 'right',
  },
  nota: {
    ...tipografia.apoio,
    fontSize: 13.5,
    color: cores.sobreSuperficieVariante,
    textAlign: 'right',
    marginTop: 2,
  },
  acao: { marginTop: 10 },
});
