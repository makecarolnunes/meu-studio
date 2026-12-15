// ════════════════════════════════════════════════════════════
// fluxo/scripts/forms.js — formulários (folha inferior) e handlers
// ════════════════════════════════════════════════════════════

function go(tab) {
  tab = TAB_ALIAS[tab] || tab;
  if (tab !== 'plano') UI.modelo = false;
  if (tab !== 'conciliar') UI.extrato = null;
  UI.tab = tab; uiPersist(); render(); window.scrollTo(0, 0);
}
function setEnt(e) { UI.ent = e; uiPersist(); render(); }
function chMes(d) { UI.mes = FX.addMes(UI.mes, d); UI.modelo = false; render(); }
function toggleAberto(id) {
  const padrao = (stConta(id) || {}).finalidade === 'semanada';
  UI.aberto[id] = !(UI.aberto[id] != null ? UI.aberto[id] : padrao); render();
}
// Abre a tela Caixinhas já rolada até a caixinha (e com o detalhe aberto)
// Semanada → Gastos (grupo aberto, com as semanas); demais → Reservas (linha aberta)
function abrirCaixinha(id) {
  const c = stConta(id);
  if (c && c.entidade !== UI.ent) UI.ent = c.entidade;
  const sem = !!c && FX.modoCaixinha(c) === 'semana', k = (sem ? 'gs-' : 'rs-') + id;
  UI.aberto[k] = true; go(sem ? 'gastos' : 'reservas');
  setTimeout(() => { const el = document.getElementById(k); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }, 30);
}

function dataPadrao(dataItem) {
  const hoje = stHoje();
  return FX.mesDe(hoje) === FX.mesDe(dataItem) || !dataItem ? hoje : dataItem;
}
const campo = (rotulo, input) => `<label class="fl">${rotulo}</label>${input}`;
const inValor = (id, v) => `<div class="vwrap"><span>R$</span><input class="fi" id="${id}" inputmode="decimal" placeholder="0,00" value="${valIn(v)}" autofocus></div>`;
const inData = (id, v) => `<input class="fi" type="date" id="${id}" value="${v || stHoje()}">`;
const rodape = (fnOk, rotulo, extra) => `<button class="btn" onclick="${fnOk}">${rotulo}</button>${extra || ''}<button class="btn ghost" onclick="fecharModal()">Cancelar</button>`;

// ── SETUP / MÊS ──────────────────────────────────────────
function acSetup() {
  const mes = $v('setup-mes');
  executar(async () => { const r = await AC.configurarInicial(mes, { caixinhasZeradas: $v('setup-zeradas') === true });
    UI.mes = mes; await AC.garantirMeses(); return r; }, 'Estrutura criada. Agora informe o saldo real das contas.');
}
function acComoPlanejado(ids) {
  executar(async () => { const n = await AC.executarComoPlanejado(ids); toast(n + ' aporte(s) registrado(s)'); return n; });
}
function acCriarMes(origem) { executar(() => AC.criarMes(UI.mes, origem), 'Planejamento do mês criado'); }
function acFechar(fechar) {
  if (fechar && !confirm('Fechar o mês? O planejamento fica só para consulta (dá para reabrir).')) return;
  executar(() => fechar ? AC.fecharMes(UI.mes) : AC.reabrirMes(UI.mes), fechar ? 'Mês fechado' : 'Mês reaberto');
}

// ── RECEBI (cliente previsto no Financeiro) ──────────────
// Mesmo caminho do extrato (AC.receberCliente): igual confirma; parcial
// confirma o que entrou e o resto continua previsto; maior confirma o valor.
function formReceberCliente(entryId) {
  const m = stMovs().find(x => x.tabela === 'entries' && x.id === String(entryId));
  if (!m) return;
  abrirModal(`<h2>Recebi · ${esc(m.cliente || 'Cliente')}</h2>
    <div class="nota">Previsto: ${brl(m.valor)} em ${dm(m.data)}${m.tipoEntrada ? ' · ' + esc(m.tipoEntrada) : ''}. Valor menor: o resto continua previsto.</div>
    <div class="two">${campo('Valor recebido', inValor('rc-valor', m.valor))}${campo('Data', inData('rc-data', stHoje()))}</div>
    ${rodape(`executar(()=>AC.receberCliente('${m.id}',{valor:$v('rc-valor'),data:$v('rc-data')}),'Recebimento confirmado')`, 'Confirmar')}`);
}

// ── EXECUTAR ITEM DO PLANO ───────────────────────────────
function formExecutar(itemId, valorSugerido, peloChecklist) {
  const ctx = stCtx(UI.mes);
  const i = FX.itensDoMes(ST.itens, ST.itens.find(x => x.id === itemId).mes, ctx.movs, ctx.hoje, ctx.cfg).find(x => x.id === itemId);
  if (!i) return;
  if (i.entidade === 'PF' && !ST.pfLiberado && i.tipo !== 'prolabore') return abrirLoginPF();
  const falta = i._faltou || i._falta || i.valor;
  const cx = i.caixinhaId ? stConta(i.caixinhaId) : null;
  let corpo = '';
  if (i.tipo === 'aporte') {
    corpo = campo('De onde sai', `<select class="fi" id="ex-origem">${optContas(i.entidade, ['corrente', 'especie', 'caixinha'], i.contaId || (FX.contaPadrao(ST.contas, i.entidade, 'corrente') || {}).id)}</select>`) +
      `<div class="nota">Transferência para a caixinha <b>${esc(cx ? cx.nome : '')}</b>. Não conta como gasto — o dinheiro continua seu, guardado.</div>`;
  } else if (i.tipo === 'pagamento') {
    const contaPadr = cx ? (FX.contaPadrao(ST.contas, i.entidade, 'corrente') || {}).id : (i.contaId || (FX.contaPadrao(ST.contas, i.entidade, 'corrente') || {}).id);
    corpo = campo('Pago com', `<select class="fi" id="ex-conta" onchange="exAtualizaResgate()">${optContas(i.entidade, ['corrente', 'caixinha', 'cartao', 'especie'], contaPadr)}</select>`) +
      (cx && FX.saldoConta(cx, stMovs(), stHoje(), ST.cfg || FX_MODELO.config).saldo > 0.01 ? `<label class="chk" id="ex-resg-wrap"><input type="checkbox" id="ex-resgatar"> Tirei da caixinha <b>${esc(cx.nome)}</b>${info('Marque só se você resgatou da caixinha no banco para pagar.')}</label>` : '') +
      `<div class="nota" id="ex-nota-cartao" style="display:none">No cartão: a despesa entra hoje e a reserva continua na caixinha até você pagar a fatura (Caixinhas › cartão › Pagar).</div>` +
      `<label class="chk"><input type="checkbox" id="ex-resto" ${peloChecklist && valorSugerido > FX.EPS && valorSugerido < falta - FX.EPS ? 'checked' : ''}> Ainda vou pagar o resto${info('A conta fecha com o valor pago. Marcando, a diferença vira outra conta neste mês.')}</label>`;
  } else if (i.tipo === 'prolabore') {
    corpo = `<div class="nota">Cria a <b>saída PJ</b> (Inter PJ → sua conta pessoal) e a <b>entrada PF</b> vinculada. No Financeiro aparece como saída “Pró-labore” de natureza Pessoal.</div>` +
      campo('Sai da conta PJ', `<select class="fi" id="ex-conta">${optContas('PJ', ['corrente'], i.contaId)}</select>`) +
      (ST.pfLiberado ? campo('Entra na conta PF', `<select class="fi" id="ex-contapf">${optContas('PF', ['corrente'], (FX.contaPadrao(ST.contas, 'PF', 'corrente') || {}).id)}</select>`) : '');
  } else {
    corpo = campo('Entra em', `<select class="fi" id="ex-conta">${optContas(i.entidade, ['corrente', 'especie'], i.contaId)}</select>`) +
      campo('Categoria', `<select class="fi" id="ex-cat">${(ST.cfg || FX_MODELO.config).categorias.receitasPF.map(c => `<option>${c}</option>`).join('')}</select>`);
  }
  // Já pago por outro caminho (Pix pelo extrato, pago pela PJ…)? Liga o lançamento
  // existente em vez de criar outro — evita pagamento em dobro.
  const jaPagos = i.tipo === 'prolabore'
    ? stMovs().filter(m => m.tabela === 'saidas' && m.classe === 'prolabore' && m.realizado &&
        !m.planoItemId && (m.data.startsWith(i.mes) || m.semVinculo))
      .sort((a,b) => Math.abs(FX.difDias(a.data,i._data)) - Math.abs(FX.difDias(b.data,i._data)))
    : i.tipo === 'pagamento' ? candidatosPagamento(i) : [];
  abrirModal(`<h2>${i.tipo === 'prolabore' ? 'Registrar pró-labore' : ACAO_LABEL[i.tipo]} · ${esc(FX.nomeItem(i))}</h2>
    <div class="muted sm">Previsto ${brl(i.valor)} para ${dm(i._data)}${i._realizado ? ` · já feito ${brl(i._realizado)}` : ''}</div>
    ${jaPagos.length ? `<div class="sub-t">Já pagou?${info('Se o pagamento já está no app (veio do extrato, saiu pela PJ…), toque nele para ligar a esta conta. Não cria outro.')}</div>
      ${jaPagos.map(m => `<div class="mini-l lnk-l" onclick="acLigarPagamento('${i.id}', '${esc(m.key)}')"><span>${dm(m.data)} · ${esc(m.descricao || m.categoria)}</span><span class="lnk xs">ligar</span><b>${brl(m.valor)}</b></div>`).join('')}
      <div class="sub-t">Ou registre agora</div>` : ''}
    <div class="two">${campo('Valor real', inValor('ex-valor', valorSugerido ?? falta))}${campo('Data', inData('ex-data', peloChecklist ? stHoje() : dataPadrao(i._data)))}</div>
    ${corpo}
    ${rodape(`acExecutar('${i.id}')`, 'Registrar', FX.PENDENTE(i._status) ? `<div class="row"><button class="lnk sm" onclick="formReprogramar('${i.id}')">Reprogramar</button>${i._realizado > FX.EPS ? `<button class="lnk sm" onclick="acSoIsso('${i.id}')">Só isso este mês</button>` : `<button class="lnk sm" onclick="acDispensar('${i.id}')">Dispensar este mês</button>`}</div>` : '')}`);
  exAtualizaResgate();
}
function exAtualizaResgate() {
  const sel = document.getElementById('ex-conta');
  if (!sel) return;
  const c = stConta(sel.value);
  const w = document.getElementById('ex-resg-wrap'), n = document.getElementById('ex-nota-cartao');
  if (w) w.style.display = c && (c.tipo === 'corrente' || c.tipo === 'especie') ? '' : 'none';
  if (n) n.style.display = c && c.tipo === 'cartao' ? '' : 'none';
}
function acExecutar(id) {
  const i = stItem(id);
  const d = { valor: $v('ex-valor'), data: $v('ex-data') };
  executar(async () => {
    if (i.tipo === 'aporte') return AC.executarAporte(id, Object.assign(d, { origemId: $v('ex-origem') }));
    if (i.tipo === 'pagamento') return AC.pagarItem(id, Object.assign(d, { contaId: $v('ex-conta'), resgatar: document.getElementById('ex-resgatar') ? $v('ex-resgatar') : false, resto: $v('ex-resto') === true }));
    if (i.tipo === 'prolabore') return AC.pagarProlabore(id, Object.assign(d, { contaId: $v('ex-conta'), contaPFId: $v('ex-contapf') }));
    return AC.registrarEntradaPF(Object.assign(d, { contaId: $v('ex-conta'), categoria: $v('ex-cat'), descricao: i.descricao, planoItemId: id }));
  }, 'Registrado ✓');
}
function formReprogramar(id) {
  const i = stItem(id);
  abrirModal(`<h2>Reprogramar · ${esc(i.descricao)}</h2>
    <p class="muted sm">Quando o dinheiro não for suficiente, mude a data neste mês ou leve o que falta para o mês seguinte. O histórico fica registrado.</p>
    ${campo('Nova data neste mês (dia)', `<input class="fi" type="number" min="1" max="31" id="rp-dia" value="${Math.min(31, Number(i.dia) + 7)}">`)}
    <button class="btn" onclick="executar(()=>AC.reprogramarItem('${id}',{novoDia:$v('rp-dia')}),'Data alterada')">Mudar a data</button>
    <button class="btn sec" onclick="executar(()=>AC.reprogramarItem('${id}',{}),'O que falta foi para o mês seguinte')">Levar o que falta para ${nomeMes(FX.addMes(i.mes, 1))}</button>
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>`);
}
// Saídas já registradas que podem ser o pagamento deste item: mesma entidade,
// até 20 dias da data, valor até o que falta, sem item do plano.
function candidatosPagamento(i) {
  return stMovs().filter(m => m.natureza === 'saida' && m.realizado && m.entidade === i.entidade &&
      (!m.planoItemId || m.planoItemId === '-') && m.valor <= i._falta + 0.01 && Math.abs(FX.difDias(m.data, i._data)) <= 20)
    .sort((a, b) => Math.abs(FX.difDias(a.data, i._data)) - Math.abs(FX.difDias(b.data, i._data))).slice(0, 5);
}
function acLigarPagamento(itemId, key) {
  const m = stMovs().find(x => x.key === key), it = stItem(itemId);
  if (!m || !it) return;
  executar(() => AC.classificar(m.tabela, m.id, { planoItemId: itemId, caixinhaId: it.caixinhaId || null }), 'Pagamento ligado');
}
// Pagou só uma parte e o resto não vai ser pago neste mês: fecha com o pago
function acSoIsso(id) {
  const i = FX.itensDoMes(ST.itens, stItem(id).mes, stMovs(), stHoje(), ST.cfg).find(x => x.id === id);
  if (!i || !confirm(`${FX.nomeItem(i)}: fechar o mês com ${brl(i._realizado)} pago?`)) return;
  executar(() => AC.dispensarItem(id, `pago ${brl(i._realizado)}, o resto não neste mês`), 'Fechado com o valor pago');
}
function acDispensar(id) {
  const motivo = prompt('Por que este item não vai acontecer neste mês? (fica no histórico)');
  if (motivo === null) return;
  executar(() => AC.dispensarItem(id, motivo), 'Item dispensado');
}

