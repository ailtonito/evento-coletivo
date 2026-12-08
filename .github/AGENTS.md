# Diretrizes do Agente — Projeto Evento Coletivo (Churrasco Coletivo)

## Visão Geral e Stack
- **Aplicação:** Plataforma web para organização de eventos colaborativos e rateio de itens/despesas.
- **Front-end:** HTML5, CSS3 e JavaScript puro (Vanilla JS / ES Modules), sem bundler.
- **Back-end / Infraestrutura:** Firebase (Hosting, Firestore/Realtime Database, Authentication) e EmailJS para notificações.
- **Branch base de desenvolvimento:** `develop`. Todas as alterações devem ser enviadas via Pull Request mirando `develop` (nunca diretamente em `main`).

## Regras de Desenvolvimento
1. **Preservação de Estrutura:** Mantenha a compatibilidade com HTML/CSS/JS estático. Não introduza frameworks (React, Next.js, Vue) nem etapas de build obrigatórias.
2. **Responsividade (Mobile-First):** Toda alteração de interface deve funcionar perfeitamente em telas de smartphones e desktops.
3. **Firebase e Segurança:**
   - Nunca altere `firestore.rules` ou `database.rules.json` sem solicitar revisão explícita na descrição do PR.
   - Nunca exponha chaves privadas, tokens de serviço ou segredos no código client-side.
4. **EmailJS:** Ao alterar formulários ou fluxos de convite/confirmação, preserve os IDs de serviço, templates e parâmetros esperados pelo EmailJS.
5. **Escopo Mínimo:** Modifique apenas os arquivos estritamente necessários para atender à Issue solicitada, mantendo o estilo de código e indentação existentes.
