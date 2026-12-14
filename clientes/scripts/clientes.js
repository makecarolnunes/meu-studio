// ══════════════════════════════════════════════════════════
//  CONSTANTES
// ══════════════════════════════════════════════════════════
const MONTHS = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho',
                'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const DIAS   = ['domingo','segunda','terça','quarta','quinta','sexta','sábado'];
const SRV_ICON = {
  'Maquiagem':'💄', 'Cabelo':'💇‍♀️', 'Maquiagem e Cabelo':'✨',
  'Maquiagem no Studio':'💄', 'Maquiagem e Cabelo no Studio':'✨', 'Cabelo no Studio':'💇‍♀️',
  'Maquiagem em domicílio':'💄', 'Maquiagem e Cabelo em domicílio':'✨', 'Cabelo em domicílio':'💇‍♀️',
  'Curso de Automaquiagem':'📚'
};

const CAL_ID = 'c82d7e89c34b742daed656c5aa3113d25cb3feda4e8f159936750f2e17473b38@group.calendar.google.com';

// ── DATA ──────────────────────────────────────────────────
let entries        = JSON.parse(localStorage.getItem('mk_entries') || '[]');
let calMap         = {};
let selMonth       = new Date().getMonth();
let selYear        = new Date().getFullYear();
let curFilter      = 'todos';


// 6.G.1 · Contatos de clientes (telefone WhatsApp)
// Map { nome_normalizado: { telefone, obs, nomeOriginal } }
let contatos = (() => {
  try { return JSON.parse(localStorage.getItem('mk_cliente_contatos') || '{}'); }
  catch(_) { return {}; }
})();

// ── FOLLOW UP ─────────────────────────────────────────────
let fuEntryMap  = {};   // id → entry (populado em render)
let fuActiveId  = null; // id do entry aberto no modal
let fuActiveType= 'pos-imediato';

function safeJSONcli(s, fb) { try { return s ? JSON.parse(s) : fb; } catch(_) { return fb; } }

// ── UTILS ─────────────────────────────────────────────────
function todayStr() {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
}

// ══════════════════════════════════════════════════════════
//  STATUS REAL DO ATENDIMENTO
//  Regra: se a data do serviço ainda não chegou → Previsto
//  independentemente de o pagamento já ter sido feito.
// ══════════════════════════════════════════════════════════
function statusDoAtendimento(entry) {
  const dateServ = entry.dataServ || entry.dataPag;
  if (dateServ && dateServ > todayStr()) return 'Previsto';
  return entry.status || 'Previsto';
}

function dot(state) {
  const labels = { syncing:'Carregando...', ok:'', offline:'Sem conexão' };
  const el = document.getElementById('hsub');
  if (el) el.textContent = labels[state] || '';
}

// ══════════════════════════════════════════════════════════
//  NAVEGAÇÃO
// ══════════════════════════════════════════════════════════
function chm(d) {
  equipe = null;
  selMonth += d;
  if (selMonth < 0)  { selMonth = 11; selYear--; }
  if (selMonth > 11) { selMonth = 0;  selYear++; }
  calMap = {};
  render();
  loadCalendar();
}

function setF(btn) {
  curFilter = btn.dataset.f;
  document.querySelectorAll('.ftab').forEach(b => b.classList.toggle('on', b === btn));
  render();
}

function checkAuth() {
  const session = localStorage.getItem('mk_auth_v2');
  if (session) {
    try {
      const { expires } = JSON.parse(session);
      if (Date.now() < expires) return;
    } catch(_) {}
    localStorage.removeItem('mk_auth_v2');
  }
  window.location.href = '../';
}

function syncAll() {
  dot('syncing');
  calMap = {};
  loadFromSupabase();
  loadCalendar();
}

async function loadFromSupabase() {
  try {
    dot('syncing');
    const [entriesResult, contatosResult, orcs] = await Promise.all([
      DB.entries.list(),
      DB.clienteContatos.list().catch(() => ({})),
      DB.orcamentos.fechadosClientes().catch(() => null),
    ]);
    orcamentos = orcs || [];
    if (Array.isArray(entriesResult)) {
      entries = entriesResult;
      localStorage.setItem('mk_entries', JSON.stringify(entries));
    }
    if (contatosResult && typeof contatosResult === 'object') {
      contatos = contatosResult;
      try { localStorage.setItem('mk_cliente_contatos', JSON.stringify(contatos)); } catch(_) {}
    }
    dot('ok');
    if (!orcs) document.getElementById('hsub').textContent = 'Somente Financeiro · orçamentos indisponíveis';
  } catch(e) {
    dot('offline');
  }
  render();
}

// ══════════════════════════════════════════════════════════
//  6.G.1 · WhatsApp — telefone por cliente + mensagem rápida
// ══════════════════════════════════════════════════════════
function clientePhone(nomeCliente) {
  const key = String(nomeCliente || '').trim().toLowerCase();
  const c = contatos[key];
  return c ? c.telefone : '';
}

