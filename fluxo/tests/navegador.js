// ════════════════════════════════════════════════════════════
// fluxo/tests/navegador.js — teste no navegador de verdade (Chrome headless)
// Uso:  node fluxo/tests/navegador.js [pasta-para-as-fotos]
//
// Banco FALSO (fake-db.js) — nada vai para o Supabase. Valida:
//   • celular em pé (390×844): barra inferior, botão +, toque em todas as
//     seções e sub-seções, PF/PJ, mês, sem rolagem horizontal, nada coberto
//   • computador (1366×800): menu lateral esquerdo, todas as opções clicadas
//   • registrar um gasto pelo formulário e ver a semanada mudar na hora
// Cada clique é um clique REAL na coordenada do botão (pega botão coberto
// por outro elemento ou escondido).
// ════════════════════════════════════════════════════════════
const fs = require('fs'), path = require('path'), os = require('os');
const { abrir, espera } = require('./cdp.js');

const SAIDA = process.argv[2] || path.join(os.tmpdir(), 'fluxo-telas');
fs.mkdirSync(SAIDA, { recursive: true });
let ok = 0, falhas = 0;
const check = (nome, cond, info) => {
  if (cond) { ok++; console.log(`   ✓ ${nome}`); }
  else { falhas++; console.log(`   ✗ ${nome}${info ? ' — ' + info : ''}`); }
};
const titulo = t => console.log('\n■ ' + t);

