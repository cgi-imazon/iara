// Tocador de áudio da linha do tempo. Um botão e uma barra: o fiscal quer
// conferir o que falou, não editar som.
//
// A barra de progresso lê o status do tocador, e não um cronômetro próprio: com
// arquivo curto e aparelho lento os dois divergem, e barra que anda sozinha
// depois que o som acabou destrói a confiança no resto da tela.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';

import { cores, raio, tipografia } from '../tema';
import Icone from './Icone';

function formatar(segundos: number): string {
  const total = Math.max(0, Math.floor(segundos));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export default function TocadorAudio({
  uri,
  duracaoMs,
}: {
  uri: string;
  duracaoMs: number | null;
}) {
  const tocador = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(tocador);

  // a duração medida na gravação é mais confiável que a do arquivo recém-aberto,
  // que chega como 0 até o tocador terminar de carregar
  const total = status.duration > 0 ? status.duration : (duracaoMs ?? 0) / 1000;
  const fracao = total > 0 ? Math.min(1, status.currentTime / total) : 0;

  return (
    <View style={estilos.linha}>
      <Pressable
        onPress={() => {
          if (status.playing) {
            tocador.pause();
          } else {
            if (status.didJustFinish) tocador.seekTo(0);
            tocador.play();
          }
        }}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? 'Pausar o áudio' : 'Tocar o áudio'}
        testID="botao-tocar-audio"
        style={({ pressed }) => [estilos.botao, pressed && { opacity: 0.85 }]}
      >
        <Icone
          nome={status.playing ? 'pause' : 'play_arrow'}
          cor={cores.sobrePrimaria}
          tamanho={22}
        />
      </Pressable>
      <View style={estilos.progresso}>
        <View style={[estilos.preenchido, { width: `${fracao * 100}%` }]} />
      </View>
      <Text style={estilos.tempo}>
        {status.playing ? formatar(status.currentTime) : formatar(total)}
      </Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    backgroundColor: cores.superficieBaixa,
    borderRadius: raio.grande,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  botao: {
    width: 40,
    height: 40,
    borderRadius: raio.total,
    backgroundColor: cores.primaria,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progresso: {
    flex: 1,
    height: 4,
    borderRadius: raio.total,
    backgroundColor: cores.contorno,
    overflow: 'hidden',
  },
  preenchido: { height: '100%', backgroundColor: cores.primaria },
  tempo: { ...tipografia.dadoP, color: cores.sobreSuperficieVariante },
});
