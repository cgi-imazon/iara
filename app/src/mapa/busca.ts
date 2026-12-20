// Busca sobre o que já está no aparelho: alertas e imóveis do pacote de
// alertas, malha completa do CAR, embargos do recorte e ocorrências do SQLite. Nada aqui toca a
// rede; a barra do mapa funciona igual com e sem sinal.
//
// Módulo puro de propósito: a tela entrega as coleções que já tem em memória
// e recebe a lista pronta. Quem decide o que fazer ao tocar num resultado é a
// tela, não este arquivo.
import type { Ocorrencia } from '../bd/ocorrencias';
import type { ColecaoAlertas, ColecaoContexto } from './alertas';
import { SITUACAO_CAR, type PropriedadesEmbargo } from './recorte';

export type TipoResultado = 'alerta' | 'imovel' | 'embargo' | 'ocorrencia';

export interface ResultadoBusca {
  tipo: TipoResultado;
  id: string;
  titulo: string;
  sub: string;
  geometry?: GeoJSON.Geometry;
  alertaId?: number;
}

export interface FontesBusca {
  alertas?: ColecaoAlertas | null;
  contexto?: ColecaoContexto | null;
  /** Malha completa do CAR (carregarCarCache), não só os imóveis que cruzam alerta. */
  car?: GeoJSON.FeatureCollection | null;
  embargos?: GeoJSON.FeatureCollection<GeoJSON.Geometry, PropriedadesEmbargo> | null;
  ocorrencias?: Ocorrencia[] | null;
}

export const LIMITE_RESULTADOS = 30;

// Ordem fixa dos grupos na lista: o alerta é o que o fiscal mais procura.
const ORDEM: Record<TipoResultado, number> = { alerta: 0, imovel: 1, embargo: 2, ocorrencia: 3 };

// Relevância: 0 = id exato, 1 = prefixo do id, 2 = texto contido.
type Relevancia = 0 | 1 | 2;

export function normalizar(texto: string | null | undefined): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// O fiscal digita a data como fala: 13/08 ou 13/08/2026. O dado vem ISO.
// Devolve o que comparar com data_alerta, ou null se o termo não é data.
function padraoDeData(termo: string): { sufixo: string; ano: string | null } | null {
  const br = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(termo);
  if (br) {
    const dia = br[1].padStart(2, '0');
    const mes = br[2].padStart(2, '0');
    return { sufixo: `-${mes}-${dia}`, ano: br[3] ?? null };
  }
  return null;
}

function casaData(dataIso: string | null, termo: string, padrao: ReturnType<typeof padraoDeData>): boolean {
  if (!dataIso) return false;
  const data = dataIso.slice(0, 10);
  if (padrao) {
    if (!data.endsWith(padrao.sufixo)) return false;
    return padrao.ano ? data.startsWith(padrao.ano) : true;
  }
  // 2026-08-13, 2026-08, 08-13: qualquer pedaço do ISO
  return /^[\d-]+$/.test(termo) && termo.includes('-') && data.includes(termo);
}

function dataCurta(iso: string | null): string {
  if (!iso) return 'sem data';
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return dia && mes && ano ? `${dia}/${mes}/${ano}` : iso;
}

function relevanciaDeId(id: string, termo: string): Relevancia | null {
  if (id === termo) return 0;
  if (id.startsWith(termo)) return 1;
  return null;
}

