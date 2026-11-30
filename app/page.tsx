"use client";

import { createBrowserClient } from "@supabase/ssr";
import { ChevronDown, Download, FileSpreadsheet, LockKeyhole, MapPin, Pencil, Plus, Save, Upload, UserMinus } from "lucide-react";
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import FeeCalendar from "./fee-calendar";
import { feeCalendarStart } from "./fee-calculations";
import type { FeeRule } from "./fee-calculations";

type Branch = "MANIZALES" | "ARMENIA";
type View = "payroll" | "staff" | "fees" | "supports" | "costs" | "reports" | "settings";
type Category = "LABORAL" | "HONORARIOS" | "APOYO_OTRA_SEDE";
type Profile = { display_name: string; role: "MANAGER_MANIZALES" | "MANAGER_ARMENIA" };
type ReportSigners = { manager_name: string; accountant_name: string; manager_signature?: string | null };
type PersonnelDates = { full_name: string; start_date: string | null; last_work_day: string | null; retirement_report_period: string | null };
type Worker = { id: string; full_name: string; document_number: string | null; monthly_salary: number; transport_allowance: number; category: Category; payment_mode: "MENSUAL" | "PROCEDIMIENTO" | "HORA" | "REFERENCIA"; role_title: string | null; notes: string | null; start_date: string | null; fee_calendar_rule: FeeRule | null };
type PayrollRow = { id: string; name: string; documentNumber: string | null; salary: number; transportAllowance: number; startDate: string | null; days: number; unpaid: number; sick12: number; sick3: number; sick91: number; additional: number; overtime: number; holiday: number; otherIncome: number; other: number; note: string };
type WorkerDraft = { id?: string; full_name: string; document_number: string; role_title: string; monthly_salary: string; category: Category; payment_mode: "MENSUAL" | "PROCEDIMIENTO" | "HORA" | "REFERENCIA"; notes: string; start_date: string };

const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const asNumber = (value: string) => Math.max(0, Number(value) || 0);
const defaultFeeDetail = (mode: Worker["payment_mode"]) => ({ quantity: mode === "MENSUAL" ? 1 : 0, withholding: 11, ica: 3.7, other: 0 });
const title: Record<View, string> = { payroll: "Nómina mensual", staff: "Colaboradores", fees: "Honorarios", supports: "Apoyos de otra sede", costs: "Costos del empleador", reports: "Reportes", settings: "Configuración" };

function calculate(row: PayrollRow) {
  const dailySalary = row.salary / 30;
  const sickDays = row.sick12 + row.sick3 + row.sick91;
  const worked = Math.max(0, row.days - row.unpaid - sickDays);
  const basePay = dailySalary * worked;
  const hourlyRate = row.salary / 210;
  const additionalPay = row.additional * hourlyRate;
  const overtimePay = hourlyRate * 1.25 * row.overtime;
  const holidayPay = row.holiday * hourlyRate * 2;
  const extraPay = additionalPay + overtimePay + holidayPay;
  const salaryAndExtras = basePay + extraPay + row.otherIncome;
  const minimumSickPay = 58364;
  const sickPay = row.sick12 * Math.max(dailySalary, minimumSickPay)
    + row.sick3 * Math.max(dailySalary * .6667, minimumSickPay)
    + row.sick91 * Math.max(dailySalary * .5, minimumSickPay);
  const transport = row.salary <= 3501810 ? row.transportAllowance / 30 * worked : 0;
  const contributionBase = basePay + extraPay + sickPay;
  const health = contributionBase * .04;
  const pension = contributionBase * .04;
  const earned = salaryAndExtras + sickPay + transport;
  const discounts = health + pension + row.other;
  return { basePay, hourlyRate, additionalPay, overtimePay, holidayPay, salaryAndExtras, sickPay, transport, health, pension, earned, discounts, net: earned - discounts };
}
function benefits(row: PayrollRow, period: string) {
  const [year, month] = period.split("-").map(Number); const start = row.startDate ? new Date(`${row.startDate}T12:00:00`) : new Date(year, 0, 1);
  const base = row.salary + (row.salary <= 3501810 ? row.transportAllowance : 0);
  const rangeDays = (from: Date, to: Date) => Math.max(0, Math.floor((to.getTime() - Math.max(from.getTime(), start.getTime())) / 86400000) + 1);
  if (month === 6 || month === 12) { const from = new Date(year, month === 6 ? 0 : 6, 1); const to = new Date(year, month, 0); const days = rangeDays(from, to); return { label: "Prima de servicios", days, amount: Math.round(base * days / 360) }; }
  if (month === 1) { const from = new Date(year - 1, 0, 1); const to = new Date(year - 1, 11, 31); const days = rangeDays(from, to); const severance = Math.round(base * days / 360); return { label: "Cesantías e intereses", days, amount: severance + Math.round(severance * .12 * days / 360) }; }
  return null;
}

const reportHeaders = [
  "N.º", "Nombre", "Identificación", "Días mes", "Salario base", "Valor hora extra diurna",
  "Horas extra", "Salario", "Incapacidades 1–2 días", "Incapacidades 3 o más",
  "Auxilio de transporte", "Liquidación de horas adicionales, festivas y extras", "Total ingresos",
  "Fondo de salud", "Fondo de pensión", "Otros conceptos / anticipo de nómina", "Total deducciones", "Neto a pagar",
];
const reportGroups = [
  ["Datos empleados", 4, "D9EAD3"], ["Ingresos", 3, "D9E1F2"], ["Incapacidades", 2, "EDC2BA"],
  ["Auxilio y extras", 2, "FFFF00"], ["Antes de deducciones", 1, "F4DCD7"],
  ["Deducciones", 4, "FFC000"], ["Pago", 1, "C9DAF8"],
] as const;
const reportWidths = [7, 53, 18, 15, 17, 16, 12, 14, 15, 15, 18, 18, 20, 17, 19, 14, 17, 17];
const reportMoney = new Set([4, 5, 7, 10, 11, 12, 13, 14, 15, 16, 17]);
const reportTotals = new Set([4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
const wholePesoNet = (value: number) => Math.sign(value) * Math.round(Math.abs(value));
const roundPayrollFor = (period: string) => period >= "2026-11";
const reportNumber = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const todayInBogota = () => new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "America/Bogota" }).format(new Date());
const reportDate = new Intl.DateTimeFormat("es-CO", { dateStyle: "long", timeZone: "UTC" });

function personnelNotes(workers: PersonnelDates[], period: string) {
  const formatDate = (date: string) => reportDate.format(new Date(`${date}T00:00:00Z`));
  return workers.flatMap(worker => {
    const notes: string[] = [];
    if (worker.start_date?.slice(0, 7) === period && worker.start_date) {
      notes.push(`Ingreso de personal: ${worker.full_name}, fecha de ingreso ${formatDate(worker.start_date)}.`);
    }
    if (worker.retirement_report_period === `${period}-01` && worker.last_work_day) {
      notes.push(`Retiro de personal: ${worker.full_name}, último día trabajado ${formatDate(worker.last_work_day)}.`);
    }
    return notes;
  });
}

