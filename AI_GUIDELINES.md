# Diretrizes de Desenvolvimento — Evento Colaborativo

Este documento define as regras obrigatórias para qualquer assistente de IA (Gemini, Claude ou outros) que atuar no código, arquitetura ou infraestrutura do projeto **Evento Colaborativo** (`https://ailtonito.github.io/evento-coletivo/`).

## 1. Arquitetura Real do Projeto (NÃO ALTERAR SEM APROVAÇÃO)
- **Hospedagem:** GitHub Pages estático (`index.html`, `demonstracao.html`, `styles.css`).
- **Front-end:** Vanilla JavaScript carregado como **scripts clássicos globais** (SEM `type="module"` no `index.html`). Qualquer módulo compartilhado (como `src/security.js`) DEVE funcionar tanto como script clássico global (`window.EventoSecurity`) quanto via CommonJS/Node.js (`module.exports`) para testes.
- **Banco de Dados e Auth:** Firebase SDK `10.14.1` (`compat`) com **Firebase Realtime Database** (`database.rules.json`) e **Firebase Authentication** (Google, E-mail/Senha e Anônimo para convidados via link `?l=`).
- **Notificações:** EmailJS (`@emailjs/browser@4`) com parâmetros `{ from_name, from_email, message }`.

## 2. Regra de Ouro: Estabilidade e Zero Regressão
- **Nunca quebre o sistema:** Toda sugestão de código deve manter 100% operacionais os fluxos de:
  - Demonstração local (`iniciarDemonstracao()`);
  - Portal de login/aprovação (`portal.js`);
  - Links independentes de colaborar (`modo: 'editar'`) e visualizar (`modo: 'ver'`) em `/links/{id}`;
  - Cálculo de porções (`adulto`, `adolescente`, `crianca`), contribuições, backup JSON e impressão.
- **Alterações incrementais:** Entregue mudanças em blocos pequenos, isolados e fáceis de reverter (`git revert`).

## 3. Protocolo Obrigatório Antes de Alterar Código (Test-First)
Antes de propor ou aplicar qualquer modificação em produção:
1. **Mapeie o impacto:** Liste quais arquivos (`app.js`, `portal.js`, `index.html`, `database.rules.json`, `styles.css`) e nós do Realtime Database (`/usuarios`, `/meusEventos`, `/todosEventos`, `/eventos`, `/links`) serão afetados.
2. **Execute e atualize os testes:** Rode `npm test` (`node --test tests/security.test.js`) e adicione novos casos de teste cobrindo a nova funcionalidade antes de alterar `app.js` ou `portal.js`.
3. **Valide cenários de borda:** Teste explicitamente entradas vazias, nomes duplicados, falhas de rede (modo offline/localStorage) e caracteres maliciosos.

## 4. Sanitização de Entradas e Prevenção de Quebras
Nenhum dado inserido pelo usuário pode quebrar a interface, o Realtime Database ou o EmailJS:
- **Uso obrigatório de `EventoSecurity` (`src/security.js`):** Todo input do usuário (nome de evento, convidado, lista colada em lote, item customizado, quantidade, observação, e-mail e parâmetro `?l=` da URL) deve ser sanitizado antes de renderizar ou enviar via `db.ref().set()` / `update()` ou `emailjs.send()`.
- **Prevenção contra XSS:** Nunca injete strings brutas em `innerHTML` sem passar por `esc()` / `escPortal()` ou `EventoSecurity.sanitizeText()`.
- **Bloqueio de caracteres perigosos:** Neutralize tags HTML (`<`, `>`), aspas não escapadas (`"`, `'`, `` ` ``), caracteres de controle invisíveis (`\u0000`–`\u001F`), barras invertidas (`\`) e quebras de linha em cabeçalhos de e-mail (`\r`, `\n`).

## 5. Segurança Contínua (Security by Design)
- **Realtime Database (`database.rules.json`):** Nunca afrouxe regras de escrita em `/usuarios`, `/meusEventos`, `/todosEventos`, `/eventos/{id}/meta` ou `/links`. Sempre valide `.validate` para tipos, tamanhos máximos e ausência de caracteres perigosos nos dados gravados em `/eventos/{id}/dados`.
- **Proteção de Credenciais:** Nunca exponha chaves privadas no repositório; mantenha restrições de domínio (`HTTP referrers`) ativas no Google Cloud Console e no EmailJS.

## 6. Protocolo de Dúvidas e Alterações Críticas
Considere como **Alteração Crítica**:
- Mudanças na estrutura de nós do Realtime Database (`/eventos`, `/links`, `/usuarios`, `/meusEventos`, `/todosEventos`);
- Alterações em `database.rules.json` ou regras de permissão (`souDonoDoEvento`, `podeExcluirEvento`, admin `ailtonito@gmail.com`);
- Mudanças no fluxo do EmailJS (`notificarAdminPorEmail`) ou nas fórmulas de cálculo (`calcNecessario`);
- Exclusão de funções existentes em `app.js` ou `portal.js`.

**Ação obrigatória diante de dúvida ou alteração crítica:**
- **PARE** a geração de código definitivo.
- Apresente um resumo objetivo do risco, as opções disponíveis e faça perguntas diretas ao desenvolvedor (**Ailton**) antes de prosseguir (ou prepare o resumo técnico pronto para envio por e-mail).


## Regra de Versionamento Obrigatória
- Sempre que uma nova funcionalidade ou correção for concluída, incrementar `APP_VERSION` em `app.js` (ex.: `v0.25`), atualizar `version` em `package.json` e registrar o resumo no topo do `CHANGELOG.md`.
