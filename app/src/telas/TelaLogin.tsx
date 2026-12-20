// Login (13/11/2026, igual à web; B3 em 03/12): o mapa de Altamira com o degradê
// verde por cima, a assinatura do kit (nome, filete e descritor), as abas
// "Entrar" e "Solicitar acesso", campos claros sobre o verde e o botão limão.
// Embaixo, o aviso da troca de nome e o estado da rede.
//
// Senha provisória (03/12/2026): quem entra com a senha que a coordenação gerou
// não passa daqui sem criar a própria (a 0128 não deixa a sessão provisória ver
// nada). É o mesmo fluxo do "Crie sua senha" da web.
//
// O indicador de sinal é de verdade (NetInfo), não enfeite: quem abre o
// aplicativo na vicinal precisa saber, antes de digitar, se a senha vai poder
// ser conferida agora ou se o aparelho vai trabalhar com a sessão guardada.
import { useState } from 'react';
import {
  Image,
  Pressable,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { POLITICA_DE_PRIVACIDADE, TERMOS_DE_USO } from '../links';
import { useTemSinal } from '../rede';
import { problemaDaSenha } from '../regraSenha';
import {
  criarSenhaDefinitiva,
  entrar,
  ERRO_CREDENCIAL,
  ERRO_PROVISORIA_VENCIDA,
  SenhaProvisoria,
  Sessao,
} from '../sessao';
import { supabase } from '../supabase';
import { useEspacoInferior } from '../margens';
import { cores, espacamento, fontes, tipografia } from '../tema';
import Botao from '../componentes/Botao';
import Campo from '../componentes/Campo';
import PedidoDeAcesso, { temPedidoDeAcesso } from '../componentes/PedidoDeAcesso';

interface Props {
  aoEntrar: (sessao: Sessao) => void;
}

// O mapa já vem com o degradê aplicado (1170 x 1410): sem dependência de
// gradiente no aplicativo.
const PROPORCAO_MAPA = 1410 / 1170;

// Recado opcional no pé da tela de entrada (ex.: troca de nome do sistema).
// Sem texto, não aparece.
const AVISO_LOGIN = (process.env.EXPO_PUBLIC_AVISO_LOGIN ?? '').trim();

export default function TelaLogin({ aoEntrar }: Props) {
  const espacoInferior = useEspacoInferior({
    sobBarraDeAbas: false,
    extra: 26,
  });
  const { width: largura } = useWindowDimensions();
  const [identificador, setIdentificador] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [aba, setAba] = useState<'entrar' | 'pedir'>('entrar');
  const [esqueci, setEsqueci] = useState(false);
  const [provisoria, setProvisoria] = useState<SenhaProvisoria | null>(null);
  const [vencida, setVencida] = useState(false);
  const [nova, setNova] = useState('');
  const [repetida, setRepetida] = useState('');
  const temSinal = useTemSinal();

  async function tentarEntrar() {
    setErro(null);
    setEnviando(true);
    try {
      aoEntrar(await entrar(identificador, senha));
    } catch (e) {
      if (e instanceof SenhaProvisoria) {
        setSenha('');
        setProvisoria(e);
        setVencida(e.vencida);
      } else {
        setErro(e instanceof Error ? e.message : 'Não foi possível entrar.');
      }
    } finally {
      setEnviando(false);
    }
  }

  async function salvarSenhaNova() {
    if (!provisoria) return;
    const problema = problemaDaSenha(nova, repetida);
    if (problema) {
      setErro(problema);
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      aoEntrar(await criarSenhaDefinitiva(provisoria.email, nova));
    } catch (e) {
      const texto = e instanceof Error ? e.message : 'Não foi possível criar a senha.';
      if (texto === ERRO_PROVISORIA_VENCIDA) setVencida(true);
      else setErro(texto);
    } finally {
      setEnviando(false);
    }
  }

  // Desiste da senha provisória: a sessão dela não serve para nada, sai junto.
  function voltarParaEntrada() {
    void supabase.auth.signOut().catch(() => undefined);
    setProvisoria(null);
    setVencida(false);
    setNova('');
    setRepetida('');
    setErro(null);
  }

  const corSinal = temSinal ? cores.entradaFolha : cores.entradaAtencao;

  return (
    <View style={estilos.fundo}>
      <Image
        source={require('../../assets/login-mapa.jpg')}
        style={[estilos.mapa, { width: largura, height: largura * PROPORCAO_MAPA }]}
        resizeMode="cover"
      />
      <KeyboardAvoidingView
        style={estilos.tela}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[estilos.conteudo, { paddingBottom: espacoInferior }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={estilos.marca}>
            <Image
              source={require('../../assets/iara-nome-sobre-verde.png')}
              style={estilos.nome}
              accessibilityRole="header"
              accessibilityLabel="Iara"
            />
            {/* assinatura do kit: nome, filete e descritor, como na web */}
            <View style={estilos.descritor}>
              <Text style={estilos.descritorTexto}>
                {'Inteligência Artificial para\nRelatórios Ambientais'}
              </Text>
            </View>
          </View>

          {provisoria ? (
            <View style={estilos.formulario} testID="crie-sua-senha">
              {vencida ? (
                <>
                  <Text style={estilos.titulo} accessibilityRole="header">
                    A senha provisória venceu
                  </Text>
                  <Text style={estilos.intro}>
                    Ela valia por 24 horas. Peça à coordenação da sua secretaria uma senha nova e
                    entre de novo com ela.
                  </Text>
                  <Botao
                    titulo="Voltar para a entrada"
                    variante="destaque"
                    aoTocar={voltarParaEntrada}
                    testID="voltar-entrada"
                  />
                </>
              ) : (
                <>
                  <Text style={estilos.titulo} accessibilityRole="header">
                    Crie sua senha
                  </Text>
                  <Text style={estilos.intro}>
                    Você entrou com a senha provisória que a coordenação gerou. Antes de começar,
                    crie a sua: pelo menos 8 caracteres, com letra maiúscula, letra minúscula e
                    número. Ela vale para o aplicativo e para a web.
                  </Text>
                  <Campo
                    escuro
                    rotulo="Nova senha"
                    secureTextEntry
                    value={nova}
                    onChangeText={setNova}
                    marcado={!!erro}
                    testID="campo-nova-senha"
                  />
                  <Campo
                    escuro
                    rotulo="Repita a senha"
                    secureTextEntry
                    value={repetida}
                    onChangeText={setRepetida}
                    erro={erro ?? undefined}
                    testID="campo-repetir-senha"
                  />
                  <Botao
                    titulo="Salvar e entrar"
                    variante="destaque"
                    carregando={enviando}
                    aoTocar={salvarSenhaNova}
                    testID="salvar-senha-nova"
                  />
                  <Pressable
                    onPress={voltarParaEntrada}
                    accessibilityRole="button"
                    hitSlop={8}
                    testID="voltar-entrada"
                  >
                    <Text style={estilos.link}>Sair</Text>
                  </Pressable>
                </>
              )}
            </View>
          ) : (
            <>
              {temPedidoDeAcesso() && (
              <View style={estilos.abas} accessibilityRole="tablist">
                {(
                  [
                    ['entrar', 'Entrar'],
                    ['pedir', 'Solicitar acesso'],
                  ] as const
                ).map(([chave, rotulo]) => (
                  <Pressable
                    key={chave}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: aba === chave }}
                    onPress={() => setAba(chave)}
                    hitSlop={8}
                    style={[estilos.aba, aba === chave && estilos.abaAtiva]}
                    testID={`aba-${chave}`}
                  >
                    <Text style={[estilos.abaTexto, aba === chave && estilos.abaTextoAtivo]}>
                      {rotulo}
                    </Text>
                  </Pressable>
                ))}
              </View>
              )}

              {aba === 'pedir' ? (
                <PedidoDeAcesso />
              ) : (
                <View style={estilos.formulario}>
                  <Campo
                    escuro
                    // credencial errada: não dá para saber qual dos dois errou
                    marcado={erro === ERRO_CREDENCIAL}
                    rotulo="E-mail"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    value={identificador}
                    onChangeText={setIdentificador}
                    testID="campo-identificador"
                  />
                  {/* O olho para mostrar a senha vem do próprio Campo. */}
                  <Campo
                    escuro
                    rotulo="Senha"
                    secureTextEntry
                    value={senha}
                    onChangeText={setSenha}
                    erro={erro ?? undefined}
                    testID="campo-senha"
                  />
                  <Botao
                    titulo="Entrar"
                    variante="destaque"
                    carregando={enviando}
                    aoTocar={tentarEntrar}
                    testID="botao-entrar"
                  />
                  {/* Sem e-mail de recuperação na E6 (precisa de SMTP): a tela diz o
                caminho que existe, como na web. */}
                  <Pressable
                    onPress={() => setEsqueci((v) => !v)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: esqueci }}
                    hitSlop={8}
                    testID="esqueci-senha"
                  >
                    <Text style={estilos.link}>Esqueci minha senha</Text>
                  </Pressable>
                  {esqueci ? (
                    <Text style={estilos.intro} testID="dica-esqueci">
                      Peça à coordenação da sua secretaria uma senha nova. Ela gera na hora, pela
                      web ou pelo celular. A senha nova vale por 24 horas, e no primeiro acesso você
                      cria a sua.
                    </Text>
                  ) : null}
                  {/* Quem entra concorda: a frase é o aceite, e os textos vivem na web.
                O primeiro login já exige rede, então os links sempre abrem. */}
                  <Text style={estilos.aceite} testID="aceite-termos">
                    Ao entrar, você concorda com os{' '}
                    <Text
                      style={estilos.aceiteLink}
                      accessibilityRole="link"
                      onPress={() => Linking.openURL(TERMOS_DE_USO)}
                    >
                      Termos de uso
                    </Text>{' '}
                    e a{' '}
                    <Text
                      style={estilos.aceiteLink}
                      accessibilityRole="link"
                      onPress={() => Linking.openURL(POLITICA_DE_PRIVACIDADE)}
                    >
                      Política de privacidade
                    </Text>
                    .
                  </Text>
                </View>
              )}
              {!temPedidoDeAcesso() && (
                <Text style={estilos.intro}>Não tem conta? Peça ao coordenador da sua secretaria.</Text>
              )}
            </>
          )}

          {AVISO_LOGIN !== '' && <Text style={estilos.aviso}>{AVISO_LOGIN}</Text>}

          {temSinal === null ? null : (
            <View style={estilos.sinal} accessibilityRole="text">
              <View style={[estilos.sinalPonto, { backgroundColor: corSinal }]} />
              <Text style={[estilos.sinalTexto, { color: corSinal }]}>
                {temSinal ? 'Conectado' : 'Sem sinal · trabalho no aparelho'}
              </Text>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const estilos = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: cores.entradaFundo },
  tela: { flex: 1 },
  mapa: { position: 'absolute', top: 0, left: 0 },
  conteudo: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: espacamento.medianiz,
    paddingVertical: espacamento.secao,
  },
  marca: { alignItems: 'flex-start', marginTop: 96, marginBottom: 32 },
  // PNG do kit em 600 x 253
  nome: { width: 152, height: 64 },
  descritor: {
    // Largura da linha inteira, não a do texto: encolhido ao conteúdo, o Android
    // mede o Quicksand um pouco menor do que desenha, quebra "para" na linha de
    // baixo e corta "Relatórios Ambientais" (visto no S24+ em 04/12).
    alignSelf: 'stretch',
    marginTop: 14,
    paddingLeft: 14,
    borderLeftWidth: 2,
    borderLeftColor: cores.chamada,
  },
  descritorTexto: {
    fontFamily: fontes.descritor,
    fontSize: 17,
    lineHeight: 23,
    color: cores.entradaApoio,
  },
  abas: {
    flexDirection: 'row',
    gap: 24,
    marginBottom: 22,
    borderBottomWidth: 1,
    borderBottomColor: cores.entradaBorda,
  },
  aba: {
    paddingBottom: 8,
    marginBottom: -1,
    borderBottomWidth: 2.5,
    borderBottomColor: 'transparent',
  },
  abaAtiva: { borderBottomColor: cores.chamada },
  abaTexto: {
    ...tipografia.rotuloForte,
    fontSize: 17,
    color: cores.entradaApoio,
  },
  abaTextoAtivo: { color: cores.entradaClaro },
  formulario: { gap: 18 },
  titulo: { ...tipografia.tituloSerifM, color: cores.entradaClaro },
  intro: { ...tipografia.corpoP, color: cores.entradaApoio },
  link: {
    ...tipografia.rotulo,
    color: cores.entradaClaro,
    textDecorationLine: 'underline',
    textAlign: 'center',
  },
  aceite: {
    ...tipografia.apoio,
    color: cores.entradaApoio,
    textAlign: 'center',
  },
  aceiteLink: { color: cores.entradaClaro, textDecorationLine: 'underline' },
  aviso: { ...tipografia.apoio, color: cores.entradaApoio, marginTop: 36 },
  sinal: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  sinalPonto: { width: 9, height: 9, borderRadius: 4.5 },
  sinalTexto: { ...tipografia.rotuloP, fontSize: 15 },
});
