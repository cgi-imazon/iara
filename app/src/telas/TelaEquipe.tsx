// Equipe, no menu lateral logo acima de Ajustes (Flávio, 03/12/2026). Até aqui
// morava em Ajustes > Conta > Senhas, e ninguém achava; a tela de entrada dizia
// "a coordenação gera pelo celular" e a coordenação não sabia onde. Todos veem
// a lista; só a coordenação ("Gerenciar equipe") cria acesso e mexe nas contas.
//
// ⚠ NADA AQUI FUNCIONA OFFLINE: senha e conta vivem no servidor. Toda ação passa
// pela Edge Function `admin-usuarios`, que confere que quem chama é coordenação
// ATIVA e que a pessoa é do mesmo órgão; a tela só não oferece o que o servidor
// negaria.
//
// ⚠ A SENHA GERADA APARECE UMA VEZ SÓ, e isso é desenho: ela não é guardada em
// lugar nenhum. "Copiar" leva à área de transferência para colar no WhatsApp;
// sai da memória quando a tela fecha.
//
// Criar acesso é um formulário NA PRÓPRIA TELA, que abre ao tocar no botão: campo
// de texto em folha (`Modal`) não funciona no Android, o teclado sobe por cima e
// engole o campo (CLAUDE.md, "Entrada de texto"). Numa tela rolável, funciona.
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from '@react-navigation/native';

import {
  criarAcesso,
  desativarPessoa,
  detalhesDaEquipe,
  listarEquipe,
  reativarPessoa,
  redefinirSenhaDe,
  removerPessoa,
  type DetalheDaPessoa,
  type PessoaDaEquipe,
} from '../equipe';
import { useEspacoInferior } from '../margens';
import { carregarSessao } from '../sessao';
import { cores, espacamento, raio, tipografia } from '../tema';
import Botao from '../componentes/Botao';
import Campo from '../componentes/Campo';
import Chip from '../componentes/Chip';
import Folha from '../componentes/Folha';
import Icone, { type NomeIcone } from '../componentes/Icone';