export function buscar(termo: string, fontes: FontesBusca): ResultadoBusca[] {
  const t = normalizar(termo);
  if (!t) return [];
  const padrao = padraoDeData(t);

  const achados: { resultado: ResultadoBusca; relevancia: Relevancia }[] = [];

  for (const f of fontes.alertas?.features ?? []) {
    const p = f.properties;
    const id = String(p.alerta_id);
    let relevancia: Relevancia | null = relevanciaDeId(id, t);
    if (relevancia === null) {
      const texto = normalizar(
        [p.classe, ...(p.motivos ?? []), p.cod_imovel].filter(Boolean).join(' ')
      );
      if (texto.includes(t) || casaData(p.data_alerta, t, padrao)) relevancia = 2;
    }
    if (relevancia === null) continue;
    const partes = [p.classe ?? 'sem classe', dataCurta(p.data_alerta)];
    if (p.area_ha != null) partes.push(`${p.area_ha.toLocaleString('pt-BR')} ha`);
    if (p.cod_imovel) partes.push(p.cod_imovel);
    achados.push({
      relevancia,
      resultado: {
        tipo: 'alerta',
        id,
        titulo: `Alerta ${id}`,
        sub: partes.join(' · '),
        geometry: f.geometry,
        alertaId: p.alerta_id,
      },
    });
  }

  for (const f of fontes.contexto?.features ?? []) {
    const p = f.properties;
    if (p.camada !== 'imovel') continue;
    const rotulo = normalizar(p.rotulo);
    const relevancia: Relevancia | null =
      rotulo === t ? 0 : rotulo.startsWith(t) ? 1 : rotulo.includes(t) ? 2 : null;
    if (relevancia === null) continue;
    const n = p.alerta_ids.length;
    achados.push({
      relevancia,
      resultado: {
        tipo: 'imovel',
        id: p.rotulo,
        titulo: p.rotulo,
        sub: n === 1 ? '1 alerta' : `${n} alertas`,
        geometry: f.geometry,
      },
    });
  }

  // Malha completa: acha o imóvel mesmo sem alerta (pedido de 03/11). O que
  // o pacote de alertas já trouxe fica de lá, porque diz quantos alertas tem.
  const jaAchados = new Set(achados.filter((a) => a.resultado.tipo === 'imovel').map((a) => a.resultado.id));
  for (const f of fontes.car?.features ?? []) {
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const cod = typeof p.cod_imovel === 'string' ? p.cod_imovel : '';
    if (!cod || jaAchados.has(cod)) continue;
    const rotulo = normalizar(cod);
    const relevancia: Relevancia | null =
      rotulo === t ? 0 : rotulo.startsWith(t) ? 1 : rotulo.includes(t) ? 2 : null;
    if (relevancia === null) continue;
    const partes = [SITUACAO_CAR.find((s) => s.chave === p.situacao)?.rotulo ?? 'CAR'];
    if (typeof p.area_ha === 'number') partes.push(`${p.area_ha.toLocaleString('pt-BR')} ha`);
    achados.push({
      relevancia,
      resultado: { tipo: 'imovel', id: cod, titulo: cod, sub: partes.join(' · '), geometry: f.geometry },
    });
  }

  for (const f of fontes.embargos?.features ?? []) {
    const p = f.properties;
    const rotulo = normalizar(p.rotulo);
    const car = normalizar(p.cod_car);
    const relevancia: Relevancia | null =
      rotulo === t || car === t
        ? 0
        : rotulo.startsWith(t) || car.startsWith(t)
          ? 1
          : rotulo.includes(t) || car.includes(t)
            ? 2
            : null;
    if (relevancia === null) continue;
    const partes = [p.fonte ?? 'sem fonte', dataCurta(p.data)];
    if (p.cod_car && p.cod_car !== p.rotulo) partes.push(p.cod_car);
    achados.push({
      relevancia,
      resultado: {
        tipo: 'embargo',
        id: p.rotulo,
        titulo: p.rotulo,
        sub: partes.join(' · '),
        geometry: f.geometry,
      },
    });
  }

  for (const o of fontes.ocorrencias ?? []) {
    const alertaId = o.alerta_id != null ? String(o.alerta_id) : '';
    let relevancia: Relevancia | null = alertaId ? relevanciaDeId(alertaId, t) : null;
    if (relevancia === null) {
      const texto = normalizar([o.titulo, o.car].filter(Boolean).join(' '));
      if (texto.includes(t)) relevancia = 2;
    }
    if (relevancia === null) continue;
    const partes: string[] = [];
    if (o.car) partes.push(o.car);
    if (o.alerta_id != null) partes.push(`alerta ${o.alerta_id}`);
    achados.push({
      relevancia,
      resultado: {
        tipo: 'ocorrencia',
        id: o.id,
        titulo: o.titulo,
        sub: partes.length ? partes.join(' · ') : o.status === 'concluida' ? 'concluída' : 'aberta',
        alertaId: o.alerta_id ?? undefined,
      },
    });
  }

  achados.sort(
    (a, b) =>
      ORDEM[a.resultado.tipo] - ORDEM[b.resultado.tipo] || a.relevancia - b.relevancia
  );
  return achados.slice(0, LIMITE_RESULTADOS).map((a) => a.resultado);
}
