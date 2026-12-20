#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = ["requests", "numpy", "pillow"]
# ///
"""Sobe ao bucket `evidencias` LOCAL os arquivos que a semente de alertas promete.

A semente (semente-local-alertas.sql) cria registros de foto, documento e
áudio com `caminho_armazenamento` apontando para objetos que não existiam: a
lista de Ocorrências e a ficha mostravam quadrados vazios. Este script gera um
arquivo de verdade para cada registro com caminho e sem objeto no bucket:

  foto       JPEG 1200x900, cena de campo desenhada (céu, linha de mata, chão
             conforme o tipo de dano da ocorrência), carimbo "foto de teste"
             com data, hora e coordenada do registro no canto
  documento  JPEG de uma página de papel fotografada sobre a mesa, com o tipo
             e o número do documento e a marca "documento fictício"
  áudio      o formato que a extensão pede (.m4a/AAC pelo ffmpeg; .wav em
             Python puro), 3 a 5 s de ruído suave

Tudo é desenhado aqui (Pillow + numpy): nenhuma imagem de terceiros.

Hash e tamanho no banco LOCAL: a web mostra o SHA-256 na ficha ("hash e
precisão") e o escreve no manifesto.csv do ZIP, cujo leia-me diz que conferir
o arquivo contra ele prova que não houve alteração. Registro com arquivo e
hash nulo, ou com hash que não bate, deixaria essa conferência vazia ou falsa.
Por isso, SÓ nos registros da semente (id 'dddddddd-...'), `hash_sha256` e
`tamanho_bytes` passam a ser os do arquivo que está no bucket. Registro de
fora da semente nunca é alterado no banco.

Idempotente. Objeto que já está no bucket é pulado, com uma exceção: arquivo
gerado por este script carrega uma marca com o `capturado_em` do registro, e
como a semente SQL reposiciona as datas a cada rodada, um carimbo que ficou
velho é refeito (mesma cena, carimbo novo). `--refazer` regera todos os
arquivos da semente.

Só fala com o Supabase LOCAL: banco em 127.0.0.1:54322 e API em
http://127.0.0.1:54321. A chave service_role sai de `supabase status` (é a
chave padrão do stack local). Qualquer outro host faz o script parar.

  python3 supabase/semear-local-arquivos.py            # completa o que falta
  python3 supabase/semear-local-arquivos.py --refazer  # regera os da semente
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import os
import random
import shutil
import struct
import subprocess
import sys
import tempfile
import urllib.parse
import wave
from pathlib import Path

try:
    import requests
except ImportError:
    sys.exit('Falta dependência Python (requests). Instale requests, numpy e pillow, ou rode com `uv run`.')

RAIZ = Path(__file__).resolve().parent.parent
BUCKET = 'evidencias'
HOSTS_LOCAIS = {'127.0.0.1', 'localhost', '::1'}
PREFIXO_SEMENTE = 'dddddddd-'
MARCA = 'sumauma-semente-local v1'

try:
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
except ImportError as erro:  # sem Pillow/numpy não há como desenhar
    sys.exit(f'Falta dependência Python ({erro.name}). Este script desenha com Pillow e numpy; rode com `uv run` ou instale requests, numpy e pillow.')


# ------------------------------------------------------------------ guardas

def host_local(url_ou_host: str) -> bool:
    host = urllib.parse.urlparse(url_ou_host).hostname if '://' in url_ou_host else url_ou_host
    return host in HOSTS_LOCAIS


def recusar(msg: str) -> None:
    sys.exit(f'Recusado: {msg}. Este script só roda contra o Supabase local.')


DB_HOST = os.environ.get('SEMENTE_HOST', '127.0.0.1')
DB_PORTA = os.environ.get('SEMENTE_PORTA', '54322')
if not host_local(DB_HOST):
    recusar(f"host do banco '{DB_HOST}' não é local")
if DB_PORTA != '54322':
    recusar(f"porta '{DB_PORTA}' não é a do Supabase local (54322)")


def psql(sql: str) -> str:
    """Roda SQL no banco local. Variáveis do libpq que redirecionariam a conexão ficam de fora."""
    env = {k: v for k, v in os.environ.items()
           if k not in {'PGHOST', 'PGHOSTADDR', 'PGPORT', 'PGSERVICE', 'PGSERVICEFILE', 'DATABASE_URL'}}
    env['PGPASSWORD'] = 'postgres'
    if not shutil.which('psql'):
        sys.exit('Falta o psql (cliente do PostgreSQL) na máquina.')
    r = subprocess.run(
        ['psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', DB_HOST, '-p', DB_PORTA,
         '-U', 'postgres', '-d', 'postgres'],
        input=sql, capture_output=True, text=True, env=env)
    if r.returncode != 0:
        sys.exit(f'psql falhou:\n{r.stderr}')
    return r.stdout


def credenciais() -> tuple[str, str]:
    """URL da API e chave service_role do stack local, lidas do `supabase status`."""
    url = os.environ.get('SEMENTE_API_URL')
    chave = os.environ.get('SEMENTE_SERVICE_ROLE')
    if not (url and chave):
        cmd = ['supabase', 'status', '-o', 'env']
        if not shutil.which('supabase'):
            cmd = ['npx', '--no-install', 'supabase', 'status', '-o', 'env']
        r = subprocess.run(cmd, cwd=RAIZ, capture_output=True, text=True)
        valores = {}
        for linha in r.stdout.splitlines():
            if '=' in linha:
                k, _, v = linha.partition('=')
                valores[k.strip()] = v.strip().strip('"')
        url = url or valores.get('API_URL')
        chave = chave or valores.get('SERVICE_ROLE_KEY')
    if not (url and chave):
        sys.exit('Não consegui ler API_URL e SERVICE_ROLE_KEY do `supabase status`. O stack local está de pé?')
    if not host_local(url) or urllib.parse.urlparse(url).port != 54321:
        recusar(f"API '{url}' não é a do Supabase local (127.0.0.1:54321)")
    return url.rstrip('/'), chave


# ------------------------------------------------------------------ utilidades

def dms(valor: float, positivo: str, negativo: str) -> str:
    """Grau, minuto e segundo com hemisfério em letra, como o app escreve."""
    hemi = positivo if valor >= 0 else negativo
    v = abs(valor)
    g = int(v)
    m = int((v - g) * 60)
    s = round(((v - g) * 60 - m) * 60)
    if s == 60:
        m, s = m + 1, 0
    if m == 60:
        g, m = g + 1, 0
    return f"{g}°{m:02d}'{s:02d}\"{hemi}"


def fonte(nome: str, tamanho: int) -> ImageFont.FreeTypeFont:
    for caminho in (f'/usr/share/fonts/truetype/dejavu/{nome}.ttf',
                    f'/usr/share/fonts/truetype/liberation/{nome}.ttf'):
        if os.path.exists(caminho):
            return ImageFont.truetype(caminho, tamanho)
    return ImageFont.load_default(tamanho)


def ruido_suave(rng: np.random.Generator, w: int, h: int, escala: int) -> np.ndarray:
    """Ruído de baixa frequência em [0, 1]: grade pequena aleatória ampliada com interpolação."""
    pequeno = rng.random((max(2, h // escala), max(2, w // escala))).astype(np.float32)
    img = Image.fromarray((pequeno * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
    if escala >= 8:  # sem o desfoque a grade ampliada aparece em blocos
        img = img.filter(ImageFilter.GaussianBlur(escala / 2.5))
    arr = np.asarray(img, dtype=np.float32)
    lo, hi = arr.min(), arr.max()
    return (arr - lo) / ((hi - lo) or 1)


def misturar(base: np.ndarray, cor, alfa: np.ndarray) -> np.ndarray:
    a = alfa[..., None]
    return base * (1 - a) + np.asarray(cor, dtype=np.float32) * a


# ------------------------------------------------------------------ foto de campo

W, H = 1200, 900

CHAO = {  # cor base do chão por tipo de dano
    'desmatamento': (150, 92, 58),
    'queimada': (58, 52, 48),
    'exploracao_madeireira': (128, 96, 66),
    'mineracao': (176, 128, 74),
    'ocupacao_irregular': (150, 150, 82),
    'outro': (138, 128, 80),
}


def desenhar_linha_de_mata(img: Image.Image, rng: random.Random, horizonte: int, tom: float) -> None:
    """Copas em três planos, cada copa feita de tufos de folhagem com luz no alto.

    O plano de trás é mais claro e azulado (perspectiva atmosférica).
    """
    d = ImageDraw.Draw(img)
    planos = [(0.55, 30, 70), (0.3, 40, 95), (0.0, 52, 120)]
    for nevoa, r_min, alt in planos:
        topo_base = horizonte - rng.randint(int(alt * 0.6), alt)
        x = -40
        while x < W + 40:
            r = rng.randint(r_min, int(r_min * 1.9))
            emergente = rng.random() < 0.08
            cy = topo_base + rng.randint(-14, 14) - (rng.randint(30, 70) if emergente else 0)
            g = (58 + rng.randint(-16, 20)) * tom
            verde = (28 + 18 * rng.random(), g, 26 + 16 * rng.random())

            def cor(luz: float) -> tuple:
                c = [v * luz for v in verde]
                return tuple(int(a * (1 - nevoa) + b * nevoa) for a, b in zip(c, (170, 185, 190)))

            if emergente:
                d.line([(x, cy), (x + rng.randint(-6, 6), horizonte)], fill=cor(0.55), width=6)
            d.rectangle([x - r, cy + r * 0.3, x + r, horizonte + 8], fill=cor(0.6))
            for _ in range(int(14 + r / 3)):  # tufos: os de cima recebem mais luz
                ang = rng.uniform(math.pi, 2 * math.pi) if rng.random() < 0.7 else rng.uniform(0, math.pi)
                dist = rng.uniform(0, r * 1.05)
                tx, ty = x + math.cos(ang) * dist * 1.3, cy + math.sin(ang) * dist * 0.8
                tr = rng.uniform(r * 0.18, r * 0.42)
                luz = 0.75 + 0.55 * max(0.0, (cy - ty) / r + 0.3) + rng.uniform(-0.1, 0.1)
                d.ellipse([tx - tr, ty - tr * 0.8, tx + tr, ty + tr * 0.8], fill=cor(min(luz, 1.5)))
            x += int(r * rng.uniform(0.9, 1.6))


def foto_de_campo(registro: dict) -> Image.Image:
    semente = int(hashlib.sha256(registro['id'].encode()).hexdigest()[:12], 16)
    rng = random.Random(semente)
    nrng = np.random.default_rng(semente)
    tipo = registro.get('tipo_dano') or 'outro'
    if tipo not in CHAO:
        tipo = 'outro'

    horizonte = int(H * rng.uniform(0.30, 0.50))
    yy = np.linspace(0, 1, H, dtype=np.float32)[:, None] * np.ones((1, W), np.float32)

    # céu: gradiente com nuvens; na queimada, céu leitoso de fumaça
    if tipo == 'queimada':
        topo, baixo = (150, 150, 148), (205, 196, 182)
    else:
        azul = rng.uniform(0.0, 1.0)
        topo = (int(95 + 50 * azul), int(145 + 30 * azul), int(200 + 25 * azul))
        baixo = (int(205 + 20 * azul), int(220 + 10 * azul), 232)
    t = np.clip(yy / max(horizonte, 1), 0, 1)
    ceu = np.stack([topo[i] * (1 - t) + baixo[i] * t for i in range(3)], axis=-1)
    nuvem = ruido_suave(nrng, W, H, 90) * 0.6 + ruido_suave(nrng, W, H, 30) * 0.4
    ceu = misturar(ceu, (245, 245, 243), np.clip((nuvem - 0.5) * 2.2, 0, 0.85) * rng.uniform(0.4, 1.0))

    # chão: cor do tipo de dano, textura mais grossa perto da câmera
    base = np.array(CHAO[tipo], dtype=np.float32) * rng.uniform(0.85, 1.1)
    perto = np.clip((yy - horizonte / H) / (1 - horizonte / H), 0, 1)
    textura = ruido_suave(nrng, W, H, 6) * 0.5 + ruido_suave(nrng, W, H, 40) * 0.5
    chao = base[None, None, :] * (0.72 + 0.5 * textura[..., None]) * (0.85 + 0.3 * perto[..., None])
    if tipo in ('ocupacao_irregular', 'outro'):
        capim = ruido_suave(nrng, W, H, 3)
        chao = misturar(chao, (120, 140, 60), np.clip(capim - 0.35, 0, 1) * 0.8)

    arr = np.where((yy * H < horizonte)[..., None], ceu, chao)
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))

    desenhar_linha_de_mata(img, rng, horizonte, tom=0.75 if tipo == 'queimada' else 1.0)
    d = ImageDraw.Draw(img, 'RGBA')

    # elementos do primeiro plano
    if tipo in ('desmatamento', 'exploracao_madeireira', 'ocupacao_irregular') and rng.random() < 0.6:
        fuga = rng.randint(int(W * 0.3), int(W * 0.7))  # sulcos de esteira convergindo ao horizonte
        base_x = rng.randint(int(W * 0.2), int(W * 0.8))
        for desloc in (-170, -110, 110, 170):
            d.line([(fuga + desloc * 0.08, horizonte + 6), (base_x + desloc, H)], fill=(0, 0, 0, 45), width=18)
    for _ in range(rng.randint(0, 5)):  # rebrota esparsa
        y = rng.randint(horizonte + 15, H - 20)
        esc = 0.3 + (y - horizonte) / (H - horizonte)
        x = rng.randint(0, W)
        for _ in range(8):
            dx, dy, rr = rng.uniform(-30, 30) * esc, rng.uniform(-14, 4) * esc, rng.uniform(6, 14) * esc
            d.ellipse([x + dx - rr, y + dy - rr, x + dx + rr, y + dy + rr],
                      fill=(rng.randint(60, 95), rng.randint(95, 130), rng.randint(40, 60), 210))
    if tipo in ('desmatamento', 'exploracao_madeireira', 'queimada'):
        for _ in range(rng.randint(5, 14)):  # galhos e troncos caídos
            y = rng.randint(horizonte + 20, H - 10)
            esc = 0.3 + 0.9 * (y - horizonte) / (H - horizonte)
            x = rng.randint(-50, W)
            comp = int(rng.randint(80, 260) * esc)
            ang = rng.uniform(-0.5, 0.5)
            cor = (40, 34, 30) if tipo == 'queimada' else (rng.randint(70, 110), rng.randint(50, 70), 40)
            d.line([(x, y), (x + comp * math.cos(ang), y + comp * math.sin(ang))], fill=cor, width=max(3, int(16 * esc)))
        for _ in range(rng.randint(2, 6)):  # tocos
            y = rng.randint(horizonte + 30, H - 40)
            esc = 0.3 + (y - horizonte) / (H - horizonte)
            x = rng.randint(20, W - 20)
            lw, lh = int(18 * esc), int(30 * esc)
            d.rectangle([x - lw, y - lh, x + lw, y], fill=(60, 45, 35) if tipo != 'queimada' else (25, 22, 20))
            d.ellipse([x - lw, y - lh - lw // 2, x + lw, y - lh + lw // 2], fill=(190, 150, 100) if tipo != 'queimada' else (45, 40, 36))
    if tipo == 'exploracao_madeireira':  # pilha de toras vista de topo
        cx, cy = rng.randint(250, W - 250), rng.randint(int(H * 0.68), int(H * 0.82))
        r = rng.randint(26, 38)
        for fila in range(rng.randint(3, 4)):
            for i in range(rng.randint(5, 8) - fila):
                x = cx + (i - 3) * r * 2 + fila * r
                y = cy - fila * int(r * 1.7)
                d.ellipse([x - r, y - r, x + r, y + r], fill=(196, 152, 98), outline=(90, 60, 35), width=4)
                d.ellipse([x - r // 2, y - r // 2, x + r // 2, y + r // 2], outline=(150, 110, 70), width=2)
    if tipo == 'queimada':  # troncos em pé carbonizados e fumaça
        for _ in range(rng.randint(3, 8)):
            x = rng.randint(0, W)
            topo_t = horizonte - rng.randint(60, 220)
            d.line([(x, topo_t), (x + rng.randint(-8, 8), horizonte + rng.randint(40, 200))], fill=(20, 18, 17), width=rng.randint(5, 12))
        fumaca = Image.new('L', (W, H), 0)
        fd = ImageDraw.Draw(fumaca)
        for _ in range(rng.randint(2, 4)):
            x = rng.randint(100, W - 100)
            y = horizonte + rng.randint(-10, 60)
            for k in range(12):
                rr = 30 + k * 18
                fd.ellipse([x - rr + k * rng.randint(4, 14), y - k * 45 - rr, x + rr + k * rng.randint(4, 14), y - k * 45 + rr], fill=int(150 - k * 9))
        fumaca = fumaca.filter(ImageFilter.GaussianBlur(28))
        img = Image.composite(Image.new('RGB', (W, H), (215, 210, 202)), img, fumaca)
        d = ImageDraw.Draw(img, 'RGBA')
    if tipo == 'mineracao':  # cava com água barrenta e monte de rejeito
        cx, cy = rng.randint(300, W - 300), rng.randint(int(H * 0.62), int(H * 0.78))
        rx, ry = rng.randint(220, 380), rng.randint(50, 90)
        d.ellipse([cx - rx - 25, cy - ry - 12, cx + rx + 25, cy + ry + 12], fill=(120, 84, 50))
        d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(176, 140, 88))
        for _ in range(2):
            mx = rng.randint(0, W)
            d.polygon([(mx - 200, horizonte + 70), (mx, horizonte + rng.randint(-10, 30)), (mx + 220, horizonte + 70)], fill=(190, 160, 115))
    if tipo in ('ocupacao_irregular', 'outro'):  # cerca de arame
        y0 = horizonte + rng.randint(40, 120)
        for i in range(-1, 9):
            x = i * 150 + rng.randint(-15, 15)
            y = y0 + i * rng.randint(4, 12)
            h = 60 + i * 6
            d.line([(x, y - h), (x, y)], fill=(85, 66, 48), width=6)
        for k in range(3):
            d.line([(0, y0 - 50 + k * 18), (W, y0 + 40 - 50 + k * 18)], fill=(70, 70, 70, 160), width=1)

    # aspecto de câmera: leve inclinação, desfoque, vinheta e grão
    giro = rng.uniform(-2.0, 2.0)
    img = img.rotate(giro, resample=Image.BICUBIC, expand=False).crop((30, 25, W - 30, H - 25)).resize((W, H), Image.BICUBIC)
    img = img.filter(ImageFilter.GaussianBlur(0.7))
    arr = np.asarray(img, dtype=np.float32)
    xs = np.linspace(-1, 1, W)[None, :]
    ys = np.linspace(-1, 1, H)[:, None]
    vinheta = 1 - 0.28 * np.clip(xs ** 2 + ys ** 2 - 0.3, 0, None)
    calor = np.array([1.0 + rng.uniform(-0.03, 0.06), 1.0, 1.0 + rng.uniform(-0.06, 0.03)])
    arr = arr * vinheta[..., None] * calor + nrng.normal(0, 5, arr.shape)
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))

    carimbar_foto(img, registro)
    return img


def carimbar_foto(img: Image.Image, registro: dict) -> None:
    """Carimbo discreto de câmera de campo, no canto inferior direito."""
    linhas = ['FOTO DE TESTE', registro['capturado_belem'] + ' (Belém)']
    if registro.get('lat') is not None:
        linhas.append(f"{dms(registro['lat'], 'N', 'S')} {dms(registro['lon'], 'L', 'O')}")
    f = fonte('DejaVuSansMono', 19)
    d = ImageDraw.Draw(img, 'RGBA')
    larg = max(d.textlength(l, font=f) for l in linhas)
    alt = 25 * len(linhas)
    x1, y1 = W - 22, H - 20
    x0, y0 = x1 - larg - 24, y1 - alt - 14
    d.rounded_rectangle([x0, y0, x1, y1], radius=8, fill=(0, 0, 0, 110))
    for i, l in enumerate(linhas):
        cor = (255, 214, 120, 235) if i == 0 else (255, 255, 255, 225)
        d.text((x0 + 12, y0 + 8 + i * 25), l, font=f, fill=cor)


# ------------------------------------------------------------------ documento

ROTULO_DOCUMENTO = {
    'auto_infracao': 'AUTO DE INFRAÇÃO',
    'notificacao': 'NOTIFICAÇÃO',
    'termo_embargo': 'TERMO DE EMBARGO',
    'termo_apreensao': 'TERMO DE APREENSÃO',
    'outro': 'DOCUMENTO',
}


def pagina_de_documento(registro: dict) -> Image.Image:
    semente = int(hashlib.sha256(registro['id'].encode()).hexdigest()[:12], 16)
    rng = random.Random(semente)
    nrng = np.random.default_rng(semente)
    PW, PH = 900, 1200

    papel = np.array([246, 239, 222], dtype=np.float32) * (0.97 + 0.04 * ruido_suave(nrng, PW, PH, 60)[..., None])
    pag = Image.fromarray(np.clip(papel + nrng.normal(0, 2.5, papel.shape), 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(pag, 'RGBA')
    tinta = (34, 38, 52)
    margem = 70

    d.rectangle([margem - 20, 50, PW - margem + 20, 180], outline=tinta, width=2)
    d.ellipse([margem, 70, margem + 90, 160], outline=tinta, width=2)
    d.text((margem + 45, 115), 'BRASÃO', font=fonte('DejaVuSans', 12), fill=tinta, anchor='mm')
    d.text((margem + 115, 80), 'SECRETARIA MUNICIPAL DE MEIO AMBIENTE', font=fonte('DejaVuSans-Bold', 22), fill=tinta)
    d.text((margem + 115, 112), 'órgão fictício para teste do Sumaúma', font=fonte('DejaVuSans', 17), fill=tinta)
    d.text((margem + 115, 140), 'Fiscalização ambiental', font=fonte('DejaVuSans', 17), fill=tinta)

    rotulo = ROTULO_DOCUMENTO.get(registro.get('tipo_documento') or 'outro', 'DOCUMENTO')
    numero = registro.get('numero_documento') or 's/n'
    d.text((PW / 2, 228), f'{rotulo} Nº {numero}', font=fonte('DejaVuSerif-Bold', 34), fill=tinta, anchor='mm')
    d.text((PW / 2, 266), f"página {registro.get('pagina') or 1}  ·  documento fictício",
           font=fonte('DejaVuSans', 17), fill=(120, 40, 30), anchor='mm')

    # campos com rótulo e linha, alguns "preenchidos à mão"
    f_rot = fonte('DejaVuSans', 15)
    rotulos = ['Autuado', 'CPF/CNPJ', 'Endereço', 'Imóvel / CAR', 'Coordenada', 'Data e hora']
    y = 310
    for r in rotulos:
        d.text((margem, y), r + ':', font=f_rot, fill=tinta)
        d.line([(margem + 130, y + 18), (PW - margem, y + 18)], fill=(80, 80, 90), width=1)
        if r == 'Data e hora':
            d.text((margem + 140, y - 2), registro['capturado_belem'], font=fonte('DejaVuSansMono', 17), fill=(30, 50, 120))
        elif r == 'Coordenada' and registro.get('lat') is not None:
            d.text((margem + 140, y - 2), f"{dms(registro['lat'], 'N', 'S')} {dms(registro['lon'], 'L', 'O')}",
                   font=fonte('DejaVuSansMono', 17), fill=(30, 50, 120))
        else:
            x = margem + 140
            for _ in range(rng.randint(2, 5)):  # rabisco de caneta no lugar do dado
                comp = rng.randint(40, 110)
                pts = [(x + i * 4, y + 6 + 5 * math.sin(i * rng.uniform(0.8, 1.6))) for i in range(comp // 4)]
                d.line(pts, fill=(30, 50, 120), width=2)
                x += comp + 14
        y += 44

    # corpo: linhas de texto simuladas
    d.text((margem, y + 10), 'DESCRIÇÃO DA INFRAÇÃO / OCORRÊNCIA', font=fonte('DejaVuSans-Bold', 16), fill=tinta)
    y += 48
    while y < PH - 260:
        fim = PW - margem - (rng.randint(0, 300) if rng.random() < 0.18 else rng.randint(0, 25))
        x = margem
        while x < fim - 20:
            pal = rng.randint(18, 80)
            d.rectangle([x, y + 1, min(x + pal, fim), y + 8], fill=(70, 72, 82, 105))
            x += pal + rng.randint(7, 11)
        y += 26 if rng.random() > 0.12 else 44

    # assinaturas
    for i, nome in enumerate(['Agente fiscal', 'Autuado / testemunha']):
        x0 = margem + i * (PW - 2 * margem) // 2 + 20
        x1 = x0 + 300
        yb = PH - 140
        pts = [(x0 + 20 + k * 6, yb - 20 + 14 * math.sin(k * rng.uniform(0.4, 0.9)) * math.cos(k * 0.21)) for k in range(40)]
        d.line(pts, fill=(30, 50, 120), width=2)
        d.line([(x0, yb), (x1, yb)], fill=tinta, width=1)
        d.text(((x0 + x1) / 2, yb + 18), nome, font=f_rot, fill=tinta, anchor='mm')

    # marca d'água
    marca = Image.new('L', (PH, PH), 0)  # quadrado: girar não corta o texto
    ImageDraw.Draw(marca).text((PH / 2, PH / 2), 'DOCUMENTO FICTÍCIO', font=fonte('DejaVuSans-Bold', 76), fill=55, anchor='mm')
    marca = marca.rotate(52, resample=Image.BICUBIC).crop(((PH - PW) // 2, 0, (PH - PW) // 2 + PW, PH))
    pag = Image.composite(Image.new('RGB', (PW, PH), (190, 60, 50)), pag, marca)

    # foto da página sobre a mesa: leve giro, sombra, luz desigual
    MW, MH = 1050, 1400
    mesa = np.array([96, 70, 50], dtype=np.float32) * (0.8 + 0.35 * ruido_suave(nrng, MW, MH, 8)[..., None]) \
        * (0.85 + 0.25 * ruido_suave(nrng, MW, MH, 200)[..., None])
    fundo = Image.fromarray(np.clip(mesa, 0, 255).astype(np.uint8))
    giro = rng.uniform(-3.5, 3.5)
    pag_rgba = pag.convert('RGBA').rotate(giro, resample=Image.BICUBIC, expand=True)
    ox = (MW - pag_rgba.width) // 2 + rng.randint(-20, 20)
    oy = (MH - pag_rgba.height) // 2 + rng.randint(-20, 20)
    sombra = Image.new('L', (MW, MH), 0)
    sombra.paste(pag_rgba.getchannel('A'), (ox + 14, oy + 18))
    sombra = sombra.filter(ImageFilter.GaussianBlur(16)).point(lambda v: int(v * 0.55))
    fundo = Image.composite(Image.new('RGB', (MW, MH), (20, 14, 10)), fundo, sombra)
    fundo.paste(pag_rgba, (ox, oy), pag_rgba)
    arr = np.asarray(fundo, dtype=np.float32)
    luz = 0.82 + 0.3 * np.linspace(rng.uniform(0, 1), rng.uniform(0, 1), MW)[None, :] * np.linspace(1, 0.7, MH)[:, None]
    arr = arr * luz[..., None] + nrng.normal(0, 3, arr.shape)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.5))


def jpeg(img: Image.Image, marca: str) -> bytes:
    buf = io.BytesIO()
    img.save(buf, 'JPEG', quality=84, optimize=True, comment=marca.encode())
    return buf.getvalue()


# ------------------------------------------------------------------ áudio

def ruido_pcm(registro: dict, taxa: int = 22050) -> tuple[bytes, int]:
    semente = int(hashlib.sha256(registro['id'].encode()).hexdigest()[:12], 16)
    rng = np.random.default_rng(semente)
    dur = 3.0 + (semente % 2000) / 1000.0  # 3 a 5 s
    n = int(taxa * dur)
    branco = rng.normal(0, 1, n)
    rosa = np.convolve(branco, np.ones(24) / 24, mode='same')  # passa-baixa simples: chiado de vento
    envelope = np.minimum(1, np.minimum(np.arange(n), n - np.arange(n)) / (0.3 * taxa))
    sinal = rosa / (np.abs(rosa).max() or 1) * 0.12 * envelope
    return (np.clip(sinal, -1, 1) * 32767).astype('<i2').tobytes(), taxa


def wav_bytes(pcm: bytes, taxa: int) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(taxa)
        w.writeframes(pcm)
    return buf.getvalue()


def audio(registro: dict, extensao: str, marca: str) -> bytes:
    pcm, taxa = ruido_pcm(registro)
    if extensao == 'wav':
        # WAV não tem campo de comentário simples: a marca vai num bloco LIST/INFO no fim
        corpo = wav_bytes(pcm, taxa)
        texto = marca.encode() + b'\x00'
        if len(texto) % 2:
            texto += b'\x00'
        info = b'INFO' + b'ICMT' + struct.pack('<I', len(texto)) + texto
        bloco = b'LIST' + struct.pack('<I', len(info)) + info
        corpo += bloco
        return corpo[:4] + struct.pack('<I', len(corpo) - 8) + corpo[8:]
    if not shutil.which('ffmpeg'):
        sys.exit(f'Áudio .{extensao} pede o ffmpeg, que não está instalado.')
    with tempfile.TemporaryDirectory() as tmp:
        entrada, saida = Path(tmp) / 'ruido.wav', Path(tmp) / f'saida.{extensao}'
        entrada.write_bytes(wav_bytes(pcm, taxa))
        codec = {'m4a': ['-c:a', 'aac', '-b:a', '64k'], 'aac': ['-c:a', 'aac', '-b:a', '64k'],
                 'mp3': ['-c:a', 'libmp3lame', '-b:a', '64k'], 'ogg': ['-c:a', 'libvorbis'],
                 'webm': ['-c:a', 'libopus'], 'opus': ['-c:a', 'libopus']}.get(extensao, [])
        r = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', str(entrada),
                            *codec, '-metadata', f'comment={marca}', str(saida)], capture_output=True, text=True)
        if r.returncode != 0:
            sys.exit(f'ffmpeg falhou para .{extensao}:\n{r.stderr}')
        return saida.read_bytes()


# ------------------------------------------------------------------ fluxo

def registros() -> list[dict]:
    sql = """
    select coalesce(json_agg(x order by x.caminho), '[]') from (
      select r.id::text as id, r.tipo, r.mime, r.caminho_armazenamento as caminho,
             r.hash_sha256 as hash, r.tamanho_bytes as tamanho,
             r.capturado_em::text as capturado_em,
             to_char(r.capturado_em at time zone 'America/Belem', 'DD/MM/YYYY HH24:MI:SS') as capturado_belem,
             extensions.st_y(r.geom) as lat, extensions.st_x(r.geom) as lon,
             r.tipo_documento::text as tipo_documento, r.numero_documento, r.pagina,
             (select c.tipo_dano::text from constatacao c where c.ocorrencia_id = r.ocorrencia_id
               order by c.criado_em_dispositivo limit 1) as tipo_dano,
             exists (select 1 from storage.objects o
                      where o.bucket_id = 'evidencias' and o.name = r.caminho_armazenamento) as no_bucket
      from registro r
      where r.caminho_armazenamento is not null
    ) x;
    """
    return json.loads(psql(sql))


def gerar(registro: dict, marca: str) -> bytes:
    extensao = registro['caminho'].rsplit('.', 1)[-1].lower()
    if registro['tipo'] == 'documento':
        return jpeg(pagina_de_documento(registro), marca)
    if registro['tipo'] == 'audio':
        return audio(registro, extensao, marca)
    return jpeg(foto_de_campo(registro), marca)


def mime_de(registro: dict) -> str:
    if registro.get('mime'):
        return registro['mime']
    ext = registro['caminho'].rsplit('.', 1)[-1].lower()
    return {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'm4a': 'audio/mp4',
            'wav': 'audio/wav', 'mp3': 'audio/mpeg'}.get(ext, 'application/octet-stream')


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    p.add_argument('--refazer', action='store_true', help='regera todos os arquivos da semente, mesmo os que já estão no bucket')
    args = p.parse_args()

    api, chave = credenciais()
    sessao = requests.Session()
    sessao.headers.update({'Authorization': f'Bearer {chave}', 'apikey': chave})

    def url_objeto(caminho: str) -> str:
        return f'{api}/storage/v1/object/{BUCKET}/{urllib.parse.quote(caminho)}'

    subidos: dict[str, int] = {}
    pulados = refeitos = 0
    atualizar: list[tuple[str, str, int]] = []
    todos = registros()

    for r in todos:
        da_semente = r['id'].startswith(PREFIXO_SEMENTE)
        marca = f"{MARCA} registro={r['id']} capturado_em={r['capturado_em']}"
        conteudo: bytes | None = None
        subir = not r['no_bucket']

        if r['no_bucket']:
            if not da_semente:
                pulados += 1  # arquivo de outra origem: não é deste script
                continue
            resp = sessao.get(url_objeto(r['caminho']), timeout=60)
            resp.raise_for_status()
            conteudo = resp.content
            gerado_aqui = MARCA.encode() in conteudo
            if gerado_aqui and (args.refazer or marca.encode() not in conteudo):
                subir = True  # carimbo velho (datas da semente mudaram) ou --refazer
                refeitos += 1
            else:
                pulados += 1

        if subir:
            conteudo = gerar(r, marca)
            resp = sessao.post(url_objeto(r['caminho']), data=conteudo,
                               headers={'Content-Type': mime_de(r), 'x-upsert': 'true', 'cache-control': '3600'},
                               timeout=60)
            if resp.status_code >= 300:
                sys.exit(f"Upload falhou ({resp.status_code}) em {r['caminho']}: {resp.text}")
            subidos[r['tipo']] = subidos.get(r['tipo'], 0) + 1

        if da_semente and conteudo is not None:
            sha = hashlib.sha256(conteudo).hexdigest()
            if r['hash'] != sha or r['tamanho'] != len(conteudo):
                atualizar.append((r['id'], sha, len(conteudo)))

    if atualizar:
        valores = ',\n'.join(f"('{i}'::uuid, '{h}', {t})" for i, h, t in atualizar)
        psql(f"""
        update registro r set hash_sha256 = v.h, tamanho_bytes = v.t
          from (values {valores}) v(id, h, t)
         where r.id = v.id and r.id::text like '{PREFIXO_SEMENTE}%';
        """)

    faltando = psql("""
      select count(*) from registro r
       where r.caminho_armazenamento is not null
         and not exists (select 1 from storage.objects o
                          where o.bucket_id = 'evidencias' and o.name = r.caminho_armazenamento);
    """).strip()

    print(f'Registros com caminho: {len(todos)}')
    print('Subidos agora: ' + (', '.join(f'{k} {v}' for k, v in sorted(subidos.items())) or 'nenhum'))
    if refeitos:
        print(f'  dos quais refeitos (carimbo velho ou --refazer): {refeitos}')
    print(f'Já estavam no bucket e ficaram como estavam: {pulados}')
    print(f'Hash e tamanho atualizados no banco local (só semente): {len(atualizar)}')
    print(f'Registros ainda sem arquivo no bucket: {faltando}')
    if faltando != '0':
        sys.exit(1)


if __name__ == '__main__':
    main()
