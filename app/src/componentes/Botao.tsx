// Botão de campo: 56px de altura por padrão, para uso com luva e mão trêmula.
// Quatro variantes, conforme o canvas Orvalho da Mata:
//   primaria  verde sólido, a ação principal da tela
//   fantasma  contorno verde, ação secundária não destrutiva
//   critica   tijolo sobre container claro, ação que perde dado
//   pilula    verde sólido com arredondamento total ("TENTAR AGORA")
//   destaque  verde-limão de colete (B3): a chamada principal (Entrar e
//             Registrar ocorrência no alerta), sempre com tinta escura
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { cores, espacamento, raio, tipografia } from '../tema';
import Icone, { NomeIcone } from './Icone';

export type VarianteBotao = 'primaria' | 'fantasma' | 'critica' | 'pilula' | 'destaque';

interface Props {
  titulo: string;
  aoTocar: () => void;
  variante?: VarianteBotao;
  icone?: NomeIcone;
  desabilitado?: boolean;
  carregando?: boolean;
  testID?: string;
}

const CORES: Record<VarianteBotao, { fundo: string; texto: string; borda: string }> = {
  primaria: { fundo: cores.primaria, texto: cores.sobrePrimaria, borda: 'transparent' },
  fantasma: { fundo: 'transparent', texto: cores.primaria, borda: cores.primaria },
  critica: { fundo: cores.erroContainer, texto: cores.sobreErroContainer, borda: cores.erro },
  pilula: { fundo: cores.primaria, texto: cores.sobrePrimaria, borda: 'transparent' },
  destaque: { fundo: cores.entradaDestaque, texto: cores.sobreChamada, borda: 'transparent' },
};

export default function Botao({
  titulo,
  aoTocar,
  variante = 'primaria',
  icone,
  desabilitado = false,
  carregando = false,
  testID,
}: Props) {
  const paleta = CORES[variante];
  const inerte = desabilitado || carregando;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: inerte }}
      disabled={inerte}
      onPress={aoTocar}
      style={({ pressed }) => [
        estilos.botao,
        { backgroundColor: paleta.fundo, borderColor: paleta.borda },
        variante === 'fantasma' && estilos.contornado,
        variante === 'critica' && estilos.contornado,
        variante === 'pilula' && estilos.arredondado,
        // "pressed" afunda de leve: confirma ao dedo que o toque entrou
        pressed && !inerte && estilos.pressionado,
        inerte && estilos.inerte,
      ]}
    >
      {carregando ? (
        <ActivityIndicator color={paleta.texto} />
      ) : (
        <View style={estilos.conteudo}>
          {icone ? <Icone nome={icone} cor={paleta.texto} tamanho={21} /> : null}
          <Text
            style={[
              variante === 'pilula' ? estilos.textoPilula : estilos.texto,
              { color: paleta.texto },
            ]}
          >
            {titulo}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  botao: {
    minHeight: espacamento.alvoCampo,
    borderRadius: raio.grande,
    borderWidth: 0,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contornado: { borderWidth: 1.5 },
  arredondado: { borderRadius: raio.total },
  conteudo: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  texto: { ...tipografia.rotulo, fontFamily: tipografia.rotuloForte.fontFamily },
  textoPilula: { ...tipografia.pilula, fontSize: 15, letterSpacing: 0.9 },
  pressionado: { opacity: 0.85, transform: [{ scale: 0.995 }] },
  inerte: { opacity: 0.4 },
});
