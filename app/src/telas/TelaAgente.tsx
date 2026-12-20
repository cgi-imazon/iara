// Nome e matrícula do agente.
//
// ⚠ MATRÍCULA É O BURACO MAIS BARATO DE FECHAR do caminho do documento. A
// coluna `perfil.matricula` existe desde sempre e está vazia em produção, e ela
// sai impressa na linha de assinatura dos QUATRO talões de Tailândia:
// "Servidor/matrícula" no auto e na notificação, "Servidor da SECTMA -
// Matrícula nº" no embargo e na apreensão. Documento gerado sem ela nasce
// incompleto, e até 19/09 não havia tela nenhuma que a preenchesse.
//
// O nome entra junto porque está do lado dela no papel, e porque nome digitado
// errado na criação da conta virava documento errado sem conserto pelo app.
//
// ⚠ PRECISA DE SINAL, e a tela diz isso ANTES do toque. Perfil não tem fila
// local: é a mesma honestidade que o resto do aplicativo pratica com a fila de
// envio, aplicada a uma tela que simplesmente não funciona offline.
//
// ⚠ Corrigir o nome hoje NÃO reescreve documento já lavrado: `documento_emitido`
// guarda o retrato congelado (`fatos`) do que foi impresso, com o nome de
// então. É o comportamento certo, e está dito em voz alta aqui porque parece
// bug para quem não conhece o desenho.
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { salvarMeusDados } from '../equipe';
import { useEspacoInferior } from '../margens';
import { carregarSessao, type Sessao } from '../sessao';
import { cores, espacamento, raio, tipografia } from '../tema';
import Campo from '../componentes/Campo';

// A gaveta não é tipada (createDrawerNavigator sem lista de rotas), e é por
// isso que esta tela usa `useNavigation` em vez de receber props tipadas, igual
// ao resto do que vive fora das pilhas de Ocorrências e Mapa.
export default function TelaAgente() {
  const navigation = useNavigation();
  const espacoInferior = useEspacoInferior({ sobBarraDeAbas: false, extra: 18 });
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [nome, setNome] = useState('');
  const [matricula, setMatricula] = useState('');
  const [salvando, setSalvando] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let vivo = true;
      carregarSessao().then((s) => {
        if (!vivo || !s) return;
        setSessao(s);
        setNome(s.nome ?? '');
        setMatricula(s.matricula ?? '');
      });
      return () => {
        vivo = false;
      };
    }, [])
  );

  async function salvar() {
    if (!sessao || salvando) return;
    const limpo = nome.trim();
    if (limpo === '') {
      Alert.alert('Nome vazio', 'O nome sai impresso em todo documento. Não dá para deixar em branco.');
      return;
    }
    setSalvando(true);
    try {
      await salvarMeusDados(sessao, limpo, matricula.trim());
      navigation.goBack();
    } catch (e) {
      Alert.alert(
        'Não deu para salvar',
        e instanceof Error ? e.message : 'Confira o sinal e tente de novo.'
      );
    } finally {
      setSalvando(false);
    }
  }

  return (
    <View style={estilos.tela}>
      <ScrollView
        contentContainerStyle={estilos.conteudo}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="none"
      >
        <Text style={estilos.titulo}>Seus dados</Text>
        <Text style={estilos.ajuda}>
          Nome e matrícula saem na equipe do relatório montado na web. Esta tela precisa de
          sinal: o perfil vive no servidor, não no aparelho.
        </Text>

        <Campo
          rotulo="Nome completo"
          value={nome}
          onChangeText={setNome}
          testID="campo-nome"
        />
        <Campo
          rotulo="Matrícula"
          value={matricula}
          onChangeText={setMatricula}
          mono
          testID="campo-matricula"
        />

        <Text style={estilos.ajuda}>
          Documento já lavrado não muda: ele guarda o nome e a matrícula do dia em que saiu.
        </Text>
      </ScrollView>

      <View style={[estilos.rodape, { paddingBottom: espacoInferior }]}>
        <Pressable
          onPress={salvar}
          accessibilityRole="button"
          testID="salvar-agente"
          style={({ pressed }) => [estilos.botao, pressed && { opacity: 0.88 }]}
        >
          <Text style={estilos.botaoTexto}>{salvando ? 'Salvando...' : 'Salvar'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cores.superficie },
  conteudo: { padding: espacamento.margemTela, gap: 14 },
  titulo: { ...tipografia.tituloSerifG, fontSize: 23, color: cores.primaria },
  ajuda: { ...tipografia.apoio, color: cores.sobreSuperficieSuave },
  rodape: {
    paddingHorizontal: espacamento.margemTela,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: cores.contornoVariante,
    backgroundColor: cores.superficie,
  },
  botao: {
    minHeight: espacamento.alvoCampo,
    borderRadius: raio.total,
    backgroundColor: cores.primaria,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botaoTexto: { ...tipografia.pilula, fontSize: 14, color: cores.sobrePrimaria },
});
