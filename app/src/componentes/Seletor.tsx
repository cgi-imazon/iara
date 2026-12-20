// Escolha entre poucas opções prontas, no espaço de um campo.
//
// Por que não são chips: cinco chips de tipo de documento ocupavam três linhas
// da tela e empurravam as páginas para fora da primeira dobra. O fiscal escolhe
// o tipo UMA vez por documento; o que ele faz o tempo todo é fotografar página.
// Quem é escolhido uma vez fica pequeno e fora do caminho.
//
// Quem lista as opções é uma `Folha`, e não um menu flutuante: é o que a folha
// faz bem (escolher entre coisas prontas), o alvo é grande o bastante para uso
// com luva, e não há campo de texto envolvido (teclado sobre folha é o erro que
// mandou a entrada de texto virar tela, em 23/08).
//
// `travado` não some com a informação: o valor continua à vista, sem o chevron
// e sem toque, com a linha de `ajuda` dizendo por quê. Controle que desaparece
// ensina o fiscal a achar que perdeu alguma coisa.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { cores, raio, tipografia } from '../tema';
import Folha from './Folha';
import Icone from './Icone';

export interface OpcaoSeletor {
  valor: string;
  nome: string;
}

interface Props {
  rotulo: string;
  valor: string;
  opcoes: OpcaoSeletor[];
  aoEscolher: (valor: string) => void;
  /** Rótulo a mostrar no lugar do nome da opção, ex.: o nome livre de "Outro". */
  nomeExibido?: string;
  travado?: boolean;
  ajuda?: string;
  /** O que a caixa diz quando nada está escolhido. */
  vazio?: string;
  /** Falso quando a tela já escreve o rótulo (ele continua valendo para o
   *  leitor de tela e para o título da folha). */
  mostrarRotulo?: boolean;
  testID?: string;
}

export default function Seletor({
  rotulo,
  valor,
  opcoes,
  aoEscolher,
  nomeExibido,
  travado = false,
  ajuda,
  vazio = 'Escolher',
  mostrarRotulo = true,
  testID = 'seletor',
}: Props) {
  const [aberto, setAberto] = useState(false);
  const escolhida = opcoes.find((o) => o.valor === valor);
  const texto = nomeExibido || escolhida?.nome || vazio;

  return (
    <View style={estilos.bloco}>
      {mostrarRotulo ? <Text style={estilos.rotulo}>{rotulo}</Text> : null}
      <Pressable
        onPress={() => !travado && setAberto(true)}
        disabled={travado}
        accessibilityRole="button"
        accessibilityLabel={`${rotulo}: ${texto}`}
        accessibilityState={{ disabled: travado, expanded: aberto }}
        testID={testID}
        style={({ pressed }) => [
          estilos.caixa,
          travado && estilos.caixaTravada,
          pressed && !travado && estilos.caixaPressionada,
        ]}
      >
        <Text style={[estilos.valor, travado && estilos.valorTravado]} numberOfLines={1}>
          {texto}
        </Text>
        {travado ? null : (
          <Icone nome="expand_more" cor={cores.sobreSuperficieVariante} tamanho={22} />
        )}
      </Pressable>
      {ajuda ? <Text style={estilos.ajuda}>{ajuda}</Text> : null}

      <Folha
        visivel={aberto}
        titulo={rotulo}
        aoFechar={() => setAberto(false)}
        testID={`${testID}-folha`}
      >
        {opcoes.map((o) => {
          const ativa = o.valor === valor;
          return (
            <Pressable
              key={o.valor}
              onPress={() => {
                setAberto(false);
                aoEscolher(o.valor);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: ativa }}
              testID={`${testID}-opcao-${o.valor}`}
              style={({ pressed }) => [
                estilos.opcao,
                ativa && estilos.opcaoAtiva,
                pressed && estilos.opcaoPressionada,
              ]}
            >
              <Text style={[estilos.opcaoTexto, ativa && estilos.opcaoTextoAtivo]}>{o.nome}</Text>
              {ativa ? <Icone nome="check" cor={cores.primaria} tamanho={20} /> : null}
            </Pressable>
          );
        })}
      </Folha>
    </View>
  );
}

const estilos = StyleSheet.create({
  bloco: { gap: 8 },
  rotulo: { ...tipografia.secaoM, color: cores.sobreSuperficieVariante },
  // a mesma caixa embutida do `Campo`: quem escolhe e quem escreve moram no
  // mesmo formulário e não podem ter alturas e fundos diferentes
  caixa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 14,
    backgroundColor: cores.superficieBaixa,
    borderRadius: raio.grande,
  },
  caixaPressionada: { backgroundColor: cores.superficieAlta },
  caixaTravada: { backgroundColor: cores.superficieMinima, borderWidth: 1, borderColor: cores.contorno },
  valor: { ...tipografia.corpoM, flex: 1, color: cores.sobreSuperficie },
  valorTravado: { color: cores.sobreSuperficieVariante },
  ajuda: { ...tipografia.corpoP, color: cores.sobreSuperficieSuave },
  opcao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 16,
    borderRadius: raio.grande,
    borderWidth: 1,
    borderColor: cores.contorno,
    backgroundColor: cores.superficieMinima,
  },
  opcaoAtiva: { borderColor: cores.primaria, backgroundColor: cores.primariaContainer },
  opcaoPressionada: { backgroundColor: cores.superficieAlta },
  opcaoTexto: { ...tipografia.corpoM, flex: 1, color: cores.sobreSuperficie },
  opcaoTextoAtivo: { color: cores.sobrePrimariaContainer },
});
