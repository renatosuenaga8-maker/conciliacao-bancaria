/* Leitor e gravador mínimo de planilhas Excel (.xlsx), sem bibliotecas.
   Um .xlsx é um ZIP com arquivos XML. Ler: abre o ZIP, descompacta com o DecompressionStream do navegador e lê as células.
   Gravar: monta os XML e um ZIP sem compressão, que o Excel, o LibreOffice e o Google Planilhas abrem normalmente. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XlsxMini = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const td = new TextDecoder('utf-8'), te = new TextEncoder();

  // ---------- ZIP ----------
  async function inflar(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const out = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(out).arrayBuffer());
  }
  async function abrirZip(buf) {
    const u = new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset, u.byteLength);
    let fim = -1;
    for (let i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { fim = i; break; }
    if (fim < 0) throw new Error('Arquivo não é um .xlsx válido (ZIP não encontrado).');
    const n = v.getUint16(fim + 10, true); let p = v.getUint32(fim + 16, true);
    const arquivos = {};
    for (let k = 0; k < n; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const metodo = v.getUint16(p + 10, true), tam = v.getUint32(p + 20, true);
      const ln = v.getUint16(p + 28, true), le = v.getUint16(p + 30, true), lc = v.getUint16(p + 32, true), loc = v.getUint32(p + 42, true);
      const nome = td.decode(u.subarray(p + 46, p + 46 + ln));
      const ini = loc + 30 + v.getUint16(loc + 26, true) + v.getUint16(loc + 28, true);
      arquivos[nome] = { metodo, dados: u.subarray(ini, ini + tam) };
      p += 46 + ln + le + lc;
    }
    return { async texto(nome) {
      const a = arquivos[nome]; if (!a) return null;
      return td.decode(a.metodo === 0 ? a.dados : await inflar(a.dados));
    }, nomes: Object.keys(arquivos) };
  }

  const desesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
  const attr = (tag, nome) => { const m = tag.match(new RegExp(`\\b${nome}="([^"]*)"`)); return m ? desesc(m[1]) : null; };
  const textoDe = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => desesc(m[1])).join('');
  const colNum = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

  /** Lê um .xlsx e devolve { abas: [{ nome, linhas: [[...], ...] }] }. Datas viram objetos Date (UTC). */
  async function ler(buf) {
    const z = await abrirZip(buf);
    const wb = await z.texto('xl/workbook.xml'); if (!wb) throw new Error('Planilha sem workbook.xml.');
    const rels = (await z.texto('xl/_rels/workbook.xml.rels')) || '';
    const alvo = {}; for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) alvo[attr(m[0], 'Id')] = attr(m[0], 'Target');
    const comp = []; const ss = await z.texto('xl/sharedStrings.xml');
    if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) comp.push(textoDe(m[1]));
    // estilos de data
    const st = (await z.texto('xl/styles.xml')) || '';
    const fmtData = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
    for (const m of st.matchAll(/<numFmt\b[^>]*>/g)) {
      const cod = (attr(m[0], 'formatCode') || '').replace(/"[^"]*"|\[[^\]]*\]/g, '');
      if (/[dy]/i.test(cod) || /m{1,4}.*[dy]|[dy].*m/i.test(cod)) fmtData.add(Number(attr(m[0], 'numFmtId')));
    }
    const xfs = (st.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/) || [, ''])[1];
    const estiloData = [...xfs.matchAll(/<xf\b[^>]*>/g)].map((m) => fmtData.has(Number(attr(m[0], 'numFmtId'))));

    const abas = [];
    for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
      const nome = attr(m[0], 'name'), rid = attr(m[0], 'r:id');
      let caminho = alvo[rid] || ''; caminho = caminho.startsWith('/') ? caminho.slice(1) : `xl/${caminho.replace(/^\.\//, '')}`;
      const xml = await z.texto(caminho); if (!xml) continue;
      const linhas = [];
      for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g)) {
        const linha = [];
        for (const c of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const tag = `<c ${c[1]}>`, corpo = c[2] || '', ref = attr(tag, 'r'), t = attr(tag, 't'), s = Number(attr(tag, 's') || 0);
          const vm = corpo.match(/<v>([\s\S]*?)<\/v>/); let val = vm ? desesc(vm[1]) : null;
          if (t === 's') val = comp[Number(val)];
          else if (t === 'inlineStr') val = textoDe(corpo);
          else if (t === 'b') val = val === '1';
          else if (t === 'str' || t === 'e') { /* texto */ }
          else if (val != null) { val = Number(val); if (estiloData[s]) val = new Date(Date.UTC(1899, 11, 30) + Math.round(val * 86400000)); }
          linha[ref ? colNum(ref) : linha.length] = val;
        }
        for (let i = 0; i < linha.length; i++) if (linha[i] === undefined) linha[i] = null;
        linhas.push(linha);
      }
      abas.push({ nome, linhas });
    }
    return { abas };
  }

  // ---------- gravar ----------
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const colLetra = (i) => { let s = ''; i++; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };
  let tabelaCrc = null;
  function crc32(b) {
    if (!tabelaCrc) { tabelaCrc = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tabelaCrc[n] = c >>> 0; } }
    let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = tabelaCrc[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0;
  }
  function zipar(arquivos) {
    const partes = [], central = []; let pos = 0;
    for (const [nome, conteudo] of arquivos) {
      const n = te.encode(nome), d = typeof conteudo === 'string' ? te.encode(conteudo) : conteudo, crc = crc32(d);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, pos, true);
      partes.push(new Uint8Array(h.buffer), n, d); central.push(new Uint8Array(c.buffer), n);
      pos += 30 + n.length + d.length;
    }
    const tamC = central.reduce((a, b) => a + b.length, 0), f = new DataView(new ArrayBuffer(22));
    f.setUint32(0, 0x06054b50, true); f.setUint16(8, arquivos.length, true); f.setUint16(10, arquivos.length, true);
    f.setUint32(12, tamC, true); f.setUint32(16, pos, true);
    const todas = [...partes, ...central, new Uint8Array(f.buffer)], out = new Uint8Array(pos + tamC + 22); let o = 0;
    for (const p of todas) { out.set(p, o); o += p.length; }
    return out;
  }
  /** abas: [{ nome, colunas: [{ titulo, largura, tipo: 'texto'|'reais'|'data'|'numero' }], linhas: [[...]] }] -> Uint8Array (.xlsx).
      'reais' recebe centavos; 'data' recebe "AAAA-MM-DD". */
  function gravar(abas) {
    const serial = (s) => (Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000;
    const arq = [];
    arq.push(['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`]);
    arq.push(['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
    arq.push(['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${abas.map((a, i) => `<sheet name="${esc(a.nome.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`]);
    arq.push(['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`]);
    // estilos: 0 normal, 1 cabeçalho, 2 reais, 3 data
    arq.push(['xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00;[Red]-&quot;R$&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F4E78"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]);
    abas.forEach((a, i) => {
      const cab = `<row r="1">${a.colunas.map((c, j) => `<c r="${colLetra(j)}1" t="inlineStr" s="1"><is><t>${esc(c.titulo)}</t></is></c>`).join('')}</row>`;
      const corpo = a.linhas.map((l, k) => `<row r="${k + 2}">${l.map((v, j) => {
        if (v == null || v === '') return '';
        const ref = `${colLetra(j)}${k + 2}`, tipo = (a.colunas[j] || {}).tipo;
        if (tipo === 'reais') return `<c r="${ref}" s="2"><v>${v / 100}</v></c>`;
        if (tipo === 'data') return `<c r="${ref}" s="3"><v>${serial(v)}</v></c>`;
        if (tipo === 'numero' && typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
      }).join('')}</row>`).join('');
      const cols = `<cols>${a.colunas.map((c, j) => `<col min="${j + 1}" max="${j + 1}" width="${c.largura || 14}" customWidth="1"/>`).join('')}</cols>`;
      arq.push([`xl/worksheets/sheet${i + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${cab}${corpo}</sheetData></worksheet>`]);
    });
    return zipar(arq);
  }

  return { ler, gravar };
});
