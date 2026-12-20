// Ficha da ocorrência: o que foi registrado, reunido em campos.
//
// Ela deixou de ser formulário em 22/08. Antes pedia de novo o que a linha do
// tempo já tinha (tipo, área, CAR, nota), e o resultado era o pior dos dois
// mundos: o fiscal registrava na linha do tempo e depois era cobrado a
// preencher a mesma coisa numa tela separada, que quase ninguém abria.
//
// Agora tudo se registra na folha do detalhe, e a ficha é a LEITURA disso: a
// mesma matéria organizada como o relatório vai pedir, com os buracos à vista.
// É a última coisa da tela, embaixo da linha do tempo, porque é o fecho da
// leitura e não a abertura dela.
//
// Continua sem cobrar nada: campo vazio aparece como "não registrado", e não
// como pendência. Obrigatoriedade só existe ao concluir, e concluir não é ato
// de campo.
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { Evidencia, listarEvidencias } from '../bd/evidencias';
import { Constatacao, obterConstatacao, obterOcorrencia, Ocorrencia } from '../bd/ocorrencias';
import { formatarCoordenada } from '../geo';
import type { PilhaOcorrencias } from '../navegacao';
import { useEspacoInferior } from '../margens';
import { cores, espacamento, raio, tipografia } from '../tema';
import Icone, { NomeIcone } from '../componentes/Icone';
import { APRESENTACAO_TIPO } from '../componentes/tipoDano';

type Props = NativeStackScreenProps<PilhaOcorrencias, 'Constatacao'>;

interface Campo {
  chave: string;
  rotulo: string;
  icone: NomeIcone;
  valor: string | null;
  mono?: boolean;
}

function plural(n: number, um: string, muitos: string): string {
  return `${n} ${n === 1 ? um : muitos}`;
}

