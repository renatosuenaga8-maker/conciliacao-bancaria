# Vídeo da demonstração, sem áudio, com legendas tiradas do roteiro narrado.
# As telas são prints da demonstração real (video-quadros.mjs). Os tempos de cada cena seguem o roteiro,
# então, quando a narração for gravada, basta ajustar CENAS aos tempos da gravação e rodar de novo.
import json, re, subprocess, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROTEIRO = '/mnt/project-files/portfolio-conciliacao/video/roteiro-narracao.md'
Q = '/home/user/video/quadros/'
SAIDA = sys.argv[1] if len(sys.argv) > 1 else '/mnt/project-files/portfolio-conciliacao/video'
G = '/home/user/navegador/node_modules/geist/dist/fonts/'
def sans(peso, tam):
    return ImageFont.truetype(G + 'geist-sans/Geist-' + {400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold'}[peso] + '.ttf', tam)
def mono(peso, tam):
    return ImageFont.truetype(G + 'geist-mono/GeistMono-' + {400: 'Regular', 500: 'Medium', 600: 'SemiBold'}[peso] + '.ttf', tam)
W, H, FPS = 1280, 720, 30
GRAF = (20, 21, 23); LAR = (255, 79, 0); BRANCO = (236, 236, 238); CINZA = (154, 158, 167)
mapa = json.load(open(Q + 'mapa.json'))

# ---------- legendas: o texto do roteiro, no ritmo da voz gravada ----------
# Cada cena do roteiro cai num trecho de fala da gravação (achados pelas pausas). Dentro do trecho, as frases
# dividem o tempo de fala na proporção do tamanho de cada uma.
CORTE = 2.6  # segundos de silêncio tirados do começo da gravação
FALA = [(4.58, 5.54), (7.52, 9.23), (9.73, 11.29), (12.17, 14.19), (17.16, 20.3), (20.84, 22.18), (22.58, 24.06), (25.99, 28.47), (29.03, 29.77),
        (30.2, 32.78), (33.43, 35.93), (37.87, 43.76), (45.56, 52.88), (54.07, 56.34), (56.72, 61.38), (62.92, 65.91), (66.53, 73.11), (74.56, 81.91),
        (84.27, 85.6), (86.12, 88.3), (89.65, 95.24), (96.13, 99.13)]
GRUPOS = [(4.58, 14.19), (17.16, 24.06), (25.99, 35.93), (37.87, 43.76), (45.56, 52.88), (54.07, 61.38), (62.92, 73.11), (74.56, 81.91), (84.27, 88.3), (89.65, 99.13)]
roteiro = [l for l in open(ROTEIRO, encoding='utf-8') if re.match(r'^\| \d+:\d\d a \d+:\d\d \|', l)]
TROCAS = [('noventa e nove vírgula nove por cento', '99,97%'), ('duzentos e cinquenta', '250'), ('quatrocentos e cinquenta reais', 'R$ 450')]
def legivel(t):
    for x, y in TROCAS: t = t.replace(x, y)
    return t
falas = []
for (g0, g1), l in zip(GRUPOS, roteiro):
    texto = [x.strip() for x in l.split('|')][4]
    frases = [f.strip() for f in re.split(r'(?<=[.?!])\s+', texto) if f.strip()]
    pedacos = [(max(a, g0), min(b, g1)) for a, b in FALA if b > g0 and a < g1]
    total = sum(b - a for a, b in pedacos)
    def real(x):
        acc = 0
        for a, b in pedacos:
            if acc + (b - a) >= x - 1e-9: return a + (x - acc)
            acc += b - a
        return pedacos[-1][1]
    pesos = [len(f) for f in frases]; acc = 0
    for f, w in zip(frases, pesos):
        i = real(acc * total / sum(pesos)); acc += w; j = real(acc * total / sum(pesos))
        # se a frase termina perto de uma pausa, fecha nela
        for a, b in pedacos:
            if abs(b - j) < 0.7: j = b
            if abs(a - i) < 0.7: i = a
        falas.append((i - CORTE, j - CORTE, legivel(f)))
FL = sans(500, 27)
def quebrar(frase, largura=1040):
    d = ImageDraw.Draw(Image.new('RGB', (1, 1))); palavras = frase.split(); linhas_ = []; atual = ''
    for p in palavras:
        teste = (atual + ' ' + p).strip()
        if d.textlength(teste, font=FL) <= largura: atual = teste
        else: linhas_.append(atual); atual = p
    if atual: linhas_.append(atual)
    return linhas_
blocos = []
for a, b, f in falas:
    ls = quebrar(f); partes = [ls[i:i + 2] for i in range(0, len(ls), 2)]
    pesos = [sum(len(x) for x in p) for p in partes]; t0 = a
    for p, w in zip(partes, pesos):
        d_ = (b - a) * w / sum(pesos); blocos.append((t0, t0 + d_ + 0.25, p)); t0 += d_
for x in blocos: print(f'{x[0]:6.2f} {x[1]:6.2f} {" / ".join(x[2])}')

def srt(segundos):
    ms = int(round(segundos * 1000)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f'{h:02}:{m:02}:{s:02},{ms:03}'
with open(SAIDA + '/conciliacao-demo-voz.srt', 'w', encoding='utf-8') as f:
    for i, (a, b, ls) in enumerate(blocos, 1): f.write(f'{i}\n{srt(a)} --> {srt(b)}\n' + '\n'.join(ls) + '\n\n')

def legenda(img, t):
    for a, b, ls in blocos:
        if a <= t < b:
            d = ImageDraw.Draw(img, 'RGBA'); alt = 40 * len(ls) + 22
            larg = max(d.textlength(x, font=FL) for x in ls) + 44; x0 = (W - larg) / 2; y0 = H - 40 - alt
            d.rounded_rectangle([x0, y0, x0 + larg, y0 + alt], 8, fill=(14, 15, 17, 225))
            for i, x in enumerate(ls):
                d.text(((W - d.textlength(x, font=FL)) / 2, y0 + 12 + 40 * i), x, font=FL, fill=BRANCO)
            return

# ---------- telas ----------
cache = {}
def tela(nome):
    if nome not in cache: cache[nome] = Image.open(mapa[nome]['arquivo']).convert('RGB')
    return cache[nome]
def ease(x): x = max(0.0, min(1.0, x)); return x * x * (3 - 2 * x)
def rolar(nome, y):
    # tela inteira rolada até y, com a faixa de abas por cima (ela é fixa na página)
    im = tela(nome); y = int(max(0, min(im.height - H, y)))
    quadro = im.crop((0, y, W, y + H)); quadro.paste(im.crop((0, 0, W, 60)), (0, 0)); return quadro
def zoom(im, f, cx=W / 2, cy=H / 2):
    if f <= 1.0001: return im.copy()
    w, h = W / f, H / f; x0 = max(0, min(W - w, cx - w / 2)); y0 = max(0, min(H - h, cy - h / 2))
    return im.crop((int(x0), int(y0), int(x0 + w), int(y0 + h))).resize((W, H), Image.LANCZOS)
def toque(img, caixa, p):
    # anel laranja em volta do botão, que aparece e some
    if p <= 0 or p >= 1: return
    x, y, w, h = caixa; a = int(255 * (1 - abs(2 * p - 1)))
    d = ImageDraw.Draw(img, 'RGBA'); m = 6 + 10 * p
    d.rounded_rectangle([x - m, y - m, x + w + m, y + h + m], 10, outline=(255, 79, 0, a), width=5)
def misturar(a, b, p): return Image.blend(a, b, ease(p))

def abertura(t, dur):
    im = Image.new('RGB', (W, H), GRAF); d = ImageDraw.Draw(im)
    for i in range(0, W, 16): d.line([(i, 0), (i, 12 if i % 80 else 22)], fill=(70, 74, 80))
    pos = W * 0.92 - (W * 0.92 - W / 2) * ease((t - 8.0) / 2.5)
    d.rectangle([pos - 2, 0, pos + 1, 36], fill=LAR)
    d.text((72, 150), 'Conciliação bancária com IA', font=sans(700, 64), fill=BRANCO)
    d.text((72, 240), 'O extrato e a planilha, lado a lado.', font=sans(400, 32), fill=BRANCO)
    d.text((72, 284), 'A diferença explicada no centavo.', font=sans(400, 32), fill=BRANCO)
    txt = 'diferença sem explicação: ' + ('R$ 543,26' if t < 9.6 else 'R$ 0,00')
    d.text((72, 380), txt, font=mono(500, 24), fill=LAR if t < 9.6 else (76, 201, 138))
    d.text((72, H - 140), 'Demonstração com dados fictícios.', font=sans(400, 20), fill=CINZA)
    return im
def excel(t, dur):
    base = rolar('h-painel', 0)
    if t < 1.6:
        toque(base, mapa['h-painel']['toque'], t / 1.6); return base
    p = ease((t - 1.6) / 0.6)
    over = Image.new('RGBA', (W, H), (0, 0, 0, int(140 * p))); base = Image.alpha_composite(base.convert('RGBA'), over).convert('RGB')
    d = ImageDraw.Draw(base); cx, cy, cw, ch = 300, 150 + int(30 * (1 - p)), 680, 360
    d.rounded_rectangle([cx, cy, cx + cw, cy + ch], 10, fill=(255, 255, 255))
    d.rectangle([cx, cy, cx + cw, cy + 54], fill=(16, 124, 65)); d.text((cx + 24, cy + 14), 'conciliacao-2026-12.xlsx', font=sans(600, 22), fill='white')
    abas = [('Resumo', 'saldos, diferença e a ponte do saldo'), ('Conciliados', '31 pares, com o jeito como casou'), ('Pendências', 'o motivo e o que fazer em cada item'), ('Extrato', 'cada lançamento e a conta que ele paga')]
    for i, (a, b) in enumerate(abas):
        y = cy + 78 + 66 * i
        d.rounded_rectangle([cx + 24, y, cx + 190, y + 44], 6, fill=(233, 245, 238)); d.text((cx + 40, y + 10), a, font=sans(600, 20), fill=(16, 124, 65))
        d.text((cx + 210, y + 11), b, font=sans(400, 20), fill=(40, 40, 44))
    return base
def encerramento(t, dur):
    im = Image.new('RGB', (W, H), GRAF); d = ImageDraw.Draw(im)
    for i in range(0, W, 16): d.line([(i, 0), (i, 12 if i % 80 else 22)], fill=(70, 74, 80))
    d.rectangle([W / 2 - 2, 0, W / 2 + 1, 36], fill=LAR)
    d.text((72, 130), '99,97%', font=sans(700, 120), fill=LAR)
    d.text((72, 270), 'das conciliações certas em 250 meses de teste', font=sans(500, 34), fill=BRANCO)
    d.text((72, 330), '31 de 31 com a IA real nos exemplos', font=sans(400, 28), fill=CINZA)
    d.text((72, 420), 'Adaptável ao seu banco, à sua planilha e ao seu sistema.', font=sans(500, 28), fill=BRANCO)
    return im

def c_pagina(t, dur): return zoom(tela('a-inicio'), 1 + 0.05 * t / dur, 640, 300)
def c_enviar(t, dur):
    if t < 3.0:
        im = tela('a-inicio').copy(); toque(im, mapa['a-inicio']['toque'], (t - 1.2) / 1.6); return im
    if t < 3.6: return misturar(tela('a-inicio'), tela('b-carregado'), (t - 3.0) / 0.6)
    return zoom(tela('b-carregado'), 1 + 0.04 * (t - 3.6) / (dur - 3.6), 960, 270)
def c_resultado(t, dur):
    if t < 2.4:
        im = tela('b-carregado').copy(); toque(im, mapa['b-carregado']['toque'], (t - 0.6) / 1.6); return im
    if t < 3.0: return misturar(tela('b-carregado'), tela('c-ia-pronta'), (t - 2.4) / 0.6)
    return zoom(tela('c-ia-pronta'), 1 + 0.12 * ease((t - 3.0) / 2.5), 330, 560)
def c_revisar(t, dur):
    if t < 6.4:
        im = tela('d-revisar').copy(); toque(im, mapa['d-revisar']['toque'], (t - 4.8) / 1.6); return im
    if t < 7.0: return misturar(tela('d-revisar'), tela('e-revisar-depois'), (t - 6.4) / 0.6)
    return tela('e-revisar-depois').copy()
def c_conciliados(t, dur): return rolar('f-conciliados', 1300 * ease((t - 1.0) / (dur - 2.0)))
def c_pendencias(t, dur):
    alt = tela('g-pendencias').height - H; return rolar('g-pendencias', alt * ease((t - 1.0) / (dur - 2.0)))
def c_painel(t, dur):
    alvo = mapa['h-painel']['ponteY'] - 80
    return rolar('h-painel', alvo * ease((t - 3.0) / 3.0))

# cada cena começa um pouco antes da fala que a apresenta (no meio da pausa anterior)
DUR = 102.23 - CORTE
inicios = [0] + [((GRUPOS[k - 1][1] + GRUPOS[k][0]) / 2) - CORTE for k in range(1, len(GRUPOS))] + [DUR]
FUNCS = [abertura, c_pagina, c_enviar, c_resultado, c_revisar, c_conciliados, c_pendencias, c_painel, excel, encerramento]
CENAS = [(inicios[k], inicios[k + 1], FUNCS[k]) for k in range(len(FUNCS))]
print([(round(a, 1), round(b, 1)) for a, b, _ in CENAS])
FADE = 0.4
total = CENAS[-1][1]
cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
       '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'medium', '-movflags', '+faststart', SAIDA + '/conciliacao-demo-voz-mudo.mp4']
ff = subprocess.Popen(cmd, stdin=subprocess.PIPE)
for n in range(int(total * FPS)):
    t = n / FPS
    for i, (a, b, f) in enumerate(CENAS):
        if a <= t < b:
            im = f(t - a, b - a)
            if i > 0 and t - a < FADE:  # passagem suave entre cenas
                pa, pb, pf = CENAS[i - 1]; im = Image.blend(pf(pb - pa - 0.001, pb - pa), im, (t - a) / FADE)
            break
    legenda(im, t)
    ff.stdin.write(im.tobytes())
ff.stdin.close(); ff.wait()
print('ok', len(blocos), 'legendas')
