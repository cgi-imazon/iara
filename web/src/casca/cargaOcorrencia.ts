import { constatacoesDaOcorrencia, registrosDaOcorrencia, urlAssinada } from '../dados'
import type { ConstatacaoCampo, RegistroCampo } from './linhaDoTempo'

// Quem busca os registros de cada ocorrência para a lista e para a ficha da
// versão B. A RPC da lista (diligencias_do_tenant) só devolve o total e quantos
// têm arquivo; a miniatura e a contagem por tipo pedem os registros de cada
// linha. Função nova no banco resolveria numa consulta só, mas mexer no banco
// compartilhado de dev e produção é decisão do Flávio. Até lá, as mesmas duas
// consultas que a ficha já fazia, com três cuidados:
//
// 1. Só as linhas que aparecem na tela (quem chama observa a rolagem).
// 2. No máximo LIMITE consultas no ar ao mesmo tempo: abrir a tela com 40
//    linhas não pode disparar 80 pedidos de uma vez contra o PostgREST.
// 3. Cache em MEMÓRIA, da vida do componente. Nunca localStorage: é dado de
//    município, e o navegador sobreviveria à troca de sessão e de tenant.
//
// A ficha pede com urgência e fura a fila: quem clicou numa linha está
// olhando para ela, e as miniaturas das outras podem esperar.

export type Carga = { registros: RegistroCampo[]; constatacoes: ConstatacaoCampo[] }

type Tarefa = { chave: string; rodar: () => void }

export function criarCarregador(limite = 4) {
  const cargas = new Map<string, Promise<Carga>>()
  const urls = new Map<string, Promise<string | null>>()
  // Duas filas, e a urgente sempre sai primeiro, na ordem em que entrou: as
  // fotos da ficha carregam de cima para baixo, antes das miniaturas da lista.
  const urgentes: Tarefa[] = []
  const fila: Tarefa[] = []
  let noAr = 0

  function proxima() {
    while (noAr < limite && (urgentes.length > 0 || fila.length > 0)) (urgentes.shift() ?? fila.shift())?.rodar()
  }

  function naVez<T>(chave: string, f: () => Promise<T>, urgente: boolean): Promise<T> {
    return new Promise<T>((ok, falha) => {
      const rodar = () => {
        noAr++
        f()
          .then(ok, falha)
          .finally(() => {
            noAr--
            proxima()
          })
      }
      ;(urgente ? urgentes : fila).push({ chave, rodar })
      proxima()
    })
  }

  // Se a linha já estava na fila sem pressa e a ficha pediu a mesma coisa, a
  // tarefa vai para a frente em vez de ser pedida duas vezes.
  function adiantar(chave: string) {
    const i = fila.findIndex((t) => t.chave === chave)
    if (i >= 0) urgentes.push(...fila.splice(i, 1))
  }

  function carga(ocorrenciaId: string, urgente = false): Promise<Carga> {
    const chave = `carga:${ocorrenciaId}`
    const existente = cargas.get(ocorrenciaId)
    if (existente) {
      if (urgente) adiantar(chave)
      return existente
    }
    const p = naVez(
      chave,
      () =>
        Promise.all([registrosDaOcorrencia(ocorrenciaId), constatacoesDaOcorrencia(ocorrenciaId)]).then(
          ([registros, constatacoes]) => ({ registros: registros as RegistroCampo[], constatacoes }),
        ),
      urgente,
    )
    cargas.set(ocorrenciaId, p)
    // Falha não fica no cache: a próxima vez que a linha aparecer, tenta de novo.
    p.catch(() => cargas.delete(ocorrenciaId))
    return p
  }

  // O link assinado vale uma hora (urlAssinada), mais que a vida típica da
  // tela. A miniatura da lista e a primeira foto da ficha são o mesmo pedido.
  function url(caminho: string, urgente = false): Promise<string | null> {
    const chave = `url:${caminho}`
    const existente = urls.get(caminho)
    if (existente) {
      if (urgente) adiantar(chave)
      return existente
    }
    const p = naVez(chave, () => urlAssinada(caminho), urgente)
    urls.set(caminho, p)
    p.catch(() => urls.delete(caminho))
    return p
  }

  // Junção e desfazer mudam os registros de mais de uma ocorrência: a carga
  // guardada delas deixa de valer.
  function esquecer(ids: string[]) {
    for (const id of ids) cargas.delete(id)
  }

  return { carga, url, esquecer }
}

export type Carregador = ReturnType<typeof criarCarregador>