export default function TelaConstatacao({ route, navigation }: Props) {
  const espacoInferior = useEspacoInferior({ sobBarraDeAbas: false, extra: 26 });
  const { ocorrenciaId } = route.params;
  const [ocorrencia, setOcorrencia] = useState<Ocorrencia | null>(null);
  const [ficha, setFicha] = useState<Constatacao | null>(null);
  const [pontos, setPontos] = useState<Evidencia[]>([]);
  const [contagem, setContagem] = useState({ foto: 0, audio: 0, documento: 0 });

  useFocusEffect(
    useCallback(() => {
      let vivo = true;
      (async () => {
        const [o, c, evidencias] = await Promise.all([
          obterOcorrencia(ocorrenciaId),
          obterConstatacao(ocorrenciaId).catch(() => null),
          listarEvidencias(ocorrenciaId).catch(() => []),
        ]);
        if (!vivo) return;
        setOcorrencia(o);
        setFicha(c);
        setContagem({
          foto: evidencias.filter((e) => e.tipo === 'foto').length,
          audio: evidencias.filter((e) => e.tipo === 'audio').length,
          documento: evidencias.filter((e) => e.tipo === 'documento').length,
        });
        setPontos(evidencias.filter((e) => e.tipo === 'ponto'));
      })();
      return () => {
        vivo = false;
      };
    }, [ocorrenciaId])
  );

  if (!ocorrencia) return <View style={estilos.tela} />;

  const tipo =
    ficha?.tipo_outro ?? (ficha?.tipo_dano ? APRESENTACAO_TIPO[ficha.tipo_dano].rotulo : null);

  const campos: Campo[] = [
    { chave: 'titulo', rotulo: 'Título', icone: 'flag', valor: ocorrencia.titulo },
    { chave: 'tipo', rotulo: 'Tipo de ocorrência', icone: 'report_problem', valor: tipo },
    { chave: 'car', rotulo: 'Registro CAR', icone: 'folder', valor: ocorrencia.car, mono: true },
    {
      chave: 'area',
      rotulo: 'Área estimada',
      icone: 'crop_free',
      valor:
        ficha?.area_estimada_ha != null
          ? `${ficha.area_estimada_ha.toLocaleString('pt-BR')} ha`
          : null,
      mono: true,
    },
    {
      // Todos os pontos marcados, um por linha. A ficha mostrava um só porque
      // o ponto morava na `constatacao`, que tem um lugar de coordenada; desde
      // 23/08 cada marcação é um registro próprio, e uma ocorrência pode ter
      // quantos o fiscal precisar (as pontas de uma área, por exemplo).
      chave: 'ponto',
      rotulo: pontos.length > 1 ? `Pontos marcados (${pontos.length})` : 'Ponto',
      icone: 'location_on',
      valor:
        pontos.length > 0
          ? pontos
              .map(
                (p) =>
                  (p.lat != null && p.lon != null
                    ? formatarCoordenada(p.lat, p.lon)
                    : 'sem coordenada') +
                  (p.precisao_m != null ? ` · ±${Math.round(p.precisao_m)} m` : '')
              )
              .join('\n')
          : ficha?.lat != null && ficha?.lon != null
            ? formatarCoordenada(ficha.lat, ficha.lon) +
              (ficha.precisao_m != null ? ` · ±${Math.round(ficha.precisao_m)} m` : '')
            : null,
      mono: true,
    },
    { chave: 'nota', rotulo: 'Nota escrita', icone: 'edit_note', valor: ficha?.descricao ?? null },
  ];

  const midias: Campo[] = [
    {
      chave: 'fotos',
      rotulo: 'Fotos',
      icone: 'photo_camera',
      valor: contagem.foto > 0 ? plural(contagem.foto, 'foto', 'fotos') : null,
    },
    {
      chave: 'audios',
      rotulo: 'Áudios',
      icone: 'mic',
      valor: contagem.audio > 0 ? plural(contagem.audio, 'gravação', 'gravações') : null,
    },
    {
      chave: 'documentos',
      rotulo: 'Documentos lavrados',
      icone: 'description',
      valor:
        contagem.documento > 0 ? plural(contagem.documento, 'página', 'páginas') : null,
    },
  ];

  function Linha({ campo }: { campo: Campo }) {
    return (
      <View style={estilos.linha} testID={`ficha-${campo.chave}`}>
        <Icone
          nome={campo.icone}
          cor={campo.valor ? cores.primaria : cores.sobreSuperficieSuave}
          tamanho={20}
        />
        <View style={estilos.textos}>
          <Text style={estilos.rotulo}>{campo.rotulo}</Text>
          <Text
            style={[
              estilos.valor,
              campo.mono && campo.valor ? tipografia.dado : null,
              !campo.valor && estilos.vazio,
            ]}
          >
            {campo.valor ?? 'não registrado'}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={estilos.tela}>
      <ScrollView contentContainerStyle={[estilos.conteudo, { paddingBottom: espacoInferior }]}>
        <View style={estilos.cartao}>
          {campos.map((c) => (
            <Linha key={c.chave} campo={c} />
          ))}
        </View>

        <Text style={estilos.secao}>Evidências</Text>
        <View style={estilos.cartao}>
          {midias.map((c) => (
            <Linha key={c.chave} campo={c} />
          ))}
        </View>

        <Pressable
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          testID="botao-voltar-linha"
          style={({ pressed }) => [estilos.voltar, pressed && estilos.voltarPressionado]}
        >
          <Icone nome="add" cor={cores.primaria} tamanho={20} />
          <Text style={estilos.voltarTexto}>Registrar o que está faltando</Text>
        </Pressable>

        <Text style={estilos.nota}>
          Tudo aqui foi registrado na linha do tempo e já está salvo no aparelho. Campo vazio
          não impede nada: a ocorrência sobe do jeito que estiver.
        </Text>
      </ScrollView>
    </View>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cores.superficie },
  conteudo: { padding: espacamento.margemTela, gap: 14 },
  cartao: {
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.grande,
    paddingHorizontal: 14,
  },
  linha: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: cores.contornoVariante,
  },
  textos: { flex: 1, gap: 2 },
  rotulo: { ...tipografia.secao, color: cores.sobreSuperficieSuave },
  valor: { ...tipografia.corpoM, fontSize: 15.5, color: cores.sobreSuperficie },
  vazio: { color: cores.sobreSuperficieSuave, fontStyle: 'italic' },
  secao: { ...tipografia.secao, color: cores.sobreSuperficieSuave, marginTop: 8 },
  voltar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: espacamento.alvoCampo,
    borderRadius: raio.total,
    borderWidth: 1.5,
    borderColor: cores.primaria,
  },
  voltarPressionado: { backgroundColor: cores.superficieBaixa },
  voltarTexto: { ...tipografia.rotuloP, color: cores.primaria },
  nota: { ...tipografia.apoio, color: cores.sobreSuperficieSuave, textAlign: 'center' },
});
