// ════════════════════════════════════════════════════════════
// fluxo/scripts/telas.js — telas
//
// O Plano do mês reúne a distribuição, a projeção e a conferência de saldo.
// Um número principal por tela; no máximo uma caixa de atenção.
// Cor só com função: verde = feito/dentro · âmbar = pendente/perto do limite ·
// vermelho = passou do orçamento/exige ação · neutro = previsto/histórico.
// ════════════════════════════════════════════════════════════

const TELAS = { inicio: telaInicio, plano: telaPlano, caixinhas: telaCaixinhas, movs: telaMovs, conciliar: telaConciliar,
  mais: telaMais, dividas: telaDividas, analises: telaAnalises, ajustes: telaAjustes, calendario: telaCalendario, orcamento: telaOrcamento, distribuir: telaDistribuir,
  gastos: telaGastos, reservas: telaReservas, previsao: telaPrevisao, revisao: telaRevisao };

function render() {
  UI.tab = TAB_ALIAS[UI.tab] || UI.tab;
  if (!TELAS[UI.tab]) UI.tab = 'plano';
  UI._pn = {};
  fecharBalao();
  document.body.dataset.tab = UI.tab;
  document.body.classList.toggle('revisando', !!(UI.tab === 'conciliar' && UI.extrato));
  renderNav();
  document.getElementById('mes-label').innerHTML = UI.tab === 'plano' && UI.modelo ? 'Modelo'
    : `<span class="ml-longo">${nomeMes(UI.mes)}</span><span class="ml-curto">${MESES_C[Number(UI.mes.slice(5, 7)) - 1]} ${UI.mes.slice(0, 4)}</span>`;
  const el = document.getElementById('view');
  let html = avisosGerais();
  if (ST.migracaoOk !== false && ST.carregado && !ST.contas.length) html += telaSetup();
  else if (ST.migracaoOk !== false) html += TELAS[UI.tab]();
  el.innerHTML = html;
}

function avisosGerais() {
  let h = '';
  if (ST.migracaoOk === false) h += `<div class="aviso erro"><b>Falta criar as tabelas do fluxo no Supabase.</b>
    Abra o Supabase › SQL Editor e rode o arquivo <code>sql/fluxo-financeiro.sql</code> do projeto. Ele só adiciona tabelas — nada existente é alterado. Depois toque em atualizar.</div>`;
  if (ST.erroCarga) h += `<div class="aviso">Alguns dados não carregaram: ${esc(ST.erroCarga)}. Mostrando o que está salvo neste aparelho.</div>`;
  return h;
}
const pfTravada = () => UI.ent === 'PF' && !ST.pfLiberado;
const titulo = (t, sub) => `<div class="tela-t"><h2>${t}${info(sub)}</h2></div>`;

// ── SETUP ────────────────────────────────────────────────
function telaSetup() {
  const M = FX_MODELO;
  const n = e => M.contas.filter(c => c.entidade === e).length;
  return `<div class="card">
    <h2>Configurar a estrutura inicial${info('Vou criar a estrutura a partir da planilha da consultoria. Você pode editar tudo depois.')}</h2>
    <ul class="lista-setup">
      <li><b>${n('PF')}</b> contas e caixinhas PF (Inter PF, Semanada, Despesas fixas, Faxineira, Sazonais, Dívidas, cartão de apoio, Nubank/Itaú em desativação)</li>
      <li><b>${n('PJ')}</b> contas e caixinhas PJ (Inter PJ, Semanada, Assinaturas no cartão, Cursos e investimentos, Reposição, MEI, cartão, espécie)</li>
      <li><b>${M.itens.length}</b> itens no modelo de planejamento (pró-labore 01 e 15, semanadas, aportes e a composição das despesas fixas)</li>
      <li><b>${M.dividas.length}</b> dívidas da Tabulação, para você confirmar os saldos</li>
    </ul>
    <p><b>Nenhum saldo é criado.</b>${info('Depois você informa o saldo real de cada conta em Conferir com o banco.')}</p>
    <label class="fl">Primeiro mês do fluxo</label>
    <input class="fi" type="month" id="setup-mes" value="${UI.mes}">
    <label class="chk"><input type="checkbox" id="setup-zeradas" checked> Caixinhas começam zeradas${info('Se alguma já tiver dinheiro, desmarque e informe o saldo depois.')}</label>
    <button class="btn" onclick="acSetup()">Criar estrutura</button>
  </div>`;
}

function cartaoPFBloqueado() {
  return `<div class="card pf-lock">
    <div><b>PF protegida</b>${info('Entre com o seu usuário pessoal para ver a PF.')}</div>
    <button class="btn sec" onclick="abrirLoginPF()">Entrar</button></div>`;
}

// ══ HOJE ═════════════════════════════════════════════════
// Nível 1: livre até o próximo recebimento. Nível 2: a barra dos cinco
// dinheiros (reservado · comprometido · semanada · livre; na conta =
// comprometido + semanada + livre). No máximo UMA caixa de atenção. O resto
// em linhas que abrem (no computador, abertas). Números: FX.dinheiros e
// FX.distribuicao (painel do mês).
const telaGrande = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(min-width: 960px)').matches;
function abertoPadrao(k) { return UI.aberto[k] != null ? !!UI.aberto[k] : telaGrande(); }
function linhaHoje(o) {
  const k = o.k;
  const topo = `<span class="hj-n"><b>${o.titulo}</b>${o.sub ? `<small>${o.sub}</small>` : ''}</span><span class="hj-v ${o.cor || ''}">${o.valor}</span>`;
  // sem corpo: linha simples, não abre
  if (o.corpo == null) return `<div class="hj hj-li ${o.cls || ''}" ${o.id ? `id="${o.id}"` : ''}>${topo}</div>`;
  return `<details class="hj ${o.cls || ''}" ${o.id ? `id="${o.id}"` : ''} ${abertoPadrao(k) ? 'open' : ''} ontoggle="UI.aberto['${k}']=this.open">
    <summary>${topo}</summary>
    <div class="hj-d">${o.corpo}</div></details>`;
}

function telaInicio() {
  if (pfTravada()) return cartaoPFBloqueado() + linkOutraEnt();
  const P = painel();
  let h = '';
  if (!stPlano(UI.mes)) h += `<div class="aviso">Sem plano em ${nomeMes(UI.mes)}. <button class="lnk" onclick="go('plano')">Criar</button></div>`;
  if (!P.quadro.atual) return h + hojeOutroMes(P);
  const sem = linhaSemanada(P);
  return h + `<div class="cols">
    <div>${cartaoLivre(P)}${caixaAtencao(P)}${cartaoRevisao()}${sem ? `<section class="card hj-lista">${sem}</section>` : ''}</div>
    <div>${cartaoAte(P)}${linkOutraEnt()}</div>
  </div>`;
}

// Mês que não é o atual: só o planejado (Hoje é sempre o mês de hoje)
function hojeOutroMes(P) {
  const atual = FX.mesDe(stHoje());
  return `<div class="aviso">Hoje mostra ${nomeMes(atual)}. <button class="lnk" onclick="UI.mes='${atual}';render()">Voltar para hoje</button></div>
    ${cartaoPlanejado(P.quadro)}
    <button class="btn sec" onclick="go('distribuir')">Distribuir ${nomeMes(UI.mes).split(' ')[0].toLowerCase()}</button>${linkOutraEnt()}`;
}

