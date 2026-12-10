/** Shared contracts for the sports-management modules. Persisted IDs are UUIDs. */
export type AppRole = "admin" | "coach" | "health_staff" | "wellbeing_staff" | "athlete";
export type RSVPStatus = "available" | "unavailable" | "maybe";
export type EventKind = "training" | "match";
export type AthleteHealthStatus = "fit" | "restricted" | "injured";
export type PaymentStatus = "paid" | "pending" | "overdue";

export interface AthleteProfile {
  id: string;
  clubId: string;
  fullName: string;
  dateOfBirth: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
}

export interface AthleteRegistration {
  id: string;
  athleteId: string;
  teamSeasonId: string;
  shirtNumber: number | null;
  position: string | null;
  active: boolean;
  healthStatus: AthleteHealthStatus;
  medicalNotes: string | null;
  medicalExamValidUntil: string | null;
  registrationValidUntil: string | null;
}

export interface TeamEventBase {
  id: string;
  teamSeasonId: string;
  kind: EventKind;
  startsAt: string;
  endsAt: string | null;
  venue: string | null;
  meetingPoint: string | null;
  arrivalAt: string | null;
  equipment: string | null;
}

export interface TrainingEvent extends TeamEventBase {
  kind: "training";
  title: string;
  materials: string[];
}

export interface MatchEvent extends TeamEventBase {
  kind: "match";
  opponent: string;
  isHome: boolean;
  competitionId: string | null;
}

export type TeamEvent = TrainingEvent | MatchEvent;

export interface EventAvailability {
  id: string;
  eventKind: EventKind;
  eventId: string;
  registrationId: string;
  status: RSVPStatus;
  responseNote: string | null;
  responseSource: "staff" | "athlete";
  recordedBy: string;
  updatedAt: string;
}

export interface MatchSquadSelection {
  matchId: string;
  registrationId: string;
  role: "called_up" | "starter" | "substitute";
  isCaptain: boolean;
}

export interface TrainingAttendance {
  trainingSessionId: string;
  registrationId: string;
  status: "pending" | "present" | "conditioned" | "injured" | "disciplinary_absence" | "unexcused_absence" | "justified_absence";
  justification: string | null;
}

// Future module 2: kept here as contracts; medical/disciplinary screens are not
// part of the current event and attendance implementation.
export interface AthleteSeasonDiscipline {
  registrationId: string;
  seasonId: string;
  yellowCards: number;
  redCards: number;
  suspensionMatchesRemaining: number;
}

// Future module 3: one row per athlete per finished match.
export interface MatchPerformance {
  matchId: string;
  registrationId: string;
  minutesPlayed: number;
  goals: number;
  assists: number;
  yellowCards: number;
  redCards: number;
  isMvp: boolean;
}

export interface AthleteSeasonStatistics {
  registrationId: string;
  matchesPlayed: number;
  goals: number;
  assists: number;
  trainingAttendancePercent: number | null;
}

export interface TeamSeasonStatistics {
  teamSeasonId: string;
  recentForm: Array<"win" | "draw" | "loss">; // at most the last five completed matches
  goalsFor: number;
  goalsAgainst: number;
}

// Future module 4: payment collection is restricted to Admin/Direction.
export interface MembershipPayment {
  id: string;
  registrationId: string;
  period: string; // YYYY-MM
  amountCents: number;
  status: PaymentStatus;
  paidAt: string | null;
  paymentMethod: "cash" | "bank_transfer" | "card" | "other" | null;
  recordedBy: string | null;
}