function payrollReport(rows: PayrollRow[], branch: Branch, period: string, personnel: PersonnelDates[], names?: ReportSigners) {
  const [year, month] = period.split("-").map(Number);
  const periodLabel = month >= 1 && month <= 12
    ? new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)))
    : period;
  const headings = ["Nómina Detallada por Concepto", branch === "MANIZALES" ? "NEUMOVIDA CALDAS S.A.S." : "NEUMOVIDA · ARMENIA", `Nómina: mes de ${periodLabel}`];
  const entries = rows.map((row, index) => {
    const c = calculate(row);
    return [index + 1, row.name, row.documentNumber ?? "", row.days, row.salary, c.hourlyRate * 1.25,
      row.overtime, c.basePay + c.sickPay, row.sick12, row.sick3 + row.sick91, c.transport,
      c.additionalPay + c.overtimePay + c.holidayPay, c.earned, c.health, c.pension, row.other, c.discounts, roundPayrollFor(period) ? wholePesoNet(c.net) : c.net];
  });
  const totals = reportHeaders.map((_, index) => index === 1 ? "TOTAL" : reportTotals.has(index)
    ? entries.reduce((sum, row) => sum + Number(row[index]), 0) : "");
  const notes = rows.flatMap(row => {
    const details = [
      row.note.trim(),
      row.sick3 || row.sick91 ? `Incapacidad: ${row.sick3} día(s) del tramo 3–90 y ${row.sick91} del tramo 91–180.` : "",
      row.otherIncome ? `Otros ingresos incluidos en el total: ${money.format(row.otherIncome)}.` : "",
    ].filter(Boolean);
    return details.length ? [`${row.name}: ${details.join(" ")}`] : [];
  });
  const signers = [{ role: "Gerente", name: names?.manager_name ?? "", image: names?.manager_signature }, { role: "Contador", name: names?.accountant_name ?? "" }];
  return { headings, entries, totals, notes: [...personnelNotes(personnel, period), ...notes], signers };
}

async function prepareSignature(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 540;
    canvas.height = 216;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No se pudo preparar la firma.");
    const scale = Math.min(canvas.width / bitmap.width, canvas.height / bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    return canvas.toDataURL("image/jpeg", .94);
  } finally {
    bitmap.close();
  }
}

function PayrollReport({ report }: { report: ReturnType<typeof payrollReport> }) {
  const cells = (row: (string | number)[]) => row.map((value, index) => (
    <td key={index} className={typeof value === "number" ? "report-number" : undefined}>
      {typeof value === "number" ? reportNumber.format(value) : value}
    </td>
  ));
  return <section className="payroll-report" aria-label="Nómina detallada por concepto">
    <div className="report-title">{report.headings.map((heading, index) =>
      index === 0 ? <h2 key={heading}>{heading}</h2> : <p key={heading}>{heading}</p>
    )}</div>
    <div className="report-scroll" tabIndex={0} aria-label="Cuadro de liquidación">
      <table>
        <colgroup>{reportWidths.map((width, index) => <col key={index} style={{ width: `${width * 7}px` }} />)}</colgroup>
        <thead>
          <tr><td />{reportGroups.map(([label, span, color]) => <th key={label} colSpan={span} style={{ backgroundColor: `#${color}` }}>{label}</th>)}</tr>
          <tr>{reportHeaders.map(label => <th key={label} scope="col">{label}</th>)}</tr>
        </thead>
        <tbody>{report.entries.map(row => <tr key={row[0]}>{cells(row)}</tr>)}</tbody>
        <tfoot><tr>{cells(report.totals)}</tr></tfoot>
      </table>
    </div>
    <div className="report-notes"><h3>Notas</h3>{report.notes.length ? <ul>{report.notes.map((note, index) => <li key={index}>{note}</li>)}</ul> : <p>Sin notas registradas.</p>}</div>
    <div className="report-signatures">{report.signers.map(({ role, name, image }) => <section key={role}>
      {image && <img src={image} alt={`Firma de ${name}`} width={180} height={72} />}
      <div>{name && <><strong>{name}</strong><br /></>}{role}</div>
    </section>)}</div>
  </section>;
}

