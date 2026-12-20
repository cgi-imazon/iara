import type { Resumo } from './linhaDoTempo'

// Ícones de traço da lista e da ficha de ocorrências, desenhados no mesmo
// grid de 24 do simulador (modelo.html, objeto IC). Ficam num arquivo só
// porque a lista e a ficha contam os registros do mesmo jeito, e ícone
// diferente para a mesma coisa em duas colunas lado a lado ensina errado.

export function Icone({ d, titulo, classe }: { d: React.ReactNode; titulo?: string; classe?: string }) {
  return (
    <svg
      className={classe ? `oc-b-ic ${classe}` : 'oc-b-ic'}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={titulo ? undefined : true}
      role={titulo ? 'img' : undefined}
    >
      {titulo && <title>{titulo}</title>}
      {d}
    </svg>
  )
}

export const IC_BUSCA = (
  <>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.2-4.2" />
  </>
)
export const IC_FOTO = (
  <>
    <path d="M4 8h3l2-2.5h6L17 8h3v11H4z" />
    <circle cx="12" cy="13" r="3.4" />
  </>
)
export const IC_AUDIO = (
  <>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  </>
)
export const IC_NOTA = (
  <>
    <path d="M5 4h14v11l-5 5H5z" />
    <path d="M14 20v-5h5" />
  </>
)
export const IC_PAPEL = (
  <>
    <path d="M6 3h12v18H6z" />
    <path d="M9 8h6M9 12h6M9 16h4" />
  </>
)
export const IC_BAIXAR = (
  <>
    <path d="M12 3v12" />
    <path d="m7 10 5 5 5-5" />
    <path d="M4 19h16" />
  </>
)

function plural(n: number, um: string, varios: string) {
  return `${n} ${n === 1 ? um : varios}`
}

// "câmera 11 · nota 1 · papel 1": só o que existe aparece, como no simulador
// (função regs). O title de cada um diz por extenso, para quem não decifra o
// ícone.
export function ContagemPorTipo({ resumo }: { resumo: Resumo }) {
  const { fotos, audios, notas, docs } = resumo
  if (!fotos && !audios && !notas && !docs) return <span className="oc-b-regs nenhum">nenhum registro</span>
  return (
    <span className="oc-b-regs">
      {fotos > 0 && (
        <span title={plural(fotos, 'foto', 'fotos')}>
          <Icone d={IC_FOTO} />
          {fotos}
        </span>
      )}
      {audios > 0 && (
        <span title={plural(audios, 'áudio', 'áudios')}>
          <Icone d={IC_AUDIO} />
          {audios}
        </span>
      )}
      {notas > 0 && (
        <span title={plural(notas, 'nota escrita ou ponto marcado', 'notas escritas ou pontos marcados')}>
          <Icone d={IC_NOTA} />
          {notas}
        </span>
      )}
      {docs > 0 && (
        <span title={plural(docs, 'documento (papel fotografado)', 'documentos (papéis fotografados)')}>
          <Icone d={IC_PAPEL} />
          {docs}
        </span>
      )}
    </span>
  )
}
