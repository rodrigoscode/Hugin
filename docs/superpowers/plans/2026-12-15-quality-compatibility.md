# Qualidade recebida e compatibilidade com Discord

Objetivo: mostrar métricas recebidas em uma seta discreta junto ao controle de parar de assistir e centralizar os contratos de integração com Discord.

- [x] Coletar somente estatísticas inbound do stream selecionado via API getStats do VDO.Ninja; aceitar apenas respostas da janela/origem e solicitação corretas. Não exportar respostas brutas.
- [x] Painel recolhido por padrão, acessível por teclado, com Escape/clique externo, atualização enquanto aberto e limpeza ao fechar o palco. Mostrar campos ausentes ou expirados como indisponíveis. Tela dividida apresenta cada stream separadamente.
- [x] Centralizar seletores críticos, contratos de stores e leitura de React; monitorar falhas aplicáveis com tolerância de inicialização e indicador discreto, recuperável, sem modal.
- [x] Testar normalização, isolamento de mensagens, ciclo de vida, acessibilidade e recuperação de compatibilidade; executar suites existentes e build.

Arquitetura: módulos JavaScript no manifesto existente, sem dependências novas. A qualidade configurada permanece distinta da qualidade recebida. A camada de compatibilidade encapsula os pontos de contato com o cliente; o markup capturado do próprio Hugin permanece nos módulos de interface.
