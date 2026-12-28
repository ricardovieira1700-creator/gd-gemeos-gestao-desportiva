# Emails de acesso

Ao criar uma conta interna ou pedir a redefinição da palavra-passe, a função `manage-club-users` tenta enviar o email automaticamente. Se o envio falhar, a aplicação apresenta uma ligação pessoal para partilha manual. A ação «Gerar ligação de acesso» continua a gerar apenas uma ligação.

## Configuração do envio

O envio utiliza o serviço de email do Supabase Auth quando não existem credenciais de Resend. O serviço predefinido do Supabase restringe destinatários e tem limites baixos. Para utilização com todos os treinadores, configura um servidor SMTP próprio em Authentication → SMTP Settings no painel do projeto. Valida o domínio e as credenciais junto do fornecedor escolhido.

Em alternativa, para enviar diretamente pelo Resend, configura os segredos da função Edge `RESEND_API_KEY` e `AUTH_EMAIL_FROM` no Supabase. O remetente deve pertencer a um domínio verificado no Resend. Nunca coloques a chave no código ou no frontend.

## Ligações do Supabase Auth

Configura o Site URL para `https://gd-gemeos.vercel.app`. Para evitar que verificadores de email consumam ligações antes do destinatário, os modelos de convite e recuperação podem apontar para a página de confirmação da aplicação.

Convite

```html
<a href="{{ .SiteURL }}/?token_hash={{ .TokenHash }}&type=invite">Ativar conta</a>
```

Recuperação

```html
<a href="{{ .SiteURL }}/?token_hash={{ .TokenHash }}&type=recovery">Redefinir palavra-passe</a>
```

Testa com um endereço de ensaio controlado pelo clube e confirma a chegada à caixa de entrada e a definição da palavra-passe.