// ── ITEM DO PLANO (criar/editar) ─────────────────────────
function formDesmarcarPagamento(id) {
  const i = stItem(id);
  if (!i) return;
  abrirModal(`<h2>Desmarcar pagamento · ${esc(FX.nomeItem(i))}</h2>
    ${i.tipo === 'prolabore' ? '<p>As transferências serão desvinculadas desta parcela. Os lançamentos e saldos do PJ e PF continuam iguais. Para marcar de novo, escolha o repasse já registrado em “Marcar pago”.</p>' : '<p>A conta volta às pendências para você editar. O lançamento continua em Movimentos e pode ser ligado à conta novamente.</p>'}
    ${rodape(`executar(() => AC.desmarcarPagamento('${i.id}'), 'Conta reaberta').then(r => { if (r !== undefined) formValorPlano('${i.id}'); })`, 'Desmarcar pago')}`);
}

function formDiaReserva(id) {
  const item = stItem(id), grupo = AC.grupoReserva(item);
  if (!grupo) return;
  abrirModal(`<h2>Dia mensal · ${esc(item.descricao)}</h2>
    ${campo('Dia do mês', `<input id="reserva-dia" class="fi" type="number" min="1" max="31" step="1" value="${Number(grupo.dia)}">`)}
    <p>Vale para o mês atual e os próximos. Meses fechados e movimentações ficam como estão.</p>
    ${rodape(`executar(() => AC.editarDiaReserva('${id}', $v('reserva-dia')), 'Dia mensal atualizado')`, 'Salvar dia mensal')}`);
}

function formValorPlano(id) {
  const i = stItem(id);
  if (!i) return;
  abrirModal(`<h2>Editar valor · ${esc(FX.nomeItem(i))}</h2>
    ${campo('Valor total previsto', inValor('vc-valor', i.valor))}
    <div class="sm muted">Digite 0 para retirar este item do mês sem registrar movimentação.</div>
    <p class="sm muted">A mudança vale só para ${nomeMes(i.mes)}.</p>
    ${rodape(`executar(() => AC.editarValorPlano('${i.id}', $v('vc-valor')), 'Valor atualizado')`, 'Salvar valor')}`);
}

