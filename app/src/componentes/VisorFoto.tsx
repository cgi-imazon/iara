// A foto em tamanho de tela, com o carimbo de coordenada e hora POR CIMA dela.
//
// Para que serve: a foto de fiscalização vale como prova quando o lugar e a
// hora estão nela, e não só num banco de dados que a defesa não vê. O carimbo
// é o que os fiscais já fazem hoje com aplicativo de terceiro ("time stamp",
// nas palavras de Dominique), e é a razão de o Avenza ser usado sem licença.
//
// Uma linha só, no canto superior direito da IMAGEM (Flávio, 23/08). Antes
// eram três linhas e o carimbo era posicionado em relação à tela: numa foto
// retrato ele caía na tarja preta acima da imagem, onde não carimba nada. O
// retângulo real da foto é calculado aqui, e o carimbo mora dentro dele.
//
// Por que ele se move: a informação não pode cobrir o que a foto está provando.
// A moto sem placa, o toco recém-cortado e o trator ficam onde estão; quem se
// desloca é o carimbo.
//
// ⚠ A posição é POR FOTO (Flávio, 26/08), guardada em `carimbo_x/y/giro` da
// própria evidência. Era estado do visor, então arrastar numa foto movia o
// carimbo de todas. Guardada em FRAÇÃO do lado da imagem (-0,5 a 0,5), para a
// escolha sobreviver a telas de tamanhos diferentes e ao giro do aparelho.
//
// ⚠ Página de DOCUMENTO não leva carimbo (Flávio, 26/08): o papel já traz data,
// número e assinatura, e o carimbo só cobriria o que se quer ler.
//
// ⚠ O carimbo continua sendo camada de leitura: ele NÃO é queimado nos pixels
// do arquivo original, porque isso mudaria os bytes e o hash SHA-256 que prova
// que a foto não foi adulterada. Quem sai carimbado é a CÓPIA que vai para o
// menu de compartilhar (ver `src/exportar.ts`), e o original fica íntegro.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';

import { resolverUri } from '../arquivos';
import { salvarBrasao, salvarCarimbo } from '../bd/evidencias';
import type { Evidencia } from '../bd/evidencias';
import { formatarCoordenada } from '../geo';
import { dataHoraBelem } from '../horario';
import { brasaoLocal } from '../mapa/recorte';
import { useEspacoInferior } from '../margens';
import { cores, raio, tipografia } from '../tema';
import AvisoRapido from './AvisoRapido';
import Icone from './Icone';

// ⚠ O CARIMBO SE MEDE EM FRAÇÃO DA LARGURA DA FOTO, e não em pixels fixos.
//
// Foi o defeito de 26/08: na tela a pílula tinha letra 11 e margem 10 fixas; na
// cópia carimbada, letra e margem proporcionais a 1080. Numa foto exibida com
// ~400 de largura, uma pílula de letra 11 ocupa metade do lado; a mesma pílula
// na cópia ocupava um terço, e como ela é ancorada pelo canto, tudo o que vinha
// depois (o arrasto, o giro em volta do centro dela, o tamanho) saía deslocado.
// Em foto deitada o carimbo chegava a sair do quadro.
//
// Com a mesma régua nos dois lados, a cópia é a tela ampliada, e nada mais.
// `medidasDoCarimbo` é a régua, e a cópia importa ESTA função.
export function medidasDoCarimbo(larguraDaFoto: number) {
  const fonte = Math.max(9, larguraDaFoto / 36);
  return {
    fonte,
    // A linha escala COM a fonte. O token tipografia.dado tem lineHeight fixo
    // de 19, calibrado para a tela (~11px de fonte); na cópia de 1080px a
    // fonte vira 30px, estourava a caixa e o glifo saía decapitado (visto nas
    // fotos de teste de 04/09).
    linha: Math.round(fonte * 1.35),
    // margem do canto: o carimbo não encosta na borda, senão some no recorte de
    // quem imprime a foto num relatório
    margem: larguraDaFoto * 0.026,
    padHorizontal: fonte * 0.72,
    padVertical: fonte * 0.45,
  };
}

