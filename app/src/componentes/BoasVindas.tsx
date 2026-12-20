// A tela vazia da lista, que no primeiro uso é o onboarding inteiro.
//
// A opção C (24/08) não põe nada entre o login e o trabalho: quem ensina é o
// vazio que já existia. Uma frase, o link para o manual e o convite para o
// mapa enquanto ele não está no aparelho.
//
// Mais limpa desde 04/12/2026 (Flávio; simulador em
// entregas-sumauma/12-ajuda-e-lista-vazia/): o cartão "Versão beta" saiu daqui
// (continua no rodapé do menu, que é onde se consulta), e "Funciona sem sinal"
// virou o aviso que passa por cima da lista nas três primeiras aberturas
// (TelaOcorrencias). No lugar dela, "Dúvidas? Veja como usar", que abre o
// manual no navegador: é texto, não cartão.
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { AJUDA } from '../links';
import { cores, espacamento, fontes, raio, tipografia } from '../tema';
import Icone from './Icone';

interface Props {
  mostrarConviteDoMapa: boolean;
  aoBaixarMapa: () => void;
  aoDispensarConvite: () => void;
}

export default function BoasVindas({
  mostrarConviteDoMapa,
  aoBaixarMapa,
  aoDispensarConvite,
}: Props) {
  return (
    <View style={estilos.tudo} testID="boas-vindas">
      <View style={estilos.selo}>
        <Icone nome="photo_camera" cor={cores.primaria} tamanho={38} />
      </View>

      <Text style={estilos.titulo}>Nenhuma ocorrência ainda</Text>
      <Text style={estilos.texto}>Toque em REGISTRAR, no meio da barra, para abrir a primeira.</Text>
      <View style={estilos.linhaAjuda}>
        <Text style={estilos.textoAjuda}>Dúvidas? </Text>
        <Pressable
          onPress={() => Linking.openURL(AJUDA)}
          accessibilityRole="link"
          accessibilityHint="Abre o manual de uso no navegador"
          testID="link-ajuda"
          hitSlop={10}
          style={estilos.link}
        >
          <Text style={[estilos.textoAjuda, estilos.linkTexto]}>Veja como usar</Text>
          <Icone nome="open_in_new" cor={cores.primaria} tamanho={16} />
        </Pressable>
      </View>

      {mostrarConviteDoMapa ? (
        <View style={estilos.convite}>
          <Pressable
            onPress={aoBaixarMapa}
            accessibilityRole="button"
            testID="convite-mapa"
            style={({ pressed }) => [estilos.cartao, pressed && estilos.cartaoPressionado]}
          >
            <View style={estilos.quadro}>
              <Icone nome="map" cor={cores.primaria} tamanho={22} />
            </View>
            <View style={estilos.textosCartao}>
              <Text style={estilos.cartaoTitulo}>Vai a campo hoje?</Text>
              <Text style={estilos.cartaoSub}>
                Baixe o mapa do município antes de sair. Depois ele abre sem sinal.
              </Text>
            </View>
            <Icone nome="chevron_right" cor={cores.sobreSuperficieSuave} tamanho={20} />
          </Pressable>
          <Pressable
            onPress={aoDispensarConvite}
            accessibilityRole="button"
            testID="dispensar-convite-mapa"
            hitSlop={8}
            style={estilos.alvoDispensar}
          >
            <Text style={estilos.dispensar}>agora não</Text>
          </Pressable>
        </View>
      ) : null}

    </View>
  );
}

const estilos = StyleSheet.create({
  // a coluna inteira é centrada; só o cartão do convite volta a ser um bloco
  // de largura cheia, porque texto de duas linhas centralizado dentro de um
  // cartão com ícone à esquerda nunca fica alinhado
  tudo: { alignItems: 'center', paddingTop: 44 },
  selo: {
    width: 96,
    height: 96,
    borderRadius: raio.total,
    backgroundColor: cores.primariaContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titulo: {
    ...tipografia.tituloSerifM,
    color: cores.sobreSuperficie,
    textAlign: 'center',
    marginTop: 20,
  },
  texto: {
    ...tipografia.corpoM,
    color: cores.sobreSuperficieVariante,
    textAlign: 'center',
    marginTop: 8,
    // a medida de leitura: sem isto a frase encosta nas duas bordas da tela
    maxWidth: 300,
  },
  // a segunda linha do texto, com o link: mesma letra, centrada como ele
  linhaAjuda: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  textoAjuda: { ...tipografia.corpoM, color: cores.sobreSuperficieVariante },
  link: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  linkTexto: { color: cores.primaria, fontFamily: fontes.negrito, textDecorationLine: 'underline' },
  convite: { alignSelf: 'stretch', marginTop: espacamento.secao },
  cartao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.grande,
    padding: 14,
  },
  cartaoPressionado: { backgroundColor: cores.superficieBaixa },
  quadro: {
    width: 44,
    height: 44,
    borderRadius: raio.medio,
    backgroundColor: cores.superficieBaixa,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textosCartao: { flex: 1 },
  cartaoTitulo: { ...tipografia.rotulo, color: cores.sobreSuperficie },
  cartaoSub: { ...tipografia.apoio, color: cores.sobreSuperficieSuave, marginTop: 2 },
  alvoDispensar: {
    alignSelf: 'center',
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  dispensar: { ...tipografia.rotuloP, fontSize: 13, color: cores.sobreSuperficieVariante },
});
