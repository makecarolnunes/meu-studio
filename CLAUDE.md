# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## Project Overview

**Meu Studio** — Gestão financeira e planejamento de beleza para maquiadora freelancer (Carol).

- **Type**: SPA multissistema, mobile-first (max-width 480px)
- **Language**: Portuguese (pt-BR)
- **Stack**: Vanilla HTML/CSS/JS — zero build step, zero bundler
- **Backend**: Supabase (PostgreSQL + Storage)
- **Storage**: Supabase como fonte da verdade + localStorage como cache
- **AI**: Claude API (Haiku) direto do browser com tool use

---

## Architecture

### Módulos e Rotas

| Módulo | Path (GitHub Pages) | Backend |
|--------|---------------------|---------|
| **Início / Login** | `/` | Auth Supabase + estático |
| **Financeiro** | `/financeiro/` | Supabase `entries`, `noivas`, `saidas` |
| **Meu dinheiro** (planejamento PF + PJ) | `/fluxo/` | `fin_*` + lê `entries`/`saidas`/`entradas_pessoal`/`saidas_pessoal` — ver `fluxo/CLAUDE.md` |
| **Orçamentos** | `/orcamentos/` | Supabase `orcamentos` + Storage `comprovantes` |
| **Conteúdo** (Quadro Kanban) | `/conteudo/` | Supabase `conteudo_ideas` |
| **Outros módulos** | `/modulos/` | Lista das rotas fora do menu |

> `hub.html` é o arquivo **editável** do hub. `index.html` é sempre uma cópia (`cp hub.html index.html`). Pastas sem `index.html` próprio têm um redirect para o arquivo ativo.

### Navegação (reestruturação 2026-10)

Menu principal enxuto, definido **só** em `shared/js/sidebar.js` (`GROUPS`) — o Hub
também usa essa sidebar:
- **Operação:** Orçamentos, Financeiro, Meu dinheiro (`/fluxo/`)
- **Conteúdo:** Lista de Conteúdos, Instagram
- **Organização:** Anotações

Fora do menu, mas **funcionando nas próprias rotas** e listados em `/modulos/`
(link "Outros módulos" no rodapé da sidebar e do Início): Clientes, Tarefas,
Estoque, Acervo (`conteudo/?view=acervo`), Laboratório Criativo, Validador
(`instagram/?tab=validador`), Cachos & Crespos, Manual de Marca, Raio-X da Marca,
Insights de Mercado, TikTok. Nenhum dado, tabela ou código foi removido.
Para trazer um de volta: adicionar em `GROUPS` e tirar de `HIDDEN` no `sidebar.js`.
A regra de alerta "tarefa atrasada" está desligada (`off:true` em `alerts.js`)
enquanto Tarefas estiver fora do menu.

**Atalhos por URL** usados pelo Início: `orcamentos/orcamentos_novo.html?novo=1`
(abre novo orçamento) · `financeiro/?tela=nova` (abre novo lançamento).
Atalho do iPhone: `orcamentos/orcamentos_novo.html?colar=<texto>&acao=revisar|conferir`
(lê o pedido do WhatsApp com IA — ver `orcamentos/CLAUDE.md` › Colar do WhatsApp).

### Identidade visual

- `shared/css/tokens.css` — paleta neutra (grafite `--brand`, fundo `#F8F7F5`,
  accents dessaturados). Cor só para status/alerta.
- `shared/css/calm.css` — camada **só visual** carregada por último nos módulos do
  menu (cabeçalhos claros, cards planos, sem gradientes). Não muda classes nem lógica;
  remover o `<link>` desfaz o efeito no módulo.

### Data Flow

```
Boot módulo → checkAuth() → sessão válida? → carrega dados
                          → inválida/ausente → redireciona para /

Hub → login → DB.auth.login() → RPC autenticar() Supabase
            → sessão criada em localStorage (mk_session)
            → todos os módulos passam a aceitar a sessão

Write → localStorage imediato (UI responsiva)
      → sbCall() / postEntry() → Supabase async
```

### Camada Supabase (`shared/js/db.js`)

