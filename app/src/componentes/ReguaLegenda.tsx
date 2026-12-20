// Legenda do mapa como régua recolhida no pé do mapa (Flávio, 19/10/2026;
// escolhida entre duas no simulador `legenda-do-mapa-regua.html`).
//
// Antes a legenda do CAR ficava aberta embaixo dos chips, no meio do mapa, e
// cobria justamente o que se queria ver. Recolhida, a régua mostra só as cores
// das camadas ligadas; o toque abre uma folha de baixo para cima com os nomes,
// em duas colunas, uma seção por camada. A mesma translucidez dos chips.
//
// Cor sem legenda é enfeite (decisão de 21/08): toda cor desenhada no mapa
// precisa ter linha aqui enquanto a camada estiver ligada.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { cores, raio, tipografia } from '../tema';
import Icone from './Icone';

export type ItemLegenda = {
  rotulo: string;
  cor: string;
  // como a cor aparece no mapa: contorno de polígono, área cheia, ponto ou linha
  forma: 'contorno' | 'cheio' | 'circulo' | 'linha';
};

export type SecaoLegenda = { titulo: string; itens: ItemLegenda[] };

interface Props {
  secoes: SecaoLegenda[];
  /** Distância do pé da tela até a barra de abas. */
  baixo: number;
}

// Cor quase branca (o alerta, o limite) some no papel claro da legenda.
function ehClara(cor: string): boolean {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(cor);
  if (!m) return false;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.85;
}

// A amostra é como no simulador aprovado (`legenda-do-mapa-regua.html`):
// contorno de 2 px na cor da camada, SEM fundo, direto no papel; área cheia
// leva a cor translúcida por dentro. Cor clara ganha um anel cinza fino (o
// mesmo recurso da web para o ponto branco), senão sumiria no papel.
function Amostra({ item, pequena = false }: { item: ItemLegenda; pequena?: boolean }) {
  const lado = pequena ? 10 : 13;
  const raio = item.forma === 'circulo' ? lado / 2 : item.forma === 'linha' ? 2 : 2;
  const desenho =
    item.forma === 'linha' ? (
      <View style={[estilos.linhaAmostra, { width: lado + 4, backgroundColor: item.cor }]} />
    ) : (
      <View
        style={{
          width: lado,
          height: lado,
          borderWidth: 2,
          borderColor: item.cor,
          borderRadius: raio,
          // 'AA' = 67% de opacidade, o mesmo do simulador
          backgroundColor: item.forma === 'contorno' ? 'transparent' : `${item.cor}AA`,
        }}
      />
    );
  if (!ehClara(item.cor)) return desenho;
  return <View style={[estilos.anel, { borderRadius: raio + 1 }]}>{desenho}</View>;
}

export default function ReguaLegenda({ secoes, baixo }: Props) {
  const [aberta, setAberta] = useState(false);
  const itens = secoes.flatMap((s) => s.itens);
  if (itens.length === 0) return null;

  if (!aberta) {
    return (
      <Pressable
        onPress={() => setAberta(true)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="Abrir a legenda do mapa"
        testID="regua-legenda"
        style={({ pressed }) => [estilos.regua, { bottom: baixo + 52 }, pressed && { opacity: 0.8 }]}
      >
        <View style={estilos.amostras}>
          {itens.map((item) => (
            <Amostra key={item.rotulo} item={item} pequena />
          ))}
        </View>
        <Text style={estilos.reguaTexto}>Legenda</Text>
        {/* seta para cima: a folha abre para cima */}
        <View style={estilos.setaParaCima}>
          <Icone nome="expand_more" cor={cores.sobreSuperficie} tamanho={20} />
        </View>
      </Pressable>
    );
  }

  return (
    <View style={[estilos.folha, { bottom: baixo }]} testID="folha-legenda">
      <Pressable
        onPress={() => setAberta(false)}
        accessibilityRole="button"
        accessibilityLabel="Fechar a legenda"
        testID="fechar-legenda"
        style={estilos.cabecalho}
        hitSlop={8}
      >
        <View style={estilos.alca} />
        <View style={estilos.cabecalhoLinha}>
          <Text style={estilos.titulo}>Legenda</Text>
          <Icone nome="close" cor={cores.sobreSuperficie} tamanho={20} />
        </View>
      </Pressable>
      {secoes
        .filter((s) => s.itens.length > 0)
        .map((s) => (
          <View key={s.titulo} style={estilos.secao}>
            <Text style={estilos.secaoTitulo}>{s.titulo}</Text>
            <View style={estilos.grade}>
              {s.itens.map((item) => (
                <View key={item.rotulo} style={estilos.item}>
                  <Amostra item={item} />
                  <Text style={estilos.itemTexto}>{item.rotulo}</Text>
                </View>
              ))}
            </View>
          </View>
        ))}
    </View>
  );
}

// Mesma translucidez dos chips sobre o mapa (`Chip`, `sobreMapa`) na régua.
// A folha aberta é mais opaca: no simulador o fundo tinha desfoque
// (backdrop-filter), que o Android não tem sem módulo nativo, e sem ele o
// satélite atravessava o texto (visto no M52 em 19/10).
const PAPEL_TRANSLUCIDO = 'rgba(250,248,242,0.80)';
const PAPEL_DA_FOLHA = 'rgba(250,248,242,0.90)';

const estilos = StyleSheet.create({
  regua: {
    position: 'absolute',
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: raio.total,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.55)',
    backgroundColor: PAPEL_TRANSLUCIDO,
  },
  amostras: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  reguaTexto: { ...tipografia.rotuloP, color: cores.sobreSuperficie },
  setaParaCima: { transform: [{ rotate: '180deg' }] },
  folha: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: PAPEL_DA_FOLHA,
    borderTopLeftRadius: raio.folha,
    borderTopRightRadius: raio.folha,
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 8,
  },
  cabecalho: { paddingTop: 6 },
  alca: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(35,60,49,0.25)',
    marginBottom: 6,
  },
  cabecalhoLinha: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titulo: { ...tipografia.rotuloP, color: cores.sobreSuperficie },
  secao: { gap: 4 },
  secaoTitulo: { ...tipografia.apoio, color: cores.sobreSuperficieVariante, textTransform: 'uppercase' },
  grade: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 },
  item: { width: '50%', flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 8 },
  itemTexto: { ...tipografia.apoio, color: cores.sobreSuperficie, flexShrink: 1 },
  linhaAmostra: { height: 4, borderRadius: 2 },
  // anel por fora da amostra clara; `outline` não existe no React Native
  anel: { borderWidth: 1, borderColor: '#B0B4B0' },
});