function conferenciaConta(conta, ctx) {
  const ult = ST.conciliacoes.filter(x => x.contaId === conta.id && x.data <= ctx.hoje)
    .sort((a, b) => b.data.localeCompare(a.data) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
  const saldoNaData = ult ? FX.saldoConta(conta, ctx.movs, ult.data, ctx.cfg).saldo : null;
  const dif = ult ? FX.r2(ult.saldoBanco - saldoNaData) : 0;
  return { ult, dif, saldoNaData };
}

// Conferido com o banco? (Hoje)
function tagConferido(Q) {
  const pc = Q.principal;
  if (!pc) return '';
  const { ult, dif } = conferenciaConta(pc, stCtx(UI.mes));
  const quando = ult?.data || Q.conferidoEm;
  return Q.conferido
    ? `<button class="tag-btn ${Math.abs(dif) > 0.004 ? 'alerta' : ''}" onclick="formConciliar('${pc.id}')">${Math.abs(dif) > 0.004 ? `diferença ${brl(dif)}` : `conferido ${quando === stHoje() ? 'hoje' : dm(quando)}`}</button>`
    : `<button class="tag-btn alerta" onclick="formConciliar('${pc.id}')">conferir com o banco</button>`;
}

// Nível 1 + os cinco dinheiros
function cartaoLivre(P) {
  const D = P.dinheiros, Q = P.quadro, pf = P.entidade === 'PF';
  const ate = D.ate ? dm(D.ate) : dm(FX.ultimoDia(UI.mes));
  const prox = P.proxEntrada;
  const iLivre = D.ate
    ? `Pode usar sem faltar para nada do mês.\nAs contas até ${ate} saem do que está na conta; as de depois, do ${prox ? FX.nomeItem(prox.item || { descricao: prox.titulo }) : 'próximo recebimento'}.`
    : 'Pode usar sem faltar para nada até o fim do mês, contando o que ainda vai entrar.';
  const passou = ((P.semanadas && P.semanadas.linhas) || []).filter(l => l.passada && l.acima > FX.EPS);
  const tot = D.tudo > FX.EPS ? D.tudo : 0;
  const pc = v => tot ? (Math.max(0, v) / tot * 100).toFixed(2) : 0;
  const seg = (cls, rot, v, txt, ok, extra) => `<span><i class="dot ${cls}"></i>${rot}${info(txt)}<b class="${ok && v > 0.01 ? 't-ok' : ''}">${brl(v)}</b>${extra || ''}</span>`;
  const neg = Q.caixinhasNegativas || [];
  const negTxt = neg.length ? `<button class="lnk xs t-erro cd-neg" onclick="${neg.length === 1 ? `abrirCaixinha('${neg[0].id}')` : "go('reservas')"}">${neg.length === 1 ? `${esc(neg[0].nome || 'caixinha')} negativa` : `${neg.length} caixinhas negativas`} ›</button>` : '';
  const quem = D.ate ? `até ${ate}` : 'até o fim do mês';
  return `<section class="card hero hj-livre">
    <div class="row"><span class="eyebrow">Livre ${quem}${info(iLivre)}</span>${tagConferido(Q)}</div>
    <div class="hero-v ${D.livre > 0.01 ? 't-ok' : ''}">${brl(D.livre)}</div>
    <div class="hero-s">na conta ${brl(D.naConta)}${passou.length ? ` · ${passou.map(l => `S${l.semana.n} passou ${brlc(l.acima)}`).join(' · ')} · já descontado` : ''}</div>
    ${tot ? `<div class="cd-bar" role="img" aria-label="Reservado, comprometido, semanada e livre">
      <i class="cd-res" style="width:${pc(D.reservado)}%"></i><i class="cd-comp" style="width:${pc(D.comprometido)}%"></i><i class="cd-sem" style="width:${pc(D.semanada)}%"></i><i class="cd-livre" style="width:${pc(D.livre)}%"></i></div>` : ''}
    <div class="cd-leg">
      ${seg('d-res', 'Reservado', Math.max(0, D.reservado), 'Nas caixinhas, fora da conta. Não entra no livre.' + (neg.length ? '\nCaixinha negativa: gasto maior do que o que foi guardado nela.' : ''), false, negTxt)}
      ${seg('comp', 'Comprometido', D.comprometido, `Contas e reservas que saem da conta ${quem}${pf ? '' : ', incluindo o pró-labore'}.` + (D.depois > 0.01 ? `\nInclui ${brl(D.depois)} para depois de ${ate}: o próximo recebimento não cobre tudo o que sai dele.` : ''))}
      ${seg('d-sem', 'Semanada', D.semanada, `O que ainda dá para gastar nas semanas ${quem}.`)}
      ${seg('livre', 'Livre', D.livre, 'O que sobra depois disso tudo. Usar não atrapalha nada.', true)}
    </div>
  </section>`;
}

// No máximo UMA caixa colorida, só quando pede decisão (a mais urgente)
function caixaAtencao(P) {
  const Q = P.quadro, D = P.dinheiros, w = P.semana, pf = P.entidade === 'PF', hoje = stHoje();
  const box = (nivel, tit, valor, sub, botao) => `<section class="card atc atc-${nivel}">
    <div class="atc-t"><b>${tit}</b>${valor ? `<b class="atc-v">${valor}</b>` : ''}</div>
    ${sub ? `<div class="atc-s">${sub}</div>` : ''}${botao ? `<button class="btn mini" onclick="${botao[0]}">${botao[1]}</button>` : ''}</section>`;
  if (Q.falta) return box('erro', 'Vai faltar dinheiro', brl(Q.falta.valor), `a partir de ${Q.falta.data === hoje ? 'hoje' : dm(Q.falta.data)}`, ["go('plano')", 'Ver no Plano']);
  if (w && w.atual && w.estourou) return box('erro', 'Semanada passou do orçamento', '+' + brl(w.acima),
    `semana ${w.semana.n} · gasto ${brl(w.gasto)} de ${brl(w.orcamento)}`, [`abrirCaixinha('${P.semanadas.caixinha.id}')`, 'Ver semanas']);
  const venc = (D.pagar || []).filter(e => e.venc && e.venc < hoje && e.valor > FX.EPS);
  if (venc.length) return box('erro', venc.length === 1 ? `${esc(venc[0].titulo)} venceu` : `${venc.length} contas vencidas`, brl(venc.reduce((t, e) => t + e.valor, 0)),
    `desde ${dm(venc.map(e => e.venc).sort()[0])}`, venc.length === 1 && venc[0].item ? [`formExecutar('${venc[0].item.id}')`, 'Pagar'] : null);
  const cx = P.acoes.find(a => a.tipo === 'caixinha');
  if (cx) return box('erro', `${esc(cx.caixinha.nome)} passou do orçamento`, '+' + brl(cx.valor),
    cx.metas.anual ? `usado no ano ${brl(cx.metas.anual.usado)} de ${brl(cx.metas.anual.metaAnual)}` : `usado ${brl(cx.metas.usado)}`, [`abrirCaixinha('${cx.caixinha.id}')`, 'Ver']);
  if (pf && Q.proSemDinheiro > FX.EPS) {
    const b = P.distribuicao.proximo;
    return box('alerta', `${b ? esc(b.titulo) : 'Pró-labore'} pode vir menor`, '−' + brl(Q.proSemDinheiro),
      'a PJ não tem esse valor nem com os clientes agendados no mês', rvPendente() ? ["go('revisao')", 'Ver ajustes'] : ["go('previsao')", 'Ver previsão']);
  }
  const cli = !pf && P.acoes.find(a => a.tipo === 'clientes');
  if (cli) return box('alerta', `${cli.qtd} recebimento${cli.qtd > 1 ? 's' : ''} sem confirmar`, brl(cli.valor), `a data passou · desde ${dm(cli.data)}`, ["go('conciliar')", 'Conferir']);
  return '';
}

// a revisão da semana tem ajustes esperando decisão?
const rvPendente = () => { const r = ST.pfLiberado && (ST.revisoes || [])[0]; return !!(r && r.ativo && !r.decidida && (r.sugestoes || []).length); };

// Semanada da semana em foco
function linhaSemanada(P) {
  const w = P.semana, cx = P.semanadas && P.semanadas.caixinha;
  if (!w || !cx) return '';
  const passou = w.acima > FX.EPS;
  const nivel = passou ? 'erro' : (w.orcamento > 0 && w.gasto >= w.orcamento * 0.85 ? 'alerta' : 'ok');
  const dias = w.atual ? FX.difDias(w.semana.fim, stHoje()) + 1 : 0;
  const porDia = w.atual && w.podeGastar > FX.EPS && dias > 0 ? w.podeGastar / dias : 0;
  return linhaHoje({ k: 'hj-sem', cls: 'hj-sem', titulo: w.atual ? 'Semanada da semana' : `Semanada · semana ${w.semana.n}`,
    sub: `S${w.semana.n} · ${w.semana.label.replace(' a ', '–')} · gasto ${brlc(w.gasto)}`,
    valor: passou ? `${brlc(w.acima)} acima` : brlc(w.podeGastar), cor: 't-' + nivel,
    corpo: `${barra(w.gasto, w.orcamento, nivel)}
      <div class="kv"><span>Orçamento da semana</span><b>${brl(w.orcamento)}</b></div>
      ${porDia ? `<div class="kv"><span>Pode gastar por dia</span><b>${brl(porDia)}</b></div>` : ''}
      <div class="acoes2"><button class="btn sec" onclick="formGasto('${UI.ent}','${cx.id}')">+ Gasto</button>
        <button class="btn sec" onclick="abrirCaixinha('${cx.id}')">Ver semanas</button></div>` });
}

// Até o próximo recebimento: a pagar · a guardar · o recebimento · conferir
function cartaoAte(P) {
  const D = P.dinheiros, pf = P.entidade === 'PF', hoje = stHoje();
  const quem = D.ate ? `até ${dm(D.ate)}` : 'no mês';
  const prox = arr => { const v = arr.filter(e => e.venc && e.venc < hoje); return v.length ? `<span class="t-erro">venceu ${dm(v.map(e => e.venc).sort()[0])}</span>` : arr.length ? dm(arr[0].data === hoje ? hoje : arr[0].data) : ''; };
  const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
  let h = linhaHoje({ k: 'hj-pagar', titulo: `A pagar ${quem}`, valor: brlc(D.totalPagar),
    sub: D.pagar.length ? `${plural(D.pagar.length, 'conta', 'contas')} · ${prox(D.pagar)}` : 'nada',
    corpo: D.pagar.length ? D.pagar.map(linhaEvento).join('') : `<div class="ok-linha">✓ Nada a pagar ${quem}.</div>` });
  // a guardar: se não tem nada antes do recebimento, mostra a próxima depois dele
  const depois = !D.guardar.length && D.ate ? (P.quadro.eventos || []).find(e => e.lado === 'sai' && e.tipo === 'aporte' && e.data >= D.ate) : null;
  const jaPode = D.guardar.filter(e => e.item && e.data <= hoje);
  const lote = jaPode.length > 1 ? `<button class="btn sec lote" onclick="acComoPlanejado(${esc(JSON.stringify(jaPode.map(e => e.item.id)))})">Fiz as ${jaPode.length} reservas como planejado · ${brlc(jaPode.reduce((t, e) => t + e.valor, 0))}</button>` : '';
  h += linhaHoje({ k: 'hj-guardar', titulo: `A guardar ${quem}`, valor: brlc(D.totalGuardar), cor: D.totalGuardar > 0.01 ? '' : 'muted',
    sub: D.guardar.length ? `${plural(D.guardar.length, 'reserva', 'reservas')} · ${prox(D.guardar)}` : depois ? `${esc(depois.titulo)} no dia ${dm(depois.data)}` : 'nada',
    corpo: D.guardar.length ? D.guardar.map(linhaEvento).join('') + lote : `<div class="ok-linha">✓ Nada a guardar ${quem}.</div>` });
  h += pf ? linhaRecebimento(P) : linhaProlabore(P) + linhaClientes(P);
  h += linhaConferir(P);
  return `<section class="card hj-lista">${h}</section>`;
}

// PF: o próximo recebimento e para onde ele vai
function linhaRecebimento(P) {
  const b = P.distribuicao.proximo;
  if (!b) return '';
  const rc = b.recebimento, neg = b.folga < -FX.EPS;
  const sub = [b.podeVir != null ? `<span class="t-alerta">${b.podeVir > 0.01 ? `pode vir ${brlc(b.podeVir)} de ${brlc(b.previsto)}` : 'a PJ ainda não tem'}</span>` : `destino ${brlc(b.distribuido + b.pendente)}`,
    neg ? `<span class="t-erro">falta ${brlc(-b.folga)}</span>` : `folga ${brlc(b.folga)}`].join(' · ');
  return linhaHoje({ k: 'hj-rec', titulo: `${esc(b.titulo)} · ${dm(b.data)}`, sub, valor: brlc(b.estado === 'parcial' ? b.falta : b.previsto),
    corpo: `${b.estado === 'parcial' ? `<div class="kv"><span>Já recebido</span><b>${brl(b.recebido)}</b></div>` : ''}
      ${b.podeVir != null ? `<div class="kv"><span>Pode vir${info('A PJ não tem o pró-labore inteiro nem com os clientes agendados no mês.')}</span><b class="t-alerta">${brl(b.podeVir)}</b></div>
        <button class="lnk sm" onclick="go('previsao')">Previsão da PJ ›</button>` : ''}
      ${b.destinos.map(d => `<div class="kv"><span>${esc(d.titulo)}</span><b>${brl(d.distribuido + d.pendente)}</b></div>`).join('')}
      <div class="kv tot"><span>${neg ? 'Falta' : 'Folga'}</span><b class="${neg ? 't-erro' : 't-ok'}">${brl(Math.abs(b.folga))}</b></div>
      <div class="acoes2">${rc && b.falta > FX.EPS ? `<button class="btn sec" onclick="formExecutar('${rc.id}')">Recebi</button>` : ''}
        <button class="btn sec" onclick="go('distribuir')">Distribuir</button></div>` });
}

// PJ: o pró-labore (ponte PJ → PF)
function linhaProlabore(P) {
  const p = P.quadro.ponte;
  if (!p || p.previsto <= 0.01) return '';
  const completo = p.falta <= 0.01, i = p.proximo;
  const sub = completo ? '✓ completo' : [i ? `${esc(FX.nomeItem(i).replace(/^Pró-labore\s*[—-]\s*/, ''))} · ${dm(i._data)}` : '',
    p.naContaPJ != null ? `hoje dá ${brlc(p.podeHoje)}` : ''].filter(Boolean).join(' · ');
  return linhaHoje({ k: 'hj-pro', titulo: 'Pró-labore para o pessoal', sub,
    valor: completo ? brlc(p.transferido) : `falta ${brlc(p.falta)}`, cor: completo ? 't-ok' : '',
    corpo: `<div class="kv"><span>Transferido</span><b>${brl(p.transferido)} de ${brl(p.previsto)}</b></div>
      ${(p.encerradas || []).filter(x => x._faltou > 0.01).map(x => `<div class="kv"><span>${esc(FX.nomeItem(x))} · encerrada</span><b class="t-alerta">faltou ${brl(x._faltou)}</b></div>`).join('')}
      ${p.naContaPJ != null && !completo ? `<div class="kv"><span>Dá para transferir hoje${info('O que está na conta PJ hoje, depois das contas da PJ que vencem antes (ordem do plano).')}</span><b>${brl(p.podeHoje)}</b></div>
        <div class="kv"><span>Com os clientes previstos${info('Na PJ hoje: ' + brl(p.naContaPJ) + '\nClientes previstos no mês: ' + brl(p.aReceberPJ))}</span><b>${brl(p.podeNoMes)}</b></div>
        ${p.semDinheiro > 0.01 ? `<div class="kv"><span>Sem dinheiro na PJ</span><b class="t-erro">${brl(p.semDinheiro)}</b></div>
          <button class="lnk sm" onclick="go('previsao')">Previsão da PJ ›</button>` : ''}` : ''}
      ${!completo && i ? `<div class="acoes2"><button class="btn sec" onclick="formExecutar('${i.id}')">Transferir para o pessoal</button></div>` : ''}` });
}

// PJ: clientes que ainda vão pagar no mês
function linhaClientes(P) {
  const ev = (P.quadro.eventos || []).filter(e => e.lado === 'entra' && e.tipo === 'cliente');
  if (!ev.length) return '';
  const venc = ev.filter(e => e.venc && e.venc < stHoje());
  return linhaHoje({ k: 'hj-cli', titulo: 'A receber de clientes', valor: brlc(ev.reduce((t, e) => t + e.valor, 0)), cor: 'q-in',
    sub: `${ev.length} recebimento${ev.length > 1 ? 's' : ''}${venc.length ? ` · <span class="t-alerta">${venc.length} com a data passada</span>` : ''}`,
    corpo: ev.map(linhaEvento).join('') });
}

// Conferir e organizar (saldos sem conferir, saídas sem categoria)
function linhaConferir(P) {
  const ac = P.acoes.filter(a => a.grupo === 'conferir');
  if (!ac.length) return '';
  return linhaHoje({ k: 'hj-conf', titulo: 'Conferir e organizar', valor: String(ac.reduce((t, a) => t + (a.qtd || 1), 0)), cor: 'muted',
    sub: ac.map(a => a.tipo === 'conferir' ? 'saldos' : 'categorias').join(' · '), corpo: ac.map(linhaAcao).join('') });
}

function linhaAcao(a) {
  if (a.tipo === 'item') {
    const i = a.item, cx = i.caixinhaId ? stConta(i.caixinhaId) : null;
    const pf = UI.ent === 'PF';
    const verbo = { aporte: 'Guardar', pagamento: 'Pagar', prolabore: pf ? 'Recebi' : 'Transferir', receita: 'Recebi' }[i.tipo];
    const sub = i.tipo === 'aporte' ? `guardar em ${cx ? cx.nome : 'caixinha'}`
      : i.tipo === 'pagamento' ? (cx ? `pagar com a reserva de ${cx.nome}` : 'pagar direto da conta')
      : i.tipo === 'prolabore' ? (pf ? 'receber da empresa' : 'transferir para a sua conta pessoal') : 'receber';
    return linhaA({ nivel: a.nivel, data: dm(i._data), titulo: FX.nomeItem(i), valor: a.valor,
      sub: sub + (i._realizado > 0 ? ` · ${brl(i._realizado)} já feito` : ''), botao: verbo, acao: `formExecutar('${i.id}')`, abrir: `formItem('${i.id}')` });
  }
  if (a.tipo === 'semanada') return linhaA({ nivel: 'erro', titulo: `Semanada — semana ${a.semana.semana.n}`, valor: a.valor, valorTxt: '+' + brl(a.valor),
    sub: `gasto ${brl(a.semana.gasto)} de ${brl(a.semana.orcamento)}`, botao: 'Ver', acao: `abrirCaixinha('${painel().semanadas.caixinha.id}')` });
  if (a.tipo === 'caixinha') return linhaA({ nivel: 'erro', titulo: a.caixinha.nome, valor: a.valor, valorTxt: '+' + brl(a.valor),
    sub: a.metas.anual ? `usado no ano ${brl(a.metas.anual.usado)} · meta do ano ${brl(a.metas.anual.metaAnual)}`
      : `usado ${brl(a.metas.usado)} · planejado ${brl(Math.max(a.metas.meta, a.metas.usoPrevisto))}`, botao: 'Ver', acao: `abrirCaixinha('${a.caixinha.id}')` });
  if (a.tipo === 'clientes') return linhaA({ nivel: 'alerta', data: dm(a.data), titulo: `${a.qtd} recebimento${a.qtd > 1 ? 's' : ''} de cliente sem confirmar`,
    valor: a.valor, sub: 'a data passou e ainda está como previsto', botao: 'Conferir', acao: `go('conciliar')` });
  if (a.tipo === 'conferir') return linhaA({ nivel: 'neutro', titulo: `${a.qtd} conta${a.qtd > 1 ? 's' : ''} sem saldo conferido`,
    sub: a.contas.slice(0, 3).map(c => c.nome).join(', ') + (a.qtd > 3 ? '…' : ''), botao: 'Conferir', acao: `go('conciliar')` });
  if (a.tipo === 'classificar') return linhaA({ nivel: 'neutro', titulo: `${a.qtd} saída${a.qtd > 1 ? 's' : ''} sem categoria`, valor: a.valor,
    sub: 'escolha a categoria', botao: 'Organizar', acao: `go('conciliar')` });
  return '';
}
function linhaA(o) {
  return `<div class="ac nv-${o.nivel}">
    <div class="ac-d">${o.data || ''}</div>
    <div class="ac-m" ${o.abrir ? `onclick="${o.abrir}"` : ''}><div class="ac-t">${esc(o.titulo)}</div><div class="ac-s">${esc(o.sub || '')}</div></div>
    <div class="ac-r">${o.valor ? `<b>${o.valorTxt || brl(o.valor)}</b>` : ''}<button class="btn mini ${o.nivel === 'neutro' ? 'sec' : ''}" onclick="${o.acao}">${o.botao}</button></div>
  </div>`;
}

// ══ DISTRIBUIR ═══════════════════════════════════════════
// Nível 1: folga do mês. Cada recebimento numa barra só: distribuído
// (grafite) · pendente (âmbar) · folga (verde); tracejada enquanto o
// dinheiro não chegou. Os destinos ficam recolhidos (abertos no computador).
function telaDistribuir() {
  const pf = UI.ent === 'PF';
  let h = titulo('Recebimentos', pf ? 'Pró-labore e outros recebimentos, com os destinos previstos para cada entrada.'
    : 'Entradas de clientes registradas ou previstas no Financeiro, com os destinos do orçamento da empresa.');
  if (pfTravada()) return h + cartaoPFBloqueado();
  if (!stPlano(UI.mes)) return h + `<div class="aviso">Sem plano em ${nomeMes(UI.mes)}. <button class="lnk" onclick="go('plano')">Criar</button></div>`;
  const T = FX.distribuicao(UI.ent, contextoDoPlano(UI.mes));
  if (!T.blocos.length) return h + `<div class="card">${vazio('Sem recebimentos no plano de ' + nomeMes(UI.mes) + '.')}</div>`;
  const esq = T.blocos.length > 1 ? T.blocos.slice(0, 1) : [], dir = T.blocos.slice(esq.length);
  const links = `<div class="dist-links"><button class="lnk" onclick="go('plano')">O que fazer com o saldo de hoje ›</button><button class="lnk" onclick="go('calendario')">Calendário ›</button><button class="lnk" onclick="go('previsao')">Previsão da PJ ›</button></div>`;
  return h + `<div class="cols">
    <div>${cartaoFolga(T, pf)}${esq.map((b, k) => cartaoRecebimento(b, k, pf)).join('')}</div>
    <div>${dir.map((b, k) => cartaoRecebimento(b, k + esq.length, pf)).join('')}${links}</div>
  </div>`;
}

function cartaoFolga(T, pf) {
  const neg = T.folga < -FX.EPS;
  const iF = pf ? `O que sobra dos recebimentos do mês depois dos destinos, já descontado o que passou do planejado.\nPlanejada: a folga do orçamento.\nReferência: ${Math.round(T.refPct * 100)}% da renda, só para comparar.`
    : 'O que sobra dos clientes do mês (recebido + agendado) depois de tudo o que sai da PJ.\nPlanejada: com os destinos do plano.';
  const w = v => T.ref > 0 ? Math.max(0, Math.min(100, v / T.ref * 100)).toFixed(1) : 0;
  return `<section class="card hero">
    <div class="eyebrow">${neg ? 'Falta no mês' : 'Folga do mês'}${info(iF)}</div>
    <div class="hero-v ${neg ? 'neg' : ''}">${brl(Math.abs(T.folga))}</div>
    ${pf && T.ref > 0 ? `<div class="fg-bar" role="img" aria-label="Folga do mês × referência"><i style="width:${w(T.folga)}%"></i><em style="left:${w(T.folgaPlanejada)}%"></em></div>` : ''}
    <div class="hero-s">planejada ${brl(T.folgaPlanejada)}${pf && T.ref > 0 ? ` · referência ${Math.round(T.refPct * 100)}%: ${brl(T.ref)}` : ''}</div>
    ${T.acima > FX.EPS ? `<div class="hero-s">${brl(T.acima)} acima do planejado · já descontado</div>` : ''}
  </section>`;
}

const PILL_REC = {
  recebido: b => `<span class="pill ok">✓ recebido ${brlc(b.recebido)}</span>`,
  parcial: b => `<span class="pill alerta">${brlc(b.recebido)} de ${brlc(b.previsto)}</span>`,
  previsto: b => `<span class="pill">previsto ${brlc(b.previsto)}</span>`,
  atrasado: b => `<span class="pill alerta">atrasado · ${brlc(b.previsto)}</span>`,
  encerrado: b => `<span class="pill alerta">encerrada · faltou ${brlc(b.faltou)}</span>`,
};
function cartaoRecebimento(b, k, pf) {
  const naoChegou = ['previsto', 'atrasado'].includes(b.estado), neg = b.folga < -FX.EPS;
  const total = Math.max(b.base, b.distribuido + b.pendente, 0.01);
  const pc = v => (Math.max(0, v) / total * 100).toFixed(2);
  const folgaTxt = `<span>${neg ? 'Falta' : 'Folga'} <b class="${neg ? 't-erro' : 't-ok'}">${brlc(Math.abs(b.folga))}</b></span>`;
  const p3 = naoChegou
    ? `<span>A receber <b>${brlc(b.falta)}</b></span><span>Destino <b>${brlc(b.distribuido + b.pendente)}</b></span>${folgaTxt}`
    : `<span>Distribuído <b>${brlc(b.distribuido)}</b></span><span>Pendente <b>${brlc(b.pendente)}</b></span>${folgaTxt}`;
  const tit = pf ? `${esc(b.titulo)} · ${dm(b.data)}` : `Clientes · ${nomeMes(UI.mes).split(' ')[0].toLowerCase()}`;
  const pill = pf ? PILL_REC[b.estado](b) : `<span class="pill ${b.agendado > FX.EPS ? '' : 'ok'}">recebido ${brlc(b.recebido)}</span>`;
  const kd = 'dst-' + k;
  return `<section class="card dist">
    <div class="row"><h3>${tit}</h3>${pill}</div>
    <div class="rc-bar ${naoChegou ? 'tracejada' : ''}" role="img" aria-label="Distribuído, pendente e folga">
      <i class="rc-dist" style="width:${pc(b.distribuido)}%"></i><i class="rc-pend" style="width:${pc(b.pendente)}%"></i><i class="rc-folga" style="width:${pc(b.folga)}%"></i></div>
    <div class="rc-3">${p3}</div>
    ${!pf && b.agendado > FX.EPS ? `<div class="hero-s">agendado ${brl(b.agendado)}${b.vencido > FX.EPS ? ` · <span class="t-alerta">${brl(b.vencido)} com a data passada</span>` : ''}</div>` : ''}
    ${b.podeVir != null ? `<div class="t-alerta sm rc-pv">${b.podeVir > 0.01 ? `pode vir ${brl(b.podeVir)} de ${brl(b.previsto)} · ` : ''}faltam ${brl(b.previsto - b.podeVir)} na PJ${info('A PJ não tem o pró-labore inteiro nem com os clientes agendados no mês.')}
        <button class="lnk xs" onclick="go('previsao')">previsão ›</button></div>` : ''}
    <details class="dest" ${abertoPadrao(kd) ? 'open' : ''} ontoggle="UI.aberto['${kd}']=this.open">
      <summary>Destinos <span class="muted">${b.destinos.length}</span></summary>
      ${b.destinos.map(linhaDestino).join('') || vazio('Nada sai deste recebimento.')}
    </details>
    ${pf && b.recebimento && b.falta > FX.EPS && b.estado !== 'encerrado' ? `<button class="btn sec rc-bt" onclick="formExecutar('${b.recebimento.id}')">Recebi</button>` : ''}
  </section>`;
}

function linhaDestino(d) {
  const feito = d.pendente <= FX.EPS && d.tipo !== 'direto';
  const dd = d.data ? dm(d.data) : '';
  let sub = '', valor = brl(d.planejado), botao = '', abrir = '';
  if (d.semana) {
    sub = `gasto ${brlc(d.gasto)}${d.semana.atual ? ' · esta semana' : d.semana.passada ? '' : ' · ainda não começou'}`;
    valor = d.distribuido > FX.EPS ? `${brlc(d.distribuido)} de ${brlc(d.planejado)}` : brl(d.planejado);
    botao = `<button class="btn mini sec" onclick="abrirCaixinha('${d.caixinha.id}')">Ver</button>`;
  } else if (d.modo === 'contas') {
    sub = d.contas ? `pago ${brlc(d.pago)}${d.aPagar && d.aPagar.length ? ` · ${d.aPagar.length} a pagar` : ''}` : `usado ${brlc(d.pago || 0)}`;
    botao = `<button class="btn mini sec" onclick="abrirCaixinha('${d.caixinha.id}')">Ver</button>`;
  } else if (d.tipo === 'aporte') {
    sub = feito ? `guardado ${brlc(d.distribuido)}` : `guardar dia ${dd}${d.distribuido > FX.EPS ? ` · ${brlc(d.distribuido)} feito` : ''}`;
    if (!feito) botao = `<button class="btn mini" onclick="formExecutar('${d.item.id}')">Guardar</button>`;
  } else if (d.tipo === 'pagamento') {
    sub = feito ? `pago ${brlc(d.distribuido)}` : `pagar dia ${dd}`;
    if (!feito) botao = `<button class="btn mini" onclick="formExecutar('${d.item.id}')">Pagar</button>`;
  } else if (d.tipo === 'prolabore') {
    sub = feito ? `transferido ${brlc(d.distribuido)}` : `dia ${dd}${d.distribuido > FX.EPS ? ` · ${brlc(d.distribuido)} feito` : ''}`;
    if (!feito) botao = `<button class="btn mini" onclick="formExecutar('${d.item.id}')">Transferir</button>`;
  } else if (d.tipo === 'direto') {
    sub = `${d.movs.length} saída${d.movs.length > 1 ? 's' : ''} sem caixinha`;
    valor = brl(d.distribuido); abrir = `go('movs')`;
  } else if (d.tipo === 'previsto') {
    sub = `${d.movs.length} saída${d.movs.length > 1 ? 's' : ''} previstas`;
    valor = brl(d.pendente);
  }
  if (d.item) abrir = `formItem('${d.item.id}')`;
  const ruim = d.acima > FX.EPS && d.modo !== 'guardar' && d.tipo !== 'aporte';
  const pill = d.acima > FX.EPS && d.tipo !== 'direto' ? ` <span class="pill ${ruim || d.modo === 'semana' || d.modo === 'contas' ? 'erro' : ''}">+${brlc(d.acima)}</span>` : '';
  return `<div class="q-ev dst ${feito ? 'feito' : ''}">
    <div class="q-d">${d.semana ? 'S' + d.semana.semana.n : dd}</div>
    <div class="q-m" ${abrir ? `onclick="${abrir}"` : ''}><div class="q-t">${feito ? '<span class="t-ok">✓</span> ' : ''}${esc(d.titulo)}${pill}</div><div class="q-s">${sub}</div></div>
    <div class="q-r"><b>${valor}</b>${botao}</div>
  </div>`;
}

function linkOutraEnt() {
  const o = UI.ent === 'PF' ? 'PJ' : 'PF';
  if (o === 'PF' && !ST.pfLiberado) return '';
  const n = painel(o).acoes.filter(a => ['atencao', 'atrasado', 'hoje'].includes(a.grupo)).length;
  return `<button class="outra" onclick="setEnt('${o}')"><span>${o === 'PF' ? 'Pessoal (PF)' : 'Empresa (PJ)'}</span>
    <span class="${n ? 't-alerta' : 'muted'}">${n ? n + ' para agora' : 'nada urgente'} ›</span></button>`;
}

// ══ PLANO ════════════════════════════════════════════════
function linhaItem(i, comEnt) {
  const cx = i.caixinhaId ? stConta(i.caixinhaId) : null;
  const vivo = FX.PENDENTE(i._status);
  const sub = [comEnt ? i.entidade : '', TIPO_LABEL[i.tipo], cx ? cx.nome : (i.tipo === 'pagamento' ? 'direto da conta' : ''),
    i._realizado > 0 && vivo ? `${brl(i._realizado)} feito` : '',
    i._status === 'encerrado' ? `pago ${brl(i._realizado)} · faltou ${brl(i._faltou)}` : ''].filter(Boolean).join(' · ');
  return `<div class="it st-${i._status}">
    <div class="it-d">${dm(i._data)}<small>S${i._semana || ''}</small></div>
    <div class="it-m" onclick="formItem('${i.id}')"><div class="it-t">${esc(FX.nomeItem(i))}</div><div class="it-s">${esc(sub)}</div></div>
    <div class="it-r"><b>${brl(i.valor)}</b>${chip(i._status, i.tipo)}
    </div>
  </div>`;
}

function saldosParaPlanejar() {
  try {
    const reg = JSON.parse(localStorage.getItem('mk_fluxo_saldo_plano:' + ST.usuario) || '{}');
    return Object.fromEntries(Object.entries(reg).filter(([, v]) => v.data === stHoje() && Number.isFinite(v.valor)));
  } catch (_) { return {}; }
}

function contextoDoPlano(mes) {
  const ctx = stCtx(mes);
  if (mes === FX.mesDe(ctx.hoje)) {
    ctx.saldoPlanejamento = Object.fromEntries(Object.entries(saldosParaPlanejar()).map(([ent, reg]) => [ent, reg.valor]));
  }
  return ctx;
}

function formSaldoPlano() {
  const ent = UI.ent, anterior = saldosParaPlanejar()[ent];
  abrirModal(`<h2>Quanto tem na conta ${ent} agora?</h2>
    ${campo('Saldo que você vê no banco', inValor('sp-valor', anterior?.valor))}
    <p class="sm muted">Vale para a distribuição de hoje neste aparelho. Atualize quando o saldo mudar. Esta ação só muda o planejamento.</p>
    ${rodape(`salvarSaldoPlano('${ent}')`, 'Usar este saldo')}`);
}

function salvarSaldoPlano(ent) {
  const valor = FX.parseValor($v('sp-valor'));
  if (!Number.isFinite(valor)) return toast('Informe o saldo do banco.', true);
  try {
    const reg = saldosParaPlanejar();
    reg[ent] = { data: stHoje(), valor };
    localStorage.setItem('mk_fluxo_saldo_plano:' + ST.usuario, JSON.stringify(reg));
  } catch (_) { return toast('Não foi possível salvar neste aparelho.', true); }
  fecharModal();
  render();
}

function conferenciaPlano(Q, itens) {
  const grupos = [
    ['Pró-labore', 'prolabore'], ['Reservas e semanadas', 'aporte'],
    ['Pagamentos diretos', 'pagamento'], ['Pagamentos pelas caixinhas', 'caixinha'],
    ['Entradas do plano', 'entrada'], ['Fora da previsão', 'fora']
  ];
  const porGrupo = new Map(grupos.map(([, k]) => [k, []]));
  for (const i of itens) {
    const tipo = ['dispensado', 'reprogramado'].includes(i._status) ? 'fora'
      : i.entidade !== Q.entidade || i.tipo === 'receita' ? 'entrada'
      : FX.consomeConta(i) ? i.tipo : 'caixinha';
    porGrupo.get(tipo).push(i);
  }
  return `<aside class="plano-confere">
    ${cartaoPlanejado(Q)}
    <section class="card q-itens"><h3>Conferência do mês</h3>
      <p class="sm muted">As saídas previstas incluem o dinheiro separado nas caixinhas, mesmo que ainda não tenha sido gasto.</p>
      ${grupos.map(([nome, k]) => {
        const linhas = porGrupo.get(k);
        if (!linhas.length) return '';
        const total = FX.r2(linhas.reduce((s, i) => s + Number(i.valor), 0));
        return `<div class="confere-grupo">
          <div class="kv"><strong>${nome}</strong><b>${brl(total)}</b></div>
          ${k === 'caixinha' ? '<p class="sm muted">Os pagamentos pelas caixinhas não somam novamente nas saídas.</p>' : ''}
          ${linhas.map(i => `<div class="confere-linha">
            <span>${dm(i._data)}</span><span>${esc(FX.nomeItem(i))}</span>
            <span>${brl(i.valor)}<small>${esc(ST_LABEL[i._status] || i._status)}</small></span>
          </div>`).join('')}
        </div>`;
      }).join('')}
    </section>
  </aside>`;
}

function telaPlano() {
  if (UI.modelo) return telaModelo();
  const ent = UI.ent;
  const plano = stPlano(UI.mes);
  let h = titulo('Plano do mês');
  if (pfTravada()) return h + cartaoPFBloqueado();
  const criacao = plano ? '' : `<div class="card"><h3>${nomeMes(UI.mes)} sem plano</h3>
    <button class="btn" onclick="acCriarMes('modelo')">Criar a partir do modelo</button>
    ${ST.itens.some(i => i.mes === FX.addMes(UI.mes, -1)) ? `<button class="btn sec" onclick="acCriarMes('anterior')">Copiar de ${nomeMes(FX.addMes(UI.mes, -1))}</button>` : ''}
    <button class="lnk" onclick="UI.modelo=true;render()">Ver / editar o modelo</button></div>`;

  const ctx = contextoDoPlano(UI.mes);
  const Q = FX.quadroMes(ent, ctx);
  const todos = FX.itensDoMes(ST.itens, UI.mes, ctx.movs, ctx.hoje, ctx.cfg);
  const im = todos.filter(i => i.entidade === ent || (ent === 'PF' && i.tipo === 'prolabore'));
  const fechado = plano?.status === 'fechado';
  const avisos = FX.checarPlano(todos.filter(i => i.entidade === ent || i.tipo === 'prolabore'), ST.contas.filter(c => c.entidade === ent));
  const itens = plano ? cartaoItens(im, fechado, plano, false) : criacao;
  if (!Q.atual && !plano) return h + criacao;
  // Mesma agenda em todos os meses, sem projetar o saldo de hoje nos demais.
  if (!Q.atual) Q.destinos = FX.necessidades(ent, ctx, todos, { semSaldoCaixinha: true });
  const agora = distribuirSaldoHoje(Q, im, ctx);
  let detalhes;
  if (Q.atual) {
    const conferencias = Q.correntes.map(s => ({ ...s, ...conferenciaConta(s.conta, ctx) }));
    const temDiferenca = conferencias.some(s => Math.abs(s.dif) > 0.004);
    detalhes = `${cartaoEntradas(Q)}${cartaoFecha(Q, !!plano, temDiferenca)}
      ${cartaoConferencias(Q, conferencias, temDiferenca)}`;
  } else {
    detalhes = cartaoPonte(Q);
  }
  h += `<div class="q-grade plano-acao">
    <div class="plano-principal">
    ${Q.atual ? cartaoTenho(Q, agora) : ''}
    ${cartaoCaminho(Q, im, ctx, fechado, agora)}
    <details class="card q-detalhes plano-extra" ${UI.aberto.planoExtra ? 'open' : ''} ontoggle="UI.aberto.planoExtra=this.open">
      <summary>${Q.atual ? 'Entradas, projeção e conferência' : 'Detalhes do planejamento'}</summary>
      ${detalhes}
      <div class="dist-links"><button class="lnk" onclick="go('calendario')">Abrir calendário</button><button class="lnk" onclick="go('distribuir')">Destinos por recebimento</button></div>
    </details>
    ${itens}
    </div>
    ${conferenciaPlano(Q, im)}
  </div>`;
  if (avisos.length) h += `<div class="aviso">${avisos.map(a => esc(a.msg)).join('<br>')}</div>`;
  return h;
}

// Cores do Plano (só com função): grafite = saldo · âmbar = comprometido ·
// verde = livre / fecha · azul = vai entrar · vermelho = falta dinheiro.

// 1-2. Quanto tenho hoje e quanto disso já tem destino
function cartaoTenho(Q, agora) {
  return `<section class="card q-tenho plano-saldo">
    <h3>Saldo do banco · ${Q.entidade}</h3>
    ${Q.saldoInformado != null ? `<div class="hero-v">${brl(Q.naConta)}</div>` : ''}
    <div class="q-saldo-acao">
      <span class="sm">${Q.saldoInformado != null ? 'Saldo informado hoje' : 'Quanto tem disponível na conta agora?'}</span>
      <button class="btn sec mini" onclick="formSaldoPlano()">${Q.saldoInformado != null ? 'Atualizar saldo' : 'Informar saldo'}</button>
    </div>
    ${Q.saldoInformado != null ? `<div class="plano-numeros">
      <div><small>Direcionar agora</small><b>${brl(agora.usar)}</b></div>
      ${agora.falta > FX.EPS ? `<div class="plano-falta"><small>Ainda falta</small><b>${brl(agora.falta)}</b></div>`
        : `<div><small>Após as pendências</small><b>${brl(agora.sobra)}</b></div>`}
    </div>` : ''}
    <button class="lnk plano-gasto" onclick="formGasto(UI.ent, null, true)">+ Registrar gasto direto da conta</button>
  </section>`;
}

function cartaoConferencias(Q, conferencias, temDiferenca) {
  const contas = conferencias.map(s => {
    const { ult, dif, saldoNaData } = s;
    const estado = Math.abs(dif) > 0.004 ? `<span class="neg">Diferença de ${brl(dif, true)} em ${dm(ult.data)}</span><br>Banco ${brl(ult.saldoBanco)} · Sistema ${brl(saldoNaData)}`
      : s.conferido ? `Conferido em ${dm(ult?.data || s.conta.dataSaldoInicial)}` : 'Saldo de abertura pendente';
    return `<div class="q-banco-linha"><div><b>${esc(s.conta.nome)} · ${brl(s.saldo)}</b><small>${estado}</small></div>
      <button class="btn mini sec" onclick="formConciliar('${s.conta.id}')">Conferir saldo</button></div>`;
  }).join('');
  return `    <details class="q-banco">
      <summary>Conferir lançamentos${temDiferenca ? ' · <span class="neg">diferença pendente</span>' : ''}</summary>
      <div class="kv sm"><span>Saldo calculado pelo sistema</span><b>${brl(Q.saldoRegistrado)}</b></div>
      ${contas || `<button class="btn sec" onclick="go('ajustes')">Configurar contas</button>`}
      <button class="lnk" onclick="go('conciliar')">Importar extrato ou ver todas as contas</button>
    </details>`;
}

// 5. O mês fecha? (hoje + entra − sai = fim do mês)
function cartaoFecha(Q, temPlano, temDiferenca) {
  const dia = data => dm(data);
  return `<section class="card q-fecha">
    <h3>Até o fim do mês${info('Hoje + o que ainda vai entrar − o que ainda vai sair, pelo plano e pelo que já foi registrado.\nImportar o extrato só deixa os números mais certos.')}</h3>
    ${Q.saldoInformado == null ? '<p class="sm muted">Projeção pelo saldo calculado dos lançamentos.</p>' : ''}
    <div class="q-conta">
      <div><span>Vai entrar</span><b class="q-in">${brl(Q.entra, true)}</b></div>
      <div><span>Vai sair</span><b>${brl(-Q.sai, true)}</b></div>
      <div class="tot"><span>Fim do mês</span><b class="${Q.fimMes < 0 ? 'neg' : 't-ok'}">${brl(Q.fimMes)}</b></div>
    </div>
    ${Q.falta ? `<div class="q-st erro"><span><b>Faltam ${brl(Q.falta.valorInicial)} ${Q.falta.data === stHoje() ? 'hoje' : 'em ' + dia(Q.falta.data)}</b>${Q.falta.valor > Q.falta.valorInicial ? `<br>A falta chega a ${brl(Q.falta.valor)} ${Q.falta.dataMaxima === stHoje() ? 'hoje' : 'em ' + dia(Q.falta.dataMaxima)}` : ''}</span></div>
      <button class="lnk sm" onclick="go('revisao')">Ver ajustes do mês</button>`
      : temPlano && (Q.saldoInformado != null || (Q.conferido && !temDiferenca)) ? '<div class="q-st ok">✓ O plano fecha com as entradas previstas</div>'
      : `<div class="q-st alerta">${temPlano ? 'Confira o saldo para validar a projeção' : 'Crie o plano para avaliar o mês'}</div>`}
  </section>`;
}

// Pró-labore: ponte PJ → PF (aparece nas duas)
function cartaoPonte(Q) {
  const p = Q.ponte;
  if (!p || p.previsto <= 0.01) return '';
  const pf = Q.entidade === 'PF', completo = p.falta <= 0.01;
  const detalhe = p.naContaPJ != null && !completo;
  return `<section class="card q-ponte">
    <div class="row"><h3>Pró-labore${info(pf ? 'O que a empresa transfere para você no mês.' : 'O que vai da conta PJ para a sua conta pessoal no mês.')}</h3>
      <span class="sm ${completo ? 't-ok' : 'muted'}">${completo ? '✓ completo' : `falta ${brl(p.falta)}`}</span></div>
    <div class="pg-v"><b>${brl(p.transferido)}</b><span> ${pf ? 'recebido' : 'transferido'} de ${brl(p.previsto)}</span></div>
    ${barra(p.transferido, p.previsto, completo ? 'ok' : 'andamento')}
    ${(p.encerradas || []).filter(i => i._faltou > 0.01).map(i => `<div class="kv sm"><span>${esc(FX.nomeItem(i))} · encerrada${info('Já chegou a data da parcela seguinte: esta fecha com o que foi pago e o que entrar agora conta na parcela atual. Fica anotado o que faltou.')}</span><b class="t-alerta">faltou ${brl(i._faltou)}</b></div>`).join('')}
    ${Q.atual && !completo && p.naContaPJ == null ? '<div class="q-st alerta">Cadastre a conta PJ para projetar a transferência</div>' : ''}
    ${Q.atual && detalhe ? `<div class="q-ponte-l">
      <div class="kv"><span>Dá para transferir hoje${info('O que está na conta PJ hoje, depois das contas da PJ que vencem antes (ordem do plano).')}</span><b class="${p.podeHoje > 0.01 ? 't-ok' : ''}">${brl(p.podeHoje)}</b></div>
      <div class="kv"><span>Com os clientes previstos${info('Na PJ hoje: ' + brl(p.naContaPJ) + '\nClientes previstos no mês: ' + brl(p.aReceberPJ) + '\nRepartido na ordem do plano (contas, pró-labore, caixinhas, semanada).')}</span><b>${brl(p.podeNoMes)}</b></div>
      ${p.semDinheiro > 0.01 ? `<div class="kv neg"><span>Sem dinheiro na PJ</span><b>${brl(p.semDinheiro)}</b></div>` : ''}
    </div>` : ''}
    ${!completo && p.proximo && p.podeHoje > 0.01 ? `<button class="btn sec" onclick="formExecutar('${p.proximo.id}')">${pf ? 'Registrar o que recebi' : 'Transferir para o pessoal'}</button>` : ''}
  </section>`;
}

// 3-4. Para onde vai o dinheiro: linha do tempo até o fim do mês
const COB = { agora: ['✓', 'a conta já cobre'], depois: ['◷', 'cobre quando entrar o previsto'], falta: ['!', 'falta dinheiro'] };
function categoriasSazonais(item, itens, ctx, total) {
  const orc = ORC.ativo(ctx.cfg, ctx.mes) ? ctx.cfg.orcamento : null;
  const grupo = orc?.grupos.find(g => g.entidade === item.entidade && g.finalidade === 'sazonais');
  const pesos = grupo ? ORC.linhasDe(orc, grupo.id).map(l => ({
    nome: l.nome, categoria: l.categoria || l.nome, valor: ORC.valorNoMes(orc, l, ctx.mes),
  })) : (ctx.cfg.sazonais || []).map(l => ({ nome: l.nome, categoria: l.nome, valor: l.anual / 12 }));
  const contas = itens.filter(i => i.tipo === 'pagamento' && i.caixinhaId === item.caixinhaId &&
    !['dispensado', 'reprogramado'].includes(i._status));
  const categorias = pesos.filter(p => p.valor > FX.EPS && !contas.some(i => (i.categoria || i.descricao) === p.categoria));
  const soma = categorias.reduce((acc, p) => acc + p.valor, 0);
  let acumulado = 0, anterior = 0;
  return categorias.map(p => {
    acumulado += p.valor;
    const limite = FX.r2(total * acumulado / soma);
    const valor = FX.r2(limite - anterior);
    anterior = limite;
    return { nome: p.nome, valor };
  });
}

// Os próximos recebimentos ficam na projeção. A decisão de agora usa
// apenas o saldo informado e preserva a data original de cada compromisso.
function distribuirSaldoHoje(Q, itens, ctx) {
  const porId = new Map(itens.map(i => [i.id, i]));
  const datasReserva = new Map(itens.filter(i => i.tipo === 'aporte' && i.caixinhaId &&
    FX.modoCaixinha(stConta(i.caixinhaId)) === 'contas' && !['dispensado', 'reprogramado'].includes(i._status))
    .map(i => [i.caixinhaId, i._data]));
  const dataDoDestino = e => {
    const item = e.item && porId.get(e.item.id);
    return item?.tipo === 'pagamento' ? datasReserva.get(item.caixinhaId) || e.venc : e.venc;
  };
  const pendencias = Q.destinos.filter(e => dataDoDestino(e) <= ctx.hoje)
    .sort((a, b) => dataDoDestino(a).localeCompare(dataDoDestino(b)));
  const saldo = Math.max(0, Q.saldoInformado ?? 0);
  const total = FX.r2(pendencias.reduce((soma, e) => soma + e.valor, 0));
  const porDestino = new Map();
  let sobra = saldo;
  pendencias.forEach(e => {
    const valor = Math.min(sobra, e.valor);
    porDestino.set(e, valor);
    sobra = FX.r2(sobra - valor);
  });
  const usar = FX.r2(saldo - sobra);
  return { porDestino, usar, sobra, falta: FX.r2(total - usar) };
}

function cartaoCaminho(Q, itens, ctx, fechado, agora) {
  const grupos = new Map();
  const porItem = new Map(Q.destinos.filter(e => e.item).map(e => [e.item.id, e]));
  const semanas = new Map(Q.destinos.filter(e => e.semana).map(e => [e.semana.semana.n, e]));
  const semanasDoMes = new Map(FX.semanas(ctx.mes, ctx.cfg).map(s => [s.n, s]));
  const totalizadores = itens.filter(i => i.tipo === 'aporte' && i.caixinhaId &&
    itens.some(p => p.tipo === 'pagamento' && p.caixinhaId === i.caixinhaId) &&
    FX.modoCaixinha(stConta(i.caixinhaId)) === 'contas');
  const adicionar = (data, linha) => {
    if (!grupos.has(data)) grupos.set(data, []);
    grupos.get(data).push(linha);
  };
  itens.filter(i => i.tipo !== 'receita' && !['dispensado', 'reprogramado'].includes(i._status) &&
    (i.tipo !== 'prolabore' || Q.entidade === 'PJ') && !totalizadores.includes(i)).forEach(i => {
    const cx = i.caixinhaId && stConta(i.caixinhaId);
    const semanada = i.tipo === 'aporte' && cx?.finalidade === 'semanada';
    const semana = semanada && semanasDoMes.get(i._semana);
    const e = porItem.get(i.id) || (semanada && semanas.get(i._semana));
    const passada = semana && semana.fim < ctx.hoje;
    const realizado = FX.r2(i._realizado + i._direto);
    const feitaNaSemana = semanada && (passada || !e);
    if (feitaNaSemana && realizado <= FX.EPS && i._status !== 'feito') return;
    const feito = i._status === 'feito' || feitaNaSemana;
    if (semanada && !feito) semanas.delete(i._semana);
    const reserva = totalizadores.find(a => a.caixinhaId === i.caixinhaId);
    const pendente = !feito && FX.PENDENTE(i._status);
    const pro = i.tipo === 'prolabore';
    const editar = !fechado && (pendente || (pro && i._status === 'encerrado'));
    const desfazer = !fechado && (pro || (feito && i.tipo === 'pagamento')) && i._movs.length > 0;
    const valor = feito ? (realizado || Number(i.valor))
      : e ? FX.r2(e.valor + (e.coberto || 0)) : i._falta || Number(i.valor);
    const aSeparar = pendente ? e?.valor || 0 : 0;
    const nome = FX.nomeItem(i);
    const tipo = i.tipo === 'pagamento' ? 'pagar' : i.tipo === 'prolabore' ? 'transferir' : 'guardar';
    const rotulo = { pagar: 'Conta a pagar', transferir: 'Pró-labore', guardar: semanada ? 'Semanada' : 'Reserva mensal' }[tipo];
    const acao = { pagar: 'Marcar pago', transferir: 'Marcar pago', guardar: 'Marcar guardado' }[tipo];
    const icone = { pagar: ICO.plano, transferir: ICO.setas, guardar: ICO.caixa }[tipo];
    const cobertura = Q.saldoInformado != null && e && agora.porDestino.has(e) ? agora.porDestino.get(e) : null;
    const sugestao = cobertura > FX.EPS ? FX.r2(cobertura + (e.coberto || 0)) : (e?.semContas > FX.EPS ? e.valor : null);
    const sub = pro && realizado > FX.EPS ? (feito ? 'Pago' : brl(realizado) + ' já transferidos')
      : feitaNaSemana ? (passada ? 'Guardado · semana encerrada' : 'Guardado') : feito ? (i.tipo === 'pagamento' ? 'Pago' : i._direto > FX.EPS ? brl(i._direto) + ' em gastos diretos' : 'Concluído')
      : i._status === 'encerrado' ? 'Encerrado'
      : [cx && i.tipo === 'pagamento' ? cx.nome : '', reserva && i._data !== reserva._data ? 'Vence ' + dm(i._data) : '', e?.coberto > FX.EPS ? brl(e.coberto) + ' já reservado' : '',
        i._direto > FX.EPS ? brl(i._direto) + ' gasto direto nesta categoria' : ''].filter(Boolean).join(' · ');
    const categorias = cx?.finalidade === 'sazonais' && i.tipo === 'aporte'
      ? categoriasSazonais(i, itens, ctx, e?.valor ?? valor) : [];
    adicionar(reserva?._data || i._data, { aSeparar, feito, html: `<div class="q-check plano-destino plano-${tipo} ${feito ? 'q-check-feito' : ''}">
      <div><span class="plano-tipo">${icone}${rotulo}</span><strong>${feito ? '✓ ' : ''}${esc(nome)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
      ${editar
        ? `<button class="plano-valor plano-editar" onclick="formValorPlano('${i.id}')" aria-label="Editar valor · ${esc(nome)}"><b>${brl(valor)}</b><small>Editar valor</small></button>`
        : `<b class="plano-valor">${brl(valor)}</b>`}
      ${pendente && cobertura != null && cobertura < aSeparar ? `<div class="plano-cobertura">${cobertura > FX.EPS ? brl(cobertura) + ' do saldo agora · ' + brl(FX.r2(aSeparar - cobertura)) + ' ficam pendentes' : 'Aguardando saldo'}</div>` : ''}
      ${editar ? `<button class="btn mini sec" onclick="formExecutar('${i.id}', ${sugestao ?? 'null'}, true)" aria-label="${acao} · ${esc(nome)}">${acao}</button>` : ''}
      ${desfazer ? `<button class="btn mini sec plano-desmarcar" onclick="formDesmarcarPagamento('${i.id}')">Desmarcar pago</button>` : ''}
      ${!fechado && i.mes >= FX.mesDe(ctx.hoje) && AC.grupoReserva(i) ? `<button class="lnk sm plano-ver-pf" onclick="formDiaReserva('${i.id}')">Editar dia mensal</button>` : ''}
      ${i.tipo === 'prolabore' && ST.pfLiberado ? `<button class="lnk sm plano-ver-pf" onclick="setEnt('PF')">Ver destinos no pessoal</button>` : ''}
      ${categorias.length ? `<details class="q-categorias" ${feito ? '' : 'open'}><summary>Divisão por categoria</summary>
        ${categorias.map(c => `<div class="kv sm"><span>${esc(c.nome)}</span><b>${brl(c.valor)}</b></div>`).join('')}</details>` : ''}
    </div>` });
  });
  Q.destinos.filter(e => !e.item && (!e.semana || semanas.has(e.semana.semana.n))).forEach(e => adicionar(e.venc, { aSeparar: e.valor, html: linhaEvento(e, false) }));
  const porData = [...grupos].sort(([a], [b]) => a.localeCompare(b));
  const linhasDoDia = ([data, linhas]) => {
    const total = FX.r2(linhas.reduce((soma, l) => soma + l.aSeparar, 0));
    return `<div class="q-dia"><h4>${data === ctx.hoje ? 'Hoje' : dm(data)}</h4>
      ${total > FX.EPS ? `<span>${brl(total)} a direcionar</span>` : ''}</div>${linhas.slice().sort((a, b) => Number(!!a.feito) - Number(!!b.feito)).map(l => l.html).join('')}`;
  };
  if (!Q.atual) return `<section class="card q-cam"><h3>O que fazer agora</h3>
    ${porData.map(linhasDoDia).join('') || '<p class="muted sm">Nenhum item neste mês.</p>'}</section>`;
  const atuais = porData.filter(([data]) => data <= ctx.hoje);
  const futuras = porData.filter(([data]) => data > ctx.hoje);
  return `<section class="card q-cam"><h3>O que fazer agora</h3>
    ${atuais.map(linhasDoDia).join('') || '<p class="muted sm">Nada pendente até hoje.</p>'}
    ${futuras.length ? `<details class="q-detalhes plano-proximos"><summary>Próximos dias · a partir de ${dm(futuras[0][0])}</summary>
      ${futuras.map(linhasDoDia).join('')}</details>` : ''}
  </section>`;
}

function cartaoEntradas(Q) {
  const { recebido, recebidos, previstos } = Q.clientes;
  const total = FX.r2(previstos.reduce((soma, e) => soma + e.valor, 0));
  const pessoais = Q.eventos.filter(e => e.lado === 'entra');
  return `<section class="q-entradas">
    ${cartaoPonte(Q)}
    ${Q.entidade === 'PF' && pessoais.length ? `<details class="card q-detalhes"><summary>Entradas previstas no pessoal</summary>
      ${pessoais.map(e => linhaEvento(e)).join('')}</details>` : ''}
    <div class="card q-clientes">
      <h3>Recebimentos do PJ</h3>
      <details class="q-detalhes"><summary>Recebido no mês <b>${brl(recebido)}</b></summary>
        ${recebidos.map(m => {
          const conta = stConta(m.contaId);
          const marco = conta?.dataSaldoInicial && m.data <= conta.dataSaldoInicial;
          return `<div class="q-check"><div><strong>${esc(m.cliente || 'Cliente')}</strong>
            <small>${dm(m.data)} · ${esc(conta?.nome || 'Sem conta vinculada')}${marco ? ' · data já coberta pelo saldo de abertura' : ''}</small></div><b>${brl(m.valor)}</b></div>`;
        }).join('') || '<p class="muted sm">Nenhum recebimento registrado.</p>'}</details>
      <details class="q-detalhes" ${Q.entidade === 'PJ' ? 'open' : ''}>
        <summary><span>Previsto de clientes</span><b class="q-in">${brl(total)}</b></summary>
        ${previstos.map(e => linhaEvento({ ...e, lado: 'entra', data: e.venc })).join('') || '<p class="muted sm">Nenhum recebimento previsto.</p>'}
      </details>
    </div>
  </section>`;
}
function linhaEvento(e, mostrarOrigem) {
  const entra = e.lado === 'entra', hoje = stHoje();
  const atras = e.venc && e.venc < hoje ? `venceu ${dm(e.venc)}` : '';
  let sub = '', botao = '', abrir = '';
  const it = e.item;
  if (entra) {
    sub = e.tipo === 'cliente' ? [e.sub, atras].filter(Boolean).join(' · ') : e.tipo === 'prolabore' ? (e.data > e.venc ? 'Após entrada no PJ · previsto para ' + dm(e.venc) : 'Da empresa') : 'Receber';
    if (e.tipo === 'cliente') botao = `<button class="btn mini sec" onclick="formReceberCliente('${e.mov.id}')">Recebi</button>`;
    else if (it) { botao = `<button class="btn mini sec" onclick="formExecutar('${it.id}')">Recebi</button>`; abrir = `formItem('${it.id}')`; }
  } else {
    const cx = e.caixinha;
    sub = e.tipo === 'aporte' ? `guardar em ${cx ? cx.nome : 'caixinha'}`
      : e.tipo === 'prolabore' ? 'para o pessoal'
      : e.tipo === 'semanada' ? 'para gastar na semana'
      : e.tipo === 'caixinha' ? 'contas do mês'
      : e.tipo === 'fatura' ? 'sem reserva no cartão'
      : e.tipo === 'previsto' ? 'previsto no Financeiro' : e.tipo === 'simulado' ? 'simulação · não gravada' : 'pagar';
    if (e.obrigatoria && cx) sub = `conta da ${cx.nome}`;
    if (e.semContas > 0.01) sub += ' · se sobrar';
    if (e.coberto > 0.01) sub += ` · ${brl(e.coberto)} já na caixinha`;
    if (atras) sub += ' · ' + atras;
    if (e.tipo === 'semanada' || e.tipo === 'caixinha') { botao = `<button class="btn mini sec" onclick="abrirCaixinha('${cx.id}')">Ver</button>`; }
    else if (it) { botao = `<button class="btn mini" onclick="formExecutar('${it.id}')">${ACAO_LABEL[it.tipo] === 'Pagar' && it.tipo === 'prolabore' ? 'Transferir' : ACAO_LABEL[it.tipo]}</button>`; abrir = `formItem('${it.id}')`; }
  }
  const cobertura = mostrarOrigem && e.valor > FX.EPS
    ? [e.daConta > FX.EPS ? brl(e.daConta) + ' do saldo de hoje' : '',
      e.valor - e.daConta > FX.EPS ? brl(FX.r2(e.valor - e.daConta)) + (e.cobertura === 'falta' ? ' a financiar' : ' das próximas entradas') : ''].filter(Boolean).join(' · ')
    : '';
  if (e.entidade) sub = e.entidade + (sub ? ' · ' + sub : '');   // calendário: PJ + PF juntas
  const c = !entra && COB[e.cobertura];
  return `<div class="q-ev ${entra ? 'ev-in' : 'ev-out cob-' + e.cobertura}${e.tipo === 'simulado' ? ' ev-sim' : ''}">
    <div class="q-d">${e.data === hoje ? 'hoje' : dm(e.data)}</div>
    <div class="q-m" ${abrir ? `onclick="${abrir}"` : ''}><div class="q-t">${c ? `<span class="q-ic" title="${c[1]}">${c[0]}</span>` : '<span class="q-ic">+</span>'}${esc(e.titulo)}</div><div class="q-s">${esc(sub)}</div>${cobertura ? `<div class="q-origem">${esc(cobertura)}</div>` : ''}</div>
    <div class="q-r"><b class="${!entra && e.valor <= 0.01 ? 'muted' : ''}">${brl(entra ? e.valor : -(e.valor > 0.01 ? e.valor : e.coberto || 0), true)}</b>${botao}</div>
  </div>`;
}

// Mês que não é o atual: só o planejado (sem saldo de hoje)
function cartaoPlanejado(Q) {
  return `<section class="card plano-saldo">
    <h3>Saldo previsto · ${Q.entidade}</h3>
    <div class="hero-v">${brl(Q.planejado.sobra)}</div>
    <span class="sm">Entradas menos saídas de ${nomeMes(Q.mes)}</span>
    <div class="plano-numeros">
      <div><small>Entradas</small><b>${brl(Q.planejado.entra)}</b></div>
      <div><small>Saídas</small><b>${brl(Q.planejado.sai)}</b></div>
    </div></section>`;
}

// Todos os itens do plano (editar, dispensar, reprogramar) — recolhido
function cartaoItens(im, fechado, plano, aberto) {
  const feitos = im.filter(i => !FX.PENDENTE(i._status)).length;
  const k = 'q-itens', open = UI.aberto[k] != null ? UI.aberto[k] : !!aberto;
  return `<details class="card plano-gerenciar" ${open ? 'open' : ''} ontoggle="UI.aberto['${k}']=this.open">
    <summary><span>Gerenciar itens do plano</span><span class="muted sm">${feitos} de ${im.length} feitos</span></summary>
    <div class="lista">${im.map(i => linhaItem(i)).join('') || vazio('Sem itens.')}</div>
    <div class="toolbar q-tb"><span class="muted sm">${fechado ? '🔒 Mês fechado' : 'Origem: ' + (plano.origem === 'orcamento' || ORC.ativo(ST.cfg, UI.mes) ? 'orçamento' : plano.origem === 'modelo' ? 'modelo' : nomeMes(plano.origem || UI.mes))}</span>
      <span>${fechado ? `<button class="lnk" onclick="acFechar(false)">Reabrir</button>`
        : `<button class="lnk" onclick="formItem(null)">+ Item</button><button class="lnk" onclick="acFechar(true)">Fechar mês</button>`}
        ${ORC.ativo(ST.cfg, UI.mes) ? `<button class="lnk" onclick="go('orcamento')">Orçamento</button>` : `<button class="lnk" onclick="UI.modelo=true;render()">Modelo</button>`}</span></div>
  </details>`;
}

function telaModelo() {
  const its = ST.itens.filter(i => i.mes === 'modelo').sort((a, b) => a.dia - b.dia || (a.ordem || 0) - (b.ordem || 0));
  const bloco = ent => {
    const l = its.filter(i => i.entidade === ent);
    return `<div class="sec-t">${ent === 'PF' ? 'Pessoal' : 'Empresa'} · ${brl(l.filter(FX.consomeConta).reduce((t, i) => t + Number(i.valor), 0))} saindo da conta</div>
    <div class="card lista">${l.map(i => `<div class="it" onclick="formItem('${i.id}')">
      <div class="it-d">dia<small>${i.dia}</small></div>
      <div class="it-m"><div class="it-t">${esc(FX.nomeItem(i))}</div><div class="it-s">${TIPO_LABEL[i.tipo]}${i.caixinhaId ? ' · ' + esc(nomeConta(i.caixinhaId)) : ''}${i.mesInicio || i.mesFim ? ' · ' + (i.mesInicio ? nomeMesC(i.mesInicio) : '…') + ' → ' + (i.mesFim ? nomeMesC(i.mesFim) : '…') : ''}</div></div>
      <div class="it-r"><b>${brl(i.valor)}</b></div></div>`).join('') || vazio('Sem itens')}</div>`;
  };
  return `<div class="aviso">Editando o <b>modelo</b>${info('Ele só é usado ao criar meses novos — não altera meses já criados.')}</div>
    <div class="toolbar"><button class="lnk" onclick="UI.modelo=false;render()">‹ Voltar ao mês</button><button class="lnk" onclick="formItem(null)">+ Item no modelo</button></div>
    ${bloco('PJ')}${ST.pfLiberado ? bloco('PF') : cartaoPFBloqueado()}`;
}

// ══ GASTOS ═══════════════════════════════════════════════
// Nível 1: gasto no mês × planejado. Um grupo do orçamento por linha (valor =
// gasto; caixinha anual mostra o ano); aberto, as categorias com gasto/limite
// (âmbar a partir de 85%, vermelho quando passa). Tocar numa categoria lista
// os lançamentos. Números: ORC.gastos (orcamento.js).
const NIVEL_COR = { erro: 't-erro', alerta: 't-alerta', ok: '', neutro: '' };
function dadosGastos() { return ORC.gastos(orcAtual().orc, UI.ent, stCtx(UI.mes)); }
function telaGastos() {
  let h = titulo('Gastos', 'Tudo o que saiu como gasto no mês, por grupo do orçamento e categoria.\nÂmbar a partir de 85% do limite; vermelho quando passa.\nCaixinha anual (Sazonais, Cursos): o ano inteiro.\nAporte, resgate e fatura do cartão não são gasto.');
  if (pfTravada()) return h + cartaoPFBloqueado();
  const G = dadosGastos(), mesC = nomeMes(UI.mes).split(' ')[0].toLowerCase();
  if (!G.grupos.length) return h + `<div class="card">${vazio('Sem orçamento nem gastos em ' + nomeMes(UI.mes) + '.')}</div>`;
  const P = painel();
  // ordem: semanada · grupos com várias categorias · os de uma só · fora do orçamento
  const peso = g => g.modo === 'fora' ? 3 : g.modo === 'semanada' ? 0 : g.categorias.length > 1 ? 1 : 2;
  const ord = G.grupos.map((g, i) => [g, i]).sort((a, b) => peso(a[0]) - peso(b[0]) || a[1] - b[1]).map(x => x[0]);
  const lista = gs => gs.length ? `<section class="card hj-lista">${gs.map(g => linhaGrupoGasto(g, G.grupos.indexOf(g), P)).join('')}</section>` : '';
  return h + `<div class="cols">
    <div><section class="card hero">
      <div class="eyebrow">Gasto em ${mesC}${info('Soma dos gastos registrados no mês, incluindo cartão e pagamentos diretos da conta.\nPlanejado: o orçamento do mês de ' + (UI.ent === 'PF' ? 'todas as caixinhas.' : 'todos os custos da PJ (sem o pró-labore).'))}</div>
      <div class="hero-v ${NIVEL_COR[G.nivel]}">${brl(G.gasto)}</div>
      ${G.planejado > 0 ? barra(G.gasto, G.planejado, ['ok', 'neutro'].includes(G.nivel) ? 'andamento' : G.nivel) : ''}
      <div class="hero-s">de ${brl(G.planejado)} planejado · <button class="lnk sm" onclick="UI.movFiltro='saidas';go('movs')">ver lançamentos ›</button></div>
      ${UI.mes === FX.mesDe(stHoje()) ? `<button class="btn sec mini trilha-gasto" onclick="formGasto(UI.ent, null, true)">+ Registrar gasto direto da conta</button>` : ''}
    </section>${lista(ord.slice(0, 1))}</div>
    <div>${lista(ord.slice(1))}</div>
  </div>`;
}
function linhaGrupoGasto(g, gi, P) {
  const k = 'gs-' + (g.caixinha ? g.caixinha.id : g.id);
  const sub = [g.modo === 'fora' ? 'sem limite no orçamento' : `de ${brlc(g.planejado)}`,
    g.acima ? `<span class="t-erro">${g.acima} acima</span>` : '',
    g.perto ? `<span class="t-alerta">${g.perto} perto do limite</span>` : '',
    g.aPagar.length ? `${g.aPagar.length} a pagar · ${dm(g.aPagar[0]._data)}` : ''].filter(Boolean).join(' · ');
  const tit = esc(g.nome) + (g.anual ? ' · no ano' : '');
  const valor = brlc(g.gasto);
  // grupo de uma categoria só, sem conta a pagar: linha simples
  if (g.categorias.length <= 1 && !g.aPagar.length && g.modo !== 'semanada' && g.modo !== 'fora' && !g.caixinha)
    return linhaHoje({ k, id: k, titulo: tit, sub, valor, cor: NIVEL_COR[g.nivel] });
  const comGasto = g.categorias.filter(c => c.gasto > 0.01 || c.contas.length || !g.anual);
  const semGasto = g.categorias.filter(c => !comGasto.includes(c));
  const ks = 'gs0-' + g.id;
  let corpo = comGasto.map(c => linhaCatGasto(c, gi, g.categorias.indexOf(c), g)).join('');
  if (semGasto.length) corpo += UI.aberto[ks] ? semGasto.map(c => linhaCatGasto(c, gi, g.categorias.indexOf(c), g)).join('')
    + `<button class="lnk sm" onclick="UI.aberto['${ks}']=false;render()">Mostrar menos</button>`
    : `<button class="lnk sm gs-mais" onclick="UI.aberto['${ks}']=true;render()">+ ${semGasto.length} ${semGasto.length > 1 ? 'categorias' : 'categoria'} sem gasto</button>`;
  if (g.modo === 'semanada' && g.caixinha && P.semanadas && P.semanadas.caixinha.id === g.caixinha.id) corpo += `<div class="sub-t">Semanas</div>${blocoSemanas(P, g.caixinha)}`;
  if (g.caixinha) corpo += `<div class="acoes2 ${g.modo === 'semanada' ? 'um' : ''}"><button class="btn sec" onclick="formGasto('${UI.ent}','${g.caixinha.id}')">+ Gasto</button>
    ${g.modo === 'semanada' ? '' : `<button class="btn sec" onclick="abrirCaixinha('${g.caixinha.id}')">Ver reserva</button>`}</div>`;
  return linhaHoje({ k, id: k, titulo: tit, sub, valor, cor: NIVEL_COR[g.nivel], corpo });
}
function linhaCatGasto(c, gi, ci, g) {
  const pct = c.limite > 0 ? Math.round(c.gasto / c.limite * 100) : 0;
  const pill = c.nivel === 'erro' ? `<span class="pill erro">+${brlc(c.gasto - c.limite)}</span>` : c.nivel === 'alerta' ? `<span class="pill alerta">${pct}%</span>` : '';
  const conta = c.contas.length ? (c.aPagar.length ? `<small class="${c.aPagar[0]._data < stHoje() ? 't-erro' : 'muted'}">${c.aPagar[0]._data < stHoje() ? 'venceu' : 'vence'} ${dm(c.aPagar[0]._data)}</small>` : '<small class="t-ok">✓ pago</small>') : '';
  const bt = c.aPagar.length ? `<button class="btn mini" onclick="event.stopPropagation();formExecutar('${c.aPagar[0].id}')">Pagar</button>` : '';
  return `<div class="gs-c" onclick="gastosCategoria(${gi}, ${ci})" role="button" tabindex="0">
    <div class="gs-t"><span>${esc(c.nome)} ${pill} ${conta}</span><b>${brlc(c.gasto)}${c.limite > 0 ? ` <span class="muted">/ ${brlc(c.limite)}</span>` : ''}</b>${bt}</div>
    ${c.limite > 0 && !c.contas.length ? barra(c.gasto, c.limite, ['ok', 'neutro'].includes(c.nivel) ? 'andamento' : c.nivel) : ''}
  </div>`;
}
// Lançamentos de uma categoria (folha; fecha no botão ou Esc)
function gastosCategoria(gi, ci) {
  const g = dadosGastos().grupos[gi], c = g && g.categorias[ci];
  if (!c) return;
  const quando = g.anual ? `${nomeMesC(g.ciclo.inicio)} → ${nomeMesC(UI.mes)}` : nomeMes(UI.mes);
  abrirModal(`<h2>${esc(c.nome)}</h2>
    <div class="muted sm">${esc(g.nome)} · ${quando}</div>
    <div class="grid3 sem-g">
      <div><span>Gasto</span><b class="${NIVEL_COR[c.nivel]}">${brlc(c.gasto)}</b></div>
      <div><span>${g.anual ? 'Orçamento do ano' : 'Limite do mês'}</span><b>${c.limite > 0 ? brlc(c.limite) : '—'}</b></div>
      <div><span>${c.gasto > c.limite && c.limite > 0 ? 'Acima' : 'Resta'}</span><b>${c.limite > 0 ? brlc(Math.abs(c.limite - c.gasto)) : '—'}</b></div>
    </div>
    ${c.aPagar.map(i => `<div class="mini-l lnk-l" onclick="formExecutar('${i.id}')"><span><b>A pagar</b> · ${esc(FX.nomeItem(i))}</span><span class="muted">${dm(i._data)}</span><b>${brlc(i._falta)}</b></div>`).join('')}
    <div class="sub-t">Lançamentos</div>
    ${c.movs.length ? c.movs.map(m => `<div class="mini-l lnk-l" onclick="formMov('${esc(m.key)}')"><span>${dm(m.data)} · ${esc(m.descricao || m.categoria)}<small class="muted">${m.pagoPelaPJ ? ' · pago pela PJ' : m.contaId && (stConta(m.contaId) || {}).tipo === 'cartao' ? ' · cartão' : ''}</small></span><span></span><b>${brlc(m.valor)}</b></div>`).join('') : '<div class="muted sm">Nenhum gasto ainda.</div>'}
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>`);
}

// ══ RESERVAS ═════════════════════════════════════════════
// Nível 1: falta guardar no mês. Uma linha por caixinha (menos a semanada);
// aberta, os seis números: meta do mês · guardado · falta · usado no mês ·
// de meses anteriores · saldo hoje. Números: ORC.reservas (mesmos destinos
// do Distribuir).
function telaReservas() {
  let h = titulo('Reservas', 'Acompanhe as metas das caixinhas e quanto falta destinar neste mês.\nContas (fixas, MEI…): guardar na caixinha ou pagar direto da conta, os dois contam.\nJuntar (sazonais, reposição…): guardado + gasto direto da conta nas categorias dela.\nA semanada fica em Gastos.');
  if (pfTravada()) return h + cartaoPFBloqueado();
  const R = ORC.reservas(orcAtual().orc, painel(), stCtx(UI.mes)), mesC = nomeMes(UI.mes).split(' ')[0].toLowerCase();
  if (!R.linhas.length) return h + `<div class="card">${vazio('Nenhuma reserva no plano de ' + nomeMes(UI.mes) + '.')}</div>`;
  const tudo = R.falta <= 0.01 && R.meta > 0.01;
  const grupos = [
    { classe: 'contas', titulo: 'Reservas para contas', icone: ICO.plano, linhas: R.linhas.filter(r => r.modo === 'contas') },
    { classe: 'metas', titulo: 'Caixinhas para metas', icone: ICO.cofre, linhas: R.linhas.filter(r => r.modo !== 'contas') },
  ].filter(g => g.linhas.length);
  return h + `<section class="card hero reservas-total">
    <div><div class="eyebrow">Falta destinar em ${mesC}</div>
      <div class="hero-v">${tudo ? '✓ ' : ''}${brl(R.falta)}</div></div>
    <div class="reservas-total-saldo"><span>Saldo nas caixinhas</span><b>${brl(R.reservado)}</b>
      ${R.negativas.length ? `<small class="t-erro">Saldo negativo em ${R.negativas.map(r => esc(r.caixinha.nome)).join(', ')}</small>` : ''}</div>
  </section>
  <div class="reservas-grade">${grupos.map(g => `<section class="reservas-grupo reservas-${g.classe}">
    <header><h3>${g.icone}${g.titulo}</h3><small>${brl(g.linhas.reduce((total, r) => total + r.falta, 0))} ${g.classe === 'contas' ? 'a destinar' : 'a guardar'}</small></header>
    ${g.linhas.map(linhaReserva).join('')}
  </section>`).join('')}</div>`;
}
function linhaReserva(r) {
  const cx = r.caixinha, k = 'rs-' + cx.id, a0 = r.aPagar[0];
  let sub;
  if (a0) sub = `${esc(FX.nomeItem(a0))} ${brlc(a0._falta)} em ${dm(a0._data)}${r.aPagar.length > 1 ? ` · +${r.aPagar.length - 1}` : ''}`;
  else if (r.anual) sub = `saldo ${brlc(r.saldo)} · ano ${brlc(r.metaAno)}`;
  else if (r.ok) sub = r.guardado > 0.01 ? `guardado ${brlc(r.guardado)}${r.usado > 0.01 ? ' · usado ' + brlc(r.usado) : ''}` : `pago ${brlc(r.destinado)}`;
  else sub = `saldo ${brlc(r.saldo)}`;
  if (r.proximo && r.falta > 0.01 && !a0) sub += ` · guardar ${dm(r.proximo._data)}`;
  if (r.saldo < -0.01) sub += ' · <span class="t-erro">negativa</span>';
  const valor = r.ok ? '✓' : r.falta > 0.01 ? brlc(r.falta) : '—';
  const n = (rot, v, cls, i) => `<span>${rot}${i ? info(i) : ''}<b class="${cls || ''}">${brlc(v)}</b></span>`;
  let corpo = `<section class="reserva-painel reserva-progresso"><h4>Progresso do mês</h4><div class="k6">
      ${n('Meta do mês', r.meta)}${n('Guardado', r.guardado, '', 'Transferido para a caixinha neste mês.')}${n(r.modo === 'contas' ? 'Falta destinar' : 'Falta guardar', r.falta, r.falta > 0.01 ? 't-alerta' : '', r.modo === 'contas' ? 'Contas: guardar na caixinha ou pagar direto da conta, os dois valem.' : 'Guardado + gasto direto da conta nas categorias dela já contam.')}
    </div>
    ${r.meta > 0.01 ? barra(r.destinado, r.meta, r.falta > 0.01 ? 'andamento' : 'ok') : ''}</section>
    <section class="reserva-painel reserva-saldo"><h4>Saldo e uso</h4><div class="k6">
      ${n('Saldo hoje', r.saldo, r.saldo < -0.01 ? 't-erro' : '', r.conferido ? '' : 'Ainda sem saldo conferido com o banco.')}${n('Usado no mês', r.usado)}${n('Meses anteriores', r.anteriores)}
    </div></section>`;
  if (r.modo === 'guardar' && r.usadoDireto > FX.EPS) corpo += `<div class="kv sm trilha-direto"><span>Gasto direto já contado na meta</span><b>${brl(r.usadoDireto)}</b></div>`;
  if (r.aPagar.length) corpo += `<div class="sub-t">A pagar</div>${r.aPagar.map(i => `<div class="mini-l lnk-l" onclick="formItem('${i.id}')"><span>${esc(FX.nomeItem(i))}${i._realizado > 0.01 ? ` · <button class="lnk xs" onclick="event.stopPropagation();acSoIsso('${i.id}')">só isso este mês</button>` : ''}</span>
      <span class="${i._data < stHoje() ? 't-erro' : 'muted'}">${i._data < stHoje() ? 'venceu' : 'vence'} ${dm(i._data)}</span><b>${brlc(i._falta)}</b></div>`).join('')}`;
  let historico = '';
  if (r.anual) historico += blocoAno(r.anual) + (r.categorias.length ? `<div class="sub-t">Por categoria no ano</div>${r.categorias.map(c => {
      const nv = c.anual > 0 && c.usado > c.anual ? 'erro' : c.anual > 0 && c.usado >= c.anual * 0.85 ? 'alerta' : 'ok';
      return `<div class="mini-l"><span>${esc(c.nome)}</span><span class="muted">${brlc(c.usado)}${c.anual > 0 ? ' / ' + brlc(c.anual) : ''}</span><b class="t-${nv}">${c.anual > 0 ? (c.usado > c.anual ? brlc(c.usado - c.anual) + ' acima' : 'resta ' + brlc(c.anual - c.usado)) : ''}</b></div>`; }).join('')}` : '');
  if (r.usos.length) historico += `<div class="sub-t">Usado neste mês</div>${r.usos.map(m => `<div class="mini-l lnk-l" onclick="formMov('${esc(m.key)}')"><span>${dm(m.data)} · ${esc(m.descricao || m.categoria)}<small class="muted"> · ${m.valorDaCaixinha > 0.01 ? 'da caixinha' : m.pagoPelaPJ ? 'pago pela PJ' : 'direto da conta'}</small></span><span></span><b>${brlc(m.valor)}</b></div>`).join('')}`;
  const guardar = r.proximo && r.falta > 0.01 ? `formExecutar('${r.proximo.id}')` : `formTransferencia('${cx.entidade}', null, '${cx.id}')`;
  corpo += `<div class="acoes2"><button class="btn ${r.falta > 0.01 && !a0 ? '' : 'sec'}" onclick="${a0 ? `formExecutar('${a0.id}')` : guardar}">${a0 ? 'Pagar ' + esc(FX.nomeItem(a0)) : r.falta > 0.01 ? 'Guardar ' + brlc(r.proximo ? Math.min(r.falta, r.proximo._falta || r.falta) : r.falta) : 'Guardar'}</button>
      <button class="btn sec" onclick="formGasto('${cx.entidade}','${cx.id}')">+ Gasto</button></div>
    <div class="cx-links">${a0 && r.falta > 0.01 ? `<button class="lnk sm" onclick="${guardar}">Guardar na caixinha</button>` : ''}
      ${r.anual ? `<button class="lnk sm" onclick="reservaMesAMes('${cx.id}')">Mês a mês</button>` : ''}
      <button class="lnk sm" onclick="formConciliar('${cx.id}')">Conferir saldo</button>
      <button class="lnk sm" onclick="formTransferencia('${cx.entidade}', '${cx.id}')">Tirar dinheiro</button></div>`;
  if (historico) corpo += `<details class="q-detalhes reserva-historico"><summary>Histórico e categorias</summary>${historico}</details>`;
  return linhaHoje({ k, id: k, cls: 'reserva-cartao', titulo: esc(cx.nome), sub, valor, cor: r.ok ? 't-ok' : r.falta > 0.01 ? '' : 'muted', corpo });
}
function reservaMesAMes(id) {
  const cx = stConta(id);
  if (!cx) return;
  abrirModal(`<h2>${esc(cx.nome)} · no ano</h2>${detalheAno(FX.anoCaixinha(cx, stCtx(UI.mes)))}<button class="btn ghost" onclick="fecharModal()">Fechar</button>`);
}

// ══ PREVISÃO DA PJ (etapa 4) ═════════════════════════════
// Só o que é certo (recebido + agendado) × o que o orçamento precisa (custos
// da PJ + pró-labore), do mês de hoje até 3 meses à frente. A média dos
// últimos meses aparece ao lado, só como referência — nunca soma (Carol,
// 03/12). Sempre a partir de hoje, igual em PF e PJ. Números: FX.previsaoPJ.
function dadosPrevisao() {
  const { orc } = orcAtual();
  return FX.previsaoPJ(stCtx(FX.mesDe(stHoje())), { meses: 4, necessario: m => ORC.resumo(orc, m).PJ });
}
const mesCurto = m => nomeMes(m).split(' ')[0].toLowerCase();
function barraPrev(m, escala) {
  const pc = v => Math.min(100, Math.max(0, v) / escala * 100).toFixed(2);
  return `<span class="pv-bar" role="img" aria-label="Recebido e agendado × o que precisa">
    <span class="pv-s"><i class="pv-rec" style="width:${pc(m.recebido)}%"></i><i class="pv-ag" style="width:${pc(m.agendado)}%"></i></span>
    ${m.necessario > FX.EPS ? `<em class="pv-nec" style="left:${pc(m.necessario)}%"></em>` : ''}</span>`;
}
const iMedia = V => `Quanto entrou por mês, em média, nos últimos ${V.mesesMedia.length} meses (${mesCurto(V.mesesMedia[0])} a ${mesCurto(V.mesesMedia[V.mesesMedia.length - 1])}).\nSó para comparar: não entra na conta do que vai entrar.`;
function telaPrevisao() {
  const V = dadosPrevisao(), A = V.atual, temNec = A.necessario > FX.EPS, falta = temNec && A.falta > FX.EPS;
  const escala = Math.max(1, ...V.meses.map(m => Math.max(m.certo, m.necessario)));
  const iTela = 'Recebimentos registrados e agendados na PJ, comparados com os custos e o pró-labore do orçamento.';
  const iHero = `Recebido ${brl(A.recebido)} + agendado ${brl(A.agendado)}.` + (temNec ? `\nPrecisa ${brl(A.necessario)} = custos da PJ ${brl(A.custos)} + pró-labore ${brl(A.prolabore)} (orçamento).` : '');
  const hero = `<section class="card hero pv-hero">
    <div class="eyebrow">${!temNec ? 'Recebido + agendado' : falta ? 'Falta agendar' : 'Sobra prevista'} em ${mesCurto(A.mes)}${info(iHero)}</div>
    <div class="hero-v ${falta ? 't-alerta' : temNec ? 't-ok' : ''}">${brl(!temNec ? A.certo : falta ? A.falta : A.sobra)}</div>
    ${barraPrev(A, Math.max(A.certo, A.necessario, 1))}
    <div class="hero-s"><span class="pv-nw">recebido + agendado ${brl(A.certo)}</span>${temNec ? ` · <span class="pv-nw">precisa ${brl(A.necessario)}</span>` : ''}</div>
    ${V.mesesMedia.length ? `<div class="hero-s">média dos últimos ${V.mesesMedia.length} meses ${brl(V.media)}${info(iMedia(V))}</div>` : ''}
  </section>`;
  const leg = `<div class="pv-leg"><span><i class="dot pv-rec"></i>recebido</span><span><i class="dot pv-ag"></i>agendado</span><span><i class="pv-nec-k"></i>precisa</span></div>
    ${V.mesesMedia.length ? `<div class="muted xs pv-media">média de ${V.mesesMedia.length} meses ${brl(V.media)} · ${V.mediaAtend} atendimentos/mês</div>` : ''}`;
  return titulo('Previsão da PJ', iTela) + `<div class="cols">
    <div>${hero}</div>
    <div><section class="card hj-lista pv-lista"><div class="rs-cab"><span>Mês</span><span>${temNec ? 'falta agendar' : 'agendado'}</span></div>
      ${V.meses.map(m => linhaPrevMes(m, escala, V)).join('')}${leg}</section></div>
  </div>`;
}
function linhaPrevMes(m, escala, V) {
  const k = 'pv-' + m.mes, temNec = m.necessario > FX.EPS, falta = temNec && m.falta > FX.EPS;
  const aberto = UI.aberto[k] != null ? UI.aberto[k] : telaGrande() && m.k === 0;
  const kv = (rot, v, i, cls) => `<div class="kv"><span>${rot}${i ? info(i) : ''}</span><b class="${cls || ''}">${brl(v)}</b></div>`;
  let c = (m.k === 0 || m.recebido > FX.EPS ? kv(m.k === 0 ? 'Recebido até hoje' : 'Recebido', m.recebido) : '') +
    kv(`Agendado até ${dm(FX.ultimoDia(m.mes))}`, m.agendado, m.atrasado > FX.EPS ? `Inclui ${brl(m.atrasado)} com a data passada, ainda sem confirmar.` : 'Clientes previstos no Financeiro e nos Orçamentos.');
  if (temNec) c += kv('Precisa', m.necessario, `Custos da PJ ${brl(m.custos)} + pró-labore ${brl(m.prolabore)} (orçamento).`) +
    `<div class="kv tot"><span>${falta ? 'Falta agendar' : 'Sobra'}</span><b class="${falta ? 't-alerta' : 't-ok'}">${brl(falta ? m.falta : m.sobra)}</b></div>`;
  if (V.mesesMedia.length) c += kv('Média dos últimos meses', V.media, iMedia(V), 'muted');
  c += `<div class="kv"><span>Atendimentos${info('Pela data do atendimento (cliente + data, sem repetir).')}</span><b>${m.atendimentos}${V.mediaAtend ? ` · média ${V.mediaAtend}` : ''}</b></div>`;
  if (m.agendados.length) c += `<div class="sub-t">Agendados</div>${m.agendados.map(x => `<div class="mini-l lnk-l" onclick="formMov('${esc(x.key)}')">
      <span>${dm(x.data)} · ${esc(x.cliente || 'Cliente')}${x.data < V.hoje ? ' <small class="t-alerta">data passada</small>' : ''}</span><span class="muted">${esc(x.tipoEntrada || '')}</span><b>${brlc(x.valor)}</b></div>`).join('')}`;
  // mês que já está coberto: ✓; mês atual faltando: âmbar; meses à frente faltando: neutro (ainda vai agendar)
  const val = !temNec ? brlc(m.certo) : falta ? brlc(m.falta) : '✓ ' + brlc(m.sobra);
  const cor = !temNec ? '' : !falta ? 't-ok' : m.k === 0 ? 't-alerta' : '';
  return `<details class="hj pv-m" id="${k}" ${aberto ? 'open' : ''} ontoggle="UI.aberto['${k}']=this.open">
    <summary><span class="pv-n"><b>${mesCurto(m.mes)}</b>${m.k === 0 ? '<small>este mês</small>' : ''}</span>${barraPrev(m, escala)}
      <span class="hj-v pv-v ${cor}">${val}<small>agendado ${brlc(m.certo)}</small></span></summary>
    <div class="hj-d">${c}</div></details>`;
}

// ══ REVISÃO DA SEMANA (etapa 5) ══════════════════════════
// PF + PJ juntas, sempre o mês de hoje (Carol, 02/12/2026). Calculada na hora
// (AS.revisao via AC.revisaoAgora; cache em ST._rv até o próximo dado
// gravado). O histórico é o que a abertura da semana ou "Nova análise"
// gravou (ST.revisoes). Só conta o que é certo. Nada muda sem aprovar; o
// aprovado vale só no mês (orc.ajustes): o orçamento-base não muda.
function dadosRevisao() {
  if (!ST._rv || ST._rv.hoje !== stHoje()) ST._rv = { hoje: stHoje(), R: AC.revisaoAgora() };
  return ST._rv.R;
}
const rvMarcada = s => { const v = (UI.rvSel || {})[s.id]; return v == null ? s.marcada : !!v; };
const rvEditado = s => s.linhas.length === 1 && (UI.rvVal || {})[s.id] != null;
const rvValor = s => rvEditado(s) ? UI.rvVal[s.id] : s.sugerido;
const rvEscolhidas = R => R.sugestoes.filter(rvMarcada).map(s => AS.paraAplicar(s, rvEditado(s) ? UI.rvVal[s.id] : null));
// como o mês fecha com o que está marcado
function rvDepois(R) {
  const lista = rvEscolhidas(R), k = 'rv:' + JSON.stringify(lista.map(s => s.linhas));
  const padrao = 'rv:' + JSON.stringify(R.sugestoes.filter(s => s.marcada).map(s => AS.paraAplicar(s).linhas));
  if (k === padrao) return R.depois;
  if (!UI._pn[k]) UI._pn[k] = lista.length ? AC.simularRevisao(lista) : { pj: R.antes.pj, pf: R.antes.pf };
  return UI._pn[k];
}
const rvQtd = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function telaRevisao() {
  const iTela = 'Toda semana, na primeira vez que você abre a partir de segunda: PF + PJ, o que mudou e o que ajustar.\n' +
    'Só conta o que é certo: o que está na conta e o que está agendado.\nNada muda sem você aprovar. O ajuste vale só no mês: o orçamento-base não muda.';
  const t = titulo('Revisão da semana', iTela);
  if (!ST.pfLiberado) return t + cartaoPFBloqueado();
  const R = dadosRevisao(), r0 = (ST.revisoes || [])[0], mc = mesCurto(R.mes);
  try { if (r0) localStorage.setItem('mk_fluxo_rv_vista', r0.id); } catch (_) {}
  const fp = R.falta.pj > 0.5, ff = R.falta.pf > 0.5;
  const iHero = `Saldo no fim de ${mc}: o que está na conta + o que é certo entrar − tudo o que ainda sai.\nPF: só conta o pró-labore que a PJ consegue pagar.`;
  const hero = `<section class="card hero rv-hero">
    <div class="row"><span class="eyebrow">${fp ? `PJ não fecha ${mc}` : ff ? `PF não fecha ${mc}` : nomeMes(R.mes)}${info(iHero)}</span>
      <button class="tag-btn" onclick="rvNova()">Nova análise</button></div>
    ${fp || ff ? `<div class="hero-v t-alerta">${brl(fp ? R.falta.pj : R.falta.pf)}</div>`
      : `<div class="hero-v rv-ok-t t-ok">✓ ${R.ok ? 'Planejamento continua adequado' : 'Fecha o mês'}</div>`}
    <div class="hero-s">Projeção pelos lançamentos registrados</div>
    <div class="hero-s"><span class="pv-nw">PJ fecha com ${brl(R.antes.pj)}</span> · <span class="pv-nw">PF fecha com ${brl(R.antes.pf)}</span></div>
  </section>`;
  const naoAtivo = R.ativo ? '' : `<section class="card orc-ativar"><div class="row"><b>Orçamento-base ainda não está em uso</b>
      <button class="btn mini" onclick="go('orcamento')">Ver orçamento</button></div>
    <div class="muted sm">Sem ele, só os números${info('As sugestões mudam as linhas do orçamento-base, só no mês.\nNo Orçamento, toque em "Usar a partir de ' + mc + '".')}</div></section>`;
  return t + `<div class="cols"><div>${hero}${naoAtivo}${cartaoSugestoes(R, r0)}</div>
    <div><section class="card hj-lista rv-det">${detalhesRevisao(R)}</section></div></div>`;
}

function cartaoSugestoes(R, r0) {
  if (!R.sugestoes.length) return '';
  const mc = mesCurto(R.mes), D = rvDepois(R), n = R.sugestoes.filter(rvMarcada).length;
  const resta = (rot, v) => v < -0.5 ? `<div class="kv"><span>Ainda falta na ${rot}${info('Só fecha com mais clientes agendados.\nO que é protegido só muda no Orçamento, por você.')}</span><b class="t-alerta">${brl(-v)}</b></div>` : '';
  const protegido = `Nunca entram como corte: contas fixas, faxineira, cartão, MEI/DAS, dívidas, o que sai direto da conta (curso mensal), ` +
    `o que já foi guardado ou gasto (${brl(R.reservado)} nas caixinhas), semana que já começou e a semanada PJ.\n` +
    `O pró-labore nunca fica abaixo do piso da PF em ${mc}: ${brl(R.piso)}.`;
  return `<section class="card rv-sug">
    <h3>Ajustes sugeridos <span class="muted sm">só em ${mc}</span>${info('Vale só neste mês: o orçamento-base não muda.\nPara mudar de vez, use o Orçamento.')}</h3>
    ${R.sugestoes.map(linhaSugestao).join('')}
    <div class="rv-dep">
      <div class="sub-t">Depois dos ajustes</div>
      <div class="kv"><span>PJ fecha com</span><b>${brl(R.antes.pj)} → <span class="${D.pj < -0.5 ? 't-alerta' : ''}">${brl(D.pj)}</span></b></div>
      <div class="kv"><span>PF fecha com</span><b>${brl(R.antes.pf)} → <span class="${D.pf < -0.5 ? 't-alerta' : ''}">${brl(D.pf)}</span></b></div>
      ${resta('PJ', D.pj)}${resta('PF', D.pf)}
      <div class="muted xs rv-prot">Protegido${info(protegido)}</div>
    </div>
    <div class="acoes2 ${r0 && !r0.decidida ? '' : 'um'}">${r0 && !r0.decidida ? '<button class="btn sec" onclick="rvAgoraNao()">Agora não</button>' : ''}
      <button class="btn" onclick="rvAprovar()" ${n ? '' : 'disabled'}>${n ? `Aprovar ${n}` : 'Aprovar'}</button></div>
  </section>`;
}
function linhaSugestao(s) {
  const on = rvMarcada(s), v = rvValor(s), d = FX.r2(v - s.atual), sid = esc(s.id);
  return `<div class="rv-s ${on ? '' : 'off'}">
    <input type="checkbox" id="rv-${sid}" ${on ? 'checked' : ''} onchange="rvMarcar('${sid}', this.checked)">
    <label class="rv-m" for="rv-${sid}"><b>${esc(s.titulo)}</b>
      <small>${brlc(s.atual)} → ${brlc(v)}${rvEditado(s) ? ' (seu valor)' : ''} · ${esc(s.motivo)}</small>
      ${s.ultima ? '<span class="chip st-hoje">última opção</span>' : ''}</label>
    <span class="rv-d"><span>${d > 0 ? '+' : d < 0 ? '−' : ''}${brlc(Math.abs(d))}${s.detalhe ? info(s.detalhe) : ''}</span>
      ${s.linhas.length === 1 ? `<button class="lnk" onclick="formSugestao('${sid}')">mudar</button>` : ''}</span>
  </div>`;
}

function detalhesRevisao(R) {
  const N = R.numeros, mc = mesCurto(R.mes), kv = (rot, v, cls) => `<div class="kv"><span>${rot}</span><b class="${cls || ''}">${v}</b></div>`;
  // o mês em números (projeção, pró-labore, reservas, falta/sobra)
  let h = linhaHoje({ k: 'rv-num', titulo: `${nomeMes(R.mes).split(' ')[0]} em números`, sub: 'PJ e PF', valor: '',
    corpo: kv('Recebido + agendado na PJ', brl(N.certo)) + (N.precisa > FX.EPS ? kv(`Precisa${info('Custos da PJ + pró-labore (orçamento).')}`, brl(N.precisa)) : '') +
      kv('Atendimentos', `${N.atend}${N.mediaAtend ? ` · média ${N.mediaAtend}` : ''}`) + kv('PJ fecha com', brl(N.pjFim), N.pjFim < -0.5 ? 't-alerta' : '') +
      (N.proPrevisto > FX.EPS ? kv(`Pró-labore que a PJ paga${info('Com o que está na conta da PJ e os clientes agendados no mês.')}`, `${brl(N.proCobre)} de ${brl(N.proPrevisto)}`, N.proCobre < N.proPrevisto - 0.5 ? 't-alerta' : '') : '') +
      kv('PF fecha com', brl(N.pfFim), N.pfFim < -0.5 ? 't-alerta' : '') + kv('Falta guardar', brl(N.guardar)) });
  // o que mudou desde a revisão anterior
  const M = R.mudou, f = x => v => x.qtd ? String(v) : brlc(v);
  h += !M.desde ? linhaHoje({ k: 'rv-mud', titulo: 'O que mudou', sub: 'primeira revisão', valor: '' })
    : M.mesNovo ? linhaHoje({ k: 'rv-mud', titulo: `O que mudou desde ${dm(M.desde)}`, sub: 'mês novo', valor: '' })
    : linhaHoje({ k: 'rv-mud', titulo: `O que mudou desde ${dm(M.desde)}`, valor: M.lista.length ? String(M.lista.length) : '✓ nada', cor: M.lista.length ? '' : 't-ok',
      corpo: M.lista.length ? M.lista.map(x => kv(x.rot, `${f(x)(x.antes)} → ${f(x)(x.agora)}`)).join('') : null });
  // ajustes que já estão no mês (aprovados aqui ou feitos no Orçamento)
  if (R.ajustes.length) h += linhaHoje({ k: 'rv-aj', titulo: `Ajustes de ${mc}`, sub: 'só no mês', valor: String(R.ajustes.length),
    corpo: R.ajustes.map(a => `<div class="rv-a"><span class="rv-m"><b>${esc(a.nome)}</b><small>${esc(a.grupo)} · ${a.origem === 'assistente' ? 'revisão' : 'você'}${a.em ? ' · ' + dm(a.em) : ''}</small></span>
      <span class="rv-d"><span>${brlc(a.base)} → ${a.pausado ? 'pausada' : brlc(a.valor)}</span><button class="lnk" onclick="rvDesfazer('${esc(a.id)}')">desfazer</button></span></div>`).join('') });
  // próximos meses (só o agendado × o que o orçamento precisa)
  const P = N.proximos || [];
  if (P.length) h += linhaHoje({ k: 'rv-prox', titulo: 'Próximos meses', sub: 'agendado × precisa', valor: '',
    corpo: P.map(p => `<div class="rv-a"><span class="rv-m"><b>${mesCurto(p.mes)}</b><small>agendado ${brlc(p.certo)}${p.precisa > FX.EPS ? ' · precisa ' + brlc(p.precisa) : ''}</small></span>
      <span class="rv-d"><span class="${p.precisa > FX.EPS && p.falta <= FX.EPS ? 't-ok' : ''}">${p.precisa > FX.EPS ? (p.falta > FX.EPS ? `falta ${brlc(p.falta)}` : `✓ sobra ${brlc(p.sobra)}`) : '—'}</span></span></div>`).join('') + `<button class="lnk sm" onclick="go('previsao')">Previsão da PJ ›</button>` });
  // histórico
  const H = (ST.revisoes || []).slice(0, 8);
  if (H.length) h += linhaHoje({ k: 'rv-hist', titulo: 'Revisões anteriores', valor: String(ST.revisoes.length),
    corpo: H.map(r => {
      const n = (r.sugestoes || []).length, ap = (r.aprovadas || []).length;
      return kv(`${dm(r.em)} · ${r.origem === 'manual' ? 'nova análise' : 'da semana'}`, !r.ativo ? 'sem orçamento' : r.ok ? '✓ adequado'
        : rvQtd(n, 'sugestão', 'sugestões') + (r.decidida ? ` · ${ap ? rvQtd(ap, 'aprovada', 'aprovadas') : 'nenhuma aprovada'}` : ''), r.ok ? 't-ok' : '');
    }).join('') });
  return h;
}

// No Hoje: a revisão gravada da semana (neutra; destaque até ser vista)
function cartaoRevisao() {
  const r = ST.pfLiberado && (ST.revisoes || [])[0];
  if (!r) return '';
  const n = (r.sugestoes || []).length, ap = (r.aprovadas || []).length;
  let vista = false;
  try { vista = localStorage.getItem('mk_fluxo_rv_vista') === r.id; } catch (_) {}
  const sub = !r.ativo ? 'orçamento-base ainda não está em uso' : r.decidida ? (ap ? rvQtd(ap, 'ajuste aprovado', 'ajustes aprovados') : 'nada mudou')
    : n ? rvQtd(n, 'ajuste sugerido', 'ajustes sugeridos') : '✓ planejamento continua adequado';
  return `<button class="card rv-card ${!vista && !r.decidida && n ? 'rv-nova' : ''}" onclick="go('revisao')">
    <span class="hj-n"><b>${r.origem === 'manual' ? 'Análise' : 'Revisão da semana'} · ${dm(r.em)}</b><small class="${r.ativo && !r.decidida && !n ? 't-ok' : ''}">${sub}</small></span></button>`;
}

function rvMarcar(id, on) { UI.rvSel = Object.assign({}, UI.rvSel, { [id]: !!on }); render(); }
function formSugestao(id) {
  const R = dadosRevisao(), s = R.sugestoes.find(x => x.id === id);
  if (!s || s.linhas.length !== 1) return;
  abrirModal(`<h2>${esc(s.titulo)}${info(s.detalhe || '')}</h2>
    <div class="kv"><span>Agora em ${mesCurto(R.mes)}</span><b>${brl(s.atual)}</b></div>
    <div class="kv"><span>Sugerido</span><b>${brl(s.sugerido)}</b></div>
    <label class="fl" for="rv-val">Valor só em ${mesCurto(R.mes)}</label>
    <input class="fi" id="rv-val" inputmode="decimal" value="${valIn(rvValor(s))}" autofocus>
    <div class="acoes2"><button class="btn sec" onclick="fecharModal()">Cancelar</button><button class="btn" onclick="rvSalvarValor('${esc(id)}')">Usar este valor</button></div>`);
}
function rvSalvarValor(id) {
  const v = FX.parseValor(document.getElementById('rv-val').value);
  if (!(v >= 0)) { toast('Informe o valor.', true); return; }
  UI.rvVal = Object.assign({}, UI.rvVal, { [id]: FX.r2(v) });
  UI.rvSel = Object.assign({}, UI.rvSel, { [id]: true });
  fecharModal(); render();
}
async function rvAprovar() {
  const R = dadosRevisao(), lista = rvEscolhidas(R), n = lista.length;
  if (!n) { toast('Marque pelo menos um ajuste.', true); return; }
  await executar(async () => {
    await AC.aplicarAjustes(R.mes, lista);
    await AC.decidirRevisao({ aprovadas: lista.map(s => s.id) });
    UI.rvSel = {}; UI.rvVal = {};
  }, `${rvQtd(n, 'ajuste aprovado', 'ajustes aprovados')} · só em ${mesCurto(R.mes)}`);
}
async function rvAgoraNao() {
  await executar(async () => { await AC.decidirRevisao({}); UI.rvSel = {}; UI.rvVal = {}; }, 'Nada foi alterado');
}
async function rvNova() {
  await executar(async () => {
    await stCarregar();
    try { await AC.garantirMeses(); } catch (e) { console.warn('[fluxo] garantirMeses', e); }
    await AC.novaRevisao();
    UI.rvSel = {}; UI.rvVal = {};
  }, 'Análise atualizada');
}
function rvDesfazer(id) { const mes = dadosRevisao().mes; return executar(() => AC.ajustarLinhaMes(mes, id, null), 'Voltou ao orçamento'); }

// ══ CAIXINHAS ════════════════════════════════════════════
const FINALIDADE_LABEL = { semanada: 'pagar as despesas variáveis da semana (o que sobrar, você guarda)', fixas: 'contas fixas do mês', faxineira: 'faxina',
  sazonais: 'gastos do ano, guardados todo mês', dividas: 'parcelas de dívidas', cartao: 'assinaturas e fatura do cartão',
  cursos: 'cursos e investimentos', reposicao: 'reposição de material', mei: 'imposto (DAS)', reserva: 'aplicações fora do plano' };
function telaCaixinhas() {
  if (pfTravada()) return cartaoPFBloqueado();
  const P = painel();
  const cxs = P.caixinhas.slice().sort((a, b) => (a.caixinha.finalidade === 'semanada' ? -1 : 0) - (b.caixinha.finalidade === 'semanada' ? -1 : 0)
    || (a.caixinha.finalidade === 'reserva' ? 1 : 0) - (b.caixinha.finalidade === 'reserva' ? 1 : 0) || b.meta - a.meta);
  // Resumo só das caixinhas de guardar (semanada = gastar; fixas = pagar contas)
  const g = cxs.filter(c => modoCaixinha(c.caixinha) === 'guardar' && c.meta > 0);
  const meta = g.reduce((t, c) => t + c.meta, 0), guardado = g.reduce((t, c) => t + Math.min(c.destinado, c.meta), 0);
  const falta = Math.max(0, meta - guardado);
  let h = titulo('Caixinhas', 'Cada caixinha é um orçamento: o gasto pertence a ela pela categoria, mesmo saindo direto da conta.\n\nSemanada: quanto ainda pode gastar na semana.\nContas (fixas, faxineira, MEI…): quanto falta pagar no mês. Pagar direto da conta não deixa nada devendo para a caixinha.\nJuntar (sazonais, cursos, reposição…): quanto falta destinar. Destinado = guardado na caixinha + gasto direto da conta nas categorias dela.\n\nNa caixinha = dinheiro separado nela de verdade (opcional).');
  if (g.length) h += `<div class="card"><div class="grid3">
      <div><span>Juntar no mês</span><b>${brlc(meta)}</b></div>
      <div><span>Destinado</span><b>${brlc(guardado)}</b></div>
      <div><span>Falta guardar</span><b class="${falta > 0.01 ? 't-alerta' : 't-ok'}">${falta > 0.01 ? brlc(falta) : '✓'}</b></div></div>
    ${barra(guardado, meta, falta > 0.01 ? 'andamento' : 'ok')}</div>`;
  h += cxs.length ? `<div class="cx-grid">${cxs.map(c => cartaoCaixinha(c, P)).join('')}</div>` : vazio('Nenhuma caixinha cadastrada (Ajustes › Contas e caixinhas).');
  return h;
}
// Cada caixinha responde uma pergunta:
//   semanada → quanto ainda posso gastar esta semana (não é para guardar)
//   fixas    → quanto falta pagar das contas do mês (o dinheiro pode sair direto da conta)
//   demais   → quanto falta guardar no mês
const modoCaixinha = cx => FX.modoCaixinha(cx);
const destaque = (valor, rotulo, cls) => `<div class="cx-v ${cls || ''}">${valor}</div><div class="muted xs">${rotulo}</div>`;
function cartaoCaixinha(c, P) {
  const cx = c.caixinha, modo = modoCaixinha(cx), sem = modo === 'semana';
  const aberto = UI.aberto[cx.id] != null ? UI.aberto[cx.id] : sem;
  const ano = c.anual;
  // Na caixinha = dinheiro separado de verdade (opcional: pagar/usar direto da conta também vale)
  const saldoHoje = `<div><span>Na caixinha${info('Dinheiro separado nela de verdade hoje. É opcional: o que você paga ou usa direto da conta também conta para esta caixinha.')}${c.conferido ? '' : ' <i class="t-alerta" title="não conferido com o banco">*</i>'}</span><b class="${c.saldoAtual < -0.01 ? 't-erro' : ''}">${brlc(c.saldoAtual)}</b></div>`;
  const deOnde = c.usado > 0.01 ? `<div class="muted xs cx-orig">${c.usadoDireto > 0.01 ? `${brlc(c.usadoDireto)} direto da conta` : ''}${c.usadoDireto > 0.01 && c.usadoDaCaixinha > 0.01 ? ' · ' : ''}${c.usadoDaCaixinha > 0.01 ? `${brlc(c.usadoDaCaixinha)} com o dinheiro da caixinha` : ''}</div>` : '';
  let topo, corpo, botao = '', erro = false;
  if (modo === 'semana') {
    const S = cx.entidade === P.entidade ? P.semanadas : FX.semanadas(cx.entidade, stCtx(UI.mes));
    const linhas = S ? S.linhas : [];
    const orc = FX.r2(linhas.reduce((t, l) => t + l.orcamento, 0)), gasto = S ? S.gasto : c.usado;
    const atual = linhas.find(l => l.atual);
    erro = atual ? atual.estourou : gasto > orc + 0.01;
    topo = atual ? (atual.estourou ? destaque(brl(atual.acima), 'acima esta semana', 't-erro') : destaque(brl(atual.podeGastar), 'pode gastar esta semana', 't-ok'))
      : gasto > orc + 0.01 ? destaque(brl(gasto - orc), 'acima no mês', 't-erro') : destaque(brl(orc - gasto), 'sobrou no mês');
    corpo = `<div class="grid3 cx-n">
        <div><span>Orçamento</span><b>${brlc(orc)}</b></div>
        <div><span>Gasto</span><b class="${gasto > orc + 0.01 ? 't-erro' : ''}">${brlc(gasto)}</b></div>
        <div><span>${gasto > orc + 0.01 ? 'Acima' : 'Sobra'}</span><b>${brlc(Math.abs(orc - gasto))}</b></div></div>
      ${orc > 0 ? barra(gasto, orc, gasto > orc + 0.01 ? 'erro' : gasto >= orc * 0.85 ? 'alerta' : 'ok') : ''}
      ${blocoSemanas(P, cx)}`;
  } else if (modo === 'contas') {
    // contas do mês: pago parcial com o resto dispensado vale o que foi pago;
    // sem conta no plano (ex.: assinaturas no cartão), vale a meta × o usado
    const comp = FX.composicao(cx, stCtx(UI.mes)).filter(x => x.status !== 'reprogramado');
    const pendentes = comp.filter(x => FX.PENDENTE(x.status));
    const semItens = !comp.length;
    const total = FX.r2(semItens ? c.meta : comp.reduce((t, x) => t + (x.status === 'dispensado' ? x.pago : x.previsto), 0));
    const pago = FX.r2(semItens ? c.usado : comp.reduce((t, x) => t + x.pago, 0));
    const falta = FX.r2(semItens ? Math.max(0, total - pago) : pendentes.reduce((t, x) => t + Math.max(0, x.previsto - x.pago), 0));
    const prox = pendentes.slice().sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1))[0];
    topo = falta > 0.01 ? destaque(brl(falta), 'falta pagar', 't-alerta') : total > 0 ? destaque('✓', 'contas do mês pagas', 't-ok') : destaque(brl(c.saldoAtual), 'na caixinha');
    corpo = `<div class="grid4 cx-n">
        <div><span>Contas do mês</span><b>${brlc(total)}</b></div>
        <div><span>Pago${info('Pago de qualquer jeito: direto da conta ou com o dinheiro da caixinha. Pagar direto da conta não deixa nada devendo para a caixinha.')}</span><b>${brlc(pago)}</b></div>
        <div><span>Falta pagar</span><b class="${falta > 0.01 ? 't-alerta' : ''}">${falta > 0.01 ? brlc(falta) : '✓'}</b></div>
        ${saldoHoje}</div>
      ${total > 0 ? barra(pago, total, falta > 0.01 ? 'andamento' : 'ok') : ''}${deOnde}
      ${prox ? `<div class="muted xs">Próxima: <b>${esc(prox.descricao)}</b> · ${dm(prox.vencimento)} · ${brlc(prox.previsto - prox.pago)}</div>` : ''}`;
    if (prox) botao = `<button class="btn mini" onclick="formExecutar('${prox.item.id}')">Pagar ${esc(prox.descricao)}</button>`;
  } else {
    const pend = P.acoes.filter(a => a.tipo === 'item' && a.item.tipo === 'aporte' && a.item.caixinhaId === cx.id);
    const reservar = pend.length ? `formExecutar('${pend[0].item.id}')` : `formTransferencia('${cx.entidade}', null, '${cx.id}')`;
    // contas com data dentro da caixinha de juntar (ex.: Consultoria na Sazonais): obrigatórias
    const contasCx = FX.composicao(cx, stCtx(UI.mes)).filter(x => FX.PENDENTE(x.status))
      .sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1));
    erro = c.estourou;
    topo = c.falta > 0.01 ? destaque(brl(c.falta), 'falta guardar', 't-alerta')
      : c.meta > 0 ? destaque('✓ ' + brl(c.destinado), 'destinado no mês', 't-ok') : destaque(brl(c.saldoAtual), 'na caixinha');
    corpo = `<div class="grid4 cx-n">
        <div><span>${ano ? 'Meta do mês' : 'Meta'}</span><b>${brlc(c.meta)}</b></div>
        <div><span>Destinado${info('Dinheiro do mês que já foi para esta finalidade:\nguardado na caixinha ' + brlc(c.transferido) + '\n+ gasto direto da conta nas categorias dela ' + brlc(c.usadoDireto) + '\n\nGastar direto da conta já conta: não precisa guardar de novo.')}</span><b>${brlc(c.destinado)}</b></div>
        <div><span>Usado</span><b class="${!ano && c.estourou ? 't-erro' : ''}">${brlc(c.usado)}</b></div>
        ${saldoHoje}</div>
      ${c.meta > 0 ? barra(c.destinado, c.meta, c.falta > 0.01 ? 'andamento' : 'ok') : ''}${deOnde}
      ${c.estourou && !ano ? `<div class="t-erro sm">Usou ${brl(c.acima)} além do planejado para esta caixinha.</div>` : ''}
      ${contasCx.length ? `<div class="cx-conta">${contasCx.map(x => `<div class="mini-l lnk-l" onclick="formItem('${x.item.id}')"><span><b>A pagar</b> · ${esc(x.descricao)}${info('Conta com data dentro desta caixinha: precisa ser paga. O resto da meta você guarda se sobrar.')}</span>
          <span class="muted">${x.vencimento < stHoje() ? 'venceu' : 'vence'} ${dm(x.vencimento)}</span><b class="${x.vencimento < stHoje() ? 't-erro' : 't-alerta'}">${brlc(x.previsto - x.pago)}</b></div>`).join('')}</div>` : ''}
      ${ano ? blocoAno(ano) : ''}`;
    if (c.falta > 0.01 || !c.meta) botao = `<button class="btn mini ${contasCx.length ? 'sec' : ''}" onclick="${reservar}">Guardar${c.falta > 0.01 && !contasCx.length ? ' ' + brlc(pend.length ? pend[0].item._falta : c.falta) : ''}</button>`;
    if (contasCx.length) botao = `<button class="btn mini" onclick="formExecutar('${contasCx[0].item.id}')">Pagar ${esc(contasCx[0].descricao)}</button>` + botao;
  }
  return `<section class="card cx ${erro ? 'cx-erro' : ''} ${ano ? 'cx-anual' : ''}" id="cx-${cx.id}">
    <div class="cx-h" onclick="toggleAberto('${cx.id}')">
      <div><h3>${esc(cx.nome)}${info(infoCaixinha(cx))}</h3></div>
      <div class="r">${topo}</div>
    </div>
    ${corpo}
    ${aberto ? detalheCaixinha(cx, c, ano) : ''}
    <div class="cx-b">
      ${botao}
      <button class="btn mini sec" onclick="formGasto('${cx.entidade}', '${cx.id}')">+ Gasto</button>
      <button class="btn mini sec" onclick="toggleAberto('${cx.id}')">${aberto ? 'Menos' : 'Detalhes'}</button>
    </div>
  </section>`;
}
// Caixinha anual (Sazonais, Cursos e investimentos): o ano ao lado do mês.
// A meta mensal é só o ritmo; há meses de guardar/usar mais, menos ou nada.
function blocoAno(a) {
  const cx = a.caixinha;
  const ritmo = Math.abs(a.ritmo) < 1 ? (a.planejadoAteAgora > 0 ? '<span class="pill ok">✓ em dia</span>' : '')
    : a.ritmo > 0 ? `<span class="pill ok">${brlc(a.ritmo)} adiantada</span>`
    : `<span class="pill alerta">${brlc(-a.ritmo)} atrás</span>`;
  const fechar = a.faltaGuardar <= 0.01 ? '<span class="pill ok">✓ meta guardada</span>'
    : a.mesesRestantes ? `<span class="pill">${brlc(a.sugestaoMes)}/mês p/ fechar</span>` : '';
  const txt = 'O valor do mês é só o ritmo: tem mês de guardar ou usar mais, menos ou nada. O que vale é o ano.'
    + '\n\nMédia: ' + brlc(a.mediaMes) + '/mês' + (Math.abs(a.somaMetas - a.metaAnual) >= 1 ? ' (o plano mês a mês soma ' + brlc(a.somaMetas) + ')' : '') + '.'
    + '\nDestinado: guardado na caixinha ' + brlc(a.guardado) + ' + gasto direto da conta nas categorias dela ' + brlc(a.usadoDireto) + '.'
    + '\nAdiantada / atrás: destinado × o que o plano previa até hoje (' + brlc(a.planejadoAteAgora) + ').'
    + (a.mesesRestantes ? '\nPara fechar: quanto destinar por mês nos ' + a.mesesRestantes + ' meses que faltam (contando este).' : '')
    + '\nPode usar: meta do ano − usado.';
  return `<div class="cx-ano" onclick="event.stopPropagation()">
    <div class="cx-ano-h"><b>No ano</b><span class="muted xs">${nomeMesC(a.ciclo.inicio)} → ${nomeMesC(a.ciclo.fim)}</span>${info(txt)}
      <button class="lnk sm" onclick="formMetaAnual('${cx.id}')">Ajustar meta</button></div>
    <div class="grid4">
      <div><span>Meta do ano</span><b>${brlc(a.metaAnual)}</b></div>
      <div><span>Destinado</span><b>${brlc(a.destinado)}</b></div>
      <div><span>Usado</span><b>${brlc(a.usado)}</b></div>
      <div><span>Pode usar</span><b class="${a.estourou ? 't-erro' : ''}">${brlc(a.restaGastar)}</b></div>
    </div>
    ${barra(a.destinado, a.metaAnual, a.faltaGuardar <= 0.01 ? 'ok' : 'andamento')}
    ${ritmo || fechar ? `<div class="pills">${ritmo}${fechar}</div>` : ''}
  </div>`;
}
function detalheAno(a) {
  const linhas = a.meses.filter(x => !x.antes).map(x => `
    <div class="ano-m ${x.atual ? 'atual' : ''} ${x.passado ? 'passado' : ''}">
      <span class="ano-mes">${nomeMesC(x.mes)}${x.atual ? ' ·' : ''}</span>
      <span><small>meta</small>${x.meta ? brlc(x.meta) : '—'}${x.fonte === 'modelo' ? '<i>*</i>' : ''}</span>
      <span><small>destinado</small>${x.destinado ? brlc(x.destinado) : x.passado || x.atual ? brlc(0) : '—'}</span>
      <span><small>usado</small>${x.usado ? brlc(x.usado) : x.passado || x.atual ? brlc(0) : '—'}</span>
    </div>`).join('');
  const temModelo = a.meses.some(x => x.fonte === 'modelo');
  let h = `<div class="sub-t">Mês a mês${temModelo ? info('* = mês ainda não criado: meta vinda do modelo. Para mudar a meta de um mês, edite no Plano daquele mês.') : ''}</div><div class="ano-lista">${linhas}</div>`;
  if (a.categorias.length) {
    const comOrc = a.categorias.some(c => c.anual);
    h += `<div class="sub-t">${comOrc ? 'Orçamento do ano por finalidade' : 'Usado no ano por categoria'}</div>${a.categorias.map(c => {
      const nv = c.anual && c.usado > c.anual ? 'erro' : c.anual && c.usado >= c.anual * 0.85 ? 'alerta' : 'ok';
      return `<div class="mini-l"><span>${esc(c.nome)}</span><span class="muted">${brlc(c.usado)}${c.anual ? ' / ' + brlc(c.anual) : ''}</span>
        <b class="t-${nv}">${c.anual ? (c.usado > c.anual ? brlc(c.usado - c.anual) + ' acima' : 'resta ' + brlc(c.anual - c.usado)) : ''}</b></div>`; }).join('')}
      ${a.caixinha.finalidade === 'sazonais' ? `<div class="cx-links"><button class="lnk sm" onclick="formConfig()">Editar orçamento por finalidade</button></div>` : ''}`;
  }
  return h;
}

