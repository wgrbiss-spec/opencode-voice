# opencode-voice

Ditado ao vivo em português (pt-BR) no OpenCode Desktop — botão 🎙 **PT** ao lado do botão enviar, com transcrição streaming local (Zipformer) direto no rascunho. Porte do [`dsh-voz-pt`](https://github.com/wgrbiss-spec/dsh-voz-pt) (DeepSeek Harness) para a API de plugins GUI do OpenCode.

Tudo roda localmente: nada de áudio sai da máquina e nada é enviado automaticamente — o texto fica no rascunho para você revisar.

## Recursos

- **Botão inline 🎙 PT** ao lado do botão enviar do composer (injeção no DOM via `button[data-action="composer-submit"]`, com fallback para a pílula "Ditar PT" se a estrutura mudar)
- **Streaming em tempo real**: microfone (`getUserMedia`) → blocos PCM16 ~200 ms via RPC → Zipformer pt-BR com hipóteses parciais e fim de frase por endpointing (~1,2 s de silêncio)
- **Pré-carregamento do modelo**: o Zipformer e o reconhecedor são carregados em memória em background já na ativação do plugin — o botão 🎙 PT fica pronto para gravar de imediato (sem a demora do primeiro clique, comum no Windows)
- **Para sozinho ao enviar**: clicar em enviar/Enter encerra o ditado em até ~250 ms, descarta o áudio em fila e não escreve no rascunho novo; só volta a ditar com novo clique
- Se você editar o texto durante o ditado, o plugin para de sobrescrever e insere as frases seguintes no cursor
- **Tool de arquivo** `voz_pt_transcrever_audio`: transcreve um `.wav` (qualquer sampleRate/canais, convertido para mono 16 kHz) com Whisper local
- Modelos com SHA-256 fixado, baixados na primeira utilização para `~/.dsh/voz-pt/models/` (compartilhável com o dsh-voz-pt):
  - `streaming-pt` ≈149 MB (Zipformer, botão ao vivo)
  - `small-int8` ≈375 MB / `base-int8` ≈160 MB (Whisper, tool de arquivo)

## Instalação

Requer OpenCode Desktop ≥ 2.5 e Node ≥ 22 para reconstruir a GUI (o bundle em `dist/` já vem pronto).

```sh
npm install
npm run build:gui   # opcional: rebuild do bundle da GUI
```

Registre o plugin no **config global** `~/.config/opencode/opencode.jsonc` (é de lá que o Desktop carrega a parte GUI). Prefira um caminho **sem espaços**:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "/caminho/sem/espacos/opencode-voice",
      "options": {
        "model": "small-int8",
        "streamingModel": "streaming-pt",
        "threads": 4
      }
    }
  ]
}
```

Opcionalmente, copie para `.opencode/plugins/voz-pt/` num projeto para a tool de arquivo funcionar sem o registro global.

### Pré-carregamento (padrão: ativo)

Ao iniciar, o plugin baixa/verifica o modelo streaming (~149 MB) e carrega o reconhecedor em memória em background, sem bloquear a abertura do OpenCode. O primeiro clique no botão 🎙 PT só cria a sessão de gravação (rápido) e já fica vermelho/ouvindo, em vez de esperar o carregamento do modelo. Se o clique acontecer antes do aquecimento terminar, ele reaproveita a mesma carga em andamento (não carrega duas vezes). Para desativar:

```jsonc
"options": { "model": "small-int8", "streamingModel": "streaming-pt", "threads": 4, "preloadStreaming": false }
```

O download/verificação também pode ser acompanhado no log de debug (`"debug": true`): eventos `preload.ready` / `preload.error` em `~/.local/share/opencode/voz-pt-debug.log`.

## Uso

1. Clique em 🎙 **PT** ao lado do botão enviar e fale em português — o texto aparece no rascunho ao vivo
2. Clique de novo para parar, ou simplesmente envie a mensagem (o ditado para sozinho)
3. Arquivos: grave um `.wav` e peça "transcreva voz.wav" ao agente

## Desenvolvimento

```
npm test
npm run build:gui
```

## Limitações

- A API GUI é experimental (`gui-experimental`) e pode mudar entre versões do OpenCode
- O botão inline depende do seletor `data-action="composer-submit"` do host; se a estrutura do composer mudar, ele volta automaticamente para a pílula acima do composer
- A altura do composer é do host (rolagem interna): não há API para fazê-lo crescer para cima. Durante o ditado, o plugin foca o cursor a cada frase encerrada para manter o fim do texto visível na rolagem

## Licença

MIT (código © 2026 wgrbiss-spec). Modelos e `sherpa-onnx` mantêm suas licenças upstream.
