/* Leitura dos arquivos: extrato do banco (OFX, CSV ou texto de PDF) e planilha da loja (linhas de XLSX ou CSV).
   Tudo vira o mesmo formato:
   extrato: { lancamentos: [{ id, data, historico, documento, valor }], saldoInicial, saldoFinal, origem }
   contas:  [{ id, tipo: 'receber'|'pagar', dataVenda, vencimento, nome, descricao, forma, parcelas, valor, documento, obs, status }]
   Valores em centavos (negativo = saiu da conta). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./util.js'));
  else root.Leitura = factory(root.Util);
})(typeof self !== 'undefined' ? self : this, function (U) {
  'use strict';

  const norm = (s) => U.semAcento(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const numerar = (lista, prefixo) => lista.forEach((l, i) => { l.id = l.id || `${prefixo}${String(i + 1).padStart(2, '0')}`; });

  // ---------- CSV ----------
  function lerCsv(texto) {
    texto = String(texto).replace(/^\uFEFF/, '');
    const primeira = texto.split(/\r?\n/).find((l) => l.trim()) || '';
    const sep = [';', '\t', ','].map((s) => [s, primeira.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
    const linhas = []; let campo = '', linha = [], aspas = false;
    for (let i = 0; i < texto.length; i++) {
      const ch = texto[i];
      if (aspas) { if (ch === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += ch; continue; }
      if (ch === '"') aspas = true;
      else if (ch === sep) { linha.push(campo); campo = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && texto[i + 1] === '\n') i++; linha.push(campo); if (linha.some((c) => c.trim())) linhas.push(linha); linha = []; campo = ''; }
      else campo += ch;
    }
    linha.push(campo); if (linha.some((c) => c.trim())) linhas.push(linha);
    return linhas.map((l) => l.map((c) => c.trim()));
  }

  // ---------- colunas com nomes diferentes ----------
  const SINONIMOS = {
    id: ['id', 'codigo', 'cod', 'n', 'no', 'numero', 'num', 'item'],
    data: ['data', 'data lancamento', 'data mov', 'data movimento', 'dt', 'data da venda', 'data venda', 'emissao', 'data emissao', 'data compra'],
    historico: ['historico', 'descricao', 'lancamento', 'detalhe', 'detalhes', 'memo', 'movimentacao', 'transacao'],
    documento: ['documento', 'doc', 'n documento', 'numero documento', 'nf', 'nota', 'nota fiscal', 'referencia', 'ref'],
    valor: ['valor', 'valor r', 'valor total', 'valor total r', 'vlr', 'total', 'montante', 'valor rs', 'quantia'],
    credito: ['credito', 'entrada', 'entradas', 'creditos', 'valor credito'],
    debito: ['debito', 'saida', 'saidas', 'debitos', 'valor debito'],
    saldo: ['saldo', 'saldo r', 'saldo do dia'],
    nome: ['cliente', 'fornecedor', 'nome', 'favorecido', 'sacado', 'pagador', 'beneficiario', 'razao social', 'empresa'],
    descricao: ['descricao', 'historico', 'produto', 'servico', 'item descricao'],
    forma: ['forma', 'forma de pagamento', 'forma pagamento', 'meio', 'meio de pagamento', 'pagamento', 'tipo pagamento'],
    parcelas: ['parcelas', 'n parcelas', 'qtd parcelas', 'parcelamento', 'vezes'],
    vencimento: ['vencimento', 'venc', 'data vencimento', 'data de vencimento', 'previsao', 'data prevista', 'previsao recebimento'],
    obs: ['observacao', 'observacoes', 'obs', 'nota interna', 'comentario'],
    status: ['status', 'situacao', 'pago', 'baixa'],
    tipo: ['tipo', 'natureza', 'receber pagar']
  };
  /** Descobre que coluna é o quê pelo título. Devolve { campo: índice }. A tela deixa a pessoa corrigir. */
  function mapearColunas(cabecalho, campos) {
    const titulos = cabecalho.map((t) => norm(t));
    const mapa = {}, usados = new Set();
    for (const campo of campos) {
      const sin = SINONIMOS[campo];
      let i = titulos.findIndex((t, k) => !usados.has(k) && sin.includes(t));
      if (i < 0) i = titulos.findIndex((t, k) => !usados.has(k) && sin.some((s) => s.length > 2 && (t.startsWith(s + ' ') || t.endsWith(' ' + s))));
      if (i >= 0) { mapa[campo] = i; usados.add(i); }
    }
    return mapa;
  }
  const acharCabecalho = (linhas, exigidos) => {
    for (let i = 0; i < Math.min(linhas.length, 15); i++) {
      const m = mapearColunas(linhas[i].map((c) => (c == null ? '' : String(c))), exigidos);
      if (exigidos.every((e) => e in m)) return i;
    }
    return -1;
  };

  // ---------- extrato: OFX ----------
  function lerOfx(texto) {
    const tag = (bloco, nome) => { const m = bloco.match(new RegExp(`<${nome}>([^<\\r\\n]*)`, 'i')); return m ? m[1].trim() : ''; };
    const lancamentos = [];
    for (const m of texto.matchAll(/<STMTTRN>([\s\S]*?)(?:<\/STMTTRN>|(?=<STMTTRN>)|(?=<\/BANKTRANLIST>))/gi)) {
      const b = m[1];
      const valor = U.centavos(tag(b, 'TRNAMT').replace(',', '.'));
      if (valor == null) continue;
      const hist = [tag(b, 'NAME'), tag(b, 'MEMO')].filter(Boolean);
      lancamentos.push({ data: U.data(tag(b, 'DTPOSTED')), historico: [...new Set(hist)].join(' ').replace(/\s+/g, ' '),
        documento: tag(b, 'CHECKNUM') || tag(b, 'REFNUM') || '', fitid: tag(b, 'FITID'), valor });
    }
    numerar(lancamentos, 'B');
    const bal = texto.match(/<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]+)/i);
    const saldoFinal = bal ? U.centavos(bal[1].trim().replace(',', '.')) : null;
    const soma = lancamentos.reduce((a, l) => a + l.valor, 0);
    const ini = U.data(tag(texto, 'DTSTART')), fimP = U.data(tag(texto, 'DTEND'));
    return { lancamentos, saldoFinal, saldoInicial: saldoFinal != null ? saldoFinal - soma : null, origem: 'OFX', periodo: ini && fimP ? { inicio: ini, fim: fimP } : null };
  }

  // ---------- extrato: tabela (CSV ou linhas extraídas de PDF) ----------
  const ehSaldo = (h) => /^\s*saldo\b|\bsaldo (anterior|do dia|final|em|inicial|disponivel)\b|^\s*s\s*a\s*l\s*d\s*o/i.test(U.semAcento(h));
  function extratoDeTabela(linhas, origem) {
    const ic = acharCabecalho(linhas, ['data', 'historico']);
    if (ic < 0) throw new Error('Não achei as colunas de data e histórico no extrato.');
    const m = mapearColunas(linhas[ic].map(String), ['data', 'historico', 'documento', 'valor', 'credito', 'debito', 'saldo']);
    if (!('valor' in m) && !('credito' in m)) throw new Error('Não achei a coluna de valor no extrato.');
    const lancamentos = []; let saldoInicial = null, saldoFinal = null, ultimoSaldo = null;
    for (const l of linhas.slice(ic + 1)) {
      const d = U.data(l[m.data]); const hist = String(l[m.historico] || '').trim();
      const saldo = 'saldo' in m ? U.centavos(l[m.saldo]) : null;
      if (ehSaldo(hist)) { if (saldo != null || 'valor' in m) { const s = saldo != null ? saldo : U.centavos(l[m.valor]); if (!lancamentos.length) saldoInicial = s; else saldoFinal = s; } continue; }
      if (!d) continue;
      let valor = 'valor' in m ? U.centavos(l[m.valor]) : null;
      if (valor == null && 'credito' in m) { const c = U.centavos(l[m.credito]), db = U.centavos(l[m.debito]); valor = c ? Math.abs(c) : db ? -Math.abs(db) : null; }
      if (valor == null || valor === 0) continue;
      lancamentos.push({ data: d, historico: hist.replace(/\s+/g, ' '), documento: 'documento' in m ? String(l[m.documento] || '').trim() : '', valor });
      if (saldo != null) ultimoSaldo = saldo;
    }
    numerar(lancamentos, 'B');
    const soma = lancamentos.reduce((a, l) => a + l.valor, 0);
    if (saldoFinal == null) saldoFinal = ultimoSaldo;
    if (saldoInicial == null && saldoFinal != null) saldoInicial = saldoFinal - soma;
    if (saldoFinal == null && saldoInicial != null) saldoFinal = saldoInicial + soma;
    return { lancamentos, saldoInicial, saldoFinal, origem };
  }
  const lerCsvExtrato = (texto) => extratoDeTabela(lerCsv(texto), 'CSV');

  /** Texto de PDF em linhas (cada linha = lista de pedaços com x) -> tabela. Usa a posição das colunas do cabeçalho. */
  function lerLinhasPdfExtrato(linhas) {
    // linhas: [{ texto, pedacos: [{ x, texto }] }]
    const iCab = linhas.findIndex((l) => /\bdata\b/i.test(l.texto) && /hist|descri|lan[cç]amento/i.test(U.semAcento(l.texto)));
    if (iCab < 0) throw new Error('Não achei o cabeçalho do extrato no PDF.');
    const cab = linhas[iCab].pedacos;
    const tabela = [cab.map((p) => p.texto)];
    const xs = cab.map((p) => p.x), dir = cab.map((p) => p.xFim || p.x);
    for (const l of linhas.slice(iCab + 1)) {
      if (!/^\s*\d{1,2}\/\d{1,2}\/\d{2,4}/.test(l.texto)) continue;
      const celulas = cab.map(() => []);
      for (const p of l.pedacos) {
        const numerico = /^-?[\d.]+,\d{2}-?$/.test(p.texto.trim());
        // números alinham pela direita; texto pela esquerda
        let k = 0, melhor = Infinity;
        cab.forEach((c, j) => {
          const dist = numerico ? Math.abs((p.xFim || p.x) - dir[j]) : (p.x >= xs[j] - 3 ? p.x - xs[j] : Infinity);
          if (dist < melhor) { melhor = dist; k = j; }
        });
        celulas[k].push(p.texto);
      }
      tabela.push(celulas.map((c) => c.join(' ').trim()));
    }
    const r = extratoDeTabela(tabela, 'PDF');
    const fim = linhas.map((l) => l.texto).find((t) => /saldo em|saldo final/i.test(t));
    if (fim) { const v = fim.match(/-?[\d.]+,\d{2}\s*$/); if (v) r.saldoFinal = U.centavos(v[0]); }
    const per = linhas.map((l) => l.texto).join(' ').match(/per[ií]odo:?\s*(\d{2}\/\d{2}\/\d{4})\s*(?:a|at[eé]|-)\s*(\d{2}\/\d{2}\/\d{4})/i);
    if (per) r.periodo = { inicio: U.data(per[1]), fim: U.data(per[2]) };
    const ant = linhas.map((l) => l.texto).find((t) => /saldo anterior/i.test(t));
    if (ant) { const v = ant.match(/-?[\d.]+,\d{2}\s*$/); if (v) r.saldoInicial = U.centavos(v[0]); }
    return r;
  }
  /** Agrupa os itens de texto do pdf.js em linhas (mesma altura). */
  function linhasDePdf(itens, altura, deslocamento = 0) {
    const ps = itens.filter((i) => i.str && i.str.trim()).map((i) => ({ x: i.transform[4], xFim: i.transform[4] + (i.width || 0), y: deslocamento + (altura - i.transform[5]), texto: i.str }));
    ps.sort((a, b) => a.y - b.y || a.x - b.x);
    const linhas = [];
    for (const p of ps) {
      const l = linhas.find((x) => Math.abs(x.y - p.y) < 3);
      if (l) l.pedacos.push(p); else linhas.push({ y: p.y, pedacos: [p] });
    }
    for (const l of linhas) { l.pedacos.sort((a, b) => a.x - b.x); l.texto = l.pedacos.map((p) => p.texto).join(' '); }
    return linhas.sort((a, b) => a.y - b.y);
  }

  // ---------- planilha da loja ----------
  /** Tipo de uma aba ou arquivo: pelo nome ou pelas colunas. */
  function tipoDaAba(nome, cabecalho) {
    const n = norm(nome || ''); const c = cabecalho.map((x) => norm(x)).join(' | ');
    if (/receb|venda|cliente|entrada|receita/.test(n)) return 'receber';
    if (/pag|despesa|fornecedor|saida|compra|conta/.test(n)) return 'pagar';
    if (/\bcliente\b/.test(c)) return 'receber';
    if (/\bfornecedor\b|\bfavorecido\b/.test(c)) return 'pagar';
    return null;
  }
  function contasDeLinhas(linhas, tipoPadrao, mapaManual) {
    const ic = acharCabecalho(linhas, ['valor']);
    if (ic < 0) return { contas: [], erro: 'Sem coluna de valor.' };
    const cab = linhas[ic].map((c) => (c == null ? '' : String(c)));
    const m = mapaManual || mapearColunas(cab, ['id', 'nome', 'descricao', 'forma', 'parcelas', 'valor', 'vencimento', 'data', 'documento', 'obs', 'status', 'tipo']);
    const tipo = tipoPadrao || tipoDaAba('', cab);
    const contas = [];
    for (const l of linhas.slice(ic + 1)) {
      const valor = U.centavos(l[m.valor]); if (valor == null || valor === 0) continue;
      const g = (k) => (k in m && l[m[k]] != null ? String(l[m[k]]).trim() : '');
      let t = tipo; const tl = norm(g('tipo'));
      if (/receb|entrada|receita/.test(tl)) t = 'receber'; else if (/pag|saida|despesa/.test(tl)) t = 'pagar';
      if (!t) t = valor < 0 ? 'pagar' : 'receber';
      const p = parseInt(g('parcelas').replace(/\D/g, ''), 10);
      contas.push({ id: g('id'), tipo: t, dataVenda: U.data(l[m.data]), vencimento: U.data(l[m.vencimento]),
        nome: g('nome'), descricao: g('descricao'), forma: g('forma'), parcelas: p > 1 ? p : 1, valor: Math.abs(valor),
        documento: g('documento'), obs: g('obs'), status: g('status') });
    }
    return { contas, mapa: m, cabecalho: cab };
  }
  /** abas: [{ nome, linhas }] (do XLSX ou de CSVs) -> contas com ids R01.. e P01.. quando a planilha não tiver ID.
      ajustes: { [nomeDaAba]: { tipo, mapa } } quando a pessoa corrige o tipo da aba ou as colunas na tela. */
  function lerPlanilhaDetalhada(abas, ajustes = {}) {
    let contas = []; const info = [];
    for (const a of abas) {
      const ic = acharCabecalho(a.linhas, ['valor']); if (ic < 0) { info.push({ nome: a.nome, erro: 'Não achei a coluna de valor.' }); continue; }
      const cab = a.linhas[ic].map((c) => (c == null ? '' : String(c)));
      const aj = ajustes[a.nome] || {};
      const tipo = aj.tipo || tipoDaAba(a.nome, cab);
      const r = contasDeLinhas(a.linhas, tipo, aj.mapa);
      info.push({ nome: a.nome, tipo: tipo || 'automático', mapa: r.mapa, cabecalho: r.cabecalho, quantidade: r.contas.length });
      contas = contas.concat(r.contas);
    }
    numerar(contas.filter((c) => c.tipo === 'receber'), 'R'); numerar(contas.filter((c) => c.tipo === 'pagar'), 'P');
    const vistos = new Set();
    contas.forEach((c, i) => { if (vistos.has(c.id)) c.id = `${c.id}-${i + 1}`; vistos.add(c.id); });
    return { contas, abas: info };
  }
  const lerPlanilha = (abas, ajustes) => lerPlanilhaDetalhada(abas, ajustes).contas;

  const CAMPOS_PLANILHA = ['id', 'nome', 'descricao', 'forma', 'parcelas', 'valor', 'vencimento', 'data', 'documento', 'obs', 'status', 'tipo'];
  return { lerCsv, mapearColunas, lerOfx, lerCsvExtrato, extratoDeTabela, lerLinhasPdfExtrato, linhasDePdf, lerPlanilha, lerPlanilhaDetalhada, tipoDaAba, SINONIMOS, CAMPOS_PLANILHA };
});
