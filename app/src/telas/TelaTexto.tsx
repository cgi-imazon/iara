// Uma pergunta, um campo, um botão: nota escrita, área estimada, número do CAR,
// tipo novo, descrição da foto. Todas as entradas de texto do aplicativo
// passam por aqui.
//
// Era uma FOLHA até 23/08, e virou TELA por um motivo achado em campo: o
// teclado do Android sobe por cima da folha e engole o campo e o botão. Folha
// serve para escolher entre coisas prontas (a de registrar, a da ocorrência);
// digitar precisa da tela inteira, que o sistema empurra para cima sozinho.
//
// A tela sabe gravar cada campo porque parâmetro de navegação não carrega
// função: o que viaja é o NOME do campo, e o `switch` do `salvar` faz o resto.
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { atualizarEvidencia, obterEvidencia } from '../bd/evidencias';
import {
  atualizarOcorrencia,
  obterConstatacao,
  obterOcorrencia,
  salvarConstatacao,
} from '../bd/ocorrencias';
import { listarTiposPersonalizados, registrarTipoPersonalizado } from '../bd/tiposOcorrencia';
import { useEspacoInferior } from '../margens';
import type { PilhaOcorrencias } from '../navegacao';
import { cores, espacamento, raio, tipografia } from '../tema';
import Botao from '../componentes/Botao';
import Campo from '../componentes/Campo';
import RespostaCarNoPonto from '../componentes/RespostaCarNoPonto';
import { perguntarOndeEstou, type RespostaOndeEstou } from '../mapa/ondeEstou';

type Props = NativeStackScreenProps<PilhaOcorrencias, 'Texto'>;

export type CampoDeTexto =
  | 'nota'
  | 'area'
  | 'car'
  | 'tipo'
  | 'descricao'
  | 'nome_ponto'
  | 'tipo_documento';

interface Configuracao {
  titulo: string;
  rotulo: string;
  ajuda?: string;
  placeholder?: string;
  teclado?: 'decimal-pad';
  mono?: boolean;
  multiline?: boolean;
  botao: string;
}

const CONFIGURACAO: Record<CampoDeTexto, Configuracao> = {
  nota: {
    titulo: 'Nota escrita',
    rotulo: 'Nota',
    multiline: true,
    botao: 'Salvar',
  },
  area: {
    titulo: 'Área estimada',
    rotulo: 'Hectares',
    placeholder: '4,2',
    teclado: 'decimal-pad',
    mono: true,
    ajuda: 'Estimativa de campo. Dá para corrigir depois.',
    botao: 'Salvar',
  },
  car: {
    titulo: 'Registro CAR',
    rotulo: 'Número do CAR',
    placeholder: 'PA-1503606-...',
    mono: true,
    botao: 'Salvar',
  },
  tipo: {
    titulo: 'Que tipo de ocorrência?',
    rotulo: 'Nome do tipo',
    placeholder: 'Garimpo, transporte de madeira...',
    ajuda: 'Fica guardado no aparelho e vira opção nas próximas ocorrências.',
    botao: 'Salvar',
  },
  tipo_documento: {
    titulo: 'Que documento é este?',
    rotulo: 'Nome do documento',
    placeholder: 'Termo de doação, laudo...',
    ajuda: 'Vale para as páginas deste documento.',
    botao: 'Salvar',
  },
  descricao: {
    titulo: 'O que esta foto mostra',
    rotulo: 'Descrição',
    multiline: true,
    ajuda: 'Sobe junto com a foto, como metadado. Não é carimbada na imagem.',
    botao: 'Salvar',
  },
  // APP-06 do Imazon. Grava na MESMA coluna que a descrição da foto
  // (`evidencia.descricao`); o que muda é o que se pede, e por isso é entrada
  // própria e não o rótulo da foto reaproveitado. Ponto quer nome curto, foto
  // quer descrição: pedir "o que esta foto mostra" para uma coordenada rende
  // parágrafo onde cabia "Forno 3".
  nome_ponto: {
    titulo: 'Como chamar este ponto',
    rotulo: 'Nome do ponto',
    placeholder: 'Entrada da vicinal, Forno 3...',
    ajuda: 'Aparece na linha do tempo e no relatório, no lugar de "Ponto marcado".',
    botao: 'Salvar',
  },
};