// Semanada: semana a semana, com a atual em destaque
function blocoSemanas(P, cx) {
  const s = cx.entidade === P.entidade ? P.semanadas : FX.semanadas(cx.entidade, stCtx(UI.mes));
  if (!s) return '';
  return `<div class="semanas">${s.linhas.map(l => {
    const nivel = l.estourou ? 'erro' : l.orcamento > 0 && l.gasto >= l.orcamento * 0.85 ? 'alerta' : l.gasto > 0 ? 'ok' : 'neutro';
    return `<div class="sem ${l.atual ? 'atual' : ''} ${l.passada ? 'passada' : ''}" role="button" tabindex="0" aria-label="Detalhes da semana ${l.semana.n}"
      onclick="detalheSemana('${cx.entidade}', ${l.semana.n})" onkeydown="if(event.key==='Enter')detalheSemana('${cx.entidade}', ${l.semana.n})">
      <div class="sem-h"><b>S${l.semana.n}</b><span class="muted">${l.semana.label}${l.atual ? ' · esta semana' : ''}</span>
        <span class="sem-st t-${nivel}">${l.estourou ? brlc(l.acima) + ' acima' : l.gasto > 0 || l.atual || l.passada ? 'sobra ' + brlc(l.podeGastar) : 'previsto'}</span></div>
      <div class="sem-v"><span>gasto <b>${brlc(l.gasto)}</b> de ${brlc(l.orcamento)}</span></div>
      ${barra(l.gasto, l.orcamento, nivel)}
    </div>`; }).join('')}</div>`;
}
// Detalhes de uma semana (abre ao tocar na semana): categorias, atendimentos,
// gastos e reservas. Folha comum: só fecha no botão ou Esc.
function detalheSemana(ent, n) {
  const s = FX.semanadas(ent, stCtx(UI.mes));
  const l = s && s.linhas.find(x => x.semana.n === n);
  if (!l) return;
  const cx = s.caixinha;
  const cats = Object.entries(l.porCategoria).sort((a, b) => b[1] - a[1]);
  const lista = (arr, vazio, fn) => arr.length ? arr.map(fn).join('') : `<div class="muted sm">${vazio}</div>`;
  const gastos = l.gastos.slice().sort((a, b) => (a.data < b.data ? -1 : 1));
  abrirModal(`<h2>S${n} · ${l.semana.label}</h2>
    <div class="grid3 sem-g">
      <div><span>Orçamento</span><b>${brlc(l.orcamento)}</b></div>
      <div><span>Gasto</span><b>${brlc(l.gasto)}</b></div>
      <div><span>${l.estourou ? 'Acima' : 'Sobra'}</span><b class="t-${l.estourou ? 'erro' : 'ok'}">${brlc(l.estourou ? l.acima : l.podeGastar)}</b></div>
    </div>
    ${l.atendimentos ? `<div class="mini-l"><span>Atendimentos</span><span class="muted">${l.atendimentos}</span><b>${l.custoPorAtendimento ? brlc(l.custoPorAtendimento) + '/atend.' : ''}</b></div>` : ''}
    <div class="sub-t">Por categoria</div>
    ${lista(cats, 'Nenhum gasto nesta semana.', ([k, v]) => `<div class="mini-l"><span>${esc(k)}</span><span></span><b>${brlc(v)}</b></div>`)}
    ${gastos.length ? `<div class="sub-t">Gastos</div>${gastos.map(m => `<div class="mini-l lnk-l" onclick="formMov('${esc(m.key)}')"><span>${dm(m.data)} · ${esc(m.descricao || m.categoria)}</span><span></span><b>${brlc(m.valor)}</b></div>`).join('')}` : ''}
    ${l.reservas.length ? `<div class="sub-t">Na caixinha</div>${l.reservas.map(m => `<div class="mini-l lnk-l" onclick="formMov('${esc(m.key)}')"><span>${dm(m.data)} · ${esc(m.descricao || 'Transferência')}</span><span></span><b>${brlc(m.valor)}</b></div>`).join('')}` : ''}
    <button class="btn ghost" onclick="fecharModal()">Fechar</button>`);
}
function detalheCaixinha(cx, c, ano) {
  const ctx = stCtx(UI.mes);
  let h = '';
  const comp = FX.composicao(cx, ctx);
  if (comp.length) {
    h += `<div class="sub-t">Contas</div><div class="lista-c">${comp.map(x => `
      <div class="lc st-${x.status}">
        <div class="lc-m" onclick="formItem('${x.item.id}')"><div class="lc-t">${esc(x.descricao)}</div>
          <div class="lc-s">vence ${dm(x.vencimento)}${x.pago ? ` · pago ${brlc(x.pago)} em ${dm(x.dataPagamento)}` : ''}${x.diferenca && x.status !== 'dispensado' && !FX.PENDENTE(x.status) ? ` · <span class="${x.diferenca > 0 ? 't-erro' : 't-ok'}">${x.diferenca > 0 ? '+' : ''}${brlc(x.diferenca)}</span>` : ''}${FX.PENDENTE(x.status) && x.pago > 0.01 ? ` · <button class="lnk xs" onclick="event.stopPropagation();acSoIsso('${x.item.id}')">só isso este mês</button>` : ''}</div></div>
        <div class="lc-v">${brlc(x.previsto)}${chip(x.status, 'pagamento')}</div>
        ${FX.PENDENTE(x.status) ? `<button class="btn mini" onclick="formExecutar('${x.item.id}')">Pagar</button>` : '<span class="mini-sp">✓</span>'}
      </div>`).join('')}</div>`;
  }
  if (ano) h += detalheAno(ano);
  if (c.usos.length && cx.finalidade !== 'semanada') {
    h += `<div class="sub-t">Usado neste mês${info('Tudo o que pertence a esta caixinha no mês, pela categoria ou pela conta do plano — saindo dela ou direto da conta.')}</div>${c.usos.map(m => `<div class="mini-l" onclick="formMov('${esc(m.key)}')"><span>${dm(m.data)} · ${esc(m.descricao || m.categoria)}<small class="muted"> · ${esc(m.categoria)} · ${m.valorDireto > 0.01 && m.valorDaCaixinha > 0.01 ? 'parte da caixinha' : m.valorDaCaixinha > 0.01 ? 'da caixinha' : m.pagoPelaPJ ? 'pago pela PJ' : 'direto da conta'}</small></span><span></span><b>${brl(m.valor)}</b></div>`).join('')}`;
  }
  if (c.saldoInicio) h += `<div class="mini-l"><span>Sobrou de meses anteriores</span><span></span><b>${brl(c.saldoInicio)}</b></div>`;
  h += `<div class="cx-links"><button class="lnk sm" onclick="formConciliar('${cx.id}')">Conferir saldo com o banco</button>
    <button class="lnk sm" onclick="formTransferencia('${cx.entidade}', '${cx.id}')">Tirar dinheiro (resgate)</button></div>`;
  return h;
}

