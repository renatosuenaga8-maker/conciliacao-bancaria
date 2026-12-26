"""Gera os dados fictícios da conciliação bancária (Casa Exemplo Utilidades, dez/2026).
Saídas em ../dados: extrato (OFX, CSV, PDF), planilha da loja (XLSX + 2 CSVs) e gabarito.json."""
import json, os, sys, datetime as dt
from decimal import Decimal as D, ROUND_HALF_UP
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'dados')
os.makedirs(OUT, exist_ok=True)
c2 = lambda x: D(x).quantize(D('0.01'), ROUND_HALF_UP)
TX = {'debito': D('0.0149'), 'credito1x': D('0.0319'), 'parcelado': D('0.0399')}
liq = lambda v, t: c2(D(v) - c2(D(v) * TX[t]))
d = lambda s: dt.date(2026, int(s[3:5]), int(s[:2])) if len(s) == 5 else dt.date.fromisoformat(s)

LOJA = {'razao': 'Casa Exemplo Utilidades Ltda (fictícia)', 'banco': 'Banco Exemplo (999)',
        'agencia': '0001', 'conta': '12345-6', 'saldo_inicial': '8450.00',
        'periodo': ['2026-12-01', '2026-12-31'],
        'taxas_maquininha': {'debito': '1,49% (D+1, em lote por dia)', 'credito1x': '3,19% (D+30)',
                             'parcelado': '3,99% por parcela (cada parcela a cada 30 dias)'}}

