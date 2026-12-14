// ════════════════════════════════════════════════════════════
// fluxo/scripts/orcamento.js — ORÇAMENTO-BASE (puro: sem DOM/DB)
//
// O orçamento-base (cfg.orcamento) é a fonte única do plano:
//   grupo = uma caixinha (ou pró-labore / direto da conta)
//   linha = a composição (Luz, Mercado, Roupas…), com valor por mês,
//           trimestre ou ano, dia (contas com data) e vigência.
// O plano de cada mês é GERADO daqui (gerarItensMes): o total de cada
// caixinha parte da soma das linhas. O Plano permite ajustar um aporte
// específico em orc.ajustesAportes[mes], pela chave estável do grupo ou semana.
// Ajuste do mês (orc.ajustes[mes][linhaId] = {valor} | {pausado}) é
// temporário: muda só aquele mês, nunca o orçamento-base.
// ════════════════════════════════════════════════════════════

const ORC = (function () {
  'use strict';
  const r2 = FX.r2, num = FX.num, EPS = FX.EPS, sa = FX.semAcento;
  const FREQ = { mensal: 1, trimestral: 3, semestral: 6, anual: 12 };
  const FREQ_ROT = { mensal: 'mês', trimestral: 'trimestre', semestral: 'semestre', anual: 'ano' };
  const MODO_ROT = { contas: 'Contas a pagar', semanada: 'Semanada', reserva: 'Juntar', prolabore: 'Pró-labore', direto: 'Direto da conta', receita: 'Receita' };
  const clone = o => JSON.parse(JSON.stringify(o));

  const ativo = (cfg, mes) => !!(cfg && cfg.orcamento && cfg.orcamento.ativoDesde && mes && mes !== 'modelo' && mes >= cfg.orcamento.ativoDesde);
  const mensal = l => r2(num(l.valor) / (FREQ[l.freq] || 1));
  const anual = l => r2(num(l.valor) * 12 / (FREQ[l.freq] || 1));
  // último mês da linha: mesFim, ou início + parcelas − 1
  const fimDe = l => l.mesFim || (l.parcelas && l.mesInicio ? FX.addMes(l.mesInicio, Number(l.parcelas) - 1) : null);
  const vigente = (l, mes) => (!l.mesInicio || mes >= l.mesInicio) && (!fimDe(l) || mes <= fimDe(l));
  const ajusteDe = (orc, mes, id) => ((orc.ajustes || {})[mes] || {})[id] || null;
  const grupo = (orc, id) => orc.grupos.find(g => g.id === id) || null;
  const linha = (orc, id) => orc.linhas.find(l => l.id === id) || null;
  const linhasDe = (orc, gid) => orc.linhas.filter(l => l.grupoId === gid);

  // Valor da linha no mês, já com o ajuste temporário (0 = não entra no mês)
  function valorNoMes(orc, l, mes) {
    if (l.ativo === false || !vigente(l, mes)) return 0;
    const a = ajusteDe(orc, mes, l.id);
    if (a && a.pausado) return 0;
    return a && a.valor != null ? r2(num(a.valor)) : mensal(l);
  }
  function estadoNoMes(orc, l, mes) {
    if (l.ativo === false) return 'desativada';
    if (!vigente(l, mes)) return l.mesInicio && mes < l.mesInicio ? 'futura' : 'encerrada';
    const a = ajusteDe(orc, mes, l.id);
    if (a && a.pausado) return 'pausada';
    if (a && a.valor != null) return 'ajustada';
    return 'ativa';
  }
  function caixinhaDoGrupo(g, contas) {
    if (g.caixinhaId) return (contas || []).find(c => c.id === g.caixinhaId && c.ativa !== false) || null;
    return g.finalidade ? FX.caixinhaPorFinalidade(contas || [], g.entidade, g.finalidade) : null;
  }
  function semanaDoDia(dia, cfg) {
    const s = ((cfg && cfg.semanas) || []).find(x => Number(dia) >= x.ini && Number(dia) <= x.fim);
    return s ? s.n : 1;
  }

  // Semanada: total do mês ÷ semanas. Ajuste feito no meio do mês (data `em`
  // do ajuste mais recente das linhas do grupo): as semanas que já tinham
  // começado ficam com a parte do orçamento-base; o novo total se divide
  // entre as que ainda não começaram (o que já passou não muda). Se todas já
  // começaram, a última absorve a diferença.
  function semanasDoTotal(orc, g, mes, sems, total) {
    const n = sems.length;
    const ls = linhasDe(orc, g.id);
    const base = r2(ls.reduce((t, l) => t + (l.ativo === false || !vigente(l, mes) ? 0 : mensal(l)), 0));
    const ems = ls.map(l => ajusteDe(orc, mes, l.id)).filter(a => a && a.em).map(a => a.em).sort();
    const em = ems.length ? ems[ems.length - 1] : null;
    let fixas = em ? sems.filter(s => s.ini <= em).length : 0;
    if (fixas >= n) fixas = n - 1;
    if (!fixas || Math.abs(total - base) <= EPS) {
      const parte = r2(total / n);
      return sems.map((s, k) => k === n - 1 ? r2(total - parte * (n - 1)) : parte);
    }
    const parteBase = r2(base / n), resto = Math.max(0, r2(total - parteBase * fixas)), m = n - fixas, parte = r2(resto / m);
    return sems.map((s, k) => k < fixas ? parteBase : k === n - 1 ? r2(resto - parte * (m - 1)) : parte);
  }

  // ── GERAR o plano do mês ─────────────────────────────────
  // Itens sem id, cada um com `chave` estável (vira origemItemId 'orc:<chave>'):
  //   g:<grupo>          aporte da caixinha (= soma das linhas do mês)
  //   g:<grupo>:s<n>     aporte da semana n (semanada = soma ÷ semanas)
  //   l:<linha>          conta com data / pró-labore / receita
  //   p:<linha>          conta com data paga pela caixinha de juntar (Consultoria)
  function gerarItensMes(orc, mes, cfg, contas) {
    const out = [];
    const sems = FX.semanas(mes, cfg);
    const aportes = orc.ajustesAportes?.[mes] || {};
    orc.grupos.forEach((g, gi) => {
      const vals = linhasDe(orc, g.id).map(l => ({ l, v: valorNoMes(orc, l, mes) }));
      const total = r2(vals.reduce((t, x) => t + x.v, 0));
      const cx = caixinhaDoGrupo(g, contas);
      const corrente = FX.contaPadrao(contas || [], g.entidade, 'corrente');
      const add = (chave, o, k) => out.push(Object.assign({ chave, grupoId: g.id, entidade: g.entidade, contaId: null, caixinhaId: null,
        categoria: '', dividaId: null, parcelas: null, mesInicio: null, mesFim: null, ordem: gi * 100 + k }, o));
      const addAporte = (chave, dados, k) => {
        const valor = aportes[chave] ?? dados.valor;
        if (valor > EPS) add(chave, { ...dados, tipo: 'aporte', valor, caixinhaId: cx.id }, k);
      };
      const vig = l => l.parcelas && l.mesInicio ? { parcelas: Number(l.parcelas), mesInicio: l.mesInicio, mesFim: fimDe(l) } : {};

      if (g.modo === 'semanada') {
        if (!cx) return;
        semanasDoTotal(orc, g, mes, sems, total).forEach((v, k) => {
          addAporte(`g:${g.id}:s${sems[k].n}`, { dia: sems[k].diaIni, descricao: 'Semanada — semana ' + sems[k].n, valor: v }, k);
        });
        return;
      }
      if ((g.modo === 'contas' || g.modo === 'reserva') && cx)
        addAporte('g:' + g.id, { dia: Number(g.dia) || 1, descricao: cx.nome, valor: total }, 0);
      vals.forEach(({ l, v }, k) => {
        if ((g.modo === 'prolabore' || g.modo === 'receita') && v > EPS)
          add('l:' + l.id, { tipo: g.modo, dia: Number(l.dia) || 1, descricao: l.nome, valor: v, contaId: corrente ? corrente.id : null }, k + 1);
        else if ((g.modo === 'contas' || g.modo === 'direto') && v > EPS && l.dia && (l.freq || 'mensal') === 'mensal')
          add('l:' + l.id, Object.assign({ tipo: 'pagamento', dia: Number(l.dia), descricao: l.nome, valor: v,
            caixinhaId: g.modo === 'contas' && cx ? cx.id : null, categoria: l.categoria || '', dividaId: l.dividaId || null }, vig(l)), k + 1);
        // conta obrigatória paga pela caixinha (pausar a reserva não cancela a parcela)
        const p = l.pagar;
        const pagamento = ajusteDe(orc, mes, l.id)?.valorPagamento ?? p?.valor;
        if (p && l.ativo !== false && vigente(p, mes) && num(pagamento) > EPS)
          add('p:' + l.id, Object.assign({ tipo: 'pagamento', dia: Number(p.dia) || 15, descricao: l.nome, valor: r2(num(pagamento)),
            caixinhaId: cx ? cx.id : null, categoria: l.categoria || '' }, vig(p)), k + 50);
      });
    });
    return out;
  }

  // ── RESUMO (tela Orçamento e folga) ──────────────────────
  // PF: renda = pró-labore (+ receitas PF) · folga = renda − orçamento PF
  // PJ: precisa = custos + pró-labore · folga = entrada média − precisa
  function resumo(orc, mes, opc) {
    opc = opc || {};
    const grupos = orc.grupos.map(g => {
      const linhas = linhasDe(orc, g.id).map(l => ({ linha: l, valor: valorNoMes(orc, l, mes),
        base: l.ativo === false || !vigente(l, mes) ? 0 : mensal(l), estado: estadoNoMes(orc, l, mes),
        anual: anual(l), fim: fimDe(l), parcela: l.parcelas && l.mesInicio && vigente(l, mes) ? FX.difMeses(mes, l.mesInicio) + 1 : null }));
      const total = r2(linhas.reduce((t, x) => t + x.valor, 0)), base = r2(linhas.reduce((t, x) => t + x.base, 0));
      return { grupo: g, linhas, total, base, anual: r2(linhas.filter(x => x.estado !== 'desativada').reduce((t, x) => t + x.anual, 0)) };
    });
    const soma = (f, campo) => r2(grupos.filter(f).reduce((t, x) => t + x[campo || 'total'], 0));
    const ehPro = x => x.grupo.modo === 'prolabore';
    const pf = {
      renda: soma(x => ehPro(x) || (x.grupo.entidade === 'PF' && x.grupo.modo === 'receita')),
      rendaBase: soma(x => ehPro(x) || (x.grupo.entidade === 'PF' && x.grupo.modo === 'receita'), 'base'),
      gastos: soma(x => x.grupo.entidade === 'PF' && x.grupo.modo !== 'receita'),
      gastosBase: soma(x => x.grupo.entidade === 'PF' && x.grupo.modo !== 'receita', 'base'),
    };
    pf.folga = r2(pf.renda - pf.gastos); pf.folgaBase = r2(pf.rendaBase - pf.gastosBase);
    pf.ref = r2(pf.renda * (orc.folgaRef != null ? orc.folgaRef : 0.2));
    const receita = opc.receitaPJ != null ? num(opc.receitaPJ) : num(orc.receitaMediaPJ);
    const pj = {
      receita, prolabore: soma(x => ehPro(x)), custos: soma(x => x.grupo.entidade === 'PJ' && !ehPro(x) && x.grupo.modo !== 'receita'),
      custosBase: soma(x => x.grupo.entidade === 'PJ' && !ehPro(x) && x.grupo.modo !== 'receita', 'base'), prolaboreBase: soma(x => ehPro(x), 'base'),
    };
    pj.precisa = r2(pj.custos + pj.prolabore); pj.precisaBase = r2(pj.custosBase + pj.prolaboreBase);
    pj.folga = r2(receita - pj.precisa); pj.folgaBase = r2(receita - pj.precisaBase);
    return { mes, grupos, PF: pf, PJ: pj };
  }

  // Sazonais do orçamento → cfg.sazonais (meta do ano da caixinha)
  function sazonaisCfg(orc) {
    const g = orc.grupos.find(x => x.entidade === 'PF' && x.finalidade === 'sazonais');
    return g ? linhasDe(orc, g.id).filter(l => l.ativo !== false).map(l => ({ nome: l.nome, anual: anual(l) })) : null;
  }

  // ── PRIMEIRO ORÇAMENTO: semente + modelo que já está no banco ──
  // Valores e contas do modelo dela continuam valendo; as decisões de
  // 02/12/2026 (semente) entram por cima: Médico → Médicos nas Sazonais,
  // semanada PF pela composição (R$ 375), Pole Dance 12× de nov/26 a out/27.
  // mapa[id do item do modelo] = chave gerada (null = sai do plano): os meses
  // já criados mantêm os ids dos itens (vínculos com movimentações).
  function doModelo(semente, itensModelo, contas, cfg, dividas, desde) {
    const orc = clone(semente);
    orc.ajustes = {};
    const mapa = {}, usadas = new Set();
    const cxDe = id => (contas || []).find(c => c.id === id) || null;
    const gFin = (ent, f) => orc.grupos.find(g => g.entidade === ent && g.finalidade === f) || null;
    const gCx = (ent, cx) => !cx ? null : orc.grupos.find(g => g.entidade === ent && g.caixinhaId === cx.id) || (cx.finalidade ? gFin(ent, cx.finalidade) : null);
    const slug = t => sa(t).replace(/[^a-z0-9]+/g, '').slice(0, 14);
    const novoGrupo = o => { const g = Object.assign({ id: 'g_' + slug(o.nome) + '_' + o.entidade.toLowerCase() }, o); orc.grupos.push(g); return g; };
    const novaLinha = o => { let id = 'l_' + slug(o.nome), k = 1; while (linha(orc, id)) id = 'l_' + slug(o.nome) + (++k);
      const l = Object.assign({ id, freq: 'mensal' }, o); orc.linhas.push(l); return l; };
    orc.linhas.forEach(l => {   // dívida da semente (pelo nome) → id real
      if (!l.divida) return;
      const d = (dividas || []).find(x => sa(x.nome).includes(sa(l.divida)));
      if (d) l.dividaId = d.id;
      delete l.divida;
    });
    const ativos = (itensModelo || []).filter(i => !i.avulso && !(i.mesFim && desde && i.mesFim < desde));
    const achar = (g, i) => orc.linhas.find(l => l.grupoId === g.id && !usadas.has(l.id) && (
      (i.dividaId && l.dividaId === i.dividaId) || sa(l.nome) === sa(i.descricao) ||
      (g.modo === 'prolabore' ? Number(l.dia) === Number(i.dia) : !!(i.categoria && l.categoria && sa(l.categoria) === sa(i.categoria)))));
    const diaAporte = {};
    for (const i of ativos) {
      const cx = cxDe(i.caixinhaId), ent = i.entidade;
      if (i.tipo === 'aporte') {
        let g = gCx(ent, cx);
        if (!g && cx) {
          g = novoGrupo({ entidade: ent, nome: cx.nome, modo: 'reserva', caixinhaId: cx.id, dia: Number(i.dia) || 1 });
          usadas.add(novaLinha({ grupoId: g.id, nome: i.descricao, valor: num(i.valor) }).id);
        }
        if (!g) { mapa[i.id] = null; continue; }
        if (g.modo !== 'semanada' && !diaAporte[g.id]) { diaAporte[g.id] = true; g.dia = Number(i.dia) || g.dia; }
        mapa[i.id] = g.modo === 'semanada' ? `g:${g.id}:s${semanaDoDia(i.dia, cfg)}` : 'g:' + g.id;
        continue;
      }
      if (ent === 'PF' && i.tipo === 'pagamento' && ['medico', 'medicos'].includes(sa(i.categoria || i.descricao)) && !cx?.finalidade?.startsWith('saz')) {
        mapa[i.id] = null; continue;   // virou "Médicos" nas Sazonais
      }
      let g;
      if (i.tipo === 'prolabore') g = orc.grupos.find(x => x.modo === 'prolabore') || novoGrupo({ entidade: 'PJ', nome: 'Pró-labore', modo: 'prolabore' });
      else if (i.tipo === 'receita') g = orc.grupos.find(x => x.entidade === ent && x.modo === 'receita') || novoGrupo({ entidade: ent, nome: 'Receitas', modo: 'receita' });
      else if (cx) g = gCx(ent, cx) || novoGrupo(Object.assign({ entidade: ent, nome: cx.nome, modo: 'contas', dia: Number(i.dia) || 1 },
        cx.finalidade ? { finalidade: cx.finalidade } : { caixinhaId: cx.id }));
      else g = orc.grupos.find(x => x.entidade === ent && x.modo === 'direto') || novoGrupo({ entidade: ent, nome: 'Direto da conta', modo: 'direto' });
      let l = achar(g, i);
      if (g.modo === 'reserva' || g.modo === 'semanada') {     // conta com data paga pela caixinha
        if (!l) l = novaLinha({ grupoId: g.id, nome: i.descricao, categoria: i.categoria || '', valor: r2(num(i.valor) * (Number(i.parcelas) || 12)), freq: 'anual' });
        l.pagar = Object.assign({ valor: num(i.valor), dia: Number(i.dia) || 15 },
          i.parcelas && i.mesInicio ? { parcelas: Number(i.parcelas), mesInicio: i.mesInicio } : { mesInicio: i.mesInicio || undefined, mesFim: i.mesFim || undefined });
        usadas.add(l.id); mapa[i.id] = 'p:' + l.id;
        continue;
      }
      const vig = { mesInicio: i.mesInicio || undefined, mesFim: i.parcelas ? undefined : i.mesFim || undefined, parcelas: i.parcelas || undefined };
      if (!l) l = novaLinha(Object.assign({ grupoId: g.id, nome: i.descricao, categoria: i.categoria || '', valor: num(i.valor),
        dia: Number(i.dia) || 1, dividaId: i.dividaId || undefined }, vig));
      else {
        Object.assign(l, { valor: num(i.valor), freq: 'mensal', dia: Number(i.dia) || l.dia });
        if (i.dividaId) l.dividaId = i.dividaId;
        if (!l.mesInicio && !l.parcelas && !l.mesFim) Object.assign(l, vig);   // a semente decide a vigência quando tem
      }
      usadas.add(l.id); mapa[i.id] = 'l:' + l.id;
    }
    // contas com data da semente que não estão no modelo dela saem (ela tirou),
    // menos as decisões com parcelas (Pole Dance)
    if (ativos.length) orc.linhas = orc.linhas.filter(l => usadas.has(l.id) || !l.dia || l.parcelas ||
      !['contas', 'direto', 'prolabore', 'receita'].includes((grupo(orc, l.grupoId) || {}).modo));
    // Sazonais: valores do ano que estão na config dela
    const gs = gFin('PF', 'sazonais');
    if (gs && cfg && Array.isArray(cfg.sazonais)) cfg.sazonais.forEach(s => {
      const l = orc.linhas.find(x => x.grupoId === gs.id && sa(x.nome) === sa(s.nome));
      if (l) l.valor = r2(num(s.anual) * (FREQ[l.freq] || 12) / 12);
      else novaLinha({ grupoId: gs.id, nome: s.nome, categoria: s.nome, valor: num(s.anual), freq: 'anual' });
    });
    Object.keys(orc).forEach(k => { if (orc[k] === undefined) delete orc[k]; });
    orc.linhas = orc.linhas.map(l => JSON.parse(JSON.stringify(l)));   // tira campos undefined
    return { orc, mapa };
  }

  // ── SINCRONIZAR um mês com o orçamento ───────────────────
  // existentes = itens do mês · gerados = gerarItensMes · comMov = Set de ids
  // com movimentação · mapa = só na ativação (itens copiados do modelo).
  // Item avulso ou fora do orçamento (criado só neste mês) não é tocado.
  // Item que saiu do orçamento: some se não tem movimentação; senão fica.
  const CAMPOS = ['entidade', 'tipo', 'dia', 'descricao', 'valor', 'contaId', 'caixinhaId', 'categoria', 'dividaId', 'parcelas', 'mesInicio', 'mesFim', 'ordem'];
  const vazio = v => v === null || v === undefined || v === '';
  const igual = (a, b) => (vazio(a) && vazio(b)) || (typeof a === 'number' || typeof b === 'number' ? Math.abs(num(a) - num(b)) < EPS : a === b);
  function planejarSync(existentes, gerados, comMov, mapa) {
    const res = { atualizar: [], inserir: [], remover: [], manter: [] };
    const porChave = {}, sobra = [];
    const chaveDe = i => {
      const o = String(i.origemItemId || '');
      if (o.startsWith('orc:')) return o.slice(4);
      if (mapa && o && Object.prototype.hasOwnProperty.call(mapa, o)) return mapa[o] || '';
      return undefined;
    };
    existentes.forEach(i => {
      if (i.avulso) return;
      const k = chaveDe(i);
      if (k === undefined) return;
      if (k && !porChave[k]) porChave[k] = i; else sobra.push(i);
    });
    gerados.forEach(g => {
      const i = porChave[g.chave];
      if (!i) { res.inserir.push(g); return; }
      delete porChave[g.chave];
      const campos = {};
      CAMPOS.forEach(c => { if (!igual(i[c], g[c])) campos[c] = g[c] === undefined ? null : g[c]; });
      if (i.origemItemId !== 'orc:' + g.chave) campos.origemItemId = 'orc:' + g.chave;
      if (Object.keys(campos).length) res.atualizar.push({ item: i, campos, gerado: g });
    });
    Object.values(porChave).concat(sobra).forEach(i => (comMov.has(i.id) ? res.manter : res.remover).push(i));
    return res;
  }

  // ── GASTOS DO MÊS (tela Gastos — etapa 3, Carol 02/12/2026) ──
  // Cada gasto realizado (classe despesa, competência no mês) cai num grupo
  // do orçamento, nesta ordem: conta do plano (item 'orc:l:'/'orc:p:') →
  // caixinha → categoria de alguma linha → "Fora do orçamento".
  // Limite da categoria = soma das linhas dela no mês (com o ajuste do mês).
  // Grupo anual (todas as linhas por trimestre/semestre/ano: Sazonais, Cursos
  // e investimentos) mostra o ano: usado no ciclo até este mês × soma anual.
  // Nível: âmbar a partir de 85% do limite, vermelho quando passa; sem limite
  // = neutro. Aporte, resgate e fatura não são gasto (são transferências).
  const ehAnual = (orc, g) => { const ls = linhasDe(orc, g.id).filter(l => l.ativo !== false); return ls.length > 0 && ls.every(l => (l.freq || 'mensal') !== 'mensal'); };
  const nivelGasto = (gasto, limite) => !(limite > EPS) ? 'neutro' : gasto > limite + EPS ? 'erro' : gasto >= limite * 0.85 - EPS ? 'alerta' : 'ok';
  const somaV = arr => r2(arr.reduce((t, m) => t + m.valor, 0));
  const vivo = i => !['dispensado', 'reprogramado'].includes(i._status);
  function gastos(orc, entidade, ctx) {
    const { movs, itens, contas, mes, hoje, cfg } = ctx;
    const grupos = orc.grupos.filter(g => g.entidade === entidade && !['prolabore', 'receita'].includes(g.modo));
    const ids = new Set(grupos.map(g => g.id));
    const porItem = {};
    itens.forEach(i => { porItem[i.id] = i; });
    const linhaDoItem = i => {
      const x = String((i && i.origemItemId) || '').match(/^orc:[lp]:(.+)$/);
      const l = x ? linha(orc, x[1]) : null;
      return l && ids.has(l.grupoId) ? l : null;
    };
    const grupoDaCx = {};
    grupos.forEach(g => { const cx = caixinhaDoGrupo(g, contas); if (cx && !grupoDaCx[cx.id]) grupoDaCx[cx.id] = g; });
    const linhaDaCat = (cat, gid) => orc.linhas.find(l => (gid ? l.grupoId === gid : ids.has(l.grupoId)) && l.ativo !== false
      && sa(l.categoria || l.nome) === sa(cat)) || null;
    const nomeCat = l => l.categoria || l.nome;
    // conta do plano → linha: pela chave do orçamento; item antigo (antes do
    // orçamento-base), pela categoria dele dentro do grupo da caixinha
    const linhaDe = i => {
      const l = linhaDoItem(i);
      if (l || !i || i.tipo !== 'pagamento') return l;
      const gi = i.caixinhaId && grupoDaCx[i.caixinhaId];
      return linhaDaCat(i.categoria || i.descricao, gi ? gi.id : null);
    };
    const ciclo = FX.cicloAno(mes, cfg);
    const FORA = '_fora', B = {};
    movs.forEach(m => {
      if (m.entidade !== entidade || m.classe !== 'despesa' || !m.realizado) return;
      const mm = FX.mesDe(m.competencia || m.data), doMes = mm === mes, noAno = mm >= ciclo.inicio && mm <= mes;
      if (!doMes && !noAno) return;
      const li = m.planoItemId ? linhaDe(porItem[m.planoItemId]) : null;
      let g = li ? grupo(orc, li.grupoId) : (m.caixinhaId && grupoDaCx[m.caixinhaId]) || null;
      if (!g) { const l = linhaDaCat(m.categoria); g = l ? grupo(orc, l.grupoId) : null; }
      const l = li || (g ? linhaDaCat(m.categoria, g.id) : null);
      const nome = l ? nomeCat(l) : (m.categoria || 'Outros'), k = sa(nome), gid = g ? g.id : FORA;
      const b = (B[gid] = B[gid] || {}), c = (b[k] = b[k] || { nome, mes: [], ano: [] });
      if (doMes) c.mes.push(m);
      if (noAno) c.ano.push(m);
    });
    const itensMes = FX.itensDoMes(itens, mes, movs, hoje, cfg).filter(i => i.tipo === 'pagamento' && vivo(i));
    const contasDe = (gid, k) => itensMes.filter(i => { const l = linhaDe(i); return l && l.grupoId === gid && sa(nomeCat(l)) === k; });
    const out = grupos.map(g => {
      const anualG = ehAnual(orc, g), ls = linhasDe(orc, g.id).filter(l => l.ativo !== false);
      const cats = {};
      ls.forEach(l => {
        const k = sa(nomeCat(l)), c = (cats[k] = cats[k] || { nome: nomeCat(l), limite: 0, limiteMes: 0, dia: null, linhas: [] });
        c.limite = r2(c.limite + (anualG ? anual(l) : valorNoMes(orc, l, mes)));
        c.limiteMes = r2(c.limiteMes + valorNoMes(orc, l, mes));
        if (l.dia && (c.dia == null || Number(l.dia) < c.dia)) c.dia = Number(l.dia);
        c.linhas.push(l);
      });
      const b = B[g.id] || {};
      Object.keys(b).forEach(k => { if (!cats[k]) cats[k] = { nome: b[k].nome, limite: 0, limiteMes: 0, dia: null, linhas: [] }; });
      const categorias = Object.keys(cats).map(k => {
        const c = cats[k], mv = b[k] || { mes: [], ano: [] };
        const gastoMes = somaV(mv.mes), gastoAno = somaV(mv.ano), gasto = anualG ? gastoAno : gastoMes;
        const contasC = contasDe(g.id, k);
        return { nome: c.nome, limite: c.limite, limiteMes: c.limiteMes, dia: c.dia, linhas: c.linhas, gasto, gastoMes, gastoAno,
          movs: (anualG ? mv.ano : mv.mes).slice().sort((x, y) => y.data.localeCompare(x.data)),
          // conta com data paga no valor certo não é alerta: só passa ou não passa
          nivel: !(c.limite > EPS) ? 'neutro' : contasC.length || g.modo === 'contas' ? (gasto > c.limite + EPS ? 'erro' : 'ok') : nivelGasto(gasto, c.limite),
          contas: contasC, aPagar: contasC.filter(i => FX.PENDENTE(i._status) && i._falta > EPS) };
      }).filter(c => c.limite > EPS || c.gasto > EPS || c.contas.length)
        .sort((x, y) => g.modo === 'contas' ? (x.dia || 99) - (y.dia || 99) || x.nome.localeCompare(y.nome)
          : (y.gasto - x.gasto) || (y.limite - x.limite) || x.nome.localeCompare(y.nome));
      const planejadoMes = r2(ls.reduce((t, l) => t + valorNoMes(orc, l, mes), 0));
      const planejado = anualG ? r2(categorias.reduce((t, c) => t + c.limite, 0)) : planejadoMes;
      const gastoMes = r2(categorias.reduce((t, c) => t + c.gastoMes, 0));
      const gasto = anualG ? r2(categorias.reduce((t, c) => t + c.gastoAno, 0)) : gastoMes;
      return { grupo: g, id: g.id, nome: g.nome, modo: g.modo, caixinha: caixinhaDoGrupo(g, contas), anual: anualG, ciclo: anualG ? ciclo : null,
        planejado, planejadoMes, gasto, gastoMes, categorias,
        nivel: g.modo === 'contas' ? (gasto > planejado + EPS ? 'erro' : 'ok') : nivelGasto(gasto, planejado),
        perto: categorias.filter(c => c.nivel === 'alerta').length, acima: categorias.filter(c => c.nivel === 'erro').length,
        aPagar: [].concat(...categorias.map(c => c.aPagar)).sort((x, y) => x._data.localeCompare(y._data)) };
    }).filter(x => x.planejado > EPS || x.gasto > EPS);
    const bf = B[FORA] || {};
    const fora = Object.keys(bf).map(k => {
      const v = somaV(bf[k].mes);
      return { nome: bf[k].nome, limite: 0, limiteMes: 0, dia: null, linhas: [], gasto: v, gastoMes: v, gastoAno: v,
        movs: bf[k].mes.slice().sort((x, y) => y.data.localeCompare(x.data)), nivel: 'neutro', contas: [], aPagar: [] };
    }).filter(c => c.gastoMes > EPS).sort((x, y) => y.gasto - x.gasto);
    if (fora.length) {
      const v = r2(fora.reduce((t, c) => t + c.gasto, 0));
      out.push({ grupo: null, id: FORA, nome: 'Fora do orçamento', modo: 'fora', caixinha: null, anual: false, ciclo: null, planejado: 0, planejadoMes: 0,
        gasto: v, gastoMes: v, categorias: fora, nivel: 'neutro', perto: 0, acima: 0, aPagar: [] });
    }
    const planejado = r2(out.reduce((t, x) => t + x.planejadoMes, 0)), gasto = r2(out.reduce((t, x) => t + x.gastoMes, 0));
    return { entidade, mes, grupos: out, planejado, gasto, nivel: nivelGasto(gasto, planejado) };
  }

  // ── RESERVAS DO MÊS (tela Reservas — etapa 3) ────────────
  // Uma linha por caixinha que não é semanada (semanada fica em Gastos).
  // Falta guardar = o pendente dos destinos de aporte do Distribuir, então as
  // duas telas sempre batem: contas → guardar na caixinha OU pagar direto da
  // conta; juntar → guardado + gasto direto nas categorias dela.
  // Os seis números: meta do mês · guardado · falta · usado no mês · de
  // meses anteriores · saldo hoje. Caixinha anual: orçamento do ano por
  // categoria (linhas do orçamento) × usado no ano.
  function reservas(orc, P, ctx) {
    const { contas, mes } = ctx, ent = P.entidade;
    const dest = [];
    ((P.distribuicao && P.distribuicao.blocos) || []).forEach(b => b.destinos.forEach(d => {
      if (d.tipo === 'aporte' && d.caixinha && d.modo !== 'semana') dest.push(d);
    }));
    const linhas = (P.caixinhas || []).filter(c => FX.modoCaixinha(c.caixinha) !== 'semana').map(c => {
      const cx = c.caixinha, ds = dest.filter(d => d.caixinha.id === cx.id);
      const s = k => r2(ds.reduce((t, d) => t + (d[k] || 0), 0));
      const pend = ds.filter(d => d.pendente > EPS).sort((a, b) => String(a.data).localeCompare(String(b.data)));
      const g = orc ? orc.grupos.find(x => x.entidade === ent && ['contas', 'reserva'].includes(x.modo) && (caixinhaDoGrupo(x, contas) || {}).id === cx.id) || null : null;
      let categorias = [];
      if (c.anual) {
        const ls = g ? linhasDe(orc, g.id).filter(l => l.ativo !== false) : [], porCat = {};
        ls.forEach(l => { const nome = l.categoria || l.nome, k = sa(nome); porCat[k] = porCat[k] || { nome, anual: 0, usado: 0 }; porCat[k].anual = r2(porCat[k].anual + anual(l)); });
        c.anual.categorias.forEach(x => { const k = sa(x.nome); porCat[k] = porCat[k] || { nome: x.nome, anual: ls.length ? 0 : num(x.anual), usado: 0 }; porCat[k].usado = r2(porCat[k].usado + x.usado); });
        categorias = Object.values(porCat).map(x => Object.assign(x, { resta: r2(x.anual - x.usado) }))
          .sort((a, b) => (b.usado - a.usado) || (b.anual - a.anual));
      }
      const meta = ds.length ? s('planejado') : c.meta, falta = s('pendente');
      const metaAno = c.anual ? c.anual.metaAnual : null;   // a mesma do bloco "No ano"
      return { caixinha: cx, modo: FX.modoCaixinha(cx), grupo: g, meta, guardado: c.transferido, destinado: s('distribuido'), falta,
        usado: c.usado, usadoDireto: c.usadoDireto, anteriores: c.saldoInicio, saldo: c.saldoAtual, conferido: c.conferido,
        anual: c.anual, metaAno, categorias, usos: c.usos, destinos: ds, aPagar: [].concat(...ds.map(d => d.aPagar || [])),
        proximo: pend.length ? pend[0].item : null, ate: pend.length ? pend[pend.length - 1].data : null,
        primeira: ds.length ? ds.map(d => d.data).sort()[0] : null, ok: meta > EPS && falta <= EPS };
    }).filter(r => r.meta > EPS || Math.abs(r.saldo) > EPS || r.usado > EPS)
      .sort((a, b) => (a.primeira || '9999').localeCompare(b.primeira || '9999') || a.caixinha.nome.localeCompare(b.caixinha.nome));
    const datas = linhas.filter(r => r.falta > EPS && r.ate).map(r => r.ate).sort();
    return { entidade: ent, mes, linhas, meta: r2(linhas.reduce((t, r) => t + r.meta, 0)), falta: r2(linhas.reduce((t, r) => t + r.falta, 0)),
      reservado: r2(linhas.reduce((t, r) => t + Math.max(0, r.saldo), 0)), ate: datas.length ? datas[datas.length - 1] : null,
      negativas: linhas.filter(r => r.saldo < -EPS) };
  }

  return { FREQ, FREQ_ROT, MODO_ROT, ativo, mensal, anual, fimDe, vigente, ajusteDe, grupo, linha, linhasDe, valorNoMes, estadoNoMes,
    caixinhaDoGrupo, semanaDoDia, semanasDoTotal, gerarItensMes, resumo, sazonaisCfg, doModelo, planejarSync, gastos, reservas, nivelGasto };
})();

if (typeof module !== 'undefined') module.exports = ORC;
