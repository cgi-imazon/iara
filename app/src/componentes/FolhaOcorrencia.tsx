// "Esta ocorrência": arquivar, desarquivar e apagar, na folha que sobe de
// baixo. Desenho que Flávio indicou em 23/08 entre três opções.
//
// Por que folha e não menu de três pontos do sistema: aqui cabe a linha que
// explica a diferença entre arquivar e apagar, que é a confusão real. Arquivar
// tira da lista de trabalho e não tira nada do processo; apagar some com os
// bytes. Um menu de sistema só mostraria dois verbos parecidos.
//
// A confirmação de apagar acontece na MESMA folha, não num alerta por cima:
// trocar o miolo mantém o fiscal onde ele estava e dá espaço para dizer o que
// exatamente vai embora. Apagar sem inventário é o tipo de botão que o fiscal
// só toca uma vez na vida, e erra.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { cores, espacamento, raio, tipografia } from '../tema';
import Folha from './Folha';
import Icone, { NomeIcone } from './Icone';

interface Props {
  visivel: boolean;
  arquivada: boolean;
  /** O que some se apagar: "4 fotos", "1 áudio (0:38)", "a ficha". */
  oQueSai: string[];
  aoArquivar: () => void;
  aoApagar: () => void;
  aoFechar: () => void;
}

export default function FolhaOcorrencia({
  visivel,
  arquivada,
  oQueSai,
  aoArquivar,
  aoApagar,
  aoFechar,
}: Props) {
  const [confirmando, setConfirmando] = useState(false);

  // reabrir a folha sempre começa pelo menu: ninguém volta para uma tela de
  // confirmação de apagar sem ter pedido de novo
  useEffect(() => {
    if (!visivel) setConfirmando(false);
  }, [visivel]);

  if (confirmando) {
    return (
      <Folha
        visivel={visivel}
        titulo="Apagar esta ocorrência?"
        aoFechar={aoFechar}
        testID="folha-apagar-ocorrencia"
      >
        <View style={estilos.aviso}>
          <Text style={estilos.avisoTitulo}>Sai deste aparelho para sempre:</Text>
          {oQueSai.map((item) => (
            <Text key={item} style={estilos.avisoItem}>
              {item}
            </Text>
          ))}
          <Text style={estilos.avisoRodape}>
            Sai também do servidor, com registro de quem apagou.
          </Text>
        </View>

        <Pressable
          onPress={aoApagar}
          accessibilityRole="button"
          testID="confirmar-apagar-ocorrencia"
          style={({ pressed }) => [estilos.botaoApagar, pressed && { opacity: 0.85 }]}
        >
          <Text style={estilos.botaoApagarTexto}>Apagar tudo</Text>
        </Pressable>

        <Pressable
          onPress={() => setConfirmando(false)}
          accessibilityRole="button"
          testID="cancelar-apagar-ocorrencia"
          style={estilos.cancelar}
        >
          <Text style={estilos.cancelarTexto}>Cancelar</Text>
        </Pressable>
      </Folha>
    );
  }

  return (
    <Folha
      visivel={visivel}
      titulo="Esta ocorrência"
      aoFechar={aoFechar}
      testID="folha-ocorrencia"
    >
      <Opcao
        icone={arquivada ? 'unarchive' : 'archive'}
        titulo={arquivada ? 'Desarquivar' : 'Arquivar'}
        sub={
          arquivada
            ? 'volta para a lista de trabalho'
            : 'sai da lista; continua no aparelho e no servidor'
        }
        aoTocar={aoArquivar}
        testID="opcao-arquivar"
      />

      <Opcao
        icone="delete"
        titulo="Apagar ocorrência"
        sub={`deleta: ${oQueSai.join(', ')}`}
        perigo
        aoTocar={() => setConfirmando(true)}
        testID="opcao-apagar"
      />
    </Folha>
  );
}

function Opcao({
  icone,
  titulo,
  sub,
  perigo,
  aoTocar,
  testID,
}: {
  icone: NomeIcone;
  titulo: string;
  sub: string;
  perigo?: boolean;
  aoTocar: () => void;
  testID: string;
}) {
  return (
    <Pressable
      onPress={aoTocar}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed }) => [estilos.opcao, pressed && estilos.opcaoPressionada]}
    >
      <View style={estilos.quadro}>
        <Icone nome={icone} cor={perigo ? cores.erro : cores.primaria} tamanho={22} />
      </View>
      <View style={estilos.textos}>
        <Text style={[estilos.titulo, perigo && { color: cores.erro }]}>{titulo}</Text>
        <Text style={estilos.sub}>{sub}</Text>
      </View>
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  opcao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.grande,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: espacamento.alvoCampo,
  },
  opcaoPressionada: { backgroundColor: cores.superficieBaixa },
  quadro: {
    width: 40,
    height: 40,
    borderRadius: raio.medio,
    backgroundColor: cores.superficieBaixa,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textos: { flex: 1 },
  titulo: { ...tipografia.rotulo, color: cores.sobreSuperficie },
  sub: { ...tipografia.apoio, color: cores.sobreSuperficieSuave, marginTop: 2 },

  aviso: {
    backgroundColor: cores.erroContainer,
    borderRadius: raio.grande,
    padding: 14,
    gap: 3,
  },
  avisoTitulo: { ...tipografia.rotuloP, color: cores.erro, marginBottom: 4 },
  avisoItem: { ...tipografia.corpoP, color: cores.sobreSuperficie },
  avisoRodape: { ...tipografia.apoio, color: cores.sobreSuperficieVariante, marginTop: 6 },

  botaoApagar: {
    height: 52,
    marginTop: 6,
    borderRadius: raio.grande,
    backgroundColor: cores.erro,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botaoApagarTexto: { ...tipografia.rotulo, fontSize: 15, color: cores.sobreErro },
  cancelar: { height: 48, alignItems: 'center', justifyContent: 'center' },
  cancelarTexto: { ...tipografia.rotulo, color: cores.primaria },

});
