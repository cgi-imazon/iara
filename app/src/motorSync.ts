// Motor de sincronização: quem decide QUANDO a fila sobe. O `sincronizar()` de
// `src/sync.ts` sabe subir; até 22/08 ninguém o chamava direito, e o resultado
// era o que Flávio viu no aparelho: três registros parados em "No Aparelho"
// com sinal cheio, esperando o fiscal abrir a fila de envio e mandar à mão.
//
// A sync tinha dois gatilhos, e os dois erram o caso comum: uma tentativa ao
// abrir o aplicativo (quando ainda não há nada para subir) e uma quando a rede
// MUDA de estado (que não acontece quando ela já estava boa). Quem registra
// uma foto com o aplicativo aberto e o sinal ligado não passava por nenhum dos
// dois.
//
// Agora são quatro gatilhos, nesta ordem de importância:
//   1. entrou item na fila (evento `fila-mudou`), com um respiro para a rajada
//      de escritas de uma captura virar uma subida só;
//   2. o aplicativo voltou do segundo plano;
//   3. a rede voltou;
//   4. ronda de fundo, enquanto sobrar fila, com espera que cresce ao falhar.
//
// O botão da fila de envio continua existindo e continua fazendo a mesma
// coisa: virou insistência, não o único caminho.
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';

import { contarFila } from './bd/fila';
import { assinar } from './eventos';
import { sincronizar } from './sync';

// Respiro depois de uma escrita. Uma foto grava evidência, ficha e mutação em
// sequência; sem isto seriam três sincronizações concorrentes, e duas delas
// morreriam no "uma sync por vez" sem subir nada.
const RESPIRO_MS = 1_500;

// Ronda de fundo enquanto houver fila. Começa curta e dobra a cada rodada que
// não resolve nada (sem rede, servidor fora), até o teto: em campo, insistir
// de minuto em minuto com o rádio desligado só gasta bateria.
const RONDA_MINIMA_MS = 30_000;
const RONDA_MAXIMA_MS = 10 * 60_000;

let agendado: ReturnType<typeof setTimeout> | null = null;
let ronda = RONDA_MINIMA_MS;
let rodando = false;

function cancelarAgenda() {
  if (agendado) {
    clearTimeout(agendado);
    agendado = null;
  }
}

// Uma rodada: sobe o que dá, mede o resultado e agenda a próxima só se ainda
// houver coisa esperando. Fila vazia não agenda nada, e é o estado normal.
async function rodar() {
  cancelarAgenda();
  if (rodando) return;
  rodando = true;
  try {
    const resumo = await sincronizar();
    if (resumo?.precisaEntrar) {
      // sessão vencida: insistir não resolve nada, e cada tentativa é uma
      // viagem à rede à toa. Espera o máximo; entrar de novo dispara a fila
      // pelo caminho normal, porque o login mexe na sessão e a tela reabre.
      ronda = RONDA_MAXIMA_MS;
    } else if (resumo && !resumo.semRede && resumo.falhas === 0) {
      ronda = RONDA_MINIMA_MS;
    } else if (resumo) {
      ronda = Math.min(ronda * 2, RONDA_MAXIMA_MS);
    }
  } catch {
    // sincronizar() já trata o que sabe tratar; o que escapar não pode
    // derrubar o motor, senão a fila para de subir até o próximo boot
    ronda = Math.min(ronda * 2, RONDA_MAXIMA_MS);
  } finally {
    rodando = false;
  }
  const pendentes = await contarFila().catch(() => 0);
  if (pendentes > 0) agendado = setTimeout(rodar, ronda);
}

// Agenda com respiro. Chamada por gatilho: várias chamadas seguidas viram uma.
export function agendarSync(atrasoMs = RESPIRO_MS) {
  cancelarAgenda();
  agendado = setTimeout(rodar, atrasoMs);
}

// Liga o motor. Devolve o desligamento, para o `useEffect` que o montou.
export function iniciarMotorSync(): () => void {
  ronda = RONDA_MINIMA_MS;
  agendarSync(0);

  const desassinar = assinar('fila-mudou', () => agendarSync());

  const desligarRede = NetInfo.addEventListener((estado) => {
    if (estado.isConnected) {
      ronda = RONDA_MINIMA_MS; // rede nova, insistência zerada
      agendarSync(0);
    }
  });

  const inscricaoApp = AppState.addEventListener('change', (estado) => {
    if (estado === 'active') agendarSync(0);
  });

  return () => {
    cancelarAgenda();
    desassinar();
    desligarRede();
    inscricaoApp.remove();
  };
}

// Só para testes.
export function __zerarMotor() {
  cancelarAgenda();
  ronda = RONDA_MINIMA_MS;
  rodando = false;
}
