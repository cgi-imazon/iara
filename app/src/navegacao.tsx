// Navegação do canvas Orvalho da Mata: menu lateral para o que não é de uso
// constante (Ocorrências, Fila de envio, Ajustes, Sair) e a barra inferior com
// duas abas mais o botão de registrar no meio.
//
// Cabeçalho: existe UM só por tela. A gaveta não desenha o dela, senão o
// header da pilha aparece embaixo do header da gaveta e os dois juntos comem
// um quarto da tela. Quem desenha é sempre a pilha de dentro: hambúrguer na
// raiz, seta de voltar nas demais, e o atalho da fila de envio à direita.
import { useCallback, useEffect, useState } from 'react';
import { DrawerActions, NavigationContainer, useNavigation } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createDrawerNavigator, type DrawerNavigationProp } from '@react-navigation/drawer';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { ParamListBase } from '@react-navigation/native';
import { useFocusEffect } from '@react-navigation/native';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';

import { listarFila } from './bd/fila';
import { useEventoLocal } from './eventos';
import { iniciarMotorSync } from './motorSync';
import type { Sessao } from './sessao';
import { atualizarAlertasSeVelho } from './mapa/alertas';
import { cores, raio } from './tema';
import BarraDeAbas from './componentes/BarraDeAbas';
import FaixaConexao from './componentes/FaixaConexao';
import Icone from './componentes/Icone';
import MenuLateral from './componentes/MenuLateral';
import TelaAgente from './telas/TelaAgente';
import TelaAjustes from './telas/TelaAjustes';
import TelaEquipe from './telas/TelaEquipe';
import TelaSenhas from './telas/TelaSenhas';
import TelaAudio from './telas/TelaAudio';
import TelaCamera from './telas/TelaCamera';
import TelaConstatacao from './telas/TelaConstatacao';
import TelaDocumento from './telas/TelaDocumento';
import TelaMapa from './telas/TelaMapa';
import TelaOcorrencia from './telas/TelaOcorrencia';
import TelaOcorrencias from './telas/TelaOcorrencias';
import TelaSinc from './telas/TelaSinc';
import TelaTexto from './telas/TelaTexto';

export type PilhaOcorrencias = {
  Lista: undefined;
  Detalhe: { id: string };
  Audio: { ocorrenciaId: string };
  Constatacao: { ocorrenciaId: string };
  Camera: {
    ocorrenciaId: string;
    tipo: 'foto' | 'documento';
    tipoDocumento?: string | null;
    // a página nasce dentro de UM documento, e é o id dele que diz qual
    documentoId?: string | null;
    tipoDocumentoOutro?: string | null;
    numeroDocumento?: string | null;
    pagina?: number | null;
  };
  Documento: {
    ocorrenciaId: string;
    tipoInicial?: string;
    // continuar um documento que já existe (toque no cartão da linha do tempo):
    // é o ID que diz qual, nunca o tipo, que se repete de propósito
    documentoId?: string;
    // continuar documento capturado antes da 25/08, que não tem id próprio
    numeroInicial?: string;
    // nome livre, quando o tipo é "outro"
    nomeOutro?: string;
  };
  // toda entrada de texto do aplicativo: nota, área, CAR, tipo novo, descrição
  // da foto. É TELA e não folha porque o teclado do Android cobre a folha
  Texto: {
    ocorrenciaId: string;
    campo: 'nota' | 'area' | 'car' | 'tipo' | 'descricao' | 'nome_ponto' | 'tipo_documento';
    evidenciaId?: string;
    // o documento que fez a pergunta, para a resposta voltar para ELE
    documentoId?: string;
  };
};

export type PilhaMapa = {
  // `alertaId` chega de fora do mapa: é o "Ver no mapa" da folha do alerta, na
  // linha do tempo da ocorrência
  MapaBase: { alertaId?: number } | undefined;
};

