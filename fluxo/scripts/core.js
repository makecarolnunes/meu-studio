// ════════════════════════════════════════════════════════════
// fluxo/scripts/core.js — REGRAS DE CÁLCULO (puras: sem DOM, sem DB)
//
// Princípios (ver fluxo/CLAUDE.md):
//  • Previsto vive no PLANO (fin_plano_itens). Realizado vive nas
//    MOVIMENTAÇÕES (entries, saidas, entradas_pessoal, saidas_pessoal,
//    fin_transferencias). Um item só está "feito" se houver movimentação
//    real ligada a ele — nunca por estar previsto.
//  • Transferência (aporte, resgate, fatura, entre contas) NUNCA é
//    receita nem despesa. Só mexe em saldo de conta.
//  • Compra no cartão = despesa na data da compra (conta = cartão).
//    Pagar a fatura = transferência conta → cartão (não duplica).
//  • Saldo de conta = saldo informado na conciliação + movimentos
//    posteriores. Sem conciliação: só movimentos desde inicioFluxo
//    (sinalizado como "não conferido"). Nunca saldo inventado.
//
// Testado por fluxo/tests/cenarios.js (node fluxo/tests/cenarios.js)
// ════════════════════════════════════════════════════════════

const FX = (function () {
  'use strict';
  const EPS = 0.005;
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const num = v => (v === '' || v == null || isNaN(Number(v))) ? 0 : Number(v);
  // Valor digitado: aceita "1.234,56", "1234,56", "1234.56", "-15,5"
  function parseValor(v) {
    if (typeof v === 'number') return v;
    let t = String(v == null ? '' : v).trim().replace(/R\$\s*/i, '').replace(/\s/g, '');
    if (!t) return NaN;
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');   // "2.000" = dois mil
    return Number(t);
  }

  // ── DATAS ───────────────────────────────────────────────
  function diasNoMes(mes) {
    const [y, m] = String(mes).split('-').map(Number);
    return new Date(y, m, 0).getDate();
  }
  function dataDoDia(mes, dia) {
    const d = Math.min(Math.max(1, Number(dia) || 1), diasNoMes(mes));
    return `${mes}-${String(d).padStart(2, '0')}`;
  }
  const mesDe = data => String(data || '').slice(0, 7);
  const diaDe = data => Number(String(data || '').slice(8, 10)) || 0;
  function addMes(mes, n) {
    let [y, m] = String(mes).split('-').map(Number);
    m += n;
    while (m > 12) { m -= 12; y++; }
    while (m < 1)  { m += 12; y--; }
    return `${y}-${String(m).padStart(2, '0')}`;
  }
  function addDias(data, n) {
    const d = new Date(data + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function difDias(a, b) {
    return Math.round((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 86400000);
  }
  const ultimoDia = mes => dataDoDia(mes, 31);

  // Semanas do mês a partir da config. A última termina no último dia
  // real do mês (28, 29, 30 ou 31).
  function semanas(mes, cfg) {
    const defs = (cfg && cfg.semanas && cfg.semanas.length) ? cfg.semanas
      : [{ n: 1, ini: 1, fim: 8 }, { n: 2, ini: 9, fim: 15 }, { n: 3, ini: 16, fim: 22 }, { n: 4, ini: 23, fim: 31 }];
    const ult = diasNoMes(mes);
    return defs.map((s, i) => {
      const ini = Math.min(s.ini, ult);
      const fim = i === defs.length - 1 ? ult : Math.min(s.fim, ult);
      return { n: s.n, ini: dataDoDia(mes, ini), fim: dataDoDia(mes, fim), diaIni: ini, diaFim: fim,
               label: `${String(ini).padStart(2, '0')} a ${String(fim).padStart(2, '0')}` };
    });
  }
  function semanaDe(data, cfg) {
    const s = semanas(mesDe(data), cfg).find(w => data >= w.ini && data <= w.fim);
    return s ? s.n : null;
  }

  // ── CONTAS ──────────────────────────────────────────────
  function contaPadrao(contas, entidade, tipo) {
    const cands = contas.filter(c => c.entidade === entidade && c.tipo === tipo && c.ativa !== false);
    return cands.find(c => c.padrao) || cands[0] || null;
  }
  function caixinhaPorFinalidade(contas, entidade, finalidade) {
    return contas.find(c => c.entidade === entidade && c.tipo === 'caixinha' && c.finalidade === finalidade && c.ativa !== false) || null;
  }

  // ── NORMALIZAÇÃO DAS MOVIMENTAÇÕES ──────────────────────
  // Converte as 5 fontes num formato único. Nada aqui altera dados.
  //   src = { entries, saidas, entradasPF, saidasPF, transferencias, meta }
  //   meta = { 'tabela:id': {contaId, caixinhaId, planoItemId, dividaId, conciliado, extratoRef} }
  function normalizar(src, contas) {
    const meta = src.meta || {};
    const out = [];
    const id = (cx) => cx ? cx.id : null;
    const pfCorr = id(contaPadrao(contas, 'PF', 'corrente'));
    const pjCorr = id(contaPadrao(contas, 'PJ', 'corrente'));
    const pfCart = id(contaPadrao(contas, 'PF', 'cartao'));
    const pjCart = id(contaPadrao(contas, 'PJ', 'cartao'));
    const pjEsp  = id(contaPadrao(contas, 'PJ', 'especie'));
    const pfEsp  = id(contaPadrao(contas, 'PF', 'especie'));
    const ehCredito = f => /cr[eé]dito/i.test(f || '');
    const ehDinheiro = f => /^dinheiro$/i.test(String(f || '').trim());

    const base = (tabela, r) => {
      const m = meta[`${tabela}:${r.id}`] || {};
      return { key: `${tabela}:${r.id}`, tabela, id: String(r.id), meta: m,
               // '-' = escolha explícita de "nenhum" (desliga a automação para este lançamento)
               caixinhaId: m.caixinhaId && m.caixinhaId !== '-' ? m.caixinhaId : null,
               planoItemId: m.planoItemId && m.planoItemId !== '-' ? m.planoItemId : null,
               semCaixinha: m.caixinhaId === '-', semVinculo: m.planoItemId === '-',
               dividaId: m.dividaId || null, conciliado: !!m.conciliado, extratoRef: m.extratoRef || null,
               vinculoId: m.vinculoId || null, raw: r };
    };

    // PJ — receitas de clientes (Orçamentos / Financeiro)
    (src.entries || []).forEach(e => {
      const b = base('entries', e);
      const realizado = e.status === 'Realizado';
      out.push(Object.assign(b, {
        entidade: 'PJ', natureza: 'entrada', classe: 'receita',
        data: e.dataPag || '', competencia: e.dataPag || '', valor: r2(Math.abs(num(e.valor))),
        contaId: b.meta.contaId || (ehDinheiro(e.forma) && pjEsp) || pjCorr,
        categoria: e.origem || e.tipo || 'Cliente', descricao: e.cliente || '', forma: e.forma || '',
        realizado, afetaSaldo: realizado, origem: 'financeiro',
        dataServ: e.dataServ || '', cliente: e.cliente || '', tipoEntrada: e.tipo || '', auto: !!e.auto,
      }));
    });

    // PJ — saídas (Financeiro). natureza PESSOAL = dinheiro que sai da PJ para a PF.
    const prolaborePJ = new Set();
    (src.saidas || []).forEach(s => {
      const b = base('saidas', s);
      const realizado = s.status === 'Pago' || s.status === 'Realizado';
      const pessoal = String(s.natureza || '').toUpperCase() === 'PESSOAL';
      const ehPro = pessoal && (s.tipo === 'Pró-labore' || s.transferenciaParaMim === true);
      if (ehPro) prolaborePJ.add(String(s.id));
      const credito = ehCredito(s.forma);
      out.push(Object.assign(b, {
        entidade: 'PJ', natureza: 'saida',
        classe: ehPro ? 'prolabore' : (pessoal ? 'retirada' : 'despesa'),
        data: s.dataPag || '', competencia: s.dataCaixa || s.dataPag || '', valor: r2(Math.abs(num(s.valor))),
        contaId: b.meta.contaId || (credito && pjCart) || (ehDinheiro(s.forma) && pjEsp) || pjCorr,
        categoria: s.tipo || 'Outro', descricao: s.obs || s.tipo || '', forma: s.forma || '',
        realizado, afetaSaldo: realizado, origem: 'financeiro', natPJ: s.natureza || 'PROFISSIONAL',
      }));
    });

    // PF — entradas (pró-labore sincronizado da PJ, manuais, importadas)
    (src.entradasPF || []).forEach(e => {
      const b = base('entradas_pessoal', e);
      const ehPro = e.categoria === 'Pró-labore' || (e.saidaOrigemId && prolaborePJ.has(String(e.saidaOrigemId)));
      out.push(Object.assign(b, {
        entidade: 'PF', natureza: 'entrada', classe: ehPro ? 'prolabore' : 'receita',
        data: e.data || '', competencia: e.data || '', valor: r2(Math.abs(num(e.valor))),
        contaId: b.meta.contaId || (ehDinheiro(e.forma) && pfEsp) || pfCorr,
        categoria: ehPro ? 'Pró-labore' : (e.categoria || 'Outros'), descricao: e.descricao || '', forma: e.forma || '',
        realizado: true, afetaSaldo: true, origem: e.origem || 'manual', saidaOrigemId: e.saidaOrigemId || null,
      }));
    });

    // PF — saídas. As 'sincronizado' foram pagas pela conta PJ: contam como
    // gasto pessoal, mas o saldo já saiu da PJ (não mexem em conta PF).
    (src.saidasPF || []).forEach(s => {
      const b = base('saidas_pessoal', s);
      const pagoPJ = s.origem === 'sincronizado';
      out.push(Object.assign(b, {
        entidade: 'PF', natureza: 'saida', classe: 'despesa',
        data: s.data || '', competencia: s.data || '', valor: r2(Math.abs(num(s.valor))),
        contaId: pagoPJ ? null : (b.meta.contaId || (ehCredito(s.forma) && pfCart) || (ehDinheiro(s.forma) && pfEsp) || pfCorr),
        categoria: s.categoria || 'Outros', descricao: s.descricao || '', forma: s.forma || '',
        realizado: true, afetaSaldo: !pagoPJ, pagoPelaPJ: pagoPJ, origem: s.origem || 'manual',
        saidaOrigemId: s.saidaOrigemId || null,
      }));
    });

    // Transferências internas e ajustes de conciliação
    (src.transferencias || []).forEach(t => {
      out.push({
        key: `fin_transferencias:${t.id}`, tabela: 'fin_transferencias', id: String(t.id), raw: t, meta: {},
        entidade: t.entidade, natureza: t.tipo === 'ajuste' ? 'ajuste' : 'transferencia',
        classe: t.tipo === 'ajuste' ? 'ajuste' : 'transferencia', tipoTransf: t.tipo,
        data: t.data || '', competencia: t.data || '', valor: r2(Math.abs(num(t.valor))),
        contaId: t.origemContaId || null, destinoId: t.destinoContaId || null,
        caixinhaId: null, planoItemId: t.planoItemId || null, dividaId: null,
        categoria: 'Transferência', descricao: t.descricao || '', forma: '',
        realizado: true, afetaSaldo: true, conciliado: !!t.conciliado, extratoRef: t.extratoRef || null,
        vinculoId: t.vinculoId || null, origem: t.origem || 'manual',
      });
    });
    return out;
  }

  // Efeito de um movimento no saldo de uma conta (+ entra, − sai, 0 não mexe)
  function efeito(m, contaId) {
    if (!m.afetaSaldo || !m.realizado) return 0;
    if (m.natureza === 'entrada') return m.contaId === contaId ? m.valor : 0;
    if (m.natureza === 'saida')   return m.contaId === contaId ? -m.valor : 0;
    let v = 0;                                   // transferência / ajuste
    if (m.contaId === contaId)   v -= m.valor;
    if (m.destinoId === contaId) v += m.valor;
    return v;
  }

  // ── SALDOS ──────────────────────────────────────────────
  // saldo ao FINAL do dia `ate`. Conciliação informa saldo ao final de
  // data_saldo_inicial → só entram movimentos com data > essa data.
  function saldoConta(conta, movs, ate, cfg) {
    const temMarco = conta.saldoInicial != null && conta.saldoInicial !== '' && !!conta.dataSaldoInicial;
    const desde = temMarco ? conta.dataSaldoInicial : ((cfg && cfg.inicioFluxo) || '');
    let saldo = temMarco ? num(conta.saldoInicial) : 0;
    if (temMarco && ate < conta.dataSaldoInicial) {
      // antes do marco não há como saber o saldo: reconstrói para trás
      movs.forEach(m => { if (m.data > ate && m.data <= conta.dataSaldoInicial) saldo -= efeito(m, conta.id); });
      return { saldo: r2(saldo), conferido: true, desde: conta.dataSaldoInicial };
    }
    movs.forEach(m => {
      if (!m.data || m.data > ate) return;
      if (temMarco ? m.data <= desde : (desde && m.data < desde)) return;
      saldo += efeito(m, conta.id);
    });
    return { saldo: r2(saldo), conferido: temMarco, desde };
  }

  // ── PLANO ───────────────────────────────────────────────
  function realizadoDoItem(item, movs) {
    const tipoNat = item.tipo === 'aporte' ? ['transferencia'] :
                    item.tipo === 'receita' ? ['entrada'] : ['saida'];
    const ligados = movs.filter(m => m.planoItemId === item.id && m.realizado && tipoNat.includes(m.natureza));
    // explícito = ligado por você (Pagar, extrato, ligar), não pela categoria
    const explicito = r2(ligados.filter(m => !m.autoVinculo).reduce((t, m) => t + m.valor, 0));
    return { valor: r2(ligados.reduce((t, m) => t + m.valor, 0)), movs: ligados, explicito };
  }

  function statusItem(item, real, hoje, mes, explicito) {
    // dispensado depois de pagar uma parte = fechado com o que foi pago
    if (item.dispensado) return real > EPS ? 'feito' : 'dispensado';
    if (item.reprogramadoPara) return 'reprogramado';
    const valor = num(item.valor);
    if (valor <= EPS || real >= valor - EPS) return 'feito';
    // Conta: o valor do plano é previsão. Pagou → fecha com o valor real
    // (o "resto", se houver, vira outra conta — ver AC.pagarItem({ resto })).
    if (item.tipo === 'pagamento' && (explicito == null ? real : explicito) > EPS) return 'feito';
    const data = dataDoDia(mes, item.dia);
    if (real > EPS) return data < hoje ? 'parcial-atrasado' : 'parcial';
    if (data < hoje) return 'atrasado';
    if (data === hoje) return 'hoje';
    return 'futuro';
  }
  const PENDENTE = st => ['atrasado', 'hoje', 'futuro', 'parcial', 'parcial-atrasado'].includes(st);

  // Enriquecer itens de um mês com data, semana, realizado, falta e status
  // Guardar numa caixinha de juntar (Sazonais, Cursos, Reposição…): gasto nas
  // categorias dela pago DIRETO da conta já é dinheiro do mês que foi para essa
  // finalidade → abate o "guardar" do mês (_direto), na ordem das datas.
  // Não vale para semanada e contas (lá o guardar é opcional).
  function itensDoMes(itens, mes, movs, hoje, cfg) {
    const direto = {};
    movs.forEach(m => {
      if (m.classe === 'despesa' && m.realizado && m.caixinhaModo === 'guardar' && m.valorDireto > EPS && mesDe(m.competencia || m.data) === mes)
        direto[m.caixinhaId] = r2((direto[m.caixinhaId] || 0) + m.valorDireto);
    });
    const lista = itens.filter(i => i.mes === mes)
      .sort((a, b) => (num(a.dia) - num(b.dia)) || ((a.ordem || 0) - (b.ordem || 0))).map(i => {
      const r = realizadoDoItem(i, movs);
      let cred = 0;
      if (i.tipo === 'aporte' && i.caixinhaId && direto[i.caixinhaId] > EPS && !i.dispensado && !i.reprogramadoPara) {
        cred = r2(Math.min(direto[i.caixinhaId], Math.max(0, num(i.valor) - r.valor)));
        direto[i.caixinhaId] = r2(direto[i.caixinhaId] - cred);
      }
      const st = statusItem(i, r2(r.valor + cred), hoje, mes, r.explicito);
      const data = dataDoDia(mes, i.dia);
      const vivo = PENDENTE(st);
      return Object.assign({}, i, {
        _data: data, _semana: semanaDe(data, cfg), _realizado: r.valor, _direto: cred, _movs: r.movs, _status: st,
        _falta: vivo ? r2(Math.max(0, num(i.valor) - r.valor - cred)) : 0,
        _excedente: r2(Math.max(0, r.valor - num(i.valor))),
      });
    }).sort((a, b) => (a._data.localeCompare(b._data)) || ((a.ordem || 0) - (b.ordem || 0)));
    // Pró-labore (Carol, 2026-11-19): chegou a data da parcela seguinte → a
    // anterior ENCERRA com o que foi pago (não volta para ela). Fica visível o
    // que faltou (_faltou), mas sai das pendências; o que entrar depois conta
    // na parcela atual.
    const pros = lista.filter(i => i.tipo === 'prolabore' && !i.dispensado && !i.reprogramadoPara);
    pros.forEach(i => {
      if (!PENDENTE(i._status) || !pros.some(j => j !== i && j._data > i._data && j._data <= hoje)) return;
      i._faltou = r2(Math.max(0, num(i.valor) - i._realizado));
      i._status = 'encerrado'; i._falta = 0;
    });
    return lista;
  }

  // Quanto a PF efetivamente recebeu de um item de pró-labore (via trigger
  // PJ→PF ou lançamento PF ligado ao item).
  function recebidoPF(itemPro, movs) {
    const saidasPJ = new Set(movs.filter(m => m.tabela === 'saidas' && m.planoItemId === itemPro.id).map(m => m.id));
    return r2(movs.filter(m => m.tabela === 'entradas_pessoal' &&
      ((m.saidaOrigemId && saidasPJ.has(String(m.saidaOrigemId))) || m.planoItemId === itemPro.id))
      .reduce((t, m) => t + m.valor, 0));
  }

  // O que sai do saldo da conta (não de caixinha) num item do plano.
  // Pagamento coberto por caixinha já foi reservado no aporte → não conta.
  const consomeConta = i => i.tipo === 'aporte' || i.tipo === 'prolabore' || (i.tipo === 'pagamento' && !i.caixinhaId);

  // Cada caixinha tem um jeito de funcionar (Carol, 2026-11-18):
  //   semana  → semanada: dinheiro para gastar na semana (não é para guardar)
  //   contas  → despesas que se pagam todo mês; pode pagar direto da conta,
  //             sem passar pela caixinha (que só acumula o que sobrar)
  //   guardar → meta de guardar no mês (cursos, reposição, sazonais…)
  // Só as de guardar têm "falta guardar" e lembrete de reserva.
  const FINALIDADES_CONTAS = ['fixas', 'faxineira', 'cartao', 'mei', 'dividas'];
  function modoCaixinha(cx) {
    if (!cx) return 'guardar';
    return cx.finalidade === 'semanada' ? 'semana' : FINALIDADES_CONTAS.includes(cx.finalidade) ? 'contas' : 'guardar';
  }
  // Saída sem categoria de verdade (vazia ou genérica)
  const semCategoria = m => !m.categoria || /^(outros?|sem categoria|extrato)$/i.test(String(m.categoria).trim());
  // Aporte para caixinha que não é de guardar: opcional (não vira pendência)
  function aporteOpcional(i, contas) {
    if (!i || i.tipo !== 'aporte' || !i.caixinhaId) return false;
    return modoCaixinha((contas || []).find(c => c.id === i.caixinhaId)) !== 'guardar';
  }

  // Distribuição de cada recebimento da PF (pró-labore 01 e 15, ou outra
  // receita planejada): o que sai dele vai até o próximo recebimento.
  function distribuicoesPF(itensMes, movs) {
    const receb = itensMes.filter(i => i.tipo === 'prolabore' || (i.tipo === 'receita' && i.entidade === 'PF'))
      .sort((a, b) => a._data.localeCompare(b._data));
    const saidas = itensMes.filter(i => i.entidade === 'PF' && consomeConta(i) && i.tipo !== 'prolabore'
                                        && !['dispensado', 'reprogramado'].includes(i._status));
    return receb.map((rc, k) => {
      const ini = k === 0 ? '0000-00-00' : rc._data;
      const prox = receb[k + 1] ? receb[k + 1]._data : '9999-99-99';
      const its = saidas.filter(i => i._data >= ini && i._data < prox);
      const previsto = num(rc.valor);
      const recebido = rc.tipo === 'prolabore' ? recebidoPF(rc, movs) : rc._realizado;
      const planejado = r2(its.reduce((t, i) => t + num(i.valor), 0));
      const distribuido = r2(its.reduce((t, i) => t + Math.min(num(i.valor), i._realizado), 0));
      return {
        recebimento: rc, previsto, recebido, itens: its, planejado, distribuido,
        faltaDistribuir: r2(its.reduce((t, i) => t + i._falta, 0)),
        sobraPlanejada: r2(previsto - planejado),
        sobraReal: r2(recebido - distribuido),
        recebidoCompleto: recebido >= previsto - EPS,
      };
    });
  }

  // ── RESUMO POR ENTIDADE ─────────────────────────────────
  function resumo(entidade, ctx) {
    const { contas, movs, itens, mes, hoje, cfg } = ctx;
    const ate = hoje < ultimoDia(mes) ? hoje : ultimoDia(mes);
    const doEnt = contas.filter(c => c.entidade === entidade && c.ativa !== false && c.tipo !== 'antiga');
    const saldos = doEnt.map(c => Object.assign({ conta: c }, saldoConta(c, movs, ate, cfg)));
    const soma = tipos => r2(saldos.filter(s => tipos.includes(s.conta.tipo)).reduce((t, s) => t + s.saldo, 0));
    const saldoBancario = soma(['corrente', 'especie']);
    const reservado = soma(['caixinha']);
    const cartoes = saldos.filter(s => s.conta.tipo === 'cartao');
    const faturaAberta = r2(cartoes.reduce((t, s) => t + Math.max(0, -s.saldo), 0));
    const reservaCartao = r2(saldos.filter(s => s.conta.tipo === 'caixinha' && s.conta.finalidade === 'cartao')
      .reduce((t, s) => t + Math.max(0, s.saldo), 0));
    const faturaACobrir = r2(Math.max(0, faturaAberta - reservaCartao));

    const todosMes = itensDoMes(itens, mes, movs, hoje, cfg);
    const im = todosMes.filter(i => i.entidade === entidade);
    const pend = im.filter(i => PENDENTE(i._status));
    // O que ainda vai sair da conta no mês (ver `necessidades`): aporte de
    // semanada/contas não soma com o pagamento; o guardado na caixinha desconta.
    const nec = necessidades(entidade, ctx, todosMes);
    const compromissosPlano = r2(nec.filter(e => e.tipo !== 'previsto').reduce((t, e) => t + e.valor, 0));
    // PJ: saídas "Previsto" do Financeiro no mês que não são item do plano
    const saidasPrevistas = r2(nec.filter(e => e.tipo === 'previsto').reduce((t, e) => t + e.valor, 0));
    const compromissos = r2(compromissosPlano + saidasPrevistas);
    const disponivel = r2(saldoBancario - compromissos - faturaACobrir);

    const doMes = movs.filter(m => m.entidade === entidade && m.realizado && mesDe(m.data) === mes);
    const entrou = r2(doMes.filter(m => m.natureza === 'entrada').reduce((t, m) => t + m.valor, 0));
    const gastos = r2(movs.filter(m => m.entidade === entidade && m.realizado && m.classe === 'despesa'
      && mesDe(m.competencia || m.data) === mes).reduce((t, m) => t + m.valor, 0));
    const retiradas = r2(doMes.filter(m => m.classe === 'prolabore' && m.natureza === 'saida' || m.classe === 'retirada')
      .reduce((t, m) => t + m.valor, 0));
    const aportado = r2(doMes.filter(m => m.natureza === 'transferencia' && m.tipoTransf === 'aporte')
      .reduce((t, m) => t + m.valor, 0));

    const previstoEntrar = entidade === 'PF'
      ? r2(im.filter(i => i.tipo === 'receita').reduce((t, i) => t + num(i.valor), 0) +
           itensDoMes(itens, mes, movs, hoje, cfg).filter(i => i.tipo === 'prolabore').reduce((t, i) => t + num(i.valor), 0))
      : r2(movs.filter(m => m.tabela === 'entries' && mesDe(m.data) === mes).reduce((t, m) => t + m.valor, 0));
    // planejado para gastar = reservas (aportes) + pagamentos diretos da conta.
    // Pagamento coberto por caixinha NÃO soma de novo (já está no aporte).
    const previstoGastar = r2(im.filter(i => consomeConta(i) && i.tipo !== 'prolabore').reduce((t, i) => t + num(i.valor), 0));

    return {
      entidade, mes, ate, saldos, saldoBancario, reservado, faturaAberta, reservaCartao, faturaACobrir,
      compromissos, compromissosPlano, saidasPrevistas, disponivel,
      entrou, gastos, retiradas, aportado, previstoEntrar, previstoGastar,
      pendentes: pend, atrasados: pend.filter(i => /atrasado/.test(i._status)),
      itens: im, naoConferidas: saldos.filter(s => !s.conferido),
    };
  }

  // ── QUADRO DO MÊS (Plano) ───────────────────────────────
  // Responde, olhando para a conta corrente:
  //   1. quanto tenho hoje · 2. quanto já tem destino · 3. para onde vai
  //   4. o que ainda entra e sai no mês · 5. o mês fecha?
  // Só usa plano + registros: funciona antes e depois de importar o extrato
  // (o extrato só deixa os registros mais completos).
  const vivoItem = i => !['dispensado', 'reprogramado'].includes(i._status);
  const somaV = arr => r2(arr.reduce((t, e) => t + e.valor, 0));

  // O que ainda vai SAIR da conta no mês. Cada linha = { data, venc, valor,
  // tipo, titulo, item?, caixinha?, coberto? }. Atrasado vale para hoje.
  //   · item que tira dinheiro da conta (guardar, pagar direto, pró-labore na PJ)
  //   · caixinha de contas: contas pendentes − o que já está guardado nela
  //     (sem contas no plano: o planejado para ela − o já usado no mês)
  //   · semanada: o que ainda dá para gastar nas semanas que faltam − saldo dela
  //   · PJ: saídas "Previsto" do Financeiro que não são item do plano
  // Aporte para semanada/contas nunca soma com o pagamento (desconto em dobro).
  // opc.semSaldoCaixinha: mês seguinte (o que está guardado hoje já foi usado no mês atual)
  function necessidades(entidade, ctx, todos, opc) {
    const usaCx = !(opc && opc.semSaldoCaixinha);
    const { contas, movs, mes, hoje, cfg } = ctx;
    todos = todos || itensDoMes(ctx.itens, mes, movs, hoje, cfg);
    const fim = ultimoDia(mes), ate = hoje < fim ? hoje : fim;
    const quando = d => d < hoje ? hoje : d;
    const out = [];
    todos.filter(i => i.entidade === entidade && PENDENTE(i._status) && i._falta > EPS && consomeConta(i) && !aporteOpcional(i, contas))
      .forEach(i => out.push({ data: quando(i._data), venc: i._data, valor: i._falta, tipo: i.tipo, item: i, titulo: nomeItem(i),
        caixinha: i.caixinhaId ? contas.find(c => c.id === i.caixinhaId) || null : null }));
    contas.filter(c => c.entidade === entidade && c.tipo === 'caixinha' && c.ativa !== false && modoCaixinha(c) !== 'guardar').forEach(c => {
      let saldo = usaCx ? Math.max(0, saldoConta(c, movs, ate, cfg).saldo) : 0;
      const usar = (data, valor, base) => {
        const cob = Math.min(saldo, Math.max(0, valor));
        saldo = r2(saldo - cob);
        const v = r2(valor - cob);
        if (v > EPS) out.push(Object.assign({ data: quando(data), venc: data, valor: v, caixinha: c, coberto: r2(cob) }, base));
      };
      if (modoCaixinha(c) === 'semana') {
        const S = semanadas(entidade, ctx);
        if (!S || S.caixinha.id !== c.id) return;
        S.linhas.filter(l => !l.passada).forEach(l => usar(l.atual ? hoje : l.semana.ini, Math.max(0, l.orcamento - l.gasto),
          { tipo: 'semanada', titulo: 'Semanada · semana ' + l.semana.n, semana: l }));
        return;
      }
      const daCx = todos.filter(i => i.caixinhaId === c.id && vivoItem(i));
      const pags = daCx.filter(i => i.tipo === 'pagamento');
      if (pags.length) {
        pags.filter(i => PENDENTE(i._status) && i._falta > EPS).forEach(i => usar(i._data, i._falta, { tipo: 'pagamento', item: i, titulo: nomeItem(i) }));
        return;
      }
      const aps = daCx.filter(i => i.tipo === 'aporte');
      const plan = aps.reduce((t, i) => t + num(i.valor), 0);
      if (plan <= EPS) return;
      const usado = movs.filter(m => mesDe(m.competencia || m.data) === mes && m.realizado && m.classe === 'despesa' && m.caixinhaId === c.id)
        .reduce((t, m) => t + m.valor, 0);
      const ref = aps.find(i => PENDENTE(i._status)) || aps[0];
      usar(ref._data, r2(plan - usado), { tipo: 'caixinha', item: ref, titulo: c.nome });
    });
    // Caixinha de juntar com CONTA de data marcada (ex.: Consultoria financeira na
    // Sazonais): a conta é obrigatória — vira saída própria (menos o que já está
    // na caixinha). O "guardar" da caixinha fica só com o resto (roupas, presentes…
    // que você guarda se sobrar), para a conta não contar duas vezes.
    contas.filter(c => c.entidade === entidade && c.tipo === 'caixinha' && c.ativa !== false && modoCaixinha(c) === 'guardar').forEach(c => {
      const pags = todos.filter(i => i.tipo === 'pagamento' && i.caixinhaId === c.id && i.entidade === entidade && PENDENTE(i._status) && i._falta > EPS);
      if (!pags.length) return;
      let saldo = usaCx ? Math.max(0, saldoConta(c, movs, ate, cfg).saldo) : 0, separada = 0;
      pags.forEach(i => {
        const cob = r2(Math.min(saldo, i._falta)); saldo = r2(saldo - cob);
        const v = r2(Math.max(0, i._falta - cob));
        separada = r2(separada + v);
        // aparece mesmo coberta pela caixinha (valor 0 na conta): é conta que precisa ser paga
        out.push({ data: quando(i._data), venc: i._data, valor: v, tipo: 'pagamento', item: i, titulo: nomeItem(i), caixinha: c, coberto: cob, obrigatoria: true });
      });
      out.filter(e => e.tipo === 'aporte' && e.caixinha && e.caixinha.id === c.id).forEach(e => {
        const tira = r2(Math.min(e.valor, separada));
        if (tira <= EPS) return;
        e.valor = r2(e.valor - tira); e.semContas = r2((e.semContas || 0) + tira); separada = r2(separada - tira);
      });
    });
    for (let k = out.length - 1; k >= 0; k--) if (out[k].tipo === 'aporte' && out[k].valor <= EPS) out.splice(k, 1);
    if (entidade === 'PJ') {
      const ligadas = new Set(todos.map(i => i.id));
      movs.filter(m => m.tabela === 'saidas' && !m.realizado && mesDe(m.data) === mes && !(m.planoItemId && ligadas.has(m.planoItemId)))
        .forEach(m => out.push({ data: quando(m.data), venc: m.data, valor: m.valor, tipo: 'previsto', mov: m, titulo: m.descricao || m.categoria || 'Saída prevista' }));
    }
    return out;
  }

  // O que ainda vai ENTRAR na conta no mês.
  //   PF: pró-labore e receitas do plano que faltam receber
  //   PJ: recebimentos de clientes "Previsto" (até 1 mês de atraso: vale hoje)
  function entradasPrevistas(entidade, ctx, todos) {
    const { movs, mes, hoje, cfg } = ctx;
    todos = todos || itensDoMes(ctx.itens, mes, movs, hoje, cfg);
    const quando = d => d < hoje ? hoje : d;
    if (entidade === 'PF') {
      return todos.filter(i => vivoItem(i) && i._status !== 'encerrado' && (i.tipo === 'prolabore' || (i.tipo === 'receita' && i.entidade === 'PF'))).map(i => {
        const rec = i.tipo === 'prolabore' ? recebidoPF(i, movs) : i._realizado;
        return { data: quando(i._data), venc: i._data, valor: r2(Math.max(0, num(i.valor) - rec)), tipo: i.tipo, item: i, titulo: nomeItem(i) };
      }).filter(e => e.valor > EPS);
    }
    const ini = addDias(`${mes}-01`, -31), fim = ultimoDia(mes);
    return movs.filter(m => m.tabela === 'entries' && !m.realizado && m.data && m.data >= ini && m.data <= fim && m.valor > EPS)
      .map(m => ({ data: quando(m.data), venc: m.data, valor: m.valor, tipo: 'cliente', mov: m, titulo: m.cliente || 'Cliente', sub: m.tipoEntrada || '' }));
  }

  // Linha do tempo do mês: saldo depois de cada entrada/saída, na ordem das
  // datas (no mesmo dia, entra antes de sair). Cada saída fica:
  //   agora  → o dinheiro que já está na conta cobre
  //   depois → cobre quando entrar o que está previsto até essa data
  //   falta  → nem com o previsto até essa data
  function linhaDoTempo(inicio, entra, sai) {
    const ev = entra.map(e => Object.assign({}, e, { lado: 'entra' })).concat(sai.map(e => Object.assign({}, e, { lado: 'sai' })))
      .sort((a, b) => a.data.localeCompare(b.data) || (a.lado === b.lado ? 0 : a.lado === 'entra' ? -1 : 1) || String(a.venc).localeCompare(String(b.venc))
        || prioridade(a.tipo) - prioridade(b.tipo));
    let s = r2(inicio), caixa = r2(inicio), min = r2(inicio), primeiraFalta = null, dataMinimo = null;
    ev.forEach(e => {
      s = r2(s + (e.lado === 'entra' ? e.valor : -e.valor));
      e.saldoApos = s;
      if (e.lado === 'sai') {
        caixa = r2(caixa - e.valor);
        e.cobertura = e.valor <= EPS || caixa >= -EPS ? 'agora' : s >= -EPS ? 'depois' : 'falta';   // valor 0 = paga com a caixinha
        if (e.cobertura === 'falta' && !primeiraFalta) primeiraFalta = e.data;
      }
      if (s < min) { min = s; dataMinimo = e.data; }
    });
    return { eventos: ev, inicio: r2(inicio), fim: s, minimo: min, primeiraFalta, dataMinimo,
      entra: somaV(ev.filter(e => e.lado === 'entra')), sai: somaV(ev.filter(e => e.lado === 'sai')) };
  }

  // ── PREVISÃO DA PJ (etapa 4, Carol 03/12/2026) ──────────
  // Só o que é certo: recebido + agendado, mês a mês, de hoje até `meses` à
  // frente, × o que o orçamento precisa. A média dos últimos meses é só
  // referência: NUNCA soma no que vai entrar (Carol: valor que ainda não
  // existe confunde).
  //   recebido → clientes já pagos no mês
  //   agendado → clientes "Previsto" no mês (Financeiro e Orçamentos, inclui
  //              restante de noiva); no mês atual, também os de data passada
  //              (até 31 dias, como em entradasPrevistas)
  //   media    → quanto entrou por mês nos últimos `historico` meses completos
  //              (a partir do primeiro mês com lançamento)
  // `necessario(mes)` (opcional) = { precisa, custos, prolabore } do orçamento.
  // Atendimentos pela data do atendimento (cliente + data, sem repetir).
  function previsaoPJ(ctx, opc) {
    opc = opc || {};
    const { movs, hoje } = ctx;
    const base = mesDe(hoje), n = opc.meses || 4, nHist = opc.historico || 6;
    const ent = movs.filter(m => m.tabela === 'entries' && m.data && m.valor > EPS);
    const recebidoEm = M => somaV(ent.filter(m => m.realizado && mesDe(m.data) === M));
    const primeiro = ent.length ? ent.map(m => mesDe(m.data)).sort()[0] : null;
    const hist = [];
    for (let j = nHist; j >= 1; j--) { const H = addMes(base, -j); if (primeiro && H >= primeiro) hist.push(H); }
    const media = hist.length ? r2(hist.reduce((t, H) => t + recebidoEm(H), 0) / hist.length) : 0;
    const porData = atendimentosPorData(ent);
    const atend = M => Object.keys(porData).filter(d => mesDe(d) === M).reduce((t, d) => t + porData[d], 0);
    const mediaAtend = hist.length ? Math.round(hist.reduce((t, H) => t + atend(H), 0) / hist.length) : 0;
    const ini = addDias(`${base}-01`, -31);
    const meses = [];
    for (let k = 0; k < n; k++) {
      const M = addMes(base, k), fim = ultimoDia(M);
      const recebido = recebidoEm(M);
      const agendados = ent.filter(m => !m.realizado && m.data <= fim && (k === 0 ? m.data >= ini : mesDe(m.data) === M))
        .sort((a, b) => a.data.localeCompare(b.data));
      const agendado = somaV(agendados), atrasado = somaV(agendados.filter(m => m.data < hoje));
      const certo = r2(recebido + agendado);
      const nec = opc.necessario ? opc.necessario(M) || {} : {};
      const necessario = r2(num(nec.precisa));
      meses.push({ mes: M, k, recebido, agendado, atrasado, agendados, certo, necessario,
        custos: r2(num(nec.custos)), prolabore: r2(num(nec.prolabore)),
        falta: r2(Math.max(0, necessario - certo)), sobra: r2(Math.max(0, certo - necessario)), atendimentos: atend(M) });
    }
    return { base, hoje, media, mediaAtend, mesesMedia: hist, meses, atual: meses[0] };
  }

  // Pró-labore: a ponte PJ → PF. Quanto já foi, quanto falta e quanto a PJ
  // consegue pagar. O dinheiro da PJ é repartido na ordem do plano (data de
  // vencimento; no mesmo dia: contas > pró-labore > caixinhas > semanada):
  //   podeHoje  → só com o que está na conta PJ hoje
  //   podeNoMes → contando também os clientes previstos no mês
  // A PF só conta como "vai entrar" o pró-labore que a PJ consegue pagar.
  const PRIORIDADE = { pagamento: 0, previsto: 0, fatura: 0, prolabore: 1, caixinha: 2, aporte: 2, semanada: 3, simulado: 4 };
  const prioridade = t => PRIORIDADE[t] != null ? PRIORIDADE[t] : 2;
  function ponteProlabore(ctx, todos) {
    const { contas, mes, hoje } = ctx;
    const pro = todos.filter(i => i.tipo === 'prolabore' && vivoItem(i));
    if (!pro.length) return null;
    const previsto = r2(pro.reduce((t, i) => t + num(i.valor), 0));
    const transferido = r2(pro.reduce((t, i) => t + Math.min(num(i.valor), i._realizado), 0));
    // parcela encerrada (já chegou a seguinte): o que faltou nela não é mais cobrado
    const encerradas = pro.filter(i => i._status === 'encerrado');
    const faltou = r2(encerradas.reduce((t, i) => t + (i._faltou || 0), 0));
    const falta = r2(Math.max(0, previsto - transferido - faltou));
    const out = { itens: pro, previsto, transferido, falta, faltou, encerradas, proximo: pro.find(i => PENDENTE(i._status)) || null };
    if (!contas.some(c => c.entidade === 'PJ' && c.tipo === 'corrente')) return out;
    const resPJ = resumo('PJ', ctx);
    const saldoPJ = mes === mesDe(hoje) ? ctx.saldoPlanejamento?.PJ ?? resPJ.saldoBancario : resPJ.saldoBancario;
    const entraPJ = mes === mesDe(hoje) ? entradasPrevistas('PJ', ctx, todos) : [];
    const saiPJ = necessidades('PJ', ctx, todos);
    if (resPJ.faturaACobrir > EPS) saiPJ.push({ data: hoje, venc: hoje, valor: resPJ.faturaACobrir, tipo: 'fatura', titulo: 'Fatura do cartão' });
    const ordem = saiPJ.slice().sort((a, b) => String(a.venc).localeCompare(String(b.venc)) || prioridade(a.tipo) - prioridade(b.tipo));
    // Cada recebimento financia os próximos destinos na ordem do plano.
    // Uma parcela pode ser financiada em mais de uma data.
    const fontes = [{ data: hoje, valor: saldoPJ }].concat(entraPJ.slice().sort((a, b) => a.data.localeCompare(b.data)));
    const porItemHoje = {}, porItemMes = {}, parcelas = {};
    let destino = 0, restante = ordem[0]?.valor || 0, caixa = 0;
    fontes.forEach((fonte, indice) => {
      caixa = r2(caixa + fonte.valor);
      while (caixa > EPS && destino < ordem.length) {
        const e = ordem[destino];
        const valor = r2(Math.min(caixa, restante));
        if (valor > EPS && e.tipo === 'prolabore') {
          const id = e.item.id;
          porItemMes[id] = r2((porItemMes[id] || 0) + valor);
          if (!indice) porItemHoje[id] = valor;
          (parcelas[id] ||= []).push({ valor, data: fonte.data > e.data ? fonte.data : e.data });
        }
        caixa = r2(caixa - valor);
        restante = r2(restante - valor);
        if (restante <= EPS) restante = ordem[++destino]?.valor || 0;
      }
    });
    const somaObj = o => r2(Object.values(o).reduce((total, valor) => total + valor, 0));
    const aReceberPJ = somaV(entraPJ);
    return Object.assign(out, {
      naContaPJ: saldoPJ, aReceberPJ, porItemHoje, porItemMes, parcelas,
      podeHoje: somaObj(porItemHoje), podeNoMes: somaObj(porItemMes),
      semDinheiro: r2(Math.max(0, falta - somaObj(porItemMes))),
    });
  }

  function quadroMes(entidade, ctx, pre) {
    pre = pre || {};
    const { contas, movs, mes, hoje, cfg } = ctx;
    const todos = pre.itens || itensDoMes(ctx.itens, mes, movs, hoje, cfg);
    const res = pre.resumo || resumo(entidade, ctx);
    const atual = mes === mesDe(hoje);
    const saldoInformado = atual ? ctx.saldoPlanejamento?.[entidade] : null;
    const saldo = saldoInformado ?? res.saldoBancario;
    // contas de dinheiro (corrente; espécie só se tiver saldo)
    const correntes = res.saldos.filter(s => s.conta.tipo === 'corrente' || (s.conta.tipo === 'especie' && Math.abs(s.saldo) > EPS));
    const principal = correntes.find(s => s.conta.tipo === 'corrente' && s.conta.padrao) || correntes.find(s => s.conta.tipo === 'corrente') || null;
    const conferido = correntes.length > 0 && correntes.every(s => s.conferido);
    const datas = correntes.filter(s => s.conferido).map(s => s.conta.dataSaldoInicial).sort();
    const cxs = res.saldos.filter(s => s.conta.tipo === 'caixinha');
    const out = {
      entidade, mes, atual, naConta: saldo, saldoInformado, saldoRegistrado: res.saldoBancario, principal: principal && principal.conta, correntes,
      conferido, conferidoEm: datas.length ? datas[0] : null,
      caixinhas: res.reservado, caixinhasNegativas: cxs.filter(s => s.saldo < -EPS).map(s => s.conta),
      faturaACobrir: res.faturaACobrir,
    };
    // Planejado do mês inteiro (para meses que não são o atual)
    const vivos = todos.filter(vivoItem);
    const entraPlano = entidade === 'PF'
      ? vivos.filter(i => i.tipo === 'prolabore' || (i.tipo === 'receita' && i.entidade === 'PF'))
      : [];
    out.planejado = {
      entra: entidade === 'PF' ? r2(entraPlano.reduce((t, i) => t + num(i.valor), 0)) : res.previstoEntrar,
      sai: r2(vivos.filter(i => i.entidade === entidade && consomeConta(i) && (entidade === 'PJ' || i.tipo !== 'prolabore')).reduce((t, i) => t + num(i.valor), 0)),
    };
    out.planejado.sobra = r2(out.planejado.entra - out.planejado.sai);
    out.ponte = ponteProlabore(ctx, todos);
    if (!atual) return out;

    const sai = necessidades(entidade, ctx, todos);
    if (res.faturaACobrir > EPS) sai.push({ data: hoje, venc: hoje, valor: res.faturaACobrir, tipo: 'fatura', titulo: 'Fatura do cartão' });
    const entra = entradasPrevistas(entidade, ctx, todos);
    // A PF só recebe cada parcela a partir da data em que o PJ pode financiá-la.
    const p = out.ponte;
    let proSemDinheiro = 0;
    const entradas = entra.flatMap(e => {
      if (entidade !== 'PF' || e.tipo !== 'prolabore') return [e];
      let restante = e.valor;
      const partes = (p?.parcelas?.[e.item.id] || []).flatMap(parcela => {
        const valor = Math.min(restante, parcela.valor);
        restante = r2(restante - valor);
        return valor > EPS ? [{ ...e, data: parcela.data, valor }] : [];
      });
      proSemDinheiro = r2(proSemDinheiro + restante);
      return partes;
    });
    const L = linhaDoTempo(saldo, entradas, sai);
    out.proSemDinheiro = proSemDinheiro;
    const recebidos = movs.filter(m => m.tabela === 'entries' && m.realizado && mesDe(m.data) === mes && m.data <= hoje)
      .sort((a, b) => b.data.localeCompare(a.data));
    out.clientes = {
      recebido: somaV(recebidos), recebidos,
      previstos: entradasPrevistas('PJ', ctx, todos).sort((a, b) => a.venc.localeCompare(b.venc)),
    };
    const livre = r2(Math.max(0, L.minimo));
    let aDistribuir = r2(Math.max(0, saldo - livre));
    const destinos = L.eventos.filter(e => e.lado === 'sai').map(e => {
      const daConta = Math.min(aDistribuir, e.valor);
      aDistribuir = r2(aDistribuir - daConta);
      return { ...e, daConta };
    });
    const dataFalta = saldo < -EPS ? hoje : L.primeiraFalta;
    const saldoNaPrimeiraFalta = L.eventos.filter(e => e.data === dataFalta).at(-1)?.saldoApos ?? saldo;
    const faltaInicial = r2(-Math.min(saldoNaPrimeiraFalta, dataFalta === hoje ? saldo : 0));
    return Object.assign(out, {
      destinos, eventos: L.eventos, entra: L.entra, sai: L.sai, fimMes: L.fim,
      livre, comprometido: r2(Math.max(0, saldo - livre)),
      falta: L.minimo < -EPS ? { valor: r2(-L.minimo), data: dataFalta, valorInicial: faltaInicial, dataMaxima: L.dataMinimo || hoje } : null,
    });
  }

  // ── OS CINCO DINHEIROS (Hoje — Carol, 02/12/2026) ───────
  // Tudo o que ela tem, sem misturar:
  //   reservado    → nas caixinhas (fora da conta; não entra no livre)
  //   comprometido → contas e reservas que saem da conta até o próximo
  //                  recebimento (+ o que a conta precisa segurar para depois,
  //                  quando o próximo recebimento não cobre o que vem dele)
  //   semanada     → o que ainda dá para gastar nas semanas até o recebimento
  //   livre        → o menor saldo do mês (FX.quadroMes): usar não atrapalha nada
  // na conta = comprometido + semanada + livre.
  // `ate` = data do próximo recebimento (exclusivo); null = até o fim do mês.
  function proximaEntrada(Q, hoje) {
    return (Q.eventos || []).find(e => e.lado === 'entra' && e.data > hoje) || null;
  }
  function dinheiros(Q, ate) {
    if (!Q || !Q.atual) return null;
    const antes = (Q.eventos || []).filter(e => e.lado === 'sai' && (!ate || e.data < ate));
    const pagar = antes.filter(e => !['semanada', 'aporte', 'prolabore'].includes(e.tipo));
    const guardar = antes.filter(e => e.tipo === 'aporte');
    const prolabore = antes.filter(e => e.tipo === 'prolabore');
    const naConta = Math.max(0, Q.naConta);
    const ocupado = r2(Math.max(0, naConta - Q.livre));
    const semanada = r2(Math.min(somaV(antes.filter(e => e.tipo === 'semanada')), ocupado));
    const comprometido = r2(Math.max(0, ocupado - semanada));
    const ateData = r2(somaV(pagar) + somaV(guardar) + somaV(prolabore));
    return {
      ate, naConta: Q.naConta, reservado: Q.caixinhas, comprometido, semanada, livre: Q.livre,
      pagar, guardar, prolabore, totalPagar: somaV(pagar), totalGuardar: somaV(guardar), totalProlabore: somaV(prolabore),
      depois: ate ? r2(Math.max(0, comprometido - ateData)) : 0,     // segurar para depois do recebimento
      tudo: r2(Math.max(0, Q.caixinhas) + naConta),
    };
  }

  // ── DISTRIBUIR (Carol, 02/12/2026) ──────────────────────
  // Cada recebimento com os estados: previsto · recebido · distribuído ·
  // pendente · folga. PF: cada pró-labore/receita do plano reparte o que sai
  // da conta até o recebimento seguinte. PJ: os clientes do mês repartem tudo
  // o que sai da conta PJ no mês.
  //   semanada → distribuído = o maior entre o guardado e o gasto da semana;
  //              semana que passou não tem pendente; gasto acima sai da folga
  //   contas   → distribuído = o maior entre o guardado na caixinha e as
  //              contas pagas; pendente = o que falta das contas
  //   guardar  → distribuído = guardado + gasto direto nas categorias dela
  //   pagar direto / pró-labore (PJ) → o realizado do item
  //   direto da conta (sem caixinha nem conta do plano) → só distribuído
  // folga = base − distribuído − pendente (base = o recebido quando completo
  // ou encerrado; antes disso, o previsto). Cartão fica fora (a compra não
  // sai da conta; a fatura é transferência, fora do plano).
  function destinoItem(i, ctx, todos, sem, usadas) {
    const { contas, movs, mes } = ctx;
    const cx = i.caixinhaId ? contas.find(c => c.id === i.caixinhaId) || null : null;
    const modo = cx ? modoCaixinha(cx) : null;
    const plan = num(i.valor);
    const d = { item: i, caixinha: cx, titulo: nomeItem(i), data: i._data, tipo: i.tipo, modo, planejado: plan };
    let dist = i._realizado, pend = i._falta;
    if (i.tipo === 'aporte' && modo === 'semana') {
      const l = sem && cx && sem.caixinha.id === cx.id && !usadas.has(i._semana) ? sem.linhas.find(x => x.semana.n === i._semana) : null;
      if (l) {
        usadas.add(i._semana);
        dist = Math.max(l.reservado, l.gasto);
        pend = l.passada ? 0 : Math.max(0, plan - dist);
        Object.assign(d, { semana: l, gasto: l.gasto });
      }
    } else if (i.tipo === 'aporte' && modo === 'contas') {
      const aps = todos.filter(j => j.caixinhaId === cx.id && j.tipo === 'aporte' && vivoItem(j));
      const pags = todos.filter(j => j.caixinhaId === cx.id && j.tipo === 'pagamento' && vivoItem(j));
      if (aps.length === 1 && pags.length) {
        const pago = r2(pags.reduce((t, j) => t + j._realizado, 0)), falta = r2(pags.reduce((t, j) => t + j._falta, 0));
        dist = Math.max(i._realizado, pago);
        pend = Math.max(0, pago + falta - dist);
        Object.assign(d, { pago, contas: pags, aPagar: pags.filter(j => PENDENTE(j._status) && j._falta > EPS) });
      } else if (aps.length === 1) {
        const usado = r2(movs.filter(m => mesDe(m.competencia || m.data) === mes && m.realizado && m.classe === 'despesa' && m.caixinhaId === cx.id)
          .reduce((t, m) => t + m.valor, 0));
        dist = Math.max(i._realizado, usado);
        pend = Math.max(0, plan - dist);
        d.pago = usado;
      }
    } else if (i.tipo === 'aporte') {
      dist = r2(i._realizado + (i._direto || 0));
    }
    d.distribuido = r2(dist); d.pendente = r2(pend);
    d.acima = r2(Math.max(0, d.distribuido + d.pendente - plan));   // passou do planejado
    return d;
  }
  function distribuicao(entidade, ctx, pre) {
    pre = pre || {};
    const { contas, movs, mes, hoje, cfg } = ctx;
    const todos = pre.itens || itensDoMes(ctx.itens, mes, movs, hoje, cfg);
    const sem = pre.semanadas !== undefined ? pre.semanadas : semanadas(entidade, ctx);
    const usadas = new Set();
    const correntes = new Set(contas.filter(c => c.entidade === entidade && (c.tipo === 'corrente' || c.tipo === 'especie')).map(c => c.id));
    const diretos = movs.filter(m => m.entidade === entidade && m.realizado && m.afetaSaldo && m.natureza === 'saida'
      && (m.classe === 'despesa' || m.classe === 'retirada') && !m.caixinhaId && !m.planoItemId && correntes.has(m.contaId)
      && mesDe(m.competencia || m.data) === mes);
    const destinosEnt = todos.filter(i => i.entidade === entidade && vivoItem(i) && consomeConta(i) && (entidade === 'PJ' || i.tipo !== 'prolabore'));
    const montar = (b, its, dir, extras) => {
      const destinos = its.map(i => destinoItem(i, ctx, todos, sem, usadas));
      if (dir.length) {
        const v = somaV(dir);
        destinos.push({ tipo: 'direto', titulo: 'Direto da conta', data: dir[0].data, planejado: 0, distribuido: v, pendente: 0, acima: v, movs: dir });
      }
      (extras || []).forEach(e => destinos.push(e));
      const s = k => r2(destinos.reduce((t, x) => t + (x[k] || 0), 0));
      const planejado = s('planejado'), distribuido = s('distribuido'), pendente = s('pendente');
      return Object.assign(b, { destinos, planejado, distribuido, pendente, acima: s('acima'),
        folga: r2(b.base - distribuido - pendente), folgaPlanejada: r2(b.previsto - planejado) });
    };
    let blocos;
    if (entidade === 'PF') {
      const receb = todos.filter(i => vivoItem(i) && (i.tipo === 'prolabore' || (i.tipo === 'receita' && i.entidade === 'PF')))
        .sort((a, b) => a._data.localeCompare(b._data));
      const ponte = pre.ponte !== undefined ? pre.ponte : ponteProlabore(ctx, todos);
      blocos = receb.map((rc, k) => {
        const ini = k === 0 ? '0000-00-00' : rc._data, prox = receb[k + 1] ? receb[k + 1]._data : '9999-99-99';
        const previsto = num(rc.valor);
        const recebido = r2(rc.tipo === 'prolabore' ? recebidoPF(rc, movs) : rc._realizado);
        const enc = rc._status === 'encerrado';
        const estado = enc ? 'encerrado' : recebido >= previsto - EPS ? 'recebido' : recebido > EPS ? 'parcial' : rc._data < hoje ? 'atrasado' : 'previsto';
        const falta = enc ? 0 : r2(Math.max(0, previsto - recebido));
        // quanto a PJ consegue pagar do que falta (ponte PJ → PF)
        const cobre = rc.tipo === 'prolabore' && ponte && ponte.porItemMes && falta > EPS ? r2(recebido + Math.min(falta, ponte.porItemMes[rc.id] || 0)) : null;
        return montar({ recebimento: rc, titulo: nomeItem(rc), data: rc._data, ini, ate: receb[k + 1] ? prox : null,
          previsto, recebido, estado, falta, faltou: enc ? r2(Math.max(0, previsto - recebido)) : 0,
          base: enc || estado === 'recebido' ? recebido : previsto,
          podeVir: cobre != null && cobre < previsto - EPS ? cobre : null },
          destinosEnt.filter(i => i._data >= ini && i._data < prox), diretos.filter(m => m.data >= ini && m.data < prox));
      });
    } else {
      const rm = receitaMaquiagem(ctx);
      const recebido = rm.caixa.recebido, agendado = r2(rm.caixa.aReceber + rm.caixa.atrasado);
      const ligadas = new Set(todos.map(i => i.id));
      const prev = movs.filter(m => m.tabela === 'saidas' && !m.realizado && mesDe(m.data) === mes && !(m.planoItemId && ligadas.has(m.planoItemId)));
      const extras = prev.length ? [{ tipo: 'previsto', titulo: 'Previstas no Financeiro', data: prev[0].data, planejado: somaV(prev), distribuido: 0, pendente: somaV(prev), acima: 0, movs: prev }] : [];
      blocos = [montar({ recebimento: null, titulo: 'Clientes', data: null, ini: '0000-00-00', ate: null,
        previsto: r2(recebido + agendado), recebido, agendado, vencido: rm.caixa.atrasado,
        estado: agendado > EPS ? (recebido > EPS ? 'parcial' : 'previsto') : 'recebido', falta: agendado, faltou: 0,
        base: r2(recebido + agendado), podeVir: null }, destinosEnt, diretos, extras)];
    }
    const soma = k => r2(blocos.reduce((t, b) => t + (b[k] || 0), 0));
    const renda = soma('previsto');
    const fr = cfg && cfg.orcamento && cfg.orcamento.folgaRef != null ? num(cfg.orcamento.folgaRef) : 0.2;
    return {
      entidade, mes, blocos, renda, folga: soma('folga'), folgaPlanejada: soma('folgaPlanejada'), acima: soma('acima'),
      distribuido: soma('distribuido'), pendente: soma('pendente'), ref: r2(renda * fr), refPct: fr,
      proximo: blocos.find(b => !['recebido', 'encerrado'].includes(b.estado)) || null,
    };
  }

  // ── CALENDÁRIO (Carol, 2026-11-19) ──────────────────────
  // "Se eu gastar hoje, vai faltar para as contas do dia 1º? E do dia 15?"
  // Junta PJ + PF (o pró-labore é só dinheiro passando de uma conta para a
  // outra, então sai dos dois lados) de hoje até o fim do mês seguinte:
  //   entra → clientes "Previsto" (PJ) e receitas do plano (PF)
  //   sai   → grupo 'conta' (obrigatório: contas do plano, saídas previstas do
  //           Financeiro, fatura, conta com data em caixinha de juntar)
  //           grupo 'semanada' e grupo 'guardar' (aporte em caixinha de juntar)
  //           entram só se pedidos em opc.incluir
  // Mês seguinte sem plano criado: usa o modelo (prévia, nada é gravado).
  // opc.simular = { valor, data } → compra simulada; `desde` = primeiro dia em
  // que a compra cabe sem faltar dinheiro para nada do calendário.
  const GRUPO_EV = { pagamento: 'conta', previsto: 'conta', fatura: 'conta', caixinha: 'conta', semanada: 'semanada', aporte: 'guardar', simulado: 'simulado' };
  function eventosCalendario(ctx, opc) {
    const { movs, hoje, cfg } = ctx;
    const mes0 = mesDe(hoje), mes1 = addMes(mes0, 1);
    const ents = opc.entidades || ['PJ', 'PF'];
    const ctx0 = Object.assign({}, ctx, { mes: mes0 });
    const todos0 = itensDoMes(ctx.itens, mes0, movs, hoje, cfg);
    let itens1 = ctx.itens.filter(i => i.mes === mes1), previa = false;
    if (!itens1.length) {
      itens1 = previaItens(ctx.itens, mes1, cfg, ctx.contas);
      previa = itens1.length > 0;
    }
    const itensC1 = ctx.itens.filter(i => i.mes !== mes1).concat(itens1);
    const ctx1 = Object.assign({}, ctx, { mes: mes1, itens: itensC1 });
    const todos1 = itensDoMes(itensC1, mes1, movs, hoje, cfg);
    const saldos = {}, entra = [], sai = [];
    ents.forEach(ent => {
      const res = resumo(ent, ctx0);
      saldos[ent] = ctx.saldoPlanejamento?.[ent] ?? res.saldoBancario;
      const s0 = necessidades(ent, ctx0, todos0);
      if (res.faturaACobrir > EPS) s0.push({ data: hoje, venc: hoje, valor: res.faturaACobrir, tipo: 'fatura', titulo: 'Fatura do cartão' });
      s0.concat(necessidades(ent, ctx1, todos1, { semSaldoCaixinha: true })).forEach(e => {
        if (e.tipo === 'prolabore' || e.valor <= EPS) return;
        sai.push(Object.assign(e, { entidade: ent, grupo: e.obrigatoria ? 'conta' : (GRUPO_EV[e.tipo] || 'conta') }));
      });
      entradasPrevistas(ent, ctx0, todos0).concat(entradasPrevistas(ent, ctx1, todos1).filter(e => e.venc >= mes1 + '-01')).forEach(e => {
        if (e.tipo === 'prolabore' || e.valor <= EPS) return;
        entra.push(Object.assign(e, { entidade: ent }));
      });
    });
    return { saldos, inicio: r2(ents.reduce((t, e) => t + saldos[e], 0)), entra, sai, fim: ultimoDia(mes1), mes0, mes1, previa };
  }
  function calendario(ctx, opc) {
    opc = opc || {};
    const base = opc._base || eventosCalendario(ctx, opc);
    const inc = Object.assign({ semanada: false, guardar: false }, opc.incluir || {});
    const hoje = ctx.hoje;
    const saiBase = base.sai.filter(e => e.grupo === 'conta' || inc[e.grupo]);
    const sim = opc.simular && num(opc.simular.valor) > EPS ? { valor: r2(num(opc.simular.valor)), data: opc.simular.data && opc.simular.data > hoje ? opc.simular.data : hoje } : null;
    const evSim = d => ({ data: d, venc: d, valor: sim.valor, tipo: 'simulado', grupo: 'simulado', titulo: opc.simular.titulo || 'Compra (simulação)' });
    const copia = arr => arr.map(e => Object.assign({}, e));
    // dias: saldo no fim de cada dia (de hoje até o fim do mês seguinte)
    const diasDe = L => {
      const dias = [];
      let s = base.inicio, k = 0;
      const ev = L.eventos;
      for (let d = hoje; d <= base.fim; d = addDias(d, 1)) {
        const doDia = [];
        while (k < ev.length && ev[k].data === d) { doDia.push(ev[k]); s = ev[k].saldoApos; k++; }
        const minDia = doDia.reduce((m, e) => Math.min(m, e.saldoApos), doDia.length ? Infinity : s);
        dias.push({ data: d, saldo: r2(s), minimo: r2(minDia), eventos: doDia,
          entra: somaV(doDia.filter(e => e.lado === 'entra')), sai: somaV(doDia.filter(e => e.lado === 'sai')),
          falta: doDia.some(e => e.cobertura === 'falta') || minDia < -EPS });
      }
      return dias;
    };
    const L0 = linhaDoTempo(base.inicio, copia(base.entra), copia(saiBase));
    const L = sim ? linhaDoTempo(base.inicio, copia(base.entra), copia(saiBase).concat([evSim(sim.data)])) : L0;
    const dias0 = diasDe(L0), dias = sim ? diasDe(L) : dias0;
    const ev = L.eventos;
    const out = {
      inicio: base.inicio, saldos: base.saldos, eventos: ev, dias, fim: L.fim, minimo: L.minimo,
      diaMinimo: (dias.slice().sort((a, b) => a.minimo - b.minimo || a.data.localeCompare(b.data))[0] || {}).data || hoje,
      falta: L.minimo < -EPS ? { valor: r2(-L.minimo), data: L.primeiraFalta || (dias.find(x => x.minimo < -EPS) || {}).data } : null,
      previa: base.previa, mes0: base.mes0, mes1: base.mes1, ate: base.fim,
      soma: { conta: somaV(saiBase.filter(e => e.grupo === 'conta')), semanada: somaV(base.sai.filter(e => e.grupo === 'semanada')),
        guardar: somaV(base.sai.filter(e => e.grupo === 'guardar')), entra: somaV(base.entra) },
    };
    if (sim) {
      // Comprar no dia D tira o valor de todos os saldos daí em diante. Cabe se o
      // menor saldo (sem a compra) do fim do dia D em diante é >= valor — mesmo
      // que antes de D já falte (essa falta existe com ou sem a compra).
      const suf = new Array(dias0.length);   // suf[i] = menor saldo do fim do dia i em diante
      let mv = Infinity, md = null;           // menor saldo dos dias depois de i
      for (let i = dias0.length - 1; i >= 0; i--) {
        const d = dias0[i];
        suf[i] = mv < d.saldo ? { v: r2(mv), data: md } : { v: d.saldo, data: d.data };
        if (d.minimo <= mv) { mv = d.minimo; md = d.data; }
      }
      const idx = d => dias0.findIndex(x => x.data === d);
      const s0 = suf[idx(sim.data)] || { v: 0, data: sim.data };
      const iDesde = suf.findIndex((x, i) => i >= idx(sim.data) && x.v >= sim.valor - EPS);
      const iDesdeHoje = suf.findIndex(x => x.v >= sim.valor - EPS);
      out.simulacao = {
        valor: sim.valor, data: sim.data, ok: s0.v >= sim.valor - EPS,
        depois: r2(s0.v - sim.valor), dataPior: s0.data,                       // menor saldo depois da compra
        falta: s0.v < sim.valor - EPS ? { valor: r2(sim.valor - Math.max(0, s0.v)), data: s0.data } : null,
        desde: iDesde >= 0 ? dias0[iDesde].data : null,                        // primeiro dia (a partir da data escolhida) em que cabe
        antes: iDesdeHoje >= 0 && dias0[iDesdeHoje].data < sim.data ? dias0[iDesdeHoje].data : null,
      };
    }
    return out;
  }

  // ── CAIXINHAS ───────────────────────────────────────────
  function caixinha(cx, ctx) {
    const { movs, itens, mes, hoje, cfg } = ctx;
    const ini = addDias(`${mes}-01`, -1);
    const fim = ultimoDia(mes);
    const ate = hoje < fim ? hoje : fim;
    const saldoInicio = saldoConta(cx, movs, ini, cfg).saldo;
    const sAtual = saldoConta(cx, movs, ate, cfg);
    const noMes = m => mesDe(m.data) === mes && m.realizado;
    const aportes = movs.filter(m => noMes(m) && m.natureza !== 'entrada' && m.natureza !== 'saida' && m.destinoId === cx.id);
    const saidasCx = movs.filter(m => noMes(m) && (m.natureza === 'transferencia' || m.natureza === 'ajuste') && m.contaId === cx.id);
    const usos = movs.filter(m => mesDe(m.competencia || m.data) === mes && m.realizado && m.classe === 'despesa' && m.caixinhaId === cx.id);
    const im = itensDoMes(itens, mes, movs, hoje, cfg).filter(i => i.caixinhaId === cx.id);
    const aportePrevisto = r2(im.filter(i => i.tipo === 'aporte').reduce((t, i) => t + num(i.valor), 0));
    const usoPrevisto = r2(im.filter(i => i.tipo === 'pagamento').reduce((t, i) => t + num(i.valor), 0));
    const totalAportado = r2(aportes.reduce((t, m) => t + m.valor, 0));
    const totalUsado = r2(usos.reduce((t, m) => t + m.valor, 0));
    // usado = tudo o que pertence à caixinha; parte saiu dela, parte direto da conta
    const usadoDireto = r2(usos.reduce((t, m) => t + (m.valorDireto != null ? m.valorDireto : 0), 0));
    // destinado = guardado na caixinha + gasto direto da conta nas categorias dela
    const destinado = modoCaixinha(cx) === 'guardar' ? r2(totalAportado + usadoDireto) : totalAportado;
    return {
      caixinha: cx, saldoInicio, saldoAtual: sAtual.saldo, conferido: sAtual.conferido,
      aportePrevisto, aportado: totalAportado, destinado, aporteFalta: r2(Math.max(0, aportePrevisto - destinado)),
      usoPrevisto, usado: totalUsado, usadoDireto, usadoDaCaixinha: r2(totalUsado - usadoDireto), aportes, usos, retiradas: saidasCx,
      composicao: im.filter(i => i.tipo === 'pagamento'), itensAporte: im.filter(i => i.tipo === 'aporte'),
    };
  }

  // Despesas fixas (e qualquer caixinha com pagamentos planejados):
  // previsto, vencimento, pago, data do pagamento, diferença.
  function composicao(cx, ctx) {
    const c = caixinha(cx, ctx);
    return c.composicao.map(i => {
      const pago = i._realizado;
      const datas = i._movs.map(m => m.data).sort();
      return {
        item: i, descricao: i.descricao, previsto: num(i.valor), vencimento: i._data,
        pago, dataPagamento: datas.length ? datas[datas.length - 1] : '',
        diferenca: pago > 0 ? r2(pago - num(i.valor)) : null, status: i._status,
      };
    });
  }

  // ── SEMANADAS ───────────────────────────────────────────
  function semanadas(entidade, ctx) {
    const { contas, movs, itens, mes, hoje, cfg } = ctx;
    const cx = caixinhaPorFinalidade(contas, entidade, 'semanada');
    if (!cx) return null;
    const im = itensDoMes(itens, mes, movs, hoje, cfg).filter(i => i.caixinhaId === cx.id && i.tipo === 'aporte');
    const atendimentos = entidade === 'PJ' ? atendimentosPorData(movs) : null;
    const linhas = semanas(mes, cfg).map(w => {
      const dentro = d => d >= w.ini && d <= w.fim;
      const itensW = im.filter(i => i._semana === w.n);
      const idsW = new Set(itensW.map(i => i.id));
      const previsto = r2(itensW.reduce((t, i) => t + num(i.valor), 0));
      // aporte ligado a item da semana conta para a semana do item;
      // aporte avulso conta pela data
      const reservas = movs.filter(m => m.natureza === 'transferencia' && m.destinoId === cx.id && m.realizado &&
        (m.planoItemId ? idsW.has(m.planoItemId) : dentro(m.data)));
      const reservado = r2(reservas.reduce((t, m) => t + m.valor, 0));
      const gastosW = movs.filter(m => m.classe === 'despesa' && m.realizado && m.caixinhaId === cx.id && dentro(m.data));
      const porCategoria = {};
      gastosW.forEach(m => { porCategoria[m.categoria] = r2((porCategoria[m.categoria] || 0) + m.valor); });
      const gasto = r2(gastosW.reduce((t, m) => t + m.valor, 0));
      let atend = null;
      if (atendimentos) atend = Object.keys(atendimentos).filter(dentro).reduce((t, d) => t + atendimentos[d], 0);
      // Orçamento da semana = o planejado (sem plano, vale o que foi reservado).
      // "Reservado" e "gasto" ficam separados: dá para gastar antes de reservar.
      const orcamento = previsto > EPS ? previsto : reservado;
      return {
        semana: w, previsto, reservado, gasto, porCategoria, gastos: gastosW, reservas,
        saldo: r2(reservado - gasto), diferenca: r2(previsto - gasto),
        orcamento, podeGastar: r2(orcamento - gasto), acima: r2(Math.max(0, gasto - orcamento)),
        faltaReservar: r2(Math.max(0, previsto - reservado)), gastoSemReserva: r2(Math.max(0, gasto - reservado)),
        estourou: gasto > orcamento + EPS,
        atendimentos: atend, custoPorAtendimento: atend ? r2(gasto / atend) : null,
        passada: w.fim < hoje, atual: hoje >= w.ini && hoje <= w.fim,
      };
    });
    return { caixinha: cx, linhas,
      previsto: r2(linhas.reduce((t, l) => t + l.previsto, 0)),
      reservado: r2(linhas.reduce((t, l) => t + l.reservado, 0)),
      gasto: r2(linhas.reduce((t, l) => t + l.gasto, 0)) };
  }

  // atendimentos PJ por data de serviço: cliente+data únicos (sinal e
  // restante da mesma cliente no mesmo dia = 1 atendimento)
  function atendimentosPorData(movs) {
    const vistos = new Set(), porData = {};
    movs.filter(m => m.tabela === 'entries' && m.dataServ).forEach(m => {
      const k = `${(m.cliente || '').toLowerCase().trim()}|${m.dataServ}`;
      if (vistos.has(k)) return;
      vistos.add(k);
      porData[m.dataServ] = (porData[m.dataServ] || 0) + 1;
    });
    return porData;
  }

  // ── RECEITA DA MAQUIAGEM ────────────────────────────────
  // Duas leituras, sem misturar: pelo CAIXA (data do pagamento) e pelo
  // SERVIÇO (data do atendimento). Agendado ≠ recebido.
  function receitaMaquiagem(ctx) {
    const { movs, mes, hoje } = ctx;
    const ent = movs.filter(m => m.tabela === 'entries');
    const caixa = ent.filter(m => mesDe(m.data) === mes);
    const serv = ent.filter(m => mesDe(m.dataServ || m.data) === mes);
    const s = (arr, f) => r2(arr.filter(f).reduce((t, m) => t + m.valor, 0));
    return {
      caixa: {
        recebido: s(caixa, m => m.realizado),
        aReceber: s(caixa, m => !m.realizado && m.data >= hoje),
        atrasado: s(caixa, m => !m.realizado && m.data < hoje),
        naoConciliado: s(caixa, m => m.realizado && !m.conciliado),
      },
      servico: {
        contratado: s(serv, () => true),
        recebido: s(serv, m => m.realizado),
        pendente: s(serv, m => !m.realizado),
        atendimentos: Object.values(atendimentosPorData(serv)).reduce((a, b) => a + b, 0),
      },
      atrasadosLista: ent.filter(m => !m.realizado && m.data < hoje).sort((a, b) => a.data.localeCompare(b.data)),
    };
  }

  // ── DÍVIDAS ─────────────────────────────────────────────
  function divida(d, movs) {
    const pagos = movs.filter(m => m.dividaId === d.id && m.realizado && m.natureza === 'saida');
    const posRef = d.dataSaldo ? pagos.filter(m => m.data > d.dataSaldo) : pagos;
    const pagoPosRef = r2(posRef.reduce((t, m) => t + m.valor, 0));
    const parcelasPagas = posRef.length;
    const parcelasRest = d.parcelasRestantes != null && d.parcelasRestantes !== ''
      ? Math.max(0, Number(d.parcelasRestantes) - parcelasPagas) : null;
    const emAbertoEst = d.totalEmAberto != null && d.totalEmAberto !== ''
      ? r2(Math.max(0, num(d.totalEmAberto) - pagoPosRef)) : null;
    return { divida: d, pagamentos: pagos, totalPago: r2(pagos.reduce((t, m) => t + m.valor, 0)),
             pagoPosRef, parcelasRestantesEst: parcelasRest, emAbertoEstimado: emAbertoEst };
  }

  // ── PAINEL DO MÊS (Planejar → Distribuir → Gastar → Acompanhar) ──
  // Tudo sai do PLANO + do que foi registrado. Não depende de extrato.

  // Semana em foco: a atual; mês passado → a última; mês futuro → a primeira
  function semanaFoco(sem, mes, hoje) {
    if (!sem || !sem.linhas.length) return null;
    return sem.linhas.find(l => l.atual) || (mes < mesDe(hoje) ? sem.linhas[sem.linhas.length - 1] : sem.linhas[0]);
  }

  // Números de cada caixinha no mês, sem misturar:
  //   meta (aportes planejados) · transferido · falta transferir · usado ·
  //   disponível do mês = transferido − usado (sem saldo de meses anteriores)
  function metasCaixinhas(entidade, ctx) {
    return ctx.contas.filter(c => c.entidade === entidade && c.tipo === 'caixinha' && c.ativa !== false).map(cx => {
      const c = caixinha(cx, ctx);
      const teto = Math.max(c.aportePrevisto, c.usoPrevisto, c.aportado) + Math.max(0, c.saldoInicio);
      // Caixinha anual: usar num mês mais do que guardou nele é normal —
      // só passa do orçamento quando o usado no ano passa da meta do ano.
      const ano = caixinhaAnual(cx, ctx.cfg) ? anoCaixinha(cx, ctx) : null;
      return {
        caixinha: cx, meta: c.aportePrevisto, transferido: c.aportado, destinado: c.destinado, falta: c.aporteFalta,
        usado: c.usado, usadoDireto: c.usadoDireto, usadoDaCaixinha: c.usadoDaCaixinha,
        usoPrevisto: c.usoPrevisto, disponivelMes: r2(c.aportado - c.usado),
        estourou: ano ? ano.estourou : c.usado > teto + EPS,
        acima: ano ? r2(Math.max(0, ano.usado - ano.metaAnual)) : r2(Math.max(0, c.usado - teto)), anual: ano,
        saldoAtual: c.saldoAtual, saldoInicio: c.saldoInicio, conferido: c.conferido,
        itensAporte: c.itensAporte, composicao: c.composicao, usos: c.usos,
      };
    });
  }

  // ── CAIXINHAS ANUAIS (Sazonais, Cursos e investimentos) ──
  // Meta pensada no ano e dividida por mês só para ter um ritmo: há meses
  // em que se guarda/gasta mais, menos ou nada. Mostra os dois lados:
  // o mês (meta do mês do plano) e o ano (meta anual, guardado, usado).
  // Ano = 12 meses a partir de cfg.anoCaixinhas.mesInicio (padrão: mês em
  // que o fluxo começou).
  function cicloAno(mes, cfg) {
    const padrao = cfg && cfg.inicioFluxo ? Number(cfg.inicioFluxo.slice(5, 7)) : 1;
    const ini = Number(cfg && cfg.anoCaixinhas && cfg.anoCaixinhas.mesInicio) || padrao || 1;
    const [y, m] = mes.split('-').map(Number);
    const inicio = `${m >= ini ? y : y - 1}-${String(ini).padStart(2, '0')}`;
    const meses = Array.from({ length: 12 }, (_, k) => addMes(inicio, k));
    return { inicio, fim: meses[11], meses, mesInicio: ini };
  }
  function caixinhaAnual(cx, cfg) {
    const ma = cfg && cfg.metaAnual && cfg.metaAnual[cx.id];
    if (ma === 0) return false;                      // desligado de propósito
    return ['sazonais', 'cursos'].includes(cx.finalidade) || num(ma) > EPS;
  }
  function anoCaixinha(cx, ctx) {
    const { itens, movs, mes, cfg } = ctx;
    const hoje = ctx.hoje || '9999-12-31';
    const ciclo = cicloAno(mes, cfg);
    const inicioFluxo = cfg && cfg.inicioFluxo ? mesDe(cfg.inicioFluxo) : '';
    const comPlano = new Set(itens.filter(i => i.mes !== 'modelo').map(i => i.mes));
    const aporte = i => i.tipo === 'aporte' && i.caixinhaId === cx.id && !i.dispensado && !i.reprogramadoPara;
    const meses = ciclo.meses.map(mm => {
      const antes = !!inicioFluxo && mm < inicioFluxo;
      let its = [], fonte = 'plano';
      if (antes) fonte = 'antes';
      else if (comPlano.has(mm)) its = itens.filter(i => i.mes === mm && aporte(i));
      else { fonte = 'modelo'; its = previaItens(itens, mm, cfg, ctx.contas).filter(aporte); }
      const meta = its.reduce((t, i) => t + num(i.valor), 0);
      // só o que já tinha dia para acontecer (nada vira "atrasado" antes da data)
      const metaVencida = its.filter(i => dataDoDia(mm, i.dia) <= hoje).reduce((t, i) => t + num(i.valor), 0);
      const noMes = m => mesDe(m.data) === mm && m.realizado;
      const transferido = movs.filter(m => noMes(m) && m.natureza === 'transferencia' && m.destinoId === cx.id).reduce((t, m) => t + m.valor, 0);
      const doMes = movs.filter(m => mesDe(m.competencia || m.data) === mm && m.realizado && m.classe === 'despesa' && m.caixinhaId === cx.id);
      const usadoM = r2(doMes.reduce((t, m) => t + m.valor, 0));
      const diretoM = r2(doMes.reduce((t, m) => t + (m.valorDireto != null ? m.valorDireto : 0), 0));
      return { mes: mm, meta: r2(meta), metaVencida: r2(metaVencida), fonte, antes, transferido: r2(transferido), usado: usadoM,
        usadoDireto: diretoM, destinado: r2(transferido + diretoM), usos: doMes, atual: mm === mes, passado: mm < mes };
    });
    const soma = (arr, f) => r2(arr.reduce((t, x) => t + f(x), 0));
    const somaMetas = soma(meses, x => x.meta);
    const sazonais = cx.finalidade === 'sazonais' ? soma((cfg && cfg.sazonais) || [], s => num(s.anual)) : 0;
    const definida = num(cfg && cfg.metaAnual && cfg.metaAnual[cx.id]);
    const metaAnual = definida > EPS ? r2(definida) : sazonais > EPS ? sazonais : somaMetas;
    const fonteMeta = definida > EPS ? 'definida' : sazonais > EPS ? 'sazonais' : 'meses';
    const guardado = soma(meses, x => x.transferido);
    const usado = soma(meses, x => x.usado);
    // gasto direto da conta já é dinheiro do ano que foi para esta finalidade
    const usadoDireto = soma(meses, x => x.usadoDireto);
    const destinado = r2(guardado + usadoDireto);
    const planejadoAteAgora = soma(meses, x => x.metaVencida);
    const mesRef = mesDe(hoje) < ciclo.inicio ? ciclo.inicio : mesDe(hoje) > ciclo.fim ? ciclo.fim : mesDe(hoje);
    const restantes = meses.filter(x => x.mes >= mesRef && !x.antes).length;
    const faltaGuardar = r2(Math.max(0, metaAnual - destinado));
    // por categoria (quanto já usou de cada finalidade no ano)
    const porCat = {};
    meses.forEach(x => x.usos.forEach(m => { porCat[m.categoria || 'Outros'] = r2((porCat[m.categoria || 'Outros'] || 0) + m.valor); }));
    const orc = cx.finalidade === 'sazonais' ? ((cfg && cfg.sazonais) || []) : [];
    const categorias = orc.map(s => ({ nome: s.nome, anual: num(s.anual), usado: porCat[s.nome] || 0 }))
      .concat(Object.keys(porCat).filter(k => !orc.some(s => s.nome === k)).map(k => ({ nome: k, anual: 0, usado: porCat[k] })))
      .map(c => Object.assign(c, { resta: r2(c.anual - c.usado) }));
    return {
      caixinha: cx, ciclo, meses, metaAnual, fonteMeta, somaMetas, guardado, usado, usadoDireto, destinado,
      faltaGuardar, restaGastar: r2(metaAnual - usado), estourou: usado > metaAnual + EPS && metaAnual > EPS,
      planejadoAteAgora, ritmo: r2(destinado - planejadoAteAgora),   // + adiantada · − atrás (só datas que já passaram)
      mesesRestantes: restantes, sugestaoMes: restantes ? r2(faltaGuardar / restantes) : 0,
      mediaMes: r2(metaAnual / 12), categorias,
    };
  }

  function painelMes(entidade, ctx) {
    const { movs, itens, mes, hoje, cfg } = ctx;
    const todos = itensDoMes(itens, mes, movs, hoje, cfg);
    const vivo = i => !['dispensado', 'reprogramado'].includes(i._status);
    const soma = (arr, f) => r2(arr.reduce((t, x) => t + f(x), 0));
    const res = resumo(entidade, ctx);
    const out = { entidade, mes, resumo: res };

    // 1. Receber
    if (entidade === 'PF') {
      const its = todos.filter(i => vivo(i) && (i.tipo === 'prolabore' || (i.tipo === 'receita' && i.entidade === 'PF'))).map(i => {
        const rec = r2(i.tipo === 'prolabore' ? recebidoPF(i, movs) : i._realizado);
        // parcela encerrada: conta só o que entrou (o que faltou fica à parte)
        const enc = i._status === 'encerrado';
        return { item: i, previsto: enc ? Math.min(rec, num(i.valor)) : num(i.valor), recebido: rec, encerrado: enc,
          faltou: enc ? r2(Math.max(0, num(i.valor) - rec)) : 0, falta: enc ? 0 : r2(Math.max(0, num(i.valor) - rec)) };
      });
      const recebido = soma(its, x => Math.min(x.recebido, x.previsto));
      out.receber = { previsto: soma(its, x => x.previsto), recebido, itens: its, faltou: soma(its, x => x.faltou),
        foraDoPlano: r2(Math.max(0, res.entrou - soma(its, x => x.recebido))) };
    } else {
      const rm = receitaMaquiagem(ctx);
      out.receber = { previsto: r2(rm.caixa.recebido + rm.caixa.aReceber + rm.caixa.atrasado), recebido: rm.caixa.recebido,
        vencido: rm.caixa.atrasado, itens: [] };
      const pro = todos.filter(i => vivo(i) && i.tipo === 'prolabore');
      const pago = soma(pro, i => Math.min(num(i.valor), i._realizado));
      const faltou = soma(pro, i => i._faltou || 0);
      out.prolabore = { previsto: r2(soma(pro, i => num(i.valor)) - faltou), pago, faltou, itens: pro };
      out.prolabore.falta = r2(Math.max(0, out.prolabore.previsto - pago));
    }
    out.receber.falta = r2(Math.max(0, out.receber.previsto - out.receber.recebido));

    // 2. Distribuir (reservar nas caixinhas)
    const cxs = metasCaixinhas(entidade, ctx);
    const comMeta = cxs.filter(c => c.meta > EPS && modoCaixinha(c.caixinha) === 'guardar');
    out.caixinhas = cxs;
    out.reservar = { meta: soma(comMeta, c => c.meta), transferido: soma(comMeta, c => Math.min(c.destinado, c.meta)),
      falta: soma(comMeta, c => c.falta), caixinhas: comMeta };

    // 3. Gastar
    const fora = movs.filter(m => m.entidade === entidade && m.classe === 'despesa' && m.realizado &&
      !m.caixinhaId && !m.planoItemId && mesDe(m.competencia || m.data) === mes);
    out.gastar = { planejado: res.previstoGastar, gasto: res.gastos, foraDoPlano: soma(fora, m => m.valor), foraLista: fora };

    // 4. Semanada da semana em foco
    out.semanadas = semanadas(entidade, ctx);
    out.semana = semanaFoco(out.semanadas, mes, hoje);

    // 5. Próximas ações
    out.acoes = proximasAcoes(entidade, ctx, { itens: todos, cxs, sem: out.semana });

    // 6. Quadro do mês: hoje → comprometido → para onde vai → fecha o mês?
    out.quadro = quadroMes(entidade, ctx, { itens: todos, resumo: res });

    // 7. Os cinco dinheiros (Hoje) e a distribuição de cada recebimento
    out.proxEntrada = entidade === 'PF' && out.quadro.atual ? proximaEntrada(out.quadro, hoje) : null;
    out.dinheiros = dinheiros(out.quadro, out.proxEntrada ? out.proxEntrada.data : null);
    out.distribuicao = distribuicao(entidade, ctx, { itens: todos, semanadas: out.semanadas, ponte: out.quadro.ponte });
    return out;
  }

  // Próximas ações, da mais urgente para a menos urgente. Nada vira "feito"
  // pela data: cada ação abre o registro do que aconteceu de verdade.
  //   grupo: atencao (passou do orçamento) · atrasado · hoje · semana · mes · conferir
  //   nivel: erro (vermelho) · alerta (âmbar) · neutro
  function proximasAcoes(entidade, ctx, pre) {
    const { movs, mes, hoje, cfg } = ctx;
    pre = pre || {};
    const todos = pre.itens || itensDoMes(ctx.itens, mes, movs, hoje, cfg);
    const sem = pre.sem !== undefined ? pre.sem : semanaFoco(semanadas(entidade, ctx), mes, hoje);
    const out = [];
    if (sem && sem.atual && sem.estourou)
      out.push({ tipo: 'semanada', grupo: 'atencao', nivel: 'erro', semana: sem, valor: sem.acima });
    (pre.cxs || metasCaixinhas(entidade, ctx)).filter(c => c.estourou && modoCaixinha(c.caixinha) === 'guardar')
      .forEach(c => out.push({ tipo: 'caixinha', grupo: 'atencao', nivel: 'erro', caixinha: c.caixinha, metas: c, valor: c.acima }));

    const wHoje = semanas(mes, cfg).find(w => hoje >= w.ini && hoje <= w.fim);
    todos.filter(i => PENDENTE(i._status) && (i.entidade === entidade || (entidade === 'PF' && i.tipo === 'prolabore'))
      && !aporteOpcional(i, ctx.contas)).forEach(i => {
      const grupo = i._data < hoje ? 'atrasado' : i._data === hoje ? 'hoje' : (wHoje && i._data <= wHoje.fim) ? 'semana' : 'mes';
      const nivel = grupo === 'atrasado' ? (i.tipo === 'pagamento' ? 'erro' : 'alerta') : grupo === 'hoje' ? 'alerta' : 'neutro';
      out.push({ tipo: 'item', grupo, nivel, item: i, data: i._data, valor: i._falta });
    });

    if (entidade === 'PJ') {
      const venc = movs.filter(m => m.tabela === 'entries' && !m.realizado && m.data && m.data < hoje && mesDe(m.data) <= mes)
        .sort((a, b) => a.data.localeCompare(b.data));
      if (venc.length) out.push({ tipo: 'clientes', grupo: 'atrasado', nivel: 'alerta', qtd: venc.length, lista: venc,
        data: venc[0].data, valor: r2(venc.reduce((t, m) => t + m.valor, 0)) });
    }
    const naoConf = ctx.contas.filter(c => c.entidade === entidade && c.ativa !== false && c.tipo !== 'antiga' &&
      (c.saldoInicial == null || c.saldoInicial === '' || !c.dataSaldoInicial));
    if (naoConf.length) out.push({ tipo: 'conferir', grupo: 'conferir', nivel: 'neutro', qtd: naoConf.length, contas: naoConf });
    // Saída não precisa de caixinha (ex.: pagamento de equipe): basta ter categoria.
    // Só pede organizar a saída sem categoria e sem caixinha/item.
    const semCx = movs.filter(m => m.entidade === entidade && m.classe === 'despesa' && m.realizado && !m.caixinhaId &&
      !m.planoItemId && !m.semCaixinha && semCategoria(m) && mesDe(m.data) === mes);
    if (semCx.length) out.push({ tipo: 'classificar', grupo: 'conferir', nivel: 'neutro', qtd: semCx.length, movs: semCx,
      valor: r2(semCx.reduce((t, m) => t + m.valor, 0)) });
    const ordem = { atencao: 0, atrasado: 1, hoje: 2, semana: 3, mes: 4, conferir: 5 };
    return out.sort((a, b) => ordem[a.grupo] - ordem[b.grupo] || String(a.data || '').localeCompare(String(b.data || '')));
  }

  // Resumo curto e estável de uma linha de extrato (para lembrar as ignoradas)
  function hashRef(ref) {
    let h = 5381;
    const s = String(ref || '');
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + s.length.toString(36);
  }

  // ── CONCILIAÇÃO DE EXTRATO ──────────────────────────────
  // Para cada linha do extrato (valor com sinal), procura o lançamento
  // equivalente já registrado na mesma conta. Encontrou → concilia (não
  // cria outro). Recebimento de cliente "Previsto" também casa: vira
  // Realizado em vez de virar uma segunda receita.
  function casarExtrato(linhas, contaId, movs, cfg) {
    const tol = (cfg && cfg.toleranciaDias != null) ? cfg.toleranciaDias : 5;
    const usados = new Set();
    const refs = new Set(movs.map(m => m.extratoRef).filter(Boolean));
    // linhas que a Carol mandou ignorar numa importação anterior (por conta)
    const ign = new Set(((cfg && cfg.extratoIgnorados) || {})[contaId] || []);
    return linhas.map(l => {
      const valor = r2(Math.abs(l.valor));
      const credito = l.valor > 0;
      if (l.ref && refs.has(l.ref)) return { linha: l, acao: 'duplicada', match: null };
      if (l.ref && ign.has(hashRef(l.ref))) return { linha: l, acao: 'duplicada', match: null, ignoradaAntes: true };
      const cands = movs.filter(m => {
        if (usados.has(m.key) || m.conciliado) return false;
        if (Math.abs(m.valor - valor) > 0.009) return false;
        if (Math.abs(difDias(m.data || l.data, l.data)) > tol) return false;
        if (credito) {
          if (m.natureza === 'entrada') return m.contaId === contaId;
          return (m.natureza === 'transferencia' || m.natureza === 'ajuste') && m.destinoId === contaId;
        }
        if (m.natureza === 'saida') return m.contaId === contaId;   // inclui saída PJ "Previsto" (vira Pago)
        return (m.natureza === 'transferencia' || m.natureza === 'ajuste') && m.contaId === contaId;
      }).sort((a, b) => (Math.abs(difDias(a.data, l.data)) - Math.abs(difDias(b.data, l.data)))
                     || ((b.realizado ? 1 : 0) - (a.realizado ? 1 : 0)));
      const match = cands[0] || null;
      if (match) usados.add(match.key);
      return { linha: l, acao: match ? 'conciliar' : 'novo', match,
               viraRealizado: !!(match && !match.realizado) };
    });
  }

  // Chave estável de uma linha de extrato (dedup entre importações)
  function refExtrato(contaId, l, ordemNoDia) {
    const d = String(l.descricao || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 40);
    return `${contaId}|${l.data}|${r2(l.valor).toFixed(2)}|${d}|${ordemNoDia || 0}`;
  }

  // ── ANÁLISES ────────────────────────────────────────────
  function analiseMes(entidade, ctx) {
    const im = itensDoMes(ctx.itens, ctx.mes, ctx.movs, ctx.hoje, ctx.cfg).filter(i => i.entidade === entidade);
    const vivos = im.filter(i => !['dispensado', 'reprogramado'].includes(i._status));
    const planejado = r2(vivos.reduce((t, i) => t + num(i.valor), 0));
    const executado = r2(vivos.reduce((t, i) => t + Math.min(num(i.valor), i._realizado), 0));
    const acima = im.filter(i => i._excedente > EPS);
    const sem = semanadas(entidade, ctx);
    const cxs = ctx.contas.filter(c => c.entidade === entidade && c.tipo === 'caixinha' && c.ativa !== false)
      .map(c => caixinha(c, ctx));
    // gastos fora de qualquer caixinha (não planejados)
    const foraCx = ctx.movs.filter(m => m.entidade === entidade && m.classe === 'despesa' && m.realizado &&
      !m.caixinhaId && !m.planoItemId && mesDe(m.competencia || m.data) === ctx.mes);
    const cumprimento = planejado > 0 ? r2(executado / planejado * 100) : null;
    return {
      planejado, executado, cumprimento, acima, semanadas: sem, caixinhas: cxs,
      foraDasCaixinhas: foraCx, totalForaCx: r2(foraCx.reduce((t, m) => t + m.valor, 0)),
      estouros: cxs.filter(c => c.usado > c.aportePrevisto + c.saldoInicio + EPS && c.usado > 0),
    };
  }

  // Série histórica (n meses até `mes`) de semanadas e plano × real
  function historico(entidade, ctx, n) {
    const out = [];
    for (let k = n - 1; k >= 0; k--) {
      const mes = addMes(ctx.mes, -k);
      const c = Object.assign({}, ctx, { mes });
      const a = analiseMes(entidade, c);
      out.push({ mes, planejado: a.planejado, executado: a.executado, cumprimento: a.cumprimento,
        semanadaPrevista: a.semanadas ? a.semanadas.previsto : 0,
        semanadaReservada: a.semanadas ? a.semanadas.reservado : 0,
        semanadaGasta: a.semanadas ? a.semanadas.gasto : 0,
        foraCx: a.totalForaCx });
    }
    return out;
  }

  // ── PLANO: criar mês a partir do modelo / mês anterior ──
  // Retorna NOVOS objetos (cópia). Itens do mês de origem não mudam.
  // Itens avulsos (pontuais / reprogramados) não se repetem.
  // Vigência: item com mesInicio/mesFim só entra nos meses dentro do intervalo
  // (parcelas, dívidas com fim, compromissos temporários).
  const vigente = (i, mes) => (!i.mesInicio || mes >= i.mesInicio) && (!i.mesFim || mes <= i.mesFim);
  function copiarItens(itensOrigem, mesDestino, planoId, novoId) {
    return itensOrigem.filter(i => !i.avulso && vigente(i, mesDestino)).map((i, k) => ({
      id: novoId(), planoId, mes: mesDestino, entidade: i.entidade, tipo: i.tipo,
      dia: Math.min(Number(i.dia) || 1, 31), descricao: i.descricao, valor: num(i.valor),
      contaId: i.contaId || null, caixinhaId: i.caixinhaId || null, categoria: i.categoria || '',
      dividaId: i.dividaId || null, ordem: i.ordem != null ? i.ordem : k, dispensado: false,
      reprogramadoPara: null, avulso: false, obs: '',
      mesInicio: i.mesInicio || null, mesFim: i.mesFim || null, parcelas: i.parcelas || null,
      origemItemId: i.mes === 'modelo' ? i.id : (i.origemItemId || null),
    }));
  }
  // Mês sem plano: prévia (nada gravado). Orçamento-base ativo → gerado dele
  // (orcamento.js); senão, cópia do modelo.
  function previaItens(itens, mes, cfg, contas) {
    let n = 0;
    if (typeof ORC !== 'undefined' && ORC.ativo(cfg, mes))
      return ORC.gerarItensMes(cfg.orcamento, mes, cfg, contas || []).map(g => Object.assign({ id: 'previa_' + (n++), planoId: 'previa', mes,
        dispensado: false, reprogramadoPara: null, avulso: false, obs: '', origemItemId: 'orc:' + g.chave }, g));
    return copiarItens(itens.filter(i => i.mes === 'modelo'), mes, 'previa', () => 'previa_' + (n++));
  }
  function difMeses(a, b) { const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number); return (ya - yb) * 12 + (ma - mb); }
  // "Consultoria financeira (2/5)" — número da parcela calculado pelo mês
  function nomeItem(i) {
    if (!i.parcelas || !i.mesInicio) return i.descricao;
    if (i.mes === 'modelo') return i.descricao + ' (' + i.parcelas + 'x)';
    return i.descricao + ' (' + (difMeses(i.mes, i.mesInicio) + 1) + '/' + i.parcelas + ')';
  }

  // ── AUTOMAÇÃO (só leitura: não grava nada) ──────────────
  const semAcento = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function grupoDaCategoria(ent, cat, cfg) {
    const c = ((cfg && cfg.categorias && cfg.categorias[ent]) || []).find(x => semAcento(x.nome) === semAcento(cat));
    return c ? c.grupo : null;
  }
  function finalidadeDaCategoria(ent, cat, cfg) {
    if (!cfg || !cat) return null;
    const porCat = (cfg.caixinhaPorCategoria || {})[ent] || {};
    const k = Object.keys(porCat).find(x => semAcento(x) === semAcento(cat));
    if (k) return porCat[k];
    const g = grupoDaCategoria(ent, cat, cfg);
    return g ? (((cfg.caixinhaPorGrupo || {})[ent] || {})[g] || null) : null;
  }
  function caixinhaDaCategoria(contas, ent, cat, cfg) {
    const f = finalidadeDaCategoria(ent, cat, cfg);
    return f ? caixinhaPorFinalidade(contas, ent, f) : null;
  }

  // Um lançamento sem item do plano casa com qual item? (mesmo mês)
  function itemCompativel(m, i) {
    if (i.tipo === 'aporte') return m.natureza === 'transferencia' && m.destinoId === i.caixinhaId && m.tipoTransf !== 'resgate';
    if (i.tipo === 'prolabore') return m.tabela === 'saidas' && m.classe === 'prolabore';
    if (i.tipo === 'pagamento') return m.natureza === 'saida' && m.classe === 'despesa' && m.entidade === i.entidade &&
      !!i.categoria && semAcento(m.categoria) === semAcento(i.categoria) && (!m.caixinhaId || !i.caixinhaId || m.caixinhaId === i.caixinhaId);
    if (i.tipo === 'receita') return m.natureza === 'entrada' && m.classe === 'receita' && m.entidade === 'PF' && i.entidade === 'PF' &&
      !!i.categoria && semAcento(m.categoria) === semAcento(i.categoria);
    return false;
  }

  // Aplica, em memória, o que dá para deduzir sem perguntar:
  //  1) liga lançamentos ao item do plano compatível (mesmo mês, com saldo a cumprir)
  //  2) herda caixinha e dívida do item ligado
  //  3) deduz a caixinha pela categoria (config caixinhaPorGrupo/Categoria)
  // Escolha explícita da Carol (inclusive "nenhum") sempre vence.
  function automatizar(movs, itens, contas, cfg) {
    const inicio = (cfg && cfg.inicioFluxo) || '';
    const alias = (cfg && cfg.aliasCategorias) || {};
    movs.forEach(m => { const a = (alias[m.entidade] || {})[m.categoria]; if (a) { m.categoriaOriginal = m.categoria; m.categoria = a; } });
    const porId = {};
    itens.forEach(i => { porId[i.id] = i; });
    const usado = {};
    movs.forEach(m => { if (m.planoItemId && porId[m.planoItemId] && m.realizado) usado[m.planoItemId] = (usado[m.planoItemId] || 0) + m.valor; });
    const cap = i => num(i.valor) - (usado[i.id] || 0);
    const porMes = {};
    itens.forEach(i => { if (i.mes !== 'modelo' && !i.dispensado && !i.reprogramadoPara) (porMes[i.mes] = porMes[i.mes] || []).push(i); });
    movs.filter(m => !m.planoItemId && !m.semVinculo && m.realizado && m.data >= inicio)
      .sort((a, b) => a.data.localeCompare(b.data)).forEach(m => {
        const cands = (porMes[mesDe(m.data)] || []).filter(i => cap(i) > EPS && itemCompativel(m, i));
        if (!cands.length) return;
        const exato = i => Math.abs(cap(i) - m.valor) < 0.01 ? 0 : 1;
        const dist = i => Math.abs(difDias(dataDoDia(i.mes, i.dia), m.data));
        cands.sort((a, b) => exato(a) - exato(b) || dist(a) - dist(b));
        m.planoItemId = cands[0].id; m.autoVinculo = true;
        usado[cands[0].id] = (usado[cands[0].id] || 0) + m.valor;
      });
    movs.forEach(m => {
      const i = m.planoItemId && porId[m.planoItemId];
      if (i) {
        if (!m.caixinhaId && !m.semCaixinha && i.caixinhaId && m.classe === 'despesa') { m.caixinhaId = i.caixinhaId; m.caixinhaAuto = true; }
        if (!m.dividaId && i.dividaId) m.dividaId = i.dividaId;
      }
      if (m.classe === 'despesa' && !m.caixinhaId && !m.semCaixinha && m.data >= inicio) {   // pago pela PJ também conta (ex.: mercado pago pela conta PJ sai da semanada)
        const cx = caixinhaDaCategoria(contas, m.entidade, m.categoria, cfg);
        if (cx) { m.caixinhaId = cx.id; m.caixinhaAuto = true; }
      }
    });
    // Caixinha = orçamento. O gasto pertence a ela mesmo quando o dinheiro saiu
    // direto da conta. Separa as duas partes: da caixinha (pago da própria
    // caixinha ou com resgate ligado) e direto da conta.
    const resg = {};
    movs.forEach(m => { if (m.natureza === 'transferencia' && m.tipoTransf === 'resgate' && m.vinculoId) resg[m.vinculoId] = (resg[m.vinculoId] || 0) + m.valor; });
    movs.forEach(m => {
      if (m.classe !== 'despesa' || !m.caixinhaId) return;
      const daCx = m.contaId === m.caixinhaId ? m.valor : Math.min(m.valor, resg[m.key] || 0);
      m.valorDaCaixinha = r2(daCx);
      m.valorDireto = r2(m.valor - daCx);
      m.caixinhaModo = modoCaixinha(contas.find(c => c.id === m.caixinhaId));
    });
    return movs;
  }

  // ── EXTRATO: sugestões automáticas ──────────────────────
  const PALAVRAS_VAZIAS = /\b(pix|ted|doc|enviado|enviada|recebido|recebida|transferencia|compra|debito|credito|cartao|pagamento|pgto|no|na|de|da|do|em|para|com)\b/g;
  function chaveExtrato(desc) {
    return semAcento(desc).replace(/[0-9]/g, ' ').replace(/[^a-z ]/g, ' ').replace(PALAVRAS_VAZIAS, ' ')
      .replace(/\s+/g, ' ').trim().slice(0, 40);
  }
  function sugerirCategoria(desc, ent, cfg) {
    const d = semAcento(desc);
    const lista = ((cfg && cfg.palavrasCategoria) || {})[ent] || [];
    for (const par of lista) { try { if (new RegExp(par[0]).test(d)) return par[1]; } catch (_) {} }
    return '';
  }
  function tipoInterno(desc, cfg) {
    const d = semAcento(desc), pt = (cfg && cfg.palavrasTransferencia) || {};
    try { if (pt.fatura && new RegExp(pt.fatura).test(d)) return 'fatura'; } catch (_) {}
    try { if (pt.caixinha && new RegExp(pt.caixinha).test(d)) return 'caixinha'; } catch (_) {}
    return null;
  }
  // Pares "saiu e voltou" no mesmo extrato: mesmo valor, a entrada até N dias
  // depois da saída e (palavra de estorno na entrada OU mesmo app/pessoa nas
  // duas linhas). Devolve [[iSaida, iEntrada], …]. Cada linha entra em 1 par.
  function paresEstorno(linhas, cfg) {
    const e = (cfg && cfg.estorno) || {};
    const dias = e.dias != null ? e.dias : 3;
    const reEst = e.palavras ? new RegExp(e.palavras) : null;
    const reApp = e.apps ? new RegExp('\\b(' + e.apps + ')\\b') : null;
    // Ida e volta entre contas dela (ex.: PJ → PF e PF → PJ no mesmo dia):
    // as duas linhas com o nome dela, até 1 dia → não é pró-labore nem gasto
    const nomes = ((cfg && cfg.nomesProprios) || []).map(semAcento).filter(n => n.length >= 6);
    const meu = d => nomes.some(n => d.includes(n));
    const usados = new Set(), pares = [];
    const idx = linhas.map((l, i) => i).sort((a, b) => String(linhas[a].data).localeCompare(String(linhas[b].data)));
    idx.forEach(i => {
      const s = linhas[i];
      if (usados.has(i) || !(s.valor < 0)) return;
      const ds = semAcento(s.descricao), ks = chaveExtrato(s.descricao);
      const appS = reApp && (ds.match(reApp) || [])[1];
      const j = idx.find(j => {
        const c = linhas[j];
        if (j === i || usados.has(j) || !(c.valor > 0) || Math.abs(Math.abs(s.valor) - c.valor) > 0.009) return false;
        const dd = difDias(c.data, s.data);
        if (dd < 0 || dd > dias) return false;
        const dc = semAcento(c.descricao);
        if (reEst && reEst.test(dc)) return true;
        if (appS && (dc.match(reApp) || [])[1] === appS) return true;
        if (dd <= 1 && meu(ds) && meu(dc)) return true;
        const kc = chaveExtrato(c.descricao);
        return ks.length >= 4 && kc === ks;
      });
      if (j != null && j !== undefined) { usados.add(i); usados.add(j); pares.push([i, j]); }
    });
    return pares;
  }

  // Palavras de nome (3+ letras), sem termos de banco
  const NAO_NOME = new Set(['pix', 'recebido', 'recebida', 'enviado', 'transferencia', 'ted', 'doc', 'ltda', 'mei', 'eireli',
    'dos', 'das', 'para', 'com', 'cpf', 'cnpj', 'conta', 'pagamento', 'credito', 'deposito']);
  function tokensNome(t) {
    return semAcento(t).replace(/[^a-z ]/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !NAO_NOME.has(w));
  }
  // Recebimentos de cliente que podem ser esta entrada do extrato: TODOS
  // (previstos e já marcados como recebidos), menos os já conciliados com
  // outra linha de extrato. Pontua: nome parecido, valor igual, data perto,
  // previsto antes de recebido. Melhor primeiro.
  function candidatosRecebimento(linha, movs, clienteRegra) {
    const tl = new Set(tokensNome(linha.descricao));
    const v = Math.abs(linha.valor);
    return movs.filter(m => m.tabela === 'entries' && !m.conciliado)
      .map(m => {
        const tn = tokensNome(m.cliente || m.descricao);
        const comum = tn.filter(w => tl.has(w)).length;
        const regra = clienteRegra && semAcento(m.cliente) === semAcento(clienteRegra);
        const igual = Math.abs(m.valor - v) < 0.01;
        const dias = Math.abs(difDias(m.data || linha.data, linha.data));
        return { mov: m, comum, regra, igual, dias,
                 nota: (regra ? 1000 : 0) + comum * 100 + (igual ? 60 : 0) + (m.realizado ? 0 : 30) - Math.min(dias, 365) / 4 };
      })
      // sugestão automática: previsto com sinal forte; já recebido só se nome E valor batem
      .map(c => Object.assign(c, { forte: c.mov.realizado ? (c.comum > 0 && c.igual)
        : (c.regra || c.comum > 0 || (c.igual && c.dias <= 90)) }))
      .sort((a, b) => b.nota - a.nota);
  }

  function regraAprendida(desc, ent, cfg) {
    const k = chaveExtrato(desc);
    if (!k) return null;
    const regras = ((cfg && cfg.regrasExtrato) || {})[ent] || [];
    return regras.find(r => r.chave === k) || regras.find(r => r.chave.length >= 5 && k.includes(r.chave)) || null;
  }

  // ── DÍVIDAS: visão geral e simulação ────────────────────
  function resumoDividas(dividas, movs, ents) {
    const ativas = dividas.filter(d => d.ativa !== false && d.situacao !== 'quitada' && (!ents || ents.includes(d.entidade)));
    const det = ativas.map(d => divida(d, movs));
    const s = (arr, f) => r2(arr.reduce((t, x) => t + (num(f(x)) || 0), 0));
    const fora = det.filter(x => (x.divida.situacao || 'fora_do_plano') === 'fora_do_plano');
    const plano = det.filter(x => x.divida.situacao === 'no_plano');
    return {
      detalhes: det, fora, plano,
      quitacao: s(det, x => x.divida.saldoDevedor),
      emAberto: s(det, x => x.emAbertoEstimado != null ? x.emAbertoEstimado : x.divida.saldoDevedor),
      parcelasMes: s(det, x => x.divida.valorParcela),
      parcelasNoPlano: s(plano, x => x.divida.valorParcela),
      parcelasForaPlano: s(fora, x => x.divida.valorParcela),
      quitacaoFora: s(fora, x => x.divida.saldoDevedor),
    };
  }
  // Simulação APROXIMADA: parte do valor de quitação, aplica os juros
  // mensais informados e joga todo o orçamento mensal na dívida prioritária.
  function simularDividas(dividas, orcamento, estrategia, mesInicio) {
    const lista = dividas.filter(d => num(d.saldoDevedor) > 0)
      .map(d => ({ d, saldo: num(d.saldoDevedor), taxa: num(d.taxaMes), pago: 0, juros: 0, quitaEm: null }));
    const ordens = {
      juros: (a, b) => b.taxa - a.taxa || a.saldo - b.saldo,
      saldo: (a, b) => a.saldo - b.saldo,
      prioridade: (a, b) => (num(a.d.prioridade) || 99) - (num(b.d.prioridade) || 99) || b.taxa - a.taxa,
    };
    const ordem = ordens[estrategia] || ordens.juros;
    if (!(orcamento > 0) || !lista.length) return { meses: null, mesFinal: null, insuficiente: !!lista.length, totalJuros: 0, lista: [] };
    let mes = mesInicio, k = 0;
    while (lista.some(x => x.saldo > EPS) && k < 240) {
      lista.forEach(x => { if (x.saldo > EPS) { const j = x.saldo * x.taxa; x.saldo += j; x.juros += j; } });
      let caixa = orcamento;
      lista.filter(x => x.saldo > EPS).sort(ordem).forEach(x => {
        const p = Math.min(caixa, x.saldo); x.saldo -= p; x.pago += p; caixa -= p;
        if (x.saldo <= EPS && !x.quitaEm) x.quitaEm = mes;
      });
      k++; mes = addMes(mes, 1);
    }
    const tudo = lista.every(x => x.saldo <= EPS);
    return { meses: tudo ? k : null, mesFinal: tudo ? addMes(mesInicio, k - 1) : null, insuficiente: !tudo,
             totalJuros: r2(lista.reduce((t, x) => t + x.juros, 0)),
             lista: lista.map(x => ({ divida: x.d, pago: r2(x.pago), juros: r2(x.juros), quitaEm: x.quitaEm })) };
  }

  // Verificação de coerência do plano (avisos, não bloqueia)
  function checarPlano(itensMes, contas) {
    const avisos = [];
    const pf = distribuicoesPF(itensMes, []);
    pf.forEach(d => { if (d.sobraPlanejada < -EPS) avisos.push({ tipo: 'deficit',
      msg: `${d.recebimento.descricao}: distribuição planejada (${d.planejado}) maior que o valor a receber (${d.previsto}).` }); });
    contas.filter(c => c.tipo === 'caixinha').forEach(c => {
      const ap = itensMes.filter(i => i.tipo === 'aporte' && i.caixinhaId === c.id).reduce((t, i) => t + num(i.valor), 0);
      const pg = itensMes.filter(i => i.tipo === 'pagamento' && i.caixinhaId === c.id).reduce((t, i) => t + num(i.valor), 0);
      if (pg > ap + EPS) avisos.push({ tipo: 'caixinha', caixinhaId: c.id,
        msg: `${c.nome}: pagamentos previstos (${r2(pg)}) maiores que os aportes (${r2(ap)}) — depende de saldo acumulado.` });
    });
    return avisos;
  }

  return {
    EPS, r2, num, parseValor, diasNoMes, dataDoDia, mesDe, diaDe, addMes, addDias, difDias, ultimoDia,
    semanas, semanaDe, contaPadrao, caixinhaPorFinalidade, normalizar, efeito, saldoConta,
    realizadoDoItem, statusItem, PENDENTE, itensDoMes, recebidoPF, consomeConta, distribuicoesPF, modoCaixinha, aporteOpcional, necessidades, entradasPrevistas, linhaDoTempo, ponteProlabore, quadroMes, proximaEntrada, dinheiros, distribuicao, eventosCalendario, calendario,
    resumo, caixinha, composicao, semanadas, atendimentosPorData, receitaMaquiagem, divida,
    semanaFoco, metasCaixinhas, painelMes, previsaoPJ, proximasAcoes, hashRef, cicloAno, caixinhaAnual, anoCaixinha,
    casarExtrato, refExtrato, analiseMes, historico, copiarItens, previaItens, checarPlano,
    vigente, difMeses, nomeItem, semAcento, grupoDaCategoria, finalidadeDaCategoria, caixinhaDaCategoria,
    itemCompativel, automatizar, chaveExtrato, paresEstorno, tokensNome, candidatosRecebimento, sugerirCategoria, tipoInterno, regraAprendida,
    resumoDividas, simularDividas,
  };
})();

if (typeof module !== 'undefined') module.exports = FX;
