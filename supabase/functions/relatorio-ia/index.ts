// A borda entre o relatório e os provedores de IA.
//
// Um passo por chamada, de propósito: a tela de processamento mostra item a
// item o que está acontecendo, quem falha falha sozinho e dá para retomar de
// onde parou sem refazer (e sem repagar) o que já deu certo.
//
// ⚠ O QUE SAI DAQUI É PROPOSTA. Nada nesta função escreve em `ocorrencia`,
// `constatacao` ou `registro`. Ela só acrescenta candidatos em
// `relatorio_campo` e guarda o cru em `relatorio_leitura`. Quem decide é a
// pessoa, na tela de conferência.
//
// ⚠ NENHUMA CHAVE DE SERVIÇO AQUI DENTRO. Ela é injetada em toda Edge Function
// pelo Supabase e ignora a RLS por completo: com ela, esta função escreveria em
// qualquer tenant. Tudo passa pelo JWT de quem pediu, e a escrita vai pela
// `registrar_leitura_ia` (0115), que é `security definer` e confere o tenant.
// A primeira versão desta função usava a chave de serviço e passou pelo CI só
// porque o passo olhava o glob `ia-*` e o diretório chama `relatorio-ia`.

import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  lerDocumento, lerModelo, transcrever, redigir, mapear, descreverFoto, planejar, conferir, revisar,
  MODO, REAL, MODELOS_PERMITIDOS, ESFORCOS,
  type OpcoesIA, type FatoDaSecao, type SecaoDoModelo, type FatoDoCaso, type SecaoRedigida,
} from '../_comum/ia.ts'
import { origemPermitida } from '../_comum/origens.ts'

// CORS: a lista de origens vem de `_comum/origens.ts` (segredo
// ORIGENS_PERMITIDAS, ou o padrão de lá), a mesma da `admin-usuarios`.
const corsDe = (req: Request) => {
  return {
    'Access-Control-Allow-Origin': origemPermitida(req),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } })

// ⚠ A RESPOSTA NÃO PODE FICAR 150 s CALADA. A Supabase devolve 504 à pessoa se
// a função não começar a responder em 150 s, e a leitura de um modelo de várias
// páginas passa disso; o provedor cobrava e a resposta se perdia (revisão de
// 20/10/2026). Pedido que resolve em até 8 s sai como sempre. O que demora
// mais sai como 200 com um espaço a cada 15 s e, no fim, o JSON de sempre
// (espaço antes de JSON é JSON válido). Por isso, a partir daí, o erro vai no
// corpo (`erro`) com status 200, que é como a web já o lê (`chamarIA`). O teto
// de verdade é o da plataforma: 400 s por execução no plano Pro; cada chamada a
// provedor desiste antes, em TEMPO_MAXIMO_MS (`_comum/ia.ts`).
const ESPERA_RAPIDA_MS = 8_000
const SINAL_DE_VIDA_MS = 15_000

Deno.serve(async (req) => {
  const cors = corsDe(req)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const comCors = (r: Response) => {
    const h = new Headers(r.headers)
    for (const [k, v] of Object.entries(cors)) h.set(k, v)
    return new Response(r.body, { status: r.status, headers: h })
  }
  const trabalho = tratar(req)
  const rapida = await Promise.race([trabalho, new Promise<null>((ok) => setTimeout(() => ok(null), ESPERA_RAPIDA_MS))])
  if (rapida) return comCors(rapida)
  const bytes = new TextEncoder()
  const corpo = new ReadableStream<Uint8Array>({
    async start(saida) {
      const vivo = setInterval(() => saida.enqueue(bytes.encode(' ')), SINAL_DE_VIDA_MS)
      try {
        saida.enqueue(bytes.encode(await (await trabalho).text()))
      } finally {
        clearInterval(vivo)
        saida.close()
      }
    },
  })
  return new Response(corpo, { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } })
})

