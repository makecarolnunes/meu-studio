// ════════════════════════════════════════════════════════════
// fluxo/scripts/orcamento.js — ORÇAMENTO-BASE (puro: sem DOM/DB)
//
// O orçamento-base (cfg.orcamento) é a fonte única do plano:
//   grupo = uma caixinha (ou pró-labore / direto da conta)
//   linha = a composição (Luz, Mercado, Roupas…), com valor por mês,
//           trimestre ou ano, dia (contas com data) e vigência.
// O plano de cada mês é GERADO daqui (gerarItensMes): o total de cada
// caixinha é a soma das linhas — nunca digitado à parte.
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

  // ── GERAR o plano do mês ─────────────────────────────────
  // Itens sem id, cada um com `chave` estável (vira origemItemId 'orc:<chave>'):
  //   g:<grupo>          aporte da caixinha (= soma das linhas do mês)
  //   g:<grupo>:s<n>     aporte da semana n (semanada = soma ÷ semanas)
  //   l:<linha>          conta com data / pró-labore / receita
  //   p:<linha>          conta com data paga pela caixinha de juntar (Consultoria)
  function gerarItensMes(orc, mes, cfg, contas) {
    const out = [];
    const sems = FX.semanas(mes, cfg);
    orc.grupos.forEach((g, gi) => {
      const vals = linhasDe(orc, g.id).map(l => ({ l, v: valorNoMes(orc, l, mes) }));
      const total = r2(vals.reduce((t, x) => t + x.v, 0));
      const cx = caixinhaDoGrupo(g, contas);
      const corrente = FX.contaPadrao(contas || [], g.entidade, 'corrente');
      const add = (chave, o, k) => out.push(Object.assign({ chave, grupoId: g.id, entidade: g.entidade, contaId: null, caixinhaId: null,
        categoria: '', dividaId: null, parcelas: null, mesInicio: null, mesFim: null, ordem: gi * 100 + k }, o));
      const vig = l => l.parcelas && l.mesInicio ? { parcelas: Number(l.parcelas), mesInicio: l.mesInicio, mesFim: fimDe(l) } : {};

      if (g.modo === 'semanada') {
        if (!(total > EPS) || !cx) return;
        const n = sems.length, parte = r2(total / n);
        sems.forEach((s, k) => add(`g:${g.id}:s${s.n}`, { tipo: 'aporte', dia: s.diaIni, descricao: 'Semanada — semana ' + s.n,
          valor: k === n - 1 ? r2(total - parte * (n - 1)) : parte, caixinhaId: cx.id }, k));
        return;
      }
      if ((g.modo === 'contas' || g.modo === 'reserva') && cx && total > EPS)
        add('g:' + g.id, { tipo: 'aporte', dia: Number(g.dia) || 1, descricao: cx.nome, valor: total, caixinhaId: cx.id }, 0);
      vals.forEach(({ l, v }, k) => {
        if ((g.modo === 'prolabore' || g.modo === 'receita') && v > EPS)
          add('l:' + l.id, { tipo: g.modo, dia: Number(l.dia) || 1, descricao: l.nome, valor: v, contaId: corrente ? corrente.id : null }, k + 1);
        else if ((g.modo === 'contas' || g.modo === 'direto') && v > EPS && l.dia && (l.freq || 'mensal') === 'mensal')
          add('l:' + l.id, Object.assign({ tipo: 'pagamento', dia: Number(l.dia), descricao: l.nome, valor: v,
            caixinhaId: g.modo === 'contas' && cx ? cx.id : null, categoria: l.categoria || '', dividaId: l.dividaId || null }, vig(l)), k + 1);
        // conta obrigatória paga pela caixinha (pausar a reserva não cancela a parcela)
        const p = l.pagar;
        if (p && l.ativo !== false && vigente(p, mes) && num(p.valor) > EPS)
          add('p:' + l.id, Object.assign({ tipo: 'pagamento', dia: Number(p.dia) || 15, descricao: l.nome, valor: r2(num(p.valor)),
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

  return { FREQ, FREQ_ROT, MODO_ROT, ativo, mensal, anual, fimDe, vigente, ajusteDe, grupo, linha, linhasDe, valorNoMes, estadoNoMes,
    caixinhaDoGrupo, semanaDoDia, gerarItensMes, resumo, sazonaisCfg, doModelo, planejarSync };
})();

if (typeof module !== 'undefined') module.exports = ORC;
