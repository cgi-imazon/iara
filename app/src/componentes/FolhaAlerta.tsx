// Os metadados do alerta que originou a ocorrência, na mesma folha de baixo do
// resto do aplicativo, com o mesmo conteúdo do cartão do mapa.
//
// Por que a linha do tempo não mostra tudo direto: o alerta tem seis campos, e
// eles competiriam com o que o FISCAL registrou, que é o assunto da tela. Na
// linha do tempo fica o resumo; quem precisa do dado inteiro (a classe do
// DETER, o CAR completo para copiar no auto) abre a folha.
//
// "Ver no mapa" existe porque a pergunta seguinte é sempre a mesma: onde é
// isso. Leva à aba do mapa com o alerta aberto e enquadrado.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { DadosDoAlerta } from '../bd/ocorrencias';
import { cores, espacamento, raio, tipografia } from '../tema';
import Botao from './Botao';
import Folha from './Folha';

interface Props {
  visivel: boolean;
  alertaId: number;
  dados: DadosDoAlerta | null;
  aoVerNoMapa: () => void;
  aoFechar: () => void;
}

// Quantos dias entre a detecção pelo satélite e hoje. É a primeira coisa que a
// fiscalização olha: alerta de 30 dias e alerta de 300 dias pedem conversas
// diferentes com o proprietário.
function idadeEmDias(data: string | null | undefined): number | null {
  if (!data) return null;
  const quando = new Date(data).getTime();
  if (!Number.isFinite(quando)) return null;
  return Math.max(0, Math.round((Date.now() - quando) / 86_400_000));
}

export default function FolhaAlerta({ visivel, alertaId, dados, aoVerNoMapa, aoFechar }: Props) {
  const dias = idadeEmDias(dados?.data_alerta);

  return (
    <Folha
      visivel={visivel}
      titulo={`Alerta ${alertaId}`}
      aoFechar={aoFechar}
      testID="folha-alerta"
    >
      {dias != null ? (
        <View style={estilos.idade}>
          <Text style={estilos.idadeTexto}>
            Alerta de {dias} {dias === 1 ? 'dia' : 'dias'}
          </Text>
        </View>
      ) : null}

      <View style={estilos.campos}>
        <Campo rotulo="detectado em" valor={dados?.data_alerta ?? 'sem data'} />
        <Campo
          rotulo="área"
          valor={
            dados?.area_ha != null ? `${dados.area_ha.toLocaleString('pt-BR')} ha` : 'não informada'
          }
        />
        <Campo rotulo="classe" valor={dados?.classe ?? 'não informada'} />
        <Campo rotulo="imóvel (CAR)" valor={dados?.cod_imovel ?? 'fora de imóvel cadastrado'} />
      </View>

      {dados == null ? (
        <Text style={estilos.aviso}>
          Esta ocorrência guardou só o número do alerta: ela nasceu antes de 23/08, quando o
          aplicativo passou a gravar o retrato do alerta junto. O mapa mostra o alerta inteiro.
        </Text>
      ) : null}

      <Botao titulo="Ver no mapa" icone="map" aoTocar={aoVerNoMapa} testID="ver-alerta-no-mapa" />
    </Folha>
  );
}

function Campo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <Pressable disabled style={estilos.campo}>
      <Text style={estilos.rotulo}>{rotulo}: </Text>
      <Text style={estilos.valor}>{valor}</Text>
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  idade: {
    // sem tarja lateral (B3, 03/12): a caixa embutida já separa o aviso
    backgroundColor: cores.secundariaContainer,
    borderRadius: raio.medio,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  idadeTexto: { ...tipografia.rotuloP, color: cores.sobreSecundariaContainer },
  campos: {
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.grande,
    padding: espacamento.pilha,
    gap: 8,
  },
  // o valor pode ser um CAR de 43 caracteres: quebra em várias linhas em vez
  // de sumir no fim da caixa
  campo: { flexDirection: 'row', flexWrap: 'wrap' },
  rotulo: { ...tipografia.dadoP, color: cores.sobreSuperficieSuave },
  valor: { ...tipografia.dadoP, flexShrink: 1, color: cores.sobreSuperficie },
  aviso: { ...tipografia.apoio, color: cores.sobreSuperficieVariante },
});