function formItem(id) {
  const i = id ? stItem(id) : null;
  if (i && String(i.origemItemId || '').startsWith('orc:') && ORC.ativo(ST.cfg, i.mes)) return formItemOrc(i, i.origemItemId.slice(4));
  const mes = i ? i.mes : (UI.modelo ? 'modelo' : UI.mes);
  if (mes !== 'modelo' && !stPlano(mes)) return toast('Crie o planejamento do mês primeiro.', true);
  const ent = i ? i.entidade : UI.ent;
  const tipo = i ? i.tipo : 'pagamento';
  const fechado = mes !== 'modelo' && (stPlano(mes) || {}).status === 'fechado';
  const temMov = i && FX.realizadoDoItem(i, stMovs()).movs.length;
  abrirModal(`<h2>${i ? 'Item do plano' : 'Novo item'} · ${nomeMes(mes)}</h2>
    ${fechado ? '<div class="aviso sm">Mês fechado — só consulta. Reabra em Plano.</div>' : ''}
    <div class="two">${campo('Entidade', `<select class="fi" id="pi-ent" onchange="piAtualiza()">${['PF', 'PJ'].filter(e => e === 'PJ' || ST.pfLiberado).map(e => `<option ${e === ent ? 'selected' : ''}>${e}</option>`).join('')}</select>`)}
      ${campo('Tipo', `<select class="fi" id="pi-tipo" onchange="piAtualiza()">${[['pagamento', 'Pagamento'], ['aporte', 'Aporte em caixinha'], ['prolabore', 'Pró-labore (PJ → PF)'], ['receita', 'Receita PF']].map(([v, l]) => `<option value="${v}" ${v === tipo ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}</div>
    ${campo('Descrição', `<input class="fi" id="pi-desc" value="${esc(i ? i.descricao : '')}" placeholder="Ex.: Luz">`)}
    <div class="two">${campo('Dia do mês', `<input class="fi" type="number" min="1" max="31" id="pi-dia" value="${i ? i.dia : 10}">`)}${campo('Valor previsto', inValor('pi-valor', i ? i.valor : ''))}</div>
    <div id="pi-dyn"></div>
    <div class="two">${campo('Vale a partir de', `<input class="fi" type="month" id="pi-ini" value="${i && i.mesInicio || ''}">`)}${campo('Até (último mês)', `<input class="fi" type="month" id="pi-fim" value="${i && i.mesFim || ''}">`)}</div>
    ${campo('Nº de parcelas (mostra "2/5" no nome)', `<input class="fi" type="number" min="0" id="pi-parc" value="${i && i.parcelas || ''}" placeholder="—">`)}
    ${mes !== 'modelo' ? `<label class="chk"><input type="checkbox" id="pi-avulso" ${i && i.avulso ? 'checked' : ''}> Só neste mês (não copiar para os próximos)</label>
      <label class="chk"><input type="checkbox" id="pi-prop"> Aplicar também ao modelo e aos próximos meses</label>` : ''}
    ${fechado ? '<button class="btn ghost" onclick="fecharModal()">Fechar</button>' : rodape(`acSalvarItem(${i ? `'${i.id}'` : 'null'}, '${mes}')`, 'Salvar',
      i ? `<button class="btn ghost neg" onclick="acRemoverItem('${i.id}')">${temMov ? 'Excluir (bloqueado: tem movimentação)' : 'Excluir item'}</button>` : '')}`);
  window._piItem = i;
  piAtualiza();
}
function piAtualiza() {
  const ent = $v('pi-ent'), tipo = $v('pi-tipo'), i = window._piItem || {};
  let h = '';
  if (tipo === 'aporte' || tipo === 'pagamento')
    h += campo(tipo === 'aporte' ? 'Caixinha que recebe' : 'Pago com o dinheiro da caixinha', `<select class="fi" id="pi-cx">${optContas(ent, ['caixinha'], i.caixinhaId, tipo === 'pagamento' ? 'Nenhuma — direto da conta' : '')}</select>`);
  if (tipo === 'pagamento') {
    h += campo('Categoria', `<select class="fi" id="pi-cat">${optCategorias(ent, i.categoria)}</select>`);
    h += campo('Dívida (se for parcela)', `<select class="fi" id="pi-div"><option value="">—</option>${ST.dividas.filter(d => d.entidade === ent).map(d => `<option value="${d.id}" ${d.id === i.dividaId ? 'selected' : ''}>${esc(d.nome)}</option>`).join('')}</select>`);
  }
  if (tipo !== 'receita') h += campo('Sai da conta', `<select class="fi" id="pi-conta">${optContas(tipo === 'prolabore' ? 'PJ' : ent, ['corrente', 'especie', 'cartao'], i.contaId, 'Conta corrente padrão')}</select>`);
  document.getElementById('pi-dyn').innerHTML = h;
}
function acSalvarItem(id, mes) {
  executar(() => AC.salvarItem({ id: id || undefined, mes, entidade: $v('pi-ent'), tipo: $v('pi-tipo'), descricao: $v('pi-desc'),
    dia: $v('pi-dia'), valor: FX.parseValor($v('pi-valor')) || 0, caixinhaId: $v('pi-cx') || null, categoria: $v('pi-cat') || '',
    dividaId: $v('pi-div') || null, contaId: $v('pi-conta') || null, avulso: $v('pi-avulso') === true,
    mesInicio: $v('pi-ini') || null, mesFim: $v('pi-fim') || null, parcelas: $v('pi-parc') || null, propagar: $v('pi-prop') === true }), 'Plano atualizado');
}
function acRemoverItem(id) { if (confirm('Excluir este item do plano?')) executar(() => AC.removerItem(id), 'Item excluído'); }

// ── NOVO GASTO / ENTRADA / TRANSFERÊNCIA / FATURA ────────

function menuNovo() {
  const ent = UI.ent;
  if (ent === 'PF' && !ST.pfLiberado) return abrirLoginPF();
  const ctx = stCtx(UI.mes);
  const pro = FX.itensDoMes(ST.itens, UI.mes, ctx.movs, ctx.hoje, ctx.cfg).find(i => i.tipo === 'prolabore' && FX.PENDENTE(i._status));
  abrirModal(`<h2>Registrar · ${ent === 'PF' ? 'Pessoal' : 'Empresa'}</h2><div class="menu">
    <button onclick="formGasto('${ent}')"><b>Gasto</b><span>Despesa real (Pix, débito, cartão, dinheiro)</span></button>
    <button onclick="formReservar('${ent}')"><b>Guardar em caixinha</b><span>Transferir para uma caixinha — não é gasto</span></button>
    ${ent === 'PF' ? `<button onclick="formEntradaPF()"><b>Entrada</b><span>Dinheiro que entrou na conta pessoal</span></button>`
      : `<button onclick="window.location.href='../financeiro/?tela=nova'"><b>Receita de cliente</b><span>Pelo Financeiro (mantém a integração com Orçamentos)</span></button>`}
    <button onclick="${pro ? `formExecutar('${pro.id}')` : 'formProlaboreAvulso()'}"><b>Pró-labore</b><span>${pro ? `${esc(FX.nomeItem(pro))} — falta ${brl(pro._falta)}` : 'Fora do plano: saída PJ + entrada PF vinculadas'}</span></button>
    <button onclick="formTransferencia('${ent}')"><b>Transferência entre contas</b><span>Resgate, conta → conta — não é gasto</span></button>
    <button onclick="formFatura()"><b>Pagar fatura do cartão</b><span>Quita compras já registradas, sem duplicar</span></button>
    <button onclick="fecharModal();formExtrato()"><b>Importar extrato</b><span>Confere com o que já foi registrado</span></button>
  </div><button class="btn ghost" onclick="fecharModal()">Cancelar</button>`);
}

// Reservar: escolhe a caixinha; se houver reserva planejada pendente, registra nela (fica ligada ao plano)
function formReservar(ent) {
  ent = ent || UI.ent;
  const P = FX.painelMes(ent, stCtx(UI.mes));
  const pend = cxId => P.acoes.find(a => a.tipo === 'item' && a.item.tipo === 'aporte' && a.item.caixinhaId === cxId);
  abrirModal(`<h2>Guardar em caixinha</h2>
    <div class="nota">Transferência da conta para a caixinha: o dinheiro continua seu, separado para o que foi planejado.</div>
    <div class="menu">${P.caixinhas.filter(c => c.caixinha.finalidade !== 'reserva').map(c => { const it = pend(c.caixinha.id);
      return `<button onclick="${it ? `formExecutar('${it.item.id}')` : `formTransferencia('${ent}', null, '${c.caixinha.id}')`}">
        <b>${esc(c.caixinha.nome)}</b><span class="${c.falta > 0.01 ? 't-alerta' : ''}">${c.meta > 0 ? (c.falta > 0.01 ? `faltam ${brl(c.falta)} de ${brl(c.meta)}` : `✓ ${brl(c.meta)} guardados`) : 'sem meta neste mês'}</span></button>`; }).join('')}</div>
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>`);
}

function formGasto(ent, caixinhaId, direto) {
  ent = ent || UI.ent;
  if (ent === 'PF' && !ST.pfLiberado) return abrirLoginPF();
  const ctx = stCtx(UI.mes);
  const pend = FX.itensDoMes(ST.itens, UI.mes, ctx.movs, ctx.hoje, ctx.cfg).filter(i => i.entidade === ent && i.tipo === 'pagamento' && FX.PENDENTE(i._status));
  const cx = caixinhaId ? stConta(caixinhaId) : null;
  abrirModal(`<h2>${direto ? 'Gasto direto da conta' : 'Gasto ' + ent}</h2>
    <div class="two">${campo('Valor', inValor('g-valor', ''))}${campo('Data', inData('g-data'))}</div>
    ${campo('Descrição', `<input class="fi" id="g-desc" placeholder="Ex.: Uber para atendimento">`)}
    ${ent === 'PJ' ? `<label class="chk"><input type="checkbox" id="g-pess" onchange="gPessoal()"> Gasto pessoal pago pela PJ${info('Escolha uma categoria pessoal: não conta como despesa da empresa.')}</label>` : ''}
    ${campo('Categoria', `<select class="fi" id="g-cat" onchange="gAtualiza()">${optCategorias(ent, cx && cx.finalidade === 'semanada' ? (ent === 'PJ' ? 'Deslocamento' : 'Mercado') : '')}</select>`)}
    ${campo('De qual reserva (caixinha)', `<select class="fi" id="g-cx" onchange="gAtualiza()"><option value="">Automática pela categoria</option><option value="-">Nenhuma (direto da conta)</option>${optContas(ent, ['caixinha'], caixinhaId)}</select>`)}
    <div class="muted sm" id="g-cx-auto"></div>
    ${campo('Pago com', `<select class="fi" id="g-conta" onchange="gAtualiza()">${optContas(ent, ['caixinha', 'corrente', 'cartao', 'especie'], caixinhaId || (FX.contaPadrao(ST.contas, ent, 'corrente') || {}).id)}</select>`)}
    ${pend.length ? campo('É um item do plano?', `<select class="fi" id="g-item"><option value="">Automático (pela categoria)</option><option value="-">Não</option>${pend.map(i => `<option value="${i.id}">${dm(i._data)} · ${esc(FX.nomeItem(i))} (${brl(i._falta)})</option>`).join('')}</select>`) : ''}
    ${rodape(`acGasto('${ent}')`, 'Registrar gasto')}`);
  window._gEnt = ent;
  gAtualiza();
}
function gPessoal() {
  const pess = $v('g-pess') === true;
  document.getElementById('g-cat').innerHTML = pess ? optCategorias('PF', '') : optCategorias('PJ', '');
  ['g-cx', 'g-item'].forEach(id => { const el = document.getElementById(id); if (el) el.closest ? (el.disabled = pess) : 0; });
  gAtualiza();
}
function gAtualiza() {
  const ent = window._gEnt || UI.ent;
  // Sem "resgate" aqui (Carol, 2026-11-19): o gasto sai da conta escolhida e só
  // conta no orçamento da caixinha. Resgate de verdade vem do extrato do banco
  // ou de Caixinhas › Tirar dinheiro — nunca criado sozinho pelo gasto.
  const info = document.getElementById('g-cx-auto');
  if (!$v('g-cx') && info) {
    const auto = FX.caixinhaDaCategoria(ST.contas, ent, $v('g-cat'), ST.cfg || FX_MODELO.config);
    info.innerHTML = auto ? 'Conta na caixinha <b>' + esc(auto.nome) + '</b> ' + autoTag() : 'Sem caixinha: sai direto da conta.';
  } else if (info) info.innerHTML = '';
}
function acGasto(ent) {
  const itemId = $v('g-item');
  const it = itemId ? stItem(itemId) : null;
  if ($v('g-pess') === true) return executar(() => AC.registrarGasto({ entidade: 'PJ', pessoal: true, valor: $v('g-valor'),
    data: $v('g-data'), descricao: $v('g-desc'), categoria: $v('g-cat'), contaId: $v('g-conta') }), 'Gasto pessoal registrado');
  const data = $v('g-data');
  executar(() => AC.registrarGasto({ entidade: ent, valor: $v('g-valor'), data, descricao: $v('g-desc'),
    categoria: $v('g-cat'), caixinhaId: $v('g-cx') || (it && it.caixinhaId) || null, contaId: $v('g-conta'),
    planoItemId: itemId || null, dividaId: it ? it.dividaId : null }))
    .then(r => { if (r !== undefined) toast(resumoGastoSemana(ent, data)); });
}
// Depois de um gasto: como ficou a semanada daquela semana
function resumoGastoSemana(ent, data) {
  const s = FX.semanadas(ent, stCtx(FX.mesDe(data)));
  const w = s && s.linhas.find(l => data >= l.semana.ini && data <= l.semana.fim);
  if (!w) return 'Gasto registrado';
  return w.estourou ? `Gasto registrado · semanada ${brl(w.acima)} acima do orçamento`
    : `Gasto registrado · ainda pode gastar ${brl(w.podeGastar)} nesta semana`;
}

function formEntradaPF() {
  if (!ST.pfLiberado) return abrirLoginPF();
  abrirModal(`<h2>Entrada PF</h2>
    <div class="two">${campo('Valor', inValor('e-valor', ''))}${campo('Data', inData('e-data'))}</div>
    ${campo('Categoria', `<select class="fi" id="e-cat">${(ST.cfg || FX_MODELO.config).categorias.receitasPF.filter(c => c !== 'Pró-labore').map(c => `<option>${c}</option>`).join('')}</select>`)}
    ${campo('Descrição', `<input class="fi" id="e-desc">`)}
    ${campo('Conta', `<select class="fi" id="e-conta">${optContas('PF', ['corrente', 'especie'])}</select>`)}
    <div class="nota">Pró-labore não entra aqui: registre em Plano (ou Movimentos PJ) para ficar ligado à saída da PJ.</div>
    ${rodape(`executar(()=>AC.registrarEntradaPF({valor:$v('e-valor'),data:$v('e-data'),categoria:$v('e-cat'),descricao:$v('e-desc'),contaId:$v('e-conta')}),'Entrada registrada')`, 'Registrar')}`);
}

function formTransferencia(ent, origemId, destinoId) {
  ent = ent || UI.ent;
  if (ent === 'PF' && !ST.pfLiberado) return abrirLoginPF();
  const tipos = ['corrente', 'caixinha', 'especie', 'cartao', 'antiga'];
  abrirModal(`<h2>Transferência ${ent}</h2>
    <div class="nota">Mover dinheiro entre conta, caixinhas e cartão não é gasto nem receita.</div>
    <div class="two">${campo('Valor', inValor('t-valor', ''))}${campo('Data', inData('t-data'))}</div>
    ${campo('De', `<select class="fi" id="t-origem">${optContas(ent, tipos, origemId || (FX.contaPadrao(ST.contas, ent, 'corrente') || {}).id)}</select>`)}
    ${campo('Para', `<select class="fi" id="t-destino">${optContas(ent, tipos, destinoId, 'Escolha…')}</select>`)}
    ${campo('Descrição', `<input class="fi" id="t-desc" placeholder="Opcional">`)}
    ${rodape(`executar(()=>AC.transferir({valor:$v('t-valor'),data:$v('t-data'),origemId:$v('t-origem'),destinoId:$v('t-destino'),descricao:$v('t-desc')}),'Transferência registrada')`, 'Registrar')}`);
}

function formFatura(cartaoId) {
  const ent = cartaoId ? stConta(cartaoId).entidade : UI.ent;
  if (ent === 'PF' && !ST.pfLiberado) return abrirLoginPF();
  const ctx = stCtx(UI.mes);
  const cart = cartaoId ? stConta(cartaoId) : FX.contaPadrao(ST.contas, ent, 'cartao');
  if (!cart) return toast('Cadastre um cartão em Ajustes › Contas.', true);
  const aberto = Math.max(0, -FX.saldoConta(cart, ctx.movs, stHoje(), ctx.cfg).saldo);
  const reserva = FX.caixinhaPorFinalidade(ST.contas, ent, 'cartao');
  abrirModal(`<h2>Pagar fatura</h2>
    <div class="nota">As compras já estão registradas como gasto na data da compra. O pagamento da fatura é só uma transferência para o cartão — não soma de novo.</div>
    ${campo('Cartão', `<select class="fi" id="f-cartao">${optContas(ent, ['cartao'], cart.id)}</select>`)}
    <div class="muted sm">Em aberto no sistema: ${brl(aberto)}</div>
    <div class="two">${campo('Valor pago', inValor('f-valor', aberto || ''))}${campo('Data', inData('f-data'))}</div>
    ${campo('Pago com', `<select class="fi" id="f-origem">${optContas(ent, ['corrente', 'caixinha', 'especie'], (reserva && ent === 'PJ' ? reserva.id : (FX.contaPadrao(ST.contas, ent, 'corrente') || {}).id))}</select>`)}
    ${rodape(`executar(()=>AC.pagarFatura({cartaoId:$v('f-cartao'),valor:$v('f-valor'),data:$v('f-data'),origemId:$v('f-origem')}),'Fatura paga')`, 'Registrar pagamento')}`);
}

function formProlaboreAvulso() {
  abrirModal(`<h2>Pró-labore fora do plano</h2>
    <div class="two">${campo('Valor', inValor('pl-valor', ''))}${campo('Data', inData('pl-data'))}</div>
    <div class="nota">Prefira registrar pelo item do plano (dias 01 e 15) para acompanhar previsto × realizado.</div>
    ${rodape(`executar(()=>AC.pagarProlabore(null,{valor:$v('pl-valor'),data:$v('pl-data')}),'Pró-labore registrado')`, 'Registrar')}`);
}

// ── DETALHE DE MOVIMENTAÇÃO (classificar / confirmar) ────
function formMov(key) {
  const m = stMovs().find(x => x.key === key);
  if (!m) return;
  const ent = m.entidade;
  const ehTransf = m.tabela === 'fin_transferencias';
  const ctx = stCtx(FX.mesDe(m.data) || UI.mes);
  const pend = FX.itensDoMes(ST.itens, FX.mesDe(m.data), ctx.movs, ctx.hoje, ctx.cfg).filter(i => i.entidade === ent &&
    ((m.natureza === 'saida' && (i.tipo === 'pagamento' || i.tipo === 'prolabore')) || (m.natureza === 'entrada' && i.tipo === 'receita')));
  const origemTxt = { entries: 'Financeiro PJ · entrada', saidas: 'Financeiro PJ · saída', entradas_pessoal: 'Pessoal · entrada',
    saidas_pessoal: 'Pessoal · saída', fin_transferencias: 'Transferência interna' }[m.tabela];
  let h = `<h2>${esc(m.descricao || m.categoria)}</h2>
    <div class="kv"><span>Valor</span><b>${brl(m.valor)}</b></div>
    <div class="kv"><span>Data</span><b>${dm(m.data)}/${m.data.slice(0, 4)}</b></div>
    <div class="kv"><span>Origem</span><b>${origemTxt}${m.origem && m.origem !== 'financeiro' ? ' · ' + esc(m.origem) : ''}</b></div>
    <div class="kv"><span>Situação</span><b>${m.realizado ? 'realizado' : 'previsto'}${m.conciliado ? ' · conciliado' : ''}</b></div>`;
  if (ehTransf) {
    h += `<div class="kv"><span>De → para</span><b>${esc(m.contaId ? nomeConta(m.contaId) : '—')} → ${esc(m.destinoId ? nomeConta(m.destinoId) : '—')}</b></div>
      <button class="btn ghost neg" onclick="if(confirm('Excluir esta transferência?'))executar(()=>AC.excluirTransferencia('${m.id}'),'Excluída')">Excluir transferência</button>
      <button class="btn ghost" onclick="fecharModal()">Fechar</button>`;
    return abrirModal(h);
  }
  if (m.tabela === 'entries' && !m.realizado)
    h += `<button class="btn" onclick="formConfirmar('${m.id}')">Confirmar recebimento</button>`;
  if (m.pagoPelaPJ) h += `<div class="nota">Despesa pessoal paga pela conta PJ (lançada no Financeiro). Conta como gasto pessoal, mas o dinheiro saiu da PJ.</div>`;
  if (!m.pagoPelaPJ) {
    h += campo('Conta', `<select class="fi" id="mv-conta">${optContas(ent, ['corrente', 'caixinha', 'cartao', 'especie', 'antiga'], m.contaId)}</select>`);
  }
  if (m.natureza === 'saida' && m.classe === 'despesa') {
    const metaCx = (ST.meta[m.key] || {}).caixinhaId;
    // categoria: escolher já ajusta a caixinha; escolher a caixinha traz as categorias dela primeiro
    h += campo('Categoria', `<select class="fi" id="mv-cat" onchange="mvCategoria('${ent}')">${optCategoriasDaCaixinha(ent, m.categoria, m.caixinhaId)}</select>`);
    h += campo('Reserva (caixinha)' + (m.caixinhaAuto ? ' ' + autoTag() : ''), `<select class="fi" id="mv-cx" onchange="mvCaixinha('${ent}')"><option value="" ${!metaCx ? 'selected' : ''}>Automática${m.caixinhaAuto ? ' (' + esc(nomeConta(m.caixinhaId)) + ')' : ''}</option><option value="-" ${metaCx === '-' ? 'selected' : ''}>Nenhuma (direto da conta)</option>${optContas(ent, ['caixinha'], metaCx && metaCx !== '-' ? metaCx : '')}</select>`);
    h += campo('Dívida', `<select class="fi" id="mv-div"><option value="">—</option>${ST.dividas.filter(d => d.entidade === ent).map(d => `<option value="${d.id}" ${d.id === m.dividaId ? 'selected' : ''}>${esc(d.nome)}</option>`).join('')}</select>`);
  }
  if (pend.length || m.planoItemId) {
    const metaIt = (ST.meta[m.key] || {}).planoItemId;
    const auto = m.autoVinculo && stItem(m.planoItemId);
    h += campo('Item do plano' + (auto ? ' ' + autoTag() : ''), `<select class="fi" id="mv-item"><option value="" ${!metaIt ? 'selected' : ''}>Automático${auto ? ' (' + esc(FX.nomeItem(auto)) + ')' : ''}</option><option value="-" ${metaIt === '-' ? 'selected' : ''}>Nenhum</option>${pend.map(i => `<option value="${i.id}" ${i.id === metaIt ? 'selected' : ''}>${dm(i._data)} · ${esc(FX.nomeItem(i))}</option>`).join('')}</select>`);
  }
  h += `<label class="chk"><input type="checkbox" id="mv-conc" ${m.conciliado ? 'checked' : ''}> Conferido no extrato</label>`;
  h += rodape(`acClassificar('${esc(m.key)}')`, 'Salvar',
    m.tabela === 'saidas_pessoal' && m.origem !== 'sincronizado' ? `<button class="btn ghost neg" onclick="acExcluirPF('saida','${m.id}')">Excluir gasto</button>` :
    m.tabela === 'entradas_pessoal' && m.origem !== 'sincronizado' ? `<button class="btn ghost neg" onclick="acExcluirPF('entrada','${m.id}')">Excluir entrada</button>` :
    (m.tabela === 'entries' || m.tabela === 'saidas') ? `<div class="muted sm center">Valor, data e exclusão: editar no <a href="../financeiro/">Financeiro</a>.</div>` : '');
  abrirModal(h);
}
// Categorias da caixinha escolhida primeiro (ex.: Sazonais → Roupas, Cosméticos…), depois as outras
function optCategoriasDaCaixinha(ent, sel, cxId) {
  const cfg = ST.cfg || FX_MODELO.config;
  const cx = cxId && cxId !== '-' ? stConta(cxId) : null;
  const todas = categorias(ent);
  const daCx = cx ? todas.filter(c => (FX.caixinhaDaCategoria(ST.contas, ent, c.nome, cfg) || {}).id === cx.id).map(c => c.nome) : [];
  if (!daCx.length) return optCategorias(ent, sel);
  const op = n => `<option ${n === sel ? 'selected' : ''}>${esc(n)}</option>`;
  const extra = sel && !todas.some(c => c.nome === sel) ? `<option selected>${esc(sel)}</option>` : '';
  const outras = {};
  todas.filter(c => !daCx.includes(c.nome)).forEach(c => (outras[c.grupo || 'Outras'] = outras[c.grupo || 'Outras'] || []).push(c.nome));
  return extra + `<optgroup label="${esc(cx.nome)}">${daCx.map(op).join('')}</optgroup>` +
    Object.keys(outras).map(g => `<optgroup label="${esc(g)}">${outras[g].map(op).join('')}</optgroup>`).join('');
}
function mvCaixinhaEscolhida() {
  const v = $v('mv-cx');
  if (v && v !== '-') return v;
  if (v === '-') return '';
  const cat = $v('mv-cat'), ent = UI._mvEnt;
  return (FX.caixinhaDaCategoria(ST.contas, ent, cat, ST.cfg || FX_MODELO.config) || {}).id || '';
}
function mvCategoria(ent) {
  const cx = FX.caixinhaDaCategoria(ST.contas, ent, $v('mv-cat'), ST.cfg || FX_MODELO.config);
  const sel = document.getElementById('mv-cx');
  if (sel) sel.value = cx ? cx.id : '-';
}
function mvCaixinha(ent) {
  const sel = document.getElementById('mv-cat');
  if (!sel) return;
  UI._mvEnt = ent;
  const atual = sel.value;
  sel.innerHTML = optCategoriasDaCaixinha(ent, atual, mvCaixinhaEscolhida());
}
function acClassificar(key) {
  const m = stMovs().find(x => x.key === key);
  const campos = { conciliado: $v('mv-conc') === true };
  if (document.getElementById('mv-cat') && $v('mv-cat') !== m.categoria) campos.categoria = $v('mv-cat');
  if (document.getElementById('mv-conta')) campos.contaId = $v('mv-conta') || null;
  if (document.getElementById('mv-cx')) campos.caixinhaId = $v('mv-cx') || null;
  if (document.getElementById('mv-div')) campos.dividaId = $v('mv-div') || null;
  if (document.getElementById('mv-item')) campos.planoItemId = $v('mv-item') || null;
  executar(() => AC.classificar(m.tabela, m.id, campos), 'Atualizado');
}
function acExcluirPF(tipo, id) { if (confirm('Excluir?')) executar(() => stRemoverPF(tipo, id), 'Excluído'); }

function formConfirmar(entryId) {
  const e = ST.entries.find(x => String(x.id) === String(entryId));
  abrirModal(`<h2>Confirmar recebimento</h2>
    <div class="kv"><span>${esc(e.cliente)} · ${esc(e.tipo)}</span><b>${brl(e.valor)}</b></div>
    <div class="nota">Marca este lançamento previsto como recebido — não cria uma receita nova. Para valor diferente ou parcial, ajuste no Financeiro.</div>
    ${campo('Data em que o dinheiro entrou', inData('cf-data', e.dataPag <= stHoje() ? stHoje() : e.dataPag))}
    ${campo('Conta', `<select class="fi" id="cf-conta">${optContas('PJ', ['corrente', 'especie'], (FX.contaPadrao(ST.contas, 'PJ', 'corrente') || {}).id)}</select>`)}
    ${rodape(`executar(()=>AC.confirmarRecebimento('${e.id}',{data:$v('cf-data'),contaId:$v('cf-conta')}),'Recebimento confirmado')`, 'Confirmar')}`);
}

// ── CONCILIAÇÃO ──────────────────────────────────────────
function formConciliar(contaId) {
  const c = stConta(contaId);
  if (c.entidade === 'PF' && !ST.pfLiberado) return abrirLoginPF();
  const ctx = stCtx(UI.mes);
  const hist = ST.conciliacoes.filter(x => x.contaId === contaId).sort((a, b) => b.data.localeCompare(a.data)).slice(0, 5);
  const primeira = c.saldoInicial == null || !c.dataSaldoInicial;
  abrirModal(`<h2>Conciliar · ${esc(c.nome)}</h2>
    <div class="nota">${primeira ? 'Primeira conferência: o saldo que você informar vira o <b>saldo de abertura</b> da conta. Lançamentos até essa data não mexem mais no saldo.'
      : 'Compare com o app do banco. Se houver diferença, procure lançamentos esquecidos ou registre um ajuste (fica visível como diferença não identificada).'}
      ${c.tipo === 'cartao' ? '<br>Cartão: informe a fatura em aberto como valor <b>negativo</b> (ex.: −850,00).' : ''}</div>
    <div class="two">${campo('Data (saldo ao fim do dia)', `<input class="fi" type="date" id="cc-data" value="${stHoje()}" onchange="ccAtualiza('${contaId}')">`)}
      ${campo('Saldo no banco', `<div class="vwrap"><span>R$</span><input class="fi" id="cc-saldo" inputmode="decimal" oninput="ccAtualiza('${contaId}')" autofocus></div>`)}</div>
    <div id="cc-cmp" class="card sm"></div>
    ${primeira ? rodape(`acConciliar('${contaId}', false)`, 'Definir saldo de abertura')
      : rodape(`acConciliar('${contaId}', false)`, 'Registrar conferência', `<button class="btn sec" onclick="acConciliar('${contaId}', true)">Registrar e lançar ajuste da diferença</button>`)}
    ${hist.length ? `<div class="muted sm" style="margin-top:10px">Últimas conferências</div>${hist.map(x => `<div class="kv sm"><span>${dm(x.data)} · ${x.tipo}</span><b>${brl(x.saldoBanco)}${Math.abs(x.diferenca || 0) > 0.004 ? ` (dif. ${brl(x.diferenca)})` : ''}</b></div>`).join('')}` : ''}`);
  ccAtualiza(contaId);
}
function ccAtualiza(contaId) {
  const c = stConta(contaId), ctx = stCtx(UI.mes);
  const data = $v('cc-data') || stHoje();
  const s = FX.saldoConta(c, ctx.movs, data, ctx.cfg);
  const banco = FX.parseValor($v('cc-saldo'));
  const dif = isNaN(banco) ? null : FX.r2(banco - s.saldo);
  document.getElementById('cc-cmp').innerHTML = `<div class="kv"><span>Saldo calculado pelo sistema</span><b>${brl(s.saldo)}</b></div>
    ${s.conferido ? '' : '<div class="muted sm"><span class="t-alerta">Sem saldo de abertura</span>' + info('Calculado só com movimentos desde ' + (dm(s.desde) || 'o início') + '.') + '</div>'}
    ${dif == null ? '' : `<div class="kv ${Math.abs(dif) > 0.004 ? 'neg' : 'pos'}"><span>Diferença (banco − sistema)</span><b>${brl(dif)}</b></div>`}`;
}
function acConciliar(contaId, ajustar) {
  executar(() => AC.conciliar(contaId, { data: $v('cc-data'), saldoBanco: $v('cc-saldo'), ajustar }), ajustar ? 'Conciliado com ajuste' : 'Conferência registrada');
}

// ── EXTRATO ──────────────────────────────────────────────
function formExtrato(contaId) {
  const ents = ST.pfLiberado ? ['PF', 'PJ'] : ['PJ'];
  const sel = contaId || (FX.contaPadrao(ST.contas, UI.ent, 'corrente') || {}).id;
  abrirModal(`<h2>Importar extrato</h2>
    <div class="nota">O que já foi lançado (pelo fluxo, pelo Financeiro ou pelos Orçamentos) é só <b>conciliado</b>. Recebimento de cliente “Previsto” que aparece no extrato vira “Realizado” — sem criar outra receita. Linhas já importadas são ignoradas.</div>
    ${campo('Conta do extrato', `<select class="fi" id="x-conta">${ents.map(e => `<optgroup label="${e}">${optContas(e, ['corrente', 'cartao', 'caixinha'], sel)}</optgroup>`).join('')}</select>`)}
    ${campo('Arquivo OFX ou CSV', `<input class="fi" type="file" id="x-arq" accept=".ofx,.csv,.txt">`)}
    ${rodape('acLerExtrato()', 'Ler extrato')}`);
}
async function acLerExtrato() {
  const contaId = $v('x-conta'), f = document.getElementById('x-arq').files[0];
  if (!f) return toast('Escolha o arquivo.', true);
  try {
    const r = await ppParseArquivo(f);
    if (!r.transacoes.length) return toast('Nenhuma transação encontrada.', true);
    UI.extrato = { contaId, propostas: AC.prepararExtrato(contaId, r.transacoes),
      info: `${r.banco} · ${dm(r.periodoIni)} a ${dm(r.periodoFim)} · ${r.transacoes.length} linhas` };
    fecharModal(); UI.tab = 'conciliar'; uiPersist(); render(); window.scrollTo(0, 0);
    if (typeof iaExtrato === 'function') iaExtrato();   // pré-preenche com IA o que as regras não reconheceram
  } catch (e) { toast(e.message || 'Erro ao ler o arquivo', true); }
}
// Busca na lista de recebimentos sem redesenhar a tela (mantém o foco no campo)
function exBuscaCliente(k, txt) {
  const p = UI.extrato.propostas[k];
  p.busca = txt;
  const sel = document.getElementById('ex-cli-' + k);
  if (!sel) return;
  sel.innerHTML = opcoesCliente(p);
  if (sel.value && sel.value !== String(p.entryId)) p.entryId = sel.value;
}
// Categoria do gasto escolhida → já preenche a caixinha de onde ele sai
// (Ajustes › Categorias). Categoria "direto da conta" → Sem caixinha.
function exCategoria(k, v) {
  const p = UI.extrato.propostas[k];
  p.categoria = v;
  if (p.decisao !== 'gasto' || !v) return;
  const cx = FX.caixinhaDaCategoria(ST.contas, stConta(UI.extrato.contaId).entidade, v, ST.cfg || FX_MODELO.config);
  p.caixinhaId = cx ? cx.id : '';
  // conta do plano de outro assunto (ex.: IA ligou à Faxineira e a categoria virou Roupas) → desliga
  const it = p.planoItemId && stItem(p.planoItemId);
  if (it && it.categoria && FX.semAcento(it.categoria) !== FX.semAcento(v)) { p.planoItemId = ''; return render(); }
  const sel = document.getElementById('ex-cx-' + k);
  if (sel) sel.value = p.caixinhaId;
}
function exDecisao(k, v) {
  const p = UI.extrato.propostas[k], ent = stConta(UI.extrato.contaId).entidade;
  const de = v === 'pessoal' ? 'PF' : ent;
  if (p.categoria && !categorias(de).some(c => c.nome === p.categoria)) p.categoria = '';
  // item de outro tipo (ex.: aporte sugerido pelo valor) não serve para pró-labore
  if (v === 'prolabore' && p.planoItemId && (stItem(p.planoItemId) || {}).tipo !== 'prolabore') p.planoItemId = '';
  if (v === 'prolabore' && !p.planoItemId) {
    const it = AC.itensProlaboreDoMes(FX.mesDe(p.linha.data)).find(i => FX.PENDENTE(i._status) && i._falta > FX.EPS);
    p.planoItemId = it ? it.id : '';
  }
  if (v !== 'prolabore' && p.planoItemId && (stItem(p.planoItemId) || {}).tipo === 'prolabore') p.planoItemId = '';
  if (v === 'cliente' && !p.entryId && (p.candidatos || []).length) p.entryId = p.candidatos[0].id;
  if (v === 'gasto' && p.categoria && !p.caixinhaId)
    p.caixinhaId = (FX.caixinhaDaCategoria(ST.contas, de, p.categoria, ST.cfg || FX_MODELO.config) || {}).id || '';
  p.decisao = v; render();
}
function acAplicarExtrato() {
  const x = UI.extrato;
  const semDestino = x.propostas.filter(p => p.decisao === 'transferencia' && !p.destinoId).length;
  if (semDestino) return toast(`${semDestino} transferência(s) sem conta de destino.`, true);
  executar(async () => { const r = await AC.aplicarExtrato(x.contaId, x.propostas); UI.extrato = null;
    toast(`${r.conciliados} conciliados (${r.confirmados} confirmados) · ${r.criados} novos · ${r.transferencias} transferências`); return r; });
}

// ── CADASTROS ────────────────────────────────────────────
function formConta(id) {
  const c = id ? stConta(id) : { entidade: UI.ent, tipo: 'caixinha', ativa: true };
  abrirModal(`<h2>${id ? 'Conta' : 'Nova conta'}</h2>
    ${campo('Nome', `<input class="fi" id="ct-nome" value="${esc(c.nome || '')}">`)}
    <div class="two">${campo('Entidade', `<select class="fi" id="ct-ent">${['PF', 'PJ'].filter(e => e === 'PJ' || ST.pfLiberado).map(e => `<option ${e === c.entidade ? 'selected' : ''}>${e}</option>`).join('')}</select>`)}
      ${campo('Tipo', `<select class="fi" id="ct-tipo">${[['corrente', 'Conta corrente'], ['caixinha', 'Caixinha'], ['cartao', 'Cartão de crédito'], ['especie', 'Dinheiro em espécie'], ['antiga', 'Conta antiga']].map(([v, l]) => `<option value="${v}" ${v === c.tipo ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}</div>
    <div class="two">${campo('Banco', `<input class="fi" id="ct-banco" value="${esc(c.banco || '')}">`)}
      ${campo('Finalidade (caixinha)', `<select class="fi" id="ct-fin">${['', 'semanada', 'fixas', 'faxineira', 'sazonais', 'dividas', 'cartao', 'cursos', 'reposicao', 'mei', 'outra'].map(f => `<option ${f === (c.finalidade || '') ? 'selected' : ''}>${f}</option>`).join('')}</select>`)}</div>
    <label class="chk"><input type="checkbox" id="ct-padrao" ${c.padrao ? 'checked' : ''}> Conta padrão deste tipo</label>
    <label class="chk"><input type="checkbox" id="ct-ativa" ${c.ativa !== false ? 'checked' : ''}> Ativa</label>
    ${c.saldoInicial != null ? `<div class="muted sm">Saldo de abertura ${brl(c.saldoInicial)} em ${dm(c.dataSaldoInicial)}${info('Só muda pela conciliação (Conferir saldo).')}</div>` : ''}
    ${rodape(`executar(()=>AC.salvarConta({id:${id ? `'${id}'` : 'undefined'},nome:$v('ct-nome'),entidade:$v('ct-ent'),tipo:$v('ct-tipo'),banco:$v('ct-banco'),finalidade:$v('ct-fin'),padrao:$v('ct-padrao'),ativa:$v('ct-ativa')}),'Conta salva')`, 'Salvar')}`);
}

function formDivida(id) {
  const d = id ? ST.dividas.find(x => x.id === id) : { entidade: UI.ent, ativa: true };
  const x = id ? FX.divida(d, stMovs()) : null;
  const n = v => v == null ? '' : valIn(v);
  const hist = id ? ST.dividaSaldos.filter(s => s.dividaId === id).sort((a, b) => b.data.localeCompare(a.data)) : [];
  abrirModal(`<h2>${id ? esc(d.nome) : 'Nova dívida'}</h2>
    ${id ? `<div class="row"><span class="dv-sit ${d.situacao || 'fora_do_plano'}">${{ no_plano: 'no plano', fora_do_plano: 'fora do plano', quitada: 'quitada' }[d.situacao || 'fora_do_plano']}</span>
      <span><button class="lnk sm" onclick="formSaldoDivida('${id}')">Atualizar saldo</button> ·
      ${d.situacao === 'no_plano' ? `<button class="lnk sm" onclick="if(confirm('Tirar do plano? Parcelas já pagas continuam no histórico.'))executar(()=>AC.tirarDividaDoPlano('${id}'),'Dívida fora do plano')">Tirar do plano</button>`
        : `<button class="lnk sm" onclick="formIncluirDivida('${id}')">Incluir no plano</button>`}</span></div>` : ''}
    ${x ? `<div class="card sm"><div class="kv"><span>Pago (registrado)</span><b>${brl(x.totalPago)}</b></div>
      ${x.parcelasRestantesEst != null ? `<div class="kv"><span>Parcelas restantes (estimado)</span><b>${x.parcelasRestantesEst}</b></div>` : ''}
      ${x.emAbertoEstimado != null ? `<div class="kv"><span>Em aberto (estimado)</span><b>${brl(x.emAbertoEstimado)}</b></div>` : ''}</div>` : ''}
    ${campo('Nome', `<input class="fi" id="dv-nome" value="${esc(d.nome || '')}">`)}
    <div class="two">${campo('Entidade', `<select class="fi" id="dv-ent">${['PF', 'PJ'].map(e => `<option ${e === d.entidade ? 'selected' : ''}>${e}</option>`).join('')}</select>`)}
      ${campo('Credor', `<input class="fi" id="dv-cred" value="${esc(d.credor || '')}">`)}</div>
    <div class="two">${campo('Valor p/ quitação', `<input class="fi" id="dv-saldo" inputmode="decimal" value="${n(d.saldoDevedor)}">`)}
      ${campo('Data desse saldo', `<input class="fi" type="date" id="dv-data" value="${d.dataSaldo || ''}">`)}</div>
    <div class="two">${campo('Total parcelado em aberto', `<input class="fi" id="dv-total" inputmode="decimal" value="${n(d.totalEmAberto)}">`)}
      ${campo('Parcelas restantes', `<input class="fi" type="number" id="dv-parc" value="${d.parcelasRestantes ?? ''}">`)}</div>
    <div class="two">${campo('Valor da parcela', `<input class="fi" id="dv-vparc" inputmode="decimal" value="${n(d.valorParcela)}">`)}
      ${campo('Dia de vencimento', `<input class="fi" type="number" min="1" max="31" id="dv-dia" value="${d.diaVencimento ?? ''}">`)}</div>
    <div class="two">${campo('Juros ao mês (%)', `<input class="fi" id="dv-taxa" inputmode="decimal" value="${d.taxaMes != null ? valIn(d.taxaMes * 100) : ''}">`)}
      ${campo('Valor principal', `<input class="fi" id="dv-princ" inputmode="decimal" value="${n(d.valorPrincipal)}">`)}</div>
    ${campo('Observações', `<textarea class="fi" id="dv-obs" rows="2">${esc(d.obs || '')}</textarea>`)}
    <label class="chk"><input type="checkbox" id="dv-ativa" ${d.ativa !== false ? 'checked' : ''}> Ativa (desmarque quando quitar)</label>
    ${rodape(`acSalvarDivida(${id ? `'${id}'` : 'null'})`, 'Salvar')}
    ${x && x.pagamentos.length ? `<div class="muted sm" style="margin-top:10px">Pagamentos ligados</div>${x.pagamentos.map(m => `<div class="kv sm"><span>${dm(m.data)}/${m.data.slice(2, 4)}</span><b>${brl(m.valor)}</b></div>`).join('')}` : ''}
    ${hist.length ? `<div class="muted sm" style="margin-top:10px">Evolução do saldo</div>${hist.map(s => `<div class="kv sm"><span>${dm(s.data)}/${s.data.slice(2, 4)}${s.obs ? ' · ' + esc(s.obs) : ''}</span><b>${brl(s.saldoDevedor)}</b></div>`).join('')}` : ''}`);
}
function acSalvarDivida(id) {
  const nn = k => { const v = FX.parseValor($v(k)); return isNaN(v) ? null : v; };
  const taxa = nn('dv-taxa');
  executar(() => AC.salvarDivida({ id: id || undefined, nome: $v('dv-nome'), entidade: $v('dv-ent'), credor: $v('dv-cred'),
    saldoDevedor: nn('dv-saldo'), dataSaldo: $v('dv-data') || null, totalEmAberto: nn('dv-total'),
    parcelasRestantes: $v('dv-parc') === '' ? null : Number($v('dv-parc')), valorParcela: nn('dv-vparc'),
    diaVencimento: $v('dv-dia') === '' ? null : Number($v('dv-dia')), taxaMes: taxa == null ? null : FX.r2(taxa) / 100,
    valorPrincipal: nn('dv-princ'), obs: $v('dv-obs'), ativa: $v('dv-ativa'),
    situacao: $v('dv-ativa') ? ((ST.dividas.find(x => x.id === id) || {}).situacao || 'fora_do_plano') : 'quitada' }), 'Dívida salva');
}

function formSaldoDivida(id) {
  const d = ST.dividas.find(x => x.id === id);
  abrirModal(`<h2>Atualizar saldo · ${esc(d.nome)}</h2>
    <div class="nota">Use o valor que o banco/credor informa para quitação. Fica no histórico para acompanhar a evolução.</div>
    <div class="two">${campo('Valor para quitação', `<div class="vwrap"><span>R$</span><input class="fi" id="ds-saldo" inputmode="decimal" autofocus></div>`)}${campo('Data', inData('ds-data'))}</div>
    <div class="two">${campo('Total parcelado em aberto', `<input class="fi" id="ds-total" inputmode="decimal" value="${d.totalEmAberto != null ? valIn(d.totalEmAberto) : ''}">`)}${campo('Parcelas restantes', `<input class="fi" type="number" id="ds-parc" value="${d.parcelasRestantes ?? ''}">`)}</div>
    ${campo('Observação', `<input class="fi" id="ds-obs">`)}
    ${rodape(`executar(()=>AC.atualizarSaldoDivida('${id}',{saldoDevedor:$v('ds-saldo'),data:$v('ds-data'),totalEmAberto:$v('ds-total'),parcelasRestantes:$v('ds-parc'),obs:$v('ds-obs')}),'Saldo atualizado')`, 'Salvar')}`);
}
function formIncluirDivida(id) {
  const d = ST.dividas.find(x => x.id === id);
  const prox = FX.addMes(FX.mesDe(stHoje()), 1);
  abrirModal(`<h2>Incluir no plano · ${esc(d.nome)}</h2>
    <div class="nota">Cria no modelo o aporte na caixinha Dívidas e o pagamento da parcela, só durante os meses escolhidos. Os meses já criados a partir de agora recebem os itens automaticamente.</div>
    <div class="two">${campo('Valor por mês', inValor('id-valor', d.valorParcela || ''))}${campo('Dia do pagamento', `<input class="fi" type="number" min="1" max="31" id="id-dia" value="${d.diaVencimento || 15}">`)}</div>
    <div class="two">${campo('Primeiro mês', `<input class="fi" type="month" id="id-ini" value="${prox}">`)}${campo('Quantos meses', `<input class="fi" type="number" min="1" id="id-meses" value="${d.parcelasRestantes || 12}">`)}</div>
    ${rodape(`executar(()=>AC.incluirDividaNoPlano('${id}',{valor:$v('id-valor'),dia:$v('id-dia'),mesInicio:$v('id-ini'),meses:$v('id-meses')}),'Dívida incluída no plano')`, 'Incluir no plano')}`);
}

// ── CATEGORIAS DE SAÍDAS ─────────────────────────────────
// Lista por grupo; cada categoria pode ter caixinha (ou sair direto da conta).
// Categoria nova do grupo Fixas pode já entrar no plano como conta do mês.
function formCategorias(ent) {
  ent = ent || UI.ent;
  if (ent === 'PF' && !ST.pfLiberado) ent = 'PJ';
  const cfg = ST.cfg || FX_MODELO.config, lista = categorias(ent);
  const grupos = [...new Set(lista.map(c => c.grupo || 'Outras'))];
  const cxNome = c => { const cx = FX.caixinhaDaCategoria(ST.contas, ent, c.nome, cfg); return cx ? cx.nome : 'direto da conta'; };
  abrirModal(`<h2>Categorias</h2>
    ${ST.pfLiberado ? `<div class="seg sub">${['PF', 'PJ'].map(e => `<button class="${e === ent ? 'on' : ''}" onclick="formCategorias('${e}')">${e}</button>`).join('')}</div>` : ''}
    <button class="btn" onclick="formCategoria('${ent}')">+ Nova categoria</button>
    ${grupos.map(g => `<div class="sub-t">${esc(g)}</div>${lista.map((c, k) => (c.grupo || 'Outras') !== g ? '' :
      `<div class="mini-l lnk-l" onclick="formCategoria('${ent}', ${k})"><span>${esc(c.nome)}</span><span class="muted xs">${esc(cxNome(c))}</span><b>›</b></div>`).join('')}`).join('')}
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>`);
}
function formCategoria(ent, idx) {
  const cfg = ST.cfg || FX_MODELO.config, lista = categorias(ent);
  const c = idx != null ? lista[idx] : null;
  const grupos = [...new Set(['Fixas', 'Variáveis', 'Sazonais', ...lista.map(x => x.grupo || 'Outras'), 'Outras'])];
  const pc = c ? ((cfg.caixinhaPorCategoria || {})[ent] || {})[c.nome] : null;
  const selCx = pc === '-' ? '-' : pc ? (FX.caixinhaPorFinalidade(ST.contas, ent, pc) || {}).id : '';
  abrirModal(`<h2>${c ? esc(c.nome) : 'Nova categoria'}</h2>
    ${c ? '' : campo('Nome', '<input class="fi" id="ct-nome" placeholder="ex.: Cuidados pessoais" autofocus>')}
    ${campo('Grupo', `<select class="fi" id="ct-grupo" onchange="ctAtualiza()">${grupos.map(g => `<option ${g === (c ? c.grupo || 'Outras' : 'Fixas') ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>`)}
    ${campo('Caixinha' + info('Pelo grupo: Fixas → Despesas fixas, e assim por diante. A saída também pode sair direto da conta.'),
      `<select class="fi" id="ct-cx"><option value="">Pelo grupo</option>${optContas(ent, ['caixinha'], selCx)}<option value="-" ${selCx === '-' ? 'selected' : ''}>Nenhuma (direto da conta)</option></select>`)}
    ${c ? '' : `<div id="ct-fixa"><div class="sub-t">Conta todo mês${info('Opcional. Entra no plano como conta fixa a partir deste mês. O valor é previsão: pagou outro valor, a conta fecha com o valor pago.')}</div>
      <div class="two"><div>${campo('Valor previsto', `<div class="vwrap"><span>R$</span><input class="fi" id="ct-valor" inputmode="decimal" placeholder="0,00"></div>`)}</div><div>${campo('Dia', '<input class="fi" type="number" min="1" max="31" id="ct-dia" value="10">')}</div></div></div>`}
    ${rodape(`acSalvarCategoria('${ent}', ${c ? idx : 'null'})`, 'Salvar', c ? `<button class="btn ghost neg" onclick="acRemoverCategoria('${ent}', ${idx})">Tirar da lista</button>` : '')}`);
  ctAtualiza();
}
function ctAtualiza() {
  const f = document.getElementById('ct-fixa');
  if (f && f.style) f.style.display = $v('ct-grupo') === 'Fixas' ? '' : 'none';
}
function acSalvarCategoria(ent, idx) {
  const cfg = JSON.parse(JSON.stringify(ST.cfg || FX_MODELO.config));
  const lista = cfg.categorias[ent] = cfg.categorias[ent] || [];
  const atual = idx != null ? lista[idx] : null;
  const nome = atual ? atual.nome : String($v('ct-nome') || '').trim();
  if (!nome) return toast('Dê um nome à categoria', true);
  if (!atual && lista.some(c => FX.semAcento(c.nome) === FX.semAcento(nome))) return toast('Essa categoria já existe', true);
  const grupo = $v('ct-grupo') || 'Outras', cxId = $v('ct-cx');
  if (atual) atual.grupo = grupo; else lista.push({ nome, grupo });
  cfg.caixinhaPorCategoria = cfg.caixinhaPorCategoria || {};
  const pc = cfg.caixinhaPorCategoria[ent] = cfg.caixinhaPorCategoria[ent] || {};
  if (cxId === '-') pc[nome] = '-'; else if (cxId) pc[nome] = stConta(cxId).finalidade; else delete pc[nome];
  const valor = !atual && grupo === 'Fixas' ? FX.parseValor($v('ct-valor') || '') : 0;
  executar(async () => {
    await AC.salvarConfig(cfg);
    if (valor > 0) await AC.criarContaFixa({ entidade: ent, nome, valor, dia: $v('ct-dia') });
  }, valor > 0 ? 'Categoria criada e incluída no plano' : 'Categoria salva');
}
function acRemoverCategoria(ent, idx) {
  const cfg = JSON.parse(JSON.stringify(ST.cfg || FX_MODELO.config));
  const c = (cfg.categorias[ent] || [])[idx];
  if (!c || !confirm(`Tirar "${c.nome}" da lista? Os lançamentos antigos continuam com ela.`)) return;
  cfg.categorias[ent].splice(idx, 1);
  executar(() => AC.salvarConfig(cfg), 'Categoria tirada da lista');
}

function formConfig() {
  const cfg = ST.cfg || FX_MODELO.config;
  abrirModal(`<h2>Semanas e sazonais</h2>
    <label class="fl">Semanas (dia inicial e final; a última vai até o fim do mês)</label>
    ${cfg.semanas.map((s, k) => `<div class="two"><input class="fi" type="number" id="sw-i${k}" value="${s.ini}" min="1" max="31"><input class="fi" type="number" id="sw-f${k}" value="${s.fim}" min="1" max="31"></div>`).join('')}
    ${campo('Tolerância de datas ao conciliar extrato (dias)', `<input class="fi" type="number" id="cf-tol" value="${cfg.toleranciaDias}">`)}
    ${campo('Seus nomes no extrato (um por linha) — Pix da PJ para você vira pró-labore', `<textarea class="fi" id="cf-nomes" rows="3">${esc((cfg.nomesProprios || []).join('\n'))}</textarea>`)}
    ${campo('Sazonais (uma por linha: Nome | valor anual)', `<textarea class="fi" id="cf-saz" rows="5">${esc((cfg.sazonais || []).map(s => `${s.nome} | ${valIn(s.anual)}`).join('\n'))}</textarea>`)}
    ${rodape('acSalvarConfig()', 'Salvar')}`);
}
function acSalvarConfig() {
  const cfg = JSON.parse(JSON.stringify(ST.cfg || FX_MODELO.config));
  cfg.semanas = cfg.semanas.map((s, k) => ({ n: s.n, ini: Number($v('sw-i' + k)), fim: Number($v('sw-f' + k)) }));
  cfg.toleranciaDias = Number($v('cf-tol')) || 0;
  cfg.nomesProprios = $v('cf-nomes').split('\n').map(x => x.trim()).filter(Boolean);
  const linhas = id => $v(id).split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0]);
  cfg.sazonais = linhas('cf-saz').map(p => ({ nome: p[0], anual: FX.parseValor(p[1] || '0') || 0 }));
  executar(() => AC.salvarConfig(cfg), 'Configurações salvas');
}

// Caixinha anual: meta do ano (o valor do mês é só o ritmo) e mês em que o
// "ano das caixinhas" começa.
function formMetaAnual(id) {
  const cx = stConta(id), cfg = ST.cfg || FX_MODELO.config;
  const definida = cfg.metaAnual && cfg.metaAnual[id] > 0 ? cfg.metaAnual[id] : '';
  const semDef = JSON.parse(JSON.stringify(cfg)); if (semDef.metaAnual) delete semDef.metaAnual[id];
  const auto = FX.anoCaixinha(cx, Object.assign({}, stCtx(UI.mes), { cfg: semDef }));
  const ini = auto.ciclo.mesInicio;
  abrirModal(`<h2>Meta do ano · ${esc(cx.nome)}${info('O valor de cada mês é só o ritmo — tem mês de guardar ou usar mais, menos ou nada. Aqui fica o total que você quer para o ano inteiro.')}</h2>
    ${campo('Meta do ano' + info('Em branco = automático: ' + (auto.fonteMeta === 'sazonais' ? 'soma do orçamento por finalidade' : 'soma das metas de cada mês') + ' (' + brl(auto.metaAnual) + ').'),
      inValor('ma-valor', definida).replace('placeholder="0,00"', `placeholder="${valIn(auto.metaAnual)} (automático)"`))}
    ${campo('O ano começa em' + info('Vale para todas as caixinhas com meta anual. Agora: ' + nomeMesC(auto.ciclo.inicio) + ' → ' + nomeMesC(auto.ciclo.fim) + '.'),
      `<select class="fi" id="ma-ini">${MESES.map((m, k) => `<option value="${k + 1}" ${k + 1 === ini ? 'selected' : ''}>${m}</option>`).join('')}</select>`)}
    ${rodape(`acSalvarMetaAnual('${id}')`, 'Salvar')}`);
}
function acSalvarMetaAnual(id) {
  const cfg = JSON.parse(JSON.stringify(ST.cfg || FX_MODELO.config));
  const v = FX.parseValor($v('ma-valor'));
  cfg.metaAnual = cfg.metaAnual || {};
  if (v > 0) cfg.metaAnual[id] = v; else delete cfg.metaAnual[id];
  cfg.anoCaixinhas = { mesInicio: Number($v('ma-ini')) || 1 };
  executar(() => AC.salvarConfig(cfg), 'Meta do ano salva');
}

async function verLog() {
  abrirModal('<h2>Histórico de alterações</h2><div class="muted">Carregando…</div>');
  try {
    const regs = (await DB.fluxo.list('fin_log')).sort((a, b) => String(b.em).localeCompare(String(a.em))).slice(0, 80);
    document.getElementById('modal-box').innerHTML = `<h2>Histórico de alterações</h2>${regs.map(r => `<div class="kv sm"><span>${esc(String(r.em).slice(0, 16).replace('T', ' '))} · ${esc(r.acao)}</span><b>${esc(r.tabela)}</b></div>`).join('') || vazio('Nada ainda.')}
      <button class="btn ghost" onclick="fecharModal()">Fechar</button>`;
  } catch (e) { fecharModal(); toast('Não foi possível carregar o histórico', true); }
}

// ── LOGIN PESSOAL ─────────────────────────────────────────
// Admin do Início (a Carol) entra direto, sem segunda senha. Outros
// usuários usam o login pessoal antigo (usuarios_pessoal).
function hubAdmin() {
  try { const s = JSON.parse(localStorage.getItem('mk_auth_v2') || 'null'); return !!(s && s.nivel === 'admin' && Date.now() < s.expires); }
  catch (_) { return false; }
}
async function abrirLoginPF() {
  if (!hubAdmin()) { window.location.href = '../'; return; }
  localStorage.removeItem('mk_fluxo_pf_bloqueado');
  ST.pfLiberado = true;
  fecharModal();
  toast('Pessoal liberado');
  await recarregar();
}
function sairPF() {
  localStorage.removeItem('mk_auth_v2_pessoal');
  localStorage.setItem('mk_fluxo_pf_bloqueado', '1');   // admin: esconde a PF neste aparelho até "Entrar no pessoal"
  ST.pfLiberado = false; ST.entradasPF = []; ST.saidasPF = []; stInvalidar();
  UI.ent = 'PJ'; render(); toast('Pessoal bloqueado neste aparelho');
}

// ── ORÇAMENTO-BASE ───────────────────────────────────────
// Linha: "Mudar de vez" (orçamento + meses abertos daqui em diante) ·
// "Só em <mês>" / pausar (ajuste do mês, o orçamento-base não muda) ·
// desativar · excluir. O efeito na sobra aparece antes de salvar.
function formLinha(id, grupoId) {
  const orc = ST.cfg.orcamento;
  const l = id ? ORC.linha(orc, id) : null;
  const g = ORC.grupo(orc, l ? l.grupoId : grupoId);
  if (!g) return toast('Grupo não encontrado.', true);
  const mes = UI.mes < orc.ativoDesde ? orc.ativoDesde : UI.mes, mesC = nomeMesC(mes);
  const est = l ? ORC.estadoNoMes(orc, l, mes) : 'ativa';
  const aj = l ? ORC.ajusteDe(orc, mes, l.id) : null;
  const fechado = (stPlano(mes) || {}).status === 'fechado';
  const temDia = ['contas', 'direto', 'prolabore', 'receita'].includes(g.modo);
  const temFreq = ['contas', 'reserva'].includes(g.modo);
  const freq = l ? l.freq || 'mensal' : (g.modo === 'reserva' ? 'anual' : 'mensal');
  window._ol = { id, grupoId: g.id, mes };
  abrirModal(`<h2>${l ? esc(l.nome) : 'Nova linha'} <small class="muted">· ${esc(g.nome)}</small></h2>
    ${aj ? `<div class="nota-sm t-alerta">${aj.pausado ? `Pausada em ${mesC}` : `Em ${mesC}: ${brl(aj.valor)} (só neste mês)`}</div>` : ''}
    ${campo('Nome', `<input class="fi" id="ol-nome" value="${esc(l ? l.nome : '')}" placeholder="Ex.: Internet">`)}
    <div class="two">${campo('Valor', inValor('ol-valor', l ? l.valor : ''))}
      ${temFreq ? campo('Por', `<select class="fi" id="ol-freq" onchange="olEfeito()">${['mensal', 'trimestral', 'anual'].map(f =>
        `<option value="${f}" ${freq === f ? 'selected' : ''}>${ORC.FREQ_ROT[f]}</option>`).join('')}</select>`) : ''}</div>
    ${temDia || g.modo !== 'prolabore' ? `<div class="two">${temDia ? campo('Dia de pagar', `<input class="fi" type="number" min="1" max="31" id="ol-dia" value="${l && l.dia || ''}" placeholder="sem data">`) : ''}
      ${g.modo !== 'prolabore' ? campo('Categoria', `<select class="fi" id="ol-cat">${optCategorias(g.entidade, l ? l.categoria : '')}</select>`) : ''}</div>` : ''}
    <details class="pg-det" ${l && (l.mesInicio || l.parcelas || l.mesFim) ? 'open' : ''}><summary>Começo, fim e parcelas</summary>
      <div class="two">${campo('Começa em', `<input class="fi" type="month" id="ol-ini" value="${l && l.mesInicio || ''}" onchange="olEfeito()">`)}
        ${campo('Parcelas', `<input class="fi" type="number" min="0" id="ol-parc" value="${l && l.parcelas || ''}" placeholder="—" oninput="olEfeito()">`)}</div>
      ${campo('Termina em', `<input class="fi" type="month" id="ol-fim" value="${l && l.mesFim || ''}" onchange="olEfeito()">`)}
    </details>
    <div class="orc-efeito" id="ol-efeito"></div>
    ${fechado ? `<div class="aviso sm">${nomeMes(mes)} está fechado: só a mudança de vez (nos próximos meses).</div>` : ''}
    <button class="btn" onclick="acLinha('vez')">${l ? 'Mudar de vez' : 'Adicionar ao orçamento'}</button>
    ${l && !fechado && est !== 'desativada' ? `<button class="btn ghost" onclick="acLinha('mes')">Só em ${mesC}</button>` : ''}
    ${l ? `<div class="orc-mais">
      ${!fechado && (est === 'pausada' || est === 'ajustada') ? `<button class="lnk" onclick="acLinha('voltar')">Voltar ao orçamento em ${mesC}</button>` : ''}
      ${!fechado && est === 'ativa' ? `<button class="lnk" onclick="acLinha('pausar')">Pausar em ${mesC}</button>` : ''}
      <button class="lnk" onclick="acLinha('${est === 'desativada' ? 'reativar' : 'desativar'}')">${est === 'desativada' ? 'Reativar' : 'Desativar'}</button>
      <button class="lnk neg" onclick="acLinha('excluir')">Excluir</button></div>` : ''}
    <button class="btn ghost" onclick="fecharModal()">Cancelar</button>`);
  const v = document.getElementById('ol-valor');
  if (v) v.oninput = olEfeito;
  olEfeito();
}
function olLinhaDoForm() {
  const o = window._ol, l0 = o.id ? ORC.linha(ST.cfg.orcamento, o.id) : {};
  const n = k => Number($v(k)) || undefined;
  return Object.assign({}, l0, { id: o.id || '_nova', grupoId: o.grupoId, nome: $v('ol-nome'), valor: FX.parseValor($v('ol-valor')) || 0,
    freq: $v('ol-freq') || (l0 && l0.freq) || 'mensal', dia: n('ol-dia'), categoria: $v('ol-cat') || '',
    mesInicio: $v('ol-ini') || undefined, mesFim: $v('ol-fim') || undefined, parcelas: n('ol-parc') });
}
// "Sobra em dez: R$ 353,17 → R$ 323,17" (mudança de vez; no mês é o mesmo efeito)
function olEfeito() {
  const el = document.getElementById('ol-efeito');
  if (!el || !window._ol) return;
  const o = window._ol, orc = ST.cfg.orcamento, g = ORC.grupo(orc, o.grupoId);
  const novo = JSON.parse(JSON.stringify(orc)), nl = JSON.parse(JSON.stringify(olLinhaDoForm()));
  if (novo.ajustes && novo.ajustes[o.mes]) delete novo.ajustes[o.mes][nl.id];
  novo.linhas = novo.linhas.filter(l => l.id !== nl.id).concat(nl);
  const A = ORC.resumo(orc, o.mes), B = ORC.resumo(novo, o.mes), mc = nomeMesC(o.mes), t = [];
  if (g.entidade === 'PF' || g.modo === 'prolabore') t.push(`Sobra PF em ${mc}: ${brl(A.PF.folga)} → <b class="${B.PF.folga < -FX.EPS ? 'neg' : ''}">${brl(B.PF.folga)}</b>`);
  if (g.entidade === 'PJ') t.push(`Precisa entrar na PJ em ${mc}: ${brl(A.PJ.precisa)} → <b>${brl(B.PJ.precisa)}</b>`);
  el.innerHTML = t.join('<br>');
}
function acLinha(acao) {
  const o = window._ol, l = olLinhaDoForm(), mc = nomeMes(o.mes).split(' ')[0].toLowerCase();
  const mensal = FX.r2(l.valor / (ORC.FREQ[l.freq] || 1));
  const fim = () => { UI._orcRasc = null; };
  if (acao === 'vez') return executar(() => AC.salvarLinha({ id: o.id || undefined, grupoId: o.grupoId, nome: l.nome, valor: $v('ol-valor'),
    freq: l.freq, dia: $v('ol-dia'), categoria: l.categoria, mesInicio: $v('ol-ini'), mesFim: $v('ol-fim'), parcelas: $v('ol-parc') }).then(fim),
    o.id ? 'Orçamento atualizado' : 'Linha adicionada');
  if (acao === 'mes') return executar(() => AC.ajustarLinhaMes(o.mes, o.id, { valor: mensal }), `Só em ${mc}: ${brl(mensal)}`);
  if (acao === 'pausar') return executar(() => AC.ajustarLinhaMes(o.mes, o.id, { pausado: true }), `Pausada em ${mc}`);
  if (acao === 'voltar') return executar(() => AC.ajustarLinhaMes(o.mes, o.id, null), 'Voltou ao orçamento');
  if (acao === 'desativar' || acao === 'reativar') return executar(() => AC.ativarLinha(o.id, acao === 'reativar'), acao === 'reativar' ? 'Reativada' : 'Desativada');
  if (acao === 'excluir' && confirm('Excluir do orçamento? O que já foi pago continua no histórico.')) return executar(() => AC.removerLinha(o.id), 'Excluída do orçamento');
}

// Ativar: mostra o que muda no mês antes de usar
function formAtivarOrcamento() {
  const desde = FX.mesDe(stHoje()), mc = nomeMes(desde).split(' ')[0].toLowerCase();
  const { orc, mapa } = orcAtual();
  const temPlano = !!stPlano(desde);
  const d = temPlano ? AC.diferencasMes(desde, Object.assign({}, orc, { ativoDesde: desde }), mapa) : null;
  const nome = i => `${i.entidade} · ${FX.nomeItem(Object.assign({ mes: desde }, i))}`;
  const kv = (t, v) => `<div class="kv sm"><span>${esc(t)}</span><b>${v}</b></div>`;
  let lista = '';
  if (d) {
    const val = d.atualizar.filter(a => 'valor' in a.campos);
    const vig = d.atualizar.filter(a => !('valor' in a.campos) && ('mesFim' in a.campos || 'parcelas' in a.campos || 'dia' in a.campos));
    lista += val.length ? `<div class="sub-t">Muda o valor</div>${val.map(a => kv(nome(a.item), `${brl(a.item.valor)} → ${brl(a.campos.valor)}`)).join('')}` : '';
    lista += vig.length ? `<div class="sub-t">Muda a data</div>${vig.map(a => kv(nome(a.item), [a.campos.dia ? 'dia ' + a.campos.dia : '',
      a.campos.mesFim ? 'até ' + nomeMesC(a.campos.mesFim) : ''].filter(Boolean).join(' · ') || 'ajustado')).join('')}` : '';
    lista += d.inserir.length ? `<div class="sub-t">Entra</div>${d.inserir.map(g => kv(nome(g), brl(g.valor))).join('')}` : '';
    lista += d.remover.length ? `<div class="sub-t">Sai</div>${d.remover.map(i => kv(nome(i), brl(i.valor))).join('')}` : '';
    lista += d.manter.length ? `<div class="sub-t">Fica (já tem pagamento)</div>${d.manter.map(i => kv(nome(i), brl(i.valor))).join('')}` : '';
  }
  const R = ORC.resumo(orc, desde);
  abrirModal(`<h2>Usar o orçamento a partir de ${mc}</h2>
    <div class="kv"><span>Sobra PF no mês</span><b>${brl(R.PF.folga)}</b></div>
    <div class="kv"><span>PJ precisa entrar</span><b>${brl(R.PJ.precisa)}</b></div>
    <div class="sub">${temPlano ? (lista || '<div class="ok-linha">✓ Nada muda no plano de ' + mc + '.</div>') : `<div class="muted sm">O plano de ${mc} será criado pelo orçamento.</div>`}</div>
    <p class="muted">Pagamentos já registrados continuam ligados. Itens que você criou só para este mês não mudam. Meses fechados não mudam.</p>
    ${rodape(`acAtivarOrcamento('${desde}')`, `Usar a partir de ${mc}`)}`);
}
function acAtivarOrcamento(desde) {
  const { orc, mapa } = orcAtual();
  executar(() => AC.ativarOrcamento(desde, Object.assign({}, orc, { mapaModelo: mapa })).then(r => { UI._orcRasc = null; return r; }), 'Orçamento em uso');
}

// Item do plano que vem do orçamento: muda no Orçamento (senão a mudança se perde)
function formItemOrc(i, chave) {
  const [tipo, ref] = chave.split(':');
  const cx = i.caixinhaId ? stConta(i.caixinhaId) : null;
  const linha = (tipo === 'l' || tipo === 'p') && ORC.linha(ST.cfg.orcamento, ref);
  abrirModal(`<h2>${esc(FX.nomeItem(i))}</h2>
    <div class="kv"><span>${TIPO_LABEL[i.tipo] || ''}</span><b>${brl(i.valor)}</b></div>
    <div class="kv sm"><span>Dia</span><b>${i.dia}</b></div>
    ${cx ? `<div class="kv sm"><span>Caixinha</span><b>${esc(cx.nome)}</b></div>` : ''}
    <div class="nota">Vem do orçamento${info(tipo === 'g' ? 'É a soma das linhas desta caixinha no orçamento. Para mudar, mude as linhas.' : 'Para mudar: no Orçamento, de vez ou só neste mês.')}</div>
    ${linha ? `<button class="btn" onclick="fecharModal();formLinha('${ref}')">Mudar no orçamento</button>`
      : `<button class="btn" onclick="fecharModal();UI.aberto['orc-${tipo === 'g' ? ref : ''}']=true;go('orcamento')">Ver no orçamento</button>`}
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>`);
}
