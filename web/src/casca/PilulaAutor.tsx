// Quem abriu a ocorrência, numa pílula (versão C do simulador de autoria,
// escolhida pelo Flávio em 03/12/2026: entregas-sumauma/10-contas-e-acesso).
// Um nome só por ocorrência: quem abriu (decisão da F2). "Você" em
// verde-limão nas da própria pessoa. Nome longo: `nomeCurto` (primeiro e
// último, ou inicial), largura máxima com reticências e o nome inteiro no
// `title` e no leitor de tela.
import { useEffect, useState } from 'react'
import { meuId } from '../dados'
import { nomeCurto } from '../nomes'

export function PilulaAutor({ nome, autorId }: { nome: string | null | undefined; autorId?: string | null }) {
  const [eu, setEu] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    meuId().then((id) => vivo && setEu(id))
    return () => {
      vivo = false
    }
  }, [])
  const minha = !!autorId && autorId === eu
  const texto = minha ? 'Você' : nomeCurto(nome) || 'fiscal não identificado'
  const completo = minha ? 'você' : (nome ?? 'fiscal não identificado')
  return (
    <span className={minha ? 'oc-autor eu' : 'oc-autor'} title={`Aberta por ${completo}`} aria-label={`Aberta por ${completo}`}>
      {texto}
    </span>
  )
}