export default function TelaEquipe() {
  const espacoInferior = useEspacoInferior({ sobBarraDeAbas: false, extra: 18 });
  const [eu, setEu] = useState<string | null>(null);
  const [coordeno, setCoordeno] = useState(false);
  const [criando, setCriando] = useState(false);
  const [novoNome, setNovoNome] = useState('');
  const [novoEmail, setNovoEmail] = useState('');
  const [novoPapel, setNovoPapel] = useState<'fiscal' | 'coordenador'>('fiscal');
  const [equipe, setEquipe] = useState<PessoaDaEquipe[] | null>(null);
  const [detalhes, setDetalhes] = useState<Map<string, DetalheDaPessoa>>(new Map());
  const [escolhida, setEscolhida] = useState<PessoaDaEquipe | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [gerada, setGerada] = useState<{ nome: string; senha: string } | null>(null);
  const [copiada, setCopiada] = useState(false);

  const recarregar = useCallback(async () => {
    const s = await carregarSessao();
    const coord = s?.papel === 'coordenador';
    setEu(s?.usuarioId ?? null);
    setCoordeno(coord);
    try {
      setEquipe(await listarEquipe());
    } catch {
      // sem sinal: a lista fica vazia e o texto de ajuda já explica
      setEquipe([]);
    }
    // E-mail, senha provisória e "dá para remover" só a função sabe, e ela só
    // responde à coordenação.
    if (coord) {
      try {
        const extras = await detalhesDaEquipe();
        setDetalhes(new Map(extras.map((d) => [d.id, d])));
      } catch {
        // sem os detalhes a lista continua; faltam só e-mail e "remover"
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void recarregar();
    }, [recarregar])
  );

  async function agir(acao: () => Promise<void>, titulo: string) {
    setEscolhida(null);
    setOcupado(true);
    try {
      await acao();
      await recarregar();
    } catch (e) {
      Alert.alert(titulo, e instanceof Error ? e.message : 'Confira o sinal.');
    } finally {
      setOcupado(false);
    }
  }

  function gerarSenha(p: PessoaDaEquipe) {
    void agir(async () => {
      setCopiada(false);
      setGerada({ nome: p.nome, senha: await redefinirSenhaDe(p.id) });
    }, 'Não deu para gerar a senha');
  }

  function remover(p: PessoaDaEquipe) {
    setEscolhida(null);
    Alert.alert(
      `Remover ${p.nome}?`,
      'A conta sai de vez e o e-mail fica livre. Só é possível porque esta pessoa nunca registrou nada.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Remover',
          style: 'destructive',
          onPress: () => void agir(() => removerPessoa(p.id), 'Não deu para remover'),
        },
      ]
    );
  }

  async function criar() {
    if (!novoNome.trim() || !novoEmail.includes('@')) {
      Alert.alert('Confira os dados', 'Preencha o nome e um e-mail válido.');
      return;
    }
    const nome = novoNome.trim();
    await agir(async () => {
      setCopiada(false);
      setGerada({ nome, senha: await criarAcesso(nome, novoEmail, novoPapel) });
      setNovoNome('');
      setNovoEmail('');
      setNovoPapel('fiscal');
      setCriando(false);
    }, 'Não deu para criar o acesso');
  }

  async function copiar() {
    if (!gerada) return;
    await Clipboard.setStringAsync(gerada.senha);
    setCopiada(true);
  }

  const d = escolhida ? detalhes.get(escolhida.id) : undefined;
  const ehEu = escolhida?.id === eu;

  return (
    <ScrollView
      contentContainerStyle={[estilos.conteudo, { paddingBottom: espacoInferior }]}
      style={estilos.tela}
    >
      <Text style={estilos.ajuda}>
        {coordeno
          ? 'Toque numa pessoa para gerar senha nova, desativar ou remover. Esta tela precisa de sinal.'
          : 'Quem entra no aplicativo e na web. Criar acesso e mexer nas contas é com a coordenação.'}
      </Text>

      {coordeno && !criando ? (
        <Botao
          titulo="Criar acesso"
          icone="add"
          aoTocar={() => setCriando(true)}
          desabilitado={ocupado}
          testID="abrir-criar-acesso"
        />
      ) : null}
      {coordeno && criando ? (
        <View style={estilos.criar} testID="form-criar-acesso">
          <Text style={estilos.criarTitulo}>Criar acesso</Text>
          <Campo
            rotulo="Nome"
            value={novoNome}
            onChangeText={setNovoNome}
            autoCapitalize="words"
            testID="campo-novo-nome"
          />
          <Campo
            rotulo="E-mail"
            value={novoEmail}
            onChangeText={setNovoEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            testID="campo-novo-email"
          />
          <Text style={estilos.rotuloPapel}>Papel</Text>
          <View style={estilos.papeis}>
            <Chip
              rotulo="Fiscal"
              ativo={novoPapel === 'fiscal'}
              aoTocar={() => setNovoPapel('fiscal')}
            />
            <Chip
              rotulo="Coordenação"
              ativo={novoPapel === 'coordenador'}
              aoTocar={() => setNovoPapel('coordenador')}
            />
          </View>
          <Botao
            titulo="Criar e gerar senha"
            aoTocar={criar}
            carregando={ocupado}
            testID="criar-acesso"
          />
          <Pressable onPress={() => setCriando(false)} accessibilityRole="button" hitSlop={8}>
            <Text style={estilos.cancelar}>Cancelar</Text>
          </Pressable>
        </View>
      ) : null}

      {gerada ? (
        <View style={estilos.senhaGerada} testID="senha-gerada">
          <Text style={estilos.senhaGeradaRotulo}>Senha provisória de {gerada.nome}</Text>
          <View style={estilos.senhaLinha}>
            <Text style={estilos.senhaGeradaValor} selectable>
              {gerada.senha}
            </Text>
            <Pressable
              onPress={copiar}
              accessibilityRole="button"
              testID="copiar-senha"
              style={({ pressed }) => [estilos.copiar, pressed && { opacity: 0.8 }]}
            >
              <Icone
                nome={copiada ? 'check' : 'content_copy'}
                cor={cores.sobrePrimaria}
                tamanho={20}
              />
              <Text style={estilos.copiarTexto}>{copiada ? 'Copiada' : 'Copiar'}</Text>
            </Pressable>
          </View>
          <Text style={estilos.senhaGeradaNota}>
            Vale por 24 horas e não aparece de novo. No primeiro acesso, a pessoa cria a própria.
          </Text>
          <Pressable onPress={() => setGerada(null)} accessibilityRole="button">
            <Text style={estilos.senhaGeradaFechar}>Já repassei, esconder</Text>
          </Pressable>
        </View>
      ) : null}

      {equipe === null ? (
        <Text style={estilos.ajuda}>Lendo a equipe...</Text>
      ) : equipe.length === 0 ? (
        <Text style={estilos.ajuda}>A lista não carregou. Confira o sinal e abra de novo.</Text>
      ) : (
        equipe.map((pessoa) => {
          const extra = detalhes.get(pessoa.id);
          return (
            <Pressable
              key={pessoa.id}
              onPress={() => setEscolhida(pessoa)}
              disabled={ocupado || !coordeno}
              accessibilityRole="button"
              testID={`pessoa-${pessoa.id}`}
              style={({ pressed }) => [estilos.pessoa, pressed && { opacity: 0.7 }]}
            >
              <View style={estilos.pessoaTextos}>
                <Text style={[estilos.pessoaNome, !pessoa.ativo && estilos.desligada]}>
                  {pessoa.nome}
                  {pessoa.id === eu ? ' (você)' : ''}
                </Text>
                {extra?.email ? (
                  <Text style={estilos.pessoaEmail} numberOfLines={1}>
                    {extra.email}
                  </Text>
                ) : null}
                <Text style={estilos.pessoaPapel}>
                  {pessoa.papel === 'coordenador' ? 'coordenação' : 'fiscal'}
                  {pessoa.ativo ? '' : ' · desativada'}
                  {pessoa.ativo && extra?.provisoria_ate ? ' · senha provisória' : ''}
                </Text>
              </View>
              {coordeno ? (
                <Icone nome="more_vert" cor={cores.sobreSuperficieVariante} tamanho={22} />
              ) : null}
            </Pressable>
          );
        })
      )}

      <Folha
        visivel={escolhida !== null}
        titulo={escolhida?.nome ?? ''}
        aoFechar={() => setEscolhida(null)}
        testID="folha-pessoa"
      >
        {escolhida && d?.varios_orgaos ? (
          <Text style={estilos.ajuda}>
            Esta conta atende vários municípios e é administrada pela equipe da Iara.
          </Text>
        ) : escolhida ? (
          <>
            <Opcao
              icone="lock"
              titulo="Gerar senha nova"
              sub="provisória, vale 24 h; a atual deixa de valer na hora"
              aoTocar={() => gerarSenha(escolhida)}
              testID="opcao-senha"
            />
            {ehEu ? null : escolhida.ativo ? (
              <Opcao
                icone="block"
                titulo="Desativar"
                sub="perde o acesso na hora; o que registrou continua"
                perigo
                aoTocar={() =>
                  void agir(() => desativarPessoa(escolhida.id), 'Não deu para desativar')
                }
                testID="opcao-desativar"
              />
            ) : (
              <Opcao
                icone="refresh"
                titulo="Reativar"
                sub="volta a entrar com a senha que tinha"
                aoTocar={() =>
                  void agir(() => reativarPessoa(escolhida.id), 'Não deu para reativar')
                }
                testID="opcao-reativar"
              />
            )}
            {!ehEu && d?.removivel ? (
              <Opcao
                icone="person_remove"
                titulo="Remover"
                sub="só para quem nunca registrou nada; a conta sai de vez"
                perigo
                aoTocar={() => remover(escolhida)}
                testID="opcao-remover"
              />
            ) : null}
          </>
        ) : null}
      </Folha>
    </ScrollView>
  );
}

