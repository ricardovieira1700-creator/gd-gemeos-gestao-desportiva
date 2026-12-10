# Modelo de dados da gestão desportiva

Os contratos TypeScript partilhados estão em `src/domain/sports-management.ts`. O modelo usa UUIDs para relações entre registos e separa a resposta de presença da assiduidade efetivamente registada pelo treinador.

## Em uso no Módulo 1

| Entidade | Campos e relações principais | Finalidade |
| --- | --- | --- |
| `profiles` | `id`, `club_id`, `role`, `athlete_id?` | Acrescenta o perfil `athlete`, ligado a um atleta do mesmo clube. A ligação é única por atleta. |
| `training_sessions` | `team_season_id`, `title`, `starts_at`, `ends_at`, `venue`, `meeting_point`, `arrival_at`, `equipment_note`, `materials[]` | Evento de treino, incluindo concentração, ponto de encontro e material. |
| `matches` | `team_season_id`, `opponent`, `is_home`, `kickoff_at`, `venue`, `meeting_point`, `arrival_at`, `equipment_note`, `status`, resultado | Evento de jogo e instruções para a convocatória. |
| `event_availability` | `training_session_id?`, `match_id?`, `registration_id`, `status`, `response_note?`, `response_source`, `recorded_by`, `updated_at` | Uma resposta por atleta e evento: confirmado, ausente ou em dúvida, com justificação opcional. Apenas um dos IDs de evento é preenchido. |
| `match_squad` | `match_id`, `registration_id`, `squad_role`, `is_captain` | Convocados, titulares, suplentes e capitão. Já existente no projeto. |
| `attendance` | `training_session_id`, `registration_id`, `status` | Presença real no treino, registada pela equipa técnica, separada do RSVP. Já existente no projeto. |
| `athlete_schedule` | vista de leitura limitada aos eventos das inscrições ativas do próprio perfil | Evita dar ao atleta acesso às notas internas e ao restante plantel. |

## Contratos preparados para as fases seguintes

- **Atleta e disciplina:** `AthleteRegistration` inclui posição, camisola, estado clínico, notas médicas e validade do exame/inscrição; `AthleteSeasonDiscipline` agrega cartões e jogos de suspensão por época.
- **Jogo e estatísticas:** `MatchPerformance` guarda minutos, golos, assistências, cartões e MVP por atleta e jogo; `AthleteSeasonStatistics` e `TeamSeasonStatistics` representam classificações e forma recente.
- **Tesouraria:** `MembershipPayment` associa período mensal, valor em cêntimos, estado, método, data e utilizador que registou o pagamento. A tabela e as respetivas políticas ficam para a fase de tesouraria.

## Acesso

Administração e treinadores mantêm a gestão dos eventos, respostas e convocatórias. Um perfil de atleta lê apenas a sua agenda e as suas próprias respostas e só pode criar ou alterar o próprio RSVP. A vista da agenda não expõe o planeamento interno do treino nem dados clínicos, financeiros ou de outros atletas.
