#!/usr/bin/env python3
"""Gera src/componentes/simbolos.ts a partir do TTF do Material Symbols Outlined.

Por que existe: o canvas do Claude Design desenha os ícones com Material Symbols
Outlined, e o aplicativo precisa da MESMA fonte para o traço bater. A fonte
resolve nome por ligadura no navegador, mas no React Native isso depende da
versão do Android; quando falha, a tela mostra "photo_camera" escrito por
extenso, sem erro no console. Por isso renderizamos por codepoint.

O mapa nome -> codepoint sai do próprio arquivo da fonte (tabelas `cmap` e
`post`), e não de uma lista copiada da internet, que envelhece em silêncio
quando o Google renomeia um ícone.

Uso:
    python3 scripts/codepoints-material-symbols.py

Para acrescentar um ícone novo, ponha o nome em USADOS e rode de novo.
Sem dependência externa de propósito: o parser de TTF cabe em 60 linhas e não
justifica prender o build a um fonttools.
"""

import struct
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
FONTE = (
    RAIZ
    / "node_modules/@expo-google-fonts/material-symbols-outlined"
    / "400Regular/MaterialSymbolsOutlined_400Regular.ttf"
)
SAIDA = RAIZ / "src/componentes/simbolos.ts"

USADOS = """
add archive arrow_back arrow_forward badge check check_circle chevron_right close cloud_done cloud_off
cloud_sync crop_free delete delete_forever description done download eco edit_note error explore
flag flash_auto flash_off flash_on folder forest info layers list_alt local_fire_department location_city
lock logout map menu mic mic_off more_vert my_location nature pause pending_actions photo_camera
photo_library place play_arrow refresh visibility visibility_off route satellite_alt save schedule sd_card search settings
stop storage sync system_update_alt text_fields unarchive tag tune verified_user warning zoom_in zoom_out
share folder_zip attach_file expand_more block gavel menu_book open_in_new
carpenter landslide holiday_village home_pin
group content_copy person_remove
""".split()

# O nome do canvas nem sempre é o nome do glifo nesta build estática da fonte.
# À esquerda o que o canvas escreve, à direita o glifo equivalente.
APELIDOS = {
    "location_on": "place",
    "report_problem": "warning",
    "system_update": "system_update_alt",
}


def tabelas(dados: bytes) -> dict[str, tuple[int, int]]:
    total = struct.unpack(">H", dados[4:6])[0]
    encontradas = {}
    for i in range(total):
        base = 12 + i * 16
        tag = dados[base : base + 4].decode("latin1")
        encontradas[tag] = struct.unpack(">II", dados[base + 8 : base + 16])
    return encontradas


def codepoint_por_glifo(dados: bytes, inicio: int) -> dict[int, int]:
    """cmap: codepoint -> id do glifo. Aceita formato 12 e, se faltar, o 4."""
    total = struct.unpack(">H", dados[inicio + 2 : inicio + 4])[0]
    escolhida = None
    for i in range(total):
        _, _, deslocamento = struct.unpack(">HHI", dados[inicio + 4 + i * 8 : inicio + 12 + i * 8])
        base = inicio + deslocamento
        formato = struct.unpack(">H", dados[base : base + 2])[0]
        if formato == 12:
            escolhida = (base, 12)
            break
        if formato == 4 and escolhida is None:
            escolhida = (base, 4)
    base, formato = escolhida
    mapa: dict[int, int] = {}
    if formato == 12:
        grupos = struct.unpack(">I", dados[base + 12 : base + 16])[0]
        for i in range(grupos):
            ini, fim, glifo = struct.unpack(">III", dados[base + 16 + i * 12 : base + 28 + i * 12])
            for c in range(ini, fim + 1):
                mapa[c] = glifo + (c - ini)
        return mapa
    segmentos = struct.unpack(">H", dados[base + 6 : base + 8])[0] // 2
    largura = segmentos * 2
    fins = struct.unpack(f">{segmentos}H", dados[base + 14 : base + 14 + largura])
    base_ini = base + 16 + largura
    inicios = struct.unpack(f">{segmentos}H", dados[base_ini : base_ini + largura])
    base_delta = base_ini + largura
    deltas = struct.unpack(f">{segmentos}h", dados[base_delta : base_delta + largura])
    base_faixa = base_delta + largura
    faixas = struct.unpack(f">{segmentos}H", dados[base_faixa : base_faixa + largura])
    for i in range(segmentos):
        for c in range(inicios[i], min(fins[i], 0xFFFF) + 1):
            if faixas[i] == 0:
                glifo = (c + deltas[i]) & 0xFFFF
            else:
                pos = base_faixa + i * 2 + faixas[i] + (c - inicios[i]) * 2
                glifo = struct.unpack(">H", dados[pos : pos + 2])[0]
                if glifo:
                    glifo = (glifo + deltas[i]) & 0xFFFF
            if glifo:
                mapa[c] = glifo
    return mapa


