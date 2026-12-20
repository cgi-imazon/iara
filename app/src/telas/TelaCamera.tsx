// Câmera com georreferência (F3): coordenada e precisão à vista; a foto nasce
// dentro da ocorrência, com hash SHA-256 calculado na captura. Também captura
// páginas de documento (F17) quando chamada com tipo 'documento'.
//
// A prévia é 16:9 e mora numa área preta que ocupa toda a altura acima da
// bandeja; a bandeja tem a altura do que mostra, e não `flex: 1`.
//
// A proporção é do SENSOR, não da tela, e por isso sempre sobra alguma tarja
// preta num aparelho alto. O que não se pode fazer é deixar a prévia preencher
// livre: sem a prop `ratio` o Android usa scaleType FILL, corta a imagem para
// caber e a foto salva fica com mais coisa do que o fiscal enquadrou. Em foto
// de evidência, o que aparece na tela tem que ser o que vai para o processo.
// Era 3:4 até 23/08 e virou 16:9 (Flávio): a tarja caiu para um terço do que
// era, e 16:9 é proporção que todo sensor Android oferece.
//
// Zoom: pinça de dois dedos, mais três atalhos fixos. O `zoom` do expo-camera
// vai de 0 a 1 e não corresponde a "vezes" ópticas; 1x, 2x e 5x são posições
// dessa escala, escolhidas para dar passos perceptíveis.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as FileSystem from 'expo-file-system/legacy';
import * as Location from 'expo-location';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useEspacoInferior } from '../margens';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { registrarEvidencia } from '../bd/evidencias';
import { GaleriaNegada, importarDaGaleria, orientacaoDoExif } from '../galeria';
import { formatarCoordenada } from '../geo';
import { gerarId } from '../ids';
import type { PilhaOcorrencias } from '../navegacao';
import { cores, raio, tipografia } from '../tema';
import AvisoRapido from '../componentes/AvisoRapido';
import Botao from '../componentes/Botao';
import Icone from '../componentes/Icone';

type Props = NativeStackScreenProps<PilhaOcorrencias, 'Camera'>;

const NIVEIS: { rotulo: string; valor: number }[] = [
  { rotulo: '1x', valor: 0 },
  { rotulo: '2x', valor: 0.25 },
  { rotulo: '5x', valor: 0.6 },
];

