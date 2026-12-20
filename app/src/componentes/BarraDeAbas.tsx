// Barra inferior do canvas Orvalho da Mata: Ocorrências à esquerda, Mapa à
// direita e o botão de registrar no meio, subindo acima da barra.
//
// É barra desenhada à mão, e não `tabBarIcon`, por causa do botão central: ele
// não é uma aba (não tem estado "ativo", não guarda pilha própria) e sim uma
// ação que abre "Registrar o quê?" sobre a ocorrência ativa. Fingir que é aba
// deixava uma rota fantasma no histórico.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { abrirOcorrenciaAlheia, criarOcorrencia, listarOcorrencias } from '../bd/ocorrencias';
import { useEventoLocal } from '../eventos';
import { buscarAbertasPerto, OcorrenciaPerto } from '../ocorrenciasPerto';
import { cores, elevacao, raio, tipografia } from '../tema';
import FolhaOcorrenciaPerto from './FolhaOcorrenciaPerto';
import Icone, { NomeIcone } from './Icone';

// Aviso "outro fiscal abriu ocorrência aqui perto" antes de criar (F2, 0127).
// Desligado em 04/12/2026, para depois: o botão cria direto, sem perguntar ao
// servidor. Folha, busca e RPC continuam prontas; religar é trocar para true
// e tirar o it.skip do teste da folha em App.test.tsx.
const AVISO_DE_OCORRENCIA_PERTO = false;

const ROTULOS: Record<string, { rotulo: string; icone: NomeIcone }> = {
  Ocorrencias: { rotulo: 'Ocorrências', icone: 'list_alt' },
  Mapa: { rotulo: 'Mapa', icone: 'explore' },
};

// Telas de dentro das abas onde a barra não faz sentido. Na câmera ela roubava
// 82px de enquadramento e encostava o disparador no gesto do sistema; no
// detalhe e na ficha ela oferece "REGISTRAR" numa outra ocorrência enquanto o
// fiscal está com esta aberta na frente, que é o pior tipo de ambiguidade.
// Em todas, o caminho de volta é a seta do cabeçalho.
const SEM_BARRA = ['Camera', 'Detalhe', 'Constatacao', 'Audio', 'Documento'];