async function tratar(req: Request): Promise<Response> {

  try {
    const autorizacao = req.headers.get('Authorization')
    if (!autorizacao) return json({ erro: 'sem sessão' }, 401)

    const url = Deno.env.get('SUPABASE_URL')!
    // Um cliente só, com o token de quem pediu. A RLS filtra a leitura e a
    // `registrar_leitura_ia` cuida da escrita conferindo o tenant.
    const comoUsuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: autorizacao } },
    })

    const corpo = await req.json()
    const { acao, relatorio_id } = corpo as { acao: string; relatorio_id: string }
    if (acao === 'modo') return json({ modo: MODO, real: REAL })

    // Seletor provisório de modelo (testes de leitura, 07/10). Só vale para
    // quem o banco libera (`ia_liberada`, 0125: hoje a Moiru); os outros usam o
    // padrão de cada ação, diga o pedido o que disser. Antes de 20/10 a trava
    // existia só na tela.
    const pedidoIa = (corpo as { ia?: { modelo?: unknown; esforco?: unknown } }).ia ?? {}
    const { data: liberada } = await comoUsuario.rpc('ia_liberada')
    const ia: OpcoesIA = liberada === true ? {
      modelo: typeof pedidoIa.modelo === 'string' && MODELOS_PERMITIDOS.includes(pedidoIa.modelo) ? pedidoIa.modelo : undefined,
      esforco: typeof pedidoIa.esforco === 'string' && ESFORCOS.includes(pedidoIa.esforco) ? pedidoIa.esforco : undefined,
    } : {}

    // ⚠ A COTA (0125). Toda chamada paga pede licença ao banco antes e anota o
    // custo depois. Sem licença (teto por minuto, por dia ou do órgão), a
    // chamada não acontece. No modo simulado nada é cobrado e nada é contado.
    const pago = async <T extends { custo_centavos: number; modelo: string }>(
      rotulo: string, chamada: () => Promise<T>,
    ): Promise<T> => {
      if (!REAL) {
        // Só no modo simulado: atraso artificial para ensaiar o sinal de vida
        // (resposta acima de 150 s) sem pagar provedor nenhum.
        const atraso = Number(Deno.env.get('IA_ATRASO_SIMULADO_MS') ?? 0)
        if (atraso > 0) await new Promise((ok) => setTimeout(ok, atraso))
        return chamada()
      }
      const { data: reserva, error: semCota } = await comoUsuario.rpc('reservar_uso_ia', { p_acao: rotulo })
      if (semCota || !reserva) throw new Cota(semCota?.message ?? 'sem licença para chamar a IA agora')
      const r = await chamada()
      await comoUsuario.rpc('registrar_custo_ia', { p_id: reserva, p_custo: r.custo_centavos, p_modelo: r.modelo })
      return r
    }

    // Ler o papel de um modelo em PDF ou foto. Não há relatório ainda: quem
    // autoriza é a política do bucket `modelos`, que corta por tenant pela
    // primeira pasta do caminho, e o download vai com o token da pessoa.
    if (acao === 'modelo') {
      const { caminho } = corpo as { caminho: string }
      if (!caminho) return json({ erro: 'falta caminho' }, 400)
      if (!REAL) {
        const r = await lerModelo('', 'application/pdf')
        return json({ ok: true, simulado: true, custo_centavos: 0, modelo: r.modelo, papel: r.papel })
      }
      const balde = comoUsuario.storage.from('modelos')
      const { data: arquivo, error: erroBaixa } = await balde.download(caminho)
      if (erroBaixa || !arquivo) return json({ erro: `não baixei o modelo: ${erroBaixa?.message}` }, 404)
      let bytes = new Uint8Array(await arquivo.arrayBuffer())
      const pdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 // %PDF
      if (!pdf && bytes.length > LIMITE_IMAGEM) {
        const { data: menor, error } = await balde.download(caminho, { transform: { width: 2400, height: 2400, resize: 'contain', quality: 85 } })
        if (error || !menor) return json({ erro: `foto do modelo grande demais e não consegui reduzir: ${error?.message}` }, 500)
        bytes = new Uint8Array(await menor.arrayBuffer())
      }
      // A API aceita PDF de até 32 MB por pedido; o base64 engorda um terço.
      if (pdf && bytes.length > 22_000_000) return json({ erro: `PDF com ${(bytes.length / 1e6).toFixed(0)} MB; o limite é 22 MB` }, 400)
      const formato = pdf ? 'application/pdf' : formatoDaImagem(bytes)
      if (!formato) return json({ erro: 'o modelo não é PDF nem imagem que a leitura aceite (JPEG, PNG, WebP, GIF)' }, 400)
      const r = await pago('modelo', () => lerModelo(paraBase64(bytes), formato, ia))
      return json({ ok: true, simulado: false, custo_centavos: r.custo_centavos, modelo: r.modelo, papel: r.papel })
    }

    if (!acao || !relatorio_id) return json({ erro: 'faltam acao e relatorio_id' }, 400)

    // A RLS é quem autoriza: se o relatório não é do tenant de quem chamou,
    // esta consulta volta vazia e a função para aqui.
    const { data: rel } = await comoUsuario
      .from('relatorio').select('id, tenant_id').eq('id', relatorio_id).maybeSingle()
    if (!rel) return json({ erro: 'relatório não encontrado neste órgão' }, 404)

    const registrar = async (
      tipo: string, registro_id: string | null, r: Awaited<ReturnType<typeof lerDocumento>>,
    ) => {
      const { error } = await comoUsuario.rpc('registrar_leitura_ia', {
        p_relatorio_id: relatorio_id,
        p_tipo: tipo,
        p_registro_id: registro_id,
        p_provedor: r.provedor,
        p_modelo: r.modelo,
        p_versao_prompt: r.versao_prompt,
        p_bruto: r.bruto,
        p_custo: r.custo_centavos,
        p_candidatos: r.candidatos,
      })
      if (error) throw new Error(`não guardei a leitura: ${error.message}`)
    }

    if (acao === 'documento' || acao === 'audio') {
      const { registro_id } = corpo as { registro_id: string }
      if (!registro_id) return json({ erro: 'falta registro_id' }, 400)

      const { data: reg } = await comoUsuario
        .from('registro').select('id, caminho_armazenamento, mime, tipo')
        .eq('id', registro_id).maybeSingle()
      if (!reg?.caminho_armazenamento) {
        return json({ erro: 'registro sem arquivo no servidor' }, 400)
      }

      // ⚠ No modo simulado o arquivo NEM É BAIXADO. Baixar para depois não usar
      // gastaria banda e, pior, exigiria que todo ambiente de desenvolvimento
      // tivesse mídia real no bucket só para exercitar o fluxo.
      let r
      if (!REAL) {
        r = acao === 'documento'
          ? await lerDocumento('', reg.mime ?? 'image/jpeg')
          : await transcrever(new Blob([]), 'simulado')
      } else {
        // O download também vai pelo token da pessoa: a política do bucket
        // `evidencias` já corta por tenant pela primeira pasta do caminho.
        const balde = comoUsuario.storage.from('evidencias')
        const { data: arquivo, error: erroBaixa } = await balde.download(reg.caminho_armazenamento)
        if (erroBaixa || !arquivo) return json({ erro: `não baixei o arquivo: ${erroBaixa?.message}` }, 500)

        if (acao === 'documento') {
          // ⚠ A API recusa imagem acima de 5 MB, e o base64 engorda um terço:
          // acima de ~3,7 MB de arquivo a chamada volta 400. Foto de talão de
          // celular bom passa disso. Quem reduz é a transformação de imagem do
          // próprio Storage (cobrada por imagem de origem, e só acontece aqui),
          // e não esta função: decodificar JPEG de 12 MP em JS estoura o tempo
          // de CPU da Edge Function.
          let imagem: Blob = arquivo
          if (imagem.size > LIMITE_IMAGEM) {
            const { data: menor, error: erroReduz } = await balde.download(
              reg.caminho_armazenamento,
              { transform: { width: 2400, height: 2400, resize: 'contain', quality: 85 } },
            )
            if (erroReduz || !menor) return json({ erro: `foto grande demais e não consegui reduzir: ${erroReduz?.message}` }, 500)
            imagem = menor
          }
          if (imagem.size > LIMITE_IMAGEM) {
            return json({ erro: `foto com ${(imagem.size / 1e6).toFixed(1)} MB mesmo reduzida; o limite é 3,7 MB` }, 400)
          }
          // O formato sai dos bytes, não do `mime` gravado: a redução pode
          // trocar o formato, e mime errado no cadastro vira 400 do provedor.
          const bytes = new Uint8Array(await imagem.arrayBuffer())
          const formato = formatoDaImagem(bytes)
          if (!formato) {
            return json({ erro: `formato de imagem que a leitura não aceita (${reg.mime ?? 'sem mime'}); só JPEG, PNG, WebP e GIF` }, 400)
          }
          const base64 = paraBase64(bytes)
          r = await pago('documento', () => lerDocumento(base64, formato, ia))
        } else {
          // O áudio de qualquer duração fica na ocorrência; só a TRANSCRIÇÃO tem
          // limite, o do provedor por arquivo. Recusar aqui não custa nada.
          if (arquivo.size > LIMITE_AUDIO) {
            return json({ erro: `áudio com ${(arquivo.size / 1e6).toFixed(0)} MB: a transcrição automática aceita até ${LIMITE_AUDIO / 1e6} MB (uns 26 minutos); o áudio continua na ocorrência para ouvir` }, 400)
          }
          const nome = reg.caminho_armazenamento.split('/').pop() ?? 'audio'
          r = await pago('audio', () => transcrever(arquivo, nome))
        }
      }

      await registrar(acao, registro_id, r)
      return json({ ok: true, simulado: r.simulado, custo_centavos: r.custo_centavos, modelo: r.modelo, candidatos: r.candidatos })
    }

    if (acao === 'redigir') {
      const c = corpo as { secao?: unknown; paragrafos?: unknown; fatos?: unknown }
      // Cortado como as outras peças (era a única que passava inteira).
      const secao = texto(c.secao, 200)
      if (!secao) return json({ erro: 'falta secao' }, 400)
      const paragrafos = Math.min(Math.max(Math.round(numero(c.paragrafos, 1)), 1), 10)
      // A orientação vem do `planejar`, mas passa pelo navegador: é texto livre
      // do pedido, e vai para o prompt cortada. Vazia é o mesmo que ausente, e
      // ausente mantém a redacao-v2 de sempre.
      const orientacao = texto((corpo as { orientacao?: unknown }).orientacao, 600).trim() || undefined
      // O guia do redator do modelo fixo do município (web/src/relatorios/
      // modelos/prompt.ts): o que vai na seção, extensão, tom, aberturas e
      // exemplos anonimizados do papel da secretaria. Opcional e aditivo:
      // ausente ou vazio, a redação é a de sempre. Também chega do navegador,
      // e vai cortado (o guia de Tailândia tem uns 2.500 caracteres).
      const guia = texto((corpo as { guia?: unknown }).guia, 6000).trim() || undefined
      // registro e ocorrência viajam com o fato: são a origem que a tela mostra
      // ao lado de cada frase
      const limpos: FatoDaSecao[] = lista(c.fatos, 200).map((f) => ({
        chave: texto(f?.chave, 120), valor: texto(f?.valor, 1500), procedencia: texto(f?.procedencia, 40), de: texto(f?.de, 200),
        registro: typeof f.registro === 'string' ? f.registro : null,
        ocorrencia: typeof f.ocorrencia === 'string' ? f.ocorrencia : null,
      }))
      const r = await pago('redigir', () => redigir(secao, paragrafos, limpos, ia, orientacao, guia))
      await registrar('redacao', null, r)
      return json({ ok: true, simulado: r.simulado, custo_centavos: r.custo_centavos, modelo: r.modelo, candidatos: r.candidatos })
    }

    // --- As peças dos sistemas de integração (híbrido, simples, completo) ---
    //
    // ⚠ Tudo o que vem abaixo chega do navegador e vai para o prompt: cada
    // campo é convertido e cortado ANTES (`texto`, `lista`). Sem o corte, um
    // corpo grande vira fatura grande, e o pedido é de quem tem sessão, não de
    // quem paga. As respostas não são validadas aqui: quem confere é o navegador
    // (ver o cabeçalho da seção 5 de `_comum/ia.ts`).
    //
    // Todas registram como 'redacao': o check de `relatorio_leitura.tipo` só
    // aceita quatro valores, e quem distingue é a `versao_prompt`.

    if (acao === 'mapear') {
      const pedido = (corpo as { sistema?: unknown }).sistema
      const sistema = pedido === 'hibrido' ? 'hibrido' : pedido === 'simples' ? 'simples' : null
      if (!sistema) return json({ erro: "sistema tem que ser 'hibrido' ou 'simples'" }, 400)
      const secoes = secoesDoModelo((corpo as { secoes?: unknown }).secoes)
      if (!secoes.length) return json({ erro: 'faltam secoes' }, 400)
      const tipos = lista((corpo as { tipos?: unknown }).tipos, 60).map((t) => ({
        tipo: texto(t?.tipo, 80), descricao: texto(t?.descricao, 300),
      })).filter((t) => t.tipo)
      // No híbrido, se a regra já deu papel a todas as seções, não há o que
      // perguntar: chamar a IA seria pagar por uma resposta vazia.
      if (sistema === 'hibrido' && secoes.every((s) => s.chave_regra)) {
        return json({ ok: true, simulado: !REAL, custo_centavos: 0, modelo: 'nenhum', resposta: { secoes: [] } })
      }
      const r = await pago('mapear', () => mapear(sistema, secoes, tipos, ia))
      await registrar('redacao', null, r)
      return json({ ok: true, simulado: r.simulado, custo_centavos: r.custo_centavos, modelo: r.modelo, resposta: r.resposta })
    }

    if (acao === 'descrever_foto') {
      const registro_id = texto((corpo as { registro_id?: unknown }).registro_id, 64)
      if (!registro_id) return json({ erro: 'falta registro_id' }, 400)
      const { data: reg } = await comoUsuario
        .from('registro').select('id, caminho_armazenamento, mime, tipo')
        .eq('id', registro_id).maybeSingle()
      if (!reg) return json({ erro: 'registro não encontrado neste órgão' }, 404)
      if (reg.tipo !== 'foto') return json({ erro: `o registro é ${reg.tipo}, não foto` }, 400)
      if (!reg.caminho_armazenamento) return json({ erro: 'registro sem arquivo no servidor' }, 400)

      let r
      if (!REAL) {
        // Mesmo motivo do ramo `documento`: no simulado a foto nem é baixada.
        r = await descreverFoto('', 'image/jpeg')
      } else {
        // ⚠ A foto vai SEMPRE reduzida, e não só quando passa do limite: para
        // dizer "solo exposto e uma esteira" 1024 px bastam, e a imagem é quase
        // todo o custo de entrada desta chamada. Se a transformação falhar (o
        // Storage local pode não ter), vale o original, desde que caiba.
        const balde = comoUsuario.storage.from('evidencias')
        const { data: menor, error: erroReduz } = await balde.download(
          reg.caminho_armazenamento,
          { transform: { width: 1024, height: 1024, resize: 'contain', quality: 80 } },
        )
        let bytes = menor && !erroReduz ? new Uint8Array(await menor.arrayBuffer()) : null
        // Transformação que "funciona" mas devolve outra coisa que não imagem
        // (página de erro com 200) conta como falha.
        if (bytes && !formatoDaImagem(bytes)) bytes = null
        if (!bytes) {
          const { data: arquivo, error: erroBaixa } = await balde.download(reg.caminho_armazenamento)
          if (erroBaixa || !arquivo) return json({ erro: `não baixei a foto: ${erroBaixa?.message}` }, 500)
          if (arquivo.size > LIMITE_IMAGEM) {
            return json({ erro: `foto com ${(arquivo.size / 1e6).toFixed(1)} MB e a redução do Storage falhou (${erroReduz?.message ?? 'sem imagem na resposta'}); sem redução o limite é 3,7 MB` }, 400)
          }
          bytes = new Uint8Array(await arquivo.arrayBuffer())
        }
        const formato = formatoDaImagem(bytes)
        if (!formato) {
          return json({ erro: `formato de imagem que a leitura não aceita (${reg.mime ?? 'sem mime'}); só JPEG, PNG, WebP e GIF` }, 400)
        }
        const base64 = paraBase64(bytes)
        r = await pago('descrever_foto', () => descreverFoto(base64, formato, ia))
      }
      await registrar('redacao', registro_id, r)
      return json({ ok: true, simulado: r.simulado, custo_centavos: r.custo_centavos, modelo: r.modelo, descricao: r.descricao })
    }

    if (acao === 'planejar') {
      const c = corpo as { secoes?: unknown; ocorrencias?: unknown; fatos?: unknown; fotos?: unknown }
      const secoes = secoesDoModelo(c.secoes)
      if (!secoes.length) return json({ erro: 'faltam secoes' }, 400)
      const ocorrencias = lista(c.ocorrencias, 50).map((o, i) => ({
        n: numero(o?.n, i + 1), data: texto(o?.data, 40), categoria: texto(o?.categoria, 120), endereco: texto(o?.endereco, 300),
      }))
      const fotos = lista(c.fotos, 40).map((f) => ({
        id: texto(f?.id, 64), hora: texto(f?.hora, 40), ocorrencia: texto(f?.ocorrencia, 64), descricao: texto(f?.descricao, 400),
      })).filter((f) => f.id)
      const r = await pago('planejar', () => planejar(secoes, ocorrencias, fatosDoCaso(c.fatos), fotos, ia))
      await registrar('redacao', null, r)
      return json({ ok: true, simulado: r.simulado, custo_centavos: r.custo_centavos, modelo: r.modelo, resposta: r.resposta })
    }

    if (acao === 'conferir') {
      const c = corpo as { secoes?: unknown; fatos?: unknown }
      const secoes: SecaoRedigida[] = lista(c.secoes, 30).map((s) => ({
        chave: texto(s?.chave, 80), titulo: texto(s?.titulo, 200), texto_marcado: texto(s?.texto_marcado, 8000),
      })).filter((s) => s.chave)
      if (!secoes.length) return json({ erro: 'faltam secoes' }, 400)
      const r = await pago('conferir', () => conferir(secoes, fatosDoCaso(c.fatos), ia))
      await registrar('redacao', null, r)
      return json({ ok: true, simulado: r.simulado, custo_centavos: r.custo_centavos, modelo: r.modelo, resposta: r.resposta })
    }

    // A revisão do texto do painel de Dicas (modelos fixos). Como as outras
    // peças, tudo chega do navegador e vai cortado; o navegador filtra a
    // resposta (trecho exato e fatos citados) antes de mostrar.
    if (acao === 'revisar') {
      const c = corpo as { secoes?: unknown; fatos?: unknown; conferido?: unknown }
      const secoes = lista(c.secoes, 20).map((s) => ({
        chave: texto(s?.chave, 80), titulo: texto(s?.titulo, 200), texto: texto(s?.texto, 6000),
      })).filter((s) => s.chave && s.texto.trim())
      if (!secoes.length) return json({ erro: 'faltam secoes com texto' }, 400)
      const conferido = lista(c.conferido, 30).map((x) => texto(x, 200)).filter(Boolean)
      const r = await pago('revisar', () => revisar(secoes, fatosDoCaso(c.fatos), conferido, ia))
      await registrar('redacao', null, r)
      return json({ ok: true, simulado: r.simulado, custo_centavos: r.custo_centavos, modelo: r.modelo, resposta: r.resposta })
    }

    return json({ erro: `ação desconhecida: ${acao}` }, 400)
  } catch (e) {
    // Sem cota não é erro do servidor: 429, com o motivo do banco.
    if (e instanceof Cota) return json({ erro: e.message }, 429)
    // O erro volta nomeado. Um 500 mudo numa fila de nove passos é meia hora
    // procurando qual deles quebrou.
    return json({ erro: e instanceof Error ? e.message : String(e) }, 500)
  }
}