# ---------------- planilha da loja: contas a receber ----------------
R = [  # id, data venda, cliente, forma, parcelas, valor total, vencimento, documento, obs
 ('R01','02/12','Ana Paula Souza','Pix',1,'189.90','02/12','',''),
 ('R02','03/12','João Pereira Lima','Pix',1,'74.50','03/12','',''),
 ('R03','05/12','Maria Silva de Oliveira','Pix',1,'89.90','05/12','',''),
 ('R04','05/12','Carlos Eduardo Ramos','Pix',1,'89.90','05/12','',''),
 ('R05','07/12','Consumidor balcão','Débito',1,'45.00','','',''),
 ('R06','07/12','Consumidor balcão','Débito',1,'120.00','','',''),
 ('R07','07/12','Consumidor balcão','Débito',1,'62.90','','',''),
 ('R08','14/12','Consumidor balcão','Débito',1,'39.90','','',''),
 ('R09','14/12','Consumidor balcão','Débito',1,'210.00','','',''),
 ('R10','2026-11-10','Consumidor balcão','Crédito',1,'350.00','','',''),
 ('R11','2026-11-05','Consumidor balcão','Crédito',3,'897.00','','','jogo de panelas em 3x'),
 ('R12','2026-11-25','Mercadinho Modelo Ltda','Boleto',1,'1200.00','10/12','Boleto 000123','venda no atacado'),
 ('R13','2026-11-27','Padaria Exemplo Ltda','Boleto',1,'450.00','12/12','Fatura 0451',''),
 ('R14','2026-12-04','Padaria Exemplo Ltda','Boleto',1,'380.00','19/12','Fatura 0467',''),
 ('R15','2026-11-30','Escola Modelo','Boleto',1,'900.00','15/12','Boleto 000131','kit de cozinha'),
 ('R16','2026-12-11','Buffet Exemplo Eventos','TED',1,'1540.00','20/12','Pedido 2290',''),
 ('R17','22/12','Fernanda Costa','Pix',1,'59.90','22/12','',''),
 ('R18','22/12','Fernanda Costa','Pix',1,'59.90','22/12','',''),
 ('R19','2026-12-09','Roberto Alves','Boleto',1,'230.00','23/12','Boleto 000138',''),
 ('R20','2026-11-20','Consumidor balcão','Crédito',1,'129.90','','',''),
 ('R21','09/12','Lucas Martins','Pix',1,'149.00','09/12','',''),
 ('R22','11/12','Patrícia Gomes','Pix',1,'236.80','11/12','',''),
 ('R23','19/12','Bruno Carvalho','Pix',1,'98.70','19/12','',''),
 ('R24','23/12','Camila Rocha','Pix',1,'312.40','23/12','',''),
 ('R25','24/12','Diego Nunes','Pix',1,'64.90','24/12','',''),
 ('R26','21/12','Consumidor balcão','Débito',1,'79.90','','',''),
 ('R27','21/12','Consumidor balcão','Débito',1,'155.00','','',''),
 ('R28','21/12','Consumidor balcão','Débito',1,'48.50','','',''),
 ('R29','2026-11-30','Consumidor balcão','Crédito',1,'510.00','','',''),
 ('R30','2026-10-28','Consumidor balcão','Crédito',3,'600.00','','','liquidificador + batedeira em 3x'),
]
# ---------------- planilha da loja: contas a pagar ----------------
P = [  # id, fornecedor, descrição, documento, vencimento, valor, forma, status
 ('P01','Imobiliária Exemplo','Aluguel da loja','Boleto dez/26','05/12','3200.00','Boleto','Pago'),
 ('P02','Companhia Elétrica Modelo','Energia elétrica','Conta nov/26','10/12','412.37','Débito automático','Pago'),
 ('P03','Distribuidora Exemplo','Compra de mercadorias','NF 5512','15/12','2480.00','Boleto','Pago'),
 ('P04','Embalagens Exemplo','Sacolas e caixas','NF 1021','16/12','315.00','Pix','Pago'),
 ('P05','Embalagens Exemplo','Papel de presente','NF 1034','16/12','285.00','Pix','Pago'),
 ('P06','Juliana Martins Santos','Salário de novembro','Folha nov/26','05/12','2100.00','Pix','Pago'),
 ('P07','Contabilidade Modelo','Honorários contábeis','Boleto 7781','10/12','600.00','Boleto','Pago'),
 ('P08','Simples Nacional','Imposto DAS nov/26','DAS 11/2026','21/12','1035.22','Boleto','Pago'),
 ('P09','NetModelo Telecom','Internet da loja','Fatura dez/26','20/12','129.90','Boleto','Pago'),
 ('P10','Água Modelo Saneamento','Conta de água','Conta nov/26','14/12','187.40','Débito automático','Pago'),
 ('P11','Gráfica Exemplo','Panfletos de Natal','Pedido 334','28/12','350.00','Pix','Pago'),
]