export default function TelaCamera({ route, navigation }: Props) {
  const { ocorrenciaId, tipo, tipoDocumento, documentoId, tipoDocumentoOutro, numeroDocumento, pagina } =
    route.params;
  const margens = useSafeAreaInsets();
  const espacoInferior = useEspacoInferior({ extra: 14 });
  const [permissao, pedirPermissao] = useCameraPermissions();
  const [posicao, setPosicao] = useState<Location.LocationObject | null>(null);
  const [capturando, setCapturando] = useState(false);
  const [importando, setImportando] = useState(false);
  const [contador, setContador] = useState(0);
  const [zoom, setZoom] = useState(0);
  // 'off' | 'on' | 'auto': o expo-camera dispara o flash no momento da foto.
  // Em campo o fiscal fotografa dentro de barracão e à noite, e o automático
  // do sistema erra para o lado escuro.
  const [flash, setFlash] = useState<'off' | 'on' | 'auto'>('off');
  // a última foto desta sessão, para o botão de descrever saber de quem falar
  const [ultima, setUltima] = useState<string | null>(null);
  // Contagem de confirmações, não de fotos: cada disparo bem-sucedido acende o
  // aviso "Foto salva" de novo, inclusive na rajada. Só a captura acende; a
  // importação da galeria já responde com o que ela tem a dizer (coordenada
  // do registro, foto sem coordenada) e dois avisos empilhados brigam.
  const [confirmacoes, setConfirmacoes] = useState(0);
  // aviso de GPS ausente ao abrir a câmera; some sozinho e não volta
  const [avisoGps, setAvisoGps] = useState(0);
  const camera = useRef<CameraView>(null);
  // a captura termina depois de a tela sair, quando o fiscal toca em voltar no
  // meio do disparo: sem esta guarda, o fim chama setState em tela desmontada
  const vivo = useRef(true);
  const zoomAoIniciarPinca = useRef(0);
  const ehDocumento = tipo === 'documento';

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  // ⚠ Um respiro antes de avisar. O GPS quase sempre demora uns instantes, e
  // `posicao` nasce nula em TODA abertura: avisar no primeiro quadro faria a
  // pílula aparecer sempre, inclusive quando o sinal chega logo em seguida.
  // Passado o respiro sem posição, aí sim é uma espera que o fiscal precisa
  // saber que existe.
  useEffect(() => {
    const relogio = setTimeout(() => {
      if (posicao == null) setAvisoGps((n) => n + 1);
    }, 1500);
    return () => clearTimeout(relogio);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelar: (() => void) | null = null;
    (async () => {
      const resposta = await Location.requestForegroundPermissionsAsync();
      if (resposta.status !== 'granted') return;
      const assinatura = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 2000, distanceInterval: 1 },
        setPosicao
      );
      cancelar = () => assinatura.remove();
    })();
    return () => cancelar?.();
  }, []);

  // `runOnJS` porque o gesto mexe em estado do React: sem isso o worklet tenta
  // chamar setZoom na thread de interface e derruba o aplicativo.
  const pinca = Gesture.Pinch()
    .onBegin(() => {
      zoomAoIniciarPinca.current = zoom;
    })
    .onUpdate((evento) => {
      const novo = zoomAoIniciarPinca.current + (evento.scale - 1) * 0.35;
      setZoom(Math.min(1, Math.max(0, novo)));
    })
    .runOnJS(true);

  if (!permissao) return <View style={estilos.fundoEscuro} />;
  if (!permissao.granted) {
    return (
      <View style={estilos.pedirPermissao}>
        <Icone nome="photo_camera" cor={cores.primariaContainer} tamanho={40} />
        <Text style={estilos.textoClaro}>
          O aplicativo precisa da câmera para registrar evidências.
        </Text>
        <Botao titulo="Permitir câmera" aoTocar={pedirPermissao} />
      </View>
    );
  }

  async function fotografar() {
    if (capturando) return;
    setCapturando(true);
    try {
      // exif: true só para ler Orientation; a foto em si não muda
      // ⚠ Sem `base64` da câmera: no Android o expo-camera regrava o arquivo com
      // o EXIF DEPOIS de gerar o base64, e o hash dos bytes do base64 nunca batia
      // com o arquivo guardado e enviado (revisão de 20/10/2026, APP-01). O hash
      // sai do ARQUIVO, lido depois de movido, como na importação da galeria.
      const foto = await camera.current?.takePictureAsync({ quality: 0.8, exif: true });
      if (!foto?.uri) return;
      // move a foto do cache para o diretório do app (sandbox, não a galeria)
      const destino = `${FileSystem.documentDirectory}evidencias/`;
      await FileSystem.makeDirectoryAsync(destino, { intermediates: true }).catch(() => {});
      // uuid e não relógio: é o mesmo motivo da importação da galeria, e aqui
      // custa a mesma linha (`gerarId` já é o que batiza toda evidência)
      const uriFinal = `${destino}${gerarId()}.jpg`;
      await FileSystem.moveAsync({ from: foto.uri, to: uriFinal });
      const bytesDoArquivo = await FileSystem.readAsStringAsync(uriFinal, { encoding: 'base64' });

      const evidencia = await registrarEvidencia({
        ocorrenciaId,
        tipo,
        uri: uriFinal,
        base64: bytesDoArquivo,
        lat: posicao?.coords.latitude ?? null,
        lon: posicao?.coords.longitude ?? null,
        precisaoM: posicao?.coords.accuracy ?? null,
        orientacao: orientacaoDoExif(foto.exif as Record<string, unknown> | null),
        tipoDocumento: tipoDocumento ?? null,
        // ⚠ a página fotografada precisa saber de QUE documento ela é, e com
        // que nome ele foi batizado: sem os dois, ela vira página órfã que a
        // linha do tempo agrupa pelo tipo e chama de "Documento"
        documentoId: documentoId ?? null,
        tipoDocumentoOutro: tipoDocumentoOutro ?? null,
        numeroDocumento: numeroDocumento ?? null,
        pagina: pagina ?? null,
      });
      setUltima(evidencia.id);
      setContador((n) => n + 1);
      // a evidência já está gravada no aparelho quando esta linha roda: o aviso
      // só pode acender depois do `registrarEvidencia`, senão promete guarda
      // que ainda não aconteceu
      if (!ehDocumento) setConfirmacoes((n) => n + 1);
      if (ehDocumento) navigation.goBack();
    } catch (e) {
      // ⚠ Sair da câmera no meio do disparo faz o `takePictureAsync` REJEITAR
      // ("Failed to capture image"): a prévia é desmontada com a foto ainda
      // sendo lida do sensor. Sem este catch a rejeição virava tela vermelha de
      // erro no dev client, e no release seria uma rejeição não tratada
      // (achado por Flávio, 26/08).
      //
      // Quem já saiu da tela não recebe alerta nenhum: ele foi embora de
      // propósito. Quem continua aqui precisa saber que a foto NÃO foi salva,
      // senão acha que salvou.
      if (vivo.current) {
        Alert.alert(
          'A foto não foi salva',
          'A captura foi interrompida. Enquadre de novo e toque no disparador.'
        );
      }
    } finally {
      if (vivo.current) setCapturando(false);
    }
  }

  async function daGaleria() {
    if (importando) return;
    setImportando(true);
    try {
      // documento entra página a página; foto de campo costuma vir em punhado
      // sem EXIF, a foto herda onde o aparelho está agora, e fica marcada como tal
      const ondeEstou =
        posicao != null
          ? { lat: posicao.coords.latitude, lon: posicao.coords.longitude }
          : null;
      const fotos = await importarDaGaleria(!ehDocumento, ondeEstou);
      if (!fotos) return;
      let doRegistro = 0;
      let semCoordenada = 0;
      for (const [indice, foto] of fotos.entries()) {
        if (foto.origemCoordenada === 'registro') doRegistro++;
        if (foto.origemCoordenada === 'ausente') semCoordenada++;
        await registrarEvidencia({
          ocorrenciaId,
          tipo,
          uri: foto.uri,
          base64: foto.base64,
          lat: foto.lat,
          lon: foto.lon,
          // a precisão é do arquivo, não do aparelho: foto importada não
          // carrega o ±15 m de um GPS que não a mediu
          precisaoM: null,
          origemCoordenada: foto.origemCoordenada,
          orientacao: foto.orientacao,
          tipoDocumento: tipoDocumento ?? null,
          documentoId: documentoId ?? null,
          tipoDocumentoOutro: tipoDocumentoOutro ?? null,
          numeroDocumento: numeroDocumento ?? null,
          pagina: ehDocumento ? (pagina ?? 1) + indice : null,
        });
      }
      setContador((n) => n + fotos.length);
      if (semCoordenada > 0) {
        Alert.alert(
          semCoordenada === 1 ? 'Foto sem coordenada' : `${semCoordenada} fotos sem coordenada`,
          'O arquivo não trouxe coordenada e o aparelho ainda não sabe onde está. ' +
            'A evidência entra assim mesmo e não aparece no mapa. Com o GPS ativo, a próxima ' +
            'importação recebe a posição de onde você está.'
        );
      } else if (doRegistro > 0) {
        Alert.alert(
          doRegistro === 1 ? 'Coordenada do registro' : 'Coordenada do registro',
          `${doRegistro === 1 ? 'A foto não trazia' : `${doRegistro} fotos não traziam`} ` +
            'coordenada no arquivo, então recebeu a posição de onde você está agora. ' +
            'Fica gravado que a coordenada é do momento do registro, e não da hora em que a ' +
            'foto foi tirada: quem ler o processo vê a diferença.'
        );
      }
      if (ehDocumento) navigation.goBack();
    } catch (e) {
      Alert.alert(
        'Não deu para importar',
        e instanceof GaleriaNegada ? e.message : 'Tente de novo pela galeria do aparelho.'
      );
    } finally {
      setImportando(false);
    }
  }

  const coordenada = posicao
    ? formatarCoordenada(posicao.coords.latitude, posicao.coords.longitude)
    : 'buscando GPS...';
  const precisao =
    posicao?.coords.accuracy != null ? `±${Math.round(posicao.coords.accuracy)} m` : '';

  return (
    <View style={estilos.tela}>
      <View style={estilos.areaPrevia}>
      <GestureDetector gesture={pinca}>
        <View style={estilos.moldura}>
          <CameraView
            ref={camera}
            style={estilos.camera}
            facing="back"
            ratio="16:9"
            zoom={zoom}
            flash={flash}
            // `flash` só dispara no instante da foto; a lanterna acesa desde o
            // enquadramento é `enableTorch`. Dentro de barracão o fiscal precisa
            // VER para enquadrar, então "ligado" acende as duas.
            enableTorch={flash === 'on'}
          />

          {ehDocumento ? (
            <View style={estilos.guias} pointerEvents="none">
              <View style={[estilos.canto, estilos.cantoSE]} />
              <View style={[estilos.canto, estilos.cantoSD]} />
              <View style={[estilos.canto, estilos.cantoIE]} />
              <View style={[estilos.canto, estilos.cantoID]} />
              <View style={estilos.dica}>
                <Text style={estilos.dicaTexto}>Alinhe o documento nas margens</Text>
              </View>
            </View>
          ) : null}

          {/* O título saiu do topo (Flávio, 23/08): numa tela de câmera, cada
              linha de texto é altura roubada do enquadramento. Voltar, flash e
              descrever moram sobre a própria prévia. */}
          <Pressable
            onPress={() => navigation.goBack()}
            // enquanto o sensor está entregando a foto, voltar a perde: são uns
            // poucos décimos de segundo, e o disparador já mostra que está
            // trabalhando
            disabled={capturando}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Voltar"
            testID="botao-voltar-camera"
            style={[
              estilos.flutuante,
              estilos.ancorado,
              { top: margens.top + 8, left: 12 },
              capturando && estilos.flutuanteApagado,
            ]}
          >
            <Icone nome="arrow_back" cor="#ffffff" tamanho={24} />
          </Pressable>

          <Pressable
            onPress={() =>
              setFlash((f) => (f === 'off' ? 'auto' : f === 'auto' ? 'on' : 'off'))
            }
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Flash: ${flash === 'off' ? 'desligado' : flash === 'on' ? 'ligado, com lanterna' : 'automático'}`}
            testID="botao-flash"
            style={[
              estilos.flutuante,
              estilos.ancorado,
              { top: margens.top + 8, right: 12 },
              flash !== 'off' && estilos.flutuanteAtivo,
            ]}
          >
            <Icone
              nome={flash === 'off' ? 'flash_off' : flash === 'on' ? 'flash_on' : 'flash_auto'}
              cor={flash === 'off' ? '#ffffff' : cores.superficieInversa}
              tamanho={22}
            />
          </Pressable>

          <View style={estilos.niveis}>
            {NIVEIS.map((n) => {
              const ativo = Math.abs(zoom - n.valor) < 0.04;
              return (
                <Pressable
                  key={n.rotulo}
                  onPress={() => setZoom(n.valor)}
                  accessibilityRole="button"
                  accessibilityLabel={`Zoom ${n.rotulo}`}
                  testID={`zoom-${n.rotulo}`}
                  style={[estilos.nivel, ativo && estilos.nivelAtivo]}
                >
                  <Text style={[estilos.nivelTexto, ativo && estilos.nivelTextoAtivo]}>
                    {n.rotulo}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </GestureDetector>
      </View>

      <View style={[estilos.bandeja, { paddingBottom: espacoInferior }]}>
        <View style={estilos.leitura}>
          <Icone
            nome="my_location"
            cor={posicao ? cores.primariaContainer : 'rgba(255,255,255,0.45)'}
            tamanho={17}
            preenchido={posicao !== null}
          />
          <Text style={estilos.coordenada} numberOfLines={1}>
            {coordenada}
          </Text>
          {precisao ? <Text style={estilos.precisao}>{precisao}</Text> : null}
          <Text style={estilos.contagem}>
            {ehDocumento
              ? `página ${pagina ?? 1}`
              : contador > 0
                ? `${contador} ${contador === 1 ? 'foto' : 'fotos'}`
                : 'nenhuma foto'}
          </Text>
        </View>

        <View style={estilos.controles}>
          <Pressable
            onPress={daGaleria}
            disabled={importando}
            accessibilityRole="button"
            accessibilityLabel="Escolher da galeria"
            testID="botao-galeria"
            style={({ pressed }) => [estilos.secundario, pressed && estilos.secundarioPressionado]}
          >
            {importando ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Icone nome="photo_library" cor="#ffffff" tamanho={22} />
            )}
          </Pressable>

          <Pressable
            onPress={fotografar}
            disabled={capturando}
            accessibilityRole="button"
            accessibilityLabel="Fotografar"
            testID="botao-fotografar"
            style={estilos.disparador}
          >
            <View style={estilos.disparadorMiolo}>
              {capturando ? (
                <ActivityIndicator color={cores.sobrePrimaria} />
              ) : (
                <Icone nome="photo_camera" cor={cores.sobrePrimaria} tamanho={24} preenchido />
              )}
            </View>
          </Pressable>

          {/* Descrever a última foto desceu do canto da prévia para cá (Flávio,
              23/08): lá em cima ele dividia o canto com o flash e ficava
              invisível. É o lugar que era do check, que não fazia nada além do
              que a seta de voltar já faz. */}
          {!ehDocumento ? (
            <Pressable
              onPress={() =>
                ultima &&
                navigation.navigate('Texto', {
                  ocorrenciaId,
                  campo: 'descricao',
                  evidenciaId: ultima,
                })
              }
              disabled={!ultima}
              accessibilityRole="button"
              accessibilityLabel="Escrever sobre a última foto"
              testID="botao-descrever-foto"
              style={({ pressed }) => [
                estilos.secundario,
                !ultima && estilos.secundarioApagado,
                pressed && estilos.secundarioPressionado,
              ]}
            >
              <Icone nome="text_fields" cor="#ffffff" tamanho={22} />
            </Pressable>
          ) : (
            // espaçador sem aro: o disparador fica no centro sem um círculo
            // vazio à direita fingindo que é botão
            <View style={estilos.espacador} pointerEvents="none" />
          )}
        </View>
      </View>

      {/* Por último no JSX e sem toque: fica por cima de tudo sem tirar o
          disparador do dedo. Ver o cabeçalho de AvisoRapido. */}
      <View style={estilos.avisoCentral} pointerEvents="none">
        <AvisoRapido texto="Foto salva" gatilho={confirmacoes} testID="aviso-foto-salva" />
      </View>

      {/* Perto do disparador, e não no meio da tela: é aviso sobre o que a foto
          vai levar, e o olho do fiscal está no botão. A linha da bandeja
          continua sendo quem mostra o ESTADO ("buscando GPS..." vira a
          coordenada); esta pílula é aviso de entrada, e não indicador. */}
      <View
        style={[estilos.avisoDoGps, { bottom: espacoInferior + 148 }]}
        pointerEvents="none"
      >
        <AvisoRapido
          texto="Aguarde o GPS ser encontrado para gravar a posição na foto"
          icone="my_location"
          gatilho={avisoGps}
          testID="aviso-sem-gps"
        />
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cores.superficieInversa },
  fundoEscuro: { flex: 1, backgroundColor: cores.superficieInversa },
  // Travar a proporção impede o corte silencioso entre o que se enquadra e o
  // que se salva. Ver o cabeçalho do arquivo.
  moldura: { width: '100%', aspectRatio: 9 / 16, backgroundColor: '#000000' },
  // A prévia ocupa TODA a altura que sobra da bandeja, e a moldura fica
  // centrada dentro dela em preto de visor. Antes a bandeja é que era `flex: 1`
  // e o verde escuro tomava metade da tela num aparelho alto.
  // `flex-end`: a prévia encosta na bandeja e toda a tarja que sobra vai para
  // cima, junto do cabeçalho. Centrada, ela abria um vão preto entre a foto e a
  // barra de controles, que lia como falha de desenho.
  areaPrevia: { flex: 1, backgroundColor: '#000000', justifyContent: 'flex-end' },
  camera: { flex: 1 },
  pedirPermissao: {
    flex: 1,
    backgroundColor: cores.superficieInversa,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 20,
  },
  textoClaro: { ...tipografia.corpoM, color: cores.sobreSuperficieInversa, textAlign: 'center' },

  guias: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  canto: { position: 'absolute', width: 44, height: 44, borderColor: cores.primariaContainer },
  cantoSE: { left: 18, top: 18, borderLeftWidth: 4, borderTopWidth: 4, borderTopLeftRadius: 10 },
  cantoSD: { right: 18, top: 18, borderRightWidth: 4, borderTopWidth: 4, borderTopRightRadius: 10 },
  cantoIE: {
    left: 18,
    bottom: 62,
    borderLeftWidth: 4,
    borderBottomWidth: 4,
    borderBottomLeftRadius: 10,
  },
  cantoID: {
    right: 18,
    bottom: 62,
    borderRightWidth: 4,
    borderBottomWidth: 4,
    borderBottomRightRadius: 10,
  },
  dica: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 116,
    backgroundColor: 'rgba(35,60,49,0.72)',
    borderRadius: raio.total,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  dicaTexto: { ...tipografia.corpoP, fontSize: 13.5, color: '#ffffff' },

  niveis: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 14,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: 'rgba(35,60,49,0.55)',
    borderRadius: raio.total,
    padding: 4,
  },
  nivel: {
    minWidth: 44,
    height: 36,
    borderRadius: raio.total,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nivelAtivo: { backgroundColor: cores.superficie },
  nivelTexto: { ...tipografia.pilula, fontSize: 12, color: '#ffffff' },
  nivelTextoAtivo: { color: cores.primaria },


  // Escura e baixa (Flávio, 23/08): a bandeja clara brigava de contraste com a
  // foto logo acima, e cada pixel dela é enquadramento perdido.
  bandeja: {
    backgroundColor: '#12211B',
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 8,
  },
  leitura: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  coordenada: { ...tipografia.dadoP, flex: 1, color: 'rgba(255,255,255,0.92)' },
  precisao: { ...tipografia.dadoP, fontSize: 11, color: 'rgba(255,255,255,0.6)' },
  // sobre a prévia, e não numa barra: voltar, flash e descrever
  // `flutuante` NÃO posiciona: quem posiciona é `ancorado`, somado a top/left ou
  // top/right. Enquanto o próprio botão era `position: absolute`, dois deles na
  // mesma coluna caíam um em cima do outro e o de baixo sumia da tela.
  flutuante: {
    width: 42,
    height: 42,
    borderRadius: raio.total,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ancorado: { position: 'absolute' },
  flutuanteAtivo: { backgroundColor: cores.primariaContainer },
  flutuanteApagado: { opacity: 0.4 },
  controles: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
  },
  secundario: {
    width: 46,
    height: 46,
    borderRadius: raio.total,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secundarioPressionado: { backgroundColor: 'rgba(255,255,255,0.12)' },
  secundarioApagado: { opacity: 0.35 },
  espacador: { width: 46, height: 46 },
  disparador: {
    width: 64,
    height: 64,
    borderRadius: raio.total,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  disparadorMiolo: {
    width: 46,
    height: 46,
    borderRadius: raio.total,
    backgroundColor: cores.primaria,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contagem: { ...tipografia.apoio, color: 'rgba(255,255,255,0.55)' },
  avisoDoGps: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  // cobre a tela inteira só para centralizar o aviso; sem toque, e por isso
  // não atrapalha nem o disparador nem a pinça de zoom
  avisoCentral: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
