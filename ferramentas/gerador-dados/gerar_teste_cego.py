"""Teste cego: gera meses novos e aleatórios (outra loja, outro banco, outros nomes, valores e taxas) com os mesmos
tipos de caso, para medir a conciliação em dados que as regras nunca viram.
Uso: python3 gerar_teste_cego.py <pasta-saida> <semente> [ano] [mes]"""
import sys, os, json, random, datetime as dt
from decimal import Decimal as D, ROUND_HALF_UP
from openpyxl import Workbook

out, seed = sys.argv[1], int(sys.argv[2])
ano = int(sys.argv[3]) if len(sys.argv) > 3 else 2027
mes = int(sys.argv[4]) if len(sys.argv) > 4 else 1 + seed % 12
rnd = random.Random(seed)
os.makedirs(out, exist_ok=True)
r2 = lambda x: int(D(x).quantize(D('1'), ROUND_HALF_UP))  # centavos

def pascoa(a):
    b=a%19;c=a//100;d=a%100;e=c//4;g=c%4;h=(c+8)//25;i=(c-h+1)//3;k=(19*b+c-e-i+15)%30;l=d//4;m=d%4
    j=(32+2*g+2*l-k-m)%7;p=(b+11*k+22*j)//451;mm=(k+j-7*p+114)//31;dd=(k+j-7*p+114)%31+1
    return dt.date(a,mm,dd)
def feriados(a):
    p=pascoa(a); fx=[(1,1),(4,21),(5,1),(9,7),(10,12),(11,2),(11,15),(11,20),(12,25)]
    return {dt.date(a,m,d) for m,d in fx} | {p-dt.timedelta(48),p-dt.timedelta(47),p-dt.timedelta(2),p+dt.timedelta(60)}
util = lambda d: d.weekday() < 5 and d not in feriados(d.year)
def prox_util(d):
    while not util(d): d += dt.timedelta(1)
    return d
def mais_uteis(d, n):
    while n: d += dt.timedelta(1); n -= util(d)
    return d