// Acolchoamento invisível em volta do carimbo: é o que o dedo pega. Sem ele o
// gesto de girar não tinha onde acontecer (ver o comentário no desenho). É
// simétrico, então o centro do giro continua sendo o centro da pílula.
const FOLGA = 22;

// Altura reservada para a barra de ações, tirada do espaço da imagem. A barra
// ficou de uma linha só (26/08): a instrução virou aviso que esmaece, e o que
// era o botão "Corrigir" virou a canetinha ao lado do próprio texto.
const ALTURA_BARRA = 108;

// Teto da pinça. Quatro vezes é o que basta para ler número de auto e
// assinatura na foto de um A4; acima disso o que aparece é o grão do sensor.
const AMPLIACAO_MAXIMA = 4;

// SEMPRE no fuso de Belém (04/09): o carimbo é registro probatório e a hora
// que vale é a do fato no Pará, não a do aparelho de quem olha.
export function dataHora(iso: string): string {
  return dataHoraBelem(iso);
}

/** A linha que o carimbo escreve. Exportada porque a cópia carimbada que vai
 *  para o compartilhar precisa dizer exatamente a mesma coisa. */
export function textoDoCarimbo(evidencia: Evidencia): string {
  const temCoordenada = evidencia.lat != null && evidencia.lon != null;
  return `${
    temCoordenada ? formatarCoordenada(evidencia.lat!, evidencia.lon!) : 'sem coordenada'
  }  ${dataHora(evidencia.capturada_em)}`;
}

/** Documento não carimba: o papel já traz data, número e assinatura. */
export function levaCarimbo(evidencia: Evidencia): boolean {
  return evidencia.tipo !== 'documento';
}

// ⚠ O BRASÃO DO ÓRGÃO É ESCOLHA POR FOTO, E DESLIGADO POR PADRÃO (Flávio,
// 19/10). Até aqui toda cópia compartilhada saía com ele, fixo no canto
// (pedido de Tailândia, 04/09). Agora o botão "Brasão" da barra liga e
// desliga, e ligado ele se arrasta e abre com os dedos como o carimbo. Mesma
// regra do carimbo: só a CÓPIA leva, o original continua cru (o hash).
//
// A régua é a mesma ideia de `medidasDoCarimbo`: fração da largura da foto,
// para a cópia ser a tela ampliada. Um pouco transparente para não esconder a
// prova que estiver por baixo.
export function medidasDoBrasao(larguraDaFoto: number) {
  return { lado: larguraDaFoto * 0.1, margem: larguraDaFoto * 0.026 };
}

export const OPACIDADE_BRASAO = 0.8;

export function levaBrasao(evidencia: Evidencia): boolean {
  return levaCarimbo(evidencia) && evidencia.brasao_ligado === 1;
}

// A procedência sai do CARIMBO (Flávio, 23/08: "foto do aplicativo" só ocupa
// espaço em cima da prova) e continua na tela quando ela DIZ alguma coisa: foto
// importada com coordenada do arquivo, ou com a posição de onde o fiscal estava
// no momento do registro, valem coisas diferentes num processo.
const PROCEDENCIA: Record<string, string | null> = {
  camera: null,
  exif: 'Coordenada do arquivo (EXIF), medida por quem tirou a foto.',
  registro: 'Coordenada de onde o aparelho estava no momento do registro, não da foto.',
  ausente: 'Esta foto não tem coordenada.',
};

interface Props {
  /** As fotos do bloco que foi tocado: dá para passar de uma à outra deslizando. */
  evidencias: Evidencia[];
  /** Qual delas abrir. Null fecha o visor. */
  indiceInicial: number | null;
  aoFechar: () => void;
  /** Abre a tela de texto para escrever ou corrigir a descrição desta foto. */
  aoDescrever?: (evidencia: Evidencia) => void;
}

