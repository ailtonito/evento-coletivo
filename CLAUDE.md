# Instruções do Projeto — Evento Colaborativo

Antes de qualquer análise, edição de código ou criação de arquivo neste repositório:
1. Leia integralmente e siga estritamente todas as regras definidas em `AI_GUIDELINES.md`.
2. Execute `npm test` antes e depois de qualquer modificação.
3. Lembre-se que `index.html` carrega scripts clássicos (`app.js`, `portal.js`) sem `type="module"` e utiliza **Firebase Realtime Database** (`database.rules.json`).
4. Nunca altere estruturas do Realtime Database, EmailJS ou lógica de cálculo/permissões sem antes confirmar com o desenvolvedor (Ailton).
