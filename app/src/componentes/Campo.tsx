// Entrada de texto pronta para campo. Na direção Orvalho da Mata o campo é
// uma caixa embutida (fundo areia, sem borda) dentro do cartão branco, com o
// rótulo em caixa alta acima: rótulo flutuante faz o fiscal perder o contexto
// do que está preenchendo no meio do formulário.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';

import { cores, raio, tipografia } from '../tema';
import Icone, { NomeIcone } from './Icone';

interface Props extends TextInputProps {
  rotulo: string;
  erro?: string;
  ajuda?: string;
  icone?: NomeIcone;
  // coordenada, código e horário ficam melhores em monoespaçada
  mono?: boolean;
  // sobre o verde da tela de entrada
  escuro?: boolean;
  // borda de erro sem texto (o texto fica num campo vizinho)
  marcado?: boolean;
}

export default function Campo({
  rotulo,
  erro,
  ajuda,
  icone,
  mono = false,
  escuro = false,
  marcado = false,
  style,
  multiline,
  secureTextEntry,
  ...resto
}: Props) {
  // Campo de senha ganha o olho de sempre. Não é conveniência: a senha é
  // digitada em pé, com uma mão, às vezes com luva e sob sol, e errar sem poder
  // conferir é o caminho mais curto para o fiscal ficar de fora do aplicativo.
  // Nasce oculta; revelar é ato do usuário.
  const [revelada, setRevelada] = useState(false);
  const ehSenha = secureTextEntry === true;

  return (
    <View style={estilos.bloco}>
      <Text style={[estilos.rotulo, escuro && estilos.rotuloEscuro]}>{rotulo}</Text>
      <View
        style={[
          estilos.caixa,
          escuro && estilos.caixaEscura,
          multiline && estilos.caixaLonga,
          erro || marcado ? (escuro ? estilos.caixaComErroEscura : estilos.caixaComErro) : null,
        ]}
      >
        {icone ? <Icone nome={icone} cor={escuro ? cores.entradaTexto : cores.sobreSuperficieVariante} tamanho={22} /> : null}
        <TextInput
          accessibilityLabel={rotulo}
          placeholderTextColor={escuro ? cores.entradaApoio : cores.sobreSuperficieSuave}
          multiline={multiline}
          secureTextEntry={ehSenha && !revelada}
          style={[estilos.entrada, escuro && estilos.entradaEscura, mono && tipografia.dado, multiline && estilos.entradaLonga, style]}
          {...resto}
        />
        {ehSenha ? (
          <Pressable
            onPress={() => setRevelada((antes) => !antes)}
            accessibilityRole="button"
            accessibilityLabel={revelada ? 'Ocultar a senha' : 'Mostrar a senha'}
            testID="botao-ver-senha"
            hitSlop={12}
            style={({ pressed }) => [estilos.olho, pressed && (escuro ? estilos.olhoPressionadoEscuro : estilos.olhoPressionado)]}
          >
            <Icone
              nome={revelada ? 'visibility_off' : 'visibility'}
              cor={escuro ? cores.entradaTexto : cores.sobreSuperficieVariante}
              tamanho={22}
            />
          </Pressable>
        ) : null}
      </View>
      {erro ? (
        escuro ? (
          // Sobre o verde: uma linha com ícone, sem caixa (versão A, 13/11/2026)
          <View style={estilos.erroLinha} accessibilityLiveRegion="polite">
            <Icone nome="error" cor={cores.entradaErroBorda} tamanho={20} />
            <Text style={estilos.erroEscuro}>{erro}</Text>
          </View>
        ) : (
          <Text style={estilos.erro}>{erro}</Text>
        )
      ) : ajuda ? (
        <Text style={estilos.ajuda}>{ajuda}</Text>
      ) : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  bloco: { gap: 8 },
  rotulo: { ...tipografia.secaoM, color: cores.sobreSuperficieVariante },
  caixa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 14,
    backgroundColor: cores.superficieBaixa,
    borderRadius: raio.grande,
  },
  caixaLonga: { alignItems: 'flex-start', paddingVertical: 12 },
  caixaComErro: { borderWidth: 1.5, borderColor: cores.erro },
  entrada: { ...tipografia.corpoM, flex: 1, color: cores.sobreSuperficie, paddingVertical: 10 },
  entradaLonga: { minHeight: 108, textAlignVertical: 'top' },
  olho: { padding: 4, borderRadius: raio.total },
  olhoPressionado: { backgroundColor: cores.superficieAlta },
  erro: { ...tipografia.corpoP, color: cores.erro },
  // na entrada, como na web e no simulador B3: "E-mail", sem caixa alta
  rotuloEscuro: { ...tipografia.rotuloP, fontSize: 15, textTransform: 'none', letterSpacing: 0, color: cores.entradaTexto },
  caixaEscura: { backgroundColor: cores.entradaCampo, borderWidth: 1, borderColor: cores.entradaBorda },
  caixaComErroEscura: { borderWidth: 1, borderColor: cores.entradaErroBorda },
  erroLinha: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  erroEscuro: { ...tipografia.corpoP, fontFamily: tipografia.rotulo.fontFamily, color: cores.entradaErro, flexShrink: 1 },
  entradaEscura: { color: '#ffffff' },
  olhoPressionadoEscuro: { backgroundColor: 'rgba(255,255,255,0.12)' },
  ajuda: { ...tipografia.corpoP, color: cores.sobreSuperficieSuave },
});
