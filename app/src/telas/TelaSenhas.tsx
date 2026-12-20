// Mudar senha: trocar a própria, para qualquer papel. A equipe (gerar senha
// de outra pessoa, desativar, remover) mudou para "Gerenciar equipe", no menu
// lateral, em 03/12/2026 (TelaEquipe).
//
// ⚠ NÃO FUNCIONA OFFLINE, e diz isso em vez de falhar no toque. Senha vive no
// Auth do servidor; não há fila local para ela e não faria sentido haver -
// senha trocada offline ficaria pendente sem ninguém saber qual vale.
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { trocarMinhaSenha } from '../equipe';
import { useEspacoInferior } from '../margens';
import { problemaDaSenha } from '../regraSenha';
import { cores, espacamento, raio, tipografia } from '../tema';
import Campo from '../componentes/Campo';


export default function TelaSenhas() {
  const espacoInferior = useEspacoInferior({ sobBarraDeAbas: false, extra: 18 });
  const [nova, setNova] = useState('');
  const [repetida, setRepetida] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function trocarMinha() {
    if (ocupado) return;
    // A mesma régua do Auth e da web: 8 caracteres, maiúscula, minúscula e número.
    const problema = problemaDaSenha(nova, repetida);
    if (problema) {
      Alert.alert('Confira a senha', problema);
      return;
    }
    setOcupado(true);
    try {
      await trocarMinhaSenha(nova);
      setNova('');
      setRepetida('');
      Alert.alert('Senha trocada', 'Use a nova no próximo acesso.');
    } catch (e) {
      Alert.alert('Não deu para trocar', e instanceof Error ? e.message : 'Confira o sinal.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <ScrollView
      contentContainerStyle={[estilos.conteudo, { paddingBottom: espacoInferior }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="none"
      style={estilos.tela}
    >
      <Text style={estilos.titulo}>Mudar senha</Text>
      <Text style={estilos.ajuda}>
        Esta tela precisa de sinal: a senha vive no servidor, não no aparelho. Use pelo menos 8
        caracteres, com letra maiúscula, letra minúscula e número.
      </Text>

      <Campo
        rotulo="Nova senha"
        value={nova}
        onChangeText={setNova}
        secureTextEntry
        testID="campo-nova-senha"
      />
      <Campo
        rotulo="Repita a nova senha"
        value={repetida}
        onChangeText={setRepetida}
        secureTextEntry
        testID="campo-repetir-senha"
      />
      <Pressable
        onPress={trocarMinha}
        accessibilityRole="button"
        testID="trocar-minha-senha"
        style={({ pressed }) => [estilos.botao, pressed && { opacity: 0.88 }]}
      >
        <Text style={estilos.botaoTexto}>{ocupado ? 'Aguarde...' : 'Trocar minha senha'}</Text>
      </Pressable>

    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cores.superficie },
  conteudo: { padding: espacamento.margemTela, gap: 12 },
  titulo: { ...tipografia.tituloSerifG, fontSize: 21, color: cores.primaria, marginTop: 8 },
  ajuda: { ...tipografia.apoio, color: cores.sobreSuperficieSuave },
  botao: {
    minHeight: espacamento.alvoCampo,
    borderRadius: raio.total,
    backgroundColor: cores.primaria,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  botaoTexto: { ...tipografia.pilula, fontSize: 14, color: cores.sobrePrimaria },
});
