// Áudio da ocorrência. Falar é mais rápido que digitar em campo, e com luva,
// chuva ou mão suja é a única coisa que funciona.
//
// O áudio entra como evidência, no mesmo caminho da foto: hash SHA-256 dos
// bytes na captura, coordenada e hora do momento em que começou, e fila de
// sincronização. No servidor `registro.tipo` já aceitava 'audio' desde a
// migração 0002; o que faltava era o aplicativo gravar.
//
// A gravação não é descartada por engano: ao parar, o áudio fica em prévia com
// o tocador, e só sai do aparelho se o fiscal confirmar. Gravação perdida em
// campo não se refaz.
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import * as Location from 'expo-location';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { registrarEvidencia } from '../bd/evidencias';
import { gerarId } from '../ids';
import { formatarCoordenada } from '../geo';
import type { PilhaOcorrencias } from '../navegacao';
import { useEspacoInferior } from '../margens';
import { cores, elevacao, espacamento, raio, tipografia } from '../tema';
import Botao from '../componentes/Botao';
import Icone from '../componentes/Icone';

type Props = NativeStackScreenProps<PilhaOcorrencias, 'Audio'>;

export function formatarDuracao(ms: number): string {
  const total = Math.floor(ms / 1000);
  const minutos = Math.floor(total / 60);
  const segundos = total % 60;
  return `${minutos}:${String(segundos).padStart(2, '0')}`;
}

