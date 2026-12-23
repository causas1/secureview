# SecureView

Plataforma web para monitoramento entre dispositivos próprios, com autorização explícita do dispositivo que transmite.

## Stack
- Next.js 15 / React 19 / TypeScript
- Supabase (Auth, banco de dados e sinalização)
- WebRTC para mídia em tempo real (implementação pendente)

## Desenvolvimento
```bash
npm install
cp apps/web/.env.example apps/web/.env.local
npm run dev
```

## Variáveis de ambiente
`NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` (chave publicável/anon). Nunca coloque `service_role`, senha do banco ou segredos TURN em variáveis `NEXT_PUBLIC_*`.

## Estado atual
Esta é a fundação inicial: workspace Next.js, TypeScript, Tailwind e página inicial responsiva. Ainda não há transmissão remota funcional, pareamento operacional, autenticação integrada na interface, TURN configurado ou testes de dispositivos. Não usar como sistema de segurança em produção até concluir implementação, revisão e testes.

## Princípios de segurança
- Permissão explícita do navegador e do sistema para câmera/microfone.
- Aprovação no dispositivo transmissor antes de admitir visualizadores.
- Códigos temporários, sessões com expiração e encerramento acessível.
- Nenhuma captura oculta ou tentativa de contornar indicadores de privacidade.
