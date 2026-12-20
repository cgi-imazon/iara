// "Ocorrência aberta perto" (F2, 0127): sobe do botão Registrar quando o
// servidor diz que outro fiscal abriu ocorrência aqui perto. Desenho aprovado
// no simulador entregas-sumauma/9-juntar-ocorrencias (07/11/2026).
//
// Sem número de ocorrência: o servidor não numera. Quem identifica é o nome do
// fiscal, a categoria, a distância e a idade, que é o que se confere de olho.
import { StyleSheet, Text, View } from 'react-native';

import { descreverRegistros, haQuanto, OcorrenciaPerto } from '../ocorrenciasPerto';
import { cores, fontes, raio, tipografia } from '../tema';
import Botao from './Botao';
import Folha from './Folha';
import { APRESENTACAO_TIPO, TipoDano } from './tipoDano';

interface Props {
  visivel: boolean;
  perto: OcorrenciaPerto[];
  aoRegistrarNela: (o: OcorrenciaPerto) => void;
  aoCriarNova: () => void;
  aoFechar: () => void;
}

function categoria(o: OcorrenciaPerto): string {
  if (o.tipo_outro) return `a ocorrência de ${o.tipo_outro}`;
  const t = o.tipo_dano ? APRESENTACAO_TIPO[o.tipo_dano as TipoDano] : undefined;
  return t ? `a ocorrência de ${t.rotulo.toLowerCase()}` : 'uma ocorrência sem categoria';
}

export default function FolhaOcorrenciaPerto({ visivel, perto, aoRegistrarNela, aoCriarNova, aoFechar }: Props) {
  return (
    <Folha visivel={visivel} titulo="Ocorrência aberta perto" aoFechar={aoFechar} testID="folha-ocorrencia-perto">
      {perto.map((o) => (
        <View key={o.id} style={estilos.cartao} testID={`perto-${o.id}`}>
          <Text style={estilos.texto}>
            <Text style={estilos.nome}>{o.autor_nome}</Text> abriu {categoria(o)} a{' '}
            {Math.round(o.distancia_m)} m, {haQuanto(o.criada_em)}.
            {descreverRegistros(o.registros) ? ` Já tem ${descreverRegistros(o.registros)}.` : ''}
          </Text>
          <Botao titulo="Registrar nela" aoTocar={() => aoRegistrarNela(o)} testID={`registrar-nela-${o.id}`} />
        </View>
      ))}
      <Text style={estilos.explica}>
        Se for o mesmo lugar, registre nela: fica uma ocorrência só, com as evidências dos dois.
      </Text>
      <Botao titulo="Criar uma nova" variante="fantasma" aoTocar={aoCriarNova} testID="criar-nova-ocorrencia" />
    </Folha>
  );
}

const estilos = StyleSheet.create({
  cartao: {
    gap: 10,
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.grande,
    padding: 14,
  },
  texto: { ...tipografia.corpoM, color: cores.sobreSuperficie },
  nome: { fontFamily: fontes.negrito },
  explica: { ...tipografia.apoio, color: cores.sobreSuperficieVariante },
});