// ══ MOVIMENTOS ═══════════════════════════════════════════
function segMovs() {
  return `<div class="seg sub">${[['movs', 'Lançamentos'], ['conciliar', 'Conferir com o banco']].map(([k, l]) =>
    `<button class="${UI.tab === k ? 'on' : ''}" onclick="go('${k}')">${l}</button>`).join('')}</div>`;
}
function telaMovs() {
  let h = segMovs();
  if (pfTravada()) return h + cartaoPFBloqueado();
  const ent = UI.ent;
  const movs = stMovs().filter(m => m.entidade === ent && FX.mesDe(m.data) === UI.mes);
  const f = UI.movFiltro;
  const filt = movs.filter(m => f === 'todos' ||
    (f === 'entradas' && m.natureza === 'entrada') || (f === 'saidas' && m.natureza === 'saida') ||
    (f === 'transf' && (m.natureza === 'transferencia' || m.natureza === 'ajuste')) ||
    (f === 'pendente' && !m.realizado) || (f === 'naoconc' && m.realizado && !m.conciliado && m.afetaSaldo))
    .sort((a, b) => b.data.localeCompare(a.data));
  const real = movs.filter(m => m.realizado);
  const ent$ = real.filter(m => m.natureza === 'entrada').reduce((t, m) => t + m.valor, 0);
  const sai$ = real.filter(m => m.natureza === 'saida' && m.afetaSaldo).reduce((t, m) => t + m.valor, 0);
  const tr$ = real.filter(m => m.natureza === 'transferencia').reduce((t, m) => t + m.valor, 0);
  h += `<div class="card"><div class="grid3"><div><span>Entrou</span><b class="pos">${brl(ent$)}</b></div>
    <div><span>Saiu</span><b>${brl(sai$)}</b></div><div><span>Entre contas${info('Aportes, resgates e fatura do cartão são transferências — não contam como gasto.')}</span><b class="muted">${brl(tr$)}</b></div></div></div>
    <div class="chips">${[['todos', 'Todos'], ['saidas', 'Saídas'], ['entradas', 'Entradas'], ['transf', 'Transferências'],
      ['pendente', 'Previstos'], ['naoconc', 'Não conferidos']].map(([k, l]) =>
      `<button class="${f === k ? 'on' : ''}" onclick="UI.movFiltro='${k}';render()">${l}</button>`).join('')}</div>`;
  if (!filt.length) return h + `<div class="card">${vazio('Nada neste mês.')}</div>`;
  let dia = null, bloco = [];
  const blocos = [];
  filt.forEach(m => { if (m.data !== dia) { if (bloco.length) blocos.push([dia, bloco]); dia = m.data; bloco = []; } bloco.push(m); });
  if (bloco.length) blocos.push([dia, bloco]);
  return h + blocos.map(([d, arr]) => `<div class="dia-t">${d === stHoje() ? 'Hoje' : dm(d)}</div><div class="card lista">${arr.map(linhaMov).join('')}</div>`).join('');
}

