# GD Gémeos · Gestão da equipa

Aplicação web responsiva para começar com a equipa Sénior do GD Gémeos, na época 2026/2027. A estrutura de dados suporta outras equipas e épocas.

## Stack

- React + TypeScript + esbuild
- Supabase Auth e Postgres com Row-Level Security
- PWA com shell offline e fila IndexedDB para eventos de jogo
- Node Test Runner para testes das regras de minutos e permissões da interface
- pgTAP para validar as políticas RLS na base de dados

## Preparação local

Requer Node.js 20.19 ou superior e pnpm.

1. Instala as dependências com pnpm install.
2. Cria .env.local com base em .env.example.
3. Preenche VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY com os valores do projeto Supabase.
4. Aplica por ordem as migrações em supabase/migrations.
5. Publica a Edge Function login-with-club-code com a verificação JWT da função desativada.
6. Publica a Edge Function manage-club-users e configura o segredo `PRIMARY_ADMIN_USER_ID` com o UUID da conta de administrador principal (por exemplo, com `supabase secrets set PRIMARY_ADMIN_USER_ID=UUID_DA_CONTA`). Sem esse segredo, a gestão de contas fica bloqueada por segurança.
7. Cria os utilizadores em Supabase Auth e associa cada um a um perfil. A direção usa admin; treinadores usam coach. Os perfis profissionais podem usar health_staff ou wellbeing_staff.
8. Associa os treinadores à equipa Sénior de 2026/2027 em public.team_assignments.
9. Inicia o servidor com pnpm dev.

O início de sessão usa o código do clube e a palavra-passe. Os códigos são atribuídos automaticamente como GG001, GG002, etc. A Edge Function encontra a conta Supabase correspondente sem devolver o email ao navegador. A chave service_role ou secret key só é usada dentro da Edge Function; nunca a coloques em ficheiros .env do frontend nem no código cliente.

## Contas iniciais

As contas ainda não são criadas automaticamente: é preciso criar os utilizadores em Supabase Auth e depois inserir os respetivos IDs em profiles. A migração cria o clube, a época, a equipa e o código de acesso, mas não inventa nomes, emails ou palavras-passe.

Depois de criar as contas, executa no SQL Editor do Supabase um bloco deste género, substituindo os UUIDs e nomes pelos dados reais:

    insert into public.profiles (id, club_id, full_name, role)
    select 'UUID_DA_CONTA'::uuid, id, 'Nome da pessoa', 'admin'::public.app_role
    from public.clubs where slug = 'gd-gemeos';

O trigger de profiles atribui o próximo código. Consulta-o e partilha-o com a pessoa antes do primeiro início de sessão:

    select full_name, login_code
    from public.profiles
    where club_id = (select id from public.clubs where slug = 'gd-gemeos');

Cria apenas a conta principal com papel `admin`; as restantes pessoas devem receber a função adequada às suas tarefas. Mesmo que exista outro perfil com papel `admin`, só o UUID configurado em `PRIMARY_ADMIN_USER_ID` pode gerir contas. Depois associa os treinadores à equipa:

    insert into public.team_assignments (profile_id, team_season_id)
    select p.id, ts.id
    from public.profiles p
    join public.clubs c on c.id = p.club_id
    join public.teams t on t.club_id = c.id and t.name = 'Sénior'
    join public.seasons s on s.club_id = c.id and s.name = '2026/2027'
    join public.team_seasons ts on ts.team_id = t.id and ts.season_id = s.id
    where p.role = 'coach' and c.slug = 'gd-gemeos';

Os administradores pertencem ao clube e podem gerir todas as equipas. Cada treinador precisa de uma atribuição explícita em team_assignments; a base de dados aplica essa restrição através de RLS.

## Fase 4 · Acessos sensíveis

Na área **Equipa técnica → Acessos sensíveis**, a direção atribui profissionais de saúde e de bem-estar a cada equipa e época. A direção gere estas atribuições, mas não recebe acesso a notas clínicas, escolares ou psicológicas.

Os perfis `health_staff` só recebem as equipas atribuídas à área de saúde; `wellbeing_staff` só recebem as atribuídas ao bem-estar. Os treinadores veem apenas o estado de disponibilidade, uma instrução prática curta e a data até à qual se aplica. A base de dados impede que treinadores alterem esse estado ou que alterem a antiga marcação de atleta lesionado.

A área de disponibilidade já pode ser usada pela equipa de saúde. A gravação de dados clínicos, tratamentos, antropometria, escola e psicologia continua desativada até o clube definir os campos estritamente necessários e o prazo de conservação. Não introduzir notas sensíveis nas instruções visíveis aos treinadores.

## Verificações

- pnpm test executa os testes de minutos jogados e permissões da interface.
- pnpm build valida TypeScript e cria a versão de produção.
- supabase test db executa os testes pgTAP em supabase/tests.

O teste RLS cria dados temporários e termina com rollback. Requer a Supabase CLI e o ambiente local de Postgres do Supabase.

O painel inicial de configuração aparece enquanto faltarem as variáveis Supabase. A aplicação não cria convites nem contas pela interface; a direção cria as contas em Supabase Auth e fornece a cada pessoa o respetivo código do clube.

## Dados na Fase 1

A ficha do atleta fica limitada ao nome, número e posição. As presenças incluem os estados acordados. As notas do treinador não devem incluir informação médica, escolar ou psicológica. As avaliações desta fase guardam apenas técnica e tática; áreas sensíveis continuam reservadas para a fase definida no plano.

Os eventos de jogo podem ser guardados localmente quando o telemóvel está sem ligação. A sincronização acontece quando a ligação regressa e a sessão Supabase continua válida.
