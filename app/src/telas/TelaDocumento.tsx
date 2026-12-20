// Documento lavrado (F17): digitalização multi-página, tipo e uma nota
// opcional. O número/série saiu da tela em 23/08: está na própria foto do
// documento, e digitá-lo era trabalho dobrado no meio do campo.
//
// O tipo voltou para o topo em 25/08, agora como seletor de uma linha, e a
// razão é outra: ele é a primeira decisão do documento e não muda mais depois
// da primeira página (ver abaixo). Como seletor ele custa uma linha, e não as
// três que os cinco chips custavam, então as páginas continuam na primeira
// dobra, que era o que a ordem de 23/08 protegia.
//
// ⚠ Uma tela, UM documento (Flávio, 25/08, queixa dos primeiros usuários).
// Antes dava para fotografar três páginas de "Auto de infração", tocar em
// "Termo de embargo" e ver as miniaturas sumirem: nada se perdia (elas voltam
// ao escolher o tipo de novo), mas o fiscal em campo lê aquilo como perda de
// prova, e não há nada na tela que diga o contrário. Para outro documento,
// salvar este e registrar o próximo.
//
// ⚠ ESTE COMENTÁRIO DIZIA QUE O TIPO "TRAVA NA PRIMEIRA PÁGINA". NÃO TRAVA, e
// nunca travou: o `Seletor` tem a propriedade `travado`, mas esta tela nunca a
// passou. Trocar o tipo com páginas capturadas sempre funcionou, e as páginas
// migram junto (`trocarTipoDoDocumento`). A frase ficou aqui de 25/08 até
// 20/09 descrevendo uma garantia que o código não dava, e em 20/09 ela levou
// uma leitura de fora a concluir que o APP-04 do Imazon exigia desfazer uma
// decisão de produto - quando o defeito era outro, o tipo padrão (ver abaixo).
// Comentário que promete o que o código não faz custa mais que comentário
// nenhum.
//
// Fotografar e escolher da galeria ficam LADO A LADO: são o mesmo gesto por
// dois caminhos, e empilhados viravam três botões grandes um sobre o outro.
//
// Sem OCR na V1; o papel continua sendo o documento oficial (isso saiu da tela:
// era um aviso permanente sobre uma funcionalidade que não existe).
import { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { resolverUri } from '../arquivos';
import {
  atualizarEvidencia,
  Evidencia,
  listarEvidencias,
  registrarEvidencia,
  trocarTipoDoDocumento,
} from '../bd/evidencias';
import { GaleriaNegada, importarDaGaleria } from '../galeria';
import { gerarId } from '../ids';
import type { PilhaOcorrencias } from '../navegacao';
import { useEspacoInferior } from '../margens';
import { cores, espacamento, raio, tipografia } from '../tema';
import Botao from '../componentes/Botao';
import Campo from '../componentes/Campo';
import Icone from '../componentes/Icone';
import Seletor from '../componentes/Seletor';
import VisorFoto from '../componentes/VisorFoto';

type Props = NativeStackScreenProps<PilhaOcorrencias, 'Documento'>;

const TIPOS: { valor: string; nome: string }[] = [
  { valor: 'auto_infracao', nome: 'Auto de infração' },
  { valor: 'notificacao', nome: 'Notificação' },
  { valor: 'termo_embargo', nome: 'Termo de embargo' },
  { valor: 'termo_apreensao', nome: 'Termo de apreensão' },
  { valor: 'outro', nome: 'Outro' },
];

// O mesmo aviso nas duas saídas da tela, "Salvar" e a seta de voltar: texto
// duplicado em dois lugares é texto que um dia diverge.
const TITULO_SEM_TIPO = 'Falta dizer que documento é este';
const TEXTO_SEM_TIPO = 'Escolha o tipo no alto da tela. As páginas que você já fotografou ficam nele.';

export default function TelaDocumento({ route, navigation }: Props) {
  const espacoInferior = useEspacoInferior({ sobBarraDeAbas: false, extra: 26 });
  const { ocorrenciaId, tipoInicial, numeroInicial, nomeOutro } = route.params;
  // ⚠ A identidade do documento é este id, e não o tipo. Documento novo ganha
  // um id aqui; documento que se volta a abrir chega com o dele pela rota.
  // Sem isto, dois "Termo de embargo" na mesma ocorrência eram o mesmo
  // documento, e as páginas do primeiro apareciam dentro do segundo.
  const [documentoId] = useState(() => route.params.documentoId ?? gerarId());
  // APP-04 do relatório do Imazon: "a tag deve ser vinculada à foto somente
  // depois que a foto for tirada. Em campo, quando a tag é definida antes, o
  // usuário salva a foto com a categoria errada."
  //
  // ⚠ A CAUSA ERA O PADRÃO, NÃO A ORDEM DA TELA. Isto nascia
  // `'auto_infracao'`: ninguém escolhia nada e o seletor já dizia "Auto de
  // infração". Fiscal fotografava uma notificação e a página ia para o servidor
  // como auto de infração, sem que nada na tela tivesse mentido - ela mostrava
  // a escolha que ele nunca fez. Vazio obriga a decidir, e decidir se pode
  // fazer DEPOIS de fotografar: as páginas já capturadas migram de tipo junto
  // (`trocarTipoDoDocumento`, abaixo).
  //
  // ⚠ ISTO NÃO DESFAZ "uma tela, UM documento" (Flávio, 25/08). Continua um
  // documento por tela; o que muda é que o tipo não vem escolhido de fábrica.
  const [tipoDocumento, setTipoDocumento] = useState(tipoInicial ?? '');
  // O campo "Número / série" saiu da tela (Flávio, 23/08): o fiscal fotografa o
  // documento, e o número está na foto. O valor continua vivo porque chega pela
  // rota quando se volta a um documento já começado, e é ele que agrupa as
  // páginas na linha do tempo.
  const numero = numeroInicial ?? '';
  const [nomeDoTipo, setNomeDoTipo] = useState(nomeOutro ?? '');
  const [nota, setNota] = useState('');
  const [paginas, setPaginas] = useState<Evidencia[]>([]);
  const [importando, setImportando] = useState(false);
  // página aberta em tamanho de tela; documento fotografado se lê ampliado, e
  // miniatura de 64px não deixa ninguém conferir se o número saiu legível
  // abre a página tocada e deixa deslizar até a última, como no visor da foto
  const [vendo, setVendo] = useState<number | null>(null);


  // O nome livre volta da tela de texto pelos parâmetros da rota: é ela quem
  // pergunta, e esta tela quem sabe a que páginas ele pertence.
  useEffect(() => {
    if (nomeOutro !== undefined) {
      setNomeDoTipo(nomeOutro);
      setTipoDocumento('outro');
      trocarTipoDoDocumento(documentoId, 'outro', nomeOutro || null)
        .then(recarregar)
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nomeOutro]);

  const recarregar = useCallback(() => {
    listarEvidencias(ocorrenciaId).then((todas) => {
      const paginasDeDocumento = todas.filter((e) => e.tipo === 'documento');
      // Página capturada a partir de 25/08 pertence a um id. As de antes não
      // têm id nenhum e continuam sendo achadas pelo par tipo + número, que é
      // tudo o que elas sabem de si.
      const doDocumento = paginasDeDocumento
        .filter((e) =>
          e.documento_id != null
            ? e.documento_id === documentoId
            : route.params.documentoId == null &&
              e.tipo_documento === tipoDocumento &&
              (e.numero_documento ?? '') === numero.trim()
        )
        .sort((a, b) => (a.pagina ?? 0) - (b.pagina ?? 0));
      setPaginas(doDocumento);
      // a nota é do documento inteiro; qualquer página serve para lê-la
      setNota(doDocumento.find((p) => p.descricao)?.descricao ?? '');
      const nome = doDocumento.find((p) => p.tipo_documento_outro)?.tipo_documento_outro;
      if (nome) setNomeDoTipo(nome);
    });
  }, [ocorrenciaId, tipoDocumento, numero, documentoId, route.params.documentoId]);

  useFocusEffect(recarregar);

  // ⚠ A seta de voltar do cabeçalho NÃO passa pelo `salvar()`, e as páginas
  // já estão gravadas e na fila de envio desde a captura, com o tipo vazio.
  // Sair por ela subia um documento sem tipo em silêncio, e o cartão da linha
  // do tempo dizia só "Documento" (APP-04). A cobrança é a mesma do "Salvar";
  // a diferença é que aqui sair continua possível, só nunca por acidente:
  // travar a saída deixaria o fiscal preso numa tela no meio do campo.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (paginas.length === 0 || tipoDocumento !== '') return;
        e.preventDefault();
        Alert.alert(TITULO_SEM_TIPO, TEXTO_SEM_TIPO, [
          { text: 'Escolher o tipo', style: 'cancel' },
          {
            text: 'Sair sem tipo',
            style: 'destructive',
            // a ação redespachada carrega a marca de já ter passado por esta
            // tela, então o ouvinte não a intercepta de novo
            onPress: () => navigation.dispatch(e.data.action),
          },
        ]);
      }),
    [navigation, paginas.length, tipoDocumento]
  );

  // Página que já foi digitalizada por outro aplicativo, ou fotografada antes
  // com a câmera do sistema. Entra na ordem em que o fiscal escolheu.
  async function importarPaginas() {
    if (importando) return;
    setImportando(true);
    try {
      const fotos = await importarDaGaleria(true);
      if (!fotos) return;
      for (const [indice, foto] of fotos.entries()) {
        await registrarEvidencia({
          ocorrenciaId,
          tipo: 'documento',
          uri: foto.uri,
          base64: foto.base64,
          lat: foto.lat,
          lon: foto.lon,
          precisaoM: null,
          orientacao: foto.orientacao,
          tipoDocumento,
          documentoId,
          tipoDocumentoOutro: nomeDoTipo.trim() || null,
          numeroDocumento: numero.trim() || null,
          pagina: paginas.length + 1 + indice,
        });
      }
      recarregar();
    } catch (e) {
      Alert.alert(
        'Não deu para importar',
        e instanceof GaleriaNegada ? e.message : 'Tente de novo pela galeria do aparelho.'
      );
    } finally {
      setImportando(false);
    }
  }

  // A nota vale para o documento, e o servidor guarda texto por REGISTRO: cada
  // página leva a mesma nota. Grava ao sair do campo, não a cada tecla.
  async function salvarNota() {
    const limpo = nota.trim();
    for (const pagina of paginas) {
      if ((pagina.descricao ?? '') !== limpo) {
        await atualizarEvidencia(pagina.id, { descricao: limpo === '' ? null : limpo });
      }
    }
    recarregar();
  }

  // ⚠ Documento sem página não é documento nenhum: a nota mora NAS páginas
  // (o servidor guarda texto por registro), então sem nenhuma não há onde
  // gravá-la e "Salvar" gravava o nada, em silêncio.
  async function salvar() {
    if (paginas.length === 0) {
      Alert.alert(
        'Sem página nenhuma',
        'Um documento é a foto do papel. Fotografe ao menos uma página; a nota é gravada junto com ela.'
      );
      return;
    }
    // ⚠ A COBRANÇA DO TIPO É AQUI, na saída, e não na entrada. Cobrar antes de
    // fotografar é o que produzia a categoria errada; cobrar na saída deixa o
    // fiscal fotografar primeiro, que é o gesto urgente em campo, e ainda assim
    // nenhum documento sobe sem categoria.
    if (tipoDocumento === '') {
      Alert.alert(TITULO_SEM_TIPO, TEXTO_SEM_TIPO);
      return;
    }
    await salvarNota();
    // `popTo` e não `goBack`: a tela de nome do tipo pode ter ficado na pilha,
    // e voltar para ela depois de salvar é o bug de 25/08
    navigation.popTo('Detalhe', { id: ocorrenciaId });
  }

  function fotografarPagina() {
    navigation.navigate('Camera', {
      ocorrenciaId,
      tipo: 'documento',
      tipoDocumento,
      documentoId,
      // ⚠ o nome livre vai JUNTO: sem ele a página fotografada nascia sem o
      // nome que o fiscal deu, e o cartão da linha do tempo dizia "Documento"
      tipoDocumentoOutro: nomeDoTipo.trim() || null,
      numeroDocumento: numero.trim() || null,
      pagina: paginas.length + 1,
    });
  }

  async function escolherTipo(valor: string) {
    if (valor === 'outro') {
      // mesma regra do tipo "Outro" da ocorrência: pergunta o nome numa tela,
      // porque teclado sobre folha esconde o campo
      navigation.navigate('Texto', { ocorrenciaId, campo: 'tipo_documento', documentoId });
      return;
    }
    setTipoDocumento(valor);
    setNomeDoTipo('');
    // ⚠ as páginas JÁ capturadas mudam de tipo junto: elas é que carregam o
    // `tipo_documento` até o servidor, e sem isto o documento ficaria com o
    // tipo novo na tela e o antigo no cartão da linha do tempo
    await trocarTipoDoDocumento(documentoId, valor, null);
    recarregar();
  }

  return (
    <ScrollView style={estilos.tela} contentContainerStyle={[estilos.conteudo, { paddingBottom: espacoInferior }]}>
      <Seletor
        rotulo="Tipo do documento"
        valor={tipoDocumento}
        opcoes={TIPOS}
        aoEscolher={escolherTipo}
        nomeExibido={tipoDocumento === 'outro' ? nomeDoTipo : undefined}
        vazio="Escolher (pode ser depois de fotografar)"
        testID="tipo-documento"
      />

      <View style={estilos.bloco}>
        <Text style={estilos.secao}>Páginas capturadas ({paginas.length})</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={estilos.fita}>
          {paginas.map((p) => (
            <Pressable
              key={p.id}
              onPress={() => setVendo(paginas.indexOf(p))}
              accessibilityRole="imagebutton"
              accessibilityLabel={`Ver a página ${p.pagina ?? '?'} em tamanho maior`}
              testID={`pagina-${p.pagina ?? p.id}`}
              style={({ pressed }) => [estilos.pagina, pressed && estilos.paginaPressionada]}
            >
              <Image source={{ uri: resolverUri(p.uri) }} style={estilos.paginaImagem} />
              <View style={estilos.numeroPagina}>
                <Text style={estilos.numeroPaginaTexto}>{p.pagina ?? '?'}</Text>
              </View>
            </Pressable>
          ))}
          <Pressable
            onPress={fotografarPagina}
            accessibilityRole="button"
            accessibilityLabel={`Fotografar página ${paginas.length + 1}`}
            testID="botao-fotografar-pagina"
            style={({ pressed }) => [estilos.paginaNova, pressed && estilos.paginaNovaPressionada]}
          >
            <Icone nome="add" cor={cores.primaria} tamanho={26} />
          </Pressable>
        </ScrollView>

        <View style={estilos.parDeBotoes}>
          <View style={estilos.metade}>
            <Botao
              titulo="Foto"
              icone="photo_camera"
              aoTocar={fotografarPagina}
            />
          </View>
          <View style={estilos.metade}>
            <Botao
              titulo="Da galeria"
              icone="photo_library"
              variante="fantasma"
              carregando={importando}
              aoTocar={importarPaginas}
              testID="botao-galeria-documento"
            />
          </View>
        </View>
      </View>

      <View style={estilos.cartao}>
        <Campo
          rotulo="Nota (opcional)"
          value={nota}
          onChangeText={setNota}
          onBlur={salvarNota}
          multiline
          testID="campo-nota-documento"
        />
      </View>

      <Botao
        titulo="Salvar"
        icone="check_circle"
        aoTocar={salvar}
      />

      <VisorFoto evidencias={paginas} indiceInicial={vendo} aoFechar={() => setVendo(null)} />
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cores.superficie },
  conteudo: {
    padding: espacamento.margemTela,
    paddingBottom: espacamento.secao,
    gap: espacamento.medianiz,
  },
  bloco: { gap: 10 },
  secao: { ...tipografia.secao, color: cores.sobreSuperficieSuave },
  cartao: {
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.grande,
    padding: espacamento.pilha,
  },
  fita: { gap: 12, alignItems: 'flex-end', paddingVertical: 2 },
  // fotografar e escolher da galeria são o mesmo gesto por dois caminhos:
  // empilhados viravam uma pilha de botões grandes (Flávio, 23/08)
  parDeBotoes: { flexDirection: 'row', gap: 10, marginTop: 4 },
  metade: { flex: 1 },
  pagina: {
    width: 64,
    height: 84,
    borderRadius: raio.medio,
    borderWidth: 2,
    borderColor: cores.primaria,
    backgroundColor: cores.superficieAlta,
    overflow: 'hidden',
  },
  paginaPressionada: { opacity: 0.7 },
  paginaImagem: { width: '100%', height: '100%' },
  numeroPagina: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    backgroundColor: cores.primaria,
    borderTopLeftRadius: raio.medio,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  numeroPaginaTexto: { ...tipografia.dadoP, fontSize: 11, color: cores.sobrePrimaria },
  paginaNova: {
    width: 64,
    height: 80,
    borderRadius: raio.medio,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: cores.primaria,
    backgroundColor: cores.superficieMinima,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paginaNovaPressionada: { backgroundColor: cores.superficieBaixa },
});
