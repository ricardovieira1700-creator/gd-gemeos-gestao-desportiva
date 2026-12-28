# Cópias e recuperação do clube

## Cobertura

O Supabase inclui cópias automáticas diárias nos planos pagos indicados na
[documentação](https://supabase.com/docs/guides/platform/backups). Confirma o plano,
a retenção e a data da última cópia em Database → Backups. A cópia da base de dados
não inclui os ficheiros do Storage. Mantém também cópias de Storage, configurações,
funções Edge e segredos num gestor seguro. A chave pública do site não permite
uma cópia completa.

## Base de dados

Usa a ligação direta ou o pooler de sessão fornecido pelo painel e a CLI oficial.
Guarda a ligação como variável de ambiente num terminal privado, sem a colocar
no código ou no histórico. Numa pasta privada fora do projeto, segue o
[procedimento oficial](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).
Os comandos de exportação documentados são

    supabase db dump --remote="$OLD_DB_URL" -f roles.sql --role-only
    supabase db dump --remote="$OLD_DB_URL" -f schema.sql
    supabase db dump --remote="$OLD_DB_URL" -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"

Encripta os ficheiros e guarda-os fora do equipamento principal. Confirma a
cobertura dos esquemas de autenticação, histórico de migrações e alterações
personalizadas de auth e storage segundo a documentação da versão instalada.

## Ficheiros privados

O script `scripts/club-storage-backup.mjs` guarda cada ficheiro e o manifesto
encriptados com AES-256-GCM. Configura `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY` e `GD_BACKUP_PASSPHRASE` num ambiente seguro.
A frase deve ter pelo menos 16 caracteres e ficar num gestor de segredos.
Nunca uses a chave de serviço no navegador ou no repositório.

    node scripts/club-storage-backup.mjs backup /pasta-privada/copia-nova
    node scripts/club-storage-backup.mjs verify /pasta-privada/copia-nova

Para ensaiar a recuperação, configura `GD_RESTORE_SUPABASE_URL` e
`GD_RESTORE_SERVICE_ROLE_KEY` de um projeto vazio e separado, e
`GD_RESTORE_CONFIRM` com o URL desse projeto. Mantém `SUPABASE_URL` com
o endereço de origem para impedir uma reposição acidental no mesmo projeto.
O comando cria espaços privados e recusa espaços já existentes.

    node scripts/club-storage-backup.mjs restore /pasta-privada/copia-nova

## Ensaio

Restaura a base de dados segundo o guia oficial num projeto separado, recupera
os ficheiros e verifica contagens, autenticação, permissões e abertura de
documentos. Configura os segredos e funções no ambiente de teste. Regista data,
responsável e resultado. Não executes comandos de restauro na produção durante
um ensaio. Define uma rotina de cópia diária e ensaio periódico com a direção.
O script não copia a base de dados nem as configurações.

## Cópia local parcial no macOS

Em 28/12/2026 foi criada e verificada uma cópia local cifrada de 60 tabelas
e 468 registos. O ficheiro verificado está na pasta privada
`~/Documents/Codex/GD-Gemeos-Backups/`. A chave AES fica no porta-chaves
de início de sessão do Mac. O ficheiro `recipient-private.enc` contém a
chave OpenPGP cifrada com essa chave local.

A cópia omite contas e identidades do Supabase Auth, códigos de acesso,
tokens de presença, credenciais Canva, recibos de webhook e tentativas de
login. Não inclui o esquema, as definições da plataforma ou ficheiros do
Storage. A verificação confirma integridade e contagens das tabelas incluídas.
A recuperação integral exige uma exportação oficial da base de dados e dos
ficheiros e um ensaio num projeto separado.

Para verificar a cópia, no Mac com acesso ao mesmo porta-chaves

    node scripts/local-club-snapshot.mjs verify /pasta-privada/copia.gdsnap

A criação e leitura dos lotes OpenPGP requer a biblioteca `openpgp` instalada
numa pasta privada. Define `GD_OPENPGP_ROOT` como o caminho absoluto para o
`package.json` dessa pasta. A verificação da cópia existente usa apenas
as bibliotecas incluídas no Node.js e o porta-chaves.

Esta cópia foi feita uma vez. Não existe agendamento automático configurado.
Guarda uma segunda cópia segura fora do Mac e garante a recuperação da chave
do porta-chaves antes de depender deste método.