function Opcao({
  icone,
  titulo,
  sub,
  perigo,
  aoTocar,
  testID,
}: {
  icone: NomeIcone;
  titulo: string;
  sub: string;
  perigo?: boolean;
  aoTocar: () => void;
  testID: string;
}) {
  return (
    <Pressable
      onPress={aoTocar}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => [estilos.opcao, pressed && estilos.opcaoPressionada]}
    >
      <View style={estilos.quadro}>
        <Icone nome={icone} cor={perigo ? cores.erro : cores.primaria} tamanho={22} />
      </View>
      <View style={estilos.pessoaTextos}>
        <Text style={[estilos.opcaoTitulo, perigo && { color: cores.erro }]}>{titulo}</Text>
        <Text style={estilos.pessoaPapel}>{sub}</Text>
      </View>
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cores.superficie },
  conteudo: { padding: espacamento.margemTela, gap: 12 },
  ajuda: { ...tipografia.apoio, color: cores.sobreSuperficieSuave },
  senhaGerada: {
    backgroundColor: cores.secundariaContainer,
    borderRadius: raio.medio,
    padding: 14,
    gap: 8,
  },
  senhaLinha: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  senhaGeradaRotulo: { ...tipografia.apoio, color: cores.sobreSecundariaContainer },
  senhaGeradaValor: {
    ...tipografia.dado,
    fontSize: 22,
    color: cores.sobreSecundariaContainer,
    flexShrink: 1,
  },
  senhaGeradaNota: { ...tipografia.apoio, color: cores.sobreSecundariaContainer },
  senhaGeradaFechar: { ...tipografia.rotuloForte, color: cores.primaria },
  copiar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: raio.total,
    backgroundColor: cores.primaria,
  },
  copiarTexto: { ...tipografia.rotuloForte, fontSize: 15, color: cores.sobrePrimaria },
  pessoa: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: espacamento.alvoCampo,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: raio.medio,
    borderWidth: 1,
    borderColor: cores.contornoVariante,
    backgroundColor: cores.superficieMinima,
  },
  pessoaTextos: { flex: 1 },
  pessoaNome: { ...tipografia.corpoM, color: cores.sobreSuperficie },
  desligada: { color: cores.sobreSuperficieSuave },
  pessoaEmail: { ...tipografia.apoio, color: cores.sobreSuperficieVariante },
  pessoaPapel: { ...tipografia.apoio, color: cores.sobreSuperficieSuave },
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
  opcaoTitulo: { ...tipografia.rotulo, color: cores.sobreSuperficie },
  criar: {
    gap: 12,
    padding: 14,
    borderRadius: raio.grande,
    borderWidth: 1,
    borderColor: cores.contorno,
    backgroundColor: cores.superficieMinima,
  },
  criarTitulo: { ...tipografia.tituloSerifMini, color: cores.primaria },
  rotuloPapel: { ...tipografia.rotuloP, color: cores.sobreSuperficieVariante, marginBottom: -4 },
  papeis: { flexDirection: 'row', gap: 8 },
  cancelar: { ...tipografia.rotulo, color: cores.primaria, textAlign: 'center' },
});