# ---------------- extrato do banco ----------------
B = []  # (data, historico, documento, valor)
def b(data, hist, doc, val): B.append([d(data), hist, doc, D(val)])
b('01/12','TARIFA PACOTE SERVICOS','', '-54.90')
b('02/12','PIX RECEBIDO ANA PAULA SOUZA','E999','189.90')
b('03/12','PIX RECEBIDO JOAO P LIMA','E999','74.50')
b('04/12','PIX ENVIADO JULIANA M SANTOS','E999','-2100.00')
b('05/12','PIX RECEBIDO MARIA S OLIVEIRA','E999','89.90')
b('06/12','PIX RECEBIDO C E RAMOS','E999','89.90')
b('07/12','PAGTO BOLETO IMOBILIARIA EXEMPLO','','-3200.00')
b('07/12','CREDEXEMPLO CREDITO PARC','',str(liq('299.00','parcelado')))
b('08/12','CREDEXEMPLO DEBITO LOTE 0712','',str(liq('227.90','debito')))
b('09/12','PIX RECEBIDO LUCAS MARTINS','E999','149.00')
b('10/12','CREDEXEMPLO CREDITO','',str(liq('350.00','credito1x')))
b('10/12','DEB AUTOMATICO ENERGIA MODELO','','-412.37')
b('10/12','PAGTO BOLETO CONTABILIDADE MODELO','','-600.00')
b('11/12','PAGTO BOLETO DISTRIBUIDORA EXEMPLO','','-2430.40')
b('11/12','PIX RECEBIDO PATRICIA GOMES','E999','236.80')
b('14/12','DEB AUTOMATICO AGUA MODELO','','-178.40')
b('15/12','CREDEXEMPLO DEBITO LOTE 1412','',str(liq('249.90','debito')))
b('15/12','PIX RECEBIDO ESCOLA MODELO','E999','450.00')
b('16/12','PIX ENVIADO EMBALAGENS EXEMPLO','E999','-600.00')
b('17/12','LIQUIDACAO BOLETO 000123 MERCADINHO MOD','','1226.80')
b('17/12','TARIFA LIQUIDACAO BOLETO','','-3.50')
b('18/12','PIX RECEBIDO PADARIA EXEMPLO LTDA','E999','830.00')
b('19/12','PIX RECEBIDO BRUNO CARVALHO','E999','98.70')
b('21/12','TED RECEBIDA 341 0457 000098765','','1540.00')
b('21/12','CREDEXEMPLO CREDITO','',str(liq('129.90','credito1x')))
b('21/12','PAGTO DAS SIMPLES NACIONAL','','-1035.22')
b('21/12','PAGTO BOLETO NETMODELO TELECOM','','-129.90')
b('22/12','CREDEXEMPLO DEBITO LOTE 2112','',str(liq('283.40','debito')))
b('22/12','PIX RECEBIDO FERNANDA COSTA','E999','59.90')
b('23/12','PIX RECEBIDO CAMILA ROCHA','E999','312.40')
b('24/12','PIX RECEBIDO DIEGO NUNES','E999','64.90')
b('28/12','CREDEXEMPLO CREDITO PARC','',str(liq('200.00','parcelado')))
b('28/12','CREDEXEMPLO ESTORNO CONTESTACAO','','-129.90')
b('30/12','CREDEXEMPLO CREDITO','',str(liq('510.00','credito1x')))
b('31/12','RENDIMENTO APLIC AUTOMATICA','','12.37')
B.sort(key=lambda x: x[0])
saldo = D(LOJA['saldo_inicial'])
for i, t in enumerate(B, 1):
    saldo += t[3]; t.insert(0, f'B{i:02d}'); t.append(saldo)
    if t[3] == 'E999': t[3] = f'E999{t[1].strftime("%Y%m%d")}{i:04d}'
SALDO_FINAL = saldo
bid = {t[2]: t[0] for t in B}
def B_(hist, n=0):
    ids = [t[0] for t in B if t[2] == hist]; return ids[n]

# ---------------- gabarito ----------------
M = []
def m(bs, rs, tipo, motivo, quem='codigo'):
    M.append({'banco': bs, 'planilha': rs, 'tipo': tipo, 'resolvido_por': quem, 'motivo': motivo})