export default function Home() {
  const [view, setView] = useState<View>("payroll");
  const [editingPayroll, setEditingPayroll] = useState(false);
  const [branch, setBranch] = useState<Branch>("MANIZALES");
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [workersLoadedFor, setWorkersLoadedFor] = useState("");
  const [personnel, setPersonnel] = useState<{ branch: Branch; rows: PersonnelDates[] } | null>(null);
  const [signers, setSigners] = useState<Partial<Record<Branch, ReportSigners>>>({});
  const [retiringWorker, setRetiringWorker] = useState<Worker | null>(null);
  const [retiring, setRetiring] = useState(false);
  const [retirementError, setRetirementError] = useState("");
  const [personnelRevision, setPersonnelRevision] = useState(0);
  const [rows, setRows] = useState<PayrollRow[]>([]);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [feeDetails, setFeeDetails] = useState<Record<string, { quantity: number; withholding: number; ica: number; other: number }>>({});
  const [period, setPeriod] = useState("2026-10");
  const [periodId, setPeriodId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showWorkerForm, setShowWorkerForm] = useState(false);
  const [newWorker, setNewWorker] = useState<WorkerDraft>({ full_name: "", document_number: "", role_title: "", monthly_salary: "", category: "LABORAL", payment_mode: "MENSUAL", notes: "", start_date: "" });
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [message, setMessage] = useState(""); const [authError, setAuthError] = useState("");
  const [currentPassword, setCurrentPassword] = useState(""); const [newPassword, setNewPassword] = useState(""); const [confirmPassword, setConfirmPassword] = useState("");
  const [importing, setImporting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  const supabase = useMemo(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL; const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    return url && key ? createBrowserClient(url, key) : null;
  }, []);

  useEffect(() => {
    if (!supabase) { setReady(true); return; }
    supabase.auth.getSession().then(({ data }) => { setSessionEmail(data.session?.user.email ?? null); setUserId(data.session?.user.id ?? null); setReady(true); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => { setSessionEmail(next?.user.email ?? null); setUserId(next?.user.id ?? null); });
    return () => listener.subscription.unsubscribe();
  }, [supabase]);
  useEffect(() => { if (supabase && sessionEmail) supabase.from("profiles").select("display_name, role").single().then(({ data }) => setProfile(data as Profile | null)); }, [supabase, sessionEmail]);
  const loadWorkers = async () => {
    if (!supabase || !sessionEmail) return;
    const { data, error } = await supabase.from("employees").select("id, full_name, document_number, monthly_salary, transport_allowance, category, payment_mode, role_title, notes, start_date, fee_calendar_rule").eq("branch", branch).eq("active", true).order("full_name");
    if (error) { setMessage("Falta aplicar la actualización de clasificación de personal en la base de datos."); return; }
    const next = (data ?? []).map(item => ({ ...item, monthly_salary: Number(item.monthly_salary), transport_allowance: Number(item.transport_allowance) })) as Worker[];
    const { data: currentPeriod } = await supabase.from("payroll_periods").select("id").eq("branch", branch).eq("period", `${period}-01`).maybeSingle();
    setPeriodId(currentPeriod?.id ?? null);
    const { data: entries } = currentPeriod ? await supabase.from("payroll_entries").select("employee_id,days_in_period,unpaid_leave_days,sick_days_1_2,sick_days_3_plus,sick_days_91_180,additional_hours,daytime_overtime_hours,sunday_holiday_hours,other_income,other_deductions,notes").eq("period_id", currentPeriod.id) : { data: [] };
    const { data: honorariumEntries } = currentPeriod ? await supabase.from("honorarium_entries").select("employee_id,quantity,withholding_rate,ica_rate,other_withholdings").eq("period_id", currentPeriod.id) : { data: [] };
    const byWorker = new Map((entries ?? []).map(entry => [entry.employee_id, entry]));
    const detailMap = Object.fromEntries((honorariumEntries ?? []).map(item => [item.employee_id, { quantity: Number(item.quantity), withholding: Number(item.withholding_rate ?? 11), ica: Number(item.ica_rate ?? 3.7), other: Number(item.other_withholdings) }]));
    setWorkersLoadedFor(branch + period); setFeeDetails(detailMap); setWorkers(next); setRows(next.filter(item => item.category === "LABORAL").map(item => { const entry = byWorker.get(item.id); return { id: item.id, name: item.full_name, documentNumber: item.document_number, salary: item.monthly_salary, transportAllowance: item.transport_allowance, startDate: item.start_date, days: Number(entry?.days_in_period ?? 30), unpaid: Number(entry?.unpaid_leave_days ?? 0), sick12: Number(entry?.sick_days_1_2 ?? 0), sick3: Number(entry?.sick_days_3_plus ?? 0), sick91: Number(entry?.sick_days_91_180 ?? 0), additional: Number(entry?.additional_hours ?? 0), overtime: Number(entry?.daytime_overtime_hours ?? 0), holiday: Number(entry?.sunday_holiday_hours ?? 0), otherIncome: Number(entry?.other_income ?? 0), other: Number(entry?.other_deductions ?? 0), note: entry?.notes ?? "" }; }));
  };
  useEffect(() => { void loadWorkers(); }, [sessionEmail, branch, period]);
  useEffect(() => {
    if (!supabase || !sessionEmail) return;
    let current = true;
    const loadReportDetails = async () => {
      const [movements, names] = await Promise.all([
        supabase.from("employees").select("full_name,start_date,last_work_day,retirement_report_period").eq("branch", branch).eq("category", "LABORAL").order("full_name"),
        supabase.from("payroll_report_signers").select("manager_name,accountant_name,manager_signature").eq("branch", branch).maybeSingle(),
      ]);
      if (!current) return;
      if (movements.error || names.error) {
        setMessage("No se pudieron consultar los movimientos de personal o los firmantes.");
        return;
      }
      setPersonnel({ branch, rows: movements.data ?? [] });
      setSigners(previous => ({ ...previous, [branch]: names.data ?? { manager_name: "", accountant_name: "" } }));
    };
    void loadReportDetails();
    return () => { current = false; };
  }, [supabase, sessionEmail, branch, personnelRevision]);

  const signIn = async (event: FormEvent) => { event.preventDefault(); setAuthError(""); if (!supabase) return; const { error } = await supabase.auth.signInWithPassword({ email, password }); if (error) setAuthError("Correo o contraseña no válidos."); };
  const signOut = async () => { await supabase?.auth.signOut(); setWorkers([]); setRows([]); setPersonnel(null); setSigners({}); setProfile(null); setUserId(null); };
  const importExcel = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !supabase || profile?.role !== "MANAGER_MANIZALES") return;
    setImporting(true); setMessage("");
    try {
      const XLSX = await import("xlsx");
      const book = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const isPayrollReport = Object.values(book.Sheets).some(sheet =>
        XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 }).slice(0, 5).some(row =>
          row.some(cell => typeof cell === "string" && /^n[oó]mina detallada por concepto$/i.test(cell.trim()))
        )
      );
      if (isPayrollReport) throw new Error("Este archivo es una liquidación de nómina. Registra sus días y horas en el período correspondiente.");
      const data = (name: string) => {
        const sheet = book.Sheets[name];
        return sheet ? XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" }) : [];
      };
      const numeric = (value: unknown) => Number(String(value).replace(/[^0-9,-]/g, "").replace(",", ".")) || 0;
      const text = (value: unknown) => String(value ?? "").trim();
      const rows: Array<Record<string, unknown>> = [];
      data("NOMINA LABORAL").slice(5).forEach(row => {
        const name = text(row[0]); const salary = numeric(row[1]);
        if (name && salary) rows.push({ branch: "MANIZALES", full_name: name, monthly_salary: salary, transport_allowance: salary <= 3501810 ? 249095 : 0, category: "LABORAL", payment_mode: "MENSUAL", active: true });
      });
      data("HONORARIOS MEDICOS").slice(5).forEach(row => {
        const name = text(row[0]); const label = text(row[1]).toUpperCase(); const rate = numeric(row[2]);
        if (name && rate) rows.push({ branch: "MANIZALES", full_name: name, monthly_salary: rate, transport_allowance: 0, category: "HONORARIOS", payment_mode: label.includes("PROCED") ? "PROCEDIMIENTO" : label.includes("HORA") ? "HORA" : "MENSUAL", role_title: text(row[3]) || null, active: true });
      });
      data("APOYOS OTRA SEDE").slice(5).forEach(row => {
        const name = text(row[0]);
        if (name) rows.push({ branch: "MANIZALES", full_name: name, monthly_salary: numeric(row[1]), transport_allowance: 0, category: "APOYO_OTRA_SEDE", payment_mode: "REFERENCIA", role_title: text(row[2]) || null, notes: text(row[3]) || "Apoyo de otra sede; no genera pago automático", active: true });
      });
      // Flexible import for a simple Excel with columns such as Colaborador, Vinculación and Salario.
      if (!rows.length) Object.entries(book.Sheets).forEach(([sheetName, sheet]) => {
        const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
        const normalized = (value: unknown) => text(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
        const headerRow = grid.findIndex(row => row.some(cell => ["colaborador", "nombre", "prestador", "profesional"].some(word => normalized(cell).includes(word))));
        if (headerRow < 0) return;
        const headers = grid[headerRow].map(normalized);
        const nameIndex = headers.findIndex(cell => ["colaborador", "nombre", "prestador", "profesional"].some(word => cell.includes(word)));
        const relationIndex = headers.findIndex(cell => cell.includes("vincul") || cell.includes("tipo") || cell.includes("categoria"));
        const salaryIndex = headers.findIndex(cell => cell.includes("salario") || cell.includes("valor") || cell.includes("tarifa") || cell.includes("pago"));
        grid.slice(headerRow + 1).forEach(line => {
          const name = text(line[nameIndex]); const relation = normalized(relationIndex >= 0 ? line[relationIndex] : sheetName); const salary = numeric(line[salaryIndex]);
          if (!name || normalized(name).includes("total") || (!salary && !relation.includes("confirm"))) return;
          const category: Category = relation.includes("nomina") || relation.includes("laboral") ? "LABORAL" : relation.includes("servic") || relation.includes("honorar") || relation.includes("medic") ? "HONORARIOS" : "APOYO_OTRA_SEDE";
          const role = category === "HONORARIOS" && /dr\.?|medic|neumo/i.test(name) ? "Prestador médico" : null;
          rows.push({ branch: "MANIZALES", full_name: name, monthly_salary: salary, transport_allowance: category === "LABORAL" && salary <= 3501810 ? 249095 : 0, category, payment_mode: category === "APOYO_OTRA_SEDE" ? "REFERENCIA" : "MENSUAL", role_title: role, notes: category === "APOYO_OTRA_SEDE" ? "Valor o vínculo por confirmar; no genera pago automático" : null, active: true });
        });
      });
      // Last-resort import: accepts files whose headers were altered, moved or omitted.
      if (!rows.length) Object.entries(book.Sheets).forEach(([sheetName, sheet]) => {
        const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
        const normalized = (value: unknown) => text(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
        grid.forEach(line => {
          const cells = line.map(text); const name = cells.find(cell => /[a-záéíóúñ]/i.test(cell) && !/(colaborador|nombre|vincul|salario|valor|total)/i.test(cell)) ?? "";
          const relation = cells.map(normalized).find(cell => cell.includes("nomina") || cell.includes("laboral") || cell.includes("servic") || cell.includes("honorar") || cell.includes("confirm")) ?? normalized(sheetName);
          const salary = cells.map(numeric).find(value => value >= 10000) ?? 0;
          if (!name || !salary) return;
          const category: Category = relation.includes("nomina") || relation.includes("laboral") ? "LABORAL" : relation.includes("servic") || relation.includes("honorar") ? "HONORARIOS" : "APOYO_OTRA_SEDE";
          rows.push({ branch: "MANIZALES", full_name: name, monthly_salary: salary, transport_allowance: category === "LABORAL" && salary <= 3501810 ? 249095 : 0, category, payment_mode: category === "APOYO_OTRA_SEDE" ? "REFERENCIA" : "MENSUAL", role_title: category === "HONORARIOS" ? "Prestador" : null, notes: category === "APOYO_OTRA_SEDE" ? "Valor o vínculo por confirmar; no genera pago automático" : null, active: true });
        });
      });
      if (!rows.length) throw new Error("No encontré las hojas esperadas ni registros válidos en el archivo.");
      const uniqueRows = Array.from(new Map(rows.map(row => [`${row.branch}-${row.full_name}`, row])).values());
      const { error } = await supabase.from("employees").upsert(uniqueRows, { onConflict: "branch,full_name" });
      if (error) throw error;
      await loadWorkers();
      setMessage(`Excel importado: ${uniqueRows.length} personas clasificadas en Manizales.`);
    } catch (error) { setMessage(error instanceof Error ? `No se pudo importar: ${error.message}` : "No se pudo importar el archivo."); }
    finally { setImporting(false); }
  };
  const updateRow = (id: string, key: keyof PayrollRow, raw: string) => setRows(current => current.map(row => row.id === id ? { ...row, [key]: key === "name" || key === "note" ? raw : asNumber(raw) } : row));
  const addCollaborator = () => { setNewWorker({ full_name: "", document_number: "", role_title: "", monthly_salary: "", category: "LABORAL", payment_mode: "MENSUAL", notes: "", start_date: "" }); setShowWorkerForm(true); };
  const editWorker = (worker: Worker) => { setNewWorker({ id: worker.id, full_name: worker.full_name, document_number: worker.document_number ?? "", role_title: worker.role_title ?? "", monthly_salary: String(worker.monthly_salary), category: worker.category, payment_mode: worker.payment_mode, notes: worker.notes ?? "", start_date: worker.start_date ?? "" }); setShowWorkerForm(true); };
  const saveNewWorker = async (event: FormEvent) => {
    event.preventDefault(); const name = newWorker.full_name.trim(); const salary = asNumber(newWorker.monthly_salary);
    if (!name || !salary) { setMessage("Indica nombre y valor mensual válidos."); return; }
    if (!supabase) return;
    const record = { branch, full_name: name, document_number: newWorker.document_number.trim() || null, monthly_salary: salary, transport_allowance: newWorker.category === "LABORAL" && salary <= 3501810 ? 249095 : 0, category: newWorker.category, payment_mode: newWorker.category === "APOYO_OTRA_SEDE" ? "REFERENCIA" : newWorker.payment_mode, role_title: newWorker.role_title.trim() || null, notes: newWorker.notes.trim() || null, start_date: newWorker.start_date || null, active: true };
    const { error } = newWorker.id ? await supabase.from("employees").update(record).eq("id", newWorker.id) : await supabase.from("employees").upsert(record, { onConflict: "branch,full_name" });
    if (!error) {
      setShowWorkerForm(false);
      setPersonnelRevision(revision => revision + 1);
    }
    setMessage(error ? "No fue posible agregar el registro." : "Registro agregado para las próximas nóminas."); await loadWorkers();
  };
  const saveRetirement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || !retiringWorker || retiring) return;
    const fields = new FormData(event.currentTarget);
    const lastWorkDay = String(fields.get("lastWorkDay") ?? "");
    const reportPeriod = String(fields.get("reportPeriod") ?? "");
    const reason = String(fields.get("reason") ?? "").trim();
    if (!reason || !lastWorkDay || !reportPeriod || reportPeriod < lastWorkDay.slice(0, 7) || lastWorkDay > todayInBogota()) {
      setRetirementError("Indica el motivo, un último día trabajado válido y un período de reporte igual o posterior.");
      return;
    }
    setRetiring(true);
    const { error } = await supabase.from("employees").update({
      active: false, inactive_reason: reason, inactive_at: new Date().toISOString(),
      last_work_day: lastWorkDay, retirement_report_period: `${reportPeriod}-01`,
    }).eq("id", retiringWorker.id).eq("branch", branch);
    setRetiring(false);
    if (error) { setRetirementError("No fue posible registrar el retiro."); return; }
    setPersonnelRevision(revision => revision + 1);
    setRetiringWorker(null);
    setMessage(`Retiro registrado para el informe de ${reportPeriod}. El historial se conserva.`);
    await loadWorkers();
  };
  const saveSigners = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const names = { manager_name: String(fields.get("manager") ?? "").trim(), accountant_name: String(fields.get("accountant") ?? "").trim() };
    if (!names.manager_name || !names.accountant_name) return;
    const current = signers[branch];
    const file = fields.get("managerSignature");
    let image = current?.manager_name === names.manager_name ? current.manager_signature ?? null : null;
    if (file instanceof File && file.size) {
      try {
        if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error();
        image = await prepareSignature(file);
      } catch {
        setMessage("Selecciona una imagen JPG o PNG válida de hasta 5 MB.");
        return;
      }
    }
    const { data, error } = await supabase.from("payroll_report_signers")
      .upsert({ branch, ...names, manager_signature: image }, { onConflict: "branch" })
      .select("manager_name,accountant_name,manager_signature").single();
    if (!error) {
      setSigners(previous => ({ ...previous, [branch]: data }));
      const input = form.querySelector<HTMLInputElement>('input[name="managerSignature"]');
      if (input) input.value = "";
    }
    setMessage(error ? "No fue posible guardar los firmantes." : "Firmantes guardados para la sede.");
  };
  const savePeriod = async () => {
    if (!supabase || !userId) return; setSaving(true); setMessage("");
    let id = periodId;
    if (!id) { const { data, error } = await supabase.from("payroll_periods").upsert({ branch, period: `${period}-01`, created_by: userId }, { onConflict: "branch,period" }).select("id").single(); if (error) { setSaving(false); setMessage("No fue posible crear el período. Revisa la actualización de base de datos."); return; } id = data.id; setPeriodId(id); }
    const { error } = await supabase.from("payroll_entries").upsert(rows.map(row => ({ period_id: id, employee_id: row.id, days_in_period: row.days, unpaid_leave_days: row.unpaid, sick_days_1_2: row.sick12, sick_days_3_plus: row.sick3, sick_days_91_180: row.sick91, additional_hours: row.additional, daytime_overtime_hours: row.overtime, sunday_holiday_hours: row.holiday, other_income: row.otherIncome, other_deductions: row.other, notes: row.note })), { onConflict: "period_id,employee_id" });
    if (!error) await supabase.from("honorarium_entries").upsert(fees.map(row => { const detail = feeDetails[row.id] ?? defaultFeeDetail(row.payment_mode); return { period_id: id, employee_id: row.id, quantity: detail.quantity, withholding_rate: detail.withholding, ica_rate: detail.ica, other_withholdings: detail.other }; }), { onConflict: "period_id,employee_id" });
    setSaving(false); setMessage(error ? "No se pudieron guardar las novedades." : `Novedades y notas guardadas para ${period}.`);
  };
  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || !sessionEmail) return;
    if (newPassword.length < 8) { setMessage("La nueva contraseña debe tener al menos 8 caracteres."); return; }
    if (newPassword !== confirmPassword) { setMessage("La confirmación de la nueva contraseña no coincide."); return; }
    const { error: verifyError } = await supabase.auth.signInWithPassword({ email: sessionEmail, password: currentPassword });
    if (verifyError) { setMessage("La contraseña actual no es correcta."); return; }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) { setMessage("No fue posible actualizar la contraseña."); return; }
    setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); setMessage("Contraseña actualizada correctamente.");
  };
  const exampleMarker = "REGISTRO_DE_EJEMPLO_ARMENIA";
  const createArmeniaExample = async () => {
    if (!supabase) return; setDemoLoading(true); setMessage("");
    const examplePeople = [
      { full_name: "EJEMPLO · Laura Gómez", role_title: "Auxiliar administrativa (ejemplo)", monthly_salary: 1900000, transport_allowance: 249095, category: "LABORAL", payment_mode: "MENSUAL", start_date: "2026-01-15" },
      { full_name: "EJEMPLO · Carlos Díaz", role_title: "Coordinador de sede (ejemplo)", monthly_salary: 3200000, transport_allowance: 249095, category: "LABORAL", payment_mode: "MENSUAL", start_date: "2025-08-01" },
      { full_name: "EJEMPLO · Dra. Ana Torres", role_title: "Médica especialista (ejemplo)", monthly_salary: 300000, transport_allowance: 0, category: "HONORARIOS", payment_mode: "PROCEDIMIENTO", start_date: null },
      { full_name: "EJEMPLO · Dr. Felipe Ríos", role_title: "Médico por horas (ejemplo)", monthly_salary: 180000, transport_allowance: 0, category: "HONORARIOS", payment_mode: "HORA", start_date: null },
    ];
    const { error } = await supabase.from("employees").upsert(examplePeople.map(person => ({ ...person, branch: "ARMENIA", notes: exampleMarker, active: true })), { onConflict: "branch,full_name" });
    setDemoLoading(false); setMessage(error ? "No fue posible crear la nómina de ejemplo." : "Nómina de ejemplo Armenia creada: 2 colaboradores y 2 médicos ficticios."); await loadWorkers();
  };
  const removeArmeniaExample = async () => {
    if (!supabase || !window.confirm("¿Eliminar los cuatro registros ficticios de Armenia?")) return;
    setDemoLoading(true); const { error } = await supabase.from("employees").delete().eq("branch", "ARMENIA").eq("notes", exampleMarker);
    setDemoLoading(false); setMessage(error ? "No se pudo eliminar el ejemplo. Si ya guardaste un período con estos registros, retíralos desde Colaboradores." : "Nómina de ejemplo eliminada."); await loadWorkers();
  };
  const labor = rows; const fees = workers.filter(item => item.category === "HONORARIOS" && (period >= feeCalendarStart || item.fee_calendar_rule !== "cardenas")); const supports = workers.filter(item => item.category === "APOYO_OTRA_SEDE");
  const payrollTotal = labor.reduce((sum, row) => {
    const net = calculate(row).net;
    return sum + (roundPayrollFor(period) ? wholePesoNet(net) : net);
  }, 0);
  const feeTotal = fees.reduce((sum, item) => { const detail = feeDetails[item.id] ?? { ...defaultFeeDetail(item.payment_mode), quantity: quantities[item.id] ?? defaultFeeDetail(item.payment_mode).quantity }; const gross = item.monthly_salary * detail.quantity; return sum + gross - gross * detail.withholding / 100 - gross * detail.ica / 1000 - detail.other; }, 0);
  const employerCost = labor.reduce((sum, row) => { const c = calculate(row); const base = c.salaryAndExtras + c.sickPay; return sum + base + c.transport + base * .12 + base * .00522 + base * .04 + (base + c.transport) * .1766666667 + base * .0416666667; }, 0);
  const permittedBranches: Branch[] = profile?.role === "MANAGER_ARMENIA" ? ["ARMENIA"] : ["MANIZALES", "ARMENIA"];
  const report = payrollReport(labor, branch, period, personnel?.branch === branch ? personnel.rows : [], signers[branch]);
  const exportWorkbook = async () => {
    setMessage("");
    try {
      const ExcelJS = await import("exceljs");
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet("Hoja1", { views: [{ showGridLines: false, state: "frozen", xSplit: 2, ySplit: 5 }] });
      sheet.columns = reportWidths.map(width => ({ width }));
      const fill = (color: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: `FF${color}` } });
      const blue = "DCE6F1";
      const center = { horizontal: "center" as const, vertical: "middle" as const, wrapText: true };
      const boxed = { style: "thin" as const, color: { argb: "FFAAAAAA" } };
      report.headings.forEach((heading, index) => {
        const n = index + 1;
        sheet.mergeCells(`B${n}:O${n}`);
        const cell = sheet.getCell(`B${n}`);
        cell.value = heading;
        cell.fill = fill(blue);
        cell.font = { name: "Calibri", bold: true, size: [30, 26, 20][index] };
        cell.alignment = center;
        sheet.getRow(n).height = [39, 34, 26][index];
      });
      let column = 2;
      for (const [label, span, color] of reportGroups) {
        if (span > 1) sheet.mergeCells(4, column, 4, column + span - 1);
        const cell = sheet.getCell(4, column);
        cell.value = label;
        cell.fill = fill(color);
        cell.font = { name: "Calibri", bold: true, size: 16 };
        cell.alignment = center;
        column += span;
      }
      sheet.getRow(4).height = 41;
      sheet.getRow(5).values = reportHeaders;
      sheet.getRow(5).height = 79;
      for (const row of report.entries) sheet.addRow(row);
      const totalIndex = Math.max(16, 6 + report.entries.length + 1);
      sheet.getRow(totalIndex).values = report.totals;
      for (let n = 5; n <= totalIndex; n += 1) {
        const row = sheet.getRow(n);
        if (n > 5) row.height = 19;
        for (let j = 1; j <= reportHeaders.length; j += 1) {
          const cell = row.getCell(j);
          cell.font = { name: "Calibri", size: n === 5 ? 16 : 12, bold: n === 5 || n === totalIndex || j === 18 };
          cell.border = { top: boxed, bottom: boxed, left: boxed, right: boxed };
          if (n === 5 || n === totalIndex) cell.fill = fill(blue);
          if (n === 5) cell.alignment = center;
          else if (j === 18 && roundPayrollFor(period)) cell.numFmt = '#,##0;[Red]-#,##0';
          else if (reportMoney.has(j - 1)) cell.numFmt = '#,##0.00;[Red]-#,##0.00';
        }
      }
      report.entries.forEach((row, index) => {
        const n = index + 6;
        sheet.getCell(`F${n}`).value = { formula: `E${n}/210*1.25`, result: Number(row[5]) };
        sheet.getCell(`Q${n}`).value = { formula: `SUM(N${n}:P${n})`, result: Number(row[16]) };
        sheet.getCell(`R${n}`).value = { formula: roundPayrollFor(period) ? `ROUND(M${n}-Q${n},0)` : `M${n}-Q${n}`, result: Number(row[17]) };
      });
      for (const index of reportTotals) {
        const cell = sheet.getCell(totalIndex, index + 1);
        const letter = String.fromCharCode(65 + index);
        cell.value = { formula: `SUM(${letter}6:${letter}${totalIndex - 1})`, result: Number(report.totals[index]) };
      }
      const noteIndex = totalIndex + 3;
      sheet.mergeCells(`B${noteIndex}:O${noteIndex + 3}`);
      const notes = sheet.getCell(`B${noteIndex}`);
      notes.value = ["NOTAS", ...report.notes].join("\n");
      notes.fill = fill(blue);
      notes.alignment = { vertical: "top", wrapText: true };
      notes.font = { name: "Calibri", size: 12 };
      for (let n = noteIndex; n <= noteIndex + 3; n += 1) {
        sheet.getRow(n).height = Math.max(18, Math.ceil((2 + report.notes.reduce((lines, note) => lines + Math.ceil(note.length / 150), 0)) * 16 / 4));
      }
      const signature = noteIndex + 11;
      for (const [index, { role, name, image }] of report.signers.entries()) {
        const [first, last] = index === 0 ? ["B", "F"] : ["H", "L"];
        sheet.mergeCells(`${first}${signature}:${last}${signature}`);
        sheet.mergeCells(`${first}${signature + 1}:${last}${signature + 1}`);
        const signatureCell = sheet.getCell(`${first}${signature}`);
        signatureCell.value = name;
        signatureCell.alignment = center;
        signatureCell.font = { name: "Calibri", bold: true, size: 14 };
        signatureCell.border = { bottom: boxed };
        if (image) {
          const imageId = workbook.addImage({ base64: image, extension: "jpeg" });
          sheet.addImage(imageId, { tl: { col: 2, row: signature - 5 }, ext: { width: 180, height: 72 } });
        }
        const label = sheet.getCell(`${first}${signature + 1}`);
        label.value = role;
        label.alignment = center;
        label.font = { name: "Calibri", bold: true, size: 14 };
      }
      sheet.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printArea: `A1:R${signature + 1}` };
      const url = URL.createObjectURL(new Blob([await workbook.xlsx.writeBuffer() as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `NOMINA-${branch}-${period}.xlsx`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setMessage("No se pudo generar el archivo Excel. Intenta descargarlo de nuevo.");
    }
  };

  if (!ready) return <main className="login-page"><p>Iniciando Neumovida Nómina…</p></main>;
  if (!sessionEmail) return <main className="login-page"><form className="login-card" onSubmit={signIn}><img className="login-logo" src="/neumovida-logo.png" alt="Neumovida" /><h1>Ingresar</h1><p>Usa el correo y la contraseña asignados por Neumovida.</p><label>Correo electrónico<input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label><label>Contraseña<input type="password" value={password} onChange={e => setPassword(e.target.value)} required /></label>{authError && <p className="error">{authError}</p>}<button className="primary" type="submit"><LockKeyhole size={17} /> Ingresar</button></form></main>;
  const nav: [View, string][] = [["payroll","Nómina mensual"],["staff","Colaboradores"],["fees","Honorarios"],["supports","Apoyos otra sede"],["costs","Costos del empleador"],["reports","Reportes"],["settings","Configuración"]];
  return <main><aside><div className="brand"><img className="brand-logo" src="/neumovida-logo.png" alt="Neumovida" /></div><nav>{nav.map(([key,label]) => <button key={key} className={view === key ? "active" : ""} onClick={() => setView(key)}>{label}</button>)}</nav><div className="security"><LockKeyhole size={17} /> Acceso por sede y auditoría</div></aside><section className="content"><header><div><p className="eyebrow">CONTROL INTERNO · {period}</p><h1>{title[view]}</h1><p className="sub">{view === "payroll" ? "Liquida y revisa novedades antes de cerrar el período." : "Información separada por tipo de vínculo y sede."}</p></div><div className="user"><span>GM</span><div><b>{profile?.display_name ?? sessionEmail}</b><small>{profile?.role === "MANAGER_MANIZALES" ? "Acceso Manizales y Armenia" : "Acceso Armenia"}</small></div><button onClick={signOut}>Salir</button></div></header><div className="toolbar"><label><MapPin size={17} /> Sede <select value={branch} onChange={e => setBranch(e.target.value as Branch)}>{permittedBranches.map(item => <option key={item}>{item}</option>)}</select></label><label>Período <input className="period-input" type="month" value={period} onChange={e => setPeriod(e.target.value)} /></label><span className="notice">{workers.length ? `${workers.length} personas clasificadas en ${branch}` : "Aún no hay personal cargado en esta sede"}</span>{branch === "ARMENIA" && <><button onClick={createArmeniaExample} disabled={demoLoading}>Cargar ejemplo Armenia</button><button className="danger" onClick={removeArmeniaExample} disabled={demoLoading}>Borrar ejemplo</button></>}{profile?.role === "MANAGER_MANIZALES" && <><input ref={importInput} className="file-input" type="file" accept=".xlsx,.xls,.csv" onChange={importExcel} /><button onClick={() => importInput.current?.click()} disabled={importing}><Upload size={17} /> {importing ? "Importando…" : "Importar Excel"}</button></>}{view === "payroll" && <><button onClick={exportWorkbook}><Download size={17} /> Descargar Excel</button><button className="primary" onClick={savePeriod} disabled={saving}><Save size={17} /> {saving ? "Guardando…" : "Guardar período"}</button></>}</div>{message && <p className="status">{message}</p>}
  {view === "payroll" && <><div className="summary"><article><small>Colaboradores</small><b>{labor.length}</b></article><article><small>Neto estimado</small><b>{money.format(payrollTotal)}</b></article><article><small>Estado del período</small><b className="draft">Borrador</b></article><article><small>Revisión requerida</small><b>Contable</b></article></div><div className="report-actions"><button type="button" onClick={() => setEditingPayroll(value => !value)}>{editingPayroll ? "Ver formato Excel" : "Editar novedades"}</button></div>{editingPayroll ? <PayrollTable rows={labor} total={payrollTotal} roundNet={roundPayrollFor(period)} onUpdate={updateRow} onAdd={addCollaborator} /> : <PayrollReport report={report} />}{[1,6,12].includes(Number(period.slice(5))) && <BenefitsPanel rows={labor} period={period} />}</>}
  {view === "staff" && <Directory rows={workers} empty="No hay personas registradas en esta sede." onAdd={addCollaborator} onEdit={editWorker} onRemove={worker => { setRetirementError(""); setRetiringWorker(worker); }} />}
  {view === "fees" && <>
    {period >= feeCalendarStart && supabase && workersLoadedFor === branch + period && <FeeCalendar key={branch} professionals={fees} period={period} client={supabase} legacyDetails={feeDetails} />}
    <details open={period < feeCalendarStart} className="module-panel"><summary>Honorarios · registro mensual manual</summary>
      <p>Registro histórico y liquidaciones manuales. Los importes de este registro no se suman al calendario.</p>
      <FeesTable rows={fees} details={feeDetails} total={feeTotal} onChange={(id, key, value) => setFeeDetails(current => ({ ...current, [id]: { ...(current[id] ?? defaultFeeDetail(fees.find(item => item.id === id)?.payment_mode ?? "MENSUAL")), [key]: asNumber(value) } }))} />
    </details>
  </>}
  {view === "supports" && <SupportsTable rows={supports} />}
  {view === "costs" && <CostsTable rows={labor} total={employerCost} />}
  {view === "reports" && <><div className="report-actions"><button className="primary" onClick={exportWorkbook}><Download size={17} /> Descargar Excel de nómina</button></div><PayrollReport report={report} /></>}
  {view === "settings" && <section className="module-panel"><h2>Parámetros de control</h2><div className="settings-grid"><span>Divisor mensual de horas <b>168</b></span><span>Salud trabajador <b>4%</b></span><span>Pensión trabajador <b>4%</b></span><span>Pensión empleador <b>12%</b></span><span>ARL referencial <b>0,522%</b></span><span>Caja compensación <b>4%</b></span><span>Hora extra diurna <b>125%</b></span></div><p>Se conserva el criterio de la plantilla histórica para las horas: salario ÷ 168. Los parámetros deben ser validados por contabilidad antes de cada período.</p>{signers[branch] && <form key={branch} className="password-form" onSubmit={saveSigners}><h2>Firmantes del informe</h2>
    <label>Nombre de la gerencia<input name="manager" defaultValue={signers[branch]?.manager_name} required /></label>
    <label>Nombre del contador<input name="accountant" defaultValue={signers[branch]?.accountant_name} required /></label>
    <label>Firma de Gerencia<input type="file" name="managerSignature" accept="image/jpeg,image/png" /></label>
    {signers[branch]?.manager_signature && <img src={signers[branch]?.manager_signature ?? undefined} alt="Firma de Gerencia guardada" width={180} height={72} />}
    <button className="primary" type="submit"><Save size={16} /> Guardar firmantes</button>
  </form>}<form className="password-form" onSubmit={changePassword}><h2>Seguridad de mi cuenta</h2><p>Cambia solo la contraseña de la cuenta con la que iniciaste sesión.</p><label>Contraseña actual<input type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} required /></label><label>Nueva contraseña<input type="password" minLength={8} value={newPassword} onChange={e => setNewPassword(e.target.value)} required /></label><label>Confirmar nueva contraseña<input type="password" minLength={8} value={confirmPassword} onChange={e => setNewPassword(e.target.value)} required /></label><button className="primary" type="submit"><Save size={16} /> Cambiar contraseña</button></form></section>}
  {retiringWorker && <div className="modal-backdrop"><form className="worker-form" onSubmit={saveRetirement}>
    <h2>Registrar retiro</h2><p>{retiringWorker.full_name}</p>
    <label>Último día trabajado<input type="date" name="lastWorkDay" min={retiringWorker.start_date ?? undefined} max={todayInBogota()} required /></label>
    <label>Período en que se reporta el retiro<input type="month" name="reportPeriod" defaultValue={period} required /></label>
    <label>Motivo del retiro<input name="reason" required /></label>
    {retirementError && <p role="alert">{retirementError}</p>}
    <div className="module-heading"><button type="button" disabled={retiring} onClick={() => setRetiringWorker(null)}>Cancelar</button><button type="submit" className="primary" disabled={retiring}>Registrar retiro</button></div>
  </form></div>}
  {showWorkerForm && <WorkerForm draft={newWorker} onChange={setNewWorker} onCancel={() => setShowWorkerForm(false)} onSubmit={saveNewWorker} />}
  <p className="legal">Herramienta de control interno. Antes del pago, valide retenciones, PILA e incapacidades especiales.</p></section></main>;
}

