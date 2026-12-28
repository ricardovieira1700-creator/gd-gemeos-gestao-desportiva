# WhatsApp Web para sócios

A alternativa está em Gestão do clube → WhatsApp → WhatsApp Web. O módulo WhatsApp Business continua disponível na mesma área.

## Estado e limites

A aplicação React corre na Vercel e usa o Supabase para autenticação, consentimentos e fila. O processo Node com Chromium corre separadamente num computador ou servidor que fique ligado. A Vercel e as funções do Supabase não mantêm esse navegador ligado. Um computador já disponível pode executar o serviço sem mensalidade adicional, desde que permaneça ligado e tenha acesso à Internet.

A biblioteca whatsapp-web.js é não oficial. O WhatsApp pode bloquear o número ou alterar o funcionamento. Recomenda-se um número dedicado do clube. A aplicação não subscreve eventos de mensagens recebidas e não os grava na base de dados. O perfil do navegador guardado pelo LocalAuth contém credenciais e pode conter dados internos do próprio WhatsApp. Protege e restringe o acesso à pasta.

## Preparação

1. Rever e aplicar a migração `supabase/migrations/20261228130000_whatsapp_local.sql` no projeto Supabase. Publicar a função `wa-local-worker` com a verificação JWT desativada conforme `supabase/config.toml`. A função exige o seu próprio segredo.
2. Gerar um segredo aleatório com pelo menos 32 caracteres, por exemplo com `openssl rand -hex 32`. Configurar no Supabase os segredos `WA_LOCAL_WORKER_SECRET` e `WA_LOCAL_CLUB_ID`, este último com o UUID do clube. Os segredos de serviço do Supabase permanecem apenas no servidor da função.
3. No computador do serviço, entrar em `services/whatsapp-local`. Instalar Node.js 24 e pnpm e executar `pnpm install --frozen-lockfile`. A instalação normal do Puppeteer descarrega o navegador. Em alternativa, instalar Chrome e indicar o caminho em `CHROME_PATH`.
4. Copiar `.env.example` para `.env` e preencher o endereço do projeto, o UUID do clube, o mesmo segredo e uma pasta privada dedicada fora do repositório em `WA_SESSION_DIR`. Restringir o acesso ao ficheiro .env. Não publicar o ficheiro nem a pasta da sessão.
5. Executar `pnpm start` nessa pasta. Na aplicação, selecionar WhatsApp Web e carregar em Ligar por QR. Ler o QR com o WhatsApp do número do clube em Dispositivos associados. Manter o processo em execução. Desligar na aplicação termina a sessão e remove o perfil local quando o serviço estiver ligado.

Para funcionamento contínuo, configurar o gestor de serviços do sistema operativo para reiniciar o processo e disponibilizar estas variáveis apenas ao utilizador do serviço. Um único processo deve usar a mesma pasta de sessão. Em caso de mudança de servidor, desligar primeiro o anterior.

## Utilização

Em Consentimento dos sócios, registar a autorização expressa, origem e finalidade para o número atual. Todos começam sem autorização para esta alternativa. Uma mudança de número exige nova autorização. Uma recusa geral posterior no WhatsApp também bloqueia o envio.

Escrever a mensagem, usando `{nome}` se desejado. Escolher todos os sócios ativos, quotas em atraso ou seleção manual. A pré-visualização mostra os destinatários e o texto final. Confirmar coloca os envios na fila. O teste utiliza o número português introduzido pelo responsável e também requer confirmação.

O serviço verifica os números com getNumberId, volta a verificar o consentimento antes de enviar e respeita o limite diário e uma pausa aleatória de 15 a 30 segundos. Parar fila cancela os pendentes. Um envio já em curso pode terminar. Envios incertos exigem verificação manual no WhatsApp e nunca são repetidos automaticamente. O histórico mostra o estado por sócio.

## Validação

Na raiz, `pnpm run build` verifica os tipos e compila a aplicação. `pnpm test` executa os testes da aplicação e do envio simulado. Os testes SQL encontram-se em `supabase/tests/whatsapp_local.test.sql` e podem ser executados com a suite de testes do Supabase local.

O teste real exige um número ligado por QR e um ambiente Supabase configurado. Nenhum envio real é efetuado pelos testes automatizados.