Expõe `window.DB`:
- `DB.entries`, `DB.noivas`, `DB.saidas`, `DB.orcamentos` — CRUD com mapeadores camelCase ↔ snake_case
- `DB.storage.uploadComprovante()`, `DB.storage.deleteComprovante()` — Supabase Storage
- `DB.auth.login(usuario, senha)` — SHA-256 da senha + RPC `autenticar()`

Lê credenciais de `window.ENV` (definido em `config.js`).
`config.js` está versionado no repositório (a anon key é pública por design — segurança via RLS) e é servido direto pelo GitHub Pages.

---

## Tabelas Supabase

| Tabela | Campos-chave | Obs |
|--------|-------------|-----|
| `usuarios` | `id, usuario, senha_hash, nivel, ativo` | Auth centralizada; acesso só via RPC `autenticar()` |
| `entries` | `id, data_pag, cliente, tipo, valor, auto, noiva_id, equipe, responsavel` | `auto=true` → Restante Previsto gerado pelo sistema |
| `noivas` | `id, nome, data_casamento, valor_contrato` | FK em `entries.noiva_id` |
| `saidas` | `id, data_pag, tipo, valor, forma, status` | Despesas |
| `orcamentos` | `id, cliente, status, valor_prop, comprovantes (JSONB), equipe, responsavel, repasse, cacheada` | — |
| `profissionais` | `id, nome, repasse_padrao, ativo` | Minha equipe — quem pode executar um atendimento |
| `entradas_pessoal` / `saidas_pessoal` | `id, data, valor, categoria, origem, saida_origem_id` | Financeiro PF (login próprio `usuarios_pessoal`). Trigger `sync_saida_pessoal`: saída PJ pessoal → PF (pró-labore) |
| `fin_contas`, `fin_transferencias`, `fin_planos`, `fin_plano_itens`, `fin_mov_meta`, `fin_dividas`, `fin_conciliacoes`, `fin_log` | — | Fluxo PF + PJ (`sql/fluxo-financeiro.sql`). Ver `fluxo/CLAUDE.md` |
| **Storage** | bucket `comprovantes` | Público; path: `{orca_id}/{cat}_{ts}.ext` |

RLS ativo em todas as tabelas. `usuarios` não tem política para `anon` — acesso exclusivo via função `SECURITY DEFINER`.

### Gerenciar usuários (SQL Editor Supabase)
```sql
-- Adicionar usuário
INSERT INTO usuarios (usuario, senha_hash, nivel)
VALUES ('nome', encode(digest('senha', 'sha256'), 'hex'), 'view');

-- Desativar usuário
UPDATE usuarios SET ativo = FALSE WHERE usuario = 'nome';

-- Alterar senha
UPDATE usuarios SET senha_hash = encode(digest('nova_senha', 'sha256'), 'hex')
WHERE usuario = 'nome';
```
Níveis disponíveis: `'admin'` (acesso total) · `'view'` (reservado para uso futuro).

---

## Auth

### Fluxo completo
1. **Hub** (`/`) é o único ponto de login
2. `doLogin()` chama `DB.auth.login(usuario, senha)`
3. `shared/js/db.js` computa SHA-256 da senha via Web Crypto API e chama RPC `autenticar()`
4. Sucesso → `mk_session: {expires, usuario, nivel}` salvo no localStorage
5. Todos os módulos chamam `checkAuth()` no boot:
   - Sessão válida → carrega normalmente
   - Sem sessão ou expirada → `window.location.href = '../'`

### Sessão
- Duração: 8h padrão · 30 dias com "Lembrar"
- Chave localStorage: `mk_session` — **não armazena senha nem hash**
- Logout: remove `mk_session` → redireciona ao hub

### Chave Claude IA
- Armazenada em `mk_claude_key` (localStorage)
- Configurável em ⚙️ no módulo Financeiro
- Obrigatória para o chat IA funcionar

---

## Critical Rules

### Fluxo Noiva
1. `saveNoiva()` cria automaticamente: Sinal (`auto:false`) + Restante Previsto (`auto:true`)
2. Todo pagamento chama `recalcRestaNoiva(noivaId)` → recalcula a entrada `auto`
3. Pagamentos nunca ultrapassam `valorContrato`
4. Entradas `auto:true` **nunca deletar manualmente** — sistema remove se saldo = 0
5. Filtro: `noivaId === n.id` OR `(origem='Noiva' && cliente match nome)`