// Pulso em volta do botão de registrar, no aparelho que ainda não tem nenhuma
// ocorrência. Círculo que cresce e volta, e não um aro parado: o olho ignora
// forma estática na barra, que é onde ele menos procura novidade.
//
// `useNativeDriver` porque escala e opacidade rodam na thread de interface: no
// meio do campo, com a lista carregando e a fila subindo, animação em JS
// engasga e o pulso vira tremor.
function PulsoDoBotao() {
  const passo = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const laco = Animated.loop(
      Animated.sequence([
        Animated.timing(passo, {
          toValue: 1,
          duration: 1100,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(passo, {
          toValue: 0,
          duration: 900,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );
    laco.start();
    // parar ao desmontar: laço infinito que sobrevive à tela é bateria em campo
    return () => laco.stop();
  }, [passo]);

  return (
    <Animated.View
      pointerEvents="none"
      testID="halo-registrar"
      style={[
        estilos.pulso,
        {
          opacity: passo.interpolate({ inputRange: [0, 1], outputRange: [0.22, 0.04] }),
          transform: [
            { scale: passo.interpolate({ inputRange: [0, 1], outputRange: [0.72, 1] }) },
          ],
        },
      ]}
    />
  );
}

export default function BarraDeAbas({ state, navigation }: BottomTabBarProps) {
  const margens = useSafeAreaInsets();
  const [abrindo, setAbrindo] = useState(false);
  // ocorrências de outros fiscais aqui perto, quando há (ver registrar)
  const [perto, setPerto] = useState<OcorrenciaPerto[]>([]);
  // a folha fecha no primeiro toque; o ref segura o segundo, que chegaria
  // antes de o estado mudar e abriria a mesma ocorrência duas vezes
  const escolhendo = useRef(false);
  // Aparelho novo: o halo aponta o botão enquanto não existe nenhuma
  // ocorrência, e some sozinho na primeira. É a única insistência do
  // onboarding na barra, e ela se apaga com o primeiro toque certo.
  const [primeiraVez, setPrimeiraVez] = useState(false);

  const contar = useCallback(() => {
    listarOcorrencias()
      .then((lista) => setPrimeiraVez(lista.length === 0))
      .catch(() => setPrimeiraVez(false));
  }, []);

  useEffect(contar, [contar]);
  // criar, apagar e sincronizar passam pela fila: é o sinal que existe
  useEventoLocal('fila-mudou', contar);

  const rotaDeDentro = getFocusedRouteNameFromRoute(state.routes[state.index]);
  if (rotaDeDentro && SEM_BARRA.includes(rotaDeDentro)) return null;

  function Aba({ nome, indice }: { nome: string; indice: number }) {
    const ativo = state.index === indice;
    const cor = ativo ? cores.barraAtiva : cores.barraTexto;
    const { rotulo, icone } = ROTULOS[nome];
    return (
      <Pressable
        accessibilityRole="tab"
        accessibilityState={{ selected: ativo }}
        accessibilityLabel={rotulo}
        testID={`aba-${nome.toLowerCase()}`}
        onPress={() => {
          const evento = navigation.emit({
            type: 'tabPress',
            target: state.routes[indice].key,
            canPreventDefault: true,
          });
          if (!ativo && !evento.defaultPrevented) navigation.navigate(nome);
        }}
        style={estilos.aba}
      >
        <Icone nome={icone} cor={cor} tamanho={26} preenchido={ativo} />
        <Text style={[estilos.abaTexto, { color: cor }]}>{rotulo}</Text>
      </Pressable>
    );
  }

  // O + sempre abre uma OCORRÊNCIA NOVA, e cai direto na linha do tempo dela.
  //
  // Antes ele reaproveitava a ocorrência aberta, e uma folha perguntava qual.
  // A pergunta saiu junto com a palavra "diligência" (21/08 e 22/08): ocorrência
  // é o balde de evidências de um fato, e fato novo é ocorrência nova. Continuar
  // uma existente é tocar nela na lista, que é o gesto que o fiscal já faz.
  //
  // Exceção (F2, 0127): com sinal, se outro fiscal abriu ocorrência aqui perto,
  // a folha pergunta antes se é a mesma. Sem sinal ou sem resposta em 5 s, o
  // botão faz o de sempre. DESLIGADA em 04/12/2026 (Guilherme: "deixaremos
  // para depois"): ver AVISO_DE_OCORRENCIA_PERTO no topo.

  function abrir(id: string) {
    navigation.navigate('Ocorrencias', { screen: 'Detalhe', params: { id } });
  }


  async function registrarNela(o: OcorrenciaPerto) {
    if (escolhendo.current) return;
    escolhendo.current = true;
    setPerto([]);
    try {
      const local = await abrirOcorrenciaAlheia(o);
      abrir(local.id);
    } finally {
      escolhendo.current = false;
    }
  }

  async function criarNova() {
    if (escolhendo.current) return;
    escolhendo.current = true;
    setPerto([]);
    try {
      const nova = await criarOcorrencia();
      abrir(nova.id);
    } finally {
      escolhendo.current = false;
    }
  }

  async function registrar() {
    if (abrindo) return;
    if (!AVISO_DE_OCORRENCIA_PERTO) {
      await criarNova();
      return;
    }
    setAbrindo(true);
    try {
      const achadas = await buscarAbertasPerto();
      if (achadas.length > 0) setPerto(achadas);
      else await criarNova();
    } finally {
      setAbrindo(false);
    }
  }

  return (
    <View style={[estilos.barra, { height: 82 + margens.bottom, paddingBottom: margens.bottom }]}>
      <Aba nome="Ocorrencias" indice={0} />

      <View style={estilos.centro}>
        {/* O anel existe sempre, e só ganha cor no primeiro uso: assim o botão
            fica no mesmo pixel com e sem onboarding, e nada dança quando a
            primeira ocorrência nasce. */}
        <View style={estilos.anel}>
          {primeiraVez ? <PulsoDoBotao /> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Registrar"
            testID="botao-registrar"
            onPress={registrar}
            style={({ pressed }) => [estilos.botao, pressed && estilos.botaoPressionado]}
          >
            {/* até 5 s perguntando ao servidor se há ocorrência perto */}
            {abrindo ? (
              <ActivityIndicator color={cores.sobreChamada} />
            ) : (
              <Icone nome="add" cor={cores.sobreChamada} tamanho={32} />
            )}
          </Pressable>
        </View>
        <Text style={estilos.botaoTexto}>REGISTRAR</Text>
      </View>

      <Aba nome="Mapa" indice={1} />

      <FolhaOcorrenciaPerto
        visivel={perto.length > 0}
        perto={perto}
        aoRegistrarNela={(o) => void registrarNela(o)}
        aoCriarNova={() => void criarNova()}
        aoFechar={() => setPerto([])}
      />

    </View>
  );
}

const estilos = StyleSheet.create({
  barra: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    backgroundColor: cores.barraFundo,
    borderTopWidth: 1,
    borderTopColor: cores.barraFundo,
  },
  aba: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5, alignSelf: 'stretch' },
  abaTexto: { ...tipografia.pilula, fontSize: 12, textTransform: 'none', letterSpacing: 0.3 },
  centro: { flex: 1, alignItems: 'center' },
  // 96 de lado com 48 para cima e 16 para baixo: o botão continua com o centro
  // exatamente na borda da barra, e o rótulo REGISTRAR não desce um pixel
  // berço de 96 com 48 para cima e 16 para baixo: sobram os mesmos 32 de fluxo
  // que o botão de 64 ocupava sozinho, então o rótulo REGISTRAR não se move
  // quando o pulso entra ou sai
  anel: {
    width: 96,
    height: 96,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -48,
    marginBottom: -16,
  },
  // raio pela metade da largura, e não 999: o valor grande vinha do token de
  // pílula e o Android desenhou um quadrado
  pulso: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: cores.chamada,
  },
  botao: {
    width: 64,
    height: 64,
    borderRadius: raio.total,
    backgroundColor: cores.chamada,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: cores.barraFundo,
    ...elevacao.flutuante,
  },
  botaoPressionado: { backgroundColor: cores.chamadaPressionada },
  botaoTexto: {
    ...tipografia.pilula,
    fontSize: 12,
    letterSpacing: 0.96,
    color: cores.barraAtiva,
    marginTop: 8,
  },
});