(async () => {
  const b = await abrir();
  const semOverflow = async () => b.js('document.documentElement.scrollWidth <= innerWidth + 1');
  const visivel = sel => b.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false;
    const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; })()`);
  const tocar = async (sel, cel) => { const r = await b.clicar(sel, cel); await espera(80); return r; };
  const telaOk = async (nome, cel, tabEsperada) => {
    const tab = await b.js('UI.tab');
    const conteudo = await b.js(`document.getElementById('view').innerText.trim().length`);
    check(`${nome}: abre (${tabEsperada})`, tab === tabEsperada && conteudo > 20, `tab=${tab} conteúdo=${conteudo}`);
    check(`${nome}: sem rolagem horizontal`, await semOverflow(), await b.js('document.documentElement.scrollWidth + "px"'));
  };
  try {
    titulo('Preparando dados (banco falso, mês atual)');
    await b.tela(390, 844, true);
    await b.ir('/fluxo/');
    for (let i = 0; i < 40 && !(await b.js('ST.carregado')); i++) await espera(100);
    await b.js(`(async () => {
      const mes = stHoje().slice(0, 7);
      await AC.configurarInicial(mes); await AC.garantirMeses();
      for (const c of ST.contas.filter(c => c.tipo !== 'antiga'))
        await AC.conciliar(c.id, { data: FX.addDias(mes + '-01', -1), saldoBanco: c.tipo === 'corrente' ? '2500' : '0' });
      // clientes da PJ: 6 meses de histórico (com a data do lançamento) + agendados → previsão da PJ
      const U = [1000, 2000, 1500, 500, 2500, 1500]; let n = 0;
      const ent = (dataPag, valor, status, criado, cliente) => DB.entries.upsert({ id: 'nv' + (++n), dataPag, dataServ: dataPag, cliente, tipo: 'Pagamento',
        origem: 'Produção Social', valor: String(valor), status, createdAt: criado + 'T12:00:00', auto: false });
      for (let j = 1; j <= 6; j++) {
        const H = FX.addMes(mes, -j);
        await ent(H + '-20', 3000, 'Realizado', FX.addMes(H, -1) + '-05', 'Noiva ' + j);
        await ent(H + '-05', 500, 'Realizado', H + '-05', 'Cedo ' + j);
        await ent(H + '-25', U[j - 1], 'Realizado', H + '-25', 'Avulsa ' + j);
      }
      await ent(mes + '-20', 1800, 'Previsto', FX.addMes(mes, -1) + '-10', 'Bia');
      await ent(mes + '-28', 600, 'Previsto', FX.addMes(mes, -1) + '-12', 'Clara');
      await ent(FX.addMes(mes, 1) + '-10', 1200, 'Previsto', FX.addMes(mes, -1) + '-20', 'Duda');
      ST.entries = await DB.entries.list(); stInvalidar();
      UI.ent = 'PF'; UI.tab = 'inicio'; render();
    })()`);
    check('estrutura criada', (await b.js('ST.contas.length')) > 10);

    // ── CELULAR ───────────────────────────────────────────
    titulo('Celular em pé (390×844)');
    check('barra inferior visível', await visivel('#tabs'));
    check('botão + visível', await visivel('.fab'));
    check('menu lateral escondido', !(await visivel('#lateral')));
    const alturaTab = await b.js(`Math.round(document.querySelector('#tabs button').getBoundingClientRect().height)`);
    check('botões da barra com área de toque ≥ 44px', alturaTab >= 44, alturaTab + 'px');
    const pfpj = await b.js(`(() => { const s = document.getElementById('seg-ent').getBoundingClientRect(), m = document.querySelector('.mes-nav').getBoundingClientRect(),
      bt = document.querySelector('#seg-ent button').getBoundingClientRect(); return { esq: s.left < 120 && (s.right <= m.left || s.bottom <= m.top), alt: Math.round(bt.height), dentro: s.right <= innerWidth && m.right <= innerWidth,
      nome: document.getElementById('seg-ent').innerText.includes('Pessoal') }; })()`);
    check('PF/PJ à esquerda, sem encostar no mês, com nome, botão ≥ 40px, tudo cabe na tela', pfpj.esq && pfpj.alt >= 40 && pfpj.dentro && pfpj.nome, JSON.stringify(pfpj));
    await b.foto(path.join(SAIDA, 'celular-hoje.png'));
    await b.foto(path.join(SAIDA, 'celular-hoje-inteira.png'), true);
    check('barra inferior: Plano do mês · Gastos · Reservas', (await b.js(`[...document.querySelectorAll('#tabs button')].map(x => x.dataset.tab).join(',')`)) === 'plano,gastos,reservas');
    check('⋯ no topo, dentro da tela', await b.js(`(() => { const e = document.getElementById('bt-mais'), r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.right <= innerWidth && r.top < 80 && r.height >= 32; })()`));
    for (const [id, nome] of [['gastos', 'Gastos'], ['reservas', 'Reservas'], ['plano', 'Plano do mês']]) {
      const r = await tocar(`#tabs button[data-tab="${id}"]`, true);
      check(`toque em "${nome}"`, r.ok, r.motivo);
      await telaOk(nome, true, id);
      await b.foto(path.join(SAIDA, `celular-${id}.png`), true);
    }
    // caixinha anual (Sazonais): mês + ano
    await b.js(`go('caixinhas')`);
    check('Sazonais mostra o bloco "No ano"', await b.js(`[...document.querySelectorAll('.cx-anual')].some(e => e.innerText.includes('Sazonais') && e.innerText.includes('No ano') && e.innerText.includes('Meta do mês'))`));
    await b.js(`(() => { const c = [...document.querySelectorAll('.cx-anual')].find(e => e.innerText.includes('Sazonais')); toggleAberto(c.id.slice(3)); })()`);
    await espera(80);
    check('Detalhes de Sazonais: mês a mês do ano', await b.js(`document.querySelectorAll('.ano-m').length >= 12`));
    check('Caixinhas com o ano: sem rolagem horizontal', await semOverflow());
    await b.js(`document.querySelector('.cx-anual').scrollIntoView()`);
    await b.foto(path.join(SAIDA, 'celular-caixinha-anual.png'), true);
    // "i" + balão
    let r = await tocar('.cx-anual .cx-ano-h .i-info', true);
    const bal = await b.js(`(() => { const e = document.getElementById('balao'); if (!e) return null; const q = e.getBoundingClientRect();
      return { on: e.classList.contains('on'), dentro: q.left >= 0 && q.right <= innerWidth && q.top >= 0 && q.bottom <= innerHeight, txt: e.innerText.length }; })()`);
    check('toque no "i" abre o balão de informação dentro da tela', r.ok && bal && bal.on && bal.dentro && bal.txt > 40, JSON.stringify(bal) + ' ' + (r.motivo || ''));
    await b.foto(path.join(SAIDA, 'celular-balao.png'));
    await b.js(`document.querySelector('.tela-t').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
    check('tocar fora NÃO fecha o balão', await b.js(`document.getElementById('balao').classList.contains('on')`));
    r = await tocar('#balao .balao-x', true);
    check('× fecha o balão', r.ok && !(await b.js(`document.getElementById('balao').classList.contains('on')`)), JSON.stringify(r) + ' ' + (await b.js(`(() => { const e = document.getElementById('balao'); return e.className + ' ' + e.style.cssText + ' ' + e.innerHTML.slice(0, 120); })()`)));
    check('bloco do ano sem frases longas', await b.js(`!/Para fechar o ano|Ainda pode usar|Em média/.test(document.querySelector('.cx-anual').innerText)`));
    r = await tocar('.cx-anual .cx-ano-h .lnk', true);
    check('"Ajustar meta" abre o formulário da meta do ano', r.ok && (await b.js(`!!document.getElementById('ma-valor')`)), r.motivo);
    await b.foto(path.join(SAIDA, 'celular-meta-anual.png'));
    r = await tocar('#modal-box h2 .i-info', true);
    check('"i" funciona dentro do formulário (balão por cima)', r.ok && (await b.js(`document.getElementById('balao').classList.contains('on')`)), r.motivo);
    await tocar('#modal-box .fl', true);
    await tocar('#modal-box .btn.ghost', true);
    check('fechar a folha fecha o balão de dentro dela', !(await b.js(`document.getElementById('balao').classList.contains('on')`)));
    // semana: card limpo, detalhes ao tocar
    check('semanas sem linha de categoria/atendimento no card', await b.js(`document.querySelectorAll('.sem').length > 0 && ![...document.querySelectorAll('.sem')].some(e => /atend\.|Deslocamento|Alimenta/.test(e.innerText))`));
    r = await tocar('.sem.atual', true);
    const det = await b.js(`(() => { const m = document.getElementById('modal-box'); return { on: document.getElementById('modal').classList.contains('on'), h: (m.querySelector('h2') || {}).innerText || '', txt: m.innerText }; })()`);
    check('tocar na semana abre os detalhes', r.ok && det.on && /^S[0-9]/.test(det.h) && /Por categoria/i.test(det.txt) && !/Reservad/i.test(det.txt), JSON.stringify(det).slice(0, 200));
    await b.foto(path.join(SAIDA, 'celular-semana.png'));
    await b.js(`document.getElementById('modal').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
    check('detalhe da semana não fecha ao tocar fora', await b.js(`document.getElementById('modal').classList.contains('on')`));
    await tocar('#modal-box .btn.ghost', true);
    // categorias: criar "Cuidados pessoais" (fixa) pela tela
    await b.js(`UI.ent='PF';formCategorias('PF')`); await espera(80);
    r = await tocar('#modal-box > .btn', true);
    check('Categorias › "+ Nova categoria" abre o formulário', r.ok && (await b.js(`!!document.getElementById('ct-nome')`)), r.motivo);
    await b.js(`document.getElementById('ct-nome').value='Cuidados pessoais';document.getElementById('ct-valor').value='120'`);
    await tocar('#modal-box .btn:not(.ghost)', true); await espera(300);
    check('categoria nova criada e conta fixa no plano', await b.js(`categorias('PF').some(c => c.nome === 'Cuidados pessoais') && ST.itens.some(i => i.mes === 'modelo' && i.descricao === 'Cuidados pessoais')`));
    check('categorias: sem rolagem horizontal', await semOverflow());
    await b.js(`fecharModal();UI.aberto={};go('inicio')`);
    // IA no extrato (resposta simulada — nenhuma chamada de verdade)
    await b.js(`(() => { localStorage.setItem('mk_claude_key', 'teste'); const f0 = window.fetch; window.__ia = 0;
      window.fetch = (u, o) => { if (!String(u).includes('api.anthropic.com')) return f0(u, o);
        window.__ia++; const body = JSON.parse(o.body), cat = body.output_config.format.schema.properties.linhas.items.properties.categoria.enum[0];
        const linhas = JSON.parse(body.messages[0].content).linhas.map(l => ({ i: l.i, decisao: 'gasto', categoria: cat, conta: '', item: '', cliente: '', confianca: 'alta', motivo: 'teste' }));
        return Promise.resolve(new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ linhas }) }] }), { status: 200 })); }; })()`);
    await b.js(`(() => { const c = ST.contas.find(c => c.entidade === 'PF' && c.tipo === 'corrente'); UI.ent = 'PF'; UI.tab = 'conciliar';
      UI.extrato = { contaId: c.id, info: 'teste', propostas: AC.prepararExtrato(c.id, [{ data: stHoje(), descricao: 'ZZQX 7781 KWV', valor: -33 }]) }; render(); iaExtrato(); })()`);
    await espera(400);
    check('IA pré-preenche a linha do extrato (marca "pela IA")', await b.js(`window.__ia === 1 && UI.extrato.propostas.some(p => p.auto === 'ia') && !!document.querySelector('.ia-st.ia-ok') && document.body.innerText.includes('pela IA')`),
      await b.js(`JSON.stringify({ chamadas: window.__ia, ia: UI.extrato && UI.extrato.ia, auto: UI.extrato && UI.extrato.propostas.map(p => p.auto + '/' + p.acao) })`));
    await b.foto(path.join(SAIDA, 'celular-extrato-ia.png'));
    // categoria do gasto escolhida → caixinha preenchida sozinha
    check('escolher a categoria preenche a caixinha do gasto', await b.js(`(() => { const cfg = ST.cfg || FX_MODELO.config;
      const cat = categorias('PF').map(c => c.nome).find(n => FX.caixinhaDaCategoria(ST.contas, 'PF', n, cfg));
      const cx = FX.caixinhaDaCategoria(ST.contas, 'PF', cat, cfg);
      const sel = document.getElementById('ex-cx-0'), selCat = sel && sel.previousElementSibling;
      if (!sel || !selCat) return false;
      selCat.value = cat; selCat.dispatchEvent(new Event('change'));
      return sel.value === cx.id && UI.extrato.propostas[0].caixinhaId === cx.id; })()`));
    await b.js(`UI.extrato = null; localStorage.removeItem('mk_claude_key'); go('inicio')`);
    check('PJ recolhe dias anteriores e permite conferir depois sem gravar movimentos', await b.js(`(() => {
      const antes = stMovs().length;
      const ctx = { mes:'2026-12', hoje:'2026-12-14', cfg:ST.cfg };
      const itens = ['01','14','20'].map((dia,k) => ({ id:'teste'+k, descricao:'Teste '+dia, tipo:k?'pagamento':'prolabore',
        _data:'2026-12-'+dia, _status:k?'futuro':'encerrado', _realizado:0, _direto:0, valor:100, _movs:[] }));
      const bloco = document.createElement('div');
      bloco.innerHTML = cartaoCaminho({ entidade:'PJ', destinos:[] }, itens, ctx, false, {});
      document.body.append(bloco);
      const hist = bloco.querySelector('.plano-anteriores');
      const ok = hist && !hist.open && hist.textContent.includes('Teste 01') &&
        bloco.querySelector('.q-cam > .plano-destino').textContent.includes('Teste 14') &&
        bloco.querySelector('.plano-proximos').textContent.includes('Teste 20');
      hist.open = true;
      hist.querySelector(':scope > button').click();
      bloco.remove();
      return ok && !hist.open && antes === stMovs().length;
    })()`));
    // Plano: as 4 partes na ordem das perguntas, e o botão de cada linha registra
    for (const e of ['PF', 'PJ']) {
      await b.js(`UI.ent='${e}';UI.mes=FX.mesDe(stHoje());go('plano')`); await espera(120);
      check(`plano ${e}: saldo → destinos → detalhes do mês`, await b.js(`(() => { const o = ['.q-tenho', '.q-cam', '.plano-extra', '.q-itens'].map(s => document.querySelector(s));
        return o.every((el, i) => el && (!i || (o[i - 1].compareDocumentPosition(el) & 4))); })()`));
      check(`plano ${e}: sem rolagem horizontal`, await semOverflow());
      r = await tocar('.q-saldo-acao .btn', true);
      check(`plano ${e}: pode informar o saldo do banco`, r.ok && await visivel('#sp-valor'));
      await b.js(`document.getElementById('sp-valor').value = '2000,00'; salvarSaldoPlano('${e}')`);
      check(`plano ${e}: usa 2.000 na distribuição`, await b.js(`document.querySelector('.q-tenho .hero-v').textContent === brl(2000)`));

      await b.js(`window.scrollTo(0, 0); document.querySelectorAll('.toast').forEach(el => el.classList.remove('on'))`);
      await b.foto(path.join(SAIDA, `celular-plano-${e.toLowerCase()}.png`));
      await b.js(`document.querySelector('.plano-extra').open = true`);
      r = await tocar('.q-banco summary', true);
      check(`plano ${e}: abre a conferência do saldo`, r.ok && await visivel('.q-banco[open] .q-banco-linha .btn'));
      r = await tocar('.q-banco .q-banco-linha .btn', true);
      check(`plano ${e}: compara o saldo com o banco`, r.ok && await visivel('#cc-saldo') && (await b.js(`document.querySelector('#cc-cmp').textContent`)).includes('Saldo calculado pelo sistema'));
      await b.js('fecharModal(); document.querySelector(".q-banco").open = false; document.querySelector(".plano-extra").open = false');
      const temBtn = await b.js(`!!document.querySelector('.q-check .btn')`);
      if (temBtn) {
        await tocar('.q-check .btn', true); await espera(120);
        check(`plano ${e}: botão da linha abre o registro`, await b.js(`document.getElementById('modal').classList.contains('on')`));
        await b.js('fecharModal()');
      }
    }
    check('diferença bancária mostra os dois saldos na data da conferência', await b.js(`(() => {
      const conta = painel().quadro.principal;
      const ctx = stCtx(UI.mes);
      const saldo = FX.saldoConta(conta, ctx.movs, ctx.hoje, ctx.cfg).saldo;
      ST.conciliacoes.push({ contaId: conta.id, data: ctx.hoje, saldoBanco: saldo + 45 });
      try {
        render();
        const texto = document.querySelector('.q-banco-linha').textContent;
        return texto.includes('Diferença de ' + brl(45, true)) &&
          texto.includes('Banco ' + brl(saldo + 45)) && texto.includes('Sistema ' + brl(saldo));
      } finally {
        ST.conciliacoes.pop();
        render();
      }
    })()`));
    await b.foto(path.join(SAIDA, 'celular-plano.png'));
    // Editar gasto: escolher Sazonais traz as categorias dela primeiro; escolher a categoria ajusta a caixinha
    check('editar gasto: caixinha ↔ categoria', await b.js(`(() => { UI.ent = 'PF';
      const m = stMovs().find(x => x.entidade === 'PF' && x.natureza === 'saida' && x.classe === 'despesa' && !x.pagoPelaPJ);
      if (!m) return 'sem gasto PF';
      formMov(m.key);
      const cx = document.getElementById('mv-cx'), cat = document.getElementById('mv-cat');
      const saz = ST.contas.find(c => c.entidade === 'PF' && c.finalidade === 'sazonais'), sem = ST.contas.find(c => c.entidade === 'PF' && c.finalidade === 'semanada');
      cx.value = saz.id; cx.dispatchEvent(new Event('change'));
      const g = cat.querySelector('optgroup');
      const ok1 = g && g.label === saz.nome && [...g.querySelectorAll('option')].some(o => o.value === 'Roupas');
      cat.value = 'Mercado'; cat.dispatchEvent(new Event('change'));
      const ok2 = cx.value === sem.id;
      fecharModal();
      return ok1 && ok2 ? true : JSON.stringify({ ok1, ok2, g: g && g.label }); })()`));
    await b.js(`go('inicio')`);
    // sub-seções
    await b.js(`go('movs')`);
    r = await tocar('.seg.sub button:nth-child(2)', true);
    check('Movimentos › "Conferir com o banco" por toque', r.ok, r.motivo);
    await telaOk('Conferir com o banco', true, 'conciliar');
    check('⋯ do topo marcado na tela Conferir (nenhum botão de baixo)', await b.js(`document.getElementById('bt-mais').classList.contains('on') && !document.querySelector('#tabs button.on')`));
    r = await tocar('#bt-mais', true);
    check('⋯ do topo abre o Mais por toque', r.ok && (await b.js('UI.tab')) === 'mais', r.motivo);
    check('Mais sem as telas antigas (Caixinhas, Análises)', await b.js(`!/Caixinhas|Análises/.test(document.querySelector('#view .card.lista').innerText)`));
    await b.foto(path.join(SAIDA, 'celular-mais.png'), true);
    await b.foto(path.join(SAIDA, 'celular-conciliar.png'), true);
    for (const [k, alvo] of [[1, 'revisao'], [2, 'previsao'], [3, 'calendario'], [4, 'plano'], [5, 'movs'], [6, 'conciliar'], [7, 'dividas'], [8, 'plano'], [9, 'inicio'], [10, 'orcamento']]) {
      await tocar('#bt-mais', true);
      r = await tocar(`#view .card.lista .aj:nth-child(${k})`, true);
      check(`Mais › item ${k} por toque`, r.ok, r.motivo);
      await telaOk(`Mais › ${alvo}`, true, alvo);
      await b.foto(path.join(SAIDA, `celular-mais-${k}-${alvo}.png`), true);
    }
    await b.js('UI.modelo=false;render()');
    // telas antigas: fora do menu, ainda abrem por Ajustes › Telas antigas
    await b.js(`UI.aberto={};go('mais')`);
    r = await b.js(`(() => { const bt = [...document.querySelectorAll('#view .aj')].find(x => x.innerText.includes('Telas antigas')); if (!bt) return false; bt.click(); return true; })()`);
    await espera(80);
    r = await b.js(`(() => { const bt = [...document.querySelectorAll('#view .sub .aj')].find(x => x.innerText.includes('Caixinhas')); if (!bt) return 'sem item'; bt.click(); return UI.tab; })()`);
    check('Ajustes › Telas antigas › Caixinhas ainda abre', r === 'caixinhas', String(r));
    await b.js(`UI.aberto={};go('mais')`);
    await b.js(`[...document.querySelectorAll('#view .aj')].find(x => x.innerText.includes('Telas antigas')).click()`); await espera(80);
    r = await b.js(`(() => { const bt = [...document.querySelectorAll('#view .sub .aj')].find(x => x.innerText.includes('Análises')); if (!bt) return 'sem item'; bt.click(); return UI.tab; })()`);
    check('Ajustes › Telas antigas › Análises ainda abre', r === 'analises', String(r));
    await b.js(`UI.aberto={};go('inicio')`);
    // Plano ⇄ Calendário (chave no topo) + simular compra
    await b.js(`go('plano')`);
    await b.js(`document.querySelector('.plano-extra').open = true`);
    r = await tocar('.plano-extra .dist-links button:first-child', true);
    check('Plano › Calendário por toque', r.ok && (await b.js('UI.tab')) === 'calendario', r.motivo);
    check('barra inferior marca "Plano do mês" no Calendário', await b.js(`document.querySelector('#tabs button[data-tab="plano"]').classList.contains('on')`));
    await b.js(`document.getElementById('cs-valor').value='120'`);
    r = await tocar('.cal-bts .btn', true);
    check('Calendário: simular compra por toque', r.ok && (await b.js('!!UI.cal.sim && UI.cal.sim.valor === 120')) && (await b.js("!!document.querySelector('.ev-sim')")), r.motivo);
    await telaOk('Calendário com simulação', true, 'calendario');
    await b.foto(path.join(SAIDA, 'celular-calendario.png'), true);
    await b.js('calLimpar()');
    r = await tocar('.seg-plano button:nth-child(1)', true);
    check('Calendário › Mês por toque', r.ok && (await b.js('UI.tab')) === 'plano', r.motivo);
    // PF / PJ e mês
    await b.js("go('inicio')");
    r = await tocar('#seg-ent button:nth-child(2)', true);
    check('trocar para PJ por toque', r.ok && (await b.js('UI.ent')) === 'PJ', r.motivo);
    await telaOk('Hoje PJ', true, 'inicio');
    await b.foto(path.join(SAIDA, 'celular-hoje-pj.png'), true);
    await tocar('#seg-ent button:nth-child(1)', true);
    check('voltar para PF por toque', (await b.js('UI.ent')) === 'PF');
    const mes0 = await b.js('UI.mes');
    await tocar('.mes-nav button:last-child', true);
    check('próximo mês por toque', (await b.js('UI.mes')) !== mes0);
    await tocar('.mes-nav button:first-child', true);
    check('mês anterior por toque', (await b.js('UI.mes')) === mes0);
    // botão + e uma ação das próximas ações
    r = await tocar('.fab', true);
    check('botão + abre "Registrar"', r.ok && (await b.js(`document.getElementById('modal').classList.contains('on') && document.getElementById('modal-box').innerText.includes('Registrar')`)), r.motivo);
    await b.foto(path.join(SAIDA, 'celular-registrar.png'));
    r = await tocar('#modal-box .btn.ghost', true);
    check('Cancelar fecha o modal', !(await b.js(`document.getElementById('modal').classList.contains('on')`)), r.motivo);
    // Hoje: um número principal, no máximo uma caixa de atenção, linhas que abrem por toque
    await b.js(`UI.aberto={};go('inicio')`);
    check('Hoje: "Livre até" em destaque + os cinco dinheiros', await b.js(`(() => { const t = document.querySelector('.hj-livre').innerText; return /Livre até/i.test(t) && ['Reservado', 'Comprometido', 'Semanada', 'Livre'].every(k => t.includes(k)) && !!document.querySelector('.cd-bar'); })()`));
    check('Hoje: no máximo uma caixa de atenção', (await b.js(`document.querySelectorAll('#view .atc').length`)) <= 1);
    check('Hoje no celular: linhas começam recolhidas', await b.js(`[...document.querySelectorAll('details.hj')].every(d => !d.open)`));
    r = await tocar('details.hj > summary', true);
    check('linha do Hoje abre por toque', r.ok && (await b.js(`document.querySelector('details.hj').open`)), r.motivo);
    await b.js(`document.querySelectorAll('details.hj').forEach(d => { d.open = true; })`); await espera(60);
    check('Hoje com as linhas abertas: sem rolagem horizontal', await semOverflow());
    await b.foto(path.join(SAIDA, 'celular-hoje-aberto.png'), true);
    if (await b.js(`!!document.querySelector('details.hj .q-ev .q-r .btn')`)) {
      r = await tocar('details.hj .q-ev .q-r .btn', true);
      check('botão de uma linha do Hoje abre o registro', r.ok && (await b.js(`document.getElementById('modal').classList.contains('on')`)), r.motivo);
      await tocar('#modal-box .btn.ghost', true);
    }
    // Distribuir: folga do mês + cada recebimento numa barra só; destinos recolhidos
    await b.js(`go('distribuir')`);
    check('Distribuir: folga do mês em destaque', await b.js(`/Folga do mês|Falta no mês/i.test(document.querySelector('#view .hero').innerText)`));
    check('Distribuir: cada recebimento com distribuído/pendente/folga', await b.js(`document.querySelectorAll('.card.dist .rc-bar').length > 0 && [...document.querySelectorAll('.card.dist .rc-3')].every(e => /Folga|Falta/.test(e.innerText))`));
    r = await tocar('.card.dist details.dest > summary', true);
    check('Distribuir: destinos abrem por toque', r.ok && (await b.js(`document.querySelector('.card.dist details.dest').open`)), r.motivo);
    check('Distribuir: sem rolagem horizontal', await semOverflow());
    await b.foto(path.join(SAIDA, 'celular-distribuir.png'), true);
    // Gastos: gasto do mês × planejado; grupo abre por toque; categoria lista os lançamentos
    await b.js(`UI.aberto={}`);
    await tocar('#tabs button[data-tab="gastos"]', true);
    check('Gastos: gasto do mês em destaque × planejado', await b.js(`/Gasto em/i.test(document.querySelector('#view .hero').innerText) && /planejado/.test(document.querySelector('#view .hero').innerText)`));
    r = await tocar('#view details.hj > summary', true);
    check('Gastos: grupo abre por toque', r.ok && (await b.js(`document.querySelector('#view details.hj').open`)), r.motivo);
    r = await tocar('#view details.hj[open] .gs-c', true);
    check('Gastos: tocar na categoria lista os lançamentos', r.ok && (await b.js(`document.getElementById('modal').classList.contains('on') && /Lançamentos/i.test(document.getElementById('modal-box').innerText)`)), r.motivo);
    await tocar('#modal-box .btn.ghost', true);
    check('Gastos: sem rolagem horizontal', await semOverflow());
    await b.foto(path.join(SAIDA, 'celular-gastos.png'), true);
    // Reservas: falta guardar; linha aberta mostra os seis números
    await tocar('#tabs button[data-tab="reservas"]', true);
    check('Reservas: falta destinar em destaque', await b.js(`/Falta destinar em/i.test(document.querySelector('#view .hero').innerText)`));
    r = await tocar('#view details.hj > summary', true);
    check('Reservas: linha abre com os seis números', r.ok && (await b.js(`(() => { const t = document.querySelector('#view details.hj[open]').innerText;
      return /Falta (guardar|destinar)/.test(t) && ['Meta do mês', 'Guardado', 'Usado no mês', 'Meses anteriores', 'Saldo hoje'].every(k => t.includes(k)); })()`)), r.motivo);
    check('Reservas: sem rolagem horizontal', await semOverflow());
    await b.foto(path.join(SAIDA, 'celular-reservas.png'), true);
    // "Ver" de uma caixinha leva para a linha dela (semanada → Gastos; demais → Reservas)
    await b.js(`(() => { const c = ST.contas.find(x => x.entidade === UI.ent && x.finalidade === 'sazonais'); UI.aberto = {}; abrirCaixinha(c.id); })()`); await espera(120);
    check('abrir a caixinha Sazonais leva a Reservas com a linha aberta', await b.js(`UI.tab === 'reservas' && (() => { const c = ST.contas.find(x => x.entidade === UI.ent && x.finalidade === 'sazonais'); const e = document.getElementById('rs-' + c.id); return !!e && e.open; })()`));
    await b.js(`(() => { const c = ST.contas.find(x => x.entidade === UI.ent && x.finalidade === 'semanada'); UI.aberto = {}; abrirCaixinha(c.id); })()`); await espera(120);
    check('abrir a semanada leva a Gastos com as semanas', await b.js(`UI.tab === 'gastos' && !!document.querySelector('details.hj[open] .semanas')`));
    // Previsão da PJ: só o certo (recebido + agendado) × o que precisa; média só como referência
    await b.js(`UI.aberto={};go('previsao')`); await espera(80);
    check('Previsão: falta agendar (ou sobra) do mês em destaque', await b.js(`/Falta agendar em|Sobra prevista em|Recebido [+] agendado em/i.test(document.querySelector('#view .hero').innerText)`));
    check('Previsão: nada estimado na tela', await b.js(`!/estimad/i.test(document.getElementById('view').innerText)`));
    check('barra inferior marca "Plano do mês" na Previsão', await b.js(`document.querySelector('#tabs button[data-tab="plano"]').classList.contains('on')`));
    check('Previsão: quatro meses, cada um com a barra', await b.js(`document.querySelectorAll('#view details.pv-m').length === 4 && document.querySelectorAll('#view details.pv-m .pv-bar').length === 4`));
    r = await tocar('#view details.pv-m > summary', true);
    check('Previsão: mês abre por toque com a composição', r.ok && (await b.js(`(() => { const d = document.querySelector('#view details.pv-m'); return d.open && ['Agendado', 'Precisa', 'Média'].every(k => d.innerText.includes(k)); })()`)), r.motivo);
    check('Previsão: sem rolagem horizontal', await semOverflow());
    await b.foto(path.join(SAIDA, 'celular-previsao.png'), true);
    await b.js(`UI.aberto={};go('inicio')`);

    titulo('Cenário: registrar um gasto e ver a semanada mudar na hora');
    await b.js(`UI.aberto={};go('inicio')`);
    const antes = await b.js(`(() => { const w = painel().semana; return { gasto: w.gasto, pode: w.podeGastar, orc: w.orcamento }; })()`);
    await tocar('details.hj-sem > summary', true);
    r = await tocar('details.hj-sem .acoes2 .btn:first-child', true);
    check('"+ Gasto" na linha da semanada abre o formulário', r.ok && (await b.js(`!!document.getElementById('g-valor')`)), r.motivo);
    const valor = Math.round(antes.pode + 70);   // passa 70 do orçamento
    await b.js(`document.getElementById('g-valor').value = '${valor}'; document.getElementById('g-desc').value = 'Mercado da semana'; document.getElementById('g-cat').value = 'Mercado'; gAtualiza();`);
    r = await tocar('#modal-box .btn:not(.ghost):not(.sec)', true);
    await espera(300);
    const depois = await b.js(`(() => { const w = painel().semana; return { gasto: w.gasto, acima: w.acima }; })()`);
    check('semanada atualizada na hora', Math.abs(depois.gasto - antes.gasto - valor) < 0.01, JSON.stringify({ antes, depois, valor }));
    check('linha da semanada mostra "acima"', await b.js(`document.querySelector('.hj-sem').innerText.includes('acima')`));
    check('aviso confirma como ficou a semana', await b.js(`document.getElementById('toast').innerText.includes('acima do orçamento')`),
      await b.js(`document.getElementById('toast').innerText`));
    await b.foto(path.join(SAIDA, 'celular-semanada-estourou.png'));

    titulo('Revisão da semana (orçamento-base em uso)');
    await b.js(`(async () => { const mes = stHoje().slice(0, 7); const { orc, mapa } = AC.rascunhoOrcamento(mes);
      await AC.ativarOrcamento(mes, Object.assign({}, orc, { mapaModelo: mapa })); await AC.novaRevisao(); UI.aberto = {}; UI.ent = 'PF'; go('inicio'); })()`);
    await espera(150);
    check('Hoje: cartão da revisão', await visivel('.rv-card'));
    check('Hoje com o cartão: no máximo uma caixa de atenção', (await b.js(`document.querySelectorAll('#view .atc').length`)) <= 1);
    r = await tocar('.rv-card', true);
    check('tocar no cartão abre a revisão', r.ok, r.motivo);
    await telaOk('Revisão da semana', true, 'revisao');
    check('barra inferior marca "Plano do mês" na revisão', await b.js(`document.querySelector('#tabs button[data-tab="plano"]').classList.contains('on')`));
    check('Revisão: nada estimado', await b.js(`!/estimad/i.test(document.getElementById('view').innerText)`));
    check('Revisão: PJ e PF no topo + Nova análise', await b.js(`(() => { const t = document.querySelector('#view .hero').innerText; return t.includes('PJ fecha com') && t.includes('PF fecha com') && t.includes('Nova análise'); })()`));
    await b.foto(path.join(SAIDA, 'celular-revisao.png'), true);
    const nSug = await b.js(`document.querySelectorAll('#view .rv-s').length`);
    if (nSug) {
      const marcadas = await b.js(`document.querySelectorAll('#view .rv-s input:checked').length`);
      r = await tocar('#view .rv-s input', true);
      check('Revisão: marcar/desmarcar um ajuste por toque', r.ok && (await b.js(`document.querySelectorAll('#view .rv-s input:checked').length`)) !== marcadas, r.motivo);
      if (!(await b.js(`document.querySelectorAll('#view .rv-s input:checked').length`))) await tocar('#view .rv-s input', true);
      r = await tocar('#view .rv-sug .acoes2 .btn:not(.sec)', true);
      await espera(400);
      check('Revisão: aprovar por toque grava só no mês', r.ok && (await b.js(`/aprovad/.test(document.getElementById('toast').innerText) && Object.keys((ST.cfg.orcamento.ajustes || {})[stHoje().slice(0, 7)] || {}).length > 0`)),
        r.motivo || await b.js(`document.getElementById('toast').innerText`));
    } else check('Revisão sem ajustes: "continua adequado" ou "fecha o mês"', await b.js(`/continua adequado|Fecha o mês/.test(document.querySelector('#view .hero').innerText)`));
    r = await tocar('#view details.hj > summary', true);
    check('Revisão: detalhes abrem por toque', r.ok && (await b.js(`document.querySelector('#view details.hj').open`)), r.motivo);
    await b.js(`document.querySelectorAll('#view details.hj').forEach(d => { d.open = true; })`); await espera(60);
    check('Revisão aberta: sem rolagem horizontal', await semOverflow());
    await b.foto(path.join(SAIDA, 'celular-revisao-aberta.png'), true);
    await b.js(`UI.aberto={};go('inicio')`);

    titulo('Tablet / celular deitado (800×600)');
    await b.tela(800, 600, true);
    for (const id of ['inicio', 'revisao', 'distribuir', 'gastos', 'reservas', 'previsao', 'plano', 'conciliar']) { await b.js(`go('${id}')`); check(`${id}: sem rolagem horizontal`, await semOverflow()); }

    // ── COMPUTADOR ────────────────────────────────────────
    titulo('Computador (1366×800): menu lateral esquerdo');
    await b.tela(1366, 800, false);
    await b.js(`go('inicio')`);
    check('menu lateral visível', await visivel('#lateral'));
    check('barra inferior escondida', !(await visivel('#tabs')));
    check('botão + flutuante escondido', !(await visivel('.fab')));
    await b.js(`UI.aberto={};go('inicio')`);
    check('Hoje no computador: linhas já abertas', await b.js(`document.querySelectorAll('details.hj').length > 0 && [...document.querySelectorAll('details.hj')].every(d => d.open)`));
    await b.js(`go('distribuir')`);
    check('Distribuir no computador: destinos já abertos', await b.js(`[...document.querySelectorAll('details.dest')].every(d => d.open)`));
    await b.js(`go('inicio')`);
    const ids = await b.js(`[...document.querySelectorAll('#lateral .lat-nav button[data-tab]')].map(x => x.dataset.tab)`);
    check('menu lateral tem todas as seções', ids.join(',') === 'plano,revisao,gastos,reservas,orcamento,previsao,calendario,movs,conciliar,dividas,ajustes', ids.join(','));
    check('⋯ do topo escondido no computador', !(await visivel('#bt-mais')));
    for (const id of ids) {
      r = await tocar(`#lateral button[data-tab="${id}"]`, false);
      check(`clique em "${id}"`, r.ok, r.motivo);
      await telaOk(id, false, id);
      check(`"${id}" marcado como atual no menu`, await b.js(`document.querySelector('#lateral button[data-tab="${id}"]').classList.contains('on')`));
      await b.foto(path.join(SAIDA, `desktop-${id}.png`), true);
    }
    r = await tocar('#lateral .lat-novo', false);
    check('"+ Registrar" abre o menu de registro', r.ok && (await b.js(`document.getElementById('modal').classList.contains('on')`)), r.motivo);
    await tocar('#modal-box .btn.ghost', false);
    r = await tocar('#mk-sb-fab', false);
    check('menu geral do Meu Studio (☰) abre por cima', r.ok && (await b.js(`document.getElementById('mk-sidebar').classList.contains('mk-on')`)), r.motivo);
    await b.js('mkSidebarClose()');
    await b.js(`go('inicio')`);
    await espera(450);   // animação do menu geral fechando
    await b.foto(path.join(SAIDA, 'desktop-inicio.png'));

    await b.js(`UI.ent = 'PF'; UI.mes = FX.mesDe(stHoje()); go('plano')`);
    check('Sazonais mostra a divisão em categorias no checklist', await b.js(`(() => {
      const itens = document.querySelector('.q-categorias');
      return itens && itens.textContent.includes('Roupas') && itens.textContent.includes('Presentes');
    })()`));
    check('pagamento marcado continua riscado no dia e sai das pendências', await b.js(`(async () => {
      const item = await AC.salvarItem({ mes: UI.mes, entidade: 'PF', tipo: 'pagamento', dia: 1,
        descricao: 'Conta checklist', valor: 30, avulso: true });
      render();
      const antes = [...document.querySelectorAll('.q-check')].find(el => el.textContent.includes('Conta checklist'));
      if (!antes?.querySelector('button') || antes.classList.contains('q-check-feito')) return false;
      await AC.pagarItem(item.id, { data: stHoje(), valor: 30 });
      render();
      const depois = [...document.querySelectorAll('.q-check-feito')].find(el => el.textContent.includes('Conta checklist'));
      return !!depois && depois.textContent.includes('Pago') && !!depois.querySelector('.plano-desmarcar') && !depois.querySelector('.plano-editar');
    })()`));

    check('dia 11 distribui o saldo pelas pendências do dia 1 sem antecipar dia 15', await b.js(`(() => {
      const atrasado = { venc: '2026-12-01', valor: 800 };
      const depois = { venc: '2026-12-15', valor: 500 };
      const plano = distribuirSaldoHoje({ saldoInformado: 600, destinos: [depois, atrasado] }, [], { hoje: '2026-12-11' });
      return plano.usar === 600 && plano.falta === 200 && plano.sobra === 0 &&
        plano.porDestino.get(atrasado) === 600 && !plano.porDestino.has(depois);
    })()`));

    check('investimento pago pela conta conserva sua categoria e atualiza a meta', await b.js(`(async () => {
      UI.ent = 'PJ';
      const conta = FX.contaPadrao(ST.contas, 'PJ', 'corrente');
      await AC.registrarGasto({ entidade: 'PJ', categoria: 'Investimentos', descricao: 'Investimento direto do checklist',
        valor: 40, data: stHoje(), contaId: conta.id });
      const mov = stMovs().find(m => m.descricao === 'Investimento direto do checklist');
      return mov?.categoria === 'Investimentos' && mov.contaId === conta.id && mov.valorDireto === 40 &&
        stConta(mov.caixinhaId)?.finalidade === 'cursos';
    })()`));

    check('Calendário mantém o saldo informado nas decisões do mês', await b.js(`(() => {
      const ctx = contextoDoPlano(FX.mesDe(stHoje()));
      const K = FX.calendario(ctx, { entidades: ['PJ', 'PF'] });
      return K.saldos.PJ === 2000 && K.saldos.PF === 2000 && K.inicio === 4000;
    })()`));

    await b.js(`UI.ent = 'PF'; go('plano')`);
    check('plano desktop coloca checklist e saldo lado a lado', await b.js(`(() => {
      const lista = document.querySelector('.q-cam').getBoundingClientRect();
      const saldo = document.querySelector('.plano-saldo').getBoundingClientRect();
      return lista.right < saldo.left && Math.abs(lista.top - saldo.top) < 2;
    })()`));
    const itemEdicao = await b.js(`(() => {
      const i = ST.itens.find(i => i.mes === UI.mes && i.entidade === 'PF' && i.tipo === 'pagamento' &&
        /^orc:l:/.test(i.origemItemId) && document.querySelector('.plano-editar[onclick*="' + i.id + '"]'));
      document.querySelectorAll('.plano-proximos').forEach(el => el.open = true);
      window._antesEdicao = stMovs().length;
      return { id: i.id, valor: i.valor + 27, origem: i.origemItemId };
    })()`);
    r = await tocar(`.plano-editar[onclick*="${itemEdicao.id}"]`, false);
    check('desktop: clicar no valor abre edição da conta', r.ok && await visivel('#vc-valor'), r.motivo);
    await b.js(`document.querySelector('#vc-valor').value = valIn(${itemEdicao.valor})`);
    await tocar('#modal-box .btn:not(.ghost)', false);
    await espera(130);
    check('editar recalcula a conta neste mês sem criar pagamento e preserva os próximos meses', await b.js(`(async () => {
      await AC.sincronizarMes(UI.mes);
      const atual = stItem('${itemEdicao.id}');
      const seguinte = ORC.gerarItensMes(ST.cfg.orcamento, FX.addMes(UI.mes, 1), ST.cfg, ST.contas)
        .find(i => 'orc:' + i.chave === atual.origemItemId);
      return atual.valor === ${itemEdicao.valor} && stMovs().length === window._antesEdicao &&
        seguinte && seguinte.valor !== atual.valor;
    })()`));
    await b.js(`window.scrollTo(0, 0)`);
    await b.foto(path.join(SAIDA, 'desktop-plano-editavel.png'));
    await b.js(`go('reservas')`);
    check('Reservas separa contas e caixinhas para metas no desktop', await b.js(`!!document.querySelector('.reservas-contas') && !!document.querySelector('.reservas-metas')`));
    await b.foto(path.join(SAIDA, 'desktop-reservas-organizadas.png'));

    check('dia 11 omite semana 1 sem aporte, mas conserva uma conta vencida', await b.js(`(() => {
      const semana = ST.contas.find(c => c.entidade === 'PF' && c.finalidade === 'semanada');
      const ctx = { ...stCtx('2026-12'), hoje: '2026-12-11' };
      const dados = { entidade: 'PF', _status: 'atrasado', _data: '2026-12-01', _semana: 1, _realizado: 0, _direto: 0, _falta: 375, valor: 375 };
      const s1 = { ...dados, id: 'semana-teste', tipo: 'aporte', caixinhaId: semana.id, descricao: 'Semanada de teste' };
      const conta = { ...dados, id: 'conta-teste', tipo: 'pagamento', descricao: 'Conta atrasada de teste' };
      const Q = { entidade: 'PF', destinos: [] };
      const renderizar = i => cartaoCaminho(Q, [i, conta], ctx, false, { porDestino: new Map() });
      const pendente = renderizar(s1);
      const parcial = renderizar({ ...s1, _realizado: 90, _status: 'parcial-atrasado' });
      return !pendente.includes(s1.descricao) && pendente.includes('Editar valor') &&
        parcial.includes('Guardado · semana encerrada') && parcial.includes(brl(90)) &&
        !parcial.includes('Marcar guardado');
    })()`));

    await b.js(`UI.ent = 'PF'; go('plano')`);
    r = await tocar('.plano-desmarcar[onclick*="' + (await b.js("ST.itens.find(i => i.descricao === 'Conta checklist').id")) + '"]', false);
    check('desmarcar pagamento abre a confirmação', r.ok && await visivel('#modal-box .btn:not(.ghost)'), r.motivo);
    await tocar('#modal-box .btn:not(.ghost)', false);
    await espera(200);
    check('desmarcar reabre edição PF e mantém o gasto em Movimentos', await b.js(`(() => {
      const mov = stMovs().find(m => m.descricao === 'Conta checklist');
      const item = ST.itens.find(i => i.descricao === 'Conta checklist');
      return !!document.querySelector('#vc-valor') && !!mov && mov.semVinculo &&
        !!document.querySelector('.plano-editar[onclick*="' + item.id + '"]');
    })()`));
    await b.js('fecharModal()');

    titulo('Erros de JavaScript');
    check('nenhum erro no console', b.erros.length === 0, b.erros.slice(0, 3).join(' | '));
  } catch (e) {
    falhas++; console.log('   ✗ falhou: ' + (e.stack || e));
  } finally {
    await b.fechar();
  }
  console.log(`\n${falhas ? '✗' : '✓'} ${ok} verificações ok, ${falhas} falha(s) · fotos em ${SAIDA}`);
  process.exit(falhas ? 1 : 0);
})();
