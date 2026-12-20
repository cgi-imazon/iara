import { supabase } from './supabase'
import { meuPerfil } from './dados'

// Telemetria da web: eventos de uso operacionais, direto no evento_uso do
// Supabase (decisão de 24/08: sem terceiro no circuito; o app já grava lá
// pela fila do sync). Regra de corte: evento entra só se responde pergunta
// operacional. Nada de pageview, nada de PII em propriedades.
//
// Buffer em localStorage: a web da secretaria também cai de rede. Falha de
// envio guarda e tenta de novo no `online` e na próxima chamada; telemetria
// nunca quebra a tela (todo caminho engole erro de propósito).

type Evento = {
  id: string
  evento: string
  propriedades: Record<string, unknown> | null
  criado_em: string
}

const CHAVE = 'sumauma.telemetria'
const MAXIMO_GUARDADO = 200

function pendentes(): Evento[] {
  try {
    const bruto = localStorage.getItem(CHAVE)
    const lista = bruto ? (JSON.parse(bruto) as Evento[]) : []
    return Array.isArray(lista) ? lista : []
  } catch {
    return []
  }
}

function guardar(lista: Evento[]) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(lista.slice(-MAXIMO_GUARDADO)))
  } catch {
    // storage cheio ou bloqueado: telemetria se perde, a tela não
  }
}

let enviando = false

async function enviar() {
  if (enviando) return
  const fila = pendentes()
  if (fila.length === 0) return
  enviando = true
  try {
    const perfil = await meuPerfil()
    if (!perfil) return
    const { error } = await supabase.from('evento_uso').insert(
      fila.map((e) => ({
        id: e.id,
        tenant_id: perfil.tenant_id,
        usuario_id: perfil.id,
        evento: e.evento,
        propriedades: e.propriedades,
        origem: 'web',
        criado_em: e.criado_em,
      })),
    )
    if (!error) guardar([])
  } catch {
    // sem rede ou sem permissão: fica no buffer
  } finally {
    enviando = false
  }
}

export function registrarEvento(evento: string, propriedades?: Record<string, unknown>) {
  guardar([
    ...pendentes(),
    {
      id: crypto.randomUUID(),
      evento,
      propriedades: propriedades ?? null,
      criado_em: new Date().toISOString(),
    },
  ])
  void enviar()
}

window.addEventListener('online', () => void enviar())