export default function TelaTexto({ route, navigation }: Props) {
  const { ocorrenciaId, campo, evidenciaId, documentoId } = route.params;
  const espacoInferior = useEspacoInferior({ sobBarraDeAbas: false, extra: 18 });
  const configuracao = CONFIGURACAO[campo];
  const [valor, setValor] = useState('');
  const [carregado, setCarregado] = useState(false);
  // Só no campo de CAR (F1, 07/11): o CAR do ponto onde o fiscal está, pela
  // malha do aparelho. Um imóvel só preenche direto; mais de um, ele escolhe.
  const [ondeEstou, setOndeEstou] = useState<RespostaOndeEstou | null>(null);
  const [perguntando, setPerguntando] = useState(false);

  async function usarCarDestePonto() {
    setPerguntando(true);
    try {
      const resposta = await perguntarOndeEstou('ocorrencia');
      setOndeEstou(resposta);
      if (resposta.tipo === 'pronto' && resposta.resultado.dentro.length === 1) {
        setValor(resposta.resultado.dentro[0].cod_imovel);
      }
    } catch {
      setOndeEstou(null);
    } finally {
      setPerguntando(false);
    }
  }

  // O que já está gravado abre no campo: editar é o caso comum, e recomeçar do
  // zero uma nota de três linhas por causa de uma vírgula é o tipo de coisa que
  // faz o fiscal parar de escrever notas.
  useFocusEffect(
    useCallback(() => {
      let vivo = true;
      (async () => {
        let atual = '';
        if (campo === 'nota') {
          atual = (await obterConstatacao(ocorrenciaId))?.descricao ?? '';
        } else if (campo === 'area') {
          const ha = (await obterConstatacao(ocorrenciaId))?.area_estimada_ha;
          atual = ha != null ? String(ha).replace('.', ',') : '';
        } else if (campo === 'car') {
          atual = (await obterOcorrencia(ocorrenciaId))?.car ?? '';
        } else if ((campo === 'descricao' || campo === 'nome_ponto') && evidenciaId) {
          atual = (await obterEvidencia(evidenciaId))?.descricao ?? '';
        }
        if (!vivo) return;
        setValor(atual);
        setCarregado(true);
      })();
      return () => {
        vivo = false;
      };
    }, [campo, ocorrenciaId, evidenciaId])
  );

  async function salvar() {
    const limpo = valor.trim();
    switch (campo) {
      case 'nota':
        await salvarConstatacao(ocorrenciaId, { descricao: limpo === '' ? null : limpo });
        break;
      case 'area': {
        // vírgula é como se escreve número em português, e é o que o teclado do
        // aparelho entrega: quem converte é o aplicativo, não o fiscal
        const numero = limpo === '' ? null : Number(limpo.replace(',', '.'));
        if (numero !== null && !Number.isFinite(numero)) return;
        await salvarConstatacao(ocorrenciaId, { area_estimada_ha: numero });
        break;
      }
      case 'car':
        await atualizarOcorrencia(ocorrenciaId, { car: limpo === '' ? null : limpo });
        break;
      case 'tipo': {
        const nome = await registrarTipoPersonalizado(limpo);
        if (nome !== '') {
          await salvarConstatacao(ocorrenciaId, { tipo_dano: 'outro', tipo_outro: nome });
          await listarTiposPersonalizados();
        }
        break;
      }
      case 'descricao':
      case 'nome_ponto':
        if (evidenciaId) {
          await atualizarEvidencia(evidenciaId, { descricao: limpo === '' ? null : limpo });
        }
        break;
      case 'tipo_documento':
        // o nome livre não é gravado aqui: ele volta para a tela do documento,
        // que é quem sabe a que páginas ele pertence.
        //
        // ⚠ `popTo` e não `navigate` (25/08). O `navigate` com `merge` atualizou
        // os parâmetros do documento SEM tirar esta tela da pilha: o fiscal
        // batizava o documento, voltava, fotografava, tocava em Salvar, e o
        // `goBack` de lá caía aqui de novo, como se o nome nunca tivesse sido
        // dado. `popTo` volta para a tela que já existe e descarta esta.
        navigation.popTo(
          'Documento',
          { ocorrenciaId, tipoInicial: 'outro', nomeOutro: limpo, documentoId },
          { merge: true }
        );
        return;
    }
    navigation.goBack();
  }

  return (
    <View style={estilos.tela}>
      <ScrollView
        contentContainerStyle={estilos.conteudo}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="none"
      >
        <Text style={estilos.titulo}>{configuracao.titulo}</Text>
        {carregado ? (
          <Campo
            rotulo={configuracao.rotulo}
            value={valor}
            onChangeText={setValor}
            ajuda={configuracao.ajuda}
            placeholder={configuracao.placeholder}
            keyboardType={configuracao.teclado}
            mono={configuracao.mono}
            multiline={configuracao.multiline}
            autoFocus
            testID="campo-texto"
          />
        ) : null}
        {campo === 'car' && carregado ? (
          <>
            <Botao
              titulo={perguntando ? 'Lendo GPS...' : 'Usar o CAR deste ponto'}
              variante="fantasma"
              icone="my_location"
              carregando={perguntando}
              aoTocar={usarCarDestePonto}
              testID="usar-car-deste-ponto"
            />
            {ondeEstou ? (
              <RespostaCarNoPonto
                resposta={ondeEstou}
                acao={{ titulo: 'Usar este CAR', aoTocar: setValor }}
              />
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <View style={[estilos.rodape, { paddingBottom: espacoInferior }]}>
        <Pressable
          onPress={salvar}
          accessibilityRole="button"
          testID="salvar-texto"
          style={({ pressed }) => [estilos.botao, pressed && { opacity: 0.88 }]}
        >
          <Text style={estilos.botaoTexto}>{configuracao.botao}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cores.superficie },
  conteudo: { padding: espacamento.margemTela, gap: 14 },
  titulo: { ...tipografia.tituloSerifG, fontSize: 23, color: cores.primaria },
  rodape: {
    paddingHorizontal: espacamento.margemTela,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: cores.contornoVariante,
    backgroundColor: cores.superficie,
  },
  botao: {
    minHeight: espacamento.alvoCampo,
    borderRadius: raio.total,
    backgroundColor: cores.primaria,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botaoTexto: { ...tipografia.pilula, fontSize: 14, color: cores.sobrePrimaria },
});
