// Onboarding sem tela de onboarding.
//
// A escolha (opção C, 24/08) foi não colocar nada entre o login e o trabalho:
// os estados vazios que já existem viram convite, e três dicas curtas aparecem
// presas ao elemento que explicam, no momento em que ele decide alguma coisa.
//
// As dicas são SEQUENCIAIS: a segunda só aparece depois de a primeira sair. Sem
// isso, abrir a primeira ocorrência mostraria dois balões ao mesmo tempo em
// cima da linha do tempo, que é justamente o que a opção C existe para evitar.
import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import {
  EstadoOnboarding,
  obterOnboarding,
  salvarOnboarding,
} from './bd/preferencias';

// A ordem em que aparecem. Não é numerada na tela: a terceira mora no mapa, e
// prometer "3 de 3" numa tela que o fiscal pode não abrir é pior do que não
// contar nada.
export const DICAS = ['salvo', 'registrar', 'alerta'] as const;
export type ChaveDica = (typeof DICAS)[number];

export interface Dica {
  visivel: boolean;
  entendi: () => void;
  pular: () => void;
}

// UM estado por tela, e não um por dica: duas instâncias do mesmo hook não se
// falam, e dispensar a primeira dica deixava a segunda esperando o próximo
// foco para aparecer. Aqui a tela lê o banco uma vez e as dicas dividem o
// mesmo estado, então a próxima entra no mesmo quadro em que a anterior sai.
export function useDicas(): { dica: (chave: ChaveDica) => Dica } {
  const [estado, setEstado] = useState<EstadoOnboarding | null>(null);

  useFocusEffect(
    useCallback(() => {
      let vivo = true;
      obterOnboarding()
        .then((e) => vivo && setEstado(e))
        // banco indisponível não pode virar dica piscando na tela
        .catch(() => vivo && setEstado({ vistas: [], pulou: true, conviteMapaDispensado: true }));
      return () => {
        vivo = false;
      };
    }, [])
  );

  function guardar(novo: EstadoOnboarding) {
    setEstado(novo);
    void salvarOnboarding(novo).catch(() => {});
  }

  function dica(chave: ChaveDica): Dica {
    const indice = DICAS.indexOf(chave);
    const visivel =
      estado !== null &&
      !estado.pulou &&
      !estado.vistas.includes(chave) &&
      DICAS.slice(0, indice).every((anterior) => estado.vistas.includes(anterior));

    return {
      visivel,
      entendi: () => {
        if (!estado || estado.vistas.includes(chave)) return;
        guardar({ ...estado, vistas: [...estado.vistas, chave] });
      },
      pular: () => {
        if (!estado) return;
        guardar({ ...estado, pulou: true });
      },
    };
  }

  return { dica };
}

// O convite para baixar o mapa, na lista vazia, é o único lugar em que a opção
// C insiste: quem nunca abre a aba do mapa iria a campo sem recorte e só
// descobriria na estrada. Some quando o recorte chega ou quando é dispensado.
export function useConviteMapa(): { dispensado: boolean; dispensar: () => void } {
  const [estado, setEstado] = useState<EstadoOnboarding | null>(null);

  useFocusEffect(
    useCallback(() => {
      let vivo = true;
      obterOnboarding()
        .then((e) => vivo && setEstado(e))
        .catch(() => vivo && setEstado({ vistas: [], pulou: true, conviteMapaDispensado: true }));
      return () => {
        vivo = false;
      };
    }, [])
  );

  return {
    dispensado: estado?.conviteMapaDispensado ?? true,
    dispensar: () => {
      if (!estado) return;
      const novo = { ...estado, conviteMapaDispensado: true };
      setEstado(novo);
      void salvarOnboarding(novo).catch(() => {});
    },
  };
}