function linhaMov(m) {
  const sinal = m.natureza === 'entrada' ? 1 : m.natureza === 'saida' ? -1 : 0;
  let tit = m.descricao || m.categoria;
  let sub = [];
  if (m.natureza === 'transferencia' || m.natureza === 'ajuste') {
    tit = m.natureza === 'ajuste' ? 'Ajuste de conciliação' : ({ aporte: 'Reserva em caixinha', resgate: 'Resgate de caixinha', fatura: 'Pagamento de fatura', entre_contas: 'Transferência' }[m.tipoTransf] || 'Transferência');
    sub.push(`${m.contaId ? nomeConta(m.contaId) : '—'} → ${m.destinoId ? nomeConta(m.destinoId) : '—'}`);
    if (m.descricao) sub.push(m.descricao);
  } else {
    sub.push(m.categoria);
    if (m.caixinhaId && m.caixinhaId !== m.contaId) sub.push(nomeConta(m.caixinhaId) + (m.caixinhaAuto ? ' (auto)' : ''));
    else if (m.contaId) sub.push(nomeConta(m.contaId));
    if (m.pagoPelaPJ) sub.push('pago pela conta PJ');
    if (m.classe === 'prolabore') sub.push('pró-labore');
  }
  const tags = [!m.realizado ? '<span class="chip st-futuro">previsto</span>' : '',
    m.conciliado ? '<span class="chip ok">conferido</span>' : '',
    m.planoItemId ? `<span class="chip">no plano${m.autoVinculo ? ' · auto' : ''}</span>` : ''].join('');
  return `<div class="mv ${m.realizado ? '' : 'prev'}" onclick="formMov('${esc(m.key)}')">
    <div class="it-m"><div class="it-t">${esc(tit)}</div><div class="it-s">${esc(sub.filter(Boolean).join(' · '))}</div>${tags ? `<div>${tags}</div>` : ''}</div>
    <div class="mv-v ${sinal > 0 ? 'pos' : ''}">${sinal ? brl(sinal * m.valor, true) : brl(m.valor)}</div></div>`;
}

