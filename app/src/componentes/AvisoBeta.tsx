// "Isto é uma versão beta", nos dois lugares em que ela precisa aparecer.
//
// Relatado por Flávio em 24/08: o aviso entra junto com o onboarding, na lista
// vazia do primeiro uso, e depois fica PERMANENTE no menu lateral. O primeiro
// é boas-vindas, o segundo é consulta: quem estranhar um comportamento em
// campo precisa achar a informação sem perguntar para ninguém.
//
// A cor é a terracota, e não o tijolo do erro: beta não é falha, é aviso de
// que a coisa ainda se mexe. Tijolo aqui ensinaria o fiscal a ler erro onde
// não há.
import Constants from 'expo-constants';
import { StyleSheet, Text, View } from 'react-native';

import { cores, raio, tipografia } from '../tema';
import Icone from './Icone';

// Só a versão: o número de build é interno da loja, e na mão do fiscal ele
// vira ruído numa linha que precisa ser lida de uma vez.
export function versaoDoAplicativo(): string {
  return `v${Constants.expoConfig?.version ?? '1.0.0'}`;
}

interface Props {
  /** 'cartao' na lista vazia do primeiro uso; 'menu' na gaveta, para sempre */
  variante: 'cartao' | 'menu';
}

export default function AvisoBeta({ variante }: Props) {
  const noMenu = variante === 'menu';

  return (
    <View
      style={[estilos.caixa, noMenu && estilos.caixaMenu]}
      accessibilityRole="summary"
      testID="aviso-beta"
    >
      <Icone nome="info" cor={noMenu ? cores.entradaAtencao : cores.sobreSecundariaContainerSuave} tamanho={noMenu ? 18 : 20} />
      <View style={estilos.textos}>
        <Text style={[estilos.titulo, noMenu && estilos.tituloMenu]}>Versão beta · {versaoDoAplicativo()}</Text>
        <Text style={[estilos.texto, noMenu && estilos.textoMenu]}>Em evolução, sujeita a alterações.</Text>
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: {
    flexDirection: 'row',
    // alinhado pelo topo: o ícone acompanha a PRIMEIRA linha do título, e não
    // o centro de um bloco de três linhas
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: cores.secundariaContainer,
    borderWidth: 1,
    borderColor: cores.secundariaContainerBorda,
    borderRadius: raio.grande,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  // no menu, sobre o verde-escuro da gaveta (B3)
  caixaMenu: { backgroundColor: cores.gavetaCaixa, borderColor: cores.gavetaLinha },
  tituloMenu: { color: cores.gavetaTexto },
  textoMenu: { color: cores.gavetaTextoSuave },
  textos: { flex: 1 },
  titulo: { ...tipografia.rotuloP, fontSize: 13, color: cores.sobreSecundariaContainer },
  texto: {
    ...tipografia.apoio,
    color: cores.sobreSecundariaContainerSuave,
    marginTop: 3,
  },
});
