// "Registrar o quê?", agora como folha que sobe de dentro da ocorrência.
//
// Era uma tela empilhada; virou folha em 22/08 porque registrar é um gesto de
// três segundos no meio da linha do tempo, e trocar de tela para isso fazia o
// fiscal perder de vista o que já tinha registrado.
//
// A lista traz TUDO que compõe uma ocorrência, e não só as mídias: área
// estimada e CAR estavam escondidos na ficha, numa tela que quase ninguém
// abria, e por isso toda ocorrência subia sem os dois. Aqui eles são o que
// sempre foram: mais uma coisa que se registra em campo.
//
// Sem subtítulo em cada linha, de propósito. A explicação sob o rótulo era
// leitura obrigatória para uma escolha que o fiscal já sabe fazer, e empurrava
// metade das opções para fora da folha.
//
// Os atalhos "Notificação" e "Auto de infração" saíram: os dois já são o que
// "Documento que eu lavrei" abre, com o tipo escolhido lá dentro.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { cores, espacamento, raio, tipografia } from '../tema';
import Folha from './Folha';
import Icone, { NomeIcone } from './Icone';

export type AcaoRegistro = 'foto' | 'documento' | 'nota' | 'audio' | 'ponto' | 'area' | 'car';

interface Opcao {
  chave: AcaoRegistro;
  titulo: string;
  icone: NomeIcone;
}

const OPCOES: Opcao[] = [
  { chave: 'foto', titulo: 'Foto', icone: 'photo_camera' },
  { chave: 'documento', titulo: 'Documento que eu lavrei', icone: 'description' },
  { chave: 'nota', titulo: 'Nota escrita', icone: 'edit_note' },
  { chave: 'audio', titulo: 'Áudio', icone: 'mic' },
  { chave: 'ponto', titulo: 'Ponto', icone: 'location_on' },
  { chave: 'area', titulo: 'Área estimada', icone: 'crop_free' },
  { chave: 'car', titulo: 'Registro CAR', icone: 'folder' },
];

interface Props {
  visivel: boolean;
  /** Rótulo alternativo para uma opção, ex.: "Marcando o ponto...". */
  rotulos?: Partial<Record<AcaoRegistro, string>>;
  /** Opções que não se oferecem, ex.: o cabeçalho de ocorrência de outro fiscal. */
  ocultas?: AcaoRegistro[];
  aoEscolher: (acao: AcaoRegistro) => void;
  aoFechar: () => void;
}

export default function FolhaRegistrar({ visivel, rotulos, ocultas, aoEscolher, aoFechar }: Props) {
  return (
    <Folha
      visivel={visivel}
      titulo="Registrar o quê?"
      aoFechar={aoFechar}
      testID="folha-registrar"
    >
      {OPCOES.filter((o) => !ocultas?.includes(o.chave)).map((o) => (
        <Pressable
          key={o.chave}
          onPress={() => aoEscolher(o.chave)}
          accessibilityRole="button"
          testID={`registrar-${o.chave}`}
          style={({ pressed }) => [estilos.opcao, pressed && estilos.opcaoPressionada]}
        >
          <View style={estilos.quadro}>
            <Icone nome={o.icone} cor={cores.primaria} tamanho={23} />
          </View>
          <Text style={estilos.titulo}>{rotulos?.[o.chave] ?? o.titulo}</Text>
          <Icone nome="chevron_right" cor={cores.sobreSuperficieSuave} tamanho={20} />
        </Pressable>
      ))}
    </Folha>
  );
}

const estilos = StyleSheet.create({
  opcao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.grande,
    paddingHorizontal: 14,
    minHeight: espacamento.alvoCampo,
  },
  opcaoPressionada: { backgroundColor: cores.superficieBaixa },
  quadro: {
    width: 40,
    height: 40,
    borderRadius: raio.medio,
    backgroundColor: cores.superficieBaixa,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titulo: { ...tipografia.rotulo, flex: 1, color: cores.sobreSuperficie },
});
