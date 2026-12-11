# Meu Studio

Leia o CLAUDE.md da raiz e o CLAUDE.md do módulo antes de alterar sua lógica. Use o código atual e o histórico do GitHub para conferir instruções antigas. Use caminhos relativos ao repositório.

- O site usa HTML, CSS e JavaScript sem compilação. Preserve a ordem dos scripts nas páginas.
- Mantenha hub.html igual a index.html e financeiro/index.html igual a financeiro/entradas.html.
- Preserve a distinção entre previsto e realizado. Aportes, resgates e pagamentos de fatura são transferências. Preserve os vínculos de pró-labore entre PJ e PF, a conciliação sem duplicação e o histórico de meses fechados.
- Abra propostas em branches separadas. A branch main publica o site. Cada alteração no banco requer validação e autorização de publicação próprias.
- Use dados fictícios nos testes e nas prévias. Não inclua dados reais de extratos, clientes ou credenciais em commits, logs ou artefatos.
- Para executar os testes, use Node 24 e Chrome ou Chromium. Se necessário, configure a variável CHROME com o caminho do executável.

```sh
node fluxo/tests/cenarios.js
node fluxo/tests/orcamento.js
node fluxo/tests/distribuir.js
node fluxo/tests/previsao.js
node fluxo/tests/assistente.js
node fluxo/tests/navegador.js
```