// ══ CONFERIR COM O BANCO ═════════════════════════════════
function telaConciliar() {
  if (UI.extrato) return telaExtrato();
  let h = segMovs();
  if (pfTravada()) return h + cartaoPFBloqueado();
  const ent = UI.ent, ctx = stCtx(UI.mes), P = painel();
  h += `<section class="card passos"><h3>Extrato do banco${info('1. Registre no dia a dia (ou não): o plano funciona sem extrato.\n2. Importe o extrato — parcial ou do mês inteiro. O que já foi registrado só é conferido, nada é duplicado.\n3. Confira o saldo de cada conta com o app do banco.')}</h3>
      <button class="btn" onclick="formExtrato()">⇪ Importar extrato (OFX ou CSV)</button>
    </section>`;

  const contas = P.resumo.saldos.filter(s => s.conta.tipo !== 'caixinha');
  h += `<div class="sec-t">Contas</div><div class="card lista">${contas.map(s => linhaConta(s)).join('') || vazio('Nenhuma conta.')}</div>`;
  const cxs = P.resumo.saldos.filter(s => s.conta.tipo === 'caixinha');
  if (cxs.length) {
    const nc = cxs.filter(s => !s.conferido).length;
    h += `<details class="card det" ${UI.aberto.cxConf ? 'open' : ''} ontoggle="UI.aberto.cxConf=this.open"><summary><b>Caixinhas</b> <span class="muted sm">${cxs.length}${nc ? ` · <span class="t-alerta">${nc} sem saldo conferido</span>` : ''}</span></summary>
      <div class="lista">${cxs.map(s => linhaConta(s, true)).join('')}</div></details>`;
  }

  // Para organizar: o que o sistema não conseguiu decidir sozinho
  const semCx = (P.acoes.find(a => a.tipo === 'classificar') || {}).movs || [];
  if (semCx.length) h += `<div class="sec-t">Saídas sem categoria <span class="cnt">${semCx.length}</span>${info('Toque e escolha a categoria. Caixinha é opcional: saída pode sair direto da conta.')}</div>
    <div class="card lista">${semCx.slice(0, 40).map(linhaMov).join('')}</div>`;
  if (ent === 'PJ') {
    const venc = (P.acoes.find(a => a.tipo === 'clientes') || {}).lista || [];
    if (venc.length) h += `<div class="sec-t">Clientes sem confirmar <span class="cnt">${venc.length}</span>${info('A data passou e ainda estão como “Previsto”. Confirme só o que entrou de verdade (ou importe o extrato).')}</div>
      <div class="card lista">${venc.slice(0, 30).map(m => `<div class="ct"><div class="it-m"><div class="it-t">${esc(m.cliente || m.descricao)}</div>
        <div class="it-s">${esc(m.tipoEntrada)} · venceu ${dm(m.data)}${m.dataServ ? ' · atendimento ' + dm(m.dataServ) : ''}</div></div>
        <div class="it-v">${brl(m.valor)}</div><button class="btn mini" onclick="formConfirmar('${m.id}')">Recebi</button></div>`).join('')}</div>`;
  }
  const im = FX.itensDoMes(ST.itens, UI.mes, ctx.movs, ctx.hoje, ctx.cfg);
  const dvSemItem = ST.dividas.filter(d => d.entidade === ent && d.ativa !== false && d.situacao === 'no_plano' &&
    stPlano(UI.mes) && !im.some(i => i.dividaId === d.id) && !(d.parcelasRestantes === 0));
  if (dvSemItem.length) h += `<div class="sec-t">Dívidas sem parcela no mês${info('Estão no plano, mas não têm parcela neste mês. Confira se terminou ou se a vigência precisa ser estendida.')}</div><div class="card lista">${dvSemItem.map(d =>
    `<div class="ct" onclick="formDivida('${d.id}')"><div class="it-m"><div class="it-t">${esc(d.nome)}</div><div class="it-s">conferir vigência</div></div></div>`).join('')}</div>`;
  const naoConc = ctx.movs.filter(m => m.entidade === ent && FX.mesDe(m.data) === UI.mes && m.realizado && !m.conciliado && m.afetaSaldo).length;
  if (naoConc) h += `<button class="outra" onclick="UI.movFiltro='naoconc';go('movs')"><span>${naoConc} lançamento${naoConc > 1 ? 's' : ''} do mês ainda sem extrato</span><span class="muted">ver ›</span></button>`;
  return h;
}
function linhaConta(s, caixinha) {
  const c = s.conta;
  const { ult, dif } = conferenciaConta(c, stCtx(UI.mes));
  return `<div class="ct conta">
    <div class="it-m"><div class="it-t">${esc(c.nome)}</div>
      <div class="it-s">${s.conferido ? `${Math.abs(dif) > 0.004 ? `<span class="neg">Diferença de ${brl(dif)}</span>` : '<span class="t-ok">✓ conferido</span>'} ${ult ? 'em ' + dm(ult.data) : ''}` : `<span class="t-alerta">saldo não conferido</span> · só movimentos desde ${dm(s.desde) || 'o início'}`}</div></div>
    <div class="it-v ${s.saldo < 0 && c.tipo !== 'cartao' ? 'neg' : ''}">${brl(s.saldo)}${c.tipo === 'cartao' && s.saldo < 0 ? '<small>fatura aberta</small>' : ''}</div>
    <div class="ct-b">${c.tipo === 'cartao' && s.saldo < 0 ? `<button class="btn mini" onclick="formFatura('${c.id}')">Pagar fatura</button>` : ''}
      ${!caixinha && c.tipo !== 'especie' ? `<button class="btn mini sec" onclick="formExtrato('${c.id}')">Importar extrato</button>` : ''}
      <button class="btn mini sec" onclick="formConciliar('${c.id}')">Conferir saldo</button></div>
  </div>`;
}