m([B_('PIX RECEBIDO ANA PAULA SOUZA')],['R01'],'exato','Mesmo valor e mesma data.')
m([B_('PIX RECEBIDO JOAO P LIMA')],['R02'],'exato','Mesmo valor e data; nome abreviado no banco.')
m([B_('PIX RECEBIDO MARIA S OLIVEIRA')],['R03'],'empate_valor','Dois Pix de R$ 89,90 no mesmo dia; o nome "MARIA S OLIVEIRA" decide.','ia')
m([B_('PIX RECEBIDO C E RAMOS')],['R04'],'empate_valor','Dois Pix de R$ 89,90; as iniciais "C E RAMOS" apontam para Carlos Eduardo Ramos, um dia depois.','ia')
m([B_('CREDEXEMPLO DEBITO LOTE 0712')],['R05','R06','R07'],'lote_debito','3 vendas no débito de 07/12 (R$ 227,90) depositadas juntas em 08/12, menos 1,49% de taxa (R$ 3,40).')
m([B_('CREDEXEMPLO DEBITO LOTE 1412')],['R08','R09'],'lote_debito','2 vendas no débito de 14/12 (R$ 249,90) depositadas em 15/12, menos taxa de R$ 3,72.')
m([B_('CREDEXEMPLO DEBITO LOTE 2112')],['R26','R27','R28'],'lote_debito','3 vendas no débito de 21/12 (R$ 283,40) depositadas em 22/12, menos taxa de R$ 4,22.')
m([B_('CREDEXEMPLO CREDITO',0)],['R10'],'credito_taxa','Venda de 10/11 no crédito à vista, paga 30 dias depois, menos 3,19% (R$ 11,17).')
m([B_('CREDEXEMPLO CREDITO',1)],['R20'],'credito_taxa','Venda de 20/11, paga em 21/12, menos taxa de R$ 4,14.')
m([B_('CREDEXEMPLO CREDITO',2)],['R29'],'credito_taxa','Venda de 30/11, paga em 30/12, menos taxa de R$ 16,27.')
m([B_('CREDEXEMPLO CREDITO PARC',0)],['R11'],'parcela','Parcela 1 de 3 da venda de R$ 897,00 (05/11): R$ 299,00 menos 3,99%. Faltam 2 parcelas, previstas para jan e fev.')
m([B_('CREDEXEMPLO CREDITO PARC',1)],['R30'],'parcela','Parcela 2 de 3 da venda de R$ 600,00 (28/10): R$ 200,00 menos 3,99%; caiu no domingo e entrou na segunda.')
m([B_('LIQUIDACAO BOLETO 000123 MERCADINHO MOD')],['R12'],'multa_juros','Boleto de R$ 1.200,00 pago 7 dias atrasado: multa de 2% (R$ 24,00) e juros de 1% ao mês (R$ 2,80).')
m([B_('PIX RECEBIDO PADARIA EXEMPLO LTDA')],['R13','R14'],'agrupado','A Padaria pagou as faturas 0451 e 0467 num Pix só (R$ 450,00 + R$ 380,00).','ia')
m([B_('PIX RECEBIDO ESCOLA MODELO')],['R15'],'parcial','A Escola pagou R$ 450,00 de um boleto de R$ 900,00. Faltam R$ 450,00 para cobrar.','ia')
m([B_('TED RECEBIDA 341 0457 000098765')],['R16'],'sem_nome','A TED não traz nome, mas o valor é único (R$ 1.540,00) e chega um dia depois do vencimento de domingo.','ia')
m([B_('PIX RECEBIDO FERNANDA COSTA')],['R17'],'exato','Mesmo valor e data.')
m([B_('PIX RECEBIDO LUCAS MARTINS')],['R21'],'exato','Mesmo valor e data.')
m([B_('PIX RECEBIDO PATRICIA GOMES')],['R22'],'exato','Mesmo valor e data.')
m([B_('PIX RECEBIDO BRUNO CARVALHO')],['R23'],'exato','Mesmo valor e data (sábado).')
m([B_('PIX RECEBIDO CAMILA ROCHA')],['R24'],'exato','Mesmo valor e data.')
m([B_('PIX RECEBIDO DIEGO NUNES')],['R25'],'exato','Mesmo valor e data.')
m([B_('PAGTO BOLETO IMOBILIARIA EXEMPLO')],['P01'],'data_diferente','Aluguel vencia no sábado (05/12) e foi pago na segunda (07/12).')
m([B_('DEB AUTOMATICO ENERGIA MODELO')],['P02'],'exato','Mesmo valor e data.')
m([B_('PAGTO BOLETO DISTRIBUIDORA EXEMPLO')],['P03'],'desconto','Boleto de R$ 2.480,00 pago 4 dias antes com 2% de desconto (R$ 49,60).')
m([B_('PIX ENVIADO EMBALAGENS EXEMPLO')],['P04','P05'],'agrupado','Duas notas da Embalagens Exemplo (R$ 315,00 + R$ 285,00) pagas num Pix só.','ia')
m([B_('PIX ENVIADO JULIANA M SANTOS')],['P06'],'data_diferente','Salário previsto para 05/12, pago um dia antes; nome abreviado no banco.')
m([B_('PAGTO BOLETO CONTABILIDADE MODELO')],['P07'],'exato','Mesmo valor e data.')
m([B_('PAGTO DAS SIMPLES NACIONAL')],['P08'],'exato','Mesmo valor e data.')
m([B_('PAGTO BOLETO NETMODELO TELECOM')],['P09'],'data_diferente','Vencia no domingo (20/12) e foi pago na segunda.')
m([B_('DEB AUTOMATICO AGUA MODELO')],['P10'],'divergencia','O banco debitou R$ 178,40 e a planilha diz R$ 187,40: provável erro de digitação (dígitos trocados). Corrigir a planilha.','ia')