def nome_por_glifo(dados: bytes, inicio: int, tamanho: int) -> dict[int, str]:
    """post 2.0: id do glifo -> nome. Os 258 primeiros índices são o set do Mac."""
    if struct.unpack(">I", dados[inicio : inicio + 4])[0] != 0x00020000:
        raise SystemExit("post não é 2.0: a fonte mudou de formato, revisar este script")
    total = struct.unpack(">H", dados[inicio + 32 : inicio + 34])[0]
    indices = struct.unpack(f">{total}H", dados[inicio + 34 : inicio + 34 + total * 2])
    pos = inicio + 34 + total * 2
    fim = inicio + tamanho
    nomes = []
    while pos < fim:
        tamanho_nome = dados[pos]
        nomes.append(dados[pos + 1 : pos + 1 + tamanho_nome].decode("latin1"))
        pos += 1 + tamanho_nome
    return {
        glifo: nomes[indice - 258]
        for glifo, indice in enumerate(indices)
        if indice >= 258 and (indice - 258) < len(nomes)
    }


def main() -> None:
    dados = FONTE.read_bytes()
    tab = tabelas(dados)
    por_codepoint = codepoint_por_glifo(dados, tab["cmap"][0])
    por_glifo = nome_por_glifo(dados, *tab["post"])

    mapa: dict[str, int] = {}
    for codepoint, glifo in por_codepoint.items():
        nome = por_glifo.get(glifo)
        if nome:
            mapa.setdefault(nome, codepoint)

    resolvidos: dict[str, int] = {}
    for nome in USADOS:
        if nome not in mapa:
            raise SystemExit(f"{nome} não existe nesta fonte; procure o apelido certo")
        resolvidos[nome] = mapa[nome]
    for apelido, real in APELIDOS.items():
        if real not in mapa:
            raise SystemExit(f"apelido {apelido} aponta para {real}, que não existe na fonte")
        resolvidos[apelido] = mapa[real]

    linhas = "\n".join(f"  {n}: '\\u{c:04x}'," for n, c in sorted(resolvidos.items()))
    SAIDA.write_text(
        "// GERADO por scripts/codepoints-material-symbols.py. Não editar à mão.\n"
        "//\n"
        "// Codepoints do Material Symbols Outlined, a MESMA fonte que o canvas do\n"
        "// Claude Design usa. Saem do próprio arquivo da fonte (tabelas cmap e post),\n"
        "// e não de lista copiada da internet, que envelhece em silêncio.\n"
        "//\n"
        "// Renderizamos por codepoint, e não pela ligadura que a fonte também oferece:\n"
        "// no React Native a ligadura depende da versão do Android, e quando falha a\n"
        "// tela mostra \"photo_camera\" escrito por extenso, em campo, sem erro nenhum\n"
        "// no console.\n\n"
        "export const SIMBOLOS = {\n" + linhas + "\n} as const;\n\n"
        "export type NomeSimbolo = keyof typeof SIMBOLOS;\n"
    )
    print(f"{SAIDA.relative_to(RAIZ)}: {len(resolvidos)} ícones")


if __name__ == "__main__":
    main()
