import FormDisclosure from "./FormDisclosure";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EvolutionTeamSeason } from "./EvolutionView";
import { certificationAccess, certificationAreas, certificationDocumentChecks, certificationPreparation, certificationSource } from "./domain/certification-reference";
import { certificationSimulation } from "./domain/certification-simulation.js";
import { certificationMonitor } from "./domain/certification-monitor.js";
import { downloadCertificationReport } from "./domain/certification-report";
import { lisbonDay } from "./domain/deadline-alerts.js";
import { financialEntry, expenseTotals } from "./domain/club-finance.js";

type Section = "overview" | "revenues" | "expenses" | "suppliers" | "inventory" | "facilities" | "sponsors" | "archive" | "certification" | "competitions" | "alerts";
type Supplier = { id: string; name: string; tax_number: string | null; contact_name: string | null; email: string | null; phone: string | null; notes: string | null; active: boolean };
type Revenue = { id: string; description: string; category: string; amount: number; expected_on: string; received_on: string | null; payment_method: string | null };
type Expense = { id: string; description: string; category: string; amount: number; incurred_on: string; due_date: string | null; paid_at: string | null; payment_method: string | null; team_season_id: string | null; supplier_id: string | null };
type Inventory = { id: string; name: string; category: string; quantity: number; unit: string; condition: string; storage_location: string | null; team_season_id: string | null };
type InventoryMovement = { id: string; inventory_item_id: string; quantity_change: number; reason: string; created_at: string };
type Facility = { id: string; name: string; facility_type: string; address: string | null; active: boolean };
type Booking = { id: string; facility_id: string; team_season_id: string | null; title: string; starts_at: string; ends_at: string; status: string };
type Maintenance = { id: string; facility_id: string; description: string; scheduled_on: string; status: string };
type Sponsor = { id: string; company_name: string; contact_name: string | null; email: string | null; phone: string | null; support_type: string; amount: number | null; starts_on: string | null; ends_on: string | null; status: string; contract_document_id: string | null };
type ClubDocument = { id: string; category: string; title: string; file_path: string; file_name: string; file_size_bytes: number; expires_on: string | null; created_at: string };
type AthleteDocumentAlert = { id: string; registration_id: string; file_name: string; expires_on: string | null };
type MatchAlert = { id: string; opponent: string; kickoff_at: string; status: string };
type Criterion = { id: string; season_id: string | null; target_stars: number; category: string; title: string; description: string | null; points: number; mandatory: boolean; status: string; due_on: string | null; notes: string | null; evidence_document_id: string | null };
const preparationCategory = "Preparação interna";
type CompetitionSource = { id: string; team_season_id: string; provider: string; competition_name: string; official_competition_id: string | null; source_url: string | null; last_imported_at: string | null };
type Standing = { id: string; source_id: string; team_name: string; position: number; played: number; wins: number; draws: number; losses: number; goals_for: number; goals_against: number; points: number; updated_at: string };
type Alert = { key: string; title: string; detail: string; date: string; kind: "urgent" | "upcoming" };
type RegistrationAlert = { id: string; registration_expires_on: string | null; medical_exam_expires_on: string | null; federation_status: string; athlete: { full_name: string } | { full_name: string }[] | null };
type Due = { id: string; member_id: string; description: string; amount: number; due_date: string };
type Payment = { membership_due_id: string; amount: number };

const sections: { id: Section; label: string }[] = [
  { id: "overview", label: "Direção" }, { id: "revenues", label: "Receitas" }, { id: "expenses", label: "Despesas" }, { id: "suppliers", label: "Fornecedores" }, { id: "inventory", label: "Material" },
  { id: "facilities", label: "Instalações" }, { id: "sponsors", label: "Patrocinadores" }, { id: "archive", label: "Arquivo" },
  { id: "certification", label: "Certificação" }, { id: "competitions", label: "Competições" }, { id: "alerts", label: "Alertas" },
];
const documentCategories = [{ value: "minutes", label: "Atas" }, { value: "contract", label: "Contratos" }, { value: "protocol", label: "Protocolos" }, { value: "certification", label: "Certificação" }, { value: "finance", label: "Financeiro" }, { value: "policy", label: "Regulamentos" }, { value: "other", label: "Outro" }];
const expenseCategories = [{ value: "equipment", label: "Equipamento" }, { value: "facilities", label: "Instalações" }, { value: "travel", label: "Deslocações" }, { value: "registration", label: "Inscrições" }, { value: "medical", label: "Saúde" }, { value: "staff", label: "Equipa técnica" }, { value: "services", label: "Serviços" }, { value: "other", label: "Outro" }];
const revenueCategories = [{ value: "sponsorship", label: "Patrocínio" }, { value: "donation", label: "Donativo" }, { value: "subsidy", label: "Subsídio" }, { value: "event", label: "Evento" }, { value: "sales", label: "Vendas" }, { value: "other", label: "Outro" }];
const paymentMethods = [{ value: "transfer", label: "Transferência" }, { value: "cash", label: "Dinheiro" }, { value: "mbway", label: "MB WAY" }, { value: "card", label: "Cartão" }, { value: "other", label: "Outro" }];

