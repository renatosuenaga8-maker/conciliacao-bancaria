/* Utilidades: dinheiro em centavos, datas, dias úteis e semelhança de nomes. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Util = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- dinheiro (sempre em centavos inteiros, para não errar arredondamento) ----------
  /** "1.234,56", "-54,90", "1234.56", 1234.56 -> centavos */
  function centavos(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return Math.round(v * 100);
    let s = String(v).trim().replace(/R\$\s?/i, '').replace(/\s/g, '');
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/[-−]$/.test(s)) { neg = true; s = s.slice(0, -1); }
    if (/^[-−]/.test(s)) { neg = true; s = s.slice(1); }
    if (/[DC]$/i.test(s)) { neg = /D$/i.test(s); s = s.slice(0, -1); }
    if (!/\d/.test(s)) return null;
    const ultV = s.lastIndexOf(','), ultP = s.lastIndexOf('.');
    if (ultV > ultP) s = s.replace(/\./g, '').replace(',', '.');
    else if (ultP > ultV && ultV >= 0) s = s.replace(/,/g, '');
    else if (ultP >= 0 && s.length - ultP - 1 === 3 && (s.match(/\./g) || []).length >= 1 && !/\.\d{1,2}$/.test(s)) s = s.replace(/\./g, '');
    const n = Number(s);
    if (!isFinite(n)) return null;
    return Math.round(n * 100) * (neg ? -1 : 1);
  }
  const reais = (c) => {
    const neg = c < 0, a = Math.abs(c), int = Math.floor(a / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${neg ? '-' : ''}R$ ${int},${String(a % 100).padStart(2, '0')}`;
  };
  /** taxa sobre um valor, arredondada ao centavo como as maquininhas fazem */
  const taxa = (c, perc) => Math.round(c * perc / 100);

  // ---------- datas (texto ISO AAAA-MM-DD, sem fuso) ----------
  const iso = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  const paraData = (s) => new Date(`${s}T00:00:00Z`);
  /** "07/12/2026", "2026-12-07", "20261207", número de série do Excel -> "2026-12-07" */
  function data(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return iso(v);
    if (typeof v === 'number' && v > 20000 && v < 80000) return iso(new Date(Date.UTC(1899, 11, 30) + v * 86400000));
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
    if (m) { const a = m[3].length === 2 ? `20${m[3]}` : m[3]; return `${a}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    m = s.match(/^(\d{4})(\d{2})(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    return null;
  }
  const somarDias = (s, n) => { const d = paraData(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  const difDias = (a, b) => Math.round((paraData(a) - paraData(b)) / 86400000);
  const br = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');

  // feriados nacionais (dias sem compensação bancária)
  const pascoa = (a) => {
    const f = Math.floor, b = a % 19, c = f(a / 100), d = a % 100, e = f(c / 4), g = c % 4, h = f((c + 8) / 25), i = f((c - h + 1) / 3);
    const k = (19 * b + c - e - i + 15) % 30, l = f(d / 4), m = d % 4;
    const j = (32 + 2 * g + 2 * l - k - m) % 7, p = f((b + 11 * k + 22 * j) / 451), mes = f((k + j - 7 * p + 114) / 31), dia = ((k + j - 7 * p + 114) % 31) + 1;
    return `${a}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  };
  const cacheFeriados = {};
  function feriados(ano) {
    if (cacheFeriados[ano]) return cacheFeriados[ano];
    const p = pascoa(ano);
    const fixos = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map((d) => `${ano}-${d}`);
    return (cacheFeriados[ano] = new Set([...fixos, somarDias(p, -48), somarDias(p, -47), somarDias(p, -2), somarDias(p, 60)]));
  }
  const diaUtil = (s) => { const w = paraData(s).getUTCDay(); return w !== 0 && w !== 6 && !feriados(Number(s.slice(0, 4))).has(s); };
  const proximoDiaUtil = (s) => { while (!diaUtil(s)) s = somarDias(s, 1); return s; };
  const somarDiasUteis = (s, n) => { let d = s; while (n > 0) { d = somarDias(d, 1); if (diaUtil(d)) n--; } return d; };
  const somarMeses30 = (s, k) => somarDias(s, 30 * k);

  // ---------- nomes ----------
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const PREFIXOS_BANCO = new Set(['PIX', 'RECEBIDO', 'RECEBIDA', 'ENVIADO', 'ENVIADA', 'PAGTO', 'PGTO', 'PAGAMENTO', 'BOLETO', 'DEB', 'DEBITO',
    'CRED', 'CREDITO', 'AUTOMATICO', 'AUTOM', 'LIQUIDACAO', 'TED', 'DOC', 'TRANSF', 'TRANSFERENCIA', 'TEF', 'CONTA', 'TIT', 'TITULO', 'COBRANCA',
    'LTDA', 'ME', 'EPP', 'SA', 'EIRELI', 'CIA', 'COMPRA', 'REM', 'QRCODE', 'QR', 'CODE', 'REC', 'ENV', 'PAG', 'AUT', 'LIQUIDADO', 'LIQUIDADA',
    'TRANSFERENCIA', 'TRANSF', 'DE', 'PARA', 'DA', 'DO', 'DOS', 'DAS', 'INTERNET', 'APP', 'MOBILE', 'OUTROS', 'BANCOS', 'DIVERSOS']);
  const VAZIAS_CONTA = new Set(['DE', 'DA', 'DO', 'DOS', 'DAS', 'E', 'LTDA', 'ME', 'EPP', 'SA', 'EIRELI', 'CIA', 'CONTA', 'A', 'O']);
  const tokens = (s) => semAcento(s).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const tokensBanco = (s) => tokens(s).filter((t) => !PREFIXOS_BANCO.has(t) && !/\d/.test(t));
  const tokensConta = (s) => tokens(s).filter((t) => !VAZIAS_CONTA.has(t) && !/\d/.test(t));

  /** Quanto o histórico do banco ("PIX RECEBIDO C E RAMOS") parece com o nome da planilha ("Carlos Eduardo Ramos"): 0 a 1.
      Palavra inteira ou abreviação (MOD = MODELO) vale 1; inicial (C = Carlos) vale 0,6; palavra comum a muitos nomes vale 0,3.
      Precisa de ao menos uma palavra inteira que não seja comum. */
  function semelhanca(historico, nome, comuns) {
    const b = tokensBanco(historico), c = tokensConta(nome);
    const fraca = (t) => comuns && comuns.has(t); // palavra que aparece em muitos nomes ("EXEMPLO", "COMERCIO") quase não diz nada
    if (!b.length || !c.length) return 0;
    const usados = new Set(); let soma = 0, inteiras = 0, iguais = 0, iniciais = 0;
    for (const t of b) {
      let k = c.findIndex((x, i) => !usados.has(i) && t.length >= 2 && (x === t || (t.length >= 3 && x.startsWith(t)) || (x.length >= 3 && t.startsWith(x))));
      if (k >= 0) { usados.add(k); iguais++; if (fraca(c[k])) soma += 0.3; else { soma += 1; inteiras++; } continue; }
      if (t.length === 1) { k = c.findIndex((x, i) => !usados.has(i) && x[0] === t); if (k >= 0) { usados.add(k); soma += 0.6; iniciais++; } }
    }
    // nome inteiro batendo ("HOTEL EXEMPLO" = "Hotel Exemplo") vale mesmo com palavras comuns
    if (iguais && usados.size === c.length) { soma = iguais + iniciais * 0.6; inteiras = iguais; }
    if (!inteiras) return 0;
    let nota = soma / b.length;
    // sobrou palavra dos dois lados ("MERCEARIA TESTE" x "Mercearia Demonstração"): provavelmente outra empresa
    const sobraB = b.filter((t) => t.length >= 3 && !c.some((x, i) => usados.has(i) && (x === t || x.startsWith(t) || t.startsWith(x))));
    const sobraC = c.filter((x, i) => !usados.has(i) && x.length >= 3);
    if (sobraB.length && sobraC.length) nota *= 0.5;
    return Math.round(nota * 100) / 100;
  }
  /** o histórico tem um nome de pessoa ou empresa? ("TED RECEBIDA 341 0457 000098765" não tem) */
  const temNome = (historico) => tokensBanco(historico).some((t) => t.length >= 3);

  /** Números com os mesmos dígitos em outra ordem, ou com um dígito trocado (erro típico de digitação). */
  function pareceDigitacao(a, b) {
    const x = String(Math.abs(a)), y = String(Math.abs(b));
    if (x === y || x.length !== y.length) return false;
    if ([...x].sort().join('') === [...y].sort().join('')) return true;
    let dif = 0; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) dif++;
    return dif === 1;
  }

  return { centavos, reais, taxa, data, somarDias, difDias, br, feriados, diaUtil, proximoDiaUtil, somarDiasUteis, somarMeses30,
    semAcento, tokens, tokensBanco, tokensConta, semelhanca, temNome, pareceDigitacao };
});
