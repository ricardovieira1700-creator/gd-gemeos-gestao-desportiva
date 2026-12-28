# Cópias e recuperação do clube

## Estado e cobertura

A rotina `scripts/club-backup.mjs` cria uma cópia cifrada da base PostgreSQL e dos ficheiros do Storage. Verifica a identidade do projeto nos dois serviços, autentica a cifra, verifica os ficheiros e lê o arquivo PostgreSQL com `pg_restore` sem o restaurar. A direção pode consultar a última execução registada na verificação de produção. Uma cópia verificada demonstra integridade do arquivo, ainda falta ensaiar a recuperação numa instância separada.

O agendamento depende de um computador ou servidor administrado pelo clube que esteja ligado e tenha acesso à Internet. Publicar a aplicação na Vercel não ativa o agendamento. As cópias nativas do Supabase dependem do plano e não incluem os ficheiros do Storage. Guarda também configurações da plataforma, funções Edge, segredos e instruções de recuperação num gestor seguro.

## Preparação

1. Instala Node.js, as dependências do projeto e os clientes PostgreSQL `psql`, `pg_dump` e `pg_restore` compatíveis com o servidor.
2. Aplica a migração `20261228180000_backup_status.sql` no projeto Supabase. Se já tiver sido aplicada, confirma a existência de `backup_project_identity` e `record_club_backup`.
3. Cria uma pasta privada fora do repositório, propriedade do utilizador que executa a tarefa, com permissões 700. Disponibiliza espaço suficiente e uma cópia adicional cifrada noutro local seguro.
4. Num ambiente seguro configura `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, `PGSSLMODE`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GD_BACKUP_CLUB_ID` e `GD_BACKUP_PASSPHRASE` (mínimo 16 caracteres). Usa a ligação PostgreSQL direta ou o pooler de sessão. Confirma TLS conforme a configuração do servidor. Nunca guardes segredos no repositório, no navegador ou em logs.
5. Define `GD_BACKUP_RETENTION_DAYS` entre 2 e 365 (predefinição 30). A retenção só remove pastas antigas com nomes reconhecidos e cópias verificadas. O bloqueio impede execuções simultâneas na mesma pasta. Se uma execução for interrompida à força, confirma que nenhum processo está ativo antes de remover manualmente `.gd-backup-lock`.

## Execução e agendamento

Com o ambiente configurado, executa

    node scripts/club-backup.mjs backup /pasta-privada
    node scripts/club-backup.mjs verify /pasta-privada/gd-backup-AAAA...

A primeira ação cria uma pasta nova. A segunda verifica o conteúdo sem contactar a produção. Os estados são registados no Supabase quando a ligação e a migração estão disponíveis. Falhas anteriores à ligação podem aparecer apenas no código de saída e nos registos do agendador. Monitoriza ambos e a idade da última cópia verificada.

No macOS, `scripts/run-club-backup-macos.sh` lê as variáveis do porta-chaves de início de sessão através de entradas `GD-Gemeos-Backup-NOME_DA_VARIAVEL`. O exemplo `scripts/club-backup-launchd.plist.example` executa diariamente às 03:00. Substitui todos os caminhos, incluindo o PATH para PostgreSQL, e usa uma pasta privada para os logs. Instala e carrega o ficheiro apenas após validares a configuração. O Mac precisa de estar ligado e o porta-chaves acessível. Noutro sistema usa o agendador equivalente e um gestor de segredos.

## Recuperação de ensaio

Cria um projeto Supabase separado e vazio. Segue o [guia oficial de recuperação](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) para restaurar a base de dados e as configurações necessárias. Para exportar o arquivo PostgreSQL verificado para um ficheiro novo numa pasta privada fora do projeto

    node scripts/club-backup.mjs export-db /pasta-privada/gd-backup-AAAA... /outra-pasta-privada/database.dump

O ficheiro exportado está em texto binário sem cifra. Protege-o e elimina-o de forma adequada após o ensaio. A restauração da base exige a CLI ou ferramentas PostgreSQL e uma ligação exclusiva ao projeto de teste. Confirma o destino antes de executar qualquer operação de restauro.

Para restaurar o Storage configura `GD_RESTORE_SUPABASE_URL`, `GD_RESTORE_SERVICE_ROLE_KEY` e `GD_RESTORE_CONFIRM` com o URL do projeto separado. Mantém `SUPABASE_URL` com o URL de origem. O comando recusa origens iguais e espaços já existentes, cria espaços privados e não substitui objetos.

    node scripts/club-storage-backup.mjs restore /pasta-privada/gd-backup-AAAA.../storage

Verifica contas de teste, permissões, contagens e abertura de ficheiros. Regista a data, o responsável e o resultado. Não uses produção para ensaios. A pasta de destino pode ficar parcialmente preenchida se a operação falhar, pelo que deve ser inspecionada antes de repetir.