export default function VisorFoto({
  evidencias,
  indiceInicial,
  aoFechar,
  aoDescrever,
}: Props) {
  const { width, height } = useWindowDimensions();
  const espacoInferior = useEspacoInferior({ emModal: true, extra: 14 });
  const [indice, setIndice] = useState(indiceInicial ?? 0);
  // ampliada trava o deslizar entre fotos: com a foto em 3x, arrastar é
  // percorrer a foto, não trocar de foto
  const [ampliada, setAmpliada] = useState(false);
  const [dica, setDica] = useState(0);
  // arquivo do brasão do órgão, baixado com o recorte; sem ele, nem o botão
  const [brasao, setBrasao] = useState<string | null>(null);
  // a escolha vive no objeto da evidência; isto só avisa a lista que redesenhe
  const [versaoBrasao, setVersaoBrasao] = useState(0);

  useEffect(() => {
    brasaoLocal()
      .then(setBrasao)
      .catch(() => setBrasao(null));
  }, []);

  useEffect(() => {
    if (indiceInicial != null) {
      setIndice(indiceInicial);
      // a instrução aparece uma vez ao abrir e esmaece, como o "Foto salva" da
      // câmera: era um parágrafo fixo comendo duas linhas da barra
      setDica((n) => n + 1);
    }
  }, [indiceInicial]);

  if (indiceInicial == null || evidencias.length === 0) return null;

  const evidencia = evidencias[Math.min(indice, evidencias.length - 1)];
  // ⚠ Página de documento não tem barra nenhuma (Flávio, 26/08): sem carimbo
  // para ajustar, sobrava uma tarja verde dizendo "esta foto não tem
  // coordenada" (que é o normal de um papel fotografado) e um "Salvar" que não
  // salvava nada. A seta de voltar já fecha. Sem a barra, a página usa a tela
  // inteira, que é o que interessa em documento: ler o que está escrito.
  const temBarra = levaCarimbo(evidencia);
  const disponivelAltura = height - (temBarra ? ALTURA_BARRA : 0);

  function alternarBrasao(e: Evidencia) {
    const ligado = e.brasao_ligado !== 1;
    e.brasao_ligado = ligado ? 1 : 0;
    salvarBrasao(e.id, {
      ligado,
      x: e.brasao_x ?? 0,
      y: e.brasao_y ?? 0,
      escala: e.brasao_escala ?? 1,
    }).catch(() => {});
    setVersaoBrasao((v) => v + 1);
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={aoFechar}>
      {/* ⚠ O provedor do gesture-handler precisa existir DENTRO do <Modal>: o
          modal é uma árvore nativa à parte, e sem ele a pinça simplesmente não
          acontece (foi o defeito de 25/08, que o PanResponant não resolveu). */}
      <GestureHandlerRootView style={estilos.fundo}>
        <FlatList
          data={evidencias}
          keyExtractor={(e) => e.id}
          horizontal
          pagingEnabled
          extraData={versaoBrasao}
          scrollEnabled={!ampliada}
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={indiceInicial}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={(e) =>
            setIndice(Math.round(e.nativeEvent.contentOffset.x / width))
          }
          renderItem={({ item }) => (
            <Pagina
              evidencia={item}
              largura={width}
              alturaDisponivel={disponivelAltura}
              aoAmpliar={setAmpliada}
              brasao={levaBrasao(item) ? brasao : null}
            />
          )}
        />

        <Pressable
          onPress={aoFechar}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          testID="botao-voltar-visor"
          style={estilos.voltar}
        >
          <Icone nome="arrow_back" cor="#ffffff" tamanho={24} />
        </Pressable>

        {evidencias.length > 1 ? (
          <View style={estilos.contagem} pointerEvents="none">
            <Text style={estilos.contagemTexto}>
              {indice + 1} de {evidencias.length}
            </Text>
          </View>
        ) : null}

        <View style={estilos.avisoCentral} pointerEvents="none">
          <AvisoRapido
            texto={
              levaCarimbo(evidencia)
                ? 'Dois dedos ampliam. Arraste o carimbo.'
                : 'Dois dedos ampliam a página.'
            }
            icone="zoom_in"
            gatilho={dica}
            testID="dica-visor"
          />
        </View>

        {temBarra ? (
        <View style={[estilos.barra, { paddingBottom: espacoInferior }]}>
          {/* A descrição é METADADO da foto (sobe em `registro.texto`) e o que
              a edita é a canetinha ao lado dela (Flávio, 26/08): botão separado
              "Corrigir" era mais uma peça na barra dizendo o que o próprio
              texto já podia dizer. */}
          {/* ⚠ Página de documento não recebe descrição individual (Flávio,
              26/08): a nota do documento já vale para o CONJUNTO de páginas, e
              duas caixas de texto para a mesma coisa confundem. */}
          {aoDescrever && levaCarimbo(evidencia) ? (
            <Pressable
              onPress={() => aoDescrever(evidencia)}
              accessibilityRole="button"
              accessibilityLabel={
                evidencia.descricao ? 'Corrigir a descrição' : 'Escrever sobre esta foto'
              }
              testID="botao-descrever-no-visor"
              style={({ pressed }) => [estilos.descricao, pressed && estilos.descricaoPressionada]}
            >
              <Text
                style={[estilos.descricaoTexto, !evidencia.descricao && estilos.descricaoVazia]}
                numberOfLines={2}
              >
                {evidencia.descricao || 'Descrever esta foto'}
              </Text>
              <Icone nome="edit_note" cor="rgba(255,255,255,0.85)" tamanho={20} />
            </Pressable>
          ) : null}

          {PROCEDENCIA[evidencia.origem_coordenada] ? (
            <Text style={estilos.aviso}>{PROCEDENCIA[evidencia.origem_coordenada]}</Text>
          ) : null}

          <View style={estilos.acoes}>
            {brasao ? (
              <Pressable
                onPress={() => alternarBrasao(evidencia)}
                accessibilityRole="switch"
                accessibilityState={{ checked: evidencia.brasao_ligado === 1 }}
                accessibilityLabel="Brasão do órgão na foto compartilhada"
                testID="botao-brasao"
                style={({ pressed }) => [
                  estilos.acao,
                  evidencia.brasao_ligado === 1 && estilos.acaoLigada,
                  pressed && { opacity: 0.7 },
                ]}
              >
                <Icone
                  nome="verified_user"
                  cor={evidencia.brasao_ligado === 1 ? cores.sobreSuperficie : '#ffffff'}
                  tamanho={20}
                  preenchido={evidencia.brasao_ligado === 1}
                />
                <Text
                  style={[
                    estilos.acaoTexto,
                    evidencia.brasao_ligado === 1 && { color: cores.sobreSuperficie },
                  ]}
                >
                  Brasão
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={aoFechar}
              accessibilityRole="button"
              accessibilityLabel="Salvar e fechar"
              testID="botao-salvar-visor"
              style={({ pressed }) => [estilos.acao, estilos.acaoPrincipal, pressed && { opacity: 0.7 }]}
            >
              <Icone nome="check_circle" cor={cores.sobrePrimaria} tamanho={20} preenchido />
              <Text style={estilos.acaoTexto}>Salvar</Text>
            </Pressable>
          </View>
        </View>
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

interface PropsPagina {
  evidencia: Evidencia;
  largura: number;
  alturaDisponivel: number;
  aoAmpliar: (ampliada: boolean) => void;
  /** Arquivo do brasão quando ele está ligado nesta foto; null não desenha. */
  brasao: string | null;
}

// Uma foto da fita: a imagem com pinça e, quando é foto de campo, o carimbo
// que se arrasta, gira e abre com os dedos. Cada página tem os seus próprios
// valores animados, e é isso que faz a ampliação de uma não vazar para a outra.
function Pagina({ evidencia, largura, alturaDisponivel, aoAmpliar, brasao }: PropsPagina) {
  const [proporcao, setProporcao] = useState<number | null>(null);
  const escala = useRef(new Animated.Value(1)).current;
  const escalaAtual = useRef(1);
  const escalaAoIniciar = useRef(1);

  const razao = proporcao ?? 3 / 4;
  const larguraFoto = Math.min(largura, alturaDisponivel * razao);
  const alturaFoto = larguraFoto / razao;
  const medidas = medidasDoCarimbo(larguraFoto);

  // ⚠ O carimbo se manipula com o DEDO, como o texto sobre uma foto no
  // Instagram (Flávio, 26/08): arrastar, girar com dois dedos e abrir com a
  // pinça. O botão "Girar carimbo" saiu, e com ele o defeito que ele tinha:
  // girava mutando o objeto da evidência, sem redesenhar, então nada acontecia
  // até trocar de foto e voltar.
  //
  // Três valores, guardados na evidência ao SOLTAR (durante o gesto ninguém
  // grava: seriam dezenas de escritas por arrasto).
  const posicao = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const giro = useRef(new Animated.Value(evidencia.carimbo_giro ?? 0)).current;
  const tamanho = useRef(new Animated.Value(evidencia.carimbo_escala ?? 1)).current;
  const atual = useRef({
    x: 0,
    y: 0,
    giro: evidencia.carimbo_giro ?? 0,
    escala: evidencia.carimbo_escala ?? 1,
  });
  const noGesto = useRef(false);

  // A posição guardada é fração do lado da imagem, e vira pixel só quando o
  // tamanho REAL da foto é conhecido (depois do `onLoad`). Sem isto o carimbo
  // abre deslocado em toda foto que não seja 3:4.
  useEffect(() => {
    if (noGesto.current) return;
    const alvo = {
      x: (evidencia.carimbo_x ?? 0) * larguraFoto,
      y: (evidencia.carimbo_y ?? 0) * alturaFoto,
    };
    atual.current = { ...atual.current, ...alvo };
    posicao.setValue(alvo);
  }, [larguraFoto, alturaFoto, evidencia.carimbo_x, evidencia.carimbo_y, posicao]);

  const gravar = useCallback(() => {
    const x = larguraFoto > 0 ? atual.current.x / larguraFoto : 0;
    const y = alturaFoto > 0 ? atual.current.y / alturaFoto : 0;
    // o objeto em memória acompanha, para reabrir a foto já no lugar certo
    evidencia.carimbo_x = x;
    evidencia.carimbo_y = y;
    evidencia.carimbo_giro = atual.current.giro;
    evidencia.carimbo_escala = atual.current.escala;
    salvarCarimbo(evidencia.id, {
      x,
      y,
      giro: atual.current.giro,
      escala: atual.current.escala,
    }).catch(() => {});
  }, [evidencia, larguraFoto, alturaFoto]);

  // ⚠ Pinça da FOTO pelo gesture-handler, e não à mão: a versão com
  // PanResponder (25/08) não pegava no aparelho.
  const ampliarFoto = Gesture.Pinch()
    .onBegin(() => {
      escalaAoIniciar.current = escalaAtual.current;
    })
    .onUpdate((evento) => {
      const nova = Math.min(
        AMPLIACAO_MAXIMA,
        Math.max(1, escalaAoIniciar.current * evento.scale)
      );
      escalaAtual.current = nova;
      escala.setValue(nova);
      aoAmpliar(nova > 1.02);
    })
    .onEnd(() => {
      // quase de volta ao tamanho natural é "acabei de olhar": volta inteiro,
      // senão a foto fica 1,03x torta e o fiscal não sabe como desfazer
      if (escalaAtual.current < 1.06) {
        escalaAtual.current = 1;
        escala.setValue(1);
        aoAmpliar(false);
      }
    })
    .runOnJS(true);

  // Os três gestos do carimbo andam JUNTOS (`Simultaneous`): girar e abrir
  // acontecem no mesmo movimento de dois dedos, e arrastar continua valendo
  // enquanto isso.
  const inicioArrasto = useRef({ x: 0, y: 0 });
  const arrastar = Gesture.Pan()
    .onBegin(() => {
      noGesto.current = true;
      inicioArrasto.current = { x: atual.current.x, y: atual.current.y };
    })
    .onUpdate((evento) => {
      const alvo = {
        x: inicioArrasto.current.x + evento.translationX,
        y: inicioArrasto.current.y + evento.translationY,
      };
      atual.current = { ...atual.current, ...alvo };
      posicao.setValue(alvo);
    })
    .onEnd(() => {
      noGesto.current = false;
      gravar();
    })
    .runOnJS(true);

  const giroAoIniciar = useRef(0);
  const girar = Gesture.Rotation()
    .onBegin(() => {
      noGesto.current = true;
      giroAoIniciar.current = atual.current.giro;
    })
    .onUpdate((evento) => {
      const graus = giroAoIniciar.current + (evento.rotation * 180) / Math.PI;
      atual.current = { ...atual.current, giro: graus };
      giro.setValue(graus);
    })
    .onEnd(() => {
      noGesto.current = false;
      gravar();
    })
    .runOnJS(true);

  const tamanhoAoIniciar = useRef(1);
  const abrir = Gesture.Pinch()
    .onBegin(() => {
      noGesto.current = true;
      tamanhoAoIniciar.current = atual.current.escala;
    })
    .onUpdate((evento) => {
      // teto e piso: carimbo maior que a foto não carimba nada, e menor que
      // isso ninguém lê no relatório impresso
      const nova = Math.min(3, Math.max(0.6, tamanhoAoIniciar.current * evento.scale));
      atual.current = { ...atual.current, escala: nova };
      tamanho.setValue(nova);
    })
    .onEnd(() => {
      noGesto.current = false;
      gravar();
    })
    .runOnJS(true);

  const gestoDoCarimbo = Gesture.Simultaneous(arrastar, girar, abrir);

  // Brasão: arrastar e abrir, como o carimbo, sem giro (escudo torto não
  // identifica melhor ninguém). Mesma lógica de fração e de gravar ao soltar.
  const medidasB = medidasDoBrasao(larguraFoto);
  const posicaoB = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const tamanhoB = useRef(new Animated.Value(evidencia.brasao_escala ?? 1)).current;
  const ladoBrasao = Animated.multiply(tamanhoB, medidasB.lado);
  const atualB = useRef({ x: 0, y: 0, escala: evidencia.brasao_escala ?? 1 });
  const noGestoB = useRef(false);

  useEffect(() => {
    if (noGestoB.current) return;
    const alvo = {
      x: (evidencia.brasao_x ?? 0) * larguraFoto,
      y: (evidencia.brasao_y ?? 0) * alturaFoto,
    };
    atualB.current = { ...atualB.current, ...alvo };
    posicaoB.setValue(alvo);
  }, [larguraFoto, alturaFoto, evidencia.brasao_x, evidencia.brasao_y, posicaoB]);

  const gravarBrasao = useCallback(() => {
    const x = larguraFoto > 0 ? atualB.current.x / larguraFoto : 0;
    const y = alturaFoto > 0 ? atualB.current.y / alturaFoto : 0;
    evidencia.brasao_x = x;
    evidencia.brasao_y = y;
    evidencia.brasao_escala = atualB.current.escala;
    salvarBrasao(evidencia.id, {
      ligado: evidencia.brasao_ligado === 1,
      x,
      y,
      escala: atualB.current.escala,
    }).catch(() => {});
  }, [evidencia, larguraFoto, alturaFoto]);

  const inicioArrastoB = useRef({ x: 0, y: 0 });
  const arrastarB = Gesture.Pan()
    .onBegin(() => {
      noGestoB.current = true;
      inicioArrastoB.current = { x: atualB.current.x, y: atualB.current.y };
    })
    .onUpdate((evento) => {
      const alvo = {
        x: inicioArrastoB.current.x + evento.translationX,
        y: inicioArrastoB.current.y + evento.translationY,
      };
      atualB.current = { ...atualB.current, ...alvo };
      posicaoB.setValue(alvo);
    })
    .onEnd(() => {
      noGestoB.current = false;
      gravarBrasao();
    })
    .runOnJS(true);

  const tamanhoBAoIniciar = useRef(1);
  const abrirB = Gesture.Pinch()
    .onBegin(() => {
      noGestoB.current = true;
      tamanhoBAoIniciar.current = atualB.current.escala;
    })
    .onUpdate((evento) => {
      const nova = Math.min(3, Math.max(0.5, tamanhoBAoIniciar.current * evento.scale));
      atualB.current = { ...atualB.current, escala: nova };
      tamanhoB.setValue(nova);
    })
    .onEnd(() => {
      noGestoB.current = false;
      gravarBrasao();
    })
    .runOnJS(true);

  const gestoDoBrasao = Gesture.Simultaneous(arrastarB, abrirB);

  return (
    <View style={[estilos.pagina, { width: largura }]}>
      <GestureDetector gesture={ampliarFoto}>
        <Animated.View
          testID="foto-ampliavel"
          style={{
            width: larguraFoto,
            height: alturaFoto,
            transform: [{ scale: escala }],
          }}
        >
          <Image
            // `resolverUri` como toda outra tela que mostra mídia: no iOS a
            // pasta do aplicativo muda de nome a cada reinstalação, e sem isto
            // a miniatura aparece e o visor abre preto
            source={{ uri: resolverUri(evidencia.uri) }}
            style={{ width: larguraFoto, height: alturaFoto }}
            resizeMode="contain"
            // A proporção vem do onLoad da própria imagem, e não de
            // `Image.getSize`: a segunda é uma chamada nativa à parte (que o
            // ambiente de teste nem tem), e esta já acontece de graça.
            onLoad={(evento) => {
              const { width: w, height: h } = evento.nativeEvent.source;
              if (w > 0 && h > 0) setProporcao(w / h);
            }}
          />

          {brasao ? (
            <GestureDetector gesture={gestoDoBrasao}>
              {/* canto superior ESQUERDO, o carimbo mora no direito; a folga
                  em volta é o alvo do dedo, como no carimbo */}
              <Animated.View
                testID="brasao-foto"
                style={[
                  estilos.areaDoBrasao,
                  {
                    top: medidasB.margem - FOLGA,
                    left: medidasB.margem - FOLGA,
                    transform: [{ translateX: posicaoB.x }, { translateY: posicaoB.y }],
                  },
                ]}
              >
                {/* ⚠ O tamanho muda a LARGURA e a ALTURA, nunca `scale` (Flávio,
                    19/10: "ao expandir fica totalmente pixelizada"). `scale`
                    estica o bitmap já desenhado no tamanho pequeno; largura de
                    verdade faz a imagem de 512 px ser redesenhada no tamanho
                    final. `resizeMethod="scale"` evita a redução de qualidade
                    que o Android faz ao decodificar. */}
                <Animated.Image
                  source={{ uri: resolverUri(brasao) }}
                  style={{ width: ladoBrasao, height: ladoBrasao, opacity: OPACIDADE_BRASAO }}
                  resizeMode="contain"
                  resizeMethod="scale"
                />
              </Animated.View>
            </GestureDetector>
          ) : null}

          {levaCarimbo(evidencia) ? (
            <GestureDetector gesture={gestoDoCarimbo}>
              {/* ⚠ A ÁREA DO GESTO é maior que o carimbo, e é isso que faz o
                  giro funcionar (Flávio, 26/08: arrastava e abria, mas não
                  girava). A pílula tem uns 24px de altura: num gesto de dois
                  dedos, o segundo cai fora dela, e sem os dois pontos dentro da
                  área não há rotação a calcular. O acolchoamento é transparente
                  e não muda o desenho, só o alvo. */}
              <Animated.View
                testID="carimbo-foto"
                style={[
                  estilos.areaDoCarimbo,
                  {
                    top: medidas.margem - FOLGA,
                    right: medidas.margem - FOLGA,
                    transform: [
                      { translateX: posicao.x },
                      { translateY: posicao.y },
                      {
                        rotate: giro.interpolate({
                          inputRange: [0, 360],
                          outputRange: ['0deg', '360deg'],
                        }),
                      },
                      { scale: tamanho },
                    ],
                  },
                ]}
              >
                <View
                  style={[
                    estilos.carimbo,
                    {
                      paddingHorizontal: medidas.padHorizontal,
                      paddingVertical: medidas.padVertical,
                    },
                  ]}
                >
                  <Text
                    style={[estilos.carimboTexto, { fontSize: medidas.fonte, lineHeight: medidas.linha }]}
                    numberOfLines={1}
                  >
                    {textoDoCarimbo(evidencia)}
                  </Text>
                </View>
              </Animated.View>
            </GestureDetector>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const estilos = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: '#000000' },
  pagina: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  voltar: {
    position: 'absolute',
    top: 14,
    left: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  contagem: {
    position: 'absolute',
    top: 22,
    alignSelf: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: raio.total,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  contagemTexto: { ...tipografia.dadoP, fontSize: 12, color: '#ffffff' },
  avisoCentral: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // canto superior direito da FOTO: onde menos atrapalha na maioria dos
  // enquadramentos de campo, que têm o assunto no centro e embaixo.
  //
  // São DUAS peças de propósito: a de fora é o alvo do dedo (transparente e
  // folgada, para o segundo dedo do gesto de girar cair dentro), a de dentro é
  // o carimbo que se vê.
  areaDoCarimbo: { position: 'absolute', maxWidth: '99%', padding: FOLGA },
  areaDoBrasao: { position: 'absolute', padding: FOLGA },
  carimbo: { backgroundColor: 'rgba(35,60,49,0.78)', borderRadius: raio.pequeno },
  carimboTexto: { ...tipografia.dado, color: '#ffffff' },
  // verde de mata, o mesmo da bandeja da câmera (Flávio, 26/08): o preto
  // translúcido era de outra família e destoava do resto do aplicativo
  barra: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: cores.superficieInversa,
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
  },
  descricao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: raio.grande,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  descricaoPressionada: { backgroundColor: 'rgba(255,255,255,0.16)' },
  descricaoTexto: { ...tipografia.corpoP, flex: 1, color: '#ffffff' },
  descricaoVazia: { color: 'rgba(255,255,255,0.55)' },
  aviso: { ...tipografia.apoio, color: 'rgba(255,255,255,0.7)', textAlign: 'center' },
  acoes: { flexDirection: 'row', justifyContent: 'center', gap: 12 },
  acao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: raio.total,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  acaoPrincipal: { backgroundColor: cores.primaria, borderColor: cores.primaria },
  // ligado em papel claro, como chip aceso: o verde do "Salvar" ao lado já é
  // a ação, e dois verdes iguais confundiriam o que é escolha e o que é botão
  acaoLigada: { backgroundColor: cores.superficie, borderColor: cores.superficie },
  acaoTexto: { ...tipografia.rotuloP, color: cores.sobrePrimaria },
});
