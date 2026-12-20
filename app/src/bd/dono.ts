// De quem é o que está no aparelho (03/12/2026).
//
// Até aqui o banco do aparelho não tinha dono: sair apagava só a identidade, e
// quem entrava depois no MESMO celular via as ocorrências do anterior e, pior,
// mandava a fila dele ao servidor com o próprio token. A `aplicar_mutacoes`
// grava `autor_id = auth.uid()` na hora do envio, então a foto do fiscal subia
// como sendo da coordenadora. Num celular de secretaria, que passa de mão em
// mão, isso troca o autor de uma prova. Achado no teste do Flávio em 03/12.
//
// A regra agora: toda ocorrência, item de fila, exclusão e evento de uso nasce
// com o `dono` (id de quem estava logado), e a lista, o envio e a contagem só
// enxergam o que é de quem está logado. O resto espera no aparelho, intacto, e
// sobe quando o dono entrar de novo.
//
// Quem define o dono é `sessao.ts` (entrar, carregar e sair), antes de qualquer
// tela pedir o banco. O que já existia sem dono (aparelho de antes desta versão)
// é adotado por quem estiver logado na abertura: é o mesmo dono de antes em todo
// aparelho de uma pessoa só, que é o caso comum.
import { BancoLocal, obterBanco } from './conexao';

let dono: string | null = null;

export function definirDono(usuarioId: string | null): void {
  dono = usuarioId;
}

export function donoAtual(): string | null {
  return dono;
}

const COM_DONO = ['ocorrencia', 'fila_mutacoes', 'exclusao', 'evento_uso_local'] as const;

export async function adotarSemDono(usuarioId: string, banco?: BancoLocal): Promise<void> {
  const db = banco ?? (await obterBanco());
  for (const tabela of COM_DONO) {
    await db.runAsync(`UPDATE ${tabela} SET dono = ? WHERE dono IS NULL`, [usuarioId]);
  }
}
