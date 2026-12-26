/* Conciliação: casa o extrato do banco com a planilha da loja.
   Camadas, da mais segura para a menos segura:
   1. Regras (sempre): valor e data iguais; lotes do débito; crédito e parcelas com a taxa da maquininha;
      mesma quantia dentro de alguns dias; multa e juros; desconto.
   2. Casos que dependem de entender nomes (empates de valor, pagamentos agrupados, parciais, erros de digitação):
      com IA, vão para a IA (js/ia.js) e o código confere a conta; sem IA, uma heurística por semelhança de nomes tenta.
   Tudo que não é certeza matemática sai como "sugestao", para a pessoa confirmar. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./util.js'));
  else root.Conciliador = factory(root.Util);
})(typeof self !== 'undefined' ? self : this, function (U) {
  'use strict';

  const CONFIG_PADRAO = {
    taxas: { debito: 1.49, credito: 3.19, parcelado: 3.99 }, // % por transação ou parcela
    prazoDebitoDiasUteis: 1, prazoCreditoDias: 30,
    janelaDias: [-3, 4],        // banco pode vir até 3 dias antes ou 4 depois da data prevista
    multaMax: 2, jurosMesMax: 1, // limites usuais do boleto (multa de 2% e juros de 1% ao mês)
    descontoMax: 10,
    nomeMinimo: 0.5,
    heuristicas: true            // false = deixar os casos de nomes para a IA
  };

  const ehDebito = (c) => /d[eé]bito/i.test(c.forma) && !/autom/i.test(c.forma) && c.tipo === 'receber';
  const ehCredito = (c) => /cr[eé]dito|cart[aã]o/i.test(c.forma) && c.tipo === 'receber';
  const ehDinheiro = (c) => /dinheiro|esp[eé]cie/i.test(c.forma);
  const pago = (c) => /^(pago|paga|pg|quitad|baixad|sim)/i.test(c.status);
  const textoConta = (c) => `${c.nome} ${c.descricao}`;
  const pct = (x) => `${String(x).replace('.', ',')}%`;

  function conciliar(extrato, contas, opcoes = {}) {
    const cfg = { ...CONFIG_PADRAO, ...opcoes, taxas: { ...CONFIG_PADRAO.taxas, ...(opcoes.taxas || {}) } };
    const banco = extrato.lancamentos.map((l) => ({ ...l }));
    const datas = banco.map((b) => b.data).sort();
    // período: o do extrato, se ele disser; senão, o mês inteiro quando todos os lançamentos são do mesmo mês
    let inicio = opcoes.inicio || (extrato.periodo && extrato.periodo.inicio) || datas[0], fim = opcoes.fim || (extrato.periodo && extrato.periodo.fim) || datas[datas.length - 1];
    if (!opcoes.fim && !extrato.periodo && datas[0].slice(0, 7) === datas[datas.length - 1].slice(0, 7)) {
      inicio = `${datas[0].slice(0, 7)}-01`; fim = U.somarDias(`${U.somarDias(`${datas[0].slice(0, 7)}-28`, 4).slice(0, 7)}-01`, -1);
    }
    const porId = Object.fromEntries(contas.map((c) => [c.id, c]));

    // ---------- o que a planilha diz que deveria aparecer no banco ----------
    const esperados = [], futuros = [], foraDoBanco = [], anteriores = [];
    const dentro = (d) => U.difDias(d, inicio) >= -2 && U.difDias(d, fim) <= 0; // depósitos da maquininha previstos dentro do extrato
    for (const c of contas) {
      if (ehDinheiro(c)) { foraDoBanco.push(c.id); continue; }
      if (ehDebito(c)) {
        const d = U.somarDiasUteis(c.dataVenda || c.vencimento, cfg.prazoDebitoDiasUteis);
        (dentro(d) ? esperados : U.difDias(d, fim) > 0 ? futuros : anteriores).push({ contas: [c.id], tipo: 'debito', data: d, bruto: c.valor, liquido: c.valor - U.taxa(c.valor, cfg.taxas.debito), venda: c.dataVenda, conta: c });
        continue;
      }
      if (ehCredito(c)) {
        const n = c.parcelas || 1, base = Math.floor(c.valor / n), resto = c.valor - base * n, perc = n > 1 ? cfg.taxas.parcelado : cfg.taxas.credito;
        for (let k = 1; k <= n; k++) {
          const bruto = base + (k === 1 ? resto : 0), d = U.proximoDiaUtil(U.somarDias(c.dataVenda, cfg.prazoCreditoDias * k));
          const e = { contas: [c.id], tipo: n > 1 ? 'parcela' : 'credito', parcela: k, de: n, data: d, bruto, liquido: bruto - U.taxa(bruto, perc), conta: c };
          (dentro(d) ? esperados : U.difDias(d, fim) > 0 ? futuros : anteriores).push(e);
        }
        continue;
      }
      const sinal = c.tipo === 'pagar' ? -1 : 1, d = c.vencimento || c.dataVenda;
      const e = { contas: [c.id], tipo: 'simples', data: d, bruto: sinal * c.valor, liquido: sinal * c.valor, conta: c };
      (d && U.difDias(d, fim) > 0 && !pago(c) ? futuros : esperados).push(e);
    }
    esperados.forEach((e, i) => { e.k = i; });

    const conciliados = [], bLivre = new Set(banco.map((b) => b.id)), eLivre = new Set(esperados.map((e) => e.k));
    const B = Object.fromEntries(banco.map((b) => [b.id, b]));
    const simNome = criarComparador(contas);
    const nomeSim = (b, e) => simNome(b.historico, e.conta);
    const docBate = (b, e) => { const n = (e.conta.documento || '').match(/\d{3,}/g); return !!n && n.some((x) => new RegExp(`\\b0*${x.replace(/^0+/, '')}\\b`).test(b.historico + ' ' + b.documento)); };
    const recusado = (bs, es) => (cfg.recusados || []).some((r) => r.banco.slice().sort().join() === bs.map((b) => b.id).sort().join() && r.contas.slice().sort().join() === [...new Set(es.flatMap((e) => e.contas))].sort().join());
    function registrar(bs, es, tipo, status, detalhe, extra = {}) {
      if (extra.origem !== 'pessoa' && recusado(bs, es)) return false; // a pessoa desfez esse par
      bs.forEach((b) => bLivre.delete(b.id)); es.forEach((e) => eLivre.delete(e.k));
      const somaB = bs.reduce((a, b) => a + b.valor, 0), somaE = es.reduce((a, e) => a + e.bruto, 0);
      conciliados.push({ banco: bs.map((b) => b.id), contas: [...new Set(es.flatMap((e) => e.contas))], tipo, status, origem: extra.origem || 'regras',
        diferenca: somaB - somaE, detalhe, parcela: es[0].parcela ? `${es[0].parcela}/${es[0].de}` : undefined, esperados: es.map((e) => e.k), ...extra });
    }
    const livresB = () => banco.filter((b) => bLivre.has(b.id));
    const doBanco = (b) => ehDoBanco(b.historico);
    const livresE = (f) => esperados.filter((e) => eLivre.has(e.k) && (!f || f(e)));

    // ---------- 0. pares já decididos pela pessoa ou sugeridos pela IA (e conferidos) ----------
    for (const f of cfg.fixos || []) {
      const bs = f.banco.map((id) => B[id]).filter((b) => b && bLivre.has(b.id));
      if (bs.length !== f.banco.length) continue;
      const dataRef = bs[0].data, es = [];
      for (const id of f.contas) {
        const op = livresE((e) => e.contas.includes(id) && !es.includes(e)).sort((x, y) => Math.abs(U.difDias(dataRef, x.data)) - Math.abs(U.difDias(dataRef, y.data)));
        if (op.length) es.push(op[0]);
      }
      if (es.length !== f.contas.length) continue;
      registrar(bs, es, f.tipo, f.origem === 'pessoa' ? 'confirmado' : 'sugestao', f.detalhe, { origem: f.origem, regra: f.origem === 'ia' ? 'sugestão da IA' : 'confirmado pela pessoa', falta: f.falta });
    }

    // ---------- 1. valor igual, mesma data (e o líquido certo da maquininha) ----------
    function casarIguais(janela, rotulo) {
      const pares = [];
      for (const b of livresB()) for (const e of livresE((e) => e.tipo !== 'debito')) {
        if (b.valor !== e.liquido) continue;
        const dd = U.difDias(b.data, e.data); if (dd < janela[0] || dd > janela[1]) continue;
        const nome = nomeSim(b, e), doc = docBate(b, e);
        const nomesDiferentes = U.temNome(b.historico) && e.conta.nome && !/consumidor|balc[aã]o/i.test(e.conta.nome) && e.tipo === 'simples' && nome === 0 && !doc;
        if (nomesDiferentes && dd !== 0) continue; // fora da data e com outro nome: não é o mesmo
        pares.push({ b, e, dd, nome, doc, nomesDiferentes });
      }
      const pontos = (p) => (p.doc ? 3 : 0) + p.nome * 2 - Math.abs(p.dd) * 0.1;
      pares.sort((x, y) => pontos(y) - pontos(x) || x.e.k - y.e.k);
      const iguais = (x, y) => x.e.conta.nome === y.e.conta.nome && x.e.bruto === y.e.bruto && x.e.data === y.e.data;
      for (const p of pares) {
        if (!bLivre.has(p.b.id) || !eLivre.has(p.e.k)) continue;
        const rivaisE = pares.filter((q) => q !== p && q.b === p.b && eLivre.has(q.e.k));
        const rivaisB = pares.filter((q) => q !== p && q.e === p.e && bLivre.has(q.b.id));
        const empate = [...rivaisE, ...rivaisB].filter((q) => Math.abs(pontos(q) - pontos(p)) < 0.3);
        const gemeos = livresE((e) => e !== p.e && e.liquido === p.b.valor && e.tipo !== 'debito' && U.difDias(p.b.data, e.data) >= cfg.janelaDias[0] && U.difDias(p.b.data, e.data) <= cfg.janelaDias[1] && !iguais({ e }, p));
        const desempateNome = gemeos.length > 0 && !empate.length;
        if (empate.length && !empate.every((q) => iguais(q, p) || q.b.valor === p.b.valor && q.b.historico === p.b.historico && q.b.data === p.b.data)) continue; // ambíguo: fica para depois
        if (desempateNome && !cfg.heuristicas) continue; // decidido só pelo nome: com IA, a IA decide
        const e = p.e, tipo = e.tipo === 'credito' ? 'credito_taxa' : e.tipo === 'parcela' ? 'parcela' : desempateNome ? 'empate_valor' : !U.temNome(p.b.historico) && e.conta.tipo === 'receber' ? 'sem_nome' : p.dd === 0 ? 'exato' : 'data_diferente';
        let detalhe;
        if (tipo === 'credito_taxa') detalhe = `Venda no crédito de ${U.br(e.conta.dataVenda)} (${U.reais(e.bruto)}), paga em ${U.br(p.b.data)} menos ${pct(cfg.taxas.credito)} de taxa (${U.reais(e.bruto - e.liquido)}).`;
        else if (tipo === 'parcela') detalhe = `Parcela ${e.parcela} de ${e.de} da venda de ${U.reais(e.conta.valor)} (${U.br(e.conta.dataVenda)}): ${U.reais(e.bruto)} menos ${pct(cfg.taxas.parcelado)} (${U.reais(e.bruto - e.liquido)}).`;
        else if (tipo === 'empate_valor') detalhe = `Havia ${gemeos.length + 1} contas de ${U.reais(Math.abs(e.bruto))} perto dessa data; o nome no banco aponta para ${e.conta.nome}.`;
        else if (tipo === 'sem_nome') detalhe = `O banco não traz o nome de quem pagou, mas ${U.reais(e.bruto)} é o único valor assim perto de ${U.br(e.data)}.`;
        else if (tipo === 'exato') detalhe = 'Mesmo valor e mesma data.';
        else detalhe = `Mesmo valor; previsto para ${U.br(e.data)}${U.diaUtil(e.data) ? '' : ' (fim de semana ou feriado)'}, ${p.dd > 0 ? 'entrou' : 'saiu'} em ${U.br(p.b.data)}.`;
        if (p.nomesDiferentes && tipo === 'exato') detalhe = `Mesmo valor e mesma data, mas o nome no banco é outro (${p.b.historico}). Confira quem pagou.`;
        const status = tipo === 'empate_valor' || tipo === 'sem_nome' || p.nomesDiferentes ? 'sugestao' : 'automatico';
        registrar([p.b], [e], tipo, status, detalhe, { regra: rotulo });
      }
    }
    const repetir = (f) => { let n; do { n = conciliados.length; f(); } while (conciliados.length > n); };
    repetir(() => casarIguais([0, 0], 'valor e data iguais'));

    // ---------- 2. lotes do débito: a maquininha junta as vendas do dia e desconta a taxa ----------
    for (const b of livresB()) {
      if (b.valor <= 0) continue;
      const cands = livresE((e) => e.tipo === 'debito' && Math.abs(U.difDias(b.data, e.data)) <= 1);
      const porDia = {}; cands.forEach((e) => (porDia[e.venda] = porDia[e.venda] || []).push(e));
      let achou = null;
      for (const [dia, es] of Object.entries(porDia)) {
        const bruto = es.reduce((a, e) => a + e.bruto, 0), liq = bruto - U.taxa(bruto, cfg.taxas.debito);
        if (Math.abs(liq - b.valor) <= 1) { achou = { es, dia, bruto, completo: true }; break; }
      }
      if (!achou) { // nem todas as vendas do dia entraram nesse depósito: procura o subconjunto que fecha
        for (const [dia, es] of Object.entries(porDia)) {
          const sol = subconjuntos(es, (s) => { const br = s.reduce((a, e) => a + e.bruto, 0); return Math.abs(br - U.taxa(br, cfg.taxas.debito) - b.valor) <= 1; }, 12);
          if (sol.length === 1) { achou = { es: sol[0], dia, bruto: sol[0].reduce((a, e) => a + e.bruto, 0), completo: false }; break; }
        }
      }
      if (achou) {
        const { es, dia, bruto } = achou;
        registrar([b], es, 'lote_debito', achou.completo ? 'automatico' : 'sugestao',
          `${es.length} ${es.length > 1 ? 'vendas' : 'venda'} no débito de ${U.br(dia)} (${U.reais(bruto)}) ${es.length > 1 ? 'depositadas juntas' : 'depositada'} em ${U.br(b.data)}, menos ${pct(cfg.taxas.debito)} de taxa (${U.reais(bruto - b.valor)}).` +
          (achou.completo ? '' : ' Outras vendas do mesmo dia ficaram fora deste depósito.'), { regra: 'lote do débito' });
      }
    }

    // ---------- 3. mesmo valor, alguns dias antes ou depois ----------
    repetir(() => casarIguais(cfg.janelaDias, 'mesmo valor perto da data'));

    // ---------- 4. multa e juros, desconto (precisa do nome ou do número do documento) ----------
    {
      const pares = [];
      for (const b of livresB().filter((x) => !doBanco(x))) for (const e of livresE((e) => e.tipo === 'simples')) {
        if (Math.sign(b.valor) !== Math.sign(e.bruto) || b.valor === e.bruto) continue;
        if (livresE((x) => x.liquido === b.valor && U.difDias(b.data, x.data) >= cfg.janelaDias[0] && U.difDias(b.data, x.data) <= cfg.janelaDias[1]).length) continue; // há conta com o valor exato: não é multa nem desconto
        const nome = nomeSim(b, e), doc = docBate(b, e); if (nome < cfg.nomeMinimo && !doc) continue;
        const dias = U.difDias(b.data, e.data), vb = Math.abs(b.valor), ve = Math.abs(e.bruto);
        if (vb > ve && dias > 0) {
          const max = U.taxa(ve, cfg.multaMax) + Math.round(ve * cfg.jurosMesMax / 100 * dias / 30) + 1;
          if (vb - ve <= max) pares.push({ b, e, tipo: 'multa_juros', dias, nome, doc });
        } else if (vb < ve && dias <= 0 && (e.conta.tipo === 'pagar' || /boleto/i.test(e.conta.forma)) && (ve - vb) <= U.taxa(ve, cfg.descontoMax) && !U.pareceDigitacao(vb, ve)) pares.push({ b, e, tipo: 'desconto', dias, nome, doc });
      }
      pares.sort((x, y) => (y.doc - x.doc) || (y.nome - x.nome));
      for (const p of pares) {
        if (!bLivre.has(p.b.id) || !eLivre.has(p.e.k)) continue;
        if (pares.some((q) => q !== p && (q.b === p.b && eLivre.has(q.e.k) || q.e === p.e && bLivre.has(q.b.id)) && q.doc === p.doc && Math.abs(q.nome - p.nome) < 0.2)) continue;
        const vb = Math.abs(p.b.valor), ve = Math.abs(p.e.bruto), dif = vb - ve;
        let detalhe;
        if (p.tipo === 'multa_juros') {
          const multa = Math.min(dif, U.taxa(ve, cfg.multaMax)), juros = dif - multa;
          detalhe = `${U.reais(ve)} ${p.e.conta.tipo === 'pagar' ? 'pago' : 'recebido'} ${p.dias} ${p.dias === 1 ? 'dia' : 'dias'} depois do vencimento: multa de ${U.reais(multa)}${juros ? ` e juros de ${U.reais(juros)}` : ''}.`;
        } else detalhe = `${U.reais(ve)} ${p.e.conta.tipo === 'pagar' ? 'pago' : 'recebido'} ${-p.dias ? `${-p.dias} ${-p.dias === 1 ? 'dia' : 'dias'} antes do vencimento` : 'no vencimento'} com desconto de ${U.reais(-dif)} (${(Math.round(-dif / ve * 1000) / 10).toString().replace('.', ',')}%).`;
        registrar([p.b], [p.e], p.tipo, 'automatico', detalhe, { regra: p.tipo === 'desconto' ? 'desconto' : 'multa e juros' });
      }
    }

    // ---------- 5. heurísticas de nomes (só sem IA) ----------
    if (cfg.heuristicas) aplicarHeuristicas({ cfg, livresB: () => livresB().filter((x) => !doBanco(x)), livresE, nomeSim, docBate, registrar, bLivre, eLivre });

    return finalizar({ cfg, extrato, banco, B, contas, porId, esperados, futuros, anteriores, foraDoBanco, conciliados, bLivre, eLivre, inicio, fim });
  }

  /** Compara o histórico do banco com uma conta da planilha (0 a 1). Palavras que aparecem em muitos nomes da planilha valem pouco;
      a descrição ("Serviço", "Conta de água") só ajuda quando o nome já bateu. */
  function criarComparador(contas) {
    const nomes = [...new Set(contas.map((c) => c.nome).filter(Boolean))], df = {};
    for (const n of nomes) for (const t of new Set(U.tokensConta(n))) df[t] = (df[t] || 0) + 1;
    const comuns = new Set(Object.keys(df).filter((t) => df[t] >= 3));
    return (h, c) => {
      if (!c.nome || /consumidor|balc[aã]o/i.test(c.nome)) return 0;
      const s = U.semelhanca(h, c.nome, comuns); return s > 0 ? Math.max(s, U.semelhanca(h, textoConta(c), comuns)) : 0;
    };
  }
  /** Lançamentos que são do próprio banco (tarifa, IOF, rendimento, estorno da maquininha): nunca pagam conta da planilha. */
  const ehDoBanco = (historico) => /TARIFA|\bTAR\b|CESTA|PACOTE SERV|\bIOF\b|RENDIMENTO|APLIC|ESTORNO|CONTESTA|CHARGEBACK/.test(U.semAcento(historico).toUpperCase());

  /** Subconjuntos de 2+ itens que satisfazem o teste (busca limitada). */
  function subconjuntos(itens, teste, maxItens = 6, maxTam = 5) {
    const lista = itens.slice(0, maxItens), sols = [];
    const n = lista.length;
    for (let mask = 1; mask < (1 << n); mask++) {
      let bits = 0; for (let m = mask; m; m &= m - 1) bits++;
      if (bits < 2 && n > 1 || bits > Math.max(maxTam, 1)) continue;
      const s = lista.filter((_, i) => mask & (1 << i));
      if (teste(s)) { sols.push(s); if (sols.length > 3) break; }
    }
    return sols;
  }

  function aplicarHeuristicas({ cfg, livresB, livresE, nomeSim, docBate, registrar }) {
    const ok = (b, e) => nomeSim(b, e) >= cfg.nomeMinimo || docBate(b, e);
    /** Entre vários candidatos, fica com o de nome claramente melhor (ou o único). */
    const melhor = (b, cands) => {
      if (cands.length <= 1) return cands[0];
      const s = cands.map((e) => ({ e, s: nomeSim(b, e) + (docBate(b, e) ? 1 : 0) })).sort((x, y) => y.s - x.s);
      return s[0].s - s[1].s >= 0.1 ? s[0].e : null;
    };
    // empates de valor que sobraram: decide pelo nome
    for (const b of livresB()) {
      const cands = livresE((e) => e.liquido === b.valor && e.tipo !== 'debito' && U.difDias(b.data, e.data) >= cfg.janelaDias[0] && U.difDias(b.data, e.data) <= cfg.janelaDias[1]);
      if (cands.length < 2) continue;
      const comNome = cands.map((e) => ({ e, s: nomeSim(b, e) })).sort((x, y) => y.s - x.s);
      if (comNome[0].s >= cfg.nomeMinimo && comNome[0].s - comNome[1].s >= 0.3)
        registrar([b], [comNome[0].e], 'empate_valor', 'sugestao', `Havia ${cands.length} lançamentos de ${U.reais(Math.abs(b.valor))}; o nome no banco aponta para ${comNome[0].e.conta.nome}.`, { regra: 'semelhança de nomes' });
    }
    // pagamento agrupado: um lançamento no banco paga várias contas da mesma pessoa
    for (const b of livresB()) {
      const cands = livresE((e) => e.tipo === 'simples' && Math.sign(e.bruto) === Math.sign(b.valor) && ok(b, e) && U.difDias(b.data, e.data) >= -35 && U.difDias(b.data, e.data) <= 10);
      if (cands.length < 2) continue;
      const sols = subconjuntos(cands, (s) => Math.abs(s.reduce((a, e) => a + e.bruto, 0) - b.valor) <= 1, 8, 5);
      if (sols.length === 1) {
        const s = sols[0];
        const lista = s.map((e) => `${e.conta.documento || e.conta.id} (${U.reais(Math.abs(e.bruto))})`).join(' + ');
        registrar([b], s, 'agrupado', 'sugestao', b.valor > 0 ? `${s[0].conta.nome} pagou ${s.length} contas num lançamento só: ${lista}.` : `${s.length} contas de ${s[0].conta.nome} pagas num lançamento só: ${lista}.`, { regra: 'semelhança de nomes' });
      }
    }
    // erro de digitação: mesmo fornecedor e data, valor parecido
    for (const b of livresB()) {
      const cands = livresE((e) => e.tipo === 'simples' && Math.sign(e.bruto) === Math.sign(b.valor) && ok(b, e) && Math.abs(U.difDias(b.data, e.data)) <= 3 &&
        (U.pareceDigitacao(b.valor, e.bruto) && Math.abs(Math.abs(b.valor) - Math.abs(e.bruto)) <= Math.abs(e.bruto) * 0.5 || Math.abs(Math.abs(b.valor) - Math.abs(e.bruto)) <= Math.abs(e.bruto) * 0.03));
      const e = melhor(b, cands); if (!e) continue;
      const dig = U.pareceDigitacao(b.valor, e.bruto);
      registrar([b], [e], 'divergencia', 'sugestao', `O banco mostra ${U.reais(Math.abs(b.valor))} e a planilha diz ${U.reais(Math.abs(e.bruto))}${dig ? ': parece erro de digitação. Corrija a planilha.' : '. Confira qual está certo.'}`, { regra: 'semelhança de nomes' });
    }
    // pagamento parcial
    for (const b of livresB()) {
      const cands = livresE((e) => e.tipo === 'simples' && Math.sign(e.bruto) === Math.sign(b.valor) && ok(b, e) && Math.abs(b.valor) < Math.abs(e.bruto) && Math.abs(b.valor) >= Math.abs(e.bruto) * 0.05 && U.difDias(b.data, e.data) >= -10 && U.difDias(b.data, e.data) <= 30);
      const e = melhor(b, cands); if (!e) continue;
      const falta = Math.abs(e.bruto) - Math.abs(b.valor);
      registrar([b], [e], 'parcial', 'sugestao', b.valor > 0 ? `${e.conta.nome} pagou ${U.reais(Math.abs(b.valor))} de ${U.reais(Math.abs(e.bruto))}. Faltam ${U.reais(falta)} para receber.` : `Foram pagos ${U.reais(Math.abs(b.valor))} de ${U.reais(Math.abs(e.bruto))} para ${e.conta.nome}. Faltam ${U.reais(falta)}.`, { regra: 'semelhança de nomes', falta });
    }
  }

  // ---------- depois do casamento: pendências, parcelas futuras e a ponte do saldo ----------
  function finalizar(ctx) {
    const { cfg, extrato, banco, B, contas, porId, esperados, futuros, conciliados, bLivre, eLivre, fim } = ctx;
    const conciliadas = new Set(conciliados.flatMap((m) => m.contas));
    const soNoBanco = banco.filter((b) => bLivre.has(b.id)).map((b) => classificarBanco(b, contas));
    const soNaPlanilha = [];
    const pendentesE = esperados.filter((e) => eLivre.has(e.k));
    for (const e of pendentesE) {
      const c = e.conta; if (soNaPlanilha.some((p) => p.id === c.id)) continue;
      const gemea = contas.find((o) => o !== c && conciliadas.has(o.id) && o.tipo === c.tipo && o.valor === c.valor && U.semAcento(o.nome).toLowerCase() === U.semAcento(c.nome).toLowerCase() && (o.vencimento || o.dataVenda) === (c.vencimento || c.dataVenda));
      let situacao, motivo, acao;
      if (gemea) { situacao = 'duplicado'; motivo = `Repete ${gemea.id} (${c.nome}, ${U.reais(c.valor)}, ${U.br(c.vencimento || c.dataVenda)}), e o banco só tem um lançamento.`; acao = 'Conferir e apagar a linha duplicada.'; }
      else if (c.tipo === 'receber') {
        situacao = 'nao_recebido';
        if (e.tipo === 'debito' || e.tipo === 'credito' || e.tipo === 'parcela') { motivo = `A maquininha deveria ter depositado ${U.reais(e.liquido)} perto de ${U.br(e.data)} e não depositou.`; acao = 'Conferir no extrato da maquininha.'; }
        else { motivo = `${c.nome || 'O cliente'} ${U.difDias(e.data, fim) <= 0 ? `tinha vencimento em ${U.br(e.data)}` : `vence em ${U.br(e.data)}`} e o valor não entrou no banco.`; acao = U.difDias(e.data, fim) < 0 ? 'Cobrar o cliente.' : 'Acompanhar o recebimento.'; }
      } else if (pago(c)) { situacao = 'pagamento_nao_encontrado'; motivo = `Está marcado como pago, mas nenhum débito de ${U.reais(c.valor)} saiu da conta.`; acao = 'Conferir se foi pago por outra conta ou se ficou pendente.'; }
      else { situacao = 'em_aberto'; motivo = `Venceu em ${U.br(e.data)} e não foi pago.`; acao = 'Pagar ou renegociar.'; }
      soNaPlanilha.push({ id: c.id, situacao, motivo, acao, valor: e.bruto, esperado: e.k });
    }
    const parciais = [];
    for (const m of conciliados.filter((x) => x.tipo === 'parcial')) { const vb = Math.abs(m.banco.reduce((a, id) => a + B[id].valor, 0)); parciais.push({ conta: m.contas[0], recebido: vb, falta: porId[m.contas[0]].valor - vb }); }
    const parcelasFuturas = {};
    for (const f of futuros) if (f.tipo === 'parcela' || f.tipo === 'credito') {
      const x = parcelasFuturas[f.conta.id] = parcelasFuturas[f.conta.id] || { conta: f.conta.id, proximas: [] };
      x.proximas.push({ data: f.data, liquido: f.liquido, parcela: f.parcela ? `${f.parcela}/${f.de}` : '1/1' });
    }
    const aVencer = futuros.filter((f) => f.tipo === 'simples').map((f) => ({ conta: f.conta.id, data: f.data, valor: f.bruto }));

    // ponte: saldo inicial + o que a planilha previa para o período -> saldo final do banco
    const previsto = esperados.reduce((a, e) => a + e.bruto, 0);
    const ponte = {}; const somar = (k, v) => { if (v) ponte[k] = (ponte[k] || 0) + v; };
    for (const m of conciliados) {
      const k = { lote_debito: 'Taxas da maquininha', credito_taxa: 'Taxas da maquininha', parcela: 'Taxas da maquininha', multa_juros: 'Multa e juros', desconto: 'Descontos',
        parcial: 'Pagamentos parciais', divergencia: 'Valores digitados diferentes' }[m.tipo] || 'Outras diferenças';
      somar(k, m.diferenca);
    }
    for (const p of soNoBanco) somar(p.grupo, B[p.id].valor);
    for (const p of soNaPlanilha) somar({ duplicado: 'Lançamentos duplicados na planilha', nao_recebido: 'Não recebidos', pagamento_nao_encontrado: 'Pagamentos não encontrados no banco', em_aberto: 'Contas em aberto' }[p.situacao], -p.valor);
    const saldoInicial = extrato.saldoInicial, saldoFinal = extrato.saldoFinal;
    const somaBanco = banco.reduce((a, b) => a + b.valor, 0);
    const resumo = {
      saldoInicial, saldoFinal, somaBanco, saldoConfere: saldoInicial != null && saldoFinal != null ? saldoInicial + somaBanco === saldoFinal : null,
      saldoPrevistoPlanilha: saldoInicial != null ? saldoInicial + previsto : null,
      ponte: Object.entries(ponte).map(([item, valor]) => ({ item, valor })).sort((a, b) => a.valor - b.valor),
      lancamentosBanco: banco.length, conciliadosBanco: banco.length - soNoBanco.length,
      percentual: Math.round((banco.length - soNoBanco.length) / banco.length * 1000) / 10,
      sugestoes: conciliados.filter((m) => m.status === 'sugestao').length,
      taxasMaquininha: -(ponte['Taxas da maquininha'] || 0),
      faltaReceber: soNaPlanilha.filter((p) => p.situacao === 'nao_recebido').reduce((a, p) => a + p.valor, 0) + parciais.reduce((a, p) => a + p.falta, 0)
    };
    resumo.ponteFecha = resumo.saldoPrevistoPlanilha != null && saldoFinal != null ? resumo.saldoPrevistoPlanilha + resumo.ponte.reduce((a, p) => a + p.valor, 0) === saldoFinal : null;
    return { conciliados, soNoBanco, soNaPlanilha, parciais, parcelasFuturas: Object.values(parcelasFuturas), aVencer, foraDoBanco: ctx.foraDoBanco, resumo, config: cfg,
      periodo: { inicio: ctx.inicio, fim }, _esperados: esperados };
  }

  function classificarBanco(b, contas) {
    const h = U.semAcento(b.historico).toUpperCase(), r = { id: b.id };
    if (/TARIFA|\bTAR\b|CESTA|PACOTE SERV|MANUT.*CONTA|ANUIDADE/.test(h)) Object.assign(r, { grupo: 'Tarifas bancárias', motivo: 'Tarifa cobrada pelo banco, sem lançamento na planilha.', acao: 'Lançar como despesa bancária.' });
    else if (/\bIOF\b|JUROS|ENCARGO|MORA/.test(h) && b.valor < 0) Object.assign(r, { grupo: 'Juros e IOF do banco', motivo: 'Encargo cobrado pelo banco (cheque especial ou atraso).', acao: 'Lançar como despesa financeira e ver por que a conta ficou negativa.' });
    else if (/RENDIMENTO|REND\b|APLIC|RESGATE/.test(h) && b.valor > 0) Object.assign(r, { grupo: 'Rendimentos', motivo: 'Rendimento ou resgate de aplicação da conta.', acao: 'Lançar como receita financeira.' });
    else if (/ESTORNO|CONTESTA|CHARGEBACK|CANCELAMENTO VENDA/.test(h)) {
      const rel = contas.find((c) => c.valor === Math.abs(b.valor) && (ehCredito(c) || ehDebito(c)));
      Object.assign(r, { grupo: 'Estornos de venda', motivo: rel ? `A maquininha descontou ${U.reais(Math.abs(b.valor))}: parece a venda de ${U.br(rel.dataVenda)} (${rel.id}) contestada pelo cliente.` : 'A maquininha descontou uma venda contestada ou cancelada.', acao: 'Lançar o estorno e verificar a contestação com a maquininha.', relacionado: rel ? rel.id : undefined });
    } else if (b.valor > 0) Object.assign(r, { grupo: 'Entradas sem lançamento', motivo: 'Entrou na conta e não há venda ou conta a receber com esse valor.', acao: 'Identificar quem pagou e lançar a receita.' });
    else Object.assign(r, { grupo: 'Saídas sem lançamento', motivo: 'Saiu da conta e não há conta a pagar com esse valor.', acao: 'Identificar a despesa e lançar na planilha.' });
    return r;
  }

  return { conciliar, criarComparador, ehDoBanco, classificarBanco, subconjuntos, CONFIG_PADRAO };
});