function _waMessageFor(entry) {
  const nome    = (entry.cliente || 'oi').split(' ')[0]; // primeiro nome
  const horario = matchHorario(entry) || '';
  const dateStr = entry.dataServ || entry.dataPag;
  const isToday = dateStr === todayStr();
  const amanha  = new Date(); amanha.setDate(amanha.getDate() + 1);
  const amanhaStr = amanha.toISOString().split('T')[0];
  const isAmanha = dateStr === amanhaStr;
  const srv = entry.servico || 'atendimento';

  let dataLabel = '';
  if (isToday)       dataLabel = 'hoje';
  else if (isAmanha) dataLabel = 'amanhã';
  else if (dateStr) {
    const [y,m,d] = dateStr.split('-');
    dataLabel = `dia ${d}/${m}`;
  }

  const h = horario ? `, às ${horario}` : '';
  return `Oi, ${nome}! 🤍\n\nPassando para confirmar seu ${srv.toLowerCase()} ${dataLabel}${h}.\n\nSe tiver alguma dúvida, me chama por aqui. Até já!`;
}

// Normaliza para o formato wa.me: DDI 55 + DDD + número (só dígitos)
function normalizeWaPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  return digits.length === 11 ? '55' + digits : (digits.startsWith('55') ? digits : '55' + digits);
}