export default function ClubOperationsView({ client, clubId, profileId, teamSeasons, openAlerts = false }: {
  client: SupabaseClient<any>; clubId: string; profileId: string; teamSeasons: EvolutionTeamSeason[]; openAlerts?: boolean;
}) {
  const [section, setSection] = useState<Section>(openAlerts ? "alerts" : "overview");
  const [todayKey, setTodayKey] = useState(() => lisbonDay());
  useEffect(() => {
    const timer = window.setInterval(() => setTodayKey(lisbonDay()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [revenues, setRevenues] = useState<Revenue[]>([]);
  const [inventory, setInventory] = useState<Inventory[]>([]);
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>([]);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [maintenance, setMaintenance] = useState<Maintenance[]>([]);
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [documents, setDocuments] = useState<ClubDocument[]>([]);
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [sources, setSources] = useState<CompetitionSource[]>([]);
  const [standings, setStandings] = useState<Standing[]>([]);
  const [dueRows, setDueRows] = useState<Due[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [registrationAlerts, setRegistrationAlerts] = useState<RegistrationAlert[]>([]);
  const [athleteDocumentAlerts, setAthleteDocumentAlerts] = useState<AthleteDocumentAlert[]>([]);
  const [matchAlerts, setMatchAlerts] = useState<MatchAlert[]>([]);
  const [dismissedAlerts, setDismissedAlerts] = useState<string[]>([]);
  const [certSeasonFilter, setCertSeasonFilter] = useState(() => seasonOptions(teamSeasons)[0]?.id ?? "");
  const [certView, setCertView] = useState<"overview" | "preparation" | "requirements" | "simulation" | "documents">("overview");
  const teamIds = useMemo(() => teamSeasons.map((item) => item.id), [teamSeasons]);

  useEffect(() => {
    let active = true;
    async function load() {
      const empty = { data: [], error: null };
      const [supplierR, revenueR] = await Promise.all([
        client.from("club_suppliers").select("id,name,tax_number,contact_name,email,phone,notes,active").eq("club_id", clubId).order("name"),
        client.from("club_revenues").select("id,description,category,amount,expected_on,received_on,payment_method").eq("club_id", clubId).order("expected_on", { ascending: false }),
      ]);
      if (!active) return;
      setSuppliers((supplierR.data ?? []) as Supplier[]);
      setRevenues(((revenueR.data ?? []) as Revenue[]).map(item => ({ ...item, amount: Number(item.amount) })));
      const [expenseR, inventoryR, movementsR, facilitiesR, bookingsR, maintenanceR, sponsorsR, docsR, criteriaR, sourcesR, standingsR, duesR, paymentsR, registrationsR, athleteDocsR, matchesR, dismissalsR] = await Promise.all([
        client.from("club_expenses").select("id, description, category, amount, incurred_on, due_date, paid_at, payment_method, team_season_id, supplier_id").eq("club_id", clubId).order("incurred_on", { ascending: false }),
        client.from("club_inventory_items").select("id, name, category, quantity, unit, condition, storage_location, team_season_id").eq("club_id", clubId).order("name"),
        client.from("club_inventory_movements").select("id, inventory_item_id, quantity_change, reason, created_at").order("created_at", { ascending: false }).limit(80),
        client.from("club_facilities").select("id, name, facility_type, address, active").eq("club_id", clubId).order("name"),
        client.from("facility_bookings").select("id, facility_id, team_season_id, title, starts_at, ends_at, status").eq("club_id", clubId).order("starts_at", { ascending: false }).limit(200),
        client.from("facility_maintenance").select("id, facility_id, description, scheduled_on, status").eq("club_id", clubId).order("scheduled_on", { ascending: false }),
        client.from("club_sponsors").select("id, company_name, contact_name, email, phone, support_type, amount, starts_on, ends_on, status, contract_document_id").eq("club_id", clubId).order("company_name"),
        client.from("club_documents").select("id, category, title, file_path, file_name, file_size_bytes, expires_on, created_at").eq("club_id", clubId).order("created_at", { ascending: false }),
        client.from("club_certification_criteria").select("id, season_id, target_stars, category, title, description, points, mandatory, status, due_on, notes, evidence_document_id").eq("club_id", clubId).order("target_stars").order("category"),
        client.from("club_competition_sources").select("id, team_season_id, provider, competition_name, official_competition_id, source_url, last_imported_at").eq("club_id", clubId).order("competition_name"),
        client.from("club_competition_standings").select("id, source_id, team_name, position, played, wins, draws, losses, goals_for, goals_against, points, updated_at").order("position"),
        client.from("membership_dues").select("id, member_id, description, amount, due_date").eq("club_id", clubId),
        client.from("member_payments").select("membership_due_id, amount").eq("club_id", clubId),
        teamIds.length ? client.from("registrations").select("id, registration_expires_on, medical_exam_expires_on, federation_status, athlete:athletes(full_name)").in("team_season_id", teamIds).eq("active", true) : empty,
        client.from("athlete_documents").select("id, registration_id, file_name, expires_on").not("expires_on", "is", null),
        teamIds.length ? client.from("matches").select("id, opponent, kickoff_at, status").in("team_season_id", teamIds) : empty,
        client.from("club_alert_dismissals").select("alert_key").eq("club_id", clubId),
      ]);
      if (!active) return;
      const results = [supplierR, revenueR, expenseR, inventoryR, movementsR, facilitiesR, bookingsR, maintenanceR, sponsorsR, docsR, criteriaR, sourcesR, standingsR, duesR, paymentsR, registrationsR, athleteDocsR, matchesR, dismissalsR];
      if (results.some((result) => result.error)) setMessage("Algumas áreas não carregaram. Atualiza e tenta novamente.");
      setExpenses(((expenseR.data ?? []) as Expense[]).map((item) => ({ ...item, amount: Number(item.amount) })));
      setInventory((inventoryR.data ?? []) as Inventory[]);
      setInventoryMovements((movementsR.data ?? []) as InventoryMovement[]);
      setFacilities((facilitiesR.data ?? []) as Facility[]);
      setBookings((bookingsR.data ?? []) as Booking[]);
      setMaintenance((maintenanceR.data ?? []) as Maintenance[]);
      setSponsors(((sponsorsR.data ?? []) as Sponsor[]).map((item) => ({ ...item, amount: item.amount === null ? null : Number(item.amount) })));
      setDocuments((docsR.data ?? []) as ClubDocument[]);
      setCriteria(((criteriaR.data ?? []) as Criterion[]).map((item) => ({ ...item, points: Number(item.points) })));
      setSources((sourcesR.data ?? []) as CompetitionSource[]);
      setStandings((standingsR.data ?? []) as Standing[]);
      setDueRows(((duesR.data ?? []) as Due[]).map((item) => ({ ...item, amount: Number(item.amount) })));
      setPayments(((paymentsR.data ?? []) as Payment[]).map((item) => ({ ...item, amount: Number(item.amount) })));
      setRegistrationAlerts((registrationsR.data ?? []) as RegistrationAlert[]);
      setAthleteDocumentAlerts((athleteDocsR.data ?? []) as AthleteDocumentAlert[]);
      setMatchAlerts((matchesR.data ?? []) as MatchAlert[]);
      setDismissedAlerts(((dismissalsR.data ?? []) as { alert_key: string }[]).map((item) => item.alert_key));
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [client, clubId, teamIds, reload]);

  const paymentsByDue = useMemo(() => {
    const map = new Map<string, number>();
    payments.forEach((row) => map.set(row.membership_due_id, (map.get(row.membership_due_id) ?? 0) + row.amount));
    return map;
  }, [payments]);
  const extraReceived = revenues.filter(item => item.received_on).reduce((sum, item) => sum + item.amount, 0);
  const totalReceived = payments.reduce((sum, item) => sum + item.amount, 0) + extraReceived;
  const totalPending = dueRows.reduce((sum, item) => sum + Math.max(0, item.amount - (paymentsByDue.get(item.id) ?? 0)), 0);
  const expenseSummary = expenseTotals(expenses);
  const totalExpenses = expenseSummary.total;
  const activeSponsorValue = sponsors.filter((item) => item.status === "active").reduce((sum, item) => sum + (item.amount ?? 0), 0);
  const alerts = useMemo(() => buildAlerts({ dueRows, paymentsByDue, documents, registrationAlerts, athleteDocumentAlerts, matchAlerts, maintenance, bookings, criteria, sponsors, todayKey }), [dueRows, paymentsByDue, documents, registrationAlerts, athleteDocumentAlerts, matchAlerts, maintenance, bookings, criteria, sponsors, todayKey]);
  const visibleAlerts = alerts.filter((item) => !dismissedAlerts.includes(item.key));
  const visibleCriteria = criteria.filter((item) => !certSeasonFilter || item.season_id === certSeasonFilter);
  const teamLabel = (id: string | null) => id ? teamSeasons.find((item) => item.id === id)?.teams?.name ?? "Equipa" : "Todo o clube";

  async function saveRow(table: string, values: Record<string, unknown>, success: string) {
    setBusy(true); setMessage("");
    const { error } = await client.from(table).insert(values);
    setBusy(false);
    if (error) { setMessage(error.message); return false; }
    setMessage(success); setReload((value) => value + 1); return true;
  }
  async function deleteRow(table: string, id: string, prompt: string, success: string) {
    if (!window.confirm(prompt)) return;
    const { error } = await client.from(table).delete().eq("id", id);
    if (error) { setMessage(error.message); return; }
    setMessage(success); setReload((value) => value + 1);
  }
  async function dismissAlert(alert: Alert) {
    const { error } = await client.from("club_alert_dismissals").upsert({ club_id: clubId, alert_key: alert.key, dismissed_by: profileId }, { onConflict: "club_id,alert_key" });
    if (error) { setMessage("Não foi possível arquivar o alerta: " + error.message); return; }
    setDismissedAlerts((current) => [...current, alert.key]);
  }

  async function addExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form);
    const entry = financialEntry(str(f, "description"), f.get("amount"), [str(f, "date"), str(f, "due"), str(f, "paid")]);
    if (entry.error || entry.amount === undefined || !entry.title) { setMessage(entry.error ?? "Dados inválidos."); return; }
    const ok = await saveRow("club_expenses", { club_id: clubId, supplier_id: str(f, "supplier") || null, team_season_id: str(f, "team") || null, description: entry.title, category: str(f, "category"), amount: entry.amount, incurred_on: str(f, "date"), due_date: str(f, "due") || null, paid_at: str(f, "paid") || null, payment_method: str(f, "paid") ? str(f, "method") || "other" : null, reference: str(f, "reference").trim() || null, created_by: profileId }, "Despesa registada.");
    if (ok) form.reset();
  }
  async function addRevenue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form);
    const received = str(f, "received");
    const entry = financialEntry(str(f, "description"), f.get("amount"), [str(f, "expected"), received]);
    if (entry.error || entry.amount === undefined || !entry.title) { setMessage(entry.error ?? "Dados inválidos."); return; }
    const ok = await saveRow("club_revenues", { club_id: clubId, description: entry.title, category: str(f, "category"), amount: entry.amount, expected_on: str(f, "expected"), received_on: received || null, payment_method: received ? str(f, "method") : null, reference: str(f, "reference").trim() || null, created_by: profileId }, "Receita registada.");
    if (ok) form.reset();
  }
  async function addSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form);
    const values = { name: str(f, "name").trim(), tax_number: str(f, "tax").trim() || null, contact_name: str(f, "contact").trim() || null, email: str(f, "email").trim() || null, phone: str(f, "phone").trim() || null, notes: str(f, "notes").trim() || null };
    if (editingSupplier) {
      const { error } = await client.from("club_suppliers").update(values).eq("id", editingSupplier.id).eq("club_id", clubId);
      if (error) { setMessage(error.message); return; }
      setEditingSupplier(null); setMessage("Fornecedor atualizado."); setReload(value => value + 1); form.reset(); return;
    }
    const ok = await saveRow("club_suppliers", { ...values, club_id: clubId, created_by: profileId }, "Fornecedor registado.");
    if (ok) form.reset();
  }
  async function updateRevenue(id: string, method: string) {
    const existing = revenues.find(item => item.id === id);
    const { error } = await client.from("club_revenues").update({ received_on: method === "pending" ? null : existing?.received_on ?? today(), payment_method: method === "pending" ? null : method }).eq("id", id).eq("club_id", clubId);
    if (error) setMessage(error.message); else { setMessage("Estado da receita atualizado."); setReload(value => value + 1); }
  }
  async function toggleSupplier(item: Supplier) {
    const { error } = await client.from("club_suppliers").update({ active: !item.active }).eq("id", item.id).eq("club_id", clubId);
    if (error) setMessage(error.message); else { setMessage("Estado do fornecedor atualizado."); setReload(value => value + 1); }
  }
  async function addInventory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form);
    const ok = await saveRow("club_inventory_items", { club_id: clubId, team_season_id: str(f, "team") || null, name: str(f, "name").trim(), category: str(f, "category").trim() || "Outro", quantity: Number(f.get("quantity")), unit: str(f, "unit").trim() || "unidade", condition: str(f, "condition"), storage_location: str(f, "location").trim() || null, notes: str(f, "notes").trim() || null, created_by: profileId }, "Material registado.");
    if (ok) form.reset();
  }
  async function adjustInventory(event: FormEvent<HTMLFormElement>, item: Inventory) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form); const delta = Number(f.get("delta"));
    if (!delta) { setMessage("Indica uma alteração de quantidade diferente de zero."); return; }
    const { error } = await client.from("club_inventory_movements").insert({ inventory_item_id: item.id, quantity_change: delta, reason: str(f, "reason").trim(), changed_by: profileId });
    if (error) { setMessage(error.message); return; }
    setMessage("Quantidade atualizada e movimento registado."); form.reset(); setReload((value) => value + 1);
  }
  async function addFacility(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form);
    const ok = await saveRow("club_facilities", { club_id: clubId, name: str(f, "name").trim(), facility_type: str(f, "type"), address: str(f, "address").trim() || null, capacity: Number(f.get("capacity")) || null, notes: str(f, "notes").trim() || null, created_by: profileId }, "Instalação adicionada.");
    if (ok) form.reset();
  }
  async function addBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form);
    const ok = await saveRow("facility_bookings", { club_id: clubId, facility_id: str(f, "facility"), team_season_id: str(f, "team") || null, title: str(f, "title").trim(), starts_at: new Date(str(f, "starts")).toISOString(), ends_at: new Date(str(f, "ends")).toISOString(), status: "confirmed", created_by: profileId }, "Reserva criada.");
    if (ok) form.reset();
  }
  async function addMaintenance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form);
    const ok = await saveRow("facility_maintenance", { club_id: clubId, facility_id: str(f, "facility"), description: str(f, "description").trim(), scheduled_on: str(f, "date"), status: "planned", created_by: profileId }, "Manutenção registada.");
    if (ok) form.reset();
  }
  async function addSponsor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form);
    const ok = await saveRow("club_sponsors", { club_id: clubId, company_name: str(f, "name").trim(), contact_name: str(f, "contact").trim() || null, email: str(f, "email").trim() || null, phone: str(f, "phone").trim() || null, support_type: str(f, "type"), amount: Number(f.get("amount")) || null, starts_on: str(f, "starts") || null, ends_on: str(f, "ends") || null, status: str(f, "status"), contract_document_id: str(f, "contract") || null, notes: str(f, "notes").trim() || null, created_by: profileId }, "Patrocinador registado.");
    if (ok) form.reset();
  }
  async function uploadClubDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form); const file = f.get("file");
    if (!(file instanceof File) || !file.size) { setMessage("Escolhe primeiro um ficheiro."); return; }
    const mime = acceptedMime(file);
    if (!mime || file.size > 20 * 1024 * 1024) { setMessage("Usa PDF, Word, JPG, PNG ou WEBP até 20 MB."); return; }
    setBusy(true); setMessage("");
    const filePath = `${clubId}/${crypto.randomUUID()}-${safeName(file.name)}`;
    const { error: uploadError } = await client.storage.from("club-documents").upload(filePath, file, { contentType: mime, upsert: false });
    if (uploadError) { setBusy(false); setMessage("Não foi possível carregar o ficheiro: " + uploadError.message); return; }
    const { error } = await client.from("club_documents").insert({ club_id: clubId, category: str(f, "category"), title: str(f, "title").trim(), file_path: filePath, file_name: file.name, mime_type: mime, file_size_bytes: file.size, expires_on: str(f, "expires") || null, uploaded_by: profileId });
    if (error) { await client.storage.from("club-documents").remove([filePath]); setBusy(false); setMessage("Não foi possível guardar os dados do documento: " + error.message); return; }
    setBusy(false); setMessage("Documento guardado no arquivo privado do clube."); form.reset(); setReload((value) => value + 1);
  }
  async function openDocument(filePath: string) {
    const { data, error } = await client.storage.from("club-documents").createSignedUrl(filePath, 120);
    if (error || !data?.signedUrl) { setMessage("Não foi possível abrir o documento."); return; }
    window.location.assign(data.signedUrl);
  }
  async function removeDocument(document: ClubDocument) {
    if (!window.confirm(`Apagar “${document.title}” do arquivo do clube?`)) return;
    const { error } = await client.from("club_documents").delete().eq("id", document.id);
    if (error) { setMessage(error.message); return; }
    const { error: storageError } = await client.storage.from("club-documents").remove([document.file_path]);
    setMessage(storageError ? `Registo removido; o ficheiro privado não foi apagado do armazenamento: ${storageError.message}` : "Documento removido.");
    setReload((value) => value + 1);
  }
  async function addCriterion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form);
    const ok = await saveRow("club_certification_criteria", { club_id: clubId, season_id: str(f, "season") || null, target_stars: Number(f.get("stars")), category: str(f, "category").trim(), title: str(f, "title").trim(), description: str(f, "description").trim() || null, points: Number(f.get("points")) || 0, mandatory: f.get("mandatory") === "on", due_on: str(f, "due") || null, evidence_document_id: str(f, "evidence") || null, notes: str(f, "notes").trim() || null, updated_by: profileId }, "Critério adicionado à lista de controlo.");
    if (ok) form.reset();
  }
  async function updateCriterion(id: string, values: Record<string, unknown>) {
    const { error } = await client.from("club_certification_criteria").update({ ...values, updated_by: profileId, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) setMessage(error.message); else { setMessage("Controlo de certificação atualizado."); setReload((value) => value + 1); }
    return !error;
  }
  async function loadCertificationReference() {
    if (!certSeasonFilter) { setMessage("Seleciona primeiro a época para carregar a referência."); return; }
    const reference = [
      ...certificationAreas.map((area, index) => ({
        target_stars: 3, category: "Área de avaliação", title: `Critério ${index + 1} · ${area.title}`,
        points: 0, mandatory: false, description: `Máximo de referência: ${area.maximum} pontos. Regista a pontuação obtida após avaliação.`,
      })),
      ...certificationAccess.map(item => ({
        target_stars: item.stars, category: "Acesso", title: item.title,
        points: 0, mandatory: true, description: item.detail,
      })),
      ...certificationDocumentChecks.map(item => ({
        target_stars: 3, category: "Verificação documental", title: item.title,
        points: 0, mandatory: false, description: item.detail,
      })),
      ...certificationPreparation.flatMap((tasks, index) => tasks.map(([title, detail]) => ({
        target_stars: 3, category: preparationCategory, title: `${certificationAreas[index].title} · ${title}`,
        points: 0, mandatory: false, description: detail,
      }))),
    ];
    const existing = new Set(criteria.filter(item => item.season_id === certSeasonFilter).map(item => item.title));
    const rows = reference.filter(item => !existing.has(item.title)).map(item => ({
      ...item, club_id: clubId, season_id: certSeasonFilter, status: "pending", updated_by: profileId,
    }));
    if (!rows.length) { setMessage("A referência já está carregada nesta época."); return; }
    setBusy(true); setMessage("");
    const { error } = await client.from("club_certification_criteria").insert(rows);
    setBusy(false);
    if (error) { setMessage("Não foi possível carregar a referência: " + error.message); return; }
    setMessage(`${rows.length} itens de referência carregados. Confirma o manual da época antes de avaliar.`);
    setReload(value => value + 1);
  }
  async function updateExpensePayment(id: string, method: string) {
    const paid = method !== "pending";
    const existing = expenses.find(item => item.id === id);
    const { error } = await client.from("club_expenses").update({ paid_at: paid ? existing?.paid_at ?? today() : null, payment_method: paid ? method : null }).eq("id", id).eq("club_id", clubId);
    if (error) setMessage("Não foi possível atualizar o pagamento da despesa: " + error.message);
    else { setMessage(paid ? "Despesa marcada como paga." : "Despesa voltou a pendente."); setReload((value) => value + 1); }
  }
  async function addCompetitionSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form);
    const row = { club_id: clubId, team_season_id: str(f, "team"), provider: str(f, "provider"), competition_name: str(f, "name").trim(), official_competition_id: str(f, "id").trim() || null, source_url: str(f, "url").trim() || null, created_by: profileId };
    setBusy(true); setMessage(""); const { error } = await client.from("club_competition_sources").upsert(row, { onConflict: "team_season_id,competition_name" }); setBusy(false);
    if (error) { setMessage(error.message); return; }
    setMessage("Competição guardada. A atualização de resultados requer uma fonte/API com acesso autorizado."); form.reset(); setReload((value) => value + 1);
  }
  async function importStandings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form); const file = f.get("csv"); const source = sources.find((item) => item.id === str(f, "source"));
    if (!(file instanceof File) || !file.size || !source) { setMessage("Seleciona a competição e o ficheiro CSV."); return; }
    let rows: ReturnType<typeof parseStandingsCsv>;
    try { rows = parseStandingsCsv(await file.text()); } catch (error) { setMessage(error instanceof Error ? error.message : "CSV inválido."); return; }
    const { error } = await client.from("club_competition_standings").upsert(rows.map((item) => ({ ...item, source_id: source.id })), { onConflict: "source_id,team_name" });
    if (error) { setMessage("Não foi possível importar a classificação: " + error.message); return; }
    const { error: sourceError } = await client.from("club_competition_sources").update({ last_imported_at: new Date().toISOString() }).eq("id", source.id);
    if (sourceError) { setMessage("Classificação importada, mas não consegui atualizar a data de importação."); }
    else setMessage(`${rows.length} clubes importados para ${source.competition_name}.`);
    form.reset(); setReload((value) => value + 1);
  }

  return <div className="page-stack club-operations">
    <label className="ops-mobile-section">Área de gestão
      <select value={section} onChange={(event) => setSection(event.target.value as Section)}>
        {sections.map((item) => <option key={item.id} value={item.id}>{item.label}{item.id === "alerts" && visibleAlerts.length > 0 ? ` (${visibleAlerts.length})` : ""}</option>)}
      </select>
    </label>
    <div className="ops-tabs" role="tablist" aria-label="Módulos de gestão do clube">{sections.map((item) => <button key={item.id} type="button" role="tab" aria-selected={section === item.id} className={section === item.id ? "selected" : ""} onClick={() => setSection(item.id)}>{item.label}{item.id === "alerts" && visibleAlerts.length > 0 && <span>{visibleAlerts.length}</span>}</button>)}</div>
    {message && <div className="notice-banner" role="status">{message}</div>}
    {loading ? <div className="center-inline"><span className="loader" />A carregar as operações…</div> : <>
      {section === "overview" && <>
        <section className="ops-summary-grid">
          <SummaryCard label="Recebido" value={money(totalReceived)} detail={`${dueRows.length} quotas registadas`} />
          <SummaryCard label="Por receber" value={money(totalPending)} detail="Saldo em aberto" />
          <SummaryCard label="Despesas" value={money(totalExpenses)} detail={`${expenses.length} registos`} />
          <SummaryCard label="Apoios ativos" value={money(activeSponsorValue)} detail={`${sponsors.filter((item) => item.status === "active").length} patrocinadores`} />
          <SummaryCard label="Material" value={String(inventory.length)} detail={`${inventory.reduce((sum, item) => sum + item.quantity, 0)} unidades em stock`} />
          <SummaryCard label="Alertas" value={String(visibleAlerts.length)} detail="Precisam de acompanhamento" onClick={() => setSection("alerts")} />
        </section>
        <div className="ops-overview-columns">
          <section className="panel"><div className="panel-heading"><div><p className="eyebrow">A acompanhar</p><h2>Alertas da direção</h2></div><button className="text-button" onClick={() => setSection("alerts")}>Ver todos →</button></div>
            {visibleAlerts.length ? <div className="ops-alert-list">{visibleAlerts.slice(0, 5).map((alert) => <AlertRow key={alert.key} alert={alert} onDismiss={() => void dismissAlert(alert)} />)}</div> : <EmptyState title="Sem alertas pendentes" detail="Os prazos de documentos, quotas, jogos e certificação aparecem aqui automaticamente." />}
          </section>
          <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Próximos compromissos</p><h2>Instalações</h2></div><button className="text-button" onClick={() => setSection("facilities")}>Gerir →</button></div>
            {bookings.filter((item) => item.status !== "cancelled" && new Date(item.starts_at) >= new Date()).slice(0, 4).map((item) => <div className="ops-compact-row" key={item.id}><strong>{item.title}</strong><span>{facilityName(facilities, item.facility_id)} · {formatDateTime(item.starts_at)}</span></div>)}
            {!bookings.some((item) => item.status !== "cancelled" && new Date(item.starts_at) >= new Date()) && <p className="muted">Ainda não há reservas futuras.</p>}
          </section>
        </div>
        <div className="ops-disclaimer">O painel reúne dados introduzidos pela direção. A área de encarregados e os acessos de atletas permanecem desativados.</div>
      </>}

      {section === "revenues" && <>
        <FormDisclosure title="Registar receita"><form className="panel form-panel" onSubmit={event => void addRevenue(event)}>
          <div className="panel-heading"><div><p className="eyebrow">Tesouraria</p><h2>Registar receita</h2></div></div>
          <div className="form-grid">
            <label className="field-wide">Descrição<input name="description" required maxLength={200} placeholder="Ex.: subsídio municipal" /></label>
            <label>Categoria<select name="category">{revenueCategories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            <label>Valor (€)<input name="amount" type="number" min="0.01" max="99999999.99" step="0.01" required /></label>
            <label>Data prevista<input name="expected" type="date" defaultValue={today()} required /></label>
            <label>Recebido em<input name="received" type="date" /></label>
            <label>Método de recebimento<select name="method" defaultValue="other">{paymentMethods.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            <label>Referência<input name="reference" maxLength={180} /></label>
          </div><button className="button button-primary" disabled={busy}>Guardar receita</button>
        </form></FormDisclosure>
        <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Receitas adicionais</p><h2>Histórico de receitas</h2></div></div>
          <p className="privacy-hint">As quotas e mensalidades são registadas na respetiva área. Aqui podes registar patrocínios, subsídios, donativos e outras receitas.</p>
          <div className="ops-summary-grid"><SummaryCard label="Recebido" value={money(extraReceived)} detail="Receitas adicionais" /><SummaryCard label="Por receber" value={money(revenues.filter(item => !item.received_on).reduce((sum, item) => sum + item.amount, 0))} detail="Receitas previstas" /></div>
          {revenues.length ? <div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Descrição</th><th>Categoria</th><th>Data prevista</th><th>Valor</th><th>Recebimento</th><th></th></tr></thead><tbody>{revenues.map(item => <tr key={item.id}><td>{item.description}</td><td>{revenueCategories.find(c => c.value === item.category)?.label}</td><td>{formatDate(item.expected_on)}</td><td>{money(item.amount)}</td><td><select aria-label={`Recebimento de ${item.description}`} value={item.received_on ? item.payment_method ?? "other" : "pending"} onChange={event => void updateRevenue(item.id, event.target.value)}><option value="pending">Pendente</option>{paymentMethods.map(method => <option key={method.value} value={method.value}>{method.label}</option>)}</select></td><td><button className="text-button danger-text" onClick={() => void deleteRow("club_revenues", item.id, `Apagar a receita “${item.description}”?`, "Receita removida.")}>Apagar</button></td></tr>)}</tbody></table></div> : <EmptyState title="Sem receitas adicionais" detail="Regista uma receita para acompanhar os recebimentos." />}
        </section>
      </>}

      {section === "suppliers" && <>
        {editingSupplier && <form key={editingSupplier.id} className="panel form-panel" onSubmit={event => void addSupplier(event)}>
          <div className="panel-heading"><h2>Editar fornecedor</h2><button type="button" className="text-button" onClick={() => setEditingSupplier(null)}>Cancelar</button></div>
          <div className="form-grid"><label className="field-wide">Nome ou empresa<input name="name" required maxLength={160} defaultValue={editingSupplier.name} /></label>
            <label>NIF<input name="tax" inputMode="numeric" pattern="[0-9]{9}" maxLength={9} defaultValue={editingSupplier.tax_number ?? ""} /></label>
            <label>Contacto<input name="contact" maxLength={120} defaultValue={editingSupplier.contact_name ?? ""} /></label>
            <label>Email<input name="email" type="email" maxLength={254} defaultValue={editingSupplier.email ?? ""} /></label>
            <label>Telefone<input name="phone" type="tel" maxLength={40} defaultValue={editingSupplier.phone ?? ""} /></label>
            <label className="field-wide">Notas<textarea name="notes" maxLength={1000} rows={2} defaultValue={editingSupplier.notes ?? ""} /></label>
          </div><button className="button button-primary">Guardar alterações</button>
        </form>}
        <FormDisclosure title="Adicionar fornecedor"><form className="panel form-panel" onSubmit={event => void addSupplier(event)}>
          <div className="panel-heading"><div><p className="eyebrow">Tesouraria</p><h2>Novo fornecedor</h2></div></div>
          <div className="form-grid">
            <label className="field-wide">Nome ou empresa<input name="name" required maxLength={160} /></label>
            <label>NIF<input name="tax" inputMode="numeric" pattern="[0-9]{9}" maxLength={9} /></label>
            <label>Contacto<input name="contact" maxLength={120} /></label>
            <label>Email<input name="email" type="email" maxLength={254} /></label>
            <label>Telefone<input name="phone" type="tel" maxLength={40} /></label>
            <label className="field-wide">Notas<textarea name="notes" maxLength={1000} rows={2} /></label>
          </div><button className="button button-primary" disabled={busy}>Guardar fornecedor</button>
        </form></FormDisclosure>
        <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Diretório</p><h2>Fornecedores</h2></div><span className="count-pill">{suppliers.length}</span></div>
          {suppliers.length ? <div className="ops-list">{suppliers.map(item => <article className="ops-list-card" key={item.id}><div className="ops-list-main"><strong>{item.name}</strong><small>{[item.tax_number && `NIF ${item.tax_number}`, item.contact_name, item.email, item.phone].filter(Boolean).join(" · ") || "Sem contactos"}</small><small>{item.active ? "Ativo" : "Inativo"}</small></div><button className="button button-secondary button-small" onClick={() => setEditingSupplier(item)}>Editar</button><button className="button button-secondary button-small" onClick={() => void toggleSupplier(item)}>{item.active ? "Desativar" : "Reativar"}</button></article>)}</div> : <EmptyState title="Sem fornecedores" detail="Adiciona fornecedores para os associar às despesas." />}
        </section>
      </>}

      {section === "expenses" && <>
        <FormDisclosure title="Registar despesa"><section className="panel form-panel"><div className="panel-heading"><div><p className="eyebrow">Tesouraria</p><h2>Registar despesa</h2></div></div>
          <form onSubmit={(event) => void addExpense(event)}><div className="form-grid">
            <label className="field-wide">Descrição<input name="description" required maxLength={200} placeholder="Ex.: compra de bolas" /></label>
            <label>Categoria<select name="category" required>{expenseCategories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            <label>Valor (€)<input name="amount" type="number" min="0.01" max="99999999.99" step="0.01" required /></label>
            <label>Data<input name="date" type="date" defaultValue={today()} required /></label>
            <label>Equipa<select name="team" defaultValue=""><option value="">Todo o clube</option>{teamSeasons.map((item) => <option key={item.id} value={item.id}>{teamTitle(item)}</option>)}</select></label>
            <label>Fornecedor<select name="supplier" defaultValue=""><option value="">Sem fornecedor</option>{suppliers.filter(item => item.active).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label>Vencimento<input name="due" type="date" /></label>
            <label>Pago em<input name="paid" type="date" /></label>
            <label>Método de pagamento<select name="method" defaultValue="other"><option value="transfer">Transferência</option><option value="cash">Dinheiro</option><option value="mbway">MB WAY</option><option value="card">Cartão</option><option value="other">Outro</option></select></label>
            <label className="field-wide">Referência<input name="reference" maxLength={180} placeholder="Documento ou comprovativo" /></label>
          </div><button className="button button-primary" disabled={busy}>{busy ? "A guardar…" : "＋ Registar despesa"}</button></form>
        </section></FormDisclosure>
        <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Histórico</p><h2>Despesas · {money(totalExpenses)}</h2></div></div>
          <div className="ops-summary-grid"><SummaryCard label="Pago" value={money(expenseSummary.paid)} detail="Despesas pagas" /><SummaryCard label="Por pagar" value={money(expenseSummary.pending)} detail="Despesas pendentes" /></div>
          {expenses.length ? <div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Despesa</th><th>Categoria</th><th>Equipa</th><th>Data</th><th>Pagamento</th><th>Valor</th><th></th></tr></thead><tbody>{expenses.map((item) => <tr key={item.id}><td>{item.description}</td><td>{labelExpense(item.category)}</td><td>{teamLabel(item.team_season_id)}</td><td>{formatDate(item.incurred_on)}</td><td><select value={item.paid_at ? item.payment_method ?? "other" : "pending"} aria-label={`Estado de pagamento da despesa ${item.description}`} onChange={(event) => void updateExpensePayment(item.id, event.target.value)}><option value="pending">Pendente</option><option value="transfer">Transferência</option><option value="cash">Dinheiro</option><option value="card">Cartão</option><option value="mbway">MB WAY</option><option value="other">Outro método</option></select></td><td>{money(item.amount)}</td><td><button className="text-button danger-text" onClick={() => void deleteRow("club_expenses", item.id, `Apagar a despesa “${item.description}”?`, "Despesa removida.")}>Apagar</button></td></tr>)}</tbody></table></div> : <EmptyState title="Sem despesas registadas" detail="Adiciona os custos do clube para obteres um resumo financeiro." />}
        </section>
      </>}

      {section === "inventory" && <>
        <FormDisclosure title="Novo artigo"><section className="panel form-panel"><div className="panel-heading"><div><p className="eyebrow">Material desportivo</p><h2>Novo artigo</h2></div></div>
          <form onSubmit={(event) => void addInventory(event)}><div className="form-grid">
            <label className="field-wide">Artigo<input name="name" required maxLength={120} placeholder="Ex.: bolas tamanho 5" /></label>
            <label>Categoria<input name="category" maxLength={80} placeholder="Treino, jogo, médico…" /></label>
            <label>Quantidade inicial<input name="quantity" type="number" min="0" step="1" defaultValue="0" required /></label>
            <label>Unidade<input name="unit" defaultValue="unidade" maxLength={30} /></label>
            <label>Estado<select name="condition"><option value="good">Bom</option><option value="worn">Gasto</option><option value="damaged">Danificado</option></select></label>
            <label>Equipa<select name="team" defaultValue=""><option value="">Todo o clube</option>{teamSeasons.map((item) => <option key={item.id} value={item.id}>{teamTitle(item)}</option>)}</select></label>
            <label>Local de armazenamento<input name="location" maxLength={120} /></label>
            <label className="field-wide">Notas<textarea name="notes" rows={2} maxLength={500} /></label>
          </div><button className="button button-primary" disabled={busy}>{busy ? "A guardar…" : "＋ Guardar artigo"}</button></form>
        </section></FormDisclosure>
        <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Inventário</p><h2>{inventory.length} artigos · {inventory.reduce((sum, item) => sum + item.quantity, 0)} unidades</h2></div></div>
          {inventory.length ? <div className="ops-list">{inventory.map((item) => <article className="ops-list-card" key={item.id}><div className="ops-list-main"><span className="eyebrow">{item.category} · {teamLabel(item.team_season_id)}</span><strong>{item.name}</strong><small>{item.storage_location || "Local por definir"} · {labelCondition(item.condition)}</small></div><div className="inventory-quantity"><strong>{item.quantity}</strong><small>{item.unit}</small></div><form className="inventory-adjust" onSubmit={(event) => void adjustInventory(event, item)}><input name="delta" type="number" step="1" required aria-label={`Variação da quantidade de ${item.name}`} placeholder="± qtd." /><input name="reason" required maxLength={240} aria-label={`Motivo da alteração de ${item.name}`} placeholder="Entrada/saída e motivo" /><button className="button button-secondary button-small">Ajustar</button></form><button className="text-button danger-text" onClick={() => void deleteRow("club_inventory_items", item.id, `Apagar o artigo “${item.name}” e o histórico de movimentos?`, "Artigo removido.")}>Apagar</button></article>)}</div> : <EmptyState title="Inventário vazio" detail="Regista equipamentos e material por equipa ou para uso comum." />}
        </section>
        {inventoryMovements.length > 0 && <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Histórico</p><h2>Últimos movimentos de material</h2></div></div><div className="ops-list ops-list-compact">{inventoryMovements.map((item) => <article className="ops-list-card" key={item.id}><span className={item.quantity_change > 0 ? "ops-movement positive" : "ops-movement negative"}>{item.quantity_change > 0 ? "+" : ""}{item.quantity_change}</span><div className="ops-list-main"><strong>{inventory.find((stock) => stock.id === item.inventory_item_id)?.name ?? "Artigo removido"}</strong><small>{item.reason} · {formatDateTime(item.created_at)}</small></div></article>)}</div></section>}
      </>}

      {section === "facilities" && <>
        <section className="ops-form-grid">
          <FormDisclosure title="Adicionar espaço"><form className="panel form-panel" onSubmit={(event) => void addFacility(event)}><div className="panel-heading"><div><p className="eyebrow">Instalações</p><h2>Adicionar espaço</h2></div></div><div className="form-grid"><label className="field-wide">Nome<input name="name" required maxLength={120} /></label><label>Tipo<select name="type"><option value="pitch">Campo</option><option value="indoor">Pavilhão</option><option value="gym">Ginásio</option><option value="meeting_room">Sala</option><option value="other">Outro</option></select></label><label>Capacidade<input name="capacity" type="number" min="1" /></label><label className="field-wide">Morada<input name="address" maxLength={240} /></label><label className="field-wide">Notas<textarea name="notes" rows={2} maxLength={500} /></label></div><button className="button button-primary" disabled={busy}>＋ Adicionar</button></form></FormDisclosure>
          <FormDisclosure title="Reservar instalação"><form className="panel form-panel" onSubmit={(event) => void addBooking(event)}><div className="panel-heading"><div><p className="eyebrow">Calendário</p><h2>Reservar instalação</h2></div></div><div className="form-grid"><label className="field-wide">Instalação<select name="facility" required>{facilities.filter((item) => item.active).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="field-wide">Atividade<input name="title" required maxLength={160} placeholder="Treino, jogo, reunião…" /></label><label>Equipa<select name="team" defaultValue=""><option value="">Todo o clube</option>{teamSeasons.map((item) => <option key={item.id} value={item.id}>{teamTitle(item)}</option>)}</select></label><label>Início<input name="starts" type="datetime-local" required /></label><label>Fim<input name="ends" type="datetime-local" required /></label></div><button className="button button-primary" disabled={busy || facilities.filter((item) => item.active).length === 0}>＋ Reservar</button><small className="field-help">O sistema impede reservas sobrepostas para a mesma instalação.</small></form></FormDisclosure>
        </section>
        <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Instalações do clube</p><h2>{facilities.length} espaços registados</h2></div></div>{facilities.length ? <div className="ops-list">{facilities.map((item) => <article className="ops-list-card" key={item.id}><div className="ops-list-main"><span className="eyebrow">{facilityTypeLabel(item.facility_type)}</span><strong>{item.name}</strong><small>{item.address || "Sem morada registada"}</small></div><span className={item.active ? "ops-status good" : "ops-status warn"}>{item.active ? "Ativa" : "Inativa"}</span><button className="button button-secondary button-small" onClick={() => void updateFacility(item.id, !item.active, client, setMessage, setReload)}>{item.active ? "Desativar" : "Reativar"}</button></article>)}</div> : <EmptyState title="Ainda sem instalações" detail="Adiciona os espaços para poderes criar reservas e tarefas de manutenção." />}</section>
        <section className="ops-form-grid">
          <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Calendário de reservas</p><h2>Reservas</h2></div></div>{bookings.filter((item) => item.status !== "cancelled").length ? <div className="ops-list">{bookings.filter((item) => item.status !== "cancelled").map((item) => <article className="ops-list-card" key={item.id}><div className="ops-list-main"><span className="eyebrow">{facilityName(facilities, item.facility_id)} · {teamLabel(item.team_season_id)}</span><strong>{item.title}</strong><small>{formatDateTime(item.starts_at)}–{formatClock(item.ends_at)}</small></div><button className="button button-secondary button-small" onClick={() => void changeBookingStatus(item.id, item.status === "requested" ? "confirmed" : "cancelled", client, setMessage, setReload)}>{item.status === "requested" ? "Confirmar" : "Cancelar"}</button></article>)}</div> : <EmptyState title="Sem reservas" detail="As marcações de espaços aparecem aqui." />}</section>
          <FormDisclosure title="Agendar intervenção"><section className="panel form-panel"><div className="panel-heading"><div><p className="eyebrow">Manutenção</p><h2>Agendar intervenção</h2></div></div><form onSubmit={(event) => void addMaintenance(event)}><div className="form-grid"><label className="field-wide">Instalação<select name="facility" required>{facilities.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="field-wide">Intervenção<textarea name="description" required maxLength={500} rows={2} placeholder="Descrição da reparação ou manutenção" /></label><label>Data<input name="date" type="date" required defaultValue={today()} /></label></div><button className="button button-primary" disabled={busy || facilities.length === 0}>＋ Agendar manutenção</button></form><div className="ops-list ops-list-compact">{maintenance.map((item) => <article className="ops-list-card" key={item.id}><div className="ops-list-main"><strong>{item.description}</strong><small>{facilityName(facilities, item.facility_id)} · {formatDate(item.scheduled_on)}</small></div><select value={item.status} aria-label={`Estado da manutenção ${item.description}`} onChange={(event) => void updateMaintenance(item.id, event.target.value, client, setMessage, setReload)}><option value="planned">Planeada</option><option value="in_progress">Em curso</option><option value="completed">Concluída</option><option value="cancelled">Cancelada</option></select></article>)}</div></section></FormDisclosure>
        </section>
      </>}

      {section === "sponsors" && <>
        <FormDisclosure title="Registar patrocinador"><section className="panel form-panel"><div className="panel-heading"><div><p className="eyebrow">Apoios do clube</p><h2>Registar patrocinador</h2></div></div><form onSubmit={(event) => void addSponsor(event)}><div className="form-grid"><label className="field-wide">Empresa ou entidade<input name="name" required maxLength={160} /></label><label>Contacto<input name="contact" maxLength={120} /></label><label>Telefone<input name="phone" type="tel" maxLength={40} /></label><label>Email<input name="email" type="email" maxLength={254} /></label><label>Tipo de apoio<select name="type"><option value="financial">Financeiro</option><option value="equipment">Equipamento</option><option value="services">Serviços</option><option value="other">Outro</option></select></label><label>Valor (€)<input name="amount" type="number" min="0" step="0.01" /></label><label>Início<input name="starts" type="date" /></label><label>Fim do acordo<input name="ends" type="date" /></label><label>Estado<select name="status"><option value="prospect">Em contacto</option><option value="active">Ativo</option><option value="ended">Terminado</option></select></label><label className="field-wide">Contrato associado<select name="contract" defaultValue=""><option value="">Sem documento associado</option>{documents.filter((document) => document.category === "contract").map((document) => <option key={document.id} value={document.id}>{document.title}</option>)}</select></label><label className="field-wide">Notas / contrapartidas<textarea name="notes" rows={3} maxLength={1200} /></label></div><button className="button button-primary" disabled={busy}>＋ Guardar patrocinador</button><small className="field-help">Carrega o contrato no Arquivo antes de o associar aqui.</small></form></section></FormDisclosure>
        <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Patrocínios e apoios</p><h2>{sponsors.length} entidades</h2></div></div>{sponsors.length ? <div className="ops-list">{sponsors.map((item) => {const contract = documents.find((document) => document.id === item.contract_document_id); return <article className="ops-list-card" key={item.id}><div className="ops-list-main"><span className="eyebrow">{labelSupport(item.support_type)} · {item.status === "active" ? "Ativo" : item.status === "prospect" ? "Em contacto" : "Terminado"}</span><strong>{item.company_name}</strong><small>{[item.contact_name, item.email, item.phone].filter(Boolean).join(" · ") || "Sem contacto associado"}</small><small>{item.starts_on ? formatDate(item.starts_on) : "Sem início"}{item.ends_on ? ` — ${formatDate(item.ends_on)}` : ""}{item.amount ? ` · ${money(item.amount)}` : ""}</small>{contract && <button className="text-button" onClick={() => void openDocument(contract.file_path)}>Abrir contrato: {contract.title} ↗</button>}</div><button className="text-button danger-text" onClick={() => void deleteRow("club_sponsors", item.id, `Apagar o registo de ${item.company_name}?`, "Patrocinador removido.")}>Apagar</button></article>;})}</div> : <EmptyState title="Sem patrocínios registados" detail="Guarda contactos, duração e valor de apoios financeiros ou em espécie." />}</section>
      </>}

      {section === "archive" && <>
        <FormDisclosure title="Guardar documento"><section className="panel form-panel"><div className="panel-heading"><div><p className="eyebrow">Arquivo digital do clube</p><h2>Guardar documento</h2></div></div><form onSubmit={(event) => void uploadClubDocument(event)}><div className="form-grid"><label className="field-wide">Título<input name="title" required maxLength={200} placeholder="Ex.: Ata da Assembleia Geral" /></label><label>Categoria<select name="category">{documentCategories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label><label>Validade (opcional)<input name="expires" type="date" /></label><label className="field-wide">Ficheiro<input name="file" type="file" required accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp" /></label></div><small className="field-help">PDF, Word ou imagem · máximo 20 MB · acesso privado à direção.</small><button className="button button-primary" disabled={busy}>{busy ? "A carregar…" : "＋ Guardar no arquivo"}</button></form></section></FormDisclosure>
        <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Arquivo privado</p><h2>{documents.length} documentos</h2></div></div>{documents.length ? <div className="ops-list">{documents.map((item) => <article className="ops-list-card" key={item.id}><span className="athlete-document-icon">▤</span><div className="ops-list-main"><span className="eyebrow">{documentCategories.find((category) => category.value === item.category)?.label ?? item.category}</span><strong>{item.title}</strong><small>{item.file_name} · {formatBytes(item.file_size_bytes)} · {item.expires_on ? `válido até ${formatDate(item.expires_on)}` : `guardado em ${formatDate(item.created_at.slice(0, 10))}`}</small></div><button className="button button-secondary button-small" onClick={() => void openDocument(item.file_path)}>Abrir</button><button className="text-button danger-text" onClick={() => void removeDocument(item)}>Apagar</button></article>)}</div> : <EmptyState title="Arquivo vazio" detail="Guarda atas, contratos, protocolos, regulamentos e documentos de certificação." />}</section>
      </>}

      {section === "certification" && <div className="certification-workspace">
        <section className="cert-intro">
          <div className="cert-intro-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M12 3 4 6v5c0 5 3.5 8 8 10 4.5-2 8-5 8-10V6l-8-3Z"/><path d="m8 12 3 3 5-6"/></svg></div>
          <div><p className="eyebrow">Formação · FPF</p><h2>Certificação do clube</h2><p>Consulta os objetivos, acompanha os requisitos e regista a avaliação de cada época.</p></div>
        </section>
        <div className="cert-toolbar">
          <label>Época<select value={certSeasonFilter} onChange={(event) => setCertSeasonFilter(event.target.value)}><option value="">Todas as épocas</option>{seasonOptions(teamSeasons).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <nav className="cert-navigation" aria-label="Áreas da certificação">{([['overview', 'Visão geral'], ['preparation', 'Preparação'], ['requirements', 'Requisitos'], ['simulation', 'Simulação'], ['documents', 'Documentos e prazos']] as const).map(([id, label]) => <button key={id} type="button" aria-current={certView === id ? 'page' : undefined} onClick={() => setCertView(id)}>{label}</button>)}</nav>
        </div>
        {certView === "overview" && <><section className="cert-reference">
          <div><p className="eyebrow">Referência 2026/2027</p><h3>Regulamento de certificação · Futebol masculino</h3><p>Artigos 16.º a 18.º e 23.º a 25.º. A pontuação detalhada e os critérios obrigatórios dependem do Manual de Certificação. <a href={certificationSource} target="_blank" rel="noreferrer">Plataforma FPF ↗</a></p></div>
          <div className="cert-reference-actions">
            <button className="button button-secondary" disabled={busy || !certSeasonFilter || seasonOptions(teamSeasons).find(item => item.id === certSeasonFilter)?.name !== "2026/2027"} onClick={() => void loadCertificationReference()}>Carregar referência</button></div>
        </section>
        {certSeasonFilter ? <section className="ops-cert-summary cert-summary">{[3, 4].map((stars) => {
          const matching = visibleCriteria.filter((item) => item.category !== "Referência anterior" && item.category !== preparationCategory && item.target_stars <= stars && !(stars === 4 && item.category === "Acesso" && item.target_stars === 3 && item.title.startsWith("Quatro equipas")));
          const mandatoryItems = matching.filter(item => item.mandatory);
          const mandatoryOk = mandatoryItems.length > 0 && mandatoryItems.every(item => item.status === "complete");
          const mandatoryPending = mandatoryItems.filter(item => item.status !== "complete").length;
          const score = certificationSimulation(certificationAreas, visibleCriteria, {}, stars).current;
          const completed = matching.filter(item => item.status === "complete").length;
          const accessPending = matching.filter(item => item.category === "Acesso" && item.status !== "complete").length;
          const missingEvidence = matching.filter(item => item.status === "complete" && !item.evidence_document_id).length;
          return <article className="panel" key={stars}>
            <div className="cert-summary-top"><span className="cert-stars" aria-label={`${stars} estrelas`}>{"★".repeat(stars)}</span><span className="cert-target">Objetivo {stars} estrelas</span></div>
            <strong>{score.toLocaleString("pt-PT", { maximumFractionDigits: 2 })} <small>pts</small></strong>
            <div className="cert-progress" role="progressbar" aria-label="Critérios concluídos" aria-valuenow={matching.length ? Math.round(completed / matching.length * 100) : 0} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${matching.length ? completed / matching.length * 100 : 0}%` }} /></div>
            <span>{completed} de {matching.length} itens concluídos · pontos dos itens concluídos</span>
            <small>Referência de pontuação · {stars === 3 ? "50 a 79,99" : "80 a 89,99"} pts</small>
            <small>{!matching.length ? "Sem critérios configurados" : mandatoryOk ? "Obrigatórios registados como concluídos" : accessPending ? `${accessPending} requisitos de acesso por concluir` : `${mandatoryPending} itens obrigatórios por concluir`}</small>
            {missingEvidence > 0 && <small>{missingEvidence} itens concluídos sem documento associado</small>}
          </article>;
        })}</section> : <p className="muted">Seleciona uma época para consultar a pontuação e o progresso.</p>}
        {certSeasonFilter && <div className="cert-shortcuts"><button type="button" onClick={() => setCertView("preparation")}><strong>Preparação por área</strong><span>{visibleCriteria.filter(item => item.category === preparationCategory && item.status === 'complete').length} de {visibleCriteria.filter(item => item.category === preparationCategory).length} tarefas concluídas</span><b aria-hidden="true">→</b></button><button type="button" onClick={() => setCertView("requirements")}><strong>Requisitos e documentos</strong><span>Consultar acesso, avaliação e comprovativos</span><b aria-hidden="true">→</b></button></div>}</>}
        {certView === "preparation" && (certSeasonFilter ? <CertificationPreparationList criteria={visibleCriteria.filter(item => item.category === preparationCategory)} documents={documents} busy={busy} onUpdate={updateCriterion} /> : <p className="muted">Seleciona uma época para consultar a preparação.</p>)}
        {certView === "simulation" && (certSeasonFilter ? <CertificationSimulator key={certSeasonFilter} criteria={visibleCriteria} onRequirements={() => setCertView("requirements")} /> : <p className="muted">Seleciona uma época para iniciar a simulação.</p>)}
        {certView === "documents" && (certSeasonFilter ? <CertificationDocuments key={certSeasonFilter} criteria={visibleCriteria} documents={documents} busy={busy} onUpdate={updateCriterion} onOpen={openDocument}
          onReport={() => downloadCertificationReport(seasonOptions(teamSeasons).find(item => item.id === certSeasonFilter)?.name ?? "Época", visibleCriteria, documents, today())} /> : <p className="muted">Seleciona uma época para consultar os documentos e prazos.</p>)}
        {certView === "requirements" && <><FormDisclosure title="Adicionar critério"><section className="panel form-panel"><div className="panel-heading"><div><p className="eyebrow">Critérios internos</p><h2>Adicionar critério</h2></div></div><form onSubmit={(event) => void addCriterion(event)}><div className="form-grid"><label>Época<select name="season" defaultValue={certSeasonFilter}><option value="">Sem época</option>{seasonOptions(teamSeasons).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Objetivo<select name="stars"><option value="3">3 estrelas</option><option value="4">4 estrelas</option></select></label><label>Categoria<input name="category" required maxLength={100} placeholder="Ex.: Recursos humanos" /></label><label>Critério<input name="title" required maxLength={200} /></label><label>Pontos<input name="points" type="number" min="0" max="100" step="0.01" defaultValue="0" /></label><label>Prazo<input name="due" type="date" /></label><label className="field-wide">Descrição<input name="description" maxLength={1000} /></label><label>Evidência<select name="evidence" defaultValue=""><option value="">Sem documento associado</option>{documents.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label><label className="checkbox-field"><input name="mandatory" type="checkbox" /> Obrigatório</label></div><button className="button button-primary" disabled={busy}>＋ Adicionar critério</button></form></section></FormDisclosure>
        <CertificationCriteriaList criteria={visibleCriteria.filter(item => item.category !== preparationCategory)} busy={busy} documents={documents}
          onUpdate={updateCriterion}
          onDelete={(item) => void deleteRow("club_certification_criteria", item.id, `Apagar o critério “${item.title}”?`, "Critério removido.")} /></>}
      </div>}

      {section === "competitions" && <>
        <div className="notice-banner">A ligação automática à AF Braga/FPF depende de acesso autorizado a uma API ou feed oficial. Por agora, podes guardar a fonte oficial e importar uma classificação em CSV sem criar contas para atletas.</div>
        <section className="ops-form-grid">
          <FormDisclosure title="Configurar competição"><form className="panel form-panel" onSubmit={(event) => void addCompetitionSource(event)}><div className="panel-heading"><div><p className="eyebrow">Resultados e classificações</p><h2>Configurar competição</h2></div></div><div className="form-grid"><label>Equipa<select name="team" required>{teamSeasons.map((item) => <option key={item.id} value={item.id}>{teamTitle(item)}</option>)}</select></label><label>Fonte<select name="provider"><option>AF Braga</option><option>FPF</option><option value="other">Outra fonte</option></select></label><label className="field-wide">Competição e série<input name="name" required maxLength={160} placeholder="Ex.: Divisão de Honra · Série A" /></label><label>ID oficial (se disponível)<input name="id" maxLength={120} /></label><label className="field-wide">Endereço oficial<input name="url" type="url" placeholder="https://…" /></label></div><button className="button button-primary" disabled={busy}>＋ Guardar competição</button></form></FormDisclosure>
          <FormDisclosure title="Importar classificação CSV"><form className="panel form-panel" onSubmit={(event) => void importStandings(event)}><div className="panel-heading"><div><p className="eyebrow">Importação manual</p><h2>Importar classificação CSV</h2></div></div><div className="form-grid"><label className="field-wide">Competição<select name="source" required>{sources.map((item) => <option key={item.id} value={item.id}>{item.competition_name} · {teamTitle(teamSeasons.find((team) => team.id === item.team_season_id))}</option>)}</select></label><label className="field-wide">Ficheiro CSV<input name="csv" type="file" accept=".csv,text/csv" required /></label></div><small className="field-help">Colunas: posição, clube, jogos, vitórias, empates, derrotas, golos marcados, golos sofridos, pontos.</small><button className="button button-primary" disabled={sources.length === 0}>Importar</button></form></FormDisclosure>
        </section>
        {sources.map((source) => <section className="panel" key={source.id}><div className="panel-heading"><div><p className="eyebrow">{source.provider} · {teamTitle(teamSeasons.find((team) => team.id === source.team_season_id))}</p><h2>{source.competition_name}</h2><small>{source.last_imported_at ? `Importado em ${formatDateTime(source.last_imported_at)}` : "Ainda sem classificação importada"}</small></div>{source.source_url && <a className="button button-secondary button-small" href={source.source_url} target="_blank" rel="noreferrer">Abrir fonte ↗</a>}</div>{standings.filter((item) => item.source_id === source.id).length ? <div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>#</th><th>Clube</th><th>J</th><th>V</th><th>E</th><th>D</th><th>GM</th><th>GS</th><th>Pts</th></tr></thead><tbody>{standings.filter((item) => item.source_id === source.id).sort((a,b)=>a.position-b.position).map((item) => <tr key={item.id}><td>{item.position}</td><td>{item.team_name}</td><td>{item.played}</td><td>{item.wins}</td><td>{item.draws}</td><td>{item.losses}</td><td>{item.goals_for}</td><td>{item.goals_against}</td><td><strong>{item.points}</strong></td></tr>)}</tbody></table></div> : <EmptyState title="Sem dados de classificação" detail="Importa o CSV disponibilizado pela fonte oficial." />}</section>)}
      </>}

      {section === "alerts" && <section className="panel"><div className="panel-heading"><div><p className="eyebrow">Notificações internas</p><h2>Alertas automáticos</h2><small>Gerados a partir de quotas, jogos, documentos e certificação.</small></div></div>{visibleAlerts.length ? <div className="ops-alert-list">{visibleAlerts.map((alert) => <AlertRow key={alert.key} alert={alert} onDismiss={() => void dismissAlert(alert)} />)}</div> : <EmptyState title="Sem alertas pendentes" detail="Os alertas aparecem automaticamente quando há prazos ou compromissos próximos." />}<p className="privacy-hint">Estes alertas são internos. Envio automático por email, SMS ou WhatsApp requer a configuração de um fornecedor de mensagens.</p></section>}
    </>}
  </div>;
}

function CertificationDocuments({ criteria, documents, busy, onUpdate, onOpen, onReport }: {
  criteria: Criterion[]; documents: ClubDocument[]; busy: boolean;
  onUpdate: (id: string, values: Record<string, unknown>) => Promise<boolean>;
  onOpen: (path: string) => Promise<void>; onReport: () => void;
}) {
  const [filter, setFilter] = useState<"all" | "missing" | "deadlines">("all");
  const monitor = certificationMonitor(certificationAreas, criteria, documents, today());
  return <section className="cert-monitor">
    <div className="cert-list-heading"><div><p className="eyebrow">Acompanhamento da época</p><h3>Documentos e prazos</h3></div><button className="button button-secondary" type="button" onClick={onReport}>Descarregar relatório PDF</button></div>
    <p className="muted">Consulta os comprovativos associados e os prazos registados. Um documento associado ainda precisa de validação pela direção.</p>
    <div className="cert-sim-summary">
      <article><small>Sem comprovativo</small><strong>{monitor.missing}</strong><span>Itens por associar</span></article>
      <article><small>Prazos vencidos</small><strong>{monitor.overdue}</strong><span>Itens por concluir</span></article>
      <article><small>A acompanhar</small><strong>{monitor.attention}</strong><span>Prazos próximos ou documentos a expirar</span></article>
    </div>
    <div className="cert-sim-target" aria-label="Filtrar acompanhamento">{([["all", "Todos"], ["missing", "Sem comprovativo"], ["deadlines", "Prazos e validade"]] as const).map(([id, label]) => <button type="button" key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}</div>
    {monitor.groups.map(([area, rows]) => {
      const shown = rows.filter(row => filter === "all" || (filter === "missing" ? row.missing : row.overdue || row.upcoming || row.expiring));
      if (!shown.length) return null;
      return <details className="cert-preparation-area" key={area}>
        <summary><span>{area}</span><small>{shown.length} itens</small></summary>
        <div className="cert-preparation-tasks">{shown.map(row => <article key={row.id}>
          <strong>{row.title}</strong>
          <div className="cert-criterion-tags">
            {row.missing && <span>Sem comprovativo</span>}
            {row.overdue && <span className="cert-required">Prazo vencido</span>}
            {row.upcoming && <span>Prazo próximo</span>}
            {row.expiring && <span className="cert-required">{(row.expiry ?? 0) < 0 ? "Documento expirado" : "Documento a expirar"}</span>}
          </div>
          {row.document?.file_path && <button className="text-button" type="button" onClick={() => void onOpen(row.document!.file_path!)}>Abrir {row.document.title} ↗</button>}
          <div className="cert-evidence-fields">
            <label>Prazo<input type="date" disabled={busy} value={row.due_on ?? ""} onChange={event => void onUpdate(row.id, { due_on: event.target.value || null })} /></label>
            <label>Comprovativo<select disabled={busy} value={row.evidence_document_id ?? ""} onChange={event => void onUpdate(row.id, { evidence_document_id: event.target.value || null })}><option value="">Sem documento associado</option>{documents.map(doc => <option key={doc.id} value={doc.id}>{doc.title}</option>)}</select></label>
          </div>
        </article>)}</div>
      </details>;
    })}
    {!monitor.rows.some(row => filter === "all" || (filter === "missing" ? row.missing : row.overdue || row.upcoming || row.expiring)) && <p className="muted">Sem itens para este filtro.</p>}
    <p className="muted">Os alertas internos destacam prazos nos próximos 14 dias e documentos nos próximos 30 dias.</p>
  </section>;
}

function CertificationSimulator({ criteria, onRequirements }: {
  criteria: Criterion[]; onRequirements: () => void;
}) {
  const [stars, setStars] = useState<3 | 4>(3);
  const [hypothetical, setHypothetical] = useState<Record<number, string>>({});
  const simulation = certificationSimulation(certificationAreas, criteria, hypothetical, stars);
  const format = (value: number) => value.toLocaleString("pt-PT", { maximumFractionDigits: 2 });
  return <section className="cert-simulator">
    <div className="cert-list-heading"><div><p className="eyebrow">Cenário de trabalho</p><h3>Simulação de estrelas</h3></div></div>
    <p className="muted">Experimenta pontuações por área. As alterações são temporárias e não modificam a avaliação do clube.</p>
    <div className="cert-sim-target" aria-label="Objetivo da simulação">
      {([3, 4] as const).map(value => <button key={value} type="button" aria-pressed={stars === value} onClick={() => setStars(value)}>{value} estrelas</button>)}
    </div>
    <div className="cert-sim-summary">
      <article><small>Pontos registados</small><strong>{format(simulation.current)}</strong><span>Nas áreas concluídas</span></article>
      <article><small>Projeção</small><strong>{simulation.projected === null ? "—" : format(simulation.projected)}</strong><span>Com os valores do cenário</span></article>
      <article><small>Faltam para {simulation.threshold} pts</small><strong>{simulation.projectedGap === null ? "—" : format(simulation.projectedGap)}</strong><span>{format(simulation.currentGap)} pts nos registos atuais</span></article>
    </div>
    <div className="cert-sim-panel">
      <div className="cert-list-heading"><div><p className="eyebrow">Pontuação</p><h4>Valores por área</h4></div><button type="button" className="button button-secondary" onClick={() => setHypothetical({})}>Repor valores</button></div>
      <div className="cert-sim-rows">{simulation.rows.map((row, index) => <div className="cert-sim-row" key={row.title}>
        <div><strong>{row.title}</strong><small>Registado {format(row.current)} · máximo {row.maximum}</small></div>
        <label><span className="sr-only">Pontos simulados para {row.title}</span><input type="number" min="0" max={row.maximum} step="0.01" value={hypothetical[index] ?? String(row.current)} aria-invalid={row.value === null} onChange={event => setHypothetical(previous => ({ ...previous, [index]: event.target.value }))} /></label>
      </div>)}</div>
      {simulation.projected === null && <p role="alert" className="cert-sim-warning">Confirma os valores. Cada área deve ficar entre zero e o seu máximo. Corrige também eventuais pontuações registadas fora do intervalo nos requisitos.</p>}
      {simulation.completeAreas < simulation.rows.length && <p className="muted">{simulation.rows.length - simulation.completeAreas} áreas ainda sem registo de avaliação. A simulação começa em zero nessas áreas.</p>}
    </div>
    <div className="cert-sim-panel">
      <div className="cert-list-heading"><div><p className="eyebrow">Além da pontuação</p><h4>Condições por verificar</h4></div></div>
      <p className="muted">{simulation.accessConfigured ? `${simulation.accessPending} de ${simulation.accessConfigured} requisitos de acesso registados por concluir.` : "Sem requisitos de acesso configurados para este objetivo."}</p>
      <p className="muted">{simulation.mandatoryPending} itens marcados como obrigatórios por concluir.</p>
      <p className="muted">Atingir {simulation.threshold} pontos nesta projeção não garante a certificação. Confirma os requisitos e subcritérios obrigatórios no manual FPF da época.</p>
      <button type="button" className="button button-secondary" onClick={onRequirements}>Consultar requisitos</button>
    </div>
  </section>;
}

function CertificationPreparationList({ criteria, busy, documents, onUpdate }: {
  criteria: Criterion[]; busy: boolean; documents: ClubDocument[];
  onUpdate: (id: string, values: Record<string, unknown>) => Promise<boolean>;
}) {
  const completed = criteria.filter(item => item.status === "complete").length;
  return <section className="cert-preparation">
    <div className="cert-list-heading"><div><p className="eyebrow">Organização do clube</p><h3>Preparação por área</h3></div><span className="cert-count">{completed}/{criteria.length}</span></div>
    <p className="muted">Lista interna sugerida a partir do regulamento. Assinala o trabalho realizado e associa documentos. Estes passos não atribuem pontos nem substituem os subcritérios do manual FPF.</p>
    {!criteria.length && <p className="muted">Seleciona 2026/2027 e carrega a referência para criar a lista.</p>}
    {certificationAreas.map(area => {
      const tasks = criteria.filter(item => item.title.startsWith(`${area.title} · `));
      if (!tasks.length) return null;
      return <details className="cert-preparation-area" key={area.title}>
        <summary><span>{area.title}</span><small>{tasks.filter(item => item.status === "complete").length}/{tasks.length}</small></summary>
          <div className="cert-preparation-tasks">{tasks.map(item => <article key={item.id}>
          <label className="cert-preparation-check"><input type="checkbox" checked={item.status === "complete"} disabled={busy} onChange={event => void onUpdate(item.id, { status: event.target.checked ? "complete" : "pending" })} /><strong>{item.title.slice(area.title.length + 3)}</strong></label>
          <p>{item.description}</p>
          <details className="cert-task-details"><summary>Prazo e comprovativo{item.evidence_document_id ? " · associado" : ""}</summary><div className="cert-evidence-fields"><label>Prazo<input type="date" value={item.due_on ?? ""} disabled={busy} onChange={event => void onUpdate(item.id, { due_on: event.target.value || null })} /></label>
            <label>Documento comprovativo<select value={item.evidence_document_id ?? ""} disabled={busy} onChange={event => void onUpdate(item.id, { evidence_document_id: event.target.value || null })}><option value="">Sem documento associado</option>{documents.map(doc => <option key={doc.id} value={doc.id}>{doc.title}</option>)}</select></label></div></details>
        </article>)}</div>
      </details>;
    })}
  </section>;
}

function CertificationCriteriaList({ criteria, busy, documents, onUpdate, onDelete }: {
  criteria: Criterion[]; busy: boolean; documents: ClubDocument[];
  onUpdate: (id: string, values: Record<string, unknown>) => Promise<boolean>;
  onDelete: (item: Criterion) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const filtered = criteria.filter(item =>
    (status === "all" || item.status === status) &&
    (category === "all" || item.category === category) &&
    normalize(`${item.title} ${item.category} ${item.description ?? ""}`).includes(normalize(query))
  );
  const categories = [...new Set(criteria.map(item => item.category))].sort((a, b) => a.localeCompare(b, "pt-PT"));
  const groups = [...new Set(filtered.map(item => item.category))].sort((a, b) => a === "Acesso" ? -1 : b === "Acesso" ? 1 : a.localeCompare(b, "pt-PT"));
  const states: Record<string, string> = { pending: "Pendente", in_progress: "Em curso", complete: "Concluído", not_applicable: "Não aplicável" };
  return <section className="cert-list-section">
    <div className="cert-list-heading"><div><p className="eyebrow">Acompanhamento</p><h3>Requisitos por época</h3></div><span className="cert-count">{filtered.length} de {criteria.length}</span></div>
    <div className="cert-filters">
      <label>Pesquisar<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Nome do requisito" /></label>
      <label>Estado<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">Todos os estados</option>{Object.entries(states).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Categoria<select value={category} onChange={event => setCategory(event.target.value)}><option value="all">Todas as categorias</option>{categories.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
    </div>
    {filtered.length ? groups.map(group => <details className="cert-group" key={group} open={query !== "" || status !== "all" || category !== "all" ? true : undefined}>
      <summary className="cert-group-heading"><h4>{group === "Acesso" ? "Requisitos de acesso" : group === "Área de avaliação" ? "Áreas de avaliação" : group}</h4><span>{filtered.filter(item => item.category === group && item.status === "complete").length}/{filtered.filter(item => item.category === group).length} concluídos</span></summary>
      <div className="cert-criteria-grid">{filtered.filter(item => item.category === group).map(item => <details className="cert-criterion" key={item.id}>
      <summary><span className="cert-criterion-title">{item.title}</span><span className={`cert-status cert-status-${item.status}`}>{states[item.status] ?? item.status}</span></summary>
      <div className="cert-criterion-body"><div className="cert-criterion-tags"><span>{item.target_stars} estrelas</span><span>{item.category}</span>{item.mandatory && <span className="cert-required">Obrigatório</span>}</div>
      {item.description && <p>{item.description}</p>}
      <div className="cert-evidence-fields">
        <label>Prazo<input type="date" value={item.due_on ?? ""} disabled={busy} onChange={event => void onUpdate(item.id, { due_on: event.target.value || null })} /></label>
        <label>Documento comprovativo<select value={item.evidence_document_id ?? ""} disabled={busy} onChange={event => void onUpdate(item.id, { evidence_document_id: event.target.value || null })}>
          <option value="">Sem documento associado</option>{documents.map(doc => <option key={doc.id} value={doc.id}>{doc.title}</option>)}
        </select></label>
      </div>
      <div className="cert-criterion-controls">
        <label>Pontos obtidos<input type="number" min="0" max="100" step="0.01" defaultValue={item.points} disabled={busy} onBlur={event => {
          const input = event.currentTarget; const points = Number(input.value);
          if (!input.value || !Number.isFinite(points) || points < 0 || points > 100) { input.value = String(item.points); return; }
          if (points !== item.points) void onUpdate(item.id, { points }).then(ok => { if (!ok) input.value = String(item.points); });
        }} /></label>
        <label>Estado<select value={item.status} disabled={busy} onChange={event => void onUpdate(item.id, { status: event.target.value })}>{Object.entries(states).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <button type="button" className="cert-delete" onClick={() => onDelete(item)} aria-label={`Apagar ${item.title}`}>Apagar</button>
      </div>
      <label className="cert-notes">Notas de validação<textarea rows={2} maxLength={1000} defaultValue={item.notes ?? ""} placeholder="Regista a verificação efetuada" onBlur={event => {
        const notes = event.currentTarget.value.trim() || null;
        if (notes !== item.notes) void onUpdate(item.id, { notes });
      }} /></label>
      </div></details>)}</div></details>) : <div className="cert-empty"><strong>{criteria.length ? "Sem resultados" : "Sem requisitos nesta época"}</strong><p>{criteria.length ? "Altera os filtros para ver outros requisitos." : "Carrega a referência ou adiciona um critério."}</p>{criteria.length > 0 && <button className="button button-secondary" onClick={() => { setQuery(""); setStatus("all"); setCategory("all"); }}>Limpar filtros</button>}</div>}
  </section>;
}

function SummaryCard({ label, value, detail, onClick }: { label: string; value: string; detail: string; onClick?: () => void }) {
  const content = <><small>{label}</small><strong>{value}</strong><span>{detail}</span></>;
  return onClick ? <button type="button" className="ops-summary-card clickable" onClick={onClick}>{content}</button> : <article className="ops-summary-card">{content}</article>;
}
function AlertRow({ alert, onDismiss }: { alert: Alert; onDismiss: () => void }) {
  return <article className={`ops-alert-row ${alert.kind}`}><span className="ops-alert-mark">{alert.kind === "urgent" ? "!" : "◷"}</span><div><strong>{alert.title}</strong><small>{alert.detail}</small></div><span className="ops-alert-date">{alert.date}</span><button className="text-button" onClick={onDismiss}>Arquivar</button></article>;
}
function EmptyState({ title, detail }: { title: string; detail: string }) { return <div className="ops-empty"><strong>{title}</strong><span>{detail}</span></div>; }

function buildAlerts({ dueRows, paymentsByDue, documents, registrationAlerts, athleteDocumentAlerts, matchAlerts, maintenance, bookings, criteria, sponsors, todayKey }: {
  dueRows: Due[]; paymentsByDue: Map<string, number>; documents: ClubDocument[]; registrationAlerts: RegistrationAlert[];
  athleteDocumentAlerts: AthleteDocumentAlert[]; matchAlerts: MatchAlert[]; maintenance: Maintenance[]; bookings: Booking[]; criteria: Criterion[]; sponsors: Sponsor[]; todayKey: string;
}): Alert[] {
  const alerts: Alert[] = []; const now = new Date();
  const daysUntil = (date: string) => Math.round((new Date(`${date}T12:00:00`).getTime() - new Date(`${todayKey}T12:00:00`).getTime()) / 86400000);
  for (const due of dueRows) {
    const balance = due.amount - (paymentsByDue.get(due.id) ?? 0); const days = daysUntil(due.due_date);
    if (balance > 0 && days <= 7) alerts.push({ key: `due:${due.id}`, title: days < 0 ? "Quota em atraso" : days === 0 ? "Quota vence hoje" : "Quota a vencer", detail: `${due.description} · ${money(balance)} ainda por receber`, date: formatDate(due.due_date), kind: days < 0 ? "urgent" : "upcoming" });
  }
  for (const document of documents) if (document.expires_on && daysUntil(document.expires_on) <= 30) alerts.push({ key: `clubdoc:${document.id}:${document.expires_on}`, title: daysUntil(document.expires_on) < 0 ? "Documento do clube expirado" : "Documento do clube a expirar", detail: document.title, date: formatDate(document.expires_on), kind: daysUntil(document.expires_on) < 0 ? "urgent" : "upcoming" });
  for (const registration of registrationAlerts) {
    const athlete = Array.isArray(registration.athlete) ? registration.athlete[0]?.full_name : registration.athlete?.full_name;
    if (registration.federation_status !== "active") alerts.push({ key: `federation:${registration.id}`, title: "Estado de inscrição federativa", detail: `${athlete ?? "Atleta"} · ${registration.federation_status === "pending" ? "por confirmar" : registration.federation_status}`, date: "Verificar", kind: registration.federation_status === "expired" || registration.federation_status === "suspended" ? "urgent" : "upcoming" });
    for (const [field, title] of [["registration_expires_on", "Inscrição federativa"], ["medical_exam_expires_on", "Exame médico"]] as const) {
      const date = registration[field]; if (!date || daysUntil(date) > 30) continue;
      const days = daysUntil(date); alerts.push({ key: `${field}:${registration.id}`, title: days < 0 ? `${title} expirado` : `${title} a expirar`, detail: athlete ?? "Atleta", date: formatDate(date), kind: days < 0 ? "urgent" : "upcoming" });
    }
  }
  for (const document of athleteDocumentAlerts) if (document.expires_on && daysUntil(document.expires_on) <= 30) { const days=daysUntil(document.expires_on); alerts.push({ key: `athletedoc:${document.id}`, title: days < 0 ? "Documento de atleta expirado" : "Documento de atleta a expirar", detail: document.file_name, date: formatDate(document.expires_on), kind: days < 0 ? "urgent" : "upcoming" }); }
  for (const match of matchAlerts) if (match.status !== "finished" && match.kickoff_at > now.toISOString() && match.kickoff_at < new Date(now.getTime() + 8 * 86400000).toISOString()) alerts.push({ key: `match:${match.id}`, title: "Jogo próximo", detail: `vs. ${match.opponent}`, date: formatDateTime(match.kickoff_at), kind: "upcoming" });
  for (const booking of bookings) if (booking.status !== "cancelled" && booking.starts_at > now.toISOString() && booking.starts_at < new Date(now.getTime() + 7 * 86400000).toISOString()) alerts.push({ key: `booking:${booking.id}`, title: "Reserva próxima", detail: booking.title, date: formatDateTime(booking.starts_at), kind: "upcoming" });
  for (const item of maintenance) if (item.status !== "completed" && item.status !== "cancelled" && daysUntil(item.scheduled_on) <= 7) alerts.push({ key: `maintenance:${item.id}`, title: "Manutenção por acompanhar", detail: item.description, date: formatDate(item.scheduled_on), kind: daysUntil(item.scheduled_on) < 0 ? "urgent" : "upcoming" });
  for (const item of criteria) if (!["complete", "not_applicable"].includes(item.status) && item.due_on && daysUntil(item.due_on) <= 14) alerts.push({ key: `criteria:${item.id}:${item.due_on}`, title: daysUntil(item.due_on) < 0 ? "Prazo de certificação vencido" : "Prazo de certificação próximo", detail: item.title, date: formatDate(item.due_on), kind: daysUntil(item.due_on) < 0 ? "urgent" : "upcoming" });
  for (const item of sponsors) if (item.status === "active" && item.ends_on && daysUntil(item.ends_on) <= 30) alerts.push({ key: `sponsor:${item.id}`, title: daysUntil(item.ends_on) < 0 ? "Acordo de patrocínio expirado" : "Acordo de patrocínio a terminar", detail: item.company_name, date: formatDate(item.ends_on), kind: daysUntil(item.ends_on) < 0 ? "urgent" : "upcoming" });
  return alerts.sort((a, b) => (a.kind === b.kind ? a.date.localeCompare(b.date) : a.kind === "urgent" ? -1 : 1));
}

function parseStandingsCsv(csv: string): Omit<Standing, "id" | "updated_at" | "source_id">[] {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) throw new Error("O ficheiro precisa de cabeçalho e pelo menos uma linha.");
  const delimiter = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows = lines.map((line) => parseCsvLine(line, delimiter));
  const headers = rows[0].map((item) => normalize(item));
  const col = (...aliases: string[]) => headers.findIndex((header) => aliases.some((alias) => header === normalize(alias)));
  const indexes = { position: col("posição", "posicao", "pos"), team_name: col("clube", "equipa", "team"), played: col("jogos", "j", "played"), wins: col("vitórias", "vitorias", "v"), draws: col("empates", "e"), losses: col("derrotas", "d"), goals_for: col("golos marcados", "gm", "gf"), goals_against: col("golos sofridos", "gs", "ga"), points: col("pontos", "pts", "points") };
  if (Object.values(indexes).some((index) => index < 0)) throw new Error("O CSV tem de incluir estas colunas: posição, clube, jogos, vitórias, empates, derrotas, golos marcados, golos sofridos e pontos.");
  const seenTeams = new Set<string>();
  const seenPositions = new Set<number>();
  return rows.slice(1).map((row, index) => {
    const rowNumber = index + 2;
    const team_name = (row[indexes.team_name] ?? "").trim();
    if (!team_name) throw new Error(`Falta o nome do clube na linha ${rowNumber}.`);
    const number = (field: keyof typeof indexes, min = 0) => {
      const raw = (row[indexes[field]] ?? "").trim();
      const parsed = Number(raw);
      const fieldLabels: Record<keyof typeof indexes, string> = { position: "posição", team_name: "clube", played: "jogos", wins: "vitórias", draws: "empates", losses: "derrotas", goals_for: "golos marcados", goals_against: "golos sofridos", points: "pontos" };
      if (!raw || !Number.isInteger(parsed) || parsed < min) throw new Error(`Valor inválido em “${fieldLabels[field]}”, linha ${rowNumber}.`);
      return parsed;
    };
    const item = { position: number("position", 1), team_name, played: number("played"), wins: number("wins"), draws: number("draws"), losses: number("losses"), goals_for: number("goals_for"), goals_against: number("goals_against"), points: number("points") };
    if (item.wins + item.draws + item.losses > item.played) throw new Error(`Os resultados não podem exceder os jogos na linha ${rowNumber}.`);
    const normalizedName = normalize(team_name);
    if (seenTeams.has(normalizedName)) throw new Error(`O clube “${team_name}” aparece mais do que uma vez.`);
    if (seenPositions.has(item.position)) throw new Error(`A posição ${item.position} aparece mais do que uma vez.`);
    seenTeams.add(normalizedName); seenPositions.add(item.position);
    return item;
  });
}
function parseCsvLine(line: string, delimiter: string) { const result: string[] = []; let value = ""; let quoted = false; for (let i=0;i<line.length;i++) { const char=line[i]; if(char==='"'&&line[i+1]==='"'&&quoted){value+='"';i++;} else if(char==='"'){quoted=!quoted;} else if(char===delimiter&&!quoted){result.push(value.trim());value="";} else value+=char; } result.push(value.trim()); return result; }
function normalize(value: string) { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[_-]+/g," "); }
function seasonOptions(teamSeasons: EvolutionTeamSeason[]) { const map = new Map<string,string>(); teamSeasons.forEach((item) => { if(item.season_id) map.set(item.season_id,item.seasons?.name??"Época"); }); return [...map].map(([id,name])=>({id,name})).sort((a,b)=>b.name.localeCompare(a.name)); }
function teamTitle(item: EvolutionTeamSeason | undefined) { return `${item?.teams?.name ?? "Equipa"} · ${item?.seasons?.name ?? "Época"}`; }
function facilityName(facilities: Facility[], id: string) { return facilities.find((item) => item.id === id)?.name ?? "Instalação"; }
function facilityTypeLabel(value: string) { return ({ pitch: "Campo", indoor: "Pavilhão", gym: "Ginásio", meeting_room: "Sala", other: "Outro" } as Record<string,string>)[value] ?? value; }
function money(value: number) { return new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(value); }
function formatDate(value: string) { return new Intl.DateTimeFormat("pt-PT", { dateStyle: "medium", timeZone: "Europe/Lisbon" }).format(new Date(`${value.slice(0,10)}T12:00:00`)); }
function formatDateTime(value: string) { return new Intl.DateTimeFormat("pt-PT", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Lisbon" }).format(new Date(value)); }
function formatClock(value: string) { return new Intl.DateTimeFormat("pt-PT", { timeStyle: "short", timeZone: "Europe/Lisbon" }).format(new Date(value)); }
function today() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function str(form: FormData, key: string) { const value = form.get(key); return typeof value === "string" ? value : ""; }
function labelExpense(value: string) { return expenseCategories.find((item) => item.value === value)?.label ?? value; }
function labelSupport(value: string) { return ({ financial: "Financeiro", equipment: "Equipamento", services: "Serviços", other: "Outro" } as Record<string,string>)[value] ?? value; }
function labelCondition(value: string) { return ({ good: "Bom estado", worn: "Gasto", damaged: "Danificado" } as Record<string,string>)[value] ?? value; }
function formatBytes(bytes: number) { return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`; }
function safeName(name: string) { return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-120) || "documento"; }
function acceptedMime(file: File) { const allowed = ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/jpeg", "image/png", "image/webp"]; return allowed.includes(file.type) ? file.type : null; }
async function changeBookingStatus(id: string, status: string, client: SupabaseClient<any>, setMessage: (value: string) => void, setReload: (update: (value: number) => number) => void) { const { error } = await client.from("facility_bookings").update({ status }).eq("id", id); if (error) setMessage(error.message); else { setMessage(status === "cancelled" ? "Reserva cancelada." : "Reserva confirmada."); setReload((value) => value + 1); } }
async function updateFacility(id: string, active: boolean, client: SupabaseClient<any>, setMessage: (value: string) => void, setReload: (update: (value: number) => number) => void) { const { error } = await client.from("club_facilities").update({ active }).eq("id", id); if (error) setMessage(error.message); else { setMessage(active ? "Instalação reativada." : "Instalação desativada."); setReload((value) => value + 1); } }
async function updateMaintenance(id: string, status: string, client: SupabaseClient<any>, setMessage: (value: string) => void, setReload: (update: (value: number) => number) => void) { const { error } = await client.from("facility_maintenance").update({ status, ...(status === "completed" ? { completed_on: today() } : {}) }).eq("id", id); if (error) setMessage(error.message); else { setMessage("Estado da manutenção atualizado."); setReload((value) => value + 1); } }
