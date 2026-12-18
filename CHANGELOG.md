## 2026-12-18 (v0.6.0 — instalação e teste no Linux)

- **Decisão/alteração:** v0.6.0 (criada no Windows) instalada e testada neste notebook Linux: pasta normalizada (nomes com `\` do zip Windows viraram subpastas reais), cópia instalada em `~/.config/opencode/plugins/voz-pt` substituída preservando `node_modules` (sherpa-onnx) e os modelos já baixados em `~/.dsh/voz-pt`; backup da 0.5.2 em `/tmp/opencode/voz-pt-0.5.2-backup-20261218094938`. Nenhuma alteração de código nesta etapa — diff contra a 0.5.2 restrito a `index.js`, `lib/config.js`, `lib/streaming-engine.js`, `package.json`/`package-lock.json` (só versão), `README.md` e este changelog; bundle da GUI inalterado (mesmo SHA256).
- **Motivo:** pedido do usuário — passar a versão seis com a correção do pré-carregamento para instalar e conferir aqui no Linux (no Windows a primeira carga era lenta), como feito com o opencode-balance.
- **Verificação:** sintaxe conferida em todos os JS; teste de concorrência com loader simulado (`preload` + `createSession` simultâneos = 1 chamada de loader, 1 reconhecedor; padrão `preloadStreaming` true/false; erro após dispose); `setup` real com ctx simulado: retornou em 1 ms com o warm-up em background, modelo verificado e reconhecedor carregado em ~3 s (modelos já em disco), `streamStart` ready e `streamPush` de silêncio sem erro. Ditado com voz real e clique no botão PT na GUI não foram exercitados nesta sessão (dependem da janela do app recarregar o plugin).
- **Arquivos afetados:** `~/.config/opencode/plugins/voz-pt/**` (cópia instalada), este `CHANGELOG.md`.

# CHANGELOG

## 2026-12-18 (v0.6.0 — pré-carregamento do modelo streaming)

- **Decisão/alteração:** versão 0.6.0. O modelo Zipformer e o reconhecedor sherpa-onnx passam a ser pré-carregados em background já na ativação do plugin (`setup`), em vez de só no primeiro clique no botão 🎙 PT. O aquecimento faz `manager.prepare()` + `manager.settled()` (download/verificação dos ~149 MB na primeira vez) e depois `streaming.preload()` (recognizer em memória), sem bloquear o startup. Novo método `preload()` em `StreamingEngine` e `#ensure()` com promise de carga em voo compartilhada: aquecimento e clique concorrentes carregam o modelo uma única vez. Nova opção `preloadStreaming` (padrão `true`, `false` desativa). Eventos de debug `preload.ready`/`preload.error`; `warmupCancelled` na limpeza do plugin. README atualizado.
- **Motivo:** relato do usuário — no Linux o botão de voz responde rápido, mas no Windows demora a carregar ao pressionar para falar; queria o modelo sempre em memória para clique instantâneo (botão ficar vermelho/ouvindo na hora).
- **Arquivos afetados:** `index.js` (aquecimento no setup + flag de cancelamento), `lib/config.js` (`preloadStreaming`), `lib/streaming-engine.js` (`preload()` + carga em voo deduplicada), `README.md`, `package.json` (0.6.0), `package-lock.json`, este `CHANGELOG.md`. Validação: teste com loader simulado — `preload` + `createSession` concorrentes geram 1 reconhecedor / 1 chamada de loader; opção padrão `true` e `false` respeitadas. Bundle da GUI (`dist/gui-experimental.cjs`) não mudou: a correção é apenas no lado servidor. Pasta do projeto renomeada para `opencode-voice-v0.6.0/` e zip `opencode-voice-v0.6.0.zip` gerado na raiz do workspace (com a pasta versionada dentro). Código também sincronizado na instalação `C:\Users\LENOVO\opencode-plugins\opencode-voice` (node_modules preservado).

## 2026-12-16 (v0.5.2 — zip de backup)

- **Decisão/alteração:** gerado o zip de backup `opencode_voice_v0.5.2.zip` em `/home/SEU_LOGIN/001_01_12_2026/PROGRAMACAO/`, mesmo local e padrão dos anteriores (v0.5.0/v0.5.1): pasta `opencode-voice-v0.5.2/` na raiz do zip, sem `node_modules` — 21 entradas (17 arquivos). Conteúdo conferido: `package.json` na 0.5.2, `src/gui.ts` com a correção do congelamento (6 ocorrências de `drainPromise`), `dist/gui-experimental.cjs` do build validado. A pasta do projeto no workspace já está numerada como `opencode-voice-v0.5.2/` (a cópia foi criada já com o nome da versão nova; a `opencode-voice-v0.5.1/` do usuário permanece intacta). Publicação no GitHub ficou pendente para depois do backup do usuário.
- **Motivo:** pedido do usuário para zipar a pasta da versão 0.5.2 para backup antes de publicar no GitHub.
- **Arquivos afetados:** `/home/SEU_LOGIN/001_01_12_2026/PROGRAMACAO/opencode_voice_v0.5.2.zip` (criado), este `CHANGELOG.md` (esta entrada). Nenhum arquivo de código alterado.

## 2026-12-16 (v0.5.2 — validação do usuário)

- **Decisão/alteração:** registrado o teste do usuário no app real após reinício: 11 ciclos de "ditar → parar pelo botão de voz" seguidos (incluindo parar no meio de envios, cenário que congelava), sem nenhum congelamento — confirmação explícita de que "funcionou certinho". Remove a limitação da entrada anterior; classificação final da correção v0.5.2: **APROVADA**.
- **Motivo:** validação em campo solicitada pelo usuário ("vou testar aqui dez vezes").
- **Arquivos afetados:** nenhum código alterado; apenas este `CHANGELOG.md` (e a cópia instalada em `~/.config/opencode/plugins/voz-pt/`, sincronizada).

## 2026-12-16 (v0.5.2 — congelamento ao parar o ditado)

- **Decisão/alteração:** versão 0.5.2. Corrigido o congelamento do OpenCode ao clicar no botão de voz para PARAR o ditado. Causa raiz (confirmada por reprodução): em `stop()`, o laço `while (s.queue.length > 0 || s.draining) await drain(s)` girava infinitamente quando havia um `streamPush` em voo (`s.draining === true`), porque `drain()` retornava imediatamente nessa condição sem esperar o drain em andamento. Cada volta do laço agendava uma microtask, e a fila de microtasks nunca esvaziava — o event loop do renderer nunca chegava às macrotasks (resposta de rede do push em voo, renderização, entrada do usuário), então `draining` nunca virava `false`: congelamento permanente, intermitente (dependia de clicar em parar dentro da janela de milissegundos de um push em voo). Correção: `drain()` agora registra a promessa do drain em voo em `s.drainPromise` e a devolve quando chamado durante um drain ativo; `stop()` passa a esperar a promessa real terminar antes de prosseguir (e depois reavalia a fila, que não recebe mais blocos pois o áudio já parou). Validação por reprodução em Node (resposta de RPC simulada via macrotask, watchdog externo): padrão antigo travou indefinidamente (morto pelo watchdog em 3 s); padrão novo concluiu em 90 ms. Testes em `/tmp/opencode/test-stop-inflight.mjs`.
- **Motivo:** relato do usuário — durante um ditado longo, ao terminar o texto e clicar no botão de voz para parar de transcrever (em vez de clicar em enviar), o OpenCode congelou.
- **Arquivos afetados:** `src/gui.ts` (campo `drainPromise` em `Dictation`; `drain()` devolve/registra a promessa em voo; comentário no laço de `stop()`), `package.json` (0.5.2), `dist/gui-experimental.cjs` (build), este `CHANGELOG.md`. Instalado em `~/.config/opencode/plugins/voz-pt` (cópia sem `node_modules`, preservando o `node_modules` existente com sherpa-onnx e `@opencode/plugin` 2.5.1 — mesma versão usada no build). Efeito da correção no app aberto: requer reinício do OpenCode.

## 2026-12-15

- **Decisão/alteração:** criado o arquivo global de instruções `~/.config/opencode/AGENTS.md` contendo o Contrato Obrigatório Compacto, para aplicação em todas as sessões e modelos do OpenCode.
- **Motivo:** pedido do usuário para persistir o contrato como memória global reutilizável em todos os modelos.
- **Arquivos afetados:** `~/.config/opencode/AGENTS.md` (criado), `~/.config/opencode/CHANGELOG.md` (criado). Nenhum outro arquivo modificado; `opencode.jsonc` preservado.

## 2026-12-15 (publicação)

- **Decisão/alteração:** publicado o plugin no GitHub em `wgrbiss-spec/opencode-voice` (repo criado via API por não existir ainda; público), branch `main`, commit `e8db666f16db22bc9edc55d8dd8b4c416020fae4`, 16 arquivos via push a partir da pasta local `opencode-voice/`.
- **Motivo:** pedido do usuário para disponibilizar o plugin no GitHub dele.
- **Arquivos afetados:** repositório remoto `wgrbiss-spec/opencode-voice` (criado), metadados git locais em `opencode-voice/.git` (criados). Nenhum arquivo de código alterado nesta etapa; o zip de backup permanece como estava.

## 2026-12-15 (contrato)

- **Decisão/alteração:** adicionado o item 10 ao Contrato Obrigatório Compacto (`~/.config/opencode/AGENTS.md`): o CHANGELOG deve ficar na pasta do projeto em edição (raiz do workspace/repositório), nunca fora dela. Este CHANGELOG foi criado na raiz do workspace e passa a receber os registros a partir daqui, com as entradas anteriores migradas por cópia.
- **Motivo:** pedido do usuário para que toda inserção de changelog ocorra na pasta do projeto.
- **Arquivos afetados:** `~/.config/opencode/AGENTS.md` (item 10 acrescentado), `CHANGELOG.md` na raiz do workspace (criado). O `CHANGELOG.md` global em `~/.config/opencode/` permanece apenas como registro histórico, sem novas inserções.

## 2026-12-15 (correção)

- **Decisão/alteração:** movido este CHANGELOG da raiz do workspace local para a pasta do projeto `opencode-voice/` (a raiz do workspace contém vários projetos e não é a pasta do projeto). Item 10 do contrato reescrito para explicitar: nunca na raiz do workspace quando ele contém vários projetos, nem fora da pasta do projeto.
- **Motivo:** correção apontada pelo usuário — o workspace local não é a pasta do projeto; a pasta do projeto é `opencode-voice/`.
- **Arquivos afetados:** `CHANGELOG.md` (movido da raiz do workspace para `opencode-voice/`, com esta entrada acrescentada), `~/.config/opencode/AGENTS.md` (item 10 reescrito).

## 2026-12-15 (atualização v1)

- **Decisão/alteração:** publicado no GitHub o `CHANGELOG.md` agora dentro da pasta do projeto, e gerado novo zip de backup `opencode_voice_v1.zip` na raiz do workspace a partir da pasta `opencode-voice/` atualizada.
- **Motivo:** pedido do usuário para atualizar o repositório remoto e gerar uma nova versão do zip.
- **Arquivos afetados:** `CHANGELOG.md` (adicionado ao repositório remoto), `opencode_voice_v1.zip` (criado localmente, fora do repositório). Nenhum arquivo de código alterado nesta etapa.

## 2026-12-15 (reinstalação via GitHub)

- **Decisão/alteração:** reinstalado o plugin a partir do GitHub após a pasta local `opencode-voice/` ter sido apagada na limpeza do workspace (o registro global/symlink ficaram órfãos e o ícone sumiu): clone de `wgrbiss-spec/opencode-voice` (commit `060e92f`) de volta para a pasta do projeto, `npm install --omit=dev`, reaproveitando symlink e registro global já existentes e restaurando o registro `./opencode-voice` no `opencode.jsonc` do workspace. Nenhuma alteração de código; esta entrada fica apenas local (não commitada).
- **Motivo:** pedido do usuário após o ícone de voz sumir da interface.
- **Arquivos afetados:** `opencode-voice/` (clone recriado), `opencode.jsonc` do workspace (registro `./opencode-voice` restaurado), este `CHANGELOG.md` (esta entrada, somente local). Config global e symlink `voz-pt` já existiam e foram preservados.

## 2026-12-15 (correção do ícone sumido)

- **Decisão/alteração:** reiniciado o serviço em background (`opencode service restart`) para limpar o registro preso da época em que a pasta do projeto estava apagada — o servidor respondia `PluginNotFoundError` para o bundle GUI do `voz-pt` mesmo após o clone, porque as tentativas de carga no período órfão (ENOENT no symlink/destino apagado) haviam derrubado o registro da GUI. Após o restart, o endpoint da GUI do `voz-pt` voltou a servir o bundle e a listagem de plugins ficou limpa.
- **Motivo:** ícone de voz não voltou após a reinstalação via GitHub; diagnóstico no log do servidor (falhas ENOENT às 14:47–14:48 UTC, antes do clone concluir).
- **Arquivos afetados:** nenhum arquivo de código alterado; serviço em background reiniciado, este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (v0.4.0 — anti-briga do inline + foco por frase)

- **Decisão/alteração:** versão 0.4.0. (1) Limiar anti-briga do botão inline elevado de >10 para >60 reinserções em 10 s: ditado longo re-renderiza a fileira do host com frequência e podia estourar o contador antigo, desligando o inline (a proteção anti-loop real continua sendo o throttle de 300 ms + escrita guardada no DOM). (2) Ao encerrar cada frase, o plugin foca o cursor no composer para manter o fim do texto visível na rolagem interna do editor do host. Diagnóstico do sumiço anterior confirmado no log: a causa primária foi a pasta do projeto apagada na limpeza do workspace (symlink/config órfãos, ENOENT) — não o texto longo; o texto longo só expôs o risco do item (1) e a rolagem do editor.
- **Motivo:** pedido do usuário para descobrir/corrigir o bug do ícone sumido após ditado longo, ver o texto sendo falado sem ficar escondido abaixo da rolagem, e republicar como nova versão.
- **Arquivos afetados:** `src/gui.ts` (limiar anti-briga; foco por frase), `package.json` (0.4.0), `dist/gui-experimental.cjs` (build), `README.md`, este `CHANGELOG.md`. Commit local; push pendente de token novo do usuário.

## 2026-12-15 (nome da pasta com versão)

- **Decisão/alteração:** pasta do projeto no workspace renomeada de `opencode-voice/` para `opencode-voice-v0.4.0/`, para a versão bater o olho no nome da pasta. A cópia instalada em `~/.config/opencode/plugins/voz-pt` não foi alterada (já é independente do workspace).
- **Motivo:** pedido do usuário para identificar a versão certa pelo nome da pasta do projeto.
- **Arquivos afetados:** pasta do projeto no workspace (renomeada, com seu `.git` e o commit `c945e65` preservados), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (sessão nova não desliga mais)

- **Decisão/alteração:** corrigido o desligamento do ditado poucos segundos após iniciar numa sessão nova. Causa: a tela real da sessão monta alguns segundos depois e o objeto do composer muda; o código tratava o rascunho zerado do composer antigo como envio e parava. Agora o ditado resolve o composer vivo a cada escrita/vigia (`ctx.screen.current()` com reserva do composer capturado na pílula) e, ao detectar a troca, migra para o composer novo reescrevendo o trecho já ditado nele — sem parar a gravação. O detector de envio continua valendo para o mesmo objeto de composer. Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** relato do usuário — na sessão nova o ditado ligava e desligava sozinho após 3–5 s; só funcionava depois que a primeira mensagem criava a sessão.
- **Arquivos afetados:** `src/gui.ts` (resolução/migração de composer), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (ditar na sessão nova, sem enviar a primeira mensagem)

- **Decisão/alteração:** o início do ditado passou a usar também o composer capturado do `show` da pílula (`input.screen.composer`) quando `ctx.screen.current()` ainda não existe — numa sessão nova, antes da primeira mensagem, a tela da sessão ainda não está montada, e o botão respondia que não estava pronto; só destravava após o primeiro envio criar a sessão. Com a captura, já dá para ditar a primeira frase da conversa, e o clique do botão inline (que usa o mesmo caminho) também funciona. Sem bumps de versão nesta etapa: alterações locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** pedido do usuário para habilitar o botão de voz já ao criar a conversa, sem precisar enviar a primeira mensagem antes.
- **Arquivos afetados:** `src/gui.ts` (captura do composer no `show` da pílula + reserva no `start()`), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (sessão de streaming entre instâncias)

- **Decisão/alteração:** corrigido o desligamento sem texto na sessão nova quando `streamStart` e `streamPush` caem em instâncias/locações diferentes do plugin no mesmo servidor (o log já registrava HTTP 400 de `streamPush`): o mapa de sessões de streaming saiu do escopo por instância para um armazenamento compartilhado no processo (`globalThis`, timer único de limpeza), e uma instância descarregada já não apaga as sessões das outras. Como defesa extra, se um push ainda assim voltar `no_session`, o cliente abre uma sessão nova uma vez, reenvia o bloco perdido e continua em vez de encerrar o ditado. Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** relato do usuário — após a correção anterior, em sessão nova o ditado ainda ligava e desligava em poucos segundos, sem gerar texto, em duas tentativas (em sessão existente funciona).
- **Arquivos afetados:** `index.js` (mapa de sessões compartilhado entre instâncias), `src/gui.ts` (restart único de sessão no cliente), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (reset do composer na sessão nova)

- **Decisão/alteração:** corrigido o desligamento 3–5 s após iniciar o ditado numa sessão nova, sem gerar texto. A montagem da tela real zera o rascunho do mesmo objeto de composer (não é troca de objeto, caso já tratado pela migração), e o detector de envio lia esse zero como clique em enviar. Agora, se o rascunho zera antes de qualquer frase commitada e dentro de 8 s do início, o parcial é reescrito no composer e o ditado continua; com frase já commitada, o zero segue tratado como envio. A captura do composer no `show` da pílula também ficou restrita à sessão corrente/pendente, para não roubar o composer de uma sessão em cache. Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** relato do usuário — em sessão nova o ditado ligava e desligava sozinho em poucos segundos, duas tentativas, sem gerar texto.
- **Arquivos afetados:** `src/gui.ts` (recuperação de reset precoce + captura guardada no `show`), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (diagnóstico sessão nova)

- **Decisão/alteração:** instrumentação de diagnóstico do ditado atrás da opção `debug` do plugin: novo método RPC `debugLog` grava eventos JSON em `~/.local/share/opencode/voz-pt-debug.log` (ou `$VOZ_PT_DEBUG_LOG`), com setup por geração, captura de composer pela pílula, início do stream, primeiros pushes, decisões do vigia (migrar/recuperar/trocar para insert), erros de push com restart único, `stop-for-send`, `fail` e o motivo de cada `stop` (toggle/limpeza). O servidor também registra `streamStart`/`streamPush`/`streamStop` (contagem dos primeiros pushes e todos os `no_session`) com a localização da instância. Debug ativado nas opções do `voz-pt` no config global para a próxima reprodução do usuário em sessão nova. Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** após duas correções por hipótese (migração de composer e recuperação de reset), o ditado em sessão nova continuou desligando em 3–5 s sem gerar texto (relato do usuário, 3 tentativas); é preciso evidência do caminho real de parada antes de nova correção.
- **Arquivos afetados:** `rpc.js` (método `debugLog`), `index.js` (escrita do log + eventos do servidor), `src/gui.ts` (pontos de log da GUI, definição RPC espelhada), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local), `~/.config/opencode/opencode.jsonc` (`debug: true` nas opções do `voz-pt`).

## 2026-12-15 (sessão recém-aberta reaproveitada)

- **Decisão/alteração:** corrigido o ditado que desligava sem texto na sessão nova mesmo após a criação automática de sessão. Pelo log de diagnóstico das 3 tentativas do usuário: `hasSession:true` com `sessionId:null` — o id da sessão anterior (capturado na abertura) ficava preso e bloqueava a criação; sem tela montada, as escritas iam para o composer provisório (nunca carrega), repetiam `recover-reset` e eram descartadas aos 8 s (o ASR reconhecia o texto, perdido no descarte). Agora a espera inicial é maior quando há sessão roteando e a decisão de criar usa somente `sessions.current()` (com o id capturado sendo limpo quando a pílula mostra uma tela sem sessão): sessão recém-aberta monta durante a espera e é reaproveitada sem criar outra; Home/draft sem sessão continua criando uma vez. Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** evidência do log de diagnóstico (tentativas com `viaScreen:false`, `sessionId:null`, `recover-reset` contínuo e `stop-for-send` aos ~8 s com o texto reconhecido descartado).
- **Arquivos afetados:** `src/gui.ts` (espera da montagem + guarda de reaproveitamento sem id obsoleto), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (cria a sessão ao ditar na nova conversa)

- **Decisão/alteração:** ao iniciar o ditado sem tela de sessão montada (sessão nova/Home, `ctx.screen.current()` indefinido), o plugin passa a criar a sessão via `session.create` (com o diretório da sessão capturado na pílula), roteia a janela para ela via `tabs.open` com foco e aguarda a tela montar antes de gravar — a primeira mensagem já nasce ditada numa sessão real, em vez de escrever num composer provisório cujo rascunho nunca carrega (diagnóstico pelo log de debug: tentativas com `viaScreen:false`, `recover-reset` repetidos até o teto de 8 s e descarte do texto reconhecido no flush). Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** evidência do log de diagnóstico das tentativas do usuário em sessão nova (ditado desligava em ~8 s sem gerar texto; em sessão existente funciona).
- **Arquivos afetados:** `src/gui.ts` (criação/roteamento da sessão no início do ditado), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (reaproveita a sessão recém-aberta)

- **Decisão/alteração:** ao iniciar o ditado sem tela de sessão montada, o plugin agora primeiro aguarda a tela da sessão recém-aberta montar (até ~2,4 s) e só cria uma sessão nova se não houver sessão corrente nem sessão capturada da pílula — antes, a criação era imediata e abandonava a conversa que o usuário acabara de abrir, ditando numa sessão recém-criada pelo plugin. Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** relato do usuário — o ditado funcionou na sessão nova, mas abriu uma sessão nova em vez de aproveitar a que ele tinha acabado de abrir.
- **Arquivos afetados:** `src/gui.ts` (espera da montagem + guarda de reaproveitamento antes de criar sessão), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (instalação fora do workspace)

- **Decisão/alteração:** instalação movida da pasta do projeto no workspace para a pasta do OpenCode (`~/.config/opencode/plugins/voz-pt`), como cópia real sem symlink: o workspace é temporário e será apagado pelo usuário, sem afetar o plugin instalado. Config global reapontado para o novo caminho, com valores/opções preservados.
- **Motivo:** pedido do usuário para os plugins ficarem instalados junto do OpenCode, e não no workspace.
- **Arquivos afetados:** `~/.config/opencode/plugins/voz-pt/` (cópia instalada a partir da pasta do projeto, com dependências), `~/.config/opencode/opencode.jsonc` (caminho do pacote atualizado), este `CHANGELOG.md` (esta entrada, somente na cópia instalada).

## 2026-12-15 (conversa nova sem aba extra)

- **Decisão/alteração:** ao iniciar o ditado numa conversa nova ainda em rascunho (sem sessão de API), a sessão criada pelo plugin passa a ocupar a aba da conversa aberta pelo usuário: a aba de rascunho ativa é registrada antes da criação, a sessão criada é aberta com foco e a aba de rascunho é fechada em seguida, sem deixar aba/sessão extra aberta. O log de debug passou a registrar contagem de abas e se havia aba de rascunho ativa na criação. Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** relato do usuário — ao clicar em Nova sessão e depois no botão de voz, o plugin abria outra sessão em vez de usar a conversa criada; logs confirmaram dois cliques em tela sem sessão de API (`start-no-session-screen`, `session-created-opened`).
- **Arquivos afetados:** `src/gui.ts` (registro/fechamento da aba de rascunho ativa + log de abas), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (ordem: fechar rascunho antes de abrir a sessão criada)

- **Decisão/alteração:** corrigida a ordem ao ditar numa conversa nova em rascunho: primeiro fecha a aba de rascunho ativa e depois abre a sessão criada com foco — antes a sessão era aberta e a aba de rascunho fechada em seguida, o que fazia o app voltar para a aba anterior (o ditado ia para a conversa errada, `ses_d868...`, como registrado no log: `session-created-opened` seguido de `pill-capture`/`start` na sessão antiga). Adicionada guarda: após abrir a sessão criada, aguarda a sessão ativa ser a criada (`ctx.sessions.current().id === newId`); só dita se for, senão não grava em conversa nenhuma e mostra o aviso de sem composer. Log de debug ganhou `session-active-check`. Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** relato do usuário — ao clicar em Nova sessão e ditar, o texto foi parar na conversa anterior (esta) em vez da nova; log confirmou a inversão da ordem.
- **Arquivos afetados:** `src/gui.ts` (ordem fechar rascunho → abrir sessão + guarda de sessão ativa + log), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (ordem: abrir sessão nova, esperar ativa, fechar aba anotada)

- **Decisão/alteração:** ajustada a ordem ao ditar numa conversa nova em rascunho conforme sugestão do usuário: a aba de rascunho ativa já fica anotada (`draftTab.key`); o plugin abre a sessão criada com foco, espera a sessão ativa ser mesmo a criada (`ctx.sessions.current().id === newId`, até ~6 s), só então fecha a aba anotada e, se fechar tirar o foco da sessão nova, refoca a aba dela via `tabs.focus`; só dita se a sessão ativa for a criada, senão não grava em conversa nenhuma. Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** ajuste pedido pelo usuário na ordem (anotar a aba, abrir a sessão nova, fechar a anotada); fechar cedo demais fazia o app cair na conversa anterior.
- **Arquivos afetados:** `src/gui.ts` (ordem abrir → esperar ativa → fechar anotada, refoco e guarda de sessão ativa), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (carregar o áudio uma única vez na conversa nova)

- **Decisão/alteração:** eliminada a fase de carregamento duplicada ao ditar numa conversa nova em rascunho: quando a aba ativa já é um rascunho (`draftTab`), o plugin não espera nem exibe fase `preparing` antes de criar/abrir a sessão (a espera de tela só ocorre quando não há rascunho e há sessão pendente); a fase `preparing`/carregamento do stream começa somente depois de a sessão nova estar ativa, e o áudio é carregado uma única vez (`ensureStream` chamado uma vez). Adicionada trava de reentrada `starting` para o clique duplo não iniciar dois ditados enquanto a sessão é criada. Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** relato do usuário — ao criar nova sessão, o carregamento aparecia duas vezes (antes e depois de abrir a sessão); ele pediu para anotar a aba, abrir a sessão nova e carregar o áudio só uma vez.
- **Arquivos afetados:** `src/gui.ts` (remoção da fase preparando antes da criação + pula espera quando há rascunho + trava `starting`), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (rolagem automática do composer durante o ditado)

- **Decisão/alteração:** escolhida entre as duas opções avaliadas (rolagem automática da barra lateral vs. campo crescer para cima) a rolagem automática, por ser a mais simples e compatível com o editor do host (o campo do composer é do host; não há API para alterar altura/overflow). Adicionados helpers na GUI que localizam o editor do composer a partir do botão inline (`[contenteditable="true"]`, `[role="textbox"]` ou `textarea`) e, após cada escrita do ditado (parcial, frase final, inserção, recuperação de reset e finalização), levam `scrollTop = scrollHeight` no editor e nos ancestrais roláveis, via `requestAnimationFrame` (duas vezes) para pegar o layout já renderizado. Só ajusta `scrollTop`; sem MutationObserver e sem escrita de texto no DOM (sem risco de loop). Mudanças locais sobre a v0.4.0, ainda não commitadas/publicadas.
- **Motivo:** relato do usuário com print — com o texto ditado longo o host cria barra de rolagem à direita e o texto transcrito fica escondido embaixo, fora da área visível; pedido para avaliar rolagem automática vs. crescimento vertical e implementar a recomendada.
- **Arquivos afetados:** `src/gui.ts` (`findComposerEditor`, `scrollComposerToEnd`, `keepEndVisible` e chamadas após as escritas no rascunho), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (preparação de publicação v0.5.0)

- **Decisão/alteração:** versão do `package.json` elevada de 0.4.0 para 0.5.0 e pasta do projeto renomeada para `opencode-voice-v0.5.0`; commit local reunindo todas as correções desde a v0.4.0 publicada no GitHub (0.3.0 no remoto) e zip de backup `opencode_voice_v0.5.0.zip` gerado na raiz do workspace. Publicação no GitHub pendente de token novo do usuário.
- **Motivo:** pedido do usuário para atualizar a versão no nome da pasta, gerar o zip e preparar a atualização no GitHub.
- **Arquivos afetados:** `package.json` (versão 0.5.0), `CHANGELOG.md` (esta entrada), `src/gui.ts`, `index.js`, `rpc.js`, `dist/gui-experimental.cjs`, `package-lock.json` (alterações locais acumuladas, commitadas nesta versão), pasta do projeto renomeada para `opencode-voice-v0.5.0/`, `opencode_voice_v0.5.0.zip` (criado, fora do repositório).

## 2026-12-15 (publicação v0.5.0 no GitHub)

- **Decisão/alteração:** atualizado o repositório remoto `wgrbiss-spec/opencode-voice` (branch `main`) com o push dos commits locais `c945e65` (anti-briga do inline + foco por frase, v0.4.0) e `7e1ddca` (v0.5.0: ditado na conversa nova sem criar sessão extra, carregamento único, rolagem automática), mais esta entrada de CHANGELOG; o remoto estava em `060e92f` (v0.3.0).
- **Motivo:** pedido do usuário para atualizar o projeto existente no GitHub com a nova versão antes de apagar o repositório e testar a reinstalação.
- **Arquivos afetados:** repositório remoto `wgrbiss-spec/opencode-voice` (branch `main` avançada para a v0.5.0), este `CHANGELOG.md` (esta entrada, incluída no push). Nenhum arquivo de código alterado nesta etapa.

## 2026-12-15 (instalação via GitHub)

- **Decisão/alteração:** reinstalado o plugin a partir do GitHub: clone de `wgrbiss-spec/opencode-voice` (commit `f65d25a`, versão 0.5.0) para a pasta do projeto `opencode-voice-v0.5.0/` no workspace, `npm install --omit=dev`, cópia instalada em `~/.config/opencode/plugins/voz-pt` (sem `.git`) e registro no config global com as opções `model: small-int8`, `streamingModel: streaming-pt`, `threads: 4` (sem `debug`). Os plugins `opencode-balance` e `opencode-tray` foram preservados. Nenhuma alteração de código; esta entrada fica apenas local (não commitada).
- **Motivo:** pedido do usuário para instalar via GitHub e conferir se ficou tudo certo após apagar o repositório anterior e desinstalar.
- **Arquivos afetados:** `opencode-voice-v0.5.0/` (clone criado), `~/.config/opencode/plugins/voz-pt/` (cópia instalada, com dependências), `~/.config/opencode/opencode.jsonc` (entrada do `voz-pt` restaurada), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (envio limpa a caixa de texto)

- **Decisão/alteração:** corrigido o bug em que, ao pressionar enviar durante o ditado, o texto permanecia na caixa de texto. Causa: a recuperação de reset precoce (`recoverFromReset`, criada para a montagem da sessão nova, que não ocorre mais porque o ditado só começa com a sessão montada) tratava o rascunho zerado pelo envio como reset e reescrevia o parcial de volta no composer quando ainda não havia frase commitada. Removida essa recuperação: rascunho zerado durante o ditado agora é sempre tratado como envio (`stopForSend`), sem restaurar nem escrever nada. Também protegido o `stop()`: se o rascunho foi enviado/limpo (`composer.text() === ''`) enquanto a parada finalizava, o texto final do `streamStop` não é mais reinserido na caixa. Teste de regressão `send-clear` criado (parcial sem endpoint + envio; envio durante a parada) — passa; os demais testes seguem verdes, exceto o antigo `reset`, que validava o comportamento removido. Mudanças locais sobre a v0.5.0, ainda não commitadas/publicadas.
- **Motivo:** relato do usuário — ao pressionar enviar, o texto ditado permanecia na caixa em vez de a caixa ser limpa.
- **Arquivos afetados:** `src/gui.ts` (remoção do `recoverFromReset`; `writeDraft`/vigia tratam zerado como envio; guarda no `stop()`), `dist/gui-experimental.cjs` (build, também sincronizado para a cópia instalada em `~/.config/opencode/plugins/voz-pt`), `package-lock.json` (devDependencies restauradas no projeto para o build), este `CHANGELOG.md` (esta entrada, somente local).

## 2026-12-15 (versão 0.5.1)

- **Decisão/alteração:** versão do `package.json` elevada de 0.5.0 para 0.5.1 (correção do envio que mantinha o texto na caixa), pasta do projeto renomeada para `opencode-voice-v0.5.1`, commit local e zip de backup `opencode_voice_v0.5.1.zip` gerado na raiz do workspace. Push para o GitHub pendente de token novo do usuário.
- **Motivo:** pedido do usuário para reversionar a pasta do projeto, gerar novo zip e republicar no GitHub após a correção do bug de envio.
- **Arquivos afetados:** `package.json` (versão 0.5.1), `CHANGELOG.md` (esta entrada), `src/gui.ts`, `dist/gui-experimental.cjs`, `package-lock.json` (correção do bug de envio, commitada nesta versão), pasta do projeto renomeada para `opencode-voice-v0.5.1/`, `opencode_voice_v0.5.1.zip` (criado, fora do repositório).