// Revisão do extrato: separado pelo que precisa de você
const GRUPO_EX = [
  ['decidir', 'Precisa de você', 'Linhas novas que o sistema não reconheceu.'],
  ['sugerido', 'Novos, já sugeridos', 'Reconhecidos pelo plano, pelo nome ou por importações anteriores — confira.'],
  ['interno', 'Transferências entre as suas contas', 'Não são gasto nem receita.'],
  ['conciliar', 'Já registrados', 'Serão só conferidos — nada é criado de novo.'],
  ['estorno', 'Saiu e voltou', 'Mesmo valor devolvido: os dois são ignorados.'],
  ['duplicada', 'Já importados antes', 'Ignorados para não duplicar.'],
];
function grupoExtrato(p) {
  if (p.acao === 'conciliar' || p.acao === 'duplicada' || p.acao === 'estorno') return p.acao;
  if (p.decisao === 'transferencia' && (p.interno || p.auto)) return 'interno';
  return p.auto ? 'sugerido' : 'decidir';
}
function telaExtrato() {
  const x = UI.extrato, conta = stConta(x.contaId);
  x.propostas.forEach(p => { if (!p.grupo) p.grupo = grupoExtrato(p); });
  const opcoesDecisao = p => [['conciliar', 'Já lançado — conferir', !!p.match], ['prolabore', 'Pró-labore (PJ → PF)', (conta.entidade === 'PJ' && p.linha.valor < 0) || (conta.entidade === 'PF' && p.linha.valor > 0)], ['gasto', conta.entidade === 'PJ' ? 'Gasto da empresa' : 'Novo gasto', p.linha.valor < 0],
    ['pessoal', 'Gasto pessoal pago pela PJ', conta.entidade === 'PJ' && p.linha.valor < 0],
    ['cliente', 'Pagamento de cliente (já lançado)', conta.entidade === 'PJ' && p.linha.valor > 0 && (p.candidatos || []).length],
    ['receita', conta.entidade === 'PJ' ? 'Nova receita (não estava prevista)' : 'Nova entrada', p.linha.valor > 0], ['transferencia', 'Transferência interna', true], ['ignorar', 'Ignorar', true]]
    .filter(o => o[2]).map(([v, l]) => `<option value="${v}" ${p.decisao === v ? 'selected' : ''}>${l}</option>`).join('');
  const cartao = (p, k) => `<div class="card ex ${p.acao}">
      <div class="row ex-h"><span>${dm(p.linha.data)} · ${esc(p.linha.descricao || '(sem descrição)')}</span><b class="${p.linha.valor > 0 ? 'pos' : ''}">${brl(p.linha.valor, true)}</b></div>
      ${p.match ? `<div class="muted sm">≈ ${esc(p.match.descricao || p.match.categoria)} · ${dm(p.match.data)}${p.viraRealizado ? ' · <b>previsto → será confirmado</b>' : ''}</div>` : ''}
      ${p.auto ? `<div class="muted sm">${autoTag({ regra: 'aprendido', plano: 'do plano', palavra: 'pela descrição', nome: 'pelo nome', valor: 'pelo valor', ia: p.iaConf === 'baixa' ? 'IA · confira' : 'pela IA' }[p.auto])} ${p.planoItemId && stItem(p.planoItemId) ? esc(FX.nomeItem(stItem(p.planoItemId))) : ''}${p.auto === 'ia' && p.iaMotivo ? info(p.iaMotivo) : ''}</div>` : ''}
      ${p.acao === 'estorno' ? `<div class="muted sm">${autoTag('devolvido')} ${p.linha.valor < 0 ? 'voltou' : 'devolução de'} ${brl(Math.abs(p.par.valor))} em ${dm(p.par.data)}${info('Os dois se anulam e serão ignorados.')}</div>` : ''}
      ${p.acao === 'duplicada' ? `<div class="muted sm">${p.ignoradaAntes ? 'ignorado antes' : 'já importado'}</div>` : `
      <select class="fi sm" onchange="exDecisao(${k}, this.value)">${opcoesDecisao(p)}</select>
      ${p.decisao === 'cliente' ? (() => {
        const c = (p.candidatos || []).find(y => String(y.id) === String(p.entryId));
        const dif = c ? FX.r2(Math.abs(p.linha.valor) - c.valor) : 0;
        return `<input class="fi sm" placeholder="Buscar cliente…" value="${esc(p.busca || '')}" oninput="exBuscaCliente(${k}, this.value)">
        <select class="fi sm" id="ex-cli-${k}" onchange="UI.extrato.propostas[${k}].entryId=this.value;render()">${opcoesCliente(p)}</select>
        <div class="muted sm">${!c ? '' : c.recebido ? `só conferir${Math.abs(dif) >= 0.01 ? ' · valor diferente' : ''}${info('Já estava como recebido no Financeiro: só será conferido.' + (Math.abs(dif) >= 0.01 ? ' Valor lançado: ' + brl(c.valor) + ' — fica anotado para conferir.' : ''))}`
          : Math.abs(dif) < 0.01 ? `confirma recebimento${info('Previsto → realizado, sem criar receita nova.')}`
          : dif < 0 ? `parcial · falta ${brl(-dif)}${info(brl(Math.abs(p.linha.valor)) + ' fica como recebido e ' + brl(-dif) + ' continua previsto.')}`
          : `+${brl(dif)} a mais${info('O recebimento é confirmado com o valor do extrato.')}`}
          ${p.auto === 'regra' ? ' · pagador conhecido' : ''}</div>`; })() : ''}
      ${p.decisao === 'prolabore' ? `<select class="fi sm" onchange="UI.extrato.propostas[${k}].planoItemId=this.value">
          ${AC.itensProlaboreDoMes(FX.mesDe(p.linha.data)).map(i => `<option value="${i.id}" ${p.planoItemId === i.id ? 'selected' : ''}>Conta para: ${esc(FX.nomeItem(i))} — falta ${brl(i._falta)}</option>`).join('')}
          <option value="" ${!p.planoItemId ? 'selected' : ''}>Fora do plano (pró-labore extra)</option></select>
        <div class="muted sm">PJ → sua conta pessoal${info('Não é despesa da empresa. Pagamentos soltos vão somando na parcela até completar.')}</div>` : ''}
      ${p.decisao === 'pessoal' ? `<select class="fi sm" onchange="UI.extrato.propostas[${k}].categoria=this.value"><option value="">Categoria pessoal…</option>${optCategorias('PF', p.categoria)}</select>
        <div class="muted sm">PJ → pessoal${info('Sai da conta PJ, não conta como despesa da empresa e entra no seu pessoal.')}</div>` : ''}
      ${p.decisao === 'gasto' || p.decisao === 'receita' ? `<select class="fi sm" onchange="exCategoria(${k}, this.value)">
        ${p.decisao === 'receita' && conta.entidade === 'PF' ? (ST.cfg || FX_MODELO.config).categorias.receitasPF.map(c => `<option ${p.categoria === c ? 'selected' : ''}>${c}</option>`).join('')
          : p.decisao === 'receita' ? '<option>Extrato</option>' : `<option value="">Categoria…</option>${optCategorias(conta.entidade, p.categoria)}`}</select>` : ''}
      ${p.decisao === 'gasto' ? `<select class="fi sm" id="ex-cx-${k}" onchange="UI.extrato.propostas[${k}].caixinhaId=this.value">${optContas(conta.entidade, ['caixinha'], p.caixinhaId, 'Sem caixinha')}</select>` : ''}
      ${p.decisao === 'gasto' && p.planoItemId && stItem(p.planoItemId) ? `<div class="muted sm">paga a conta <b>${esc(FX.nomeItem(stItem(p.planoItemId)))}</b>${info('Esta linha vai dar baixa nessa conta do plano.')} <button class="lnk sm" onclick="UI.extrato.propostas[${k}].planoItemId='';render()">não é essa</button></div>` : ''}
      ${p.decisao === 'transferencia' ? `<select class="fi sm" onchange="UI.extrato.propostas[${k}].destinoId=this.value"><option value="">${p.linha.valor > 0 ? 'Veio de…' : 'Foi para…'}</option>${optContas(conta.entidade, ['caixinha', 'cartao', 'corrente', 'especie'], p.destinoId).replace(`value="${conta.id}"`, `value="${conta.id}" disabled`)}${!ST.contas.some(c => c.entidade === conta.entidade && c.finalidade === 'reserva') ? `<option value="${AC.RESERVA_NOVA}" ${p.destinoId === AC.RESERVA_NOVA ? 'selected' : ''}>Reserva Inter (não distribuída) — será criada</option>` : ''}</select>
        ${p.interno ? `<div class="muted sm">movimento interno${info('Entre a conta e as caixinhas do banco: não é gasto nem receita (só mantém o saldo da conta igual ao do banco).')}</div>` : ''}` : ''}`}
    </div>`;
  let h = `<div class="toolbar"><button class="lnk" onclick="UI.extrato=null;render()">‹ Cancelar importação</button><b>${esc(conta.nome)}</b></div>
    <div class="card"><div class="muted sm">${esc(x.info || '')}</div>
      <div class="ex-resumo">${GRUPO_EX.map(([g, t]) => { const n = x.propostas.filter(p => p.grupo === g).length;
        return n ? `<span class="ex-cnt g-${g}"><b>${n}</b> ${t.toLowerCase()}</span>` : ''; }).join('')}</div>
      ${x.ia ? `<div class="ia-st ia-${x.ia.estado}">${x.ia.estado === 'lendo' ? `<span class="ia-pulso"></span>IA lendo ${x.ia.n} linha${x.ia.n === 1 ? '' : 's'}…`
        : x.ia.estado === 'ok' ? `IA sugeriu ${x.ia.n} linha${x.ia.n === 1 ? '' : 's'} · confira${info('A IA só preenche o que as regras não reconheceram. Nada é gravado até você aplicar; o que você confirmar vira regra.')}`
        : x.ia.estado === 'sem-chave' ? `IA desligada${info('Falta a chave da Claude: ⚙️ no Financeiro › Claude IA.')}`
        : `IA indisponível${info(x.ia.erro || '')} <button class="lnk sm" onclick="iaExtrato()">tentar de novo</button>`}</div>` : ''}</div>`;
  GRUPO_EX.forEach(([g, t, d]) => {
    const idx = x.propostas.map((p, k) => k).filter(k => x.propostas[k].grupo === g);
    if (!idx.length) return;
    const recolhido = ['conciliar', 'estorno', 'duplicada'].includes(g);
    const corpo = idx.map(k => cartao(x.propostas[k], k)).join('');
    h += recolhido
      ? `<details class="ex-g" ${UI.aberto['ex-' + g] ? 'open' : ''} ontoggle="UI.aberto['ex-${g}']=this.open"><summary class="sec-t">${t} <span class="cnt">${idx.length}</span>${info(d)}</summary>${corpo}</details>`
      : `<div class="sec-t">${t} <span class="cnt">${idx.length}</span>${info(d)}</div>${corpo}`;
  });
  return h + `<div class="aplicar"><div class="aplicar-l"><button class="btn" onclick="acAplicarExtrato()">Aplicar ${x.propostas.length} linhas</button>${info('O que você decidir vira regra: na próxima importação essas descrições já vêm preenchidas.')}</div></div>`;
}

// Opções do seletor de recebimentos: filtra pela busca; sem busca mostra os 80 mais prováveis
function opcoesCliente(p) {
  const termos = FX.tokensNome(p.busca || '');
  let lista = (p.candidatos || []);
  if (termos.length) lista = lista.filter(x => { const n = FX.tokensNome(x.cliente).join(' '); return termos.every(t => n.includes(t)); });
  const sel = lista.find(x => String(x.id) === String(p.entryId)) || (p.candidatos || []).find(x => String(x.id) === String(p.entryId));
  const vis = lista.slice(0, termos.length ? 200 : 80);
  if (sel && !vis.includes(sel)) vis.unshift(sel);
  return vis.map(x => `<option value="${esc(x.id)}" ${String(x.id) === String(p.entryId) ? 'selected' : ''}>${esc(x.cliente)} · ${esc(x.tipo)} · ${dm(x.data)}/${String(x.data).slice(2, 4)} · ${brl(x.valor)} · ${x.recebido ? 'recebido' : 'previsto'}</option>`).join('')
    || '<option value="">Nenhum recebimento com esse nome</option>';
}

// ══ MAIS / AJUSTES ═══════════════════════════════════════
const itemMenu = (t, d, fn, ico) => `<button class="aj" onclick="${fn}">${ico ? ICO[ico] : ''}<span><b>${t}</b><span>${d}</span></span><i>›</i></button>`;
function telaMais() {
  return titulo('Mais') + `<div class="card lista">
    ${itemMenu('Revisão da semana', 'PF + PJ: o que mudou e o que ajustar no mês', "go('revisao')", 'rev')}
    ${itemMenu('Previsão da PJ', 'Agendado na PJ × o que o orçamento precisa, 4 meses', "go('previsao')", 'prev')}
    ${itemMenu('Calendário', 'Saldo dia a dia até o mês que vem · simular uma compra', "go('calendario')", 'cal')}
    ${itemMenu('Plano do mês', 'Saldo, compromissos e previsão do mês', "go('plano')", 'plano')}
    ${itemMenu('Movimentos', 'Todos os lançamentos do mês', "go('movs')", 'setas')}
    ${itemMenu('Conferir com o banco', 'Importar extrato e conferir saldos', "go('conciliar')", 'banco')}
    ${itemMenu('Dívidas', 'Parcelas planejadas e simulação de quitação', "go('dividas')", 'cartao')}
    ${ORC.ativo(ST.cfg, FX.mesDe(stHoje())) ? '' : itemMenu('Modelo do planejamento', 'Base para criar os próximos meses', "UI.modelo=true;go('plano')", 'plano')}
    ${itemMenu('Hoje · visão anterior', 'Resumo dos lançamentos', "go('inicio')", 'casa')}
    ${itemMenu('Orçamento', 'Planejamento de receitas, despesas e reservas', "go('orcamento')", 'ajuste')}
  </div>${telaAjustes(true)}`;
}
function telaAjustes(dentroDoMais) {
  const iAj = 'Modelo inicial: ' + FX_MODELO.fonte + '. Diagnóstico da planilha em fluxo/DIAGNOSTICO.md.';
  return (dentroDoMais ? `<div class="sec-t">Ajustes${info(iAj)}</div>` : titulo('Ajustes', iAj)) + `<div class="card lista">
    ${itemMenu('Contas e caixinhas', 'Inter PF/PJ, caixinhas, cartões, contas antigas', "UI.aberto.contas=!UI.aberto.contas;render()")}
    ${UI.aberto.contas ? listaContas() : ''}
    ${!dentroDoMais && !ORC.ativo(ST.cfg, FX.mesDe(stHoje())) ? itemMenu('Modelo do planejamento', 'Base para criar os próximos meses', "UI.modelo=true;go('plano')") : ''}
    ${itemMenu('Categorias', 'Criar e organizar as categorias de saídas', 'formCategorias()')}
    ${itemMenu('Semanas e sazonais', 'Datas das semanas, orçamento anual das sazonais', 'formConfig()')}
    ${itemMenu('Histórico de alterações', 'Tudo o que foi gravado pelo fluxo', 'verLog()')}
    ${itemMenu('Telas antigas', 'Caixinhas e Análises (fora do menu)', "UI.aberto.antigas=!UI.aberto.antigas;render()")}
    ${UI.aberto.antigas ? `<div class="sub">${itemMenu('Caixinhas', 'Cada caixinha em detalhe · hoje em Reservas', "go('caixinhas')", 'caixa')}
      ${itemMenu('Análises', 'Plano × realizado, semanadas, evolução', "go('analises')", 'grafico')}</div>` : ''}
    ${ST.pfLiberado ? itemMenu('Sair do pessoal', 'Esconde a PF neste aparelho', 'sairPF()') : itemMenu('Entrar no pessoal', 'Libera a PF', 'abrirLoginPF()')}
  </div>`;
}
function listaContas() {
  const ents = ST.pfLiberado ? ['PF', 'PJ'] : ['PJ'];
  return `<div class="sub">${ents.map(e => `<div class="sub-t">${e}</div>${ST.contas.filter(c => c.entidade === e).map(c =>
    `<div class="kv sm" onclick="formConta('${c.id}')"><span>${esc(c.nome)} ${c.ativa === false ? '(inativa)' : ''}</span><b>${c.tipo}${c.padrao ? ' · padrão' : ''}${c.finalidade ? ' · ' + c.finalidade : ''}</b></div>`).join('')}`).join('')}
    <button class="lnk sm" onclick="formConta(null)">+ Nova conta ou caixinha</button></div>`;
}

// ══ CALENDÁRIO ═══════════════════════════════════════════
// "Se eu comprar isso hoje, sobra para as contas do dia 1º? E do dia 15?"
// PJ + PF juntas, de hoje até o fim do mês que vem (FX.calendario).
// Plano do mês ⇄ Calendário (mesma aba no celular)
const segPlano = on => `<div class="seg seg-plano"><button class="${on === 'plano' ? 'on' : ''}" onclick="go('plano')">Mês</button><button class="${on === 'calendario' ? 'on' : ''}" onclick="go('calendario')">Calendário</button></div>`;
const DIA_SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
function calEstado() {
  return UI.cal = UI.cal || { incluir: { semanada: false, guardar: false }, sim: null, mes: null, dia: null };
}
function telaCalendario() {
  const C = calEstado();
  const ents = ST.pfLiberado ? ['PJ', 'PF'] : ['PJ'];
  const ctx = contextoDoPlano(FX.mesDe(stHoje()));
  const K = FX.calendario(ctx, { entidades: ents, incluir: C.incluir, simular: C.sim });
  const h = titulo('Calendário', 'De hoje até o fim do mês que vem, ' + (ents.length > 1 ? 'PJ e PF juntas' : 'só PJ (PF bloqueada)') + '.\n' +
    'Entra: clientes previstos e receitas do plano.\nSai: contas do plano e saídas previstas — o obrigatório. Semanada e caixinhas de juntar só se você ligar.\n' +
    'Pró-labore não conta: é o dinheiro passando da PJ para a PF.' + (K.previa ? '\nO mês que vem ainda não tem plano: usa o modelo.' : ''));
  return h + segPlano('calendario') + `<div class="cols">
    <div>${cartaoCalHoje(K, ents, ctx.saldoPlanejamento)}${cartaoCalSim(K)}</div>
    <div>${cartaoCalGrade(K)}${cartaoCalLista(K)}</div>
  </div>`;
}
function cartaoCalHoje(K, ents, informados) {
  const C = calEstado(), hoje = stHoje();
  const tg = (g, rot) => `<button class="${C.incluir[g] ? 'on' : ''}" onclick="calInc('${g}')" aria-pressed="${!!C.incluir[g]}">${rot}${K.soma[g] > 0.01 ? ` <small>${kCurto(K.soma[g])}</small>` : ''}</button>`;
  return `<section class="card cal-hoje">
    <h3>Saldo usado na projeção${ents.length > 1 ? ' · PJ + PF' : ''}${info(ents.map(e => e + ': ' + brl(K.saldos[e])).join('\n'))}</h3>
    <div class="hero-v">${brl(K.inicio)}</div>
    <div class="muted sm">${ents.map(e => `${e} ${brl(K.saldos[e])} (${informados?.[e] != null ? 'informado' : 'calculado'})`).join(' · ')}</div>
    <div class="chips cal-inc"><button class="on fixo" disabled>Contas <small>${kCurto(K.soma.conta)}</small></button>${tg('semanada', 'Semanada')}${tg('guardar', 'Guardar')}</div>
    ${K.falta ? `<div class="q-st erro"><span><b>Falta dinheiro</b> ${K.falta.data === hoje ? 'já hoje' : 'a partir de ' + dm(K.falta.data)}</span>${info('O dinheiro de hoje + o que entra até essa data não cobre o que sai até ela.\nO quanto falta no pior dia está em Menor saldo.\nPara resolver: receber antes, mudar a data de alguma conta ou deixar algo para depois.' + (C.sim ? '\nConta com a compra simulada.' : ''))}</div>`
      : `<div class="q-st ok">✓ Cobre tudo até ${dm(K.ate)}</div>`}
    <div class="kv sm"><span>Menor saldo</span><b class="${K.minimo < 0 ? 'neg' : ''}">${brl(K.minimo)} · ${dm(K.diaMinimo)}</b></div>
    <div class="kv sm"><span>Vai entrar até ${dm(K.ate)}</span><b class="q-in">${brl(K.soma.entra)}</b></div>
  </section>`;
}
function cartaoCalSim(K) {
  const C = calEstado(), S = K.simulacao;
  let r = '';
  if (S) {
    r = S.ok
      ? `<div class="q-st ok"><span>✓ Cabe em ${dm(S.data)}</span></div>
         <div class="kv sm"><span>Menor saldo depois${info('Contando a compra, o menor saldo do dia da compra até ' + dm(K.ate) + '.')}</span><b>${brl(S.depois)} · ${dm(S.dataPior)}</b></div>`
      : `<div class="q-st erro"><span><b>Faltam ${brl(S.falta.valor)}</b> em ${dm(S.falta.data)}</span>${info('Comprando em ' + dm(S.data) + ', o dinheiro não dá para o que vence até ' + dm(S.falta.data) + '.')}</div>
         ${S.desde ? `<div class="q-st ok"><span>Cabe a partir de ${dm(S.desde)}</span><button class="btn mini sec" onclick="calSimData('${S.desde}')">Ver</button></div>`
           : `<div class="q-st alerta"><span>Não cabe até ${dm(K.ate)}</span>${info('Nem esperando: depois das entradas previstas, ainda falta para as contas. Dá para mudar o plano (data ou valor de alguma conta) ou esperar novas clientes.')}</div>`}`;
  }
  return `<section class="card cal-sim">
    <h3>E se eu gastar…${info('Simula uma compra: nada é gravado.\nMostra se ainda sobra para as contas até ' + dm(K.ate) + ' e, se não, a partir de quando cabe.')}</h3>
    <div class="two">
      <div><label class="fl">Valor</label><div class="vwrap"><span>R$</span><input class="fi" id="cs-valor" inputmode="decimal" placeholder="0,00" value="${S ? valIn(S.valor) : ''}"></div></div>
      <div><label class="fl">Quando</label><input class="fi" type="date" id="cs-data" min="${stHoje()}" max="${K.ate}" value="${S ? S.data : stHoje()}"></div>
    </div>
    <div class="cal-bts"><button class="btn" onclick="calSimular()">Simular</button>${S ? '<button class="btn ghost" onclick="calLimpar()">Limpar</button>' : ''}</div>
    ${r}
  </section>`;
}
const kCurto = v => { const a = Math.abs(v), s = v < -0.5 ? '−' : '';
  return s + (a >= 1000 ? (a / 1000).toFixed(a >= 10000 ? 0 : 1).replace('.0', '').replace('.', ',') + 'k' : String(Math.round(a))); };
