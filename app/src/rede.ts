// Estado de rede para a interface. O canvas Orvalho da Mata mostra o sinal em
// três lugares (login, faixa do topo e fila de envio) e muda o texto conforme
// ele: "sobem sozinhos quando encontrar sinal" contra "a fila está subindo
// agora". Sem isso a frase mente para o fiscal.
//
// Começa como null, não como false: "ainda não sei" é diferente de "sem sinal",
// e piscar SEM SINAL no primeiro quadro assusta à toa.
import { useEffect, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';

export function useTemSinal(): boolean | null {
  const [temSinal, setTemSinal] = useState<boolean | null>(null);

  useEffect(() => {
    let vivo = true;
    NetInfo.fetch()
      .then((estado) => {
        if (vivo) setTemSinal(estado.isConnected === true);
      })
      .catch(() => {
        // sonda indisponível: segue em "ainda não sei" até o listener falar
      });
    const desligar = NetInfo.addEventListener((estado) => {
      if (vivo) setTemSinal(estado.isConnected === true);
    });
    return () => {
      vivo = false;
      desligar();
    };
  }, []);

  return temSinal;
}

// Erro do supabase-js que significa "sem rede", e não "o servidor recusou".
// Usado pela fila de envio e pelo cache de alertas: sem rede não é falha.
export function semRede(erro: { message?: string; status?: number }): boolean {
  if (erro.status === 0) return true;
  const m = (erro.message ?? '').toLowerCase();
  return m.includes('network') || m.includes('fetch') || m.includes('timeout');
}

// O servidor recusou por falta de sessão, e não por erro no dado. Sem token o
// PostgREST atende como `anon`, e a mensagem que chega é "permission denied for
// function aplicar_mutacoes" (código 42501), que parece problema de permissão
// no banco. É sessão vencida: a fila não tem nada de errado e não pode ser
// marcada como falha por isso.
export function semAutorizacao(erro: {
  message?: string;
  status?: number;
  code?: string;
}): boolean {
  if (erro.status === 401 || erro.status === 403) return true;
  if (erro.code === '42501' || erro.code === 'PGRST301') return true;
  const m = (erro.message ?? '').toLowerCase();
  return m.includes('permission denied') || m.includes('jwt');
}