PB = [  # só no banco
 {'banco': B_('TARIFA PACOTE SERVICOS'), 'motivo': 'Tarifa mensal do banco, não lançada na planilha.', 'acao': 'Lançar como despesa bancária.'},
 {'banco': B_('TARIFA LIQUIDACAO BOLETO'), 'motivo': 'Tarifa cobrada pelo banco ao receber o boleto do Mercadinho.', 'acao': 'Lançar como despesa bancária.'},
 {'banco': B_('CREDEXEMPLO ESTORNO CONTESTACAO'), 'motivo': 'O cliente contestou a venda de R$ 129,90 de 20/11 (R20), e a maquininha descontou o valor.', 'acao': 'Lançar o estorno e verificar a contestação com a maquininha.', 'relacionado': 'R20'},
 {'banco': B_('RENDIMENTO APLIC AUTOMATICA'), 'motivo': 'Rendimento da aplicação automática da conta.', 'acao': 'Lançar como receita financeira.'},
]
PP = [  # só na planilha
 {'planilha': 'R18', 'motivo': 'Repete o Pix de Fernanda Costa (R17): mesmo valor, data e cliente, e o banco só recebeu um.', 'acao': 'Conferir e apagar a linha duplicada.'},
 {'planilha': 'R19', 'motivo': 'Boleto de Roberto Alves venceu em 23/12 e não entrou no banco.', 'acao': 'Cobrar o cliente.'},
 {'planilha': 'P11', 'motivo': 'Marcado como pago, mas nenhum débito de R$ 350,00 saiu da conta.', 'acao': 'Conferir se o Pix foi feito de outra conta ou ficou pendente.'},
]
PARCIAIS = [{'planilha': 'R15', 'falta_receber': '450.00'}]
PARCELAS_FUTURAS = [{'planilha': 'R11', 'parcelas_restantes': 2}, {'planilha': 'R30', 'parcelas_restantes': 1}]

# conferência: todo lançamento do banco aparece uma vez
usados = [x for g in M for x in g['banco']] + [p['banco'] for p in PB]
assert sorted(usados) == sorted(t[0] for t in B), set(t[0] for t in B) ^ set(usados)
usadosP = [x for g in M for x in g['planilha']] + [p['planilha'] for p in PP]
todos = [r[0] for r in R] + [p[0] for p in P]
assert sorted(usadosP) == sorted(todos), set(todos) ^ set(usadosP)

fmt = lambda v: f'{v:,.2f}'.replace(',', 'X').replace('.', ',').replace('X', '.')
br = lambda x: x.strftime('%d/%m/%Y')

