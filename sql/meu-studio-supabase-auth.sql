-- Keep anon blocked. Only a verified account enrolled by the project administrator can use the app.
create schema if not exists studio_private;
revoke all on schema studio_private from public, anon, authenticated;
create table if not exists studio_private.owners (
  email text primary key check (email = lower(btrim(email)))
);
revoke all on studio_private.owners from public, anon, authenticated;

create or replace function studio_private.is_owner()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    join studio_private.owners o on o.email = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null
  );
$$;
revoke all on function studio_private.is_owner() from public, anon;
grant execute on function studio_private.is_owner() to authenticated;

create or replace function public.meu_studio_owner()
returns boolean
language sql stable security invoker
set search_path = ''
as $$ select studio_private.is_owner(); $$;
grant usage on schema studio_private to authenticated;
revoke all on function public.meu_studio_owner() from public, anon;
grant execute on function public.meu_studio_owner() to authenticated;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'alertas_estado', 'anotacoes', 'cadernos', 'cliente_contatos',
    'configuracoes', 'conteudo_ideas', 'conteudo_materiais', 'conteudo_planos',
    'conteudo_stories', 'entradas_pessoal', 'entries', 'estoque',
    'fin_conciliacoes', 'fin_contas', 'fin_divida_saldos', 'fin_dividas',
    'fin_log', 'fin_mov_meta', 'fin_plano_itens', 'fin_planos', 'fin_transferencias',
    'fiscal_checklist', 'fiscal_config', 'fiscal_das', 'fiscal_despesas',
    'fiscal_documentos', 'fiscal_regras', 'fiscal_transacoes_raw',
    'instagram_state', 'instagram_validations', 'noivas', 'orcamentos',
    'profissionais', 'projetos', 'saidas', 'saidas_pessoal', 'tarefas', 'valores_servicos'
  ] loop
    if to_regclass(format('public.%I', table_name)) is null then
      continue;
    end if;
    execute format('alter table public.%I enable row level security', table_name);
    execute format('drop policy if exists meu_studio_owner_required on public.%I', table_name);
    execute format('drop policy if exists meu_studio_owner_access on public.%I', table_name);
    execute format('create policy meu_studio_owner_required on public.%I as restrictive for all to authenticated using ((select studio_private.is_owner())) with check ((select studio_private.is_owner()))', table_name);
    execute format('create policy meu_studio_owner_access on public.%I for all to authenticated using (true) with check (true)', table_name);
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
  end loop;
end
$$;

-- A chave antiga pode já ter sido copiada. A revogação deve ocorrer na Anthropic.
create policy meu_studio_config_sem_credenciais on public.configuracoes
as restrictive for all to authenticated
using (chave <> 'claude_api_key') with check (chave <> 'claude_api_key');

revoke all on public.usuarios, public.usuarios_pessoal from public, anon, authenticated;
revoke execute on function public.autenticar(text, text), public.autenticar_pessoal(text, text)
from public, anon, authenticated;

create policy meu_studio_storage_owner_required on storage.objects
as restrictive for all to authenticated
using ((select studio_private.is_owner()))
with check ((select studio_private.is_owner()));

create policy meu_studio_storage_owner_access on storage.objects
for all to authenticated
using (bucket_id in ('comprovantes', 'anotacoes', 'fiscal-documentos', 'materiais'))
with check (bucket_id in ('comprovantes', 'anotacoes', 'fiscal-documentos', 'materiais'));

-- Reassert containment on installations where this migration is run independently.
revoke usage on schema public from public, anon;
revoke all privileges on all tables in schema public from anon;
revoke all privileges on all sequences in schema public from anon;
update storage.buckets set public = false
where id in ('anotacoes', 'comprovantes', 'fiscal-documentos', 'materiais') and public;
notify pgrst, 'reload schema';