async function waOpen(eid) {
  const entry = fuEntryMap[eid];
  if (!entry) { console.warn('waOpen: entry não encontrada', eid); return; }
  let phone = clientePhone(entry.cliente);
  if (!phone) {
    // Não está nos contatos — tenta buscar no cadastro de orçamentos
    const fromOrca = normalizeWaPhone(guessPhone(entry.cliente));
    if (fromOrca) {
      phone = fromOrca;
      // Salva no contato para abrir direto da próxima vez
      const key = entry.cliente.trim().toLowerCase();
      contatos[key] = { telefone: phone, obs: '', nomeOriginal: entry.cliente };
      try { localStorage.setItem('mk_cliente_contatos', JSON.stringify(contatos)); } catch(_) {}
      DB.clienteContatos.upsert(entry.cliente, phone, '').catch(err =>
        console.warn('[contatos] save falhou:', err)
      );
      render();
    }
  }
  if (!phone) {
    // Sem telefone em nenhuma fonte — pergunta agora e salva
    const novo = prompt(
      `Telefone de ${entry.cliente} para WhatsApp:\n(com DDD, ex: 21987654321)`,
      ''
    );
    if (novo === null) return;
    const digits = String(novo).replace(/\D/g, '');
    if (digits.length < 10) { alert('Telefone inválido. Use DDD + número.'); return; }
    phone = digits.length === 11 ? '55' + digits : (digits.startsWith('55') ? digits : '55' + digits);
    // UI otimista — salva localmente e dispara save no Supabase
    const key = entry.cliente.trim().toLowerCase();
    contatos[key] = { telefone: phone, obs: '', nomeOriginal: entry.cliente };
    try { localStorage.setItem('mk_cliente_contatos', JSON.stringify(contatos)); } catch(_) {}
    DB.clienteContatos.upsert(entry.cliente, phone, '').catch(err =>
      console.warn('[contatos] save falhou:', err)
    );
    render();
  }

  const msg = _waMessageFor(entry);
  const url = `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
  window.open(url, '_blank', 'noopener');
}

function waEditPhone(eid) {
  const entry = fuEntryMap[eid];
  if (!entry) return;
  const key = entry.cliente.trim().toLowerCase();
  const atual = contatos[key] ? contatos[key].telefone : '';
  const v = prompt(
    `Telefone de ${entry.cliente}:\n(deixe vazio para remover)`,
    atual ? atual.replace(/^55/, '') : ''
  );
  if (v === null) return;
  const trimmed = String(v).trim();
  if (!trimmed) {
    delete contatos[key];
    try { localStorage.setItem('mk_cliente_contatos', JSON.stringify(contatos)); } catch(_) {}
    DB.clienteContatos.delete(key).catch(err => console.warn('[contatos] delete falhou:', err));
    render();
    return;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10) { alert('Telefone inválido. Use DDD + número.'); return; }
  const phone = digits.length === 11 ? '55' + digits : (digits.startsWith('55') ? digits : '55' + digits);
  contatos[key] = { telefone: phone, obs: (contatos[key] && contatos[key].obs) || '', nomeOriginal: entry.cliente };
  try { localStorage.setItem('mk_cliente_contatos', JSON.stringify(contatos)); } catch(_) {}
  DB.clienteContatos.upsert(entry.cliente, phone, '').catch(err =>
    console.warn('[contatos] save falhou:', err)
  );
  render();
}

// ══════════════════════════════════════════════════════════
//  GOOGLE AGENDA — busca horários dos eventos salvos
//  pelo sistema de Confirmação de Agendamento.
//  Formato do título: "10h00 - 11h00 | Nome | Serviço | Local"
// ══════════════════════════════════════════════════════════
async function loadCalendar() {
  if (!window.cowork) return;
  try {
    const start = new Date(selYear, selMonth, 1).toISOString();
    const end   = new Date(selYear, selMonth + 1, 0, 23, 59, 59).toISOString();
    const result = await window.cowork.callMcpTool(
      'mcp__26a09c15-4d33-4f5b-87c7-da8ae7d87b7c__list_events',
      { calendarId: CAL_ID, timeMin: start, timeMax: end }
    );
    const items = result?.items || result?.events || (Array.isArray(result) ? result : []);
    calMap = {};
    items.forEach(ev => {
      const title = ev.summary || ev.title || '';
      const parts = title.split(' | ');
      if (parts.length >= 2) {
        const rawTime   = parts[0].trim().split(' - ')[0].trim();
        const time      = rawTime.replace(/(\d{1,2})h(\d{2})/, '$1:$2').replace(/(\d{1,2})h$/, '$1:00');
        const rawClient = parts[1]?.trim();
        const dateStr   = (ev.start?.dateTime || ev.start?.date || '').split('T')[0];
        if (dateStr && rawClient && time) {
          if (!calMap[dateStr]) calMap[dateStr] = [];
          calMap[dateStr].push({ time, rawClient });
        }
      }
    });

    // Aviso se há entradas no mês mas nenhum horário encontrado no calendário
    const hasThisMonth = entries.some(e => {
      const date = e.dataServ || e.dataPag;
      if (!date) return false;
      const [y, m] = date.split('-');
      return parseInt(y) === selYear && parseInt(m) - 1 === selMonth;
    });
    const hasCalData = Object.keys(calMap).length > 0;
    document.getElementById('aviso').classList.toggle('show', hasThisMonth && !hasCalData);
    render();
  } catch(e) { /* Google Agenda não disponível */ }
}

function matchHorario(entry) {
  if (entry.hora) return entry.hora;
  if (!entry.cliente) return null;
  const date = entry.dataServ || entry.dataPag;
  if (!date || !calMap[date]?.length) return null;
  const cli = norm(entry.cliente);
  for (const ev of calMap[date]) {
    const ec = norm(ev.rawClient);
    if (ec === cli || ec.includes(cli) || cli.includes(ec)) return ev.time;
  }
  // fallback: primeiro nome (mínimo 3 caracteres)
  const first = cli.split(' ')[0];
  if (first.length >= 3) {
    for (const ev of calMap[date]) {
      if (norm(ev.rawClient).includes(first)) return ev.time;
    }
  }
  return null;
}

function norm(s) {
  return (s || '').toLowerCase().trim().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// ══════════════════════════════════════════════════════════
//  RENDER
// ══════════════════════════════════════════════════════════
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
}

function categoria(servicos) {
  const texto = servicos.map(norm).filter(s => !/curso|aula|automaq/.test(s)).join(' ');
  const make = /\b(maq|maquiagem|maquiagens|make|makeup)\b/.test(texto);
  const cabelo = /cabelo|penteado|escova|babyliss/.test(texto);
  return make ? (cabelo ? 'Maq + cabelo' : 'Só maquiagem') : cabelo ? 'Só cabelo' : 'Outros';
}

function atendimentos(financeiro, fechados, mes) {
  const rows = new Map();
  const vinculados = new Map();
  function incluir(e, data, servico, hora) {
    if (!data?.startsWith(mes + '-')) return;
    const nome = norm(e.cliente).replace(/\s+/g, ' ');
    const key = data + '|' + (nome || '#' + e.id);
    if (!rows.has(key)) rows.set(key, {...e, dataServ:data, nome, equipe:'', servicos:new Set(), hora:''});
    const r = rows.get(key);
    if (servico?.trim()) r.servicos.add(servico.trim());
    if (hora && (!r.hora || hora < r.hora)) r.hora = hora;
    if (e.tipo && !r.tipo && data === (e.dataServ || e.dataPag)) { r.id = e.id; r.tipo = e.tipo; }
    if (e.status === 'Realizado') r.status = e.status;
    if (norm(e.origem) === 'noiva') r.origem = 'Noiva';
    r.equipe ||= e.equipe?.trim().replace(/\s+/g, ' ') || '';
    r.responsavel ||= e.responsavel;
  }
  for (const o of fechados) {
    if (o.Status !== 'Fechado') continue;
    const slots = safeJSONcli(o.Obs?.split('__SLOTS__=')[1], []);
    const agenda = Array.isArray(slots) && slots.some(s => s?.data)
      ? slots.filter(Boolean) : [{data:o.DataEvento, servico:o.Servico}];
    vinculados.set(o.ID, {agenda, o});
    for (const s of agenda) {
      const data = s.data || o.DataEvento;
      incluir({id:'orc-'+o.ID+'-'+data, cliente:o.Cliente, origem:o.Origem, local:o.LocalTipo,
        equipe:o.Equipe, responsavel:o.Responsavel, status:'Previsto'}, data, s.servico || o.Servico, s.horario);
    }
  }
  for (const e of financeiro) {
    const id = e.obs?.match(/Orçamento\s+(\S+)/i)?.[1];
    const vinculo = vinculados.get(id);
    if (vinculo) {
      const {agenda, o} = vinculo;
      for (const s of agenda) {
        const data = s.data || o.DataEvento || e.dataServ || e.dataPag;
        incluir({...e, id:o.Cliente ? e.id : 'orc-'+o.ID+'-'+data, cliente:o.Cliente}, data, s.servico || e.servico);
      }
    } else incluir(e, e.dataServ || e.dataPag, e.servico);
  }
  return Array.from(rows.values(), r => ({...r, servico:[...r.servicos].join(' + '),
    grupo:categoria([...r.servicos]), time:norm(r.equipe)}));
}

let grupo = '', equipe = null, visiveis = [], orcamentos = [];
function exportar() {
  const cell = v => '"' + String(v || '').replace(/^([\s]*[=+@-])/, "'$1").replaceAll('"','""') + '"';
  const dados = [['Data','Hora','Cliente','Serviço','Categoria','Equipe de terceiros','Profissional','Situação'],
    ...visiveis.map(e => [e.dataServ,matchHorario(e),e.cliente,e.servico,e.grupo,e.equipe,e.responsavel,statusDoAtendimento(e)])];
  const csv = dados.map(row => row.map(cell).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF',csv], {type:'text/csv;charset=utf-8'}));
  a.download = 'clientes-' + visiveis[0].dataServ.slice(0,7) + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function render() {
  const hoje = todayStr();
  const el = id => document.getElementById(id);
  el('mlab').textContent = MONTHS[selMonth] + ' ' + selYear;
  const mes = selYear + '-' + String(selMonth+1).padStart(2,'0');
  const todas = atendimentos(entries, orcamentos, mes);
  const busca = norm(el('nome').value);
  const base = todas.filter(e => e.nome.includes(busca) && (curFilter === 'todos' ||
    (curFilter === 'Noiva' ? e.origem === 'Noiva' : statusDoAtendimento(e) === curFilter)));
  const porEquipe = e => equipe === null || e.time === equipe;
  const porGrupo = e => !grupo || e.grupo === grupo;
  const uniq = visiveis = base.filter(porEquipe).filter(porGrupo);
  const total = uniq.length;
  const clientes = new Set(uniq.map(e => e.nome).filter(Boolean)).size;
  const terceiros = uniq.filter(e => e.time).length;
  const previstos = todas.filter(e => statusDoAtendimento(e) === 'Previsto').length;
  el('msub').textContent = (todas.length - previstos) + ' realizados · ' + previstos + ' previstos';
  el('chips').innerHTML = [['Clientes únicas',clientes],['Atendimentos',total],['Equipe externa',terceiros]]
    .map(([label,n]) => `<div class="chip"><div class="chip-lbl">${label}</div><strong class="chip-val">${n}</strong></div>`).join('');
  const painel = el('painel');
  painel.replaceChildren();
  function barras(titulo, lista, opcoes, campo, ativo, mudar) {
    const bloco = document.createElement('div');
    bloco.innerHTML = '<h2>'+titulo+'</h2>';
    for (const [valor,label] of opcoes) {
      const n = lista.filter(e => e[campo] === valor).length;
      const pct = Math.round(100*n/(lista.length || 1));
      const btn = document.createElement('button');
      btn.setAttribute('aria-pressed', ativo === valor);
      btn.innerHTML = `<span>${esc(label)}</span><i><b style="width:${pct}%"></b></i><small>${pct}%</small><strong>${n}</strong>`;
      btn.onclick = () => { mudar(valor); render(); };
      bloco.append(btn);
    }
    painel.append(bloco);
  }
  const times = new Map(todas.filter(e=>e.time).map(e=>[e.time,e.equipe]));
  barras('Serviços', base.filter(porEquipe), ['Maq + cabelo','Só maquiagem','Só cabelo','Outros'].map(g=>[g,g]),
    'grupo', grupo, v => grupo = grupo === v ? '' : v);
  barras('Equipes de terceiros', base.filter(porGrupo), [...times, ['', 'Sem equipe externa']],
    'time', equipe, v => equipe = equipe === v ? null : v);
  el('csv').disabled = !total;
  el('resultado').textContent = total + (total === 1 ? ' atendimento' : ' atendimentos');
  if (grupo || equipe !== null || busca || curFilter !== 'todos') {
    const botao = document.createElement('button');
    botao.textContent = 'Limpar filtros';
    botao.onclick = () => { grupo=''; equipe=null; el('nome').value=''; setF(document.querySelector('[data-f="todos"]')); };
    el('resultado').append(botao);
  }
  const content = document.getElementById('content');

  if (total === 0) {
    content.innerHTML = `
      <div class="empty">
        <span class="ico">📋</span>
        <p>Nenhum atendimento encontrado em<br><strong>${MONTHS[selMonth]} ${selYear}</strong></p>
      </div>`;
    return;
  }

  // Ordenar por data → horário
  uniq.sort((a, b) => {
    const da = a.dataServ || a.dataPag || '';
    const db = b.dataServ || b.dataPag || '';
    if (da !== db) return da.localeCompare(db);
    return (matchHorario(a) || '99:99').localeCompare(matchHorario(b) || '99:99');
  });

  // Agrupar por data
  const byDate = {};
  uniq.forEach(e => {
    const d = e.dataServ || e.dataPag;
    if (!byDate[d]) byDate[d] = [];
    byDate[d].push(e);
  });

  content.innerHTML = Object.keys(byDate).sort().map(date => {
    const [y, m, d] = date.split('-').map(Number);
    const wd       = new Date(y, m - 1, d).getDay();
    const isToday  = date === hoje;
    const label    = `${String(d).padStart(2,'0')}/${String(m).padStart(2,'0')}`;
    const items    = byDate[date];

    const rows = items.map(e => {
      const status   = statusDoAtendimento(e);
      const isReal   = status === 'Realizado';
      const isNoiva  = e.origem === 'Noiva';
      const horario  = matchHorario(e);
      const icon     = SRV_ICON[e.servico] || '💅';
      const srv      = e.servico || '—';
      const localTag = e.local === 'Studio' || (e.servico||'').toLowerCase().includes('studio')
        ? 'Studio'
        : (e.local === 'Em Domicílio' || (e.servico||'').toLowerCase().includes('domicílio'))
          ? 'Domicílio' : (e.local || '');

      const equipeTag = e.equipe ? `<span style="display:inline-block;background:#e0f7fa;color:#006064;border-radius:8px;padding:1px 7px;font-size:.65rem;font-weight:600;margin-left:4px;vertical-align:middle">↑ ${esc(e.equipe)}</span>` : '';

      // Registro de follow ups já enviados para essa entry
      const eid   = String(e.id || "").replace(/[^a-zA-Z0-9_-]/g, "_") || (e.dataServ||e.dataPag||'') + '|' + (e.cliente||'').toLowerCase().trim();
      fuEntryMap[eid] = e;
      const fuHist   = fuGetHistory(eid);
      const fuBadge  = fuHist.length ? `<span class="fu-hist-dot">${fuHist.length}</span>` : '';
      const amanha   = new Date(); amanha.setDate(amanha.getDate() + 1);
      const amanhaStr = amanha.toISOString().split('T')[0];
      const fuLabel  = (e.dataServ || e.dataPag) === amanhaStr ? '📅 Confirmar amanhã' : '📲 Follow Up';

      const hasPhone = !!clientePhone(e.cliente);
      const waBtn = `<button class="wa-btn ${hasPhone ? 'wa-btn-ok' : 'wa-btn-empty'}" title="${hasPhone ? 'Abrir WhatsApp' : 'Adicionar telefone'}" oncontextmenu="event.preventDefault(); waEditPhone('${eid.replace(/'/g, "\\'")}'); return false;" onclick="event.stopPropagation(); waOpen('${eid.replace(/'/g, "\\'")}')">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.5 14.4c-.3-.1-1.8-.9-2-1-.3-.1-.5-.1-.7.1l-.7.9c-.2.2-.4.3-.7.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6.1-.1.3-.4.4-.5.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5-.1-.1-.7-1.7-1-2.3-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 .9-1 2.3 0 1.3.9 2.6 1.1 2.8.1.2 1.8 2.8 4.5 3.9.6.3 1.1.4 1.5.5.6.2 1.2.2 1.7.1.5-.1 1.8-.7 2-1.4.3-.7.3-1.3.2-1.5-.1-.1-.3-.2-.6-.3z M12 2.5C6.7 2.5 2.5 6.8 2.5 12c0 1.7.4 3.3 1.3 4.7L2 22l5.4-1.6c1.4.8 2.9 1.2 4.5 1.2 5.3 0 9.5-4.3 9.5-9.6 0-2.5-1-4.9-2.8-6.7C16.9 3.5 14.5 2.5 12 2.5zm0 17.4c-1.4 0-2.8-.4-4.1-1.1l-.3-.2-3.1.9.9-2.9-.2-.3c-.8-1.3-1.2-2.8-1.2-4.3 0-4.5 3.7-8.1 8.1-8.1 2.2 0 4.2.8 5.7 2.4 1.5 1.5 2.4 3.6 2.4 5.7 0 4.4-3.7 8-8.2 8z"/></svg>
      </button>`;

      return `
        <div class="entry ${isReal ? 'real' : 'prev'} ${isNoiva ? 'noiva' : ''} entry-fu">
          ${isNoiva ? `<div class="noiva-emoji">👰</div>` : ''}
          <div class="e-time">${horario
            ? `<div class="e-time-val">${esc(horario)}</div>`
            : `<div class="e-time-em">—</div>`}</div>
          <div class="e-info">
            <div class="e-name">${esc(e.cliente || '(sem nome)')}${equipeTag}</div>
            <div class="e-srv">
              ${icon} ${esc(srv)}
              ${localTag ? `<span class="e-local">${esc(localTag)}</span>` : ''}
            </div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:5px;flex-shrink:0">
            ${waBtn}
            ${isNoiva ? `<span class="noiva-tag">💍 Noiva</span>` : ''}
            <span class="badge ${isReal ? 'badge-real' : 'badge-prev'}">${isReal ? 'Realizado' : 'Previsto'}</span>
          </div>
          <div class="fu-row">
            <button class="fu-open-btn" onclick="event.stopPropagation(); openFuById('${eid.replace(/'/g, "\\'")}')">
              ${fuLabel}${fuBadge}
            </button>
          </div>
        </div>`;
    }).join('');

    return `
      <div class="dg ${isToday ? 'dg-today' : ''}">
        <div class="dg-hdr">
          <span class="dg-pill">${label}${isToday ? ' · hoje' : ''}</span>
          <span class="dg-wd">${DIAS[wd]}</span>
          ${items.length > 1 ? `<span class="dg-count">${items.length}</span>` : ''}
        </div>
        ${rows}
      </div>`;
  }).join('');
}

// ══════════════════════════════════════════════════════════
//  FOLLOW UP — Templates
// ══════════════════════════════════════════════════════════
const FU_TIPOS = {
  'd1': {
    label: 'Confirmar D-1',
    icon: '📅',
    hint: 'Enviar na véspera do atendimento',
    texto(nome, srv, horario, local) {
      const h = horario ? `, às ${horario}` : '';
      const l = local ? ` — ${local}` : '';
      return `Oi, ${nome}! 🤍\n\nPassei para lembrar que seu atendimento de ${srv||'make'} está confirmado para amanhã${h}${l}.\n\nSe tiver alguma dúvida de última hora, me chama aqui. Até amanhã!`;
    }
  },
  'pos-imediato': {
    label: 'Pós-atendimento',
    icon: '🌸',
    hint: 'Enviar no mesmo dia, logo após',
    texto(nome, srv) {
      return `Que lindo foi esse dia! Obrigada pela confiança, ${nome}. Foi uma alegria cuidar de você. 🤍\n\nManda foto quando puder — adoro ver o resultado no mundo real!`;
    }
  },
  'pos-24h': {
    label: 'Pós 24h',
    icon: '💬',
    hint: 'Enviar no dia seguinte',
    texto(nome, srv) {
      return `Oi, ${nome}! Tudo bem? Fiquei pensando em você — como foi o resto do dia? 💜`;
    }
  },
  'pos-7d': {
    label: 'Depoimento (7 dias)',
    icon: '🌟',
    hint: 'Pedir depoimento e feedback',
    texto(nome, srv) {
      return `Oi, ${nome}! Espero que esteja ótima. 🤍\n\nFicou curiosa — a make segurou bem? Ficaria muito feliz se você quisesse me contar como foi a experiência!\n\nE se quiser deixar um depoimento, adoraria — ajuda muito uma freelancer como eu. 🙏`;
    }
  },
  'indicacao': {
    label: 'Indicação',
    icon: '💛',
    hint: 'Pedir indicação de amigas',
    texto(nome, srv) {
      return `Oi, ${nome}! Espero que esteja ótima. 🤍\n\nSe você gostou do atendimento e tiver amigas que precisem de make para noiva ou evento, fico feliz que me indique!\n\nObrigada pela confiança. 🙏`;
    }
  },
  'reconexao': {
    label: 'Reconexão (30-60d)',
    icon: '💌',
    hint: 'Manter relacionamento ativo',
    texto(nome, srv) {
      return `Oi, ${nome}! Faz um tempinho que não falamos. Tudo bem? Se tiver algum evento chegando, me chama! 💜`;
    }
  }
};

// ══════════════════════════════════════════════════════════
//  FOLLOW UP — Storage
// ══════════════════════════════════════════════════════════
function fuGetHistory(eid) {
  const all = safeJSONcli(localStorage.getItem('mk_fu_history_cli'), {});
  return all[String(eid)] || [];
}
function fuAddHistory(eid, record) {
  const all = safeJSONcli(localStorage.getItem('mk_fu_history_cli'), {});
  const key = String(eid);
  if (!all[key]) all[key] = [];
  all[key].unshift(record);
  localStorage.setItem('mk_fu_history_cli', JSON.stringify(all));
}

// ══════════════════════════════════════════════════════════
//  FOLLOW UP — Lógica de abertura
// ══════════════════════════════════════════════════════════
function guessPhone(nome) {
  const orca = safeJSONcli(localStorage.getItem('orca_entries'), []);
  const n = (nome || '').toLowerCase().trim();
  let match = orca.find(o => (o.Cliente || '').toLowerCase().trim() === n);
  if (!match) {
    const first = n.split(' ')[0];
    if (first.length >= 3)
      match = orca.find(o => (o.Cliente || '').toLowerCase().startsWith(first));
  }
  return match ? (match.Telefone || '') : '';
}

function openFuById(eid) {
  const entry = fuEntryMap[eid];
  if (!entry) return;
  fuActiveId = eid;

  const amanha = new Date();
  amanha.setDate(amanha.getDate() + 1);
  const amanhaStr = amanha.toISOString().split('T')[0];
  const dataEntry = entry.dataServ || entry.dataPag || '';
  if (dataEntry === amanhaStr) fuActiveType = 'd1';
  else if (dataEntry > todayStr()) fuActiveType = 'd1';
  else fuActiveType = 'pos-imediato';

  const phone = guessPhone(entry.cliente);
  fuRenderModal(entry, phone);
}

function setFuType(tipo) {
  fuActiveType = tipo;
  const entry = fuEntryMap[fuActiveId];
  if (!entry) return;
  document.querySelectorAll('.fu-tipo-btn').forEach(b =>
    b.classList.toggle('on', b.dataset.tipo === tipo)
  );
  const nome    = (entry.cliente || '').split(' ')[0] || 'cliente';
  const srv     = entry.servico || '';
  const horario = matchHorario(entry) || '';
  const local   = entry.local || '';
  const tpl     = FU_TIPOS[tipo];
  const msgEl   = document.getElementById('fu-msg-preview');
  if (msgEl && tpl) msgEl.textContent = tpl.texto(nome, srv, horario, local);
  const hintEl = document.getElementById('fu-tipo-hint');
  if (hintEl && tpl) hintEl.textContent = tpl.hint;
}

function closeFu() {
  const m = document.getElementById('fu-modal');
  if (m) { m.classList.remove('show'); setTimeout(() => m.remove(), 200); }
  fuActiveId = null;
}

function fuGetCurrentText() {
  const el = document.getElementById('fu-msg-preview');
  return el ? (el.innerText || el.textContent || '') : '';
}

function fuSendWA() {
  const entry = fuEntryMap[fuActiveId];
  if (!entry) return;
  const text     = fuGetCurrentText();
  const rawPhone = (document.getElementById('fu-phone-input').value || '').replace(/\D/g, '');
  if (!rawPhone) { alert('Informe o telefone da cliente para abrir o WhatsApp!'); return; }
  const phone = rawPhone.startsWith('55') ? rawPhone : '55' + rawPhone;
  window.open('https://wa.me/' + phone + '?text=' + encodeURIComponent(text), '_blank');
  const tpl = FU_TIPOS[fuActiveType];
  fuAddHistory(fuActiveId, { date: todayStr(), tipo: 'wa', label: tpl ? tpl.icon + ' ' + tpl.label : fuActiveType });
  fuRefreshHistory(fuActiveId);
  render(); // atualiza badge do botão no card
}

function fuCopy() {
  const text = fuGetCurrentText();
  if (!text) return;
  const tpl = FU_TIPOS[fuActiveType];
  const doLog = () => {
    fuAddHistory(fuActiveId, { date: todayStr(), tipo: 'copy', label: tpl ? tpl.icon + ' ' + tpl.label + ' (copiado)' : fuActiveType });
    fuRefreshHistory(fuActiveId);
    render();
    const btn = document.querySelector('.fu-btn-copy');
    if (btn) { btn.textContent = '✅ Copiado!'; setTimeout(() => btn.textContent = '📋 Copiar', 2000); }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(doLog).catch(() => { _fuFallbackCopy(text); doLog(); });
  } else { _fuFallbackCopy(text); doLog(); }
}
function _fuFallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); } catch(_) {}
  document.body.removeChild(ta);
}

function fuRefreshHistory(eid) {
  const hist  = fuGetHistory(eid);
  const el    = document.getElementById('fu-hist-list');
  if (!el) return;
  el.innerHTML = hist.length
    ? hist.slice(0, 8).map(h => `
        <div class="fu-hist-item">
          <span class="fu-hist-label">${h.label || h.tipo || '—'}</span>
          <span class="fu-hist-date">${fuFmtDate(h.date)}</span>
        </div>`).join('')
    : '<div class="fu-hist-empty">Nenhum follow up enviado ainda</div>';
}
function fuFmtDate(d) {
  if (!d) return '';
  const [, m, dd] = d.split('-');
  return `${dd}/${m}`;
}

// ══════════════════════════════════════════════════════════
//  FOLLOW UP — Render do modal
// ══════════════════════════════════════════════════════════
function fuRenderModal(entry, phone) {
  const existing = document.getElementById('fu-modal');
  if (existing) existing.remove();

  const nome    = (entry.cliente || '').split(' ')[0] || 'cliente';
  const srv     = entry.servico || '';
  const horario = matchHorario(entry) || '';
  const local   = entry.local || '';
  const tpl     = FU_TIPOS[fuActiveType];
  const msgText = tpl ? tpl.texto(nome, srv, horario, local) : '';
  const eid     = fuActiveId;
  const hist    = fuGetHistory(eid);

  const tipoTabs = Object.entries(FU_TIPOS).map(([k, v]) =>
    `<button class="fu-tipo-btn${fuActiveType === k ? ' on' : ''}" data-tipo="${k}" onclick="setFuType('${k}')">${v.icon} ${v.label}</button>`
  ).join('');

  const histHTML = hist.length
    ? hist.slice(0, 8).map(h => `
        <div class="fu-hist-item">
          <span class="fu-hist-label">${h.label || h.tipo || '—'}</span>
          <span class="fu-hist-date">${fuFmtDate(h.date)}</span>
        </div>`).join('')
    : '<div class="fu-hist-empty">Nenhum follow up enviado ainda</div>';

  const modal = document.createElement('div');
  modal.id = 'fu-modal';
  modal.className = 'fu-overlay';
  modal.innerHTML = `
    <div class="fu-box">
      <div class="fu-hdr">
        <div class="fu-hdr-left">
          <div class="fu-hdr-name">📲 Follow Up</div>
          <div class="fu-hdr-sub">${entry.cliente || '—'} · ${srv || '—'}</div>
        </div>
        <button class="fu-close-btn" onclick="closeFu()">✕</button>
      </div>
      <div class="fu-body">
        <div class="fu-tipos" id="fu-tipos">${tipoTabs}</div>
        <div class="fu-tipo-hint" id="fu-tipo-hint">${tpl ? tpl.hint : ''}</div>
        <div class="fu-preview-wrap">
          <div class="fu-preview-label">Mensagem</div>
          <div class="fu-msg-preview" id="fu-msg-preview" contenteditable="true">${msgText}</div>
        </div>
        <div class="fu-phone-row">
          <label class="fu-phone-label">Telefone</label>
          <input type="tel" id="fu-phone-input" class="fu-phone-input"
            value="${phone || ''}" placeholder="(21) 99999-9999">
        </div>
        <div class="fu-actions">
          <button class="fu-btn-wa" onclick="fuSendWA()">📲 Abrir no WhatsApp</button>
          <button class="fu-btn-copy" onclick="fuCopy()">📋 Copiar</button>
        </div>
        <div class="fu-hist-section">
          <div class="fu-hist-title">Histórico de envios</div>
          <div id="fu-hist-list">${histHTML}</div>
        </div>
      </div>
    </div>`;
  document.body.appendChild(modal);
  requestAnimationFrame(() => modal.classList.add('show'));
  modal.addEventListener('click', ev => { if (ev.target === modal) closeFu(); });
}

// ══════════════════════════════════════════════════════════
//  GUIA ESTRATÉGICO DE FOLLOW UP
// ══════════════════════════════════════════════════════════
function openGuia() {
  const existing = document.getElementById('guia-modal');
  if (existing) { existing.remove(); return; }
  const modal = document.createElement('div');
  modal.id = 'guia-modal';
  modal.className = 'fu-overlay';
  modal.innerHTML = `
    <div class="fu-box guia-box">
      <div class="fu-hdr">
        <div class="fu-hdr-left">
          <div class="fu-hdr-name">📖 Guia de Follow Up</div>
          <div class="fu-hdr-sub">Referência estratégica</div>
        </div>
        <button class="fu-close-btn" onclick="this.closest('#guia-modal').remove()">✕</button>
      </div>
      <div class="fu-body">

        <div class="guia-section">
          <div class="guia-title">⏱ Timing ideal</div>
          <div class="guia-item"><span class="guia-badge guia-badge-fu">FU-1</span>48-72h após enviar orçamento</div>
          <div class="guia-item"><span class="guia-badge guia-badge-fu">FU-2</span>5-7 dias sem resposta</div>
          <div class="guia-item"><span class="guia-badge guia-badge-enc">ENC</span>7-10 dias após FU-2 — encerrar elegante</div>
          <div class="guia-item"><span class="guia-badge guia-badge-pos">D-1</span>Véspera do atendimento</div>
          <div class="guia-item"><span class="guia-badge guia-badge-pos">POS</span>Mesmo dia (imediato) + 24h + 7 dias</div>
        </div>

        <div class="guia-section">
          <div class="guia-title">🚫 Quando NÃO enviar</div>
          <div class="guia-item guia-danger">Mais de 2 follow ups sem resposta — pare</div>
          <div class="guia-item guia-danger">Logo após a cliente ter respondido (menos de 24h)</div>
          <div class="guia-item guia-danger">Fora do horário: antes das 9h ou após as 19h</div>
          <div class="guia-item guia-danger">Segunda de manhã cedo ou sexta à noite</div>
        </div>

        <div class="guia-section">
          <div class="guia-title">💬 Resposta às objeções</div>
          <div class="guia-item"><strong>"Vou pensar"</strong> → Abra espaço sem pressionar. Mencione agenda se data próxima.</div>
          <div class="guia-item"><strong>"Ficou caro"</strong> → Pergunte o orçamento dela antes de propor qualquer ajuste.</div>
          <div class="guia-item"><strong>"Outra cobra menos"</strong> → Explique seu diferencial com calma e confiança. Não compita.</div>
          <div class="guia-item"><strong>"Vou ver com meu marido"</strong> → Ofereça um resumo por escrito para facilitar a conversa.</div>
          <div class="guia-item"><strong>"Estou pesquisando"</strong> → "Faz sentido! Se tiver dúvidas sobre como funciona meu atendimento, me chama."</div>
        </div>

        <div class="guia-section">
          <div class="guia-title">🕐 Melhores horários</div>
          <div class="guia-item guia-ok">✅ 10h–11h30 · 14h–16h</div>
          <div class="guia-item guia-danger">❌ Antes das 9h · Após as 19h</div>
          <div class="guia-item guia-danger">❌ Segunda cedo · Sexta à noite</div>
        </div>

        <div class="guia-section">
          <div class="guia-title">🎯 Encerramento elegante</div>
          <div class="guia-tip">"Oi, [Nome]! Como não tivemos retorno, vou liberar o espaço na minha agenda. Se em outro momento quiser conversar, estarei por aqui. Boa sorte com tudo! 🤍"</div>
          <div class="guia-tip-sub">Esse texto tem alta taxa de retorno — quem estava hesitando frequentemente responde.</div>
        </div>

        <div class="guia-section">
          <div class="guia-title">💡 Princípio central</div>
          <div class="guia-tip">O follow up premium não persegue — ele cuida. Você não é ansiosa. Você é organizada e presente. A cliente que se sente lembrada, não cobrada, é a que fecha e indica.</div>
        </div>

      </div>
    </div>`;
  document.body.appendChild(modal);
  requestAnimationFrame(() => modal.classList.add('show'));
  modal.addEventListener('click', ev => { if (ev.target === modal) modal.remove(); });
}

// ══════════════════════════════════════════════════════════
//  INIT
// ══════════════════════════════════════════════════════════
checkAuth();
if (entries.length > 0) { render(); dot('syncing'); }
loadFromSupabase();
loadCalendar();