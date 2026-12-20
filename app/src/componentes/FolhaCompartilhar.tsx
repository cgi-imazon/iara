// "Compartilhar" da ocorrência: o pacote inteiro ou uma mídia sozinha.
//
// A escolha existe porque as duas coisas servem a conversas diferentes. O
// PACOTE (.zip com `resumo.txt`) é o que se manda para quem vai trabalhar o
// caso: chega explicado, com a ficha em texto ao lado dos arquivos. Uma foto
// sozinha é o que se manda no grupo do WhatsApp para dizer "olha isso agora",
// e mandá-la dentro de um zip seria hostil.
//
// A folha não gera nada sozinha: ela devolve a escolha e quem monta o arquivo
// é a tela, que tem os dados. Montar zip demora, e o estado de "preparando"
// tem que aparecer no lugar de onde o toque saiu.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Evidencia } from '../bd/evidencias';
import { cores, espacamento, raio, tipografia } from '../tema';
import Folha from './Folha';
import Icone, { NomeIcone } from './Icone';

/** O que o fiscal escolheu compartilhar. */
export type EscolhaCompartilhar =
  | { tipo: 'pacote' }
  | { tipo: 'resumo' }
  | { tipo: 'grupo'; midia: TipoDeMidia };

export type TipoDeMidia = 'foto' | 'audio' | 'documento';

interface Props {
  visivel: boolean;
  evidencias: Evidencia[];
  /** Rótulo do item que está sendo preparado agora, para a folha dizer isso. */
  preparando: string | null;
  aoEscolher: (escolha: EscolhaCompartilhar) => void;
  aoFechar: () => void;
}

// Por GRUPO, e não item a item (Flávio, 23/08). "Foto 1" e "Foto 2" não dizem
// nada a quem está com o aparelho na mão: ninguém sabe qual é qual sem abrir.
// Quem quer uma foto específica manda ela da linha do tempo, que tem a
// miniatura à vista.
const GRUPOS: { midia: TipoDeMidia; icone: NomeIcone; um: string; varios: string }[] = [
  { midia: 'foto', icone: 'photo_camera', um: 'A foto', varios: 'As fotos' },
  { midia: 'audio', icone: 'mic', um: 'O áudio', varios: 'Os áudios' },
  { midia: 'documento', icone: 'description', um: 'A página do documento', varios: 'As páginas dos documentos' },
];

export default function FolhaCompartilhar({
  visivel,
  evidencias,
  preparando,
  aoEscolher,
  aoFechar,
}: Props) {
  // ponto marcado não tem arquivo: ele viaja no resumo, e não como mídia
  const comArquivo = evidencias.filter((e) => e.uri !== '');
  const contagem: Record<string, number> = {};

  return (
    <Folha visivel={visivel} titulo="Compartilhar" aoFechar={aoFechar} testID="folha-compartilhar">
      <Opcao
        icone="folder_zip"
        titulo="Tudo, em um pacote"
        sub={`.zip com resumo.txt e ${comArquivo.length} ${
          comArquivo.length === 1 ? 'arquivo' : 'arquivos'
        }`}
        carregando={preparando === 'pacote'}
        aoTocar={() => aoEscolher({ tipo: 'pacote' })}
        testID="compartilhar-pacote"
      />

      <Opcao
        icone="description"
        titulo="Só o resumo"
        sub="a ficha em texto, sem os arquivos"
        carregando={preparando === 'resumo'}
        aoTocar={() => aoEscolher({ tipo: 'resumo' })}
        testID="compartilhar-resumo"
      />

      {GRUPOS.some((g) => comArquivo.some((e) => e.tipo === g.midia)) ? (
        <Text style={estilos.secao}>Só as mídias</Text>
      ) : null}

      {GRUPOS.map((grupo) => {
        const desteTipo = comArquivo.filter((e) => e.tipo === grupo.midia);
        if (desteTipo.length === 0) return null;
        const um = desteTipo.length === 1;
        return (
          <Opcao
            key={grupo.midia}
            icone={grupo.icone}
            titulo={um ? grupo.um : `${grupo.varios} (${desteTipo.length})`}
            // soltos, nunca em zip: é assim que chegam como fotos na conversa
            sub={um ? 'vai como o arquivo que é' : 'vão soltos, como arquivos'}
            carregando={preparando === grupo.midia}
            aoTocar={() => aoEscolher({ tipo: 'grupo', midia: grupo.midia })}
            testID={`compartilhar-${grupo.midia}s`}
          />
        );
      })}

    </Folha>
  );
}

function Opcao({
  icone,
  titulo,
  sub,
  carregando,
  aoTocar,
  testID,
}: {
  icone: NomeIcone;
  titulo: string;
  sub: string;
  carregando: boolean;
  aoTocar: () => void;
  testID: string;
}) {
  return (
    <Pressable
      onPress={aoTocar}
      disabled={carregando}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => [estilos.opcao, pressed && estilos.opcaoPressionada]}
    >
      <View style={estilos.quadro}>
        <Icone nome={icone} cor={cores.primaria} tamanho={22} />
      </View>
      <View style={estilos.textos}>
        <Text style={estilos.titulo}>{titulo}</Text>
        <Text style={estilos.sub} numberOfLines={1}>
          {carregando ? 'preparando...' : sub}
        </Text>
      </View>
      <Icone nome="share" cor={cores.sobreSuperficieSuave} tamanho={18} />
    </Pressable>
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
    paddingVertical: 12,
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
  textos: { flex: 1 },
  titulo: { ...tipografia.rotulo, color: cores.sobreSuperficie },
  sub: { ...tipografia.apoio, color: cores.sobreSuperficieSuave, marginTop: 2 },
  secao: { ...tipografia.secao, color: cores.sobreSuperficieSuave, marginTop: 8 },
});
