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