export default function TelaAudio({ route, navigation }: Props) {
  const espacoInferior = useEspacoInferior({ sobBarraDeAbas: false, extra: 18 });
  const { ocorrenciaId } = route.params;
  const gravador = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const estado = useAudioRecorderState(gravador);
  const [permitido, setPermitido] = useState<boolean | null>(null);
  const [gravado, setGravado] = useState<{ uri: string; duracaoMs: number } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [posicao, setPosicao] = useState<Location.LocationObject | null>(null);
  // a coordenada que vale é a de quando a fala começou, não a de quando parou
  const posicaoNoInicio = useRef<Location.LocationObject | null>(null);

  const tocador = useAudioPlayer(gravado?.uri ?? null);
  const statusTocador = useAudioPlayerStatus(tocador);

  useEffect(() => {
    (async () => {
      const resposta = await AudioModule.requestRecordingPermissionsAsync();
      setPermitido(resposta.granted);
      if (resposta.granted) {
        await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      }
    })();
  }, []);

  useEffect(() => {
    let cancelar: (() => void) | null = null;
    (async () => {
      const resposta = await Location.requestForegroundPermissionsAsync();
      if (resposta.status !== 'granted') return;
      const assinatura = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 5 },
        setPosicao
      );
      cancelar = () => assinatura.remove();
    })();
    return () => cancelar?.();
  }, []);

  async function comecar() {
    setErro(null);
    posicaoNoInicio.current = posicao;
    try {
      await gravador.prepareToRecordAsync();
      gravador.record();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'O microfone não respondeu.');
    }
  }

  async function parar() {
    const duracaoMs = estado.durationMillis;
    try {
      await gravador.stop();
      if (gravador.uri) setGravado({ uri: gravador.uri, duracaoMs });
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não deu para encerrar a gravação.');
    }
  }

  async function guardar() {
    if (!gravado || salvando) return;
    setSalvando(true);
    try {
      // sai do cache para o diretório do aplicativo, junto das fotos
      const destino = `${FileSystem.documentDirectory}evidencias/`;
      await FileSystem.makeDirectoryAsync(destino, { intermediates: true }).catch(() => {});
      const uriFinal = `${destino}${gerarId()}.m4a`;
      await FileSystem.moveAsync({ from: gravado.uri, to: uriFinal });

      const base64 = await FileSystem.readAsStringAsync(uriFinal, { encoding: 'base64' });
      const origem = posicaoNoInicio.current ?? posicao;
      await registrarEvidencia({
        ocorrenciaId,
        tipo: 'audio',
        uri: uriFinal,
        base64,
        mime: 'audio/m4a',
        duracaoMs: gravado.duracaoMs,
        lat: origem?.coords.latitude ?? null,
        lon: origem?.coords.longitude ?? null,
        precisaoM: origem?.coords.accuracy ?? null,
      });
      navigation.goBack();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não deu para guardar o áudio.');
    } finally {
      setSalvando(false);
    }
  }

  function descartar() {
    if (gravado) FileSystem.deleteAsync(gravado.uri, { idempotent: true }).catch(() => {});
    setGravado(null);
  }

  if (permitido === false) {
    return (
      <View style={estilos.telaCentrada}>
        <Icone nome="mic_off" cor={cores.sobreSuperficieSuave} tamanho={40} />
        <Text style={estilos.aviso}>
          O aplicativo precisa do microfone para gravar o áudio da ocorrência.
        </Text>
        <Botao
          titulo="Permitir microfone"
          aoTocar={async () => {
            const resposta = await AudioModule.requestRecordingPermissionsAsync();
            setPermitido(resposta.granted);
          }}
        />
      </View>
    );
  }

  const gravando = estado.isRecording;
  const duracaoVisivel = gravado ? gravado.duracaoMs : estado.durationMillis;

  return (
    <View style={estilos.tela}>
      <View style={estilos.painel}>
        <View style={estilos.marcador}>
          {gravando ? <View style={estilos.pontoGravando} /> : null}
          <Text style={estilos.rotulo}>
            {gravando ? 'GRAVANDO' : gravado ? 'PRÉVIA' : 'PRONTO PARA GRAVAR'}
          </Text>
        </View>

        <Text style={estilos.cronometro}>{formatarDuracao(duracaoVisivel)}</Text>

        <View style={estilos.local}>
          <Icone
            nome="my_location"
            cor={posicao ? cores.primaria : cores.sobreSuperficieSuave}
            tamanho={18}
          />
          <Text style={estilos.localTexto}>
            {posicao
              ? formatarCoordenada(posicao.coords.latitude, posicao.coords.longitude)
              : 'buscando GPS...'}
          </Text>
        </View>
      </View>

      {erro ? <Text style={estilos.erro}>{erro}</Text> : null}

      {gravado ? (
        <View style={estilos.previa}>
          <Pressable
            onPress={() => {
              if (statusTocador.playing) {
                tocador.pause();
              } else {
                if (statusTocador.didJustFinish) tocador.seekTo(0);
                tocador.play();
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={statusTocador.playing ? 'Pausar' : 'Ouvir'}
            testID="botao-ouvir"
            style={({ pressed }) => [estilos.tocar, pressed && { opacity: 0.85 }]}
          >
            <Icone
              nome={statusTocador.playing ? 'pause' : 'play_arrow'}
              cor={cores.sobrePrimaria}
              tamanho={28}
            />
          </Pressable>
          <Text style={estilos.previaTexto}>
            {statusTocador.playing ? 'tocando...' : 'ouça antes de guardar'}
          </Text>
        </View>
      ) : (
        <Pressable
          onPress={gravando ? parar : comecar}
          disabled={permitido !== true}
          accessibilityRole="button"
          accessibilityLabel={gravando ? 'Parar a gravação' : 'Começar a gravar'}
          testID="botao-gravar"
          style={({ pressed }) => [
            estilos.disparador,
            gravando && estilos.disparadorGravando,
            pressed && { opacity: 0.85 },
          ]}
        >
          <Icone
            nome={gravando ? 'stop' : 'mic'}
            cor={cores.sobrePrimaria}
            tamanho={gravando ? 40 : 44}
          />
        </Pressable>
      )}

      <View style={[estilos.acoes, { paddingBottom: espacoInferior }]}>
        {gravado ? (
          <>
            <Botao
              titulo="Salvar"
              icone="save"
              carregando={salvando}
              aoTocar={guardar}
              testID="botao-guardar-audio"
            />
            <Botao
              titulo="Descartar e gravar de novo"
              icone="delete"
              variante="fantasma"
              aoTocar={descartar}
              testID="botao-descartar-audio"
            />
          </>
        ) : (
          <Text style={estilos.nota}>
            O áudio entra na linha do tempo desta ocorrência, com a hora e a coordenada de onde a
            fala começou. Sobe na próxima sincronização.
          </Text>
        )}
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  tela: {
    flex: 1,
    backgroundColor: cores.superficie,
    alignItems: 'center',
    padding: espacamento.margemTela,
    gap: espacamento.secao,
  },
  telaCentrada: {
    flex: 1,
    backgroundColor: cores.superficie,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 18,
  },
  aviso: { ...tipografia.corpoM, color: cores.sobreSuperficieVariante, textAlign: 'center' },
  painel: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 12,
    marginTop: 20,
    paddingVertical: 26,
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.folha,
    ...elevacao.cartao,
  },
  marcador: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pontoGravando: { width: 10, height: 10, borderRadius: raio.total, backgroundColor: cores.erro },
  rotulo: { ...tipografia.secaoM, color: cores.sobreSuperficieVariante },
  // cronômetro em monoespaçada: o número não pula de largura a cada segundo
  cronometro: {
    fontFamily: tipografia.dado.fontFamily,
    fontSize: 56,
    lineHeight: 64,
    color: cores.sobreSuperficie,
  },
  local: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  localTexto: { ...tipografia.dadoP, color: cores.sobreSuperficieVariante },
  erro: { ...tipografia.corpoP, color: cores.erro, textAlign: 'center' },
  disparador: {
    width: 96,
    height: 96,
    borderRadius: raio.total,
    backgroundColor: cores.primaria,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevacao.flutuante,
  },
  disparadorGravando: { backgroundColor: cores.erro },
  previa: { alignItems: 'center', gap: 12 },
  tocar: {
    width: 96,
    height: 96,
    borderRadius: raio.total,
    backgroundColor: cores.primaria,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevacao.flutuante,
  },
  previaTexto: { ...tipografia.corpoP, color: cores.sobreSuperficieVariante },
  acoes: { alignSelf: 'stretch', gap: 12, marginTop: 'auto' },
  nota: { ...tipografia.apoio, color: cores.sobreSuperficieSuave, textAlign: 'center' },
});
