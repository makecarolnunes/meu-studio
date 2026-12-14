const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

async function main() {
  let session = null;
  let allowed = false;
  let authListener;
  let received;
  const localStorage = {
    removeItem(key) { delete this[key]; },
    mk_auth_v2: 'marcador antigo',
  };
  const client = {
    auth: {
      onAuthStateChange(fn) { authListener = fn; },
      async getSession() { return { data: { session } }; },
      async signInWithOtp(input) { received = input; return {}; },
      async signInWithOAuth(input) { received = input; return {}; },
      async signOut() { session = null; authListener('SIGNED_OUT', null); return {}; },
    },
    async rpc(name) {
      assert.equal(name, 'meu_studio_owner');
      return { data: allowed };
    },
  };
  const window = { ENV: { SUPABASE_URL: 'https://example.com', SUPABASE_ANON: 'test' } };
  vm.runInNewContext(fs.readFileSync('shared/js/db.js', 'utf8'), {
    window, localStorage, URL, console,
    supabase: { createClient: () => client },
    document: { addEventListener() {}, documentElement: {} },
    MutationObserver: class { observe() {} },
  });

  assert.equal(await window.DB.auth.currentOwner(), null);
  await window.DB.auth.sendLink('test@example.com', 'https://example.com/app/');
  assert.equal(received.email, 'test@example.com');
  assert.equal(received.options.emailRedirectTo, 'https://example.com/app/');
  await window.DB.auth.signInWithGoogle('https://example.com/app/');
  assert.equal(received.provider, 'google');
  assert.equal(received.options.redirectTo, 'https://example.com/app/');
  assert.equal(received.options.queryParams.prompt, "select_account");
  session = { user: { id: 'unlisted' } };
  assert.equal(await window.DB.auth.currentOwner(), null);
  assert.equal(localStorage.mk_auth_v2, undefined);
  session = { user: { id: 'owner' } };
  allowed = true;
  assert.equal((await window.DB.auth.currentOwner()).nivel, 'admin');
  localStorage.mk_entries = 'cache de teste';
  await window.DB.auth.logout();
  assert.equal(localStorage.mk_entries, undefined);
  assert.equal(await window.DB.auth.currentOwner(), null);
  console.log('Autenticação: sessão, lista de acesso e saída verificadas.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