function cartaoCalGrade(K) {
  const C = calEstado(), hoje = stHoje();
  const mes = C.mes && (C.mes === K.mes0 || C.mes === K.mes1) ? C.mes : K.mes0;
  const porDia = {};
  K.dias.forEach(d => { porDia[d.data] = d; });
  const nDias = Number(FX.ultimoDia(mes).slice(8, 10));
  // mês atual: começa na semana de hoje (semanas que já passaram não importam aqui)
  const n0 = mes === hoje.slice(0, 7) ? Math.max(1, Number(hoje.slice(8, 10)) - new Date(hoje + 'T12:00:00').getDay()) : 1;
  const prim = new Date(`${mes}-${String(n0).padStart(2, '0')}T12:00:00`).getDay();
  const sel = C.dia || hoje;
  let cel = '';
  for (let k = 0; k < prim; k++) cel += '<i></i>';
  for (let n = n0; n <= nDias; n++) {
    const data = `${mes}-${String(n).padStart(2, '0')}`, d = porDia[data];
    if (!d) { cel += `<i class="cal-d pass"><span>${n}</span></i>`; continue; }
    const temConta = d.eventos.some(e => e.lado === 'sai' && e.tipo !== 'simulado');
    const temSim = d.eventos.some(e => e.tipo === 'simulado');
    const cls = d.minimo < -0.01 ? 'neg' : d.saldo < 0.01 ? '' : 'ok';
    cel += `<button class="cal-d ${cls} ${data === sel ? 'sel' : ''} ${data === hoje ? 'hj' : ''}" onclick="calDia('${data}')" aria-label="${dm(data)}: ${brl(d.saldo)}">
      <span>${n}</span><small>${kCurto(d.saldo)}</small>
      <em>${d.entra > 0.01 ? '<i class="m-in"></i>' : ''}${temConta ? '<i class="m-out"></i>' : ''}${temSim ? '<i class="m-sim"></i>' : ''}</em></button>`;
  }
  const outro = mes === K.mes0 ? K.mes1 : K.mes0;
  return `<section class="card cal-grade">
    <div class="row cal-cab">
      <button class="ico" onclick="calMes('${K.mes0}')" ${mes === K.mes0 ? 'disabled' : ''} aria-label="Mês anterior">‹</button>
      <h3>${nomeMes(mes)}${info('Número pequeno = saldo no fim do dia (PJ + PF).\nVermelho: falta dinheiro nesse dia.\nPonto azul: entra · grafite: conta · roxo: a compra simulada.\nToque num dia para ver o que acontece a partir dele.')}</h3>
      <button class="ico" onclick="calMes('${K.mes1}')" ${mes === K.mes1 ? 'disabled' : ''} aria-label="Próximo mês">›</button>
    </div>
    <div class="cal-sem">${DIA_SEM.map(d => `<span>${d}</span>`).join('')}</div>
    <div class="cal-g">${cel}</div>
  </section>`;
}
function cartaoCalLista(K) {
  const C = calEstado(), hoje = stHoje();
  const ini = C.dia && C.dia >= hoje ? C.dia : hoje;
  const k = 'cal-lista', todos = UI.aberto[k], lim = 8;
  const dias = K.dias.filter(d => d.data >= ini && d.eventos.length);
  const vis = todos ? dias : dias.slice(0, lim);
  const dt = d => { const w = new Date(d + 'T12:00:00').getDay(); return `${d === hoje ? 'hoje' : DIA_SEM[w]} ${dm(d)}`; };
  return `<section class="card q-cam cal-lista">
    <h3>${ini === hoje ? 'Próximos dias' : 'A partir de ' + dm(ini)}${info('Cada dia mostra o que entra e sai e com quanto você fica no fim do dia (PJ + PF).\n✓ a conta já cobre · ◷ cobre quando entrar o previsto · ! falta dinheiro')}</h3>
    ${ini !== hoje ? `<button class="lnk sm" onclick="calDia(null)">Voltar para hoje</button>` : ''}
    ${dias.length ? vis.map(d => `<div class="cal-dia ${d.falta ? 'neg' : ''}"><span>${dt(d.data)}</span><b class="${d.saldo < 0 ? 'neg' : ''}">fica ${brl(d.saldo)}</b></div>${d.eventos.map(linhaEvento).join('')}`).join('')
      : `<div class="ok-linha">✓ Nada para entrar ou sair até ${dm(K.ate)}.</div>`}
    ${dias.length > lim ? `<button class="lnk sm mais-l" onclick="UI.aberto['${k}']=!UI.aberto['${k}'];render()">${todos ? 'Mostrar menos' : `Ver até ${dm(K.ate)} · mais ${dias.length - lim} dias`}</button>` : ''}
  </section>`;
}
function calInc(g) { const C = calEstado(); C.incluir[g] = !C.incluir[g]; render(); }
function calMes(m) { calEstado().mes = m; render(); }
function calDia(d) { const C = calEstado(); C.dia = d; if (d) C.mes = d.slice(0, 7); render(); }
function calSimular() {
  const v = FX.parseValor($v('cs-valor') || '');
  if (!(v > 0)) return toast('Digite o valor', true);
  calEstado().sim = { valor: v, data: $v('cs-data') || stHoje() };
  render();
}
function calSimData(d) { const C = calEstado(); if (C.sim) C.sim.data = d; C.dia = d; C.mes = d.slice(0, 7); render(); }
function calLimpar() { calEstado().sim = null; render(); }

// ══ ANÁLISES ═════════════════════════════════════════════
function telaAnalises() {
  const ent = UI.ent;
  let h = titulo('Análises', 'Como o mês está em relação ao plano e como as semanadas vêm se comportando.');
  if (pfTravada()) return h + cartaoPFBloqueado();
  const ctx = stCtx(UI.mes);
  const a = FX.analiseMes(ent, ctx);
  const hist = FX.historico(ent, ctx, 6);
  h += `<div class="card"><div class="row"><h3>Plano × realizado</h3><span class="big2">${a.cumprimento == null ? '—' : a.cumprimento.toFixed(0) + '%'}</span></div>
    ${barra(a.executado, a.planejado, a.cumprimento >= 99.5 ? 'ok' : 'andamento')}
    <div class="kv sm"><span>Planejado</span><b>${brl(a.planejado)}</b></div>
    <div class="kv sm"><span>Executado (até o previsto de cada item)</span><b>${brl(a.executado)}</b></div>
    <div class="kv sm ${a.totalForaCx ? 't-alerta' : ''}"><span>Gastos fora das caixinhas e do plano</span><b>${brl(a.totalForaCx)}</b></div></div>`;

  if (a.semanadas) {
    const l = a.semanadas.linhas.filter(x => x.passada || x.atual);
    const media = hist.filter(x => x.semanadaReservada > 0);
    h += `<div class="sec-t">Semanadas — estão sendo suficientes?</div><div class="card">
      ${l.map(x => `<div class="kv sm ${x.estourou ? 'neg' : ''}"><span>S${x.semana.n} (${x.semana.label})</span>
        <b>${brlc(x.gasto)} de ${brlc(x.orcamento)} · ${x.estourou ? 'faltou ' + brlc(x.acima) : 'sobrou ' + brlc(x.podeGastar)}</b></div>`).join('') || vazio('Nenhuma semana encerrada ainda.')}
      <div class="hist">${hist.map(x => `<div class="hb"><div class="hb-bars">
        <i class="res" style="height:${pct(x.semanadaReservada, hist)}%"></i><i class="gas" style="height:${pct(x.semanadaGasta, hist)}%"></i></div>
        <small>${nomeMesC(x.mes)}</small></div>`).join('')}</div>
      <div class="legenda"><span><i class="res"></i>reservado</span><span><i class="gas"></i>gasto</span></div>
      ${media.length >= 2 ? `<div class="muted sm">Média dos últimos ${media.length} meses: reservado ${brlc(media.reduce((t, x) => t + x.semanadaReservada, 0) / media.length)} · gasto ${brlc(media.reduce((t, x) => t + x.semanadaGasta, 0) / media.length)}</div>` : ''}
    </div>`;
  }

  const desvios = [];
  a.acima.forEach(i => desvios.push(`<div class="kv sm neg"><span>${esc(i.descricao)} (${dm(i._data)})</span><b>+${brl(i._excedente)} acima</b></div>`));
  a.estouros.forEach(c => desvios.push(`<div class="kv sm neg"><span>Caixinha ${esc(c.caixinha.nome)}</span><b>usou ${brl(c.usado)} · tinha ${brl(c.saldoInicio + c.aportado)}</b></div>`));
  if (a.semanadas) a.semanadas.linhas.filter(x => x.estourou).forEach(x => desvios.push(`<div class="kv sm neg"><span>Semanada S${x.semana.n}</span><b>gastou ${brl(x.gasto)} de ${brl(x.orcamento)}</b></div>`));
  h += `<div class="sec-t">Desvios do mês</div><div class="card">${desvios.join('') || '<div class="t-ok sm">Nenhum gasto acima do planejado.</div>'}</div>`;

  const fixas = FX.caixinhaPorFinalidade(ST.contas, ent, 'fixas');
  if (fixas) {
    const comp = FX.composicao(fixas, ctx);
    const prev = comp.reduce((t, x) => t + x.previsto, 0), pago = comp.reduce((t, x) => t + x.pago, 0);
    h += `<div class="card">${progresso({ rotulo: 'Despesas fixas pagas', feito: pago, total: prev, modo: 'meta', verbo: 'pago' })}
      <div class="muted sm">${comp.filter(x => x.status === 'feito').length} de ${comp.length} pagas · diferença acumulada ${brl(comp.reduce((t, x) => t + (x.diferenca || 0), 0))}</div></div>`;
  }

  if (ent === 'PJ') {
    const rm = FX.receitaMaquiagem(ctx);
    h += `<div class="sec-t">Maquiagem — quanto entrou e quanto ainda vai entrar</div><div class="card">
      <div class="sub-t">Pela data do atendimento (${rm.servico.atendimentos} atendimentos)</div>
      <div class="kv sm"><span>Contratado</span><b>${brl(rm.servico.contratado)}</b></div>
      <div class="kv sm"><span>Já recebido</span><b class="pos">${brl(rm.servico.recebido)}</b></div>
      <div class="kv sm"><span>Pendente</span><b>${brl(rm.servico.pendente)}</b></div>
      <div class="sub-t">Pela data do pagamento</div>
      <div class="kv sm"><span>Recebido no mês</span><b>${brl(rm.caixa.recebido)}</b></div>
      <div class="kv sm"><span>A receber</span><b>${brl(rm.caixa.aReceber)}</b></div>
      <div class="kv sm ${rm.caixa.atrasado ? 't-alerta' : ''}"><span>Vencido sem confirmação</span><b>${brl(rm.caixa.atrasado)}</b></div>
      <div class="kv sm"><span>Recebido e ainda não conferido com o extrato</span><b>${brl(rm.caixa.naoConciliado)}</b></div></div>`;
  }

  h += `<div class="sec-t">Evolução (6 meses)</div><div class="card">${hist.map(x => `<div class="mini-l evo">
      <span><b>${nomeMesC(x.mes)}</b></span>
      <span class="muted">${x.planejado ? `${brlc(x.executado)} de ${brlc(x.planejado)}` : 'sem plano'}</span>
      <b class="${x.cumprimento != null && x.cumprimento >= 99.5 ? 't-ok' : ''}">${x.cumprimento != null ? x.cumprimento.toFixed(0) + '%' : '—'}</b>
      ${x.foraCx ? `<small class="muted">direto da conta ${brlc(x.foraCx)}</small>` : ''}</div>`).join('')}</div>`;
  return h;
}
function pct(v, hist) {
  const max = Math.max(1, ...hist.map(x => Math.max(x.semanadaReservada, x.semanadaGasta)));
  return Math.round(v / max * 100);
}

// ══ DÍVIDAS ══════════════════════════════════════════════
function telaDividas() {
  const ents = ST.pfLiberado ? ['PF', 'PJ'] : ['PJ'];
  const ctx = stCtx(UI.mes);
  const r = FX.resumoDividas(ST.dividas, ctx.movs, ents);
  const atual = FX.mesDe(ctx.hoje);
  let h = titulo('Dívidas', 'As que estão no plano têm parcela no mês. As de fora ficam aqui até você decidir como pagar.');
  h += `<div class="card"><div class="grid3"><div><span>Para quitar${info('Valores sem data são os da consultoria — atualize quando tiver o saldo do banco.')}</span><b>${brl(r.quitacao)}</b></div>
    <div><span>Parcelado em aberto</span><b>${brl(r.emAberto)}</b></div><div><span>Parcelas/mês</span><b>${brl(r.parcelasMes)}</b></div></div>
    <div class="kv sm"><span>No plano</span><b>${r.plano.length} · ${brl(r.parcelasNoPlano)}/mês</b></div>
    <div class="kv sm"><span>Fora do plano (aguardando)</span><b>${r.fora.length} · ${brl(r.quitacaoFora)} para quitar</b></div></div>`;
  if (!ST.pfLiberado) h += cartaoPFBloqueado();
  const linha = x => {
    const d = x.divida;
    const rest = x.parcelasRestantesEst;
    const fim = rest != null && rest > 0 ? FX.addMes(atual, rest - 1) : null;
    return `<div class="ct" onclick="formDivida('${d.id}')">
      <div class="it-m"><div class="it-t">${esc(d.nome)} <span class="muted sm">${d.entidade}</span></div>
        <div class="it-s">${[d.taxaMes ? (d.taxaMes * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '% a.m.' : '',
          d.valorParcela ? brlc(d.valorParcela) + (rest != null ? ' × ' + rest : '') : '', fim ? 'termina ~' + nomeMesC(fim) : '',
          d.dataSaldo ? 'saldo de ' + dm(d.dataSaldo) : 'saldo da consultoria'].filter(Boolean).join(' · ')}</div>
        ${x.pagoPosRef ? `<div class="it-s pos">pago depois do saldo: ${brl(x.pagoPosRef)}</div>` : ''}</div>
      <div class="it-v">${d.saldoDevedor != null ? brl(d.saldoDevedor) : '—'}<small>para quitar</small></div></div>`;
  };
  const grupo = (t, arr) => arr.length ? `<div class="sec-t">${t} <span class="cnt">${arr.length}</span></div><div class="card lista">${arr.map(linha).join('')}</div>` : '';
  h += grupo('No plano', r.plano);
  h += grupo('Fora do plano — para planejar', r.fora);

  const sim = UI.sim || (UI.sim = { orc: '', est: 'juros', ini: FX.addMes(atual, 1), quais: 'fora' });
  const alvo = (sim.quais === 'todas' ? r.detalhes : r.fora).map(x => x.divida);
  const res = FX.parseValor(sim.orc) > 0 ? FX.simularDividas(alvo, FX.parseValor(sim.orc), sim.est, sim.ini) : null;
  h += `<div class="sec-t">Planejar a quitação${info('Estimativa a partir do valor para quitação e dos juros mensais informados. Para colocar no plano, abra a dívida › Incluir no plano.')}</div><div class="card sim">
    <div class="two"><div><label class="fl">Quanto dá para separar por mês</label><div class="vwrap"><span>R$</span><input class="fi" id="sim-orc" inputmode="decimal" value="${esc(sim.orc)}" onchange="UI.sim.orc=this.value;render()"></div></div>
      <div><label class="fl">A partir de</label><input class="fi" type="month" value="${sim.ini}" onchange="UI.sim.ini=this.value;render()"></div></div>
    <div class="two"><div><label class="fl">Prioridade</label><select class="fi" onchange="UI.sim.est=this.value;render()">
      ${[['juros', 'Maior juros primeiro'], ['saldo', 'Menor saldo primeiro'], ['prioridade', 'Minha ordem (prioridade)']].map(([v, l]) => `<option value="${v}" ${sim.est === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div><label class="fl">Dívidas</label><select class="fi" onchange="UI.sim.quais=this.value;render()">
      <option value="fora" ${sim.quais === 'fora' ? 'selected' : ''}>Só as fora do plano</option><option value="todas" ${sim.quais === 'todas' ? 'selected' : ''}>Todas</option></select></div></div>
    ${res ? (res.insuficiente ? `<div class="aviso erro sm sim-res">Com ${brl(FX.parseValor(sim.orc))}/mês os juros não deixam quitar em 20 anos.</div>`
      : `<div class="sim-res"><div class="kv"><span>Quita tudo em</span><b>${res.meses} meses (${nomeMes(res.mesFinal)})</b></div>
        <div class="kv sm"><span>Juros estimados no período</span><b>${brl(res.totalJuros)}</b></div>
        ${res.lista.slice().sort((a, b) => (a.quitaEm || '9').localeCompare(b.quitaEm || '9')).map(x => `<div class="mini-l"><span>${esc(x.divida.nome)}</span><span class="muted">juros ${brlc(x.juros)}</span><b>${x.quitaEm ? nomeMesC(x.quitaEm) : '—'}</b></div>`).join('')}
        </div>`) : '<div class="muted sm" style="margin-top:8px">Informe quanto dá por mês.</div>'}
  </div>`;

  const quit = ST.dividas.filter(d => ents.includes(d.entidade) && (d.situacao === 'quitada' || d.ativa === false));
  if (quit.length) h += `<div class="sec-t">Quitadas</div><div class="card lista">${quit.map(d => `<div class="ct" onclick="formDivida('${d.id}')"><div class="it-m"><div class="it-t">${esc(d.nome)}</div></div></div>`).join('')}</div>`;
  h += `<button class="btn sec" onclick="formDivida(null)">+ Nova dívida</button>`;
  return h;
}

// "i" da caixinha: para que serve + as categorias de saída que saem dela
function infoCaixinha(cx) {
  const cfg = ST.cfg || FX_MODELO.config;
  const cats = categorias(cx.entidade).filter(c => (FX.caixinhaDaCategoria(ST.contas, cx.entidade, c.nome, cfg) || {}).id === cx.id).map(c => c.nome);
  return [FINALIDADE_LABEL[cx.finalidade] ? 'Para ' + FINALIDADE_LABEL[cx.finalidade] + '.' : '',
    cats.length ? 'Categorias: ' + cats.join(', ') + '.' : ''].filter(Boolean).join('\n');
}

// ══ ORÇAMENTO-BASE ═══════════════════════════════════════
// A fonte do plano (orcamento.js). Número principal: PF = sobra do mês
// (renda − orçamento); PJ = quanto precisa entrar no mês. Grupos recolhidos;
// cada linha abre o formulário com "de vez", "só neste mês", pausar, excluir.
function orcAtual() {
  const cfg = ST.cfg || FX_MODELO.config;
  if (cfg.orcamento) return { orc: cfg.orcamento, ativo: !!cfg.orcamento.ativoDesde, mapa: cfg.orcamento.mapaModelo || {} };
  if (!UI._orcRasc) UI._orcRasc = AC.rascunhoOrcamento(FX.mesDe(stHoje()));
  return { orc: UI._orcRasc.orc, ativo: false, mapa: UI._orcRasc.mapa };
}
function telaOrcamento() {
  const { orc, ativo } = orcAtual();
  const mes = ativo && UI.mes < orc.ativoDesde ? orc.ativoDesde : UI.mes;
  const R = ORC.resumo(orc, mes), ent = UI.ent;
  const mesC = nomeMes(mes).split(' ')[0].toLowerCase();
  const iTela = 'Orçamento-base: a lista do que você planeja por mês. O total de cada caixinha é a soma das linhas.\n' +
    'Mudar "de vez" vale deste mês em diante. "Só neste mês" não muda o orçamento-base.';
  let h = titulo('Orçamento', iTela);
  if (!ativo) h += `<div class="card orc-ativar"><div class="row"><b>Ainda não está em uso</b>
      <button class="btn mini" onclick="formAtivarOrcamento()">Usar a partir de ${nomeMes(FX.mesDe(stHoje())).split(' ')[0].toLowerCase()}</button></div>
      <div class="muted sm">Prévia montada com o seu modelo e as decisões de 02/12.${info('Fixas sem Médico (Médicos vai para as Sazonais, R$ 1.200/ano) · semanada PF R$ 375 · Pole Dance 12 × R$ 361 de nov/26 a out/27 · faxineira dia 15.\nAntes de usar, você vê tudo o que muda no mês.')}</div></div>`;
  if (ent === 'PF') {
    const P = R.PF, ajuste = FX.r2(P.folga - P.folgaBase);
    h += `<section class="card hero ${P.folga < -FX.EPS ? 'hero-erro' : ''}">
      <div class="eyebrow">Sobra no mês <span>${mesC}</span>${info('Renda (pró-labore) − orçamento PF do mês.\nReferência da consultoria: sobrar 20% da renda (' + brl(P.ref) + '). É só referência.')}</div>
      <div class="hero-v ${P.folga < -FX.EPS ? 'neg' : ''}">${brl(P.folga)}</div>
      ${barra(P.gastos, P.renda, P.gastos > P.renda + FX.EPS ? 'erro' : 'ok')}
      <div class="row sm hero-l"><span>Orçamento <b>${brl(P.gastos)}</b> de ${brl(P.renda)}</span>
        ${Math.abs(ajuste) > FX.EPS ? `<span class="muted">base ${brl(P.folgaBase)} · ${mesC} ${ajuste > 0 ? '+' : ''}${brl(ajuste)}</span>` : ''}</div>
    </section>`;
  } else {
    const J = R.PJ;
    // o que já está certo no mês (recebido + agendado), se estiver nos 4 meses da previsão
    const pm = dadosPrevisao().meses.find(x => x.mes === mes), dif = pm ? FX.r2(pm.certo - J.precisa) : null;
    h += `<section class="card hero">
      <div class="eyebrow">Precisa entrar no mês <span>${mesC}</span>${info('Custos da empresa + pró-labore do mês.' + (pm ? '' : '\nEntrada média (RAIO X PJ): ' + brl(J.receita) + '.'))}</div>
      <div class="hero-v">${brl(J.precisa)}</div>
      <div class="row sm hero-l"><span>Custos <b>${brl(J.custos)}</b> · Pró-labore <b>${brl(J.prolabore)}</b></span>
        ${pm ? `<button class="lnk sm" onclick="go('previsao')">recebido + agendado ${brl(pm.certo)} · <span class="${dif < -FX.EPS ? 't-alerta' : 't-ok'}">${dif < -FX.EPS ? 'falta agendar' : 'sobra'} ${brl(Math.abs(dif))}</span> ›</button>`
          : `<span class="muted">média ${brl(J.receita)} · sobra ${brl(J.folga)}</span>`}</div>
    </section>`;
  }
  const grupos = R.grupos.filter(x => x.grupo.entidade === ent || (ent === 'PF' && x.grupo.modo === 'prolabore'));
  h += `<div class="card orc-grupos">${grupos.map(x => grupoOrc(x, mes, ativo, ent)).join('')}</div>`;
  return h;
}
function grupoOrc(x, mes, ativo, ent) {
  const g = x.grupo, k = 'orc-' + g.id;
  const renda = ent === 'PF' && g.modo === 'prolabore';
  const sems = FX.semanas(mes, ST.cfg).length;
  const sub = g.modo === 'semanada' ? `${brl(FX.r2(x.total / sems))}/semana` : g.modo === 'reserva' ? `${brl(x.anual)}/ano` : ORC.MODO_ROT[g.modo];
  const mudou = Math.abs(x.total - x.base) > FX.EPS;
  const linhas = x.linhas.map(L => {
    const l = L.linha;
    const det = [l.dia ? 'dia ' + l.dia : '', l.freq !== 'mensal' ? `${brl(l.valor)}/${ORC.FREQ_ROT[l.freq]}` : '',
      L.parcela ? `${L.parcela}/${l.parcelas}` : '', L.fim && L.estado !== 'encerrada' ? 'até ' + nomeMesC(L.fim) : '',
      l.pagar ? `paga ${brl(l.pagar.valor)} dia ${l.pagar.dia || 15}` : '', l.categoria && l.categoria !== l.nome ? l.categoria : ''].filter(Boolean).join(' · ');
    const est = { pausada: `<span class="chip st-hoje">pausada em ${nomeMesC(mes)}</span>`, ajustada: `<span class="chip st-hoje">só em ${nomeMesC(mes)}</span>`,
      desativada: '<span class="chip">desativada</span>', encerrada: '<span class="chip">encerrada</span>', futura: '<span class="chip">ainda não começou</span>' }[L.estado] || '';
    const click = ativo && !renda ? `onclick="formLinha('${l.id}')"` : '';
    return `<div class="orc-l ${L.valor > FX.EPS ? '' : 'off'}" ${click}>
      <div class="it-m"><div class="it-t">${esc(l.nome)}</div>${det ? `<div class="it-s">${esc(det)}</div>` : ''}</div>
      <div class="it-r"><b>${brl(L.valor)}</b>${L.estado === 'ajustada' ? `<small class="muted">base ${brl(L.base)}</small>` : ''}${est}</div></div>`;
  }).join('');
  return `<details class="orc-g" ${UI.aberto[k] ? 'open' : ''} ontoggle="UI.aberto['${k}']=this.open">
    <summary><span class="orc-n"><b>${esc(renda ? 'Renda · pró-labore' : g.nome)}</b><small>${sub}</small></span>
      <span class="orc-v"><b>${brl(x.total)}</b>${mudou ? `<small class="t-alerta">base ${brl(x.base)}</small>` : ''}</span></summary>
    <div class="orc-ls">${linhas || vazio('Nenhuma linha.')}
      ${ativo && !renda ? `<button class="lnk sm" onclick="formLinha(null,'${g.id}')">+ Adicionar em ${esc(g.nome)}</button>` : ''}
      ${renda ? `<div class="muted sm">Editar na PJ › Pró-labore</div>` : ''}</div>
  </details>`;
}