ini = dt.date(ano, mes, 1)
fim = (dt.date(ano + mes // 12, mes % 12 + 1, 1) - dt.timedelta(1))
dias = [ini + dt.timedelta(i) for i in range((fim - ini).days + 1)]
uteis = [d for d in dias if util(d)]
TX = {'debito': rnd.choice([0.99, 1.19, 1.49, 1.79]), 'credito': rnd.choice([2.79, 3.09, 3.19, 3.49]), 'parcelado': rnd.choice([3.59, 3.99, 4.29])}
taxa = lambda c, p: r2(D(c) * D(str(p)) / 100)

NOMES = ['Ana','Bruno','Carla','Daniel','Eduarda','Felipe','Gabriela','Henrique','Isabela','João','Karina','Leonardo','Mariana','Nicolas',
         'Olívia','Paulo','Queila','Rafael','Sabrina','Tiago','Úrsula','Vinícius','Wesley','Yasmin','Zeca','Letícia','Marcos','Renata','Sérgio','Talita']
SOBRE = ['Almeida','Barbosa','Cardoso','Dias','Esteves','Ferreira','Gonçalves','Henriques','Ibrahim','Jesus','Lopes','Moreira','Nogueira',
         'Oliveira','Pacheco','Queiroz','Ribeiro','Siqueira','Teixeira','Vasconcelos','Xavier','Zanetti','Monteiro','Freitas','Campos']
EMP1 = ['Mercearia','Lanchonete','Pet Shop','Ótica','Farmácia','Academia','Barbearia','Floricultura','Livraria','Papelaria','Oficina','Hotel']
EMP2 = ['Exemplo','Modelo','Demonstração','Fictícia','Teste']
usados = set()
def pessoa():
    while True:
        n = f'{rnd.choice(NOMES)} {rnd.choice(SOBRE)} {rnd.choice(SOBRE)}' if rnd.random() < .5 else f'{rnd.choice(NOMES)} {rnd.choice(SOBRE)}'
        if n not in usados: usados.add(n); return n
def empresa():
    while True:
        n = f'{rnd.choice(EMP1)} {rnd.choice(EMP2)}' + rnd.choice(['', ' Ltda', ' ME'])
        if n.split(' Ltda')[0].split(' ME')[0] not in {u.split(' Ltda')[0].split(' ME')[0] for u in usados}: usados.add(n); return n
import unicodedata
sem = lambda s: unicodedata.normalize('NFD', s).encode('ascii', 'ignore').decode().upper()
ESTILO = rnd.choice(['completo', 'inicial', 'truncado'])
def hist_nome(nome):
    p = [x for x in sem(nome).split() if x not in ('LTDA', 'ME')]
    if ESTILO == 'inicial' and len(p) >= 3: p = [p[0]] + [x[0] for x in p[1:-1]] + [p[-1]]
    s = ' '.join(p)
    return s[:22] if ESTILO == 'truncado' else s
PRE = rnd.choice([{'pixr': 'PIX RECEBIDO', 'pixe': 'PIX ENVIADO', 'bol': 'PAGTO BOLETO', 'deb': 'DEB AUTOMATICO', 'ted': 'TED RECEBIDA', 'liq': 'LIQUIDACAO BOLETO'},
                  {'pixr': 'PIX REC', 'pixe': 'PIX ENV', 'bol': 'PAG BOLETO', 'deb': 'DEBITO AUTOM', 'ted': 'TRANSF RECEBIDA', 'liq': 'COBRANCA LIQUIDADA'},
                  {'pixr': 'TRANSF PIX RECEBIDA', 'pixe': 'TRANSF PIX ENVIADA', 'bol': 'PAGAMENTO TITULO', 'deb': 'DEB AUT', 'ted': 'TED CREDITO', 'liq': 'TITULO LIQUIDADO'}])
ADQ = rnd.choice(['VENDAEXEMPLO', 'MODELOPAY', 'CARTAOTESTE'])
valor = lambda a, b: rnd.randint(a * 100, b * 100) if rnd.random() < .6 else rnd.randint(a, b) * 100 + rnd.choice([0, 50, 90])
vistos_val = set()
def vu(a, b):
    while True:
        v = valor(a, b)
        if v not in vistos_val: vistos_val.add(v); return v

R, P, B, M, PB, PP, PAR = [], [], [], [], [], [], []
def conta_r(**k): k['id'] = f'R{len(R)+1:02d}'; R.append(k); return k['id']
def conta_p(**k): k['id'] = f'P{len(P)+1:02d}'; P.append(k); return k['id']
def banco(d, h, v, doc=''): B.append({'data': d, 'historico': h, 'valor': v, 'doc': doc, 'k': len(B)}); return len(B) - 1
def match(bk, ids, tipo, quem='codigo'): M.append({'bk': bk, 'planilha': ids, 'tipo': tipo, 'resolvido_por': quem})

d_meio = lambda: rnd.choice(dias[2:-4])
# Pix e TED exatos
for _ in range(rnd.randint(8, 15)):
    d, n, v = d_meio(), pessoa(), vu(20, 600)
    match(banco(d, f"{PRE['pixr']} {hist_nome(n)}", v), [conta_r(dv=d, nome=n, forma='Pix', parc=1, v=v, venc=d)], 'exato')
# contas a pagar exatas em dia útil
for _ in range(rnd.randint(3, 6)):
    d, n, v = rnd.choice(uteis[1:-2]), empresa(), vu(80, 3000)
    match(banco(d, f"{PRE['bol']} {hist_nome(n)}", -v), [conta_p(nome=n, desc='Despesa do mês', v=v, venc=d, forma='Boleto', st='Pago')], 'exato')
# pagar com vencimento no fim de semana, pago no dia útil seguinte
fds = [d for d in dias[:-4] if d.weekday() >= 5]
for _ in range(rnd.randint(1, 2)):
    d = rnd.choice(fds); n, v = empresa(), vu(100, 2500)
    match(banco(prox_util(d), f"{PRE['bol']} {hist_nome(n)}", -v), [conta_p(nome=n, desc='Conta mensal', v=v, venc=d, forma='Boleto', st='Pago')], 'data_diferente')
# salário pago 1 ou 2 dias antes
d = rnd.choice(uteis[5:-3]); n, v = pessoa(), vu(1500, 3500)
match(banco(d - dt.timedelta(rnd.choice([1, 2])), f"{PRE['pixe']} {hist_nome(n)}", -v), [conta_p(nome=n, desc='Salário', v=v, venc=d, forma='Pix', st='Pago')], 'data_diferente')
# lotes do débito
for d in rnd.sample([x for x in uteis[:-2] if mais_uteis(x, 1) <= fim], rnd.randint(2, 4)):
    vs = [vu(15, 250) for _ in range(rnd.randint(1, 4))]; ids = [conta_r(dv=d, nome='Consumidor balcão', forma='Débito', parc=1, v=x, venc=None) for x in vs]
    s = sum(vs); match(banco(mais_uteis(d, 1), f'{ADQ} DEBITO', s - taxa(s, TX['debito'])), ids, 'lote_debito')
# crédito à vista (venda no mês anterior)
for _ in range(rnd.randint(2, 3)):
    while True:
        dv = ini - dt.timedelta(rnd.randint(1, 28)); dep = prox_util(dv + dt.timedelta(30))
        if ini <= dep <= fim: break
    v = vu(60, 900); match(banco(dep, f'{ADQ} CREDITO', v - taxa(v, TX['credito'])), [conta_r(dv=dv, nome='Consumidor balcão', forma='Crédito', parc=1, v=v, venc=None)], 'credito_taxa')
# parcelado: parcela k cai no mês
for _ in range(rnd.randint(1, 2)):
    n = rnd.choice([2, 3, 4, 6]); k = rnd.randint(1, n)
    while True:
        dv = ini - dt.timedelta(rnd.randint(30 * k - 29, 30 * k)); dep = prox_util(dv + dt.timedelta(30 * k))
        ok = ini <= dep <= fim and all(not (ini <= prox_util(dv + dt.timedelta(30 * j)) <= fim) for j in range(1, n + 1) if j != k)
        if ok: break
    tot = vu(300, 2400); base = tot // n; bruto = base + (tot - base * n if k == 1 else 0)
    match(banco(dep, f'{ADQ} CREDITO PARCELADO', bruto - taxa(bruto, TX['parcelado'])), [conta_r(dv=dv, nome='Consumidor balcão', forma='Crédito', parc=n, v=tot, venc=None)], 'parcela')
# boleto recebido com atraso: multa 2% + juros 1% a.m.
venc = rnd.choice(uteis[2:-10]); atraso = rnd.randint(2, 8); emp = empresa(); v = vu(400, 3000); doc = f'{rnd.randint(100, 999999):06d}'
multa = taxa(v, 2); juros = r2(D(v) * D('0.01') * atraso / 30)
match(banco(prox_util(venc + dt.timedelta(atraso)), f"{PRE['liq']} {doc} {hist_nome(emp)}", v + multa + juros), [conta_r(dv=venc - dt.timedelta(20), nome=emp, forma='Boleto', parc=1, v=v, venc=venc, doc=f'Boleto {doc}')], 'multa_juros')
# fornecedor pago antes com desconto
venc = rnd.choice(uteis[8:-2]); emp = empresa(); v = vu(800, 5000); pc = rnd.choice([1, 2, 3, 5])
match(banco(uteis[uteis.index(venc) - rnd.randint(1, 5)], f"{PRE['bol']} {hist_nome(emp)}", -(v - taxa(v, pc))), [conta_p(nome=emp, desc='Mercadorias', v=v, venc=venc, forma='Boleto', st='Pago')], 'desconto')
# agrupado: cliente paga duas faturas num Pix
emp = empresa(); v1, v2 = vu(150, 900), vu(150, 900); d1 = rnd.choice(dias[3:-12]); d2 = d1 + dt.timedelta(rnd.randint(4, 9))
ids = [conta_r(dv=d1 - dt.timedelta(15), nome=emp, forma='Boleto', parc=1, v=v1, venc=d1, doc=f'Fatura {rnd.randint(1000, 9999)}'),
       conta_r(dv=d2 - dt.timedelta(15), nome=emp, forma='Boleto', parc=1, v=v2, venc=d2, doc=f'Fatura {rnd.randint(1000, 9999)}')]
match(banco(d1 + dt.timedelta(rnd.randint(1, 4)), f"{PRE['pixr']} {hist_nome(emp)}", v1 + v2), ids, 'agrupado', 'ia')
if rnd.random() < .7:  # agrupado a pagar
    emp = empresa(); v1, v2 = vu(100, 600), vu(100, 600); d = rnd.choice(uteis[3:-3])
    ids = [conta_p(nome=emp, desc='Insumos', v=v1, venc=d, forma='Pix', st='Pago', doc=f'NF {rnd.randint(100, 9999)}'), conta_p(nome=emp, desc='Insumos', v=v2, venc=d, forma='Pix', st='Pago', doc=f'NF {rnd.randint(100, 9999)}')]
    match(banco(d, f"{PRE['pixe']} {hist_nome(emp)}", -(v1 + v2)), ids, 'agrupado', 'ia')
# parcial
emp = empresa(); v = vu(400, 2000); d = rnd.choice(uteis[3:-3]); pago_ = r2(D(v) * D(str(rnd.choice([0.3, 0.5, 0.6]))))
match(banco(d, f"{PRE['pixr']} {hist_nome(emp)}", pago_), [conta_r(dv=d - dt.timedelta(20), nome=emp, forma='Boleto', parc=1, v=v, venc=d, doc=f'Boleto {rnd.randint(100, 999999):06d}')], 'parcial', 'ia')
PAR.append({'planilha': R[-1]['id'], 'falta_receber': str(D(v - pago_) / 100)})
# empate de valor: dois clientes, mesmo valor, mesmo dia; um paga no dia, outro no dia seguinte
d = rnd.choice(dias[2:-4]); v = vu(40, 300); n1, n2 = pessoa(), pessoa()
i1 = conta_r(dv=d, nome=n1, forma='Pix', parc=1, v=v, venc=d); i2 = conta_r(dv=d, nome=n2, forma='Pix', parc=1, v=v, venc=d)
match(banco(d, f"{PRE['pixr']} {hist_nome(n1)}", v), [i1], 'empate_valor', 'ia'); match(banco(d + dt.timedelta(1), f"{PRE['pixr']} {hist_nome(n2)}", v), [i2], 'empate_valor', 'ia')
# TED sem nome
d = rnd.choice(uteis[2:-3]); emp = empresa(); v = vu(800, 4000)
match(banco(d, f"{PRE['ted']} {rnd.randint(100, 999)} {rnd.randint(1000, 9999)} {rnd.randint(10 ** 8, 10 ** 9)}", v), [conta_r(dv=d - dt.timedelta(10), nome=emp, forma='TED', parc=1, v=v, venc=d, doc=f'Pedido {rnd.randint(1000, 9999)}')], 'sem_nome', 'ia')
# erro de digitação (dígitos trocados)
while True:
    v = vu(100, 900); s = str(v); i = rnd.randint(0, len(s) - 3)
    t = s[:i] + s[i + 1] + s[i] + s[i + 2:]
    if t != s and t[0] != '0' and abs(int(t) - v) <= v * 0.3: break
d = rnd.choice(uteis[2:-3]); emp = empresa()
match(banco(d, f"{PRE['deb']} {hist_nome(emp)}", -v), [conta_p(nome=emp, desc='Conta de consumo', v=int(t), venc=d, forma='Débito automático', st='Pago')], 'divergencia', 'ia')
# duplicado na planilha
d = rnd.choice(dias[2:-3]); n = pessoa(); v = vu(30, 300)
i = conta_r(dv=d, nome=n, forma='Pix', parc=1, v=v, venc=d); match(banco(d, f"{PRE['pixr']} {hist_nome(n)}", v), [i], 'exato')
PP.append({'planilha': conta_r(dv=d, nome=n, forma='Pix', parc=1, v=v, venc=d), 'tipo': 'duplicado'})
# não recebido e pagamento não encontrado
d = rnd.choice(uteis[2:-2]); PP.append({'planilha': conta_r(dv=d - dt.timedelta(15), nome=empresa(), forma='Boleto', parc=1, v=vu(100, 900), venc=d, doc=f'Boleto {rnd.randint(100, 999999):06d}'), 'tipo': 'nao_recebido'})
d = rnd.choice(uteis[2:-2]); PP.append({'planilha': conta_p(nome=empresa(), desc='Serviço', v=vu(100, 900), venc=d, forma='Pix', st='Pago'), 'tipo': 'pagamento_nao_encontrado'})
# só no banco: tarifas, rendimento, estorno
for _ in range(rnd.randint(1, 3)): PB.append(banco(rnd.choice(uteis), rnd.choice(['TARIFA PACOTE SERVICOS', 'TARIFA TED', 'TARIFA EMISSAO BOLETO', 'CESTA DE SERVICOS']), -rnd.randint(150, 7990)))
if rnd.random() < .7: PB.append(banco(fim if util(fim) else uteis[-1], 'RENDIMENTO APLIC AUTOMATICA', rnd.randint(100, 4000)))
if rnd.random() < .6: PB.append(banco(rnd.choice(uteis[5:]), f'{ADQ} ESTORNO CONTESTACAO', -vu(50, 400)))

# ---------- numerar o extrato e gravar ----------
B.sort(key=lambda x: (x['data'], x['k']))
idk = {}
for i, b in enumerate(B, 1): b['id'] = f'B{i:02d}'; idk[b['k']] = b['id']
saldo_ini = rnd.randint(200000, 2000000); s = saldo_ini
for b in B: s += b['valor']; b['saldo'] = s
fmt = lambda c: ('-' if c < 0 else '') + f'{abs(c) // 100:,}'.replace(',', '.') + f',{abs(c) % 100:02d}'
br = lambda d: d.strftime('%d/%m/%Y')
o = ['OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', 'SECURITY:NONE', 'ENCODING:USASCII', 'CHARSET:1252', 'COMPRESSION:NONE', 'OLDFILEUID:NONE', 'NEWFILEUID:NONE', '',
     '<OFX>', '<BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL', '<BANKACCTFROM><BANKID>998<BRANCHID>0002<ACCTID>98765<ACCTTYPE>CHECKING</BANKACCTFROM>', '<BANKTRANLIST>']
for b in B:
    o += ['<STMTTRN>', f"<TRNTYPE>{'CREDIT' if b['valor'] > 0 else 'DEBIT'}", f"<DTPOSTED>{b['data']:%Y%m%d}", f"<TRNAMT>{b['valor'] / 100:.2f}", f"<FITID>{b['id']}", f"<MEMO>{b['historico']}", '</STMTTRN>']
o += ['</BANKTRANLIST>', f'<LEDGERBAL><BALAMT>{s / 100:.2f}<DTASOF>{fim:%Y%m%d}</LEDGERBAL>', '</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>']
open(f'{out}/extrato.ofx', 'w', encoding='ascii').write('\r\n'.join(o))
with open(f'{out}/extrato.csv', 'w', encoding='utf-8-sig') as f:  # outro layout: crédito e débito em colunas separadas
    f.write('Data Lançamento;Descrição;Crédito (R$);Débito (R$);Saldo (R$)\n')
    f.write(f'{br(ini - dt.timedelta(1))};SALDO ANTERIOR;;;{fmt(saldo_ini)}\n')
    for b in B: f.write(f"{br(b['data'])};{b['historico']};{fmt(b['valor']) if b['valor'] > 0 else ''};{fmt(-b['valor']) if b['valor'] < 0 else ''};{fmt(b['saldo'])}\n")
try:  # PDF no mesmo layout do banco do teste
    from reportlab.lib.pagesizes import A4; from reportlab.lib.units import mm; from reportlab.pdfgen import canvas
    cv = canvas.Canvas(f'{out}/extrato.pdf', pagesize=A4); W, H = A4
    def cab():
        cv.setFont('Helvetica-Bold', 11); cv.drawString(15 * mm, H - 18 * mm, 'Banco Teste - Extrato (FICTICIO)'); cv.setFont('Helvetica-Bold', 8)
        y = H - 30 * mm; cv.drawString(15 * mm, y, 'Data'); cv.drawString(38 * mm, y, 'Descrição'); cv.drawRightString(160 * mm, y, 'Valor'); cv.drawRightString(195 * mm, y, 'Saldo')
        cv.setFont('Helvetica', 8); return y - 6 * mm
    y = cab(); cv.drawString(15 * mm, y, br(ini - dt.timedelta(1))); cv.drawString(38 * mm, y, 'SALDO ANTERIOR'); cv.drawRightString(195 * mm, y, fmt(saldo_ini)); y -= 5 * mm
    for b in B:
        if y < 20 * mm: cv.showPage(); y = cab()
        cv.drawString(15 * mm, y, br(b['data'])); cv.drawString(38 * mm, y, b['historico']); cv.drawRightString(160 * mm, y, fmt(b['valor'])); cv.drawRightString(195 * mm, y, fmt(b['saldo'])); y -= 5 * mm
    cv.drawString(38 * mm, y - 3 * mm, 'SALDO FINAL'); cv.drawRightString(195 * mm, y - 3 * mm, fmt(s)); cv.save()
except ImportError: pass
wb = Workbook(); ws = wb.active; ws.title = 'Vendas'
ws.append(['Código', 'Data', 'Cliente', 'Meio de pagamento', 'Nº parcelas', 'Valor', 'Previsão', 'Doc'])
for r in R: ws.append([r['id'], r['dv'], r['nome'], r['forma'], r['parc'], r['v'] / 100, r['venc'], r.get('doc', '')])
ws2 = wb.create_sheet('Despesas'); ws2.append(['Código', 'Favorecido', 'Histórico', 'Vencimento', 'Vlr', 'Forma', 'Situação', 'Doc'])
for p in P: ws2.append([p['id'], p['nome'], p['desc'], p['venc'], p['v'] / 100, p['forma'], p['st'], p.get('doc', '')])
for w in (ws, ws2):
    for row in w.iter_rows(min_row=2):
        for c in row:
            if isinstance(c.value, dt.date): c.number_format = 'DD/MM/YYYY'
wb.save(f'{out}/planilha.xlsx')
for nome, w in (('planilha-vendas', ws), ('planilha-despesas', ws2)):
    with open(f'{out}/{nome}.csv', 'w', encoding='utf-8-sig') as f:
        for row in w.iter_rows(values_only=True):
            f.write(';'.join(br(x) if isinstance(x, dt.date) else (fmt(round(x * 100)) if isinstance(x, float) else ('' if x is None else str(x))) for x in row) + '\n')
gab = {'loja': {'taxas': TX, 'periodo': [str(ini), str(fim)], 'estilo_nomes': ESTILO, 'prefixos': PRE},
       'conciliados': [{'banco': [idk[m['bk']]], 'planilha': m['planilha'], 'tipo': m['tipo'], 'resolvido_por': m['resolvido_por']} for m in M],
       'so_no_banco': [{'banco': idk[k]} for k in PB], 'so_na_planilha': PP, 'saldos_parciais': PAR,
       'extrato': [{'id': b['id'], 'data': str(b['data']), 'historico': b['historico'], 'valor': str(D(b['valor']) / 100)} for b in B]}
json.dump(gab, open(f'{out}/gabarito.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1, default=str)
print(f'{out}: {ini:%m/%Y}, {len(B)} lançamentos, {len(R)}+{len(P)} contas, estilo {ESTILO}')