const Abas = createBottomTabNavigator();
const Gaveta = createDrawerNavigator();
const Pilha = createNativeStackNavigator<PilhaOcorrencias>();
const PilhaDoMapa = createNativeStackNavigator<PilhaMapa>();

// Atalho para a fila de envio, à direita do cabeçalho, com o ponto terracota
// quando há coisa guardada no aparelho. É o mesmo sinal da faixa e do menu:
// o fiscal precisa reconhecer "tem coisa aqui dentro" sem ler.
function BotaoFila() {
  const navegacao = useNavigation();
  const [pendentes, setPendentes] = useState(0);

  const contar = useCallback(() => {
    listarFila()
      .then((itens) => setPendentes(itens.length))
      .catch(() => setPendentes(0));
  }, []);

  useFocusEffect(contar);
  // o ponto terracota apaga sozinho quando a fila termina de subir
  useEventoLocal('fila-mudou', contar);
  useEventoLocal('sync-mudou', contar);

  return (
    <Pressable
      onPress={() => navegacao.navigate('Sincronizacao' as never)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Fila de envio"
      testID="botao-fila"
      style={estilos.acaoCabecalho}
    >
      <Icone nome="sync" cor={cores.primaria} tamanho={24} preenchido />
      {pendentes > 0 ? <View style={estilos.ponto} /> : null}
    </Pressable>
  );
}

// A gaveta não empilha rota, então `goBack` dela cai fora do navegador. O
// caminho certo é voltar para as abas, que é de onde o fiscal sempre veio.
function BotaoVoltar() {
  const navegacao = useNavigation();
  return (
    <Pressable
      onPress={() => navegacao.navigate('Abas' as never)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Voltar"
      style={estilos.acaoCabecalho}
      testID="botao-voltar"
    >
      <Icone nome="arrow_back" cor={cores.sobreSuperficieVariante} tamanho={26} />
    </Pressable>
  );
}

function BotaoMenu() {
  const navegacao = useNavigation();
  return (
    <Pressable
      onPress={() => navegacao.dispatch(DrawerActions.openDrawer())}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Menu"
      style={estilos.acaoCabecalho}
      testID="botao-menu"
    >
      <Icone nome="menu" cor={cores.sobreSuperficieVariante} tamanho={26} />
    </Pressable>
  );
}

// O logo do kit da Iara, na versão para fundo claro (B3, 02/12/2026): "ia" no
// verde-folha, "ra" no verde-escuro. Mesmo enquadramento do PNG da entrada.
function TituloIara() {
  return (
    <Image
      source={require('../assets/iara-nome-sobre-claro.png')}
      style={{ width: 57, height: 24 }}
      resizeMode="contain"
      accessibilityRole="header"
      accessibilityLabel="Iara"
    />
  );
}

// Cabeçalho de 64px sobre o fundo claro. O título é SEMPRE o nome do produto, como
// na tela de entrada: quem está em campo precisa reconhecer o aplicativo de
// relance, e o nome da tela já aparece grande no corpo dela. Repetir "Ajustes"
// no topo e no corpo era só ruído.
const CABECALHO = {
  headerStyle: { backgroundColor: cores.superficie },
  headerTintColor: cores.sobreSuperficieVariante,
  headerTitleAlign: 'center' as const,
  headerShadowVisible: false,
  headerTitle: () => <TituloIara />,
  headerRight: () => <BotaoFila />,
  headerBackButtonDisplayMode: 'minimal' as const,
};

// A faixa de "sem internet" entra por AQUI, e não tela a tela. O mecanismo é o
// mesmo raciocínio de `useEspacoInferior`: consertar tela a tela é o jeito de
// sempre sobrar uma, e a que sobra é a que o fiscal está usando quando o sinal
// cai. `screenLayout` embrulha toda tela da pilha; a lista de exceções fica num
// lugar só, logo abaixo.
//
// - Câmera: tela preta de enquadramento, sem cabeçalho. Faixa ali é altura
//   roubada da foto, e não há nada para fazer com a informação naquele momento.
// - Mapa: não tem cabeçalho, então a faixa desconta a barra de status sozinha.
//   Ela EMPURRA o mapa, e não flutua: por cima, cobria a barra de busca, que é
//   o primeiro alvo de toque da tela.
const SEM_FAIXA = ['Camera'];
const SEM_CABECALHO = ['MapaBase'];

function comFaixa(rota: string, filhos: React.ReactElement, aoVerFila: () => void) {
  if (SEM_FAIXA.includes(rota)) return filhos;
  return (
    <View style={estilos.pilha}>
      <FaixaConexao semCabecalho={SEM_CABECALHO.includes(rota)} aoVerFila={aoVerFila} />
      {filhos}
    </View>
  );
}

// Só a raiz da pilha abre a gaveta. Toda tela empurrada em cima leva seta de
// voltar, inclusive as que vieram do próprio menu: a gaveta continua a um toque
// dali, e a seta é o gesto que o polegar já conhece.
const CABECALHO_RAIZ = {
  ...CABECALHO,
  headerLeft: () => <BotaoMenu />,
};

function TelasDoMapa() {
  const navegacao = useNavigation<DrawerNavigationProp<ParamListBase>>();
  return (
    <PilhaDoMapa.Navigator
      screenOptions={CABECALHO}
      screenLayout={({ route, children }) =>
        comFaixa(route.name, children, () => navegacao.navigate('Sincronizacao'))
      }
    >
      <PilhaDoMapa.Screen name="MapaBase" options={{ headerShown: false }}>
        {({ navigation, route }) => (
          <TelaMapa
            alertaParaAbrir={route.params?.alertaId}
            // o parâmetro é um recado, não um estado: consumido uma vez, sai,
            // senão voltar à aba do mapa reabriria o mesmo alerta para sempre
            aoConsumirAlerta={() => navigation.setParams({ alertaId: undefined })}
          />
        )}
      </PilhaDoMapa.Screen>
    </PilhaDoMapa.Navigator>
  );
}

function PilhaDeOcorrencias() {
  const navegacao = useNavigation<DrawerNavigationProp<ParamListBase>>();
  return (
    <Pilha.Navigator
      screenOptions={CABECALHO}
      screenLayout={({ route, children }) =>
        comFaixa(route.name, children, () => navegacao.navigate('Sincronizacao'))
      }
    >
      <Pilha.Screen
        name="Lista"
        component={TelaOcorrencias}
        options={CABECALHO_RAIZ}
      />
      <Pilha.Screen
        name="Detalhe"
        component={TelaOcorrencia}
        options={{}}
      />
      <Pilha.Screen name="Constatacao" component={TelaConstatacao} options={{}} />
      <Pilha.Screen name="Texto" component={TelaTexto} options={{}} />
      <Pilha.Screen name="Audio" component={TelaAudio} options={{}} />
      <Pilha.Screen
        name="Camera"
        component={TelaCamera}
        options={{ headerShown: false, animation: 'fade' }}
      />
      <Pilha.Screen
        name="Documento"
        component={TelaDocumento}
        options={{}}
      />
    </Pilha.Navigator>
  );
}

function AbasDeCampo() {
  return (
    <Abas.Navigator
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <BarraDeAbas {...props} />}
    >
      <Abas.Screen
        name="Ocorrencias"
        component={PilhaDeOcorrencias}
        options={{ title: 'Ocorrências' }}
      />
      <Abas.Screen name="Mapa" component={TelasDoMapa} options={{ title: 'Mapa' }} />
    </Abas.Navigator>
  );
}

export default function Navegacao({ sessao, aoSair }: { sessao: Sessao; aoSair: () => void }) {
  // A fila sobe sozinha: o motor decide quando (fila nova, volta do segundo
  // plano, rede de volta, ronda de fundo). O botão da fila de envio virou
  // insistência, não o caminho normal.
  useEffect(iniciarMotorSync, []);

  // Os alertas do mapa pegam carona na janela de rede, só se o cache tem mais
  // de um dia; quem nunca baixou o recorte continua sem nada até o botão.
  useEffect(() => {
    atualizarAlertasSeVelho(24);
    const desligar = NetInfo.addEventListener((estado) => {
      if (estado.isConnected) atualizarAlertasSeVelho(24);
    });
    return desligar;
  }, []);

  return (
    <NavigationContainer>
      <Gaveta.Navigator
        drawerContent={(props) => <MenuLateral {...props} sessao={sessao} aoSair={aoSair} />}
        screenOptions={{
          headerShown: false,
          drawerStyle: { backgroundColor: cores.superficie, width: 330 },
        }}
      >
        <Gaveta.Screen name="Abas" component={AbasDeCampo} options={{ title: 'Iara' }} />
        <Gaveta.Screen
          name="Sincronizacao"
          options={{ ...CABECALHO, headerShown: true, headerLeft: () => <BotaoVoltar /> }}
        >
          {/* a fila precisa saber sair: quando o refresh vence, entrar de novo
              é o que destrava o envio, e o fiscal está olhando exatamente esta
              tela quando descobre isso */}
          {() => (
            <View style={estilos.pilha}>
              <FaixaConexao />
              <TelaSinc aoSair={aoSair} />
            </View>
          )}
        </Gaveta.Screen>
        {/* Dados do agente e senhas: chegam por Ajustes, não pelo menu, porque
            não são destino frequente - são conserto pontual. */}
        {/* ⚠ As duas trazem a FaixaConexao na mão, como manda o teste de
            navegação: tela de gaveta não está em pilha e não a recebe pelo
            `screenLayout`. E são justamente as duas que NÃO funcionam offline -
            perfil e senha vivem no servidor -, então a faixa aqui não é
            formalidade: é o aviso que explica por que o botão não respondeu. */}
        <Gaveta.Screen
          name="Agente"
          options={{ ...CABECALHO, headerShown: true, headerLeft: () => <BotaoVoltar />, title: 'Seus dados' }}
        >
          {() => (
            <View style={estilos.pilha}>
              <FaixaConexao />
              <TelaAgente />
            </View>
          )}
        </Gaveta.Screen>
        <Gaveta.Screen
          name="Senhas"
          options={{ ...CABECALHO, headerShown: true, headerLeft: () => <BotaoVoltar />, title: 'Mudar senha' }}
        >
          {() => (
            <View style={estilos.pilha}>
              <FaixaConexao />
              <TelaSenhas />
            </View>
          )}
        </Gaveta.Screen>
        {/* Equipe (03/12/2026): "Gerenciar equipe" para a coordenação. */}
        <Gaveta.Screen
          name="Equipe"
          options={{ ...CABECALHO, headerShown: true, headerLeft: () => <BotaoVoltar />, title: sessao.papel === 'coordenador' ? 'Gerenciar equipe' : 'Equipe' }}
        >
          {() => (
            <View style={estilos.pilha}>
              <FaixaConexao />
              <TelaEquipe />
            </View>
          )}
        </Gaveta.Screen>
        <Gaveta.Screen
          name="Ajustes"
          options={{ ...CABECALHO, headerShown: true, headerLeft: () => <BotaoVoltar /> }}
        >
          {() => (
            <View style={estilos.pilha}>
              <FaixaConexao />
              <TelaAjustes sessao={sessao} />
            </View>
          )}
        </Gaveta.Screen>
      </Gaveta.Navigator>
    </NavigationContainer>
  );
}

const estilos = StyleSheet.create({
  pilha: { flex: 1, backgroundColor: cores.superficie },
  acaoCabecalho: {
    width: 48,
    height: 48,
    borderRadius: raio.total,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ponto: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 10,
    height: 10,
    borderRadius: raio.total,
    backgroundColor: cores.secundaria,
    borderWidth: 2,
    borderColor: cores.superficie,
  },
});