### Sincronização Financeiro
- `sbCall({action, table, data|id|field})` — wrapper Supabase
- `action:'save'` → upsert · `action:'delete'` → delete · `action:'update'` → update parcial

### Fluxo financeiro PF + PJ (`/fluxo/`)
- Plano (previsto) em `fin_plano_itens`; realizado = movimentações reais ligadas ao item. Nunca "feito" só por data.
- Aporte/resgate/fatura = `fin_transferencias` — **não é despesa**. Compra no cartão = despesa; fatura = transferência.
- Pró-labore = saída PJ `tipo 'Pró-labore'` natureza PESSOAL + entrada PF `sync_<id>` (mesmo id do trigger).
- Saldo só a partir da conciliação (saldo real informado). Nunca semear saldo.
- `/pessoal/` redireciona para `/fluxo/?ent=PF` (mesmas tabelas e login).
- Telas: Hoje · Distribuir · Gastos · Reservas · Mais (Orçamento, Plano, Calendário, Movimentos, Conferir, Caixinhas, Dívidas…) — menu lateral no computador; no celular, barra inferior Hoje · Distribuir · Gastos · Reservas · Orçamento e o resto no ⋯ do topo (`NAV`/`NAV_BAIXO` em `fluxo/scripts/ui.js`). Caixinhas e Análises saíram do menu (Ajustes › Telas antigas). Hoje = livre até o próximo recebimento + os cinco dinheiros; Distribuir = folga do mês + cada recebimento numa barra (distribuído · pendente · folga); Gastos = gasto × limite por grupo/categoria do orçamento; Reservas = falta guardar + seis números por caixinha; Previsão da PJ (Mais / menu lateral) = recebido + agendado × o que o orçamento precisa, 4 meses; média dos últimos meses só como referência (nunca soma). Revisão da semana (cartão no Hoje, menu lateral, Mais) = PF + PJ toda semana: o que mudou + ajustes sugeridos só no mês, aprovados um a um (`fluxo/scripts/assistente.js`).
- Orçamento-base (`cfg.orcamento`, `fluxo/scripts/orcamento.js`): o plano de cada mês é gerado dele; total da caixinha = soma das linhas; ajuste "só neste mês" não muda o orçamento-base.
- Testes: `node fluxo/tests/cenarios.js`, `node fluxo/tests/orcamento.js`, `node fluxo/tests/distribuir.js`, `node fluxo/tests/previsao.js`, `node fluxo/tests/assistente.js` e `node fluxo/tests/navegador.js` (Chrome headless, banco falso).

### Orçamentos × Financeiro
- Ao fechar orçamento: `finEntryCreate(entry)` cria entradas direto no Supabase `entries`
- Carol atendendo → Sinal + Restante, como sempre
- **Equipe atendendo** → a cliente paga direto para a profissional, então entra
  **uma única entrada com o lucro** (cobrado − repasse) e **nenhuma saída**

### Equipe: dois conceitos distintos
| Campo | Significado |
|---|---|
| `equipe` | **Trabalho para equipe de terceiros** — Carol atende para a equipe de outra pessoa |
| `responsavel` | **Profissional da minha equipe** que executa o atendimento (vazio = Carol) |

Nunca tratar os dois como sinônimos: só `responsavel` gera repasse e muda o
título do evento no Google Agenda.

### Duração dos atendimentos
Armazenada em **minutos**, sempre exibida e editada em **horas** (`2h30`, nunca
`150 minutos`). Padrão de Maquiagem + Cabelo = 2h30; cliente cacheada sugere 3h.
Toda duração é editável por atendimento — a sugestão nunca sobrescreve um ajuste
manual. Detalhes em `orcamentos/CLAUDE.md`.

### Arquivos duplicados obrigatórios
```bash
cp hub.html index.html                           # após editar hub
cp financeiro/index.html financeiro/entradas.html  # após editar financeiro
```

### File Truncation (Edit tool)
```powershell
$c = Get-Content 'financeiro/index.html' -Raw
if ($c -notmatch '</html>') { Write-Warning 'ARQUIVO TRUNCADO' }
```

---

## Claude AI Chat (Financeiro)

