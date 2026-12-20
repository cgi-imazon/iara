// Aba "Solicitar acesso" da entrada (03/12/2026), a mesma da web
// (web/src/Login.tsx, SolicitarAcesso): quem ainda não tem conta manda uma
// mensagem pelo formulário do site da Moiru (FormSubmit), sem tocar no banco.
// Mesmo destino, mesmos campos e a mesma cópia; o assunto diz que veio do
// aplicativo, para quem recebe saber de onde.
//
// O "Solicitar acesso" é captação de novas secretarias e instituições, não
// pedido de conta de quem já trabalha num órgão atendido (CURRENT_STATE, 25/11).
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { cores, tipografia } from '../tema';
import Botao from './Botao';
import Campo from './Campo';

// Para onde vai o pedido (endpoint que aceite POST em JSON, como o FormSubmit)
// e quem recebe cópia. Sem endereço, a tela de entrada não mostra a aba
// (`temPedidoDeAcesso`): numa instalação de uma secretaria só, conta nova se
// pede ao coordenador.
export const FORMULARIO_CONTATO = (process.env.EXPO_PUBLIC_FORMULARIO_CONTATO ?? '').trim();
const COPIA_CONTATO = (process.env.EXPO_PUBLIC_FORMULARIO_COPIA ?? '').trim();
export const temPedidoDeAcesso = () => FORMULARIO_CONTATO !== '';
const ASSUNTO = 'Pedido de acesso pela tela de entrada da Iara (aplicativo)';

type Estado = 'livre' | 'enviando' | 'enviado' | 'falhou';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function PedidoDeAcesso() {
  const [nome, setNome] = useState('');
  const [orgao, setOrgao] = useState('');
  const [email, setEmail] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [estado, setEstado] = useState<Estado>('livre');
  const [falta, setFalta] = useState<string | null>(null);

  async function enviar() {
    if (!nome.trim() || !EMAIL.test(email.trim()) || !mensagem.trim()) {
      setFalta('Preencha nome, um e-mail válido e a mensagem.');
      return;
    }
    setFalta(null);
    setEstado('enviando');
    try {
      const resposta = await fetch(FORMULARIO_CONTATO, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: nome.trim(),
          company: orgao.trim(),
          email: email.trim(),
          message: mensagem.trim(),
          ...(COPIA_CONTATO ? { _cc: COPIA_CONTATO } : {}),
          _subject: ASSUNTO,
          _template: 'table',
        }),
      });
      setEstado(resposta.ok ? 'enviado' : 'falhou');
    } catch {
      setEstado('falhou');
    }
  }

  if (estado === 'enviado') {
    return (
      <Text style={estilos.ok} accessibilityRole="alert" testID="pedido-enviado">
        Recebemos sua mensagem. A resposta chega por e-mail.
      </Text>
    );
  }

  return (
    <View style={estilos.formulario}>
      <Text style={estilos.intro}>Conte onde você trabalha e conversamos sobre a implantação.</Text>
      <Campo
        escuro
        rotulo="Nome"
        value={nome}
        onChangeText={setNome}
        autoComplete="name"
        testID="pedido-nome"
      />
      <Campo
        escuro
        rotulo="Órgão ou instituição"
        value={orgao}
        onChangeText={setOrgao}
        testID="pedido-orgao"
      />
      <Campo
        escuro
        rotulo="E-mail"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
        testID="pedido-email"
      />
      <Campo
        escuro
        rotulo="Mensagem"
        value={mensagem}
        onChangeText={setMensagem}
        multiline
        testID="pedido-mensagem"
      />
      {falta || estado === 'falhou' ? (
        <Text style={estilos.erro} accessibilityRole="alert">
          {falta ?? 'A mensagem não saiu. Tente de novo em alguns minutos.'}
        </Text>
      ) : null}
      <Botao
        titulo={estado === 'enviando' ? 'Enviando...' : 'Enviar mensagem'}
        variante="destaque"
        carregando={estado === 'enviando'}
        aoTocar={enviar}
        testID="pedido-enviar"
      />
    </View>
  );
}

const estilos = StyleSheet.create({
  formulario: { gap: 18 },
  intro: { ...tipografia.corpoP, color: cores.entradaApoio },
  erro: { ...tipografia.corpoP, color: cores.entradaErro },
  ok: { ...tipografia.corpoM, color: cores.entradaFolha, marginTop: 8 },
});
