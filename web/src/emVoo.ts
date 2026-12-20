// A casca, o Início e o Mapa pedem os mesmos dados ao montar. Enquanto um
// pedido está em voo, quem pedir a mesma chave recebe a mesma promessa. Não é
// cache: resolvido ou rejeitado, o próximo pedido vai ao banco de novo.
const emVoo = new Map<string, Promise<unknown>>()

export function umaVez<T>(chave: string, buscar: () => Promise<T>): Promise<T> {
  const ja = emVoo.get(chave)
  if (ja) return ja as Promise<T>
  const pedido = buscar().finally(() => emVoo.delete(chave))
  emVoo.set(chave, pedido)
  return pedido
}