# ---------- OFX ----------
o = ['OFXHEADER:100','DATA:OFXSGML','VERSION:102','SECURITY:NONE','ENCODING:USASCII','CHARSET:1252',
     'COMPRESSION:NONE','OLDFILEUID:NONE','NEWFILEUID:NONE','','<OFX>','<SIGNONMSGSRSV1><SONRS>',
     '<STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>20261231235900[-3:BRT]<LANGUAGE>POR',
     '<FI><ORG>BANCO EXEMPLO<FID>999</FI></SONRS></SIGNONMSGSRSV1>','<BANKMSGSRSV1><STMTTRNRS><TRNUID>1001',
     '<STATUS><CODE>0<SEVERITY>INFO</STATUS><STMTRS><CURDEF>BRL',
     '<BANKACCTFROM><BANKID>999<BRANCHID>0001<ACCTID>123456<ACCTTYPE>CHECKING</BANKACCTFROM>',
     '<BANKTRANLIST><DTSTART>20261201000000[-3:BRT]<DTEND>20261231235959[-3:BRT]']
for i, dd, h, doc, v, s in B:
    o += ['<STMTTRN>', f'<TRNTYPE>{"CREDIT" if v > 0 else "DEBIT"}', f'<DTPOSTED>{dd:%Y%m%d}120000[-3:BRT]',
          f'<TRNAMT>{v:.2f}', f'<FITID>{dd:%Y%m%d}{i}', *([f'<CHECKNUM>{doc}'] if doc else []), f'<MEMO>{h}', '</STMTTRN>']
o += ['</BANKTRANLIST>', f'<LEDGERBAL><BALAMT>{SALDO_FINAL:.2f}<DTASOF>20261231235959[-3:BRT]</LEDGERBAL>',
      '</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>']
open(f'{OUT}/extrato-banco-exemplo-dez2026.ofx', 'w', encoding='ascii').write('\r\n'.join(o) + '\r\n')

# ---------- CSV do extrato (padrão brasileiro) ----------
with open(f'{OUT}/extrato-banco-exemplo-dez2026.csv', 'w', encoding='utf-8-sig') as f:
    f.write('Data;Histórico;Documento;Valor;Saldo\n')
    f.write(f'30/11/2026;SALDO ANTERIOR;;;{fmt(D(LOJA["saldo_inicial"]))}\n')
    for i, dd, h, doc, v, s in B:
        f.write(f'{br(dd)};{h};{doc};{fmt(v)};{fmt(s)}\n')

# ---------- PDF do extrato ----------
F = '/usr/share/fonts/truetype/dejavu/'
pdfmetrics.registerFont(TTFont('S', F+'DejaVuSans.ttf')); pdfmetrics.registerFont(TTFont('SB', F+'DejaVuSans-Bold.ttf'))
cv = canvas.Canvas(f'{OUT}/extrato-banco-exemplo-dez2026.pdf', pagesize=A4); W, H = A4
def cab(pag):
    cv.setFont('SB', 13); cv.drawString(18*mm, H-20*mm, 'Banco Exemplo · Extrato de conta corrente')
    cv.setFont('S', 8.5)
    cv.drawString(18*mm, H-26*mm, f'Cliente: {LOJA["razao"]}   Agência 0001   Conta 12345-6')
    cv.drawString(18*mm, H-31*mm, 'Período: 01/12/2026 a 31/12/2026')
    cv.drawRightString(W-18*mm, H-31*mm, f'Página {pag}')
    cv.setFillGray(0.55); cv.setFont('S', 7)
    cv.drawString(18*mm, 10*mm, 'DOCUMENTO FICTÍCIO · DEMONSTRAÇÃO · SEM VALOR BANCÁRIO'); cv.setFillGray(0)
    y = H-42*mm; cv.setFont('SB', 8.5)
    for x, t in ((18,'Data'),(40,'Histórico'),(118,'Documento')): cv.drawString(x*mm, y, t)
    cv.drawRightString(170*mm, y, 'Valor (R$)'); cv.drawRightString(W-18*mm, y, 'Saldo (R$)')
    cv.line(18*mm, y-2*mm, W-18*mm, y-2*mm); return y-7*mm
