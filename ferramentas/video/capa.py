# Capa do projeto: texto à esquerda, tela real da demonstração à direita (prints tirados num Chromium sem tela).
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import sys
G = '/home/user/navegador/node_modules/geist/dist/fonts/'
def sans(peso, tam):
    return ImageFont.truetype(G + 'geist-sans/Geist-' + {400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold'}[peso] + '.ttf', tam)
def mono(peso, tam):
    return ImageFont.truetype(G + 'geist-mono/GeistMono-' + {400: 'Regular', 500: 'Medium', 600: 'SemiBold'}[peso] + '.ttf', tam)
saida = sys.argv[1]
W, H = 1600, 900
GRAF = (20, 21, 23); GRAF2 = (31, 34, 38); ALU = (233, 234, 236); LAR = (255, 79, 0); CINZA = (154, 158, 167); BRANCO = (236, 236, 238)
img = Image.new('RGB', (W, H), GRAF); d = ImageDraw.Draw(img)
# régua com ponteiro no topo (a marca visual da demonstração)
for i in range(0, W, 16):
    d.line([(i, 0), (i, 14 if i % 80 else 26)], fill=(70, 74, 80), width=1)
d.rectangle([W // 2 - 2, 0, W // 2 + 1, 40], fill=LAR)
x = 72
d.text((x, 92), 'Automação com IA · Beta Tecnologia', font=sans(500, 26), fill=CINZA)
y = 140
for linha in ['Conciliação', 'bancária com IA']:
    d.text((x, y), linha, font=sans(700, 80), fill=BRANCO); y += 90
d.text((x, y + 20), 'O extrato e a planilha, lado a lado.', font=sans(400, 31), fill=BRANCO)
d.text((x, y + 62), 'A diferença explicada no centavo.', font=sans(400, 31), fill=BRANCO)
d.rectangle([x, y + 132, x + 660, y + 134], fill=(70, 74, 80))
yy = y + 160
itens = [('99,97%', 'certas em 250 meses de teste'), ('31 de 31', 'com a IA real nos exemplos'), ('No centavo', 'maquininha, taxas, parcelas, juros')]
for num, txt in itens:
    d.text((x, yy - 2), num, font=sans(700, 38), fill=LAR if num == '99,97%' else BRANCO)
    d.text((x + 230, yy + 8), txt, font=sans(500, 25), fill=BRANCO); yy += 64
d.text((x, H - 84), 'Demonstração com dados fictícios.', font=sans(400, 20), fill=CINZA)

def sombra(im, pos, raio=18, forca=150):
    s = Image.new('L', (W, H), 0); ImageDraw.Draw(s).rounded_rectangle([pos[0] + 8, pos[1] + 16, pos[0] + im.width + 8, pos[1] + im.height + 16], 10, fill=forca)
    img.paste((0, 0, 0), (0, 0), s.filter(ImageFilter.GaussianBlur(raio)))

# tela do computador: a ponte do saldo no Painel
pc = Image.open('/home/user/navegador/prints-pc/07-painel.png').convert('RGB')
ponte = pc.crop((40, 826, 716, 1508))
ponte = ponte.resize((560, int(ponte.height * 560 / ponte.width)), Image.LANCZOS)
px, py = 870, 120
sombra(ponte, (px, py))
img.paste(ponte, (px, py))
# celular: a aba Revisar
cel = Image.open('/home/user/navegador/prints/04-revisar-com-ia.png').convert('RGB')
cel = cel.crop((0, 0, 780, 1688)).resize((300, 649), Image.LANCZOS)
moldura = Image.new('RGB', (cel.width + 20, cel.height + 20), (8, 8, 9))
m = Image.new('L', moldura.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, moldura.width - 1, moldura.height - 1], 36, fill=255)
moldura.paste(cel, (10, 10))
cx, cy = 1250, 196
sombra(moldura, (cx, cy), 20, 170)
img.paste(moldura, (cx, cy), m)
img.save(saida + '/capa-conciliacao.png', optimize=True)
img.resize((1200, 675), Image.LANCZOS).crop((0, 22, 1200, 652)).save(saida + '/capa-conciliacao-1200x630.png', optimize=True)
img.resize((800, 450), Image.LANCZOS).save(saida + '/thumb.png', optimize=True)
print('ok')
