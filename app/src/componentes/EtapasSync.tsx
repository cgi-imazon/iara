// Estado do envio como três etapas preenchidas, e não como pílula.
//
// A pílula do canvas custava uma linha inteira do cartão para dizer duas
// palavras. Aqui o mesmo dado cabe ao lado do rótulo: três segmentos iguais que
// vão se preenchendo, do aparelho até o servidor.
//
// Por que segmentos iguais, e não escada de sinal nem desenho de pilha: os dois
// já significam outra coisa na tela de um celular (rede e bateria), e num
// aplicativo de campo, onde as duas são preocupação real, tomar o símbolo
// emprestado ensina a ler errado. Segmento igual lê como passo de processo, que
// é exatamente o que é.
//
// Cor (B3, 03/12/2026): o que ainda está no aparelho (No Aparelho, Enviando...)
// fica em azul-aço, e só o que chegou No Servidor fica verde, como no simulador
// aprovado. Até 02/12 era sempre verde, porque a categoria tinha cor própria;
// na B3 a categoria passou a um verde-folha único e a cor do cartão é o envio.
// A falha sai da escala e vira tijolo, sempre com a palavra ao lado.
import { StyleSheet, Text, View } from 'react-native';

import type { StatusSync } from '../bd/ocorrencias';
import { APRESENTACAO_SYNC } from './ChipSync';
import { cores, tipografia } from '../tema';

const ETAPAS = 3;

// Quantos dos três segmentos ficam cheios em cada estado. A falha acende só o
// primeiro: o dado voltou a estar só no aparelho.
const CHEIOS: Record<StatusSync, number> = {
  pendente: 1,
  enviando: 2,
  sincronizado: 3,
  falha: 1,
};

interface Props {
  status: StatusSync;
  /** Sobrescreve a palavra padrão. Usado na falha, que carrega o motivo. */
  texto?: string;
}

export default function EtapasSync({ status, texto }: Props) {
  const apresentacao = APRESENTACAO_SYNC[status];
  const falhou = status === 'falha';
  const cheios = CHEIOS[status];
  const noServidor = status === 'sincronizado';
  const corCheia = falhou ? cores.erro : noServidor ? cores.primariaProfunda : cores.secundaria;
  const corVazia = falhou ? cores.erroContainer : cores.superficieBaixa;
  const corTexto = falhou
    ? cores.sobreErroContainer
    : noServidor
      ? cores.primariaProfunda
      : cores.sobreSecundariaContainer;

  return (
    <View
      style={estilos.linha}
      accessibilityRole="text"
      accessibilityLabel={`Envio: ${texto ?? apresentacao.texto}`}
    >
      <View style={estilos.etapas}>
        {Array.from({ length: ETAPAS }, (_, i) => (
          <View
            key={i}
            style={[estilos.etapa, { backgroundColor: i < cheios ? corCheia : corVazia }]}
          />
        ))}
      </View>
      <Text
        style={[estilos.texto, { color: corTexto }]}
        numberOfLines={1}
      >
        {texto ?? apresentacao.texto}
      </Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  etapas: { flexDirection: 'row', gap: 3 },
  etapa: { width: 14, height: 6, borderRadius: 3 },
  texto: { ...tipografia.rotuloP, flexShrink: 1 },
});
