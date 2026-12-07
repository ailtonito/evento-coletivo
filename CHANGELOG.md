# Changelog — Evento Colaborativo

Formato: `vMAJOR.MINOR` (enquanto o projeto é pré-lançamento, só sobe o MINOR a cada atualização entregue). O número exibido no rodapé do app (`APP_VERSION` em `app.js`) sempre reflete a versão mais recente desta lista.

## v0.25 — atual
- **Importação inteligente de listas do WhatsApp** — novo seletor na seção "Adicionar vários de uma vez" para colar mensagens livres do WhatsApp contendo convidados, grupos e itens com quantidades, exibindo uma tabela de revisão editável antes de importar.
- **Banner automático de novidade da versão** — ao abrir o app pela primeira vez após uma atualização, o usuário vê um aviso destacando o que há de novo e pode compartilhar no WhatsApp com um toque.
- **Notificação de novidades no Painel Admin** — novo cartão para avisar os usuários aprovados sobre novidades da versão (via template dedicado no EmailJS ou envio rápido em cópia oculta).

## v0.24
- **Aviso ao organizador agora é automático** — integrei o EmailJS (serviço gratuito de envio de e-mail direto do navegador). Quando alguém pede acesso, o e-mail sai sozinho pro organizador, sem precisar abrir nenhum app ou site de e-mail. Enquanto o EmailJS não for configurado no `firebase-config.js`, o app continua funcionando com o método antigo (abrir e-mail) como reserva automática.

## v0.23
- **Link pra demonstração em vídeo na tela inicial** — botão "🎬 Ver demonstração em vídeo →" logo acima dos cards de recursos, abrindo `demonstracao.html` (arquivo HTML autônomo com as telas do app passando automaticamente) numa nova aba.

## v0.22
- **Corrigido bug dos filtros de impressão**: "Só completos", "Só faltando" e "Quem não trouxe" estavam imprimindo a tela normal inteira, em vez do relatório filtrado. A causa era uma corrida contra o tempo — em vários navegadores mobile, `window.print()` capturava a tela antes do JavaScript trocar o conteúdo. Agora a regra de impressão é incondicional (sempre esconde a tela normal e mostra só o relatório) e há uma pequena espera antes de imprimir, garantindo que o conteúdo novo já esteja desenhado.
- **Imprimir lista de convidados** — novo botão "🖨 Imprimir lista" ao lado do título "CONVIDADOS", gera um relatório só com os nomes agrupados por adulto/adolescente/criança.
- Confirmado: os 4 botões de impressão (incluindo o novo de convidados) continuam ocultos no modo demonstração.

## v0.21
- **Renomeado o projeto** de "Churrasco Coletivo" pra "Evento Colaborativo" em todo o app (título da página, cabeçalhos, mensagens de WhatsApp, e-mails de solicitação de acesso, relatório impresso). O nome do repositório/URL no GitHub não foi alterado — isso é uma etapa manual e opcional, feita direto no GitHub (ver observação abaixo).
- **Modo demonstração ajustado**: botões de impressão (🖨 Imprimir tudo, ✅ Só completos, 🕓 Só faltando, 🙅 Quem não trouxe) ficam ocultos na demonstração. A lista de itens agora mostra só 1 de cada categoria (Carne bovina, Pão de alho, Refrigerante, Carvão) — o suficiente pra dar uma ideia do funcionamento sem sobrecarregar quem está conhecendo o app.

## v0.20
- **Modo demonstração**: botão "🎬 Ver demonstração" na tela de login abre o app com dados fictícios (convidados e uma contribuição de exemplo), 100% local — nada é salvo, não precisa de conta nem toca no Firebase. Melhor alternativa a liberar acesso por tempo limitado, que exigiria infraestrutura paga (Cloud Scheduler) pra expirar sozinho.
- **Resumo de convidados repetido perto dos itens** — agora aparece também no topo do painel de itens (Dashboard), sem precisar rolar de volta até o card de convidados.
- **Correção de fonte no Windows**: nome de fonte com espaço ("Segoe UI") agora entre aspas (evita erro de interpretação do navegador), e peso normal reforçado explicitamente em parágrafos e rótulos, pra não herdar peso errado dependendo do navegador/SO.

## v0.19
- **3 temas claros novos**: Céu (azul), Menta e Areia — somados aos 3 escuros já existentes (Brasa, Oliva, Noite), total de 6 temas.
- **Seletor de tema agora aparece na tela inicial** (login/cadastro) e no painel de "Meus eventos", não só dentro de um evento — escolhido em fez fica salvo e vale pra todo o app.
- Corrigidos dois lugares no CSS que usavam cor fixa (não a variável do tema), o que deixava bordas de campos e chips praticamente invisíveis nos temas claros.

## v0.18
- **Links de colaborar e visualizar agora são independentes.** Antes os dois eram derivados do mesmo ID do evento (`?evento=X` e `?evento=X&ver=1`), então não dava pra revogar um sem quebrar o outro. Agora cada um é um link secreto próprio (`?l=...`), guardado num índice separado (`/links/{id}`) que aponta pro evento real.
- **Renovar link** — dono ou admin pode gerar um link novo de colaborar ou de visualizar a qualquer momento; o link antigo daquele tipo específico para de funcionar na hora, sem afetar o outro.
- **Cartões de link redesenhados** — "COLABORAR ONLINE" agora mostra dois blocos separados e didáticos (✏️ Link para colaborar / 👁️ Link para visualizar), cada um com seu botão de copiar, WhatsApp e renovar.
- **Eventos criados antes dessa versão** ganham os dois links automaticamente na primeira vez que o dono ou o admin abrirem o evento.
- ⚠️ **Importante:** links antigos (`?evento=X` e `?evento=X&ver=1`) que você já tinha compartilhado com convidados **param de funcionar**. Será preciso gerar e reenviar os links novos.

## v0.17
- **Painel "Gerenciar usuários"** no admin: lista todo mundo (ativo, suspenso, recusado), com opção de suspender/reativar acesso e excluir cadastro. Excluir cadastro remove o acesso ao app, mas não apaga a conta de login (isso só dá pra fazer manualmente no Firebase Console → Authentication).
- **Contribuições liberadas mesmo com item completo** — antes, se a carne já batesse a meta, não dava pra adicionar mais. Agora qualquer item aceita contribuição extra a qualquer momento, e mostra "+X extra" quando passa do necessário.
- **Removido o aviso de "rascunho local"** da tela do evento — fazia sentido só na era 100% offline; hoje o evento já nasce online, então virou um cache invisível de segurança, sem precisar aparecer na tela.
- Corrigida outra lacuna nas regras do Firebase: admin agora consegue excluir o cadastro de qualquer usuário (antes só o próprio usuário podia apagar seu nome/e-mail).

## v0.16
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
