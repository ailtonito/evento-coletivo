# Changelog — Churrasco Coletivo

Formato: `vMAJOR.MINOR` (enquanto o projeto é pré-lançamento, só sobe o MINOR a cada atualização entregue). O número exibido no rodapé do app (`APP_VERSION` em `app.js`) sempre reflete a versão mais recente desta lista.

## v0.16 — atual
- **Corrigido bug crítico**: `render()` disparava `persistir()` (e portanto sincronização com o Firebase) a cada redesenho da tela, criando um loop que redesenhava a página inteira a cada ~400ms — isso derrubava o foco de quem estava digitando (parecia que a caixa de texto "não deixava editar"). Agora `persistir()` só roda quando algo realmente muda, e há uma trava extra que ignora envios com conteúdo idêntico ao último enviado.
- **Exclusão de evento mais robusta**: caminhos de exclusão explícitos (`meta` e `dados` separados) e erros agora aparecem num alerta, em vez de falhar silenciosamente.
- **Admin pode excluir qualquer evento** de dentro da própria tela do evento (antes só pela lista do painel).
- **Data do evento pode ser alterada** pelo dono ou pelo admin, direto na tela do evento — atualiza a data em todos os lugares usados pro cálculo de expiração.
- **Backup (baixar/restaurar) agora é visível só para o dono do evento.**
- **Link "🏠 Início" sempre visível** no topo da tela do evento, fora de qualquer menu — antes só existia escondido dentro do menu "Mais opções" e só pro dono.

## v0.15
- Painel do organizador (admin) ganhou opção de criar evento.
- 4 cards de destaque (ilustrados) na tela de login.
- Menu único "⋮ Mais opções" agrupando compartilhar/backup/ações do evento.
- Opção de remover itens padrão (carnes, bebidas etc.) do evento, individualmente ou todos de uma vez, com opção de restaurar.
- Envio do link de visualização por WhatsApp.

## v0.14 e anteriores
- Migração de app 100% offline para colaboração em tempo real via Firebase Realtime Database.
- Portal de login (Google e e-mail/senha) com aprovação manual de novos usuários.
- Papéis: administrador, dono do evento, colaborador (edita), visualizador (só lê).
- Data de expiração do evento (some 1 dia depois).
