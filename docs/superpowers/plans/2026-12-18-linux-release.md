# Primeira versão Linux do Hugin

## Escopo

Entregar um binário Linux x86_64 para o Discord Stable nativo no Omarchy com Hyprland e Wayland. A primeira prévia deve instalar e remover o patch, abrir o Discord e transmitir vídeo de uma janela ou monitor pelo VDO.Ninja. Áudio do aplicativo ou do sistema, atualização automática do Hugin e suporte a outros formatos de instalação entram em etapas posteriores.

## Estado atual

- O build Windows gera o payload JavaScript com `go run ./tools/bundle` e o embute no executável por meio de `embed.go`. A CLI depende de implementações Windows para processos, console, áudio, timer e atualização. Trocar apenas `GOOS` deixa essas dependências sem implementação.
- A máquina de referência é x86_64 e tem Discord, Hyprland, PipeWire e o portal Hyprland instalados. O launcher está em `/usr/share/discord/discord` e foram encontrados `app-1.0.175` e `app-1.0.176` em `~/.config/discord`, ambos com `resources/app.asar`. Ainda é preciso confirmar qual versão o launcher escolhe, inclusive quando existe um diretório `phoenix-*`.
- Em `src/main/capture/session.js`, a captura atual depende de um ID selecionado antes do pedido de mídia. O Electron documenta que, com PipeWire, `desktopCapturer.getSources` retorna uma única fonte. A seleção no portal deve fazer parte do pedido de transmissão, sem consultar fontes na abertura do modal. [Electron desktopCapturer](https://www.electronjs.org/docs/latest/api/desktop-capturer)

## 1. Tornar o build Linux verificável

- [x] Gerar o payload no Linux com o bundler existente. Usar a versão do Go declarada no `go.mod` e o Node da CI.
- [x] Mover operações específicas de sistema para arquivos com sufixos ou tags de build. Manter a lógica compartilhada de CLI, empacotamento do payload e injeção. Dar aos comandos indisponíveis uma resposta explícita de plataforma sem simular sucesso.
- [x] Rodar `go test ./...` e `go build -trimpath -o dist/hugin .` em Linux amd64. Verificar `--help` e verificar a compilação cruzada dos testes Windows. A execução nativa continua no job Windows.

## 2. Instalar e restaurar o Discord Stable

- [ ] Confirmar o diretório efetivamente usado pelo launcher com o Discord aberto. Implementar descoberta Linux em `internal/discordinstall` e permitir indicar explicitamente o diretório quando a descoberta for ambígua. Validar executável e `resources/app.asar` antes de escrever.
- [ ] Reusar `internal/injector` para preservar `_app.asar` e restaurá-lo no uninstall. Verificar estado de patch, permissão de escrita e cliente fechado antes da alteração. Manter a proteção contra sobrescrever outro mod e testar recuperação de uma instalação interrompida.
- [ ] Fazer `status` e `doctor` mostrarem o destino e explicarem falhas de permissão ou de seleção da versão. Alinhar o diretório de dados entre Go e JavaScript usando as convenções XDG. Validar em uma cópia descartável antes de testar no cliente local.
- [ ] Simular uma atualização do Discord com dois diretórios de versão. Verificar que o comando detecta a versão agora ativa e que uma reinstalação explícita deixa o Discord funcional.

O instalador prioriza a versão que está em execução. Com o cliente fechado, escolhe a versão completa mais recente. `doctor`, `install` e `uninstall` aceitam `--discord-dir PATH`. Por padrão, o instalador fecha o cliente selecionado e abre o executável da versão instalada. Use `--no-kill` para exigir que o cliente já esteja fechado e `--no-launch` para mantê-lo fechado após a operação.

A instalação, a remoção e a recuperação foram verificadas em cópias descartáveis. O teste na sessão real abriu o Discord com o patch. O atualizador do Discord migrou de 1.0.175 para 1.0.176 durante a primeira abertura. Depois de executar o instalador na nova versão, o `doctor` identificou a 1.0.176 como ativa e com o patch.

## 3. Provar a captura no Hyprland

- [ ] Rodar cedo uma prova de captura com o Electron da versão alvo. Confirmar sessão Wayland, disponibilidade efetiva do portal e funcionamento de `getDisplayMedia` para monitor e janela. Registrar versões e comportamento ao cancelar. Se a seleção de janela não funcionar, ajustar o escopo publicado antes de fechar a prévia.
- [ ] Usar `getSources` chamado no handler de captura como primeira abordagem. Preservar a autorização exclusiva da janela de transmissão e consumir cada pedido uma vez. Avaliar `useSystemPicker` apenas se a confirmação de origem e papel continuar garantida, pois o Electron pode pular o handler nessa modalidade. [Electron Session](https://www.electronjs.org/docs/latest/api/session)
- [ ] Manter no módulo de captura as diferenças de plataforma para seleção, metadados e encerramento. No Linux o pedido identifica a transmissão pendente, e a seleção vem do portal. Reusar o fluxo VDO.Ninja e a limpeza existente, ligando o fim da faixa de vídeo ao encerramento da transmissão. Ocultar os controles de áudio de compartilhamento na prévia Linux.
- [ ] Testar seleção, cancelamento, segunda tentativa, parada no Hugin, encerramento pelo portal e saída do canal. Fazer uma chamada com um segundo cliente para confirmar recebimento do vídeo e limpeza do estado após cada encerramento.

## 4. Gerar o artefato da prévia

- [ ] Adicionar um job Linux amd64 a `.github/workflows/check.yml` com build, testes Go e testes Node. Usar `HUGIN_TEST_BROWSER` para apontar a suíte de interface para um Chromium disponível no runner.
- [ ] Empacotar `hugin-linux-amd64.tar.gz` com o binário executável e publicar seu SHA-256 em arquivo separado. Manter `Hugin.exe` e `checksums.txt` com os nomes esperados pelo atualizador Windows. Documentar dependências, instalação, desinstalação e reinstalação depois de uma atualização do Discord.
- [ ] Validar o arquivo produzido pela CI no Omarchy. Conferir checksum, extração, instalação, transmissão remota e restauração do Discord antes de publicar a prévia.

## Primeiro incremento

Implementar o build Linux com `--help` e um `doctor` capaz de identificar o destino do Discord sem alterá-lo. Em paralelo ao trabalho de instalação, a prova local do portal deve confirmar a compatibilidade do Electron alvo antes de investir no fluxo completo de captura.

## Verificação deste planejamento

O binário Linux foi compilado com Go 1.27.5. Os testes Go no Linux, os testes Node e a compilação cruzada dos testes Windows passaram. O `doctor` encontrou as versões 1.0.175 e 1.0.176, ambas intactas. A versão ativa ainda precisa ser confirmada com o cliente aberto. A seleção de fonte no portal e a transmissão real ainda precisam ser executadas.
