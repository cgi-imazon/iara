// Confirmação que aparece, fica um instante e esmaece.
//
// Existe porque na câmera o fiscal não tinha como saber se a foto entrou:
// a prévia volta a mostrar o mesmo enquadramento, e a contagem da bandeja
// ("3 fotos") é pequena e fica longe do olho, que nesse momento está no
// disparador. Sem resposta visível, o fiscal fotografa a mesma coisa duas e
// três vezes por desconfiança.
//
// Ela é AVISO, não controle: `pointerEvents="none"`, porque cai bem no meio
// da tela e o dedo do fiscal precisa continuar chegando no disparador para a
// foto seguinte. Fica no meio de propósito: é onde o olho já está.
//
// Some sozinha e não deixa nada para trás (`visivel` volta a false no fim da
// animação): mensagem de confirmação que precisa ser fechada à mão é pior que
// nenhuma.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text } from 'react-native';

import { cores, raio, tipografia } from '../tema';
import Icone, { NomeIcone } from './Icone';

// Entrada rápida (a confirmação tem que ser imediata para valer), espera
// suficiente para ser lida sem pressa e saída lenta, que é o que lê como
// "acabou" em vez de "sumiu".
const ENTRADA_MS = 140;
const ESPERA_MS = 950;
const SAIDA_MS = 420;

interface Props {
  texto: string;
  /** Ícone da pílula; `check_circle` é o da confirmação de captura. */
  icone?: NomeIcone;
  /** Contador: cada incremento mostra o aviso de novo, do começo. */
  gatilho: number;
  /** Quanto fica parado antes de esmaecer; frase mais longa pede mais. */
  esperaMs?: number;
  /** `limao`: limão da paleta, translúcido, com tinta escura, para orientação
   *  que passa por cima da tela (04/12; era um cinza claro desde 03/12). O
   *  escuro continua sendo o da câmera, sobre foto. */
  tom?: 'escuro' | 'limao';
  testID?: string;
}

export default function AvisoRapido({
  texto,
  icone = 'check_circle',
  gatilho,
  esperaMs = ESPERA_MS,
  tom = 'escuro',
  testID = 'aviso-rapido',
}: Props) {
  const limao = tom === 'limao';
  const [visivel, setVisivel] = useState(false);
  const opacidade = useRef(new Animated.Value(0)).current;
  // a animação termina depois da tela sair (voltar durante o aviso é comum):
  // sem esta guarda, o fim chama setState em componente desmontado
  const vivo = useRef(true);

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  useEffect(() => {
    if (gatilho <= 0) return;
    setVisivel(true);
    opacidade.setValue(0);
    const sequencia = Animated.sequence([
      Animated.timing(opacidade, {
        toValue: 1,
        duration: ENTRADA_MS,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.delay(esperaMs),
      Animated.timing(opacidade, {
        toValue: 0,
        duration: SAIDA_MS,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    ]);
    // `finished` é false quando a rajada de fotos interrompe o aviso anterior:
    // aí quem esconde é a sequência nova, não esta.
    sequencia.start(({ finished }) => {
      if (finished && vivo.current) setVisivel(false);
    });
    return () => sequencia.stop();
  }, [gatilho, opacidade, esperaMs]);

  if (!visivel) return null;

  return (
    <Animated.View
      pointerEvents="none"
      testID={testID}
      accessibilityRole="alert"
      // no Android o leitor de tela anuncia sozinho o que entra na região
      accessibilityLiveRegion="polite"
      style={[estilos.pilula, limao && estilos.pilulaLimao, { opacity: opacidade }]}
    >
      <Icone
        nome={icone}
        cor={limao ? cores.sobreChamada : cores.sobreSuperficieInversa}
        tamanho={20}
        preenchido
      />
      <Text style={[estilos.texto, limao && estilos.textoLimao]}>{texto}</Text>
    </Animated.View>
  );
}

const estilos = StyleSheet.create({
  // Verde escuro sólido, o mesmo da bandeja da câmera: sobre uma foto qualquer
  // (céu claro, barranco, mata escura) o contraste tem que vir da própria
  // pílula, e não do que estiver atrás dela.
  pilula: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: cores.superficieInversa,
    borderRadius: raio.total,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  // O limão da chamada (`cores.chamada`, #C6DE3A) a 82%: translúcido o bastante
  // para ler como passageiro, e não tanto que o texto de baixo vaze pela frase
  // (a 30% o "Buscar" aparecia através do aviso). Tinta `sobreChamada`, como
  // em todo fundo limão. Simulador aprovado em 04/12:
  // entregas-sumauma/12-ajuda-e-lista-vazia/.
  pilulaLimao: {
    backgroundColor: 'rgba(198, 222, 58, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(140, 160, 30, 0.55)',
    paddingVertical: 9,
  },
  textoLimao: { ...tipografia.rotuloP, color: cores.sobreChamada },
  // `flexShrink` para a frase longa quebrar em duas linhas dentro da pílula em
  // vez de vazar pela borda: o aviso do GPS na câmera não cabe em uma linha
  texto: {
    ...tipografia.rotulo,
    fontSize: 15,
    flexShrink: 1,
    color: cores.sobreSuperficieInversa,
  },
});
