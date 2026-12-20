// Ícones da direção Orvalho da Mata, na MESMA fonte que o canvas do Claude
// Design: Material Symbols Outlined.
//
// Até 21/08 o aplicativo usava o `MaterialIcons` do @expo/vector-icons, que só
// existe na versão sólida. O canvas desenha 55 dos seus 64 ícones vazados, e
// preenchidos só os 9 em que o preenchimento carrega significado (aba ativa,
// estado da fila, alvo no mapa). O resultado no aparelho foi uma tela muito
// mais pesada e mais verde que o desenho: a cor estava certa, a massa não.
//
// Por isso o padrão aqui é vazado, e `preenchido` é escolha explícita. Quando
// preenchido, caímos no MaterialIcons, que é o mesmo desenho do Material
// Symbols com o eixo FILL em 1 (o React Native não sabe variar eixo de fonte
// variável, então são dois arquivos).
//
// Traço grosso e tamanho mínimo de 20px: ícone fino some na tela sob sol.
// Regra do canvas: na lista principal, ícone sempre com rótulo ao lado.
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { StyleSheet, Text } from 'react-native';

import { cores } from '../tema';
import { NomeSimbolo, SIMBOLOS } from './simbolos';

export type NomeIcone = NomeSimbolo;

interface Props {
  nome: NomeIcone;
  cor?: string;
  tamanho?: number;
  preenchido?: boolean;
}

export default function Icone({
  nome,
  cor = cores.sobreSuperficie,
  tamanho = 24,
  preenchido = false,
}: Props) {
  if (preenchido) {
    // MaterialIcons nomeia em kebab-case o que o Material Symbols nomeia com
    // sublinhado. A tradução é mecânica e cobre todos os ícones que o
    // aplicativo preenche.
    const legado = nome.replace(/_/g, '-') as never;
    return <MaterialIcons name={legado} size={tamanho} color={cor} />;
  }

  return (
    <Text
      allowFontScaling={false}
      style={[
        estilos.simbolo,
        // lineHeight igual ao tamanho: sem isso o Android reserva a entrelinha
        // da fonte e o ícone fica descolado do texto ao lado
        { color: cor, fontSize: tamanho, lineHeight: tamanho, width: tamanho, height: tamanho },
      ]}
    >
      {SIMBOLOS[nome]}
    </Text>
  );
}

const estilos = StyleSheet.create({
  simbolo: {
    fontFamily: 'MaterialSymbolsOutlined_400Regular',
    textAlign: 'center',
    textAlignVertical: 'center',
  },
});

// Ícone dentro de um quadrado de cor: o bloco que abre cada linha de opção,
// cada item da fila e cada grupo dos ajustes.
export function IconeEmQuadro({
  nome,
  cor = cores.primaria,
  fundo = cores.superficieBaixa,
  tamanho = 44,
  raioCaixa = 10,
  tamanhoIcone,
  preenchido = false,
}: {
  nome: NomeIcone;
  cor?: string;
  fundo?: string;
  tamanho?: number;
  raioCaixa?: number;
  tamanhoIcone?: number;
  preenchido?: boolean;
}) {
  return (
    <Text
      style={{
        width: tamanho,
        height: tamanho,
        borderRadius: raioCaixa,
        backgroundColor: fundo,
        textAlign: 'center',
        textAlignVertical: 'center',
        lineHeight: tamanho,
      }}
    >
      <Icone
        nome={nome}
        cor={cor}
        tamanho={tamanhoIcone ?? Math.round(tamanho * 0.52)}
        preenchido={preenchido}
      />
    </Text>
  );
}
