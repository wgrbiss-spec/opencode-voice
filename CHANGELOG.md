# CHANGELOG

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