class Cota extends Error {}

// Teto da Groq para arquivo enviado direto (whisper-large-v3-turbo): 25 MB.
const LIMITE_AUDIO = 25_000_000

// 5 MB de base64 é 3,75 MB de arquivo; um respiro abaixo disso.
const LIMITE_IMAGEM = 3_700_000

function formatoDaImagem(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif'
  const riff = String.fromCharCode(...b.subarray(0, 4)), webp = String.fromCharCode(...b.subarray(8, 12))
  if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp'
  return null
}

function paraBase64(bytes: Uint8Array): string {
  let s = ''
  // Em pedaços: `String.fromCharCode(...bytes)` estoura a pilha com imagem de
  // alguns megabytes, e foto de talão tem esse tamanho.
  for (let i = 0; i < bytes.length; i += 8192) {
    s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  return btoa(s)
}

// ---------------------------------------------------------------------------
// Limpeza do corpo vindo do navegador
//
// Tudo vira string ou número e sai cortado no tamanho. Os tetos: 30 seções,
// trecho de 600 caracteres, 200 fatos com valor de até 1500, 40 fotos.
// ---------------------------------------------------------------------------
const texto = (v: unknown, max: number): string =>
  (v === null || v === undefined ? '' : String(v)).slice(0, max)

const numero = (v: unknown, padrao: number): number => {
  const x = Number(v)
  return Number.isFinite(x) ? x : padrao
}

// deno-lint-ignore no-explicit-any
const lista = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.slice(0, max) : [])

function secoesDoModelo(v: unknown): SecaoDoModelo[] {
  return lista(v, 30).map((s) => ({
    titulo: texto(s?.titulo, 200),
    trecho: texto(s?.trecho, 600),
    chave_regra: typeof s?.chave_regra === 'string' && s.chave_regra ? s.chave_regra.slice(0, 40) : null,
    gabinete: Boolean(s?.gabinete),
  })).filter((s) => s.titulo)
}

function fatosDoCaso(v: unknown): FatoDoCaso[] {
  return lista(v, 200).map((f, i) => ({
    n: numero(f?.n, i + 1),
    chave: texto(f?.chave, 120),
    valor: texto(f?.valor, 1500),
    procedencia: texto(f?.procedencia, 40),
    de: texto(f?.de, 200),
  }))
}