- **9 tools**: `add_entrada`, `add_saida`, `add_noiva`, `edit_entrada`, `delete_entrada`, `edit_saida`, `delete_saida`, `edit_noiva`, `delete_noiva`
- Nunca chamar `add_entrada` após `add_noiva` — sinal criado automaticamente
- `noivaId` obrigatório quando `origem='Noiva'`
- `disable_parallel_tool_use: true` — evita sinal duplicado
- Max 5 rounds de tool use por mensagem

---

## Estrutura de pastas

Padrão **Feature-Sliced**: cada módulo é uma fatia vertical (HTML +
`styles/` + `scripts/`). Infra reutilizável fica em `shared/`. Scripts
globais ordenados (sem build step, sem ES modules).

```
.
├── index.html / hub.html         ← Hub (entry point)
├── config.js / config.example.js ← credenciais (gitignored)
├── hub-assets/{styles,scripts}/  ← assets do Hub
├── modulos/index.html            ← "Outros módulos" (rotas fora do menu)
├── shared/
│   ├── css/{tokens,base,calm}.css ← tokens + reset + camada minimalista
│   └── js/
│       ├── db.js                 ← cliente Supabase (window.DB)
│       ├── icons.js              ← SVG icons (window.SVG)
│       └── sidebar.js            ← sidebar global
├── financeiro/
│   ├── index.html / entradas.html
│   ├── styles/financeiro.css
│   └── scripts/                  ← state, utils, auth, api, handlers,
│       └── … (10 arquivos)         noivas, modals, views, chat, main
├── orcamentos/
│   ├── orcamentos_novo.html
│   ├── styles/orcamentos.css
│   └── scripts/orcamentos.js
├── clientes/      ↳ styles/clientes.css      scripts/clientes.js
└── conteudo/      ↳ styles/conteudo.css      scripts/conteudo.js
```

**Regra de ordem dos `<script>`** em cada módulo:
1. `supabase-js` (CDN) — define `window.supabase`
2. `config.js` — define `window.ENV`
3. `shared/js/db.js` — usa `window.ENV` e expõe `window.DB`
4. `shared/js/icons.js` — define `window.SVG`
5. Scripts do módulo (state → utils → api → handlers → views → main)
6. `shared/js/sidebar.js` (último, depende do DOM pronto)

| Arquivo | Função |
|---------|--------|
| `hub.html` / `index.html` | Hub — sempre sincronizar (`cp hub.html index.html`) |
| `shared/js/db.js` | Cliente Supabase: CRUD, Storage, Auth |
| `shared/js/icons.js` | SVG icons reutilizáveis (window.SVG) |
| `config.js` | Credenciais (anon key pública) — versionado no repo |
| `config.example.js` | Template de credenciais |
| `supabase-migration.sql` | DDL: 4 tabelas de dados + RLS |
| `supabase-auth.sql` | DDL: tabela `usuarios` + função `autenticar()` |
| `supabase-bucket-setup.sql` | Storage: bucket `comprovantes` + políticas |
| `supabase-valores-servicos.sql` | DDL: tabela `valores_servicos` (preços) |
| `migracao/migrar-dados.html` | Ferramenta one-time de migração |
| `financeiro/index.html` | Financeiro — primário (entradas.html = cópia) |
| `orcamentos/orcamentos_novo.html` | Orçamentos — arquivo ativo |

---

## Deploy

- **Repositório**: GitHub privado — `makecarolnunes/meu-studio`
- **Produção**: GitHub Pages (project site) — https://makecarolnunes.github.io/meu-studio/
- **Deploy**: push em `main` → builder embutido do Pages (`pages build and deployment`, modo *Deploy from a branch*) publica a partir da raiz. `config.js` já está no repo — não há injeção de Secrets nem workflow de Actions.

---

## Roadmap

| Status | Item |
|--------|------|
| ✅ | Migração Google Sheets → Supabase |
| ✅ | Comprovantes Google Drive → Supabase Storage |
| ✅ | GitHub Pages (deploy automático a partir da branch) |
| ✅ | Roteamento por pasta (URLs limpas) |
| ✅ | Auth centralizada no Hub — Supabase `usuarios` + SHA-256 |
| 🔄 | Testar app completo em produção |
| 🔄 | Modularização JS / build step |

---

<!-- AUTO: 2026-07-10 21:33 | main -->

