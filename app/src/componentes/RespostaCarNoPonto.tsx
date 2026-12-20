// A resposta de "em que CAR eu estou?", igual no mapa e no campo de CAR da
// ocorrência. Quem usa decide a ação de cada imóvel (abrir ocorrência nele,
// ou preencher o campo); este componente só mostra.
//
// O código do CAR é texto selecionável: segurar copia, sem dependência nativa
// nova (um módulo de área de transferência pediria dev client e build novos).
import { StyleSheet, Text, View } from 'react-native';

import type { RespostaOndeEstou } from '../mapa/ondeEstou';
import { PRECISAO_RUIM_M, type CarNoPonto } from '../mapa/carNoPonto';
import { SITUACAO_CAR } from '../mapa/recorte';
import { cores, raio, tipografia } from '../tema';
import Botao from './Botao';

interface Props {
  resposta: RespostaOndeEstou;
  acao: { titulo: string; aoTocar: (cod: string) => void };
}

function metros(m: number): string {
  return `${Math.round(m)} m`;
}

function Situacao({ car }: { car: CarNoPonto }) {
  const s = SITUACAO_CAR.find((x) => x.chave === car.situacao);
  return (
    <View style={estilos.linha}>
      <View style={estilos.emblema}>
        <View style={[estilos.bola, { backgroundColor: s?.cor ?? cores.sobreSuperficieSuave }]} />
        <Text style={estilos.emblemaTexto}>{s?.rotulo ?? 'Situação desconhecida'}</Text>
      </View>
      {car.area_ha != null ? (
        <View style={estilos.emblema}>
          <Text style={estilos.emblemaTexto}>{car.area_ha.toLocaleString('pt-BR')} ha</Text>
        </View>
      ) : null}
    </View>
  );
}

export default function RespostaCarNoPonto({ resposta, acao }: Props) {
  if (resposta.tipo === 'semPermissao') {
    return (
      <Text style={[estilos.aviso, estilos.avisoErro]}>
        Sem permissão de localização. O aplicativo não sabe onde você está.
      </Text>
    );
  }
  if (resposta.tipo === 'semMalha') {
    return (
      <Text style={[estilos.aviso, estilos.avisoAtencao]} testID="car-sem-malha">
        A malha do CAR ainda não foi baixada neste aparelho. Ela baixa junto com o recorte do
        município quando houver sinal (Ajustes).
      </Text>
    );
  }

  const { posicao, resultado } = resposta;
  const { dentro, divisa, maisProximo } = resultado;
  const impreciso = posicao.precisaoM != null && posicao.precisaoM > PRECISAO_RUIM_M;

  return (
    <View style={estilos.corpo} testID="resposta-car-no-ponto">
      {impreciso ? (
        <Text style={[estilos.aviso, estilos.avisoErro]}>
          GPS impreciso (±{metros(posicao.precisaoM ?? 0)}). O resultado pode estar errado: espere o
          sinal melhorar ou confira no chão.
        </Text>
      ) : null}

      {dentro.length ? (
        <>
          {dentro.map((car, i) => (
            <View key={car.cod_imovel} style={[estilos.imovel, i > 0 && estilos.separado]}>
              <Text style={estilos.codigo} selectable testID="car-codigo">
                {car.cod_imovel}
              </Text>
              <Situacao car={car} />
              <Botao
                titulo={acao.titulo}
                variante="fantasma"
                aoTocar={() => acao.aoTocar(car.cod_imovel)}
                testID={`car-acao-${i}`}
              />
            </View>
          ))}
          {dentro.length > 1 ? (
            <Text style={[estilos.aviso, estilos.avisoInfo]}>
              O ponto cai em {dentro.length} imóveis. O CAR é autodeclarado e um imóvel pode sobrepor
              outro.
            </Text>
          ) : null}
          {divisa[0] ? (
            <Text style={[estilos.aviso, estilos.avisoAtencao]} testID="car-divisa">
              Perto da divisa com <Text style={estilos.codigoCurto}>{divisa[0].cod_imovel}</Text> (
              {metros(divisa[0].distanciaM)}). A malha é simplificada e o GPS erra de 5 a 15 m:
              confira no chão.
            </Text>
          ) : null}
        </>
      ) : (
        <>
          <Text style={estilos.fora} testID="car-fora">
            Fora de imóvel cadastrado no CAR
          </Text>
          {maisProximo ? (
            <Text style={estilos.texto}>
              Mais próximo: <Text style={estilos.codigoCurto}>{maisProximo.cod_imovel}</Text>, a{' '}
              {metros(maisProximo.distanciaM)}.
            </Text>
          ) : null}
          {divisa[0] ? (
            <Text style={[estilos.aviso, estilos.avisoAtencao]} testID="car-divisa">
              A {metros(divisa[0].distanciaM)} de um imóvel do CAR. Com a imprecisão do GPS, o ponto pode
              estar dentro dele.
            </Text>
          ) : null}
        </>
      )}
      {dentro.length ? <Text style={estilos.rodape}>Segure o código para copiar.</Text> : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  corpo: { gap: 10 },
  imovel: { gap: 8 },
  separado: { borderTopWidth: 1, borderTopColor: cores.contornoVariante, paddingTop: 12 },
  codigo: { ...tipografia.dadoP, fontSize: 15, color: cores.sobreSuperficie },
  codigoCurto: { ...tipografia.dadoP, color: cores.sobreSuperficie },
  linha: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  emblema: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: raio.total,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: cores.superficieBaixa,
  },
  bola: { width: 10, height: 10, borderRadius: 5 },
  emblemaTexto: { ...tipografia.rotuloP, color: cores.sobreSuperficie },
  fora: { ...tipografia.rotuloP, fontSize: 16, color: cores.sobreSuperficie },
  texto: { ...tipografia.apoio, color: cores.sobreSuperficieVariante },
  aviso: { ...tipografia.apoio, borderRadius: raio.grande, padding: 10, overflow: 'hidden' },
  avisoAtencao: { backgroundColor: cores.secundariaContainer, color: cores.sobreSecundariaContainer },
  avisoErro: { backgroundColor: cores.erroContainer, color: cores.sobreErroContainer },
  avisoInfo: { backgroundColor: cores.primariaContainer, color: cores.sobrePrimariaContainer },
  rodape: { ...tipografia.apoio, fontSize: 12.6, color: cores.sobreSuperficieSuave },
});