pag = 1; y = cab(pag); cv.setFont('S', 8.5)
cv.drawString(18*mm, y, '30/11/2026'); cv.drawString(40*mm, y, 'SALDO ANTERIOR')
cv.drawRightString(W-18*mm, y, fmt(D(LOJA['saldo_inicial']))); y -= 6*mm
for i, dd, h, doc, v, s in B:
    if y < 22*mm: cv.showPage(); pag += 1; y = cab(pag); cv.setFont('S', 8.5)
    cv.drawString(18*mm, y, br(dd)); cv.drawString(40*mm, y, h[:40]); cv.setFont('S', 6.5); cv.drawString(118*mm, y, doc); cv.setFont('S', 8.5)
    cv.drawRightString(170*mm, y, fmt(v)); cv.drawRightString(W-18*mm, y, fmt(s)); y -= 6*mm
cv.setFont('SB', 9); cv.drawString(40*mm, y-2*mm, 'SALDO EM 31/12/2026'); cv.drawRightString(W-18*mm, y-2*mm, fmt(SALDO_FINAL))
cv.save()

# ---------- planilha da loja ----------
wb = Workbook(); hdr = Font(bold=True, color='FFFFFF'); fill = PatternFill('solid', fgColor='1F4E78')
def aba(ws, cols, rows, larg):
    ws.append(cols)
    for c in ws[1]: c.font = hdr; c.fill = fill; c.alignment = Alignment(horizontal='center')
    for r in rows: ws.append(r)
    for i, w in enumerate(larg): ws.column_dimensions[chr(65+i)].width = w
    ws.freeze_panes = 'A2'
cr = ['ID','Data da venda','Cliente','Forma','Parcelas','Valor total (R$)','Vencimento','Documento','Observação']
rr = [[r[0], d(r[1]), r[2], r[3], r[4], float(r[5]), d(r[6]) if r[6] else None, r[7], r[8]] for r in R]
ws = wb.active; ws.title = 'A receber'; aba(ws, cr, rr, [6,14,26,10,9,15,12,16,30])
cp = ['ID','Fornecedor','Descrição','Documento','Vencimento','Valor (R$)','Forma','Status']
pp = [[p[0], p[1], p[2], p[3], d(p[4]), float(p[5]), p[6], p[7]] for p in P]
ws2 = wb.create_sheet('A pagar'); aba(ws2, cp, pp, [6,26,24,16,12,12,18,9])
for w in (ws, ws2):
    for row in w.iter_rows(min_row=2):
        for c in row:
            if isinstance(c.value, dt.date): c.number_format = 'DD/MM/YYYY'
            if isinstance(c.value, float): c.number_format = '#,##0.00'
wb.save(f'{OUT}/planilha-loja-dez2026.xlsx')
for nome, cols, rows in (('a-receber', cr, rr), ('a-pagar', cp, pp)):
    with open(f'{OUT}/planilha-loja-dez2026-{nome}.csv', 'w', encoding='utf-8-sig') as f:
        f.write(';'.join(cols) + '\n')
        for r in rows:
            f.write(';'.join(br(x) if isinstance(x, dt.date) else fmt(D(str(x))) if isinstance(x, float) else str(x if x is not None else '') for x in r) + '\n')

json.dump({'loja': LOJA, 'saldo_final_banco': str(SALDO_FINAL), 'conciliados': M,
           'so_no_banco': PB, 'so_na_planilha': PP, 'saldos_parciais': PARCIAIS, 'parcelas_futuras': PARCELAS_FUTURAS,
           'extrato': [{'id': t[0], 'data': str(t[1]), 'historico': t[2], 'documento': t[3], 'valor': str(t[4])} for t in B]},
          open(f'{OUT}/gabarito.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

from collections import Counter
print('extrato:', len(B), 'lançamentos; planilha:', len(R), 'a receber +', len(P), 'a pagar')
print('saldo inicial', LOJA['saldo_inicial'], 'final', SALDO_FINAL)
print('conciliados:', len(M), Counter(g['tipo'] for g in M)); print('por IA:', sum(g['resolvido_por']=='ia' for g in M))
print('pendências banco', len(PB), 'planilha', len(PP))
