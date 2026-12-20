import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
// Exigência do menu lateral: sem esta raiz o gesto de arrastar a gaveta não
// chega ao navegador (falha muda, sem erro no console).
import { GestureHandlerRootView } from 'react-native-gesture-handler';
// Sem este provedor, useSafeAreaInsets devolve zero fora dos navegadores (a
// tela de login é renderizada aqui, antes de existir navegação) e todo cálculo
// de margem inferior vira no-op silencioso.
//
// `initialMetrics` não é detalhe: sem elas o provedor NÃO renderiza os filhos
// até o módulo nativo responder com as medidas. Em produção isso é um quadro em
// branco no start; no Jest o evento nunca chega e a árvore fica vazia para
// sempre. O fallback em zero cobre o ambiente de teste.
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';

const MEDIDAS_INICIAIS = initialWindowMetrics ?? {
  frame: { x: 0, y: 0, width: 0, height: 0 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

import { contarFila } from './src/bd/fila';
import { descartarVaziasAntigas } from './src/bd/ocorrencias';
import { silenciarFalhaDeTile } from './src/mapa/logDoMapa';
import { useEventoLocal } from './src/eventos';
import { useFontesSumauma } from './src/fontes';
import Navegacao from './src/navegacao';
import { carregarSessao, revalidarSessao, sair, Sessao } from './src/sessao';
import TelaLogin from './src/telas/TelaLogin';
import { cores } from './src/tema';

// Tile que falha pela rede não vira tela vermelha (ver src/mapa/logDoMapa.ts).
silenciarFalhaDeTile();

export default function App() {
  const [carregando, setCarregando] = useState(true);
  const [sessao, setSessao] = useState<Sessao | null>(null);
  // não bloqueia a interface: sem as fontes, abre na do sistema e troca depois
  useFontesSumauma();
  useEventoLocal('sessao-mudou', () => {
    carregarSessao().then((s) => {
      if (s) setSessao(s);
    });
  });

  useEffect(() => {
    carregarSessao().then((s) => {
      setSessao(s);
      setCarregando(false);
      // Revalida em segundo plano, sem segurar a abertura: a identidade em
      // cache é o que faz o segundo dia de campo funcionar sem rede, mas ela
      // não sabe se o refresh do Supabase ainda vale. Quando ele vence, o
      // aplicativo parecia logado e a fila voltava com "permission denied"
      // (23/08). Sem rede, `revalidarSessao` devolve a sessão local e ninguém
      // é deslogado: só derruba quando o servidor RESPONDE que não há sessão.
      if (s) {
        revalidarSessao()
          .then((atual) => setSessao(atual))
          .catch(() => {});
        // Recolhe o que ficou vazio em sessões anteriores (Flávio, 25/08):
        // ocorrência sem nada dentro não é listada, então ninguém consegue
        // reabri-la para apagar. Só na ABERTURA, e não a cada carga da lista:
        // a ocorrência que o fiscal acabou de criar também está vazia, e uma
        // varredura de fundo apagaria a que ele tem na frente.
        descartarVaziasAntigas().catch(() => {});
      }
    });
  }, []);

  if (carregando) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: cores.superficie }}>
        <ActivityIndicator color={cores.primaria} size="large" />
      </View>
    );
  }

  return (
    <SafeAreaProvider initialMetrics={MEDIDAS_INICIAIS}>
      <GestureHandlerRootView style={{ flex: 1 }}>
      {sessao ? (
        <Navegacao
          sessao={sessao}
          aoSair={async () => {
            // Pendência não se perde ao sair (fica no aparelho, com dono), mas
            // só sobe quando ESTA pessoa entrar de novo: em celular de
            // secretaria, quem sai precisa saber disso antes (03/12/2026).
            const pendentes = await contarFila().catch(() => 0);
            const confirmar = () => {
              sair();
              setSessao(null);
            };
            if (pendentes === 0) return confirmar();
            Alert.alert(
              'Ainda há registros por enviar',
              `${pendentes === 1 ? '1 item ainda não subiu' : `${pendentes} itens ainda não subiram`} ao servidor. ` +
                'Eles ficam guardados neste celular e sobem quando você entrar de novo. ' +
                'Quem entrar com outra conta não vê nem envia nada seu.',
              [
                { text: 'Continuar aqui', style: 'cancel' },
                { text: 'Sair assim mesmo', style: 'destructive', onPress: confirmar },
              ]
            );
          }}
        />
      ) : (
        <TelaLogin aoEntrar={setSessao} />
      )}
      {/* fundo osso claro: ícones escuros na barra de status; no login o fundo é
          verde e eles ficam claros */}
      <StatusBar style={sessao ? 'dark' : 'light'} />
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}