function PayrollTable({ rows, total, roundNet, onUpdate, onAdd }: { rows: PayrollRow[]; total: number; roundNet: boolean; onUpdate: (id: string, key: keyof PayrollRow, value: string) => void; onAdd: () => void }) { const fields: [keyof PayrollRow, string][] = [['days','Días'],['unpaid','Permisos'],['sick12','Incap. 1–2'],['sick3','Incap. 3–90'],['sick91','Incap. 91–180'],['additional','H. adicional'],['overtime','H. extra'],['holiday','H. dominical'],['otherIncome','Otros ingresos'],['other','Otros desc.']]; return <div className="sheet"><div className="sheet-title"><FileSpreadsheet size={19} /> Diligenciamiento de nómina <span>Registra las novedades del período; los valores se calculan automáticamente.</span><button className="add" onClick={onAdd}><Plus size={15} /> Colaborador</button></div><div className="payroll-grid"><div className="payroll-grid-head"><span>Colaborador</span>{fields.map(([, label]) => <span key={label}>{label}</span>)}<span>Total<br />devengado</span><span>Total<br />descuentos</span><span>Neto a pagar</span><span>Notas</span></div>{rows.map(row => { const c = calculate(row); return <div className="payroll-grid-group" key={row.id}><div className="payroll-grid-row"><div className="grid-person"><b>{row.name}</b><small>{row.documentNumber ? `CC ${row.documentNumber}` : "Documento sin registrar"}</small><small>{money.format(row.salary)}</small></div>{fields.map(([key]) => <div className="grid-input" key={String(key)}><input type="number" min="0" value={row[key] as number} onChange={event => onUpdate(row.id,key,event.target.value)} /></div>)}<div className="grid-total earned"><b>{money.format(c.earned)}</b></div><div className="grid-total discount"><b>-{money.format(c.discounts)}</b></div><div className="grid-total net"><b>{money.format(roundNet ? wholePesoNet(c.net) : c.net)}</b></div><div className="grid-note"><input value={row.note} placeholder="Sin novedades" onChange={event => onUpdate(row.id,"note",event.target.value)} /></div></div></div>; })}</div><div className="payroll-grid-footer"><span>{rows.length} colaboradores</span><span>Total devengado y descuentos incluidos</span><b>TOTAL NETO: {money.format(total)}</b></div></div>; }
function BenefitsPanel({ rows, period }: { rows: PayrollRow[]; period: string }) { const items = rows.map(row => ({ name: row.name, ...benefits(row, period) })).filter((item): item is { name: string; label: string; days: number; amount: number } => Boolean(item.label)); const total = items.reduce((sum, item) => sum + item.amount, 0); return <section className="benefits-panel"><h2>{items[0]?.label ?? "Prestaciones"}</h2><p>Estimación según fecha de ingreso. Debe validarse con contabilidad antes de pagar.</p>{items.map(item => <div key={item.name}><span>{item.name} · {item.days} días causados</span><b>{money.format(item.amount)}</b></div>)}<div className="benefits-total"><b>Total estimado</b><b>{money.format(total)}</b></div></section>; }
function Directory({ rows, empty, onAdd, onEdit, onRemove }: { rows: Worker[]; empty: string; onAdd: () => void; onEdit: (worker: Worker) => void; onRemove: (worker: Worker) => void }) { const [expanded, setExpanded] = useState<string | null>(null); return <section className="module-panel"><div className="module-heading"><div><h2>Colaboradores</h2><p>Consulta y actualiza el registro de cada persona desde fichas desplegables.</p></div><button className="primary" onClick={onAdd}><Plus size={17} /> Agregar persona</button></div>{rows.length ? <div className="directory-cards">{rows.map(row => { const open = expanded === row.id; const vínculo = row.category === "LABORAL" ? "Contrato de nómina" : row.category === "HONORARIOS" ? "Prestación de servicios" : "Apoyo de otra sede"; return <article className={`employee-card ${open ? "open" : ""}`} key={row.id}><button className="employee-card-head" onClick={() => setExpanded(open ? null : row.id)}><span className="employee-initials">{row.full_name.split(" ").slice(0, 2).map(word => word[0]).join("")}</span><span className="employee-main"><b>{row.full_name}</b><small>{row.document_number ? `CC ${row.document_number}` : "Documento sin registrar"}</small></span><span className="employee-role"><b>{row.role_title ?? "Cargo sin registrar"}</b><small>{vínculo}</small></span><span className="employee-status">Activo</span><span className="employee-salary"><b>{money.format(row.monthly_salary)}</b><small>Ingreso: {row.start_date || "sin registrar"}</small></span><ChevronDown className={open ? "chevron-up" : ""} size={19} /></button>{open && <div className="employee-details"><section><h3>Datos personales</h3><p><b>Identificación:</b> {row.document_number ? `CC ${row.document_number}` : "Pendiente"}</p><p><b>Observación:</b> {row.notes || "Sin observaciones"}</p></section><section><h3>Vínculo y cargo</h3><p><b>Cargo:</b> {row.role_title ?? "Pendiente"}</p><p><b>Tipo:</b> {vínculo}</p></section><section><h3>Información salarial</h3><p><b>Salario / tarifa:</b> {money.format(row.monthly_salary)}</p><p><b>Auxilio:</b> {money.format(row.transport_allowance)}</p></section><section className="employee-actions"><button onClick={() => onEdit(row)}><Pencil size={16} /> Editar información</button><button className="danger" onClick={() => onRemove(row)}><UserMinus size={16} /> Retirar</button></section></div>}</article>; })}</div> : <p>{empty}</p>}</section>; }
function WorkerForm({ draft, onChange, onCancel, onSubmit }: { draft: WorkerDraft; onChange: (draft: WorkerDraft) => void; onCancel: () => void; onSubmit: (event: FormEvent) => void }) { const update = <K extends keyof WorkerDraft>(key: K, value: WorkerDraft[K]) => onChange({ ...draft, [key]: value }); return <div className="modal-backdrop"><form className="worker-form" onSubmit={onSubmit}><h2>{draft.id ? "Editar persona" : "Agregar persona"}</h2><p>Define el cargo, el vínculo y la fecha de ingreso para liquidar correctamente.</p><label>Nombre completo<input required value={draft.full_name} onChange={e => update("full_name", e.target.value)} /></label><label>Identificación<input inputMode="numeric" value={draft.document_number} onChange={e => update("document_number", e.target.value)} /></label><label>Cargo<input required value={draft.role_title} placeholder="Ej.: Auxiliar administrativa" onChange={e => update("role_title", e.target.value)} /></label><label>Tipo de vínculo<select value={draft.category} onChange={e => { const category = e.target.value as Category; update("category", category); update("payment_mode", category === "APOYO_OTRA_SEDE" ? "REFERENCIA" : "MENSUAL"); }}><option value="LABORAL">Nómina</option><option value="HONORARIOS">Prestación de servicios / honorarios</option><option value="APOYO_OTRA_SEDE">Apoyo de otra sede</option></select></label>{draft.category === "HONORARIOS" && <label>Forma de pago<select value={draft.payment_mode} onChange={e => update("payment_mode", e.target.value as WorkerDraft["payment_mode"])}><option value="MENSUAL">Mensual</option><option value="PROCEDIMIENTO">Por procedimiento</option><option value="HORA">Por hora</option></select></label>}<label>Fecha de ingreso<input type="date" value={draft.start_date} onChange={e => update("start_date", e.target.value)} /></label><label>{draft.category === "LABORAL" ? "Salario mensual" : "Valor / tarifa"}<input required inputMode="numeric" value={draft.monthly_salary} onChange={e => update("monthly_salary", e.target.value)} /></label><label>Observación (opcional)<input value={draft.notes} onChange={e => update("notes", e.target.value)} /></label><div className="form-actions"><button type="button" onClick={onCancel}>Cancelar</button><button className="primary" type="submit"><Save size={16} /> Guardar persona</button></div></form></div>; }
function FeesTable({ rows, details, total, onChange }: { rows: Worker[]; details: Record<string,{quantity:number;withholding:number;ica:number;other:number}>; total: number; onChange: (id:string,key:"quantity"|"withholding"|"ica"|"other",value:string)=>void }) { return <section className="sheet"><div className="sheet-title"><FileSpreadsheet size={19} /> Liquidación de honorarios <span>Rete fuente 11% e ICA 3,7 x 1.000 precargados; edítalos si contabilidad indica una excepción.</span></div><div className="fee-cards">{rows.map(row => { const detail = details[row.id] ?? defaultFeeDetail(row.payment_mode); const gross = row.monthly_salary * detail.quantity; const withholding = gross * detail.withholding / 100; const ica = gross * detail.ica / 1000; const discounts = withholding + ica + detail.other; const net = gross - discounts; return <article className="fee-card" key={row.id}><header className="fee-card-head"><div><h3>{row.full_name}</h3><p>{row.document_number ? `CC ${row.document_number}` : "Documento sin registrar"}</p></div><span>{row.role_title ?? "Prestador por honorarios"}</span></header><div className="fee-inputs"><label>Tarifa <b>{money.format(row.monthly_salary)}</b></label><label>Cantidad de horas o broncoscopias<input type="number" min="0" value={detail.quantity} onChange={event => onChange(row.id,"quantity",event.target.value)} /></label><label>Rete fuente (%)<input type="number" min="0" value={detail.withholding} onChange={event => onChange(row.id,"withholding",event.target.value)} /><small>-{money.format(withholding)}</small></label><label>ICA (x 1.000)<input type="number" min="0" value={detail.ica} onChange={event => onChange(row.id,"ica",event.target.value)} /><small>-{money.format(ica)}</small></label><label>Otros descuentos<input type="number" min="0" value={detail.other} onChange={event => onChange(row.id,"other",event.target.value)} /></label></div><div className="fee-summary"><span>Bruto <b>{money.format(gross)}</b></span><span>Descuentos <b>-{money.format(discounts)}</b></span><span className="fee-net">Neto a pagar <b>{money.format(net)}</b></span></div></article>; })}</div><div className="payroll-total"><b>TOTAL NETO HONORARIOS</b><b>{money.format(total)}</b></div></section>; }
function SupportsTable({ rows }: { rows: Worker[] }) { return <div className="sheet"><div className="sheet-title"><FileSpreadsheet size={19} /> Apoyos de otra sede <span>Referencia: no genera pago automático ni aportes en Manizales.</span></div><div className="scroll"><table><thead><tr><th>Apoyo</th><th>Rol</th><th>Valor informado</th><th>Observación</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><td>{row.full_name}</td><td>{row.role_title ?? "Apoyo de otra sede"}</td><td>{row.monthly_salary ? money.format(row.monthly_salary) : "Por definir"}</td><td>{row.notes}</td></tr>)}</tbody></table></div></div>; }
function CostsTable({ rows, total }: { rows: PayrollRow[]; total: number }) { return <div className="sheet"><div className="sheet-title"><FileSpreadsheet size={19} /> Costo empresa aproximado <span>Solo personal laboral; no incluye prestadores por honorarios.</span></div><div className="scroll"><table><thead><tr><th>Colaborador</th><th>Salario base</th><th>Pensión emp.</th><th>ARL ref.</th><th>Caja</th><th>Provisiones</th><th>Costo aprox.</th></tr></thead><tbody>{rows.map(row => { const c = calculate(row); const base = c.salaryAndExtras + c.sickPay; const provisions = (base+c.transport)*.1766666667 + base*.0416666667; const cost = base+c.transport+base*.12+base*.00522+base*.04+provisions; return <tr key={row.id}><td>{row.name}</td><td>{money.format(base)}</td><td>{money.format(base*.12)}</td><td>{money.format(base*.00522)}</td><td>{money.format(base*.04)}</td><td>{money.format(provisions)}</td><td className="result">{money.format(cost)}</td></tr>; })}</tbody><tfoot><tr><td colSpan={6}>TOTAL COSTO EMPLEADOR</td><td>{money.format(total)}</td></tr></tfoot></table></div></div>; }
function SimpleTable({ rows }: { rows: Worker[] }) { return <div className="scroll"><table><thead><tr><th>Colaborador</th><th>Rol</th><th>Salario base</th><th>Auxilio transporte</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><td>{row.full_name}</td><td>{row.role_title ?? "—"}</td><td>{money.format(row.monthly_salary)}</td><td>{money.format(row.transport_allowance)}</td></tr>)}</tbody></table></div>; }
