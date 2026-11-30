"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { defaultFeeDeductions, feeMonthDays, monthlyFees, newFeeDay, readingRate } from "./fee-calculations";
import type { FeeDay, FeeDeductions, FeeRule } from "./fee-calculations";

type LegacyDetails = Record<string, { withholding: number; ica: number; other: number }>;
type Professional = { id: string; full_name: string; fee_calendar_rule: FeeRule | null };
const cop = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 2 });
const weekdays = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const fields = [
  ["consultation_hours", "Horas de consulta"], ["readings", "Lecturas"], ["scheduled", "Pacientes agendados"],
  ["attended", "Pacientes atendidos"], ["absences", "Inasistencias"], ["bronchoscopies", "Broncoscopias realizadas"],
  ["recovery_attended", "Pacientes de recuperación atendidos (máx. 3)"],
] as const;

export default function FeeCalendar({ professionals, period, client, legacyDetails }: { professionals: Professional[]; period: string; client: SupabaseClient; legacyDetails: LegacyDetails }) {
  const [selected, setSelected] = useState("");
  const professional = professionals.find(person => person.id === selected) ?? professionals[0];
  if (!professional) return <p>No hay profesionales de honorarios en esta sede.</p>;
  return <section className="module-panel fee-calendar">
    <h2>Calendario de honorarios</h2>
    <label>Profesional <select value={professional.id} onChange={event => setSelected(event.target.value)}>
      {professionals.map(person => <option key={person.id} value={person.id}>{person.full_name}</option>)}
    </select></label>
    <ProfessionalMonth key={professional.id + period} professional={professional} period={period} client={client} legacy={legacyDetails[professional.id]} />
  </section>;
}

function ProfessionalMonth({ professional, period, client, legacy }: { professional: Professional; period: string; client: SupabaseClient; legacy?: LegacyDetails[string] }) {
  const { id, fee_calendar_rule: rule } = professional;
  const month = feeMonthDays(period);
  const first = period + "-01";
  const [days, setDays] = useState<FeeDay[]>([]);
  const [priorReadings, setPriorReadings] = useState(0);
  const [rates, setRates] = useState<FeeDeductions>(defaultFeeDeductions);
  const [savedRates, setSavedRates] = useState<FeeDeductions>(defaultFeeDeductions);
  const [draft, setDraft] = useState<FeeDay | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const summary = monthlyFees(rule, days, priorReadings, savedRates);

  useEffect(() => {
    let current = true;
    const load = async () => {
      const [sessions, deductions] = await Promise.all([
        client.from("honorarium_calendar_days").select("work_date,consultation_hours,readings,scheduled,attended,absences,bronchoscopies,recovery_attended,notes,active")
          .eq("employee_id", id).gte("work_date", first).lte("work_date", month[month.length - 1].date).order("work_date"),
        client.from("honorarium_calendar_months").select("withholding_rate,ica_rate,other_withholdings").eq("employee_id", id).eq("month", first).maybeSingle(),
      ]);
      let carry = 0;
      let failed = Boolean(sessions.error || deductions.error);
      if (!failed && (rule === "duperly" || rule === "cardenas")) {
        const pageSize = 500;
        for (let offset = 0; ; offset += pageSize) {
          const prior = await client.from("honorarium_calendar_days").select("readings").eq("employee_id", id)
            .eq("active", true).lt("work_date", first).order("work_date").range(offset, offset + pageSize - 1);
          if (prior.error) { failed = true; break; }
          carry += prior.data.reduce((sum, row) => sum + Number(row.readings), 0);
          if (prior.data.length < pageSize) break;
        }
      }
      if (!current) return;
      setLoading(false);
      if (failed) { setLoadFailed(true); return; }
      setDays((sessions.data ?? []) as FeeDay[]);
      setPriorReadings(carry);
      const configured = deductions.data ? {
        withholding_rate: Number(deductions.data.withholding_rate), ica_rate: Number(deductions.data.ica_rate),
        other_withholdings: Number(deductions.data.other_withholdings),
      } : legacy ? { withholding_rate: legacy.withholding, ica_rate: legacy.ica, other_withholdings: legacy.other } : defaultFeeDeductions;
      setRates(configured);
      setSavedRates(configured);
    };
    void load();
    return () => { current = false; };
  }, [client, id, period, rule]);

  const saveDay = async (day: FeeDay) => {
    setSaving(true);
    setMessage("");
    const { error } = await client.from("honorarium_calendar_days").upsert({ employee_id: id, ...day }, { onConflict: "employee_id,work_date" });
    setSaving(false);
    if (error) { setMessage("No se pudo guardar la jornada."); return; }
    setDays(previous => [...previous.filter(item => item.work_date !== day.work_date), day].sort((a, b) => a.work_date.localeCompare(b.work_date)));
    setDraft(previous => previous?.work_date === day.work_date ? (day.active ? day : null) : previous);
    setMessage(day.active ? "Jornada guardada." : "Jornada desmarcada.");
  };

  const saveRates = async () => {
    setSaving(true);
    setMessage("");
    const { error } = await client.from("honorarium_calendar_months").upsert({ employee_id: id, month: first, ...rates }, { onConflict: "employee_id,month" });
    setSaving(false);
    if (!error) setSavedRates(rates);
    setMessage(error ? "No se pudieron guardar las retenciones." : "Retenciones guardadas.");
  };

  const additionalReason = rule === "cardenas" ? "Hora de almuerzo en jornada de 8 h" : "Hora reconocida en jornada de 8 h";
  const metrics: [string, string | number][] = [
    ["Profesional", professional.full_name], ["Período", period], ["Horas de consulta", summary.consultation],
    ["Horas adicionales reconocidas · " + additionalReason, summary.additional],
    ["Horas de recuperación · 3 asistentes y ninguna inasistencia en la jornada", summary.recovery],
    ["Lecturas del mes", summary.readings], ["Saldo recibido", summary.received], ["Horas de lectura pagadas", summary.readingHours],
    ["Saldo para el mes siguiente", summary.carried], ["Broncoscopias", summary.bronchoscopies],
    ["Tarifa de " + (rule === "bronchoscopy" ? "broncoscopia" : "consulta"), summary.tariff],
    ["Tarifa por hora de lectura", summary.divisor ? readingRate : 0], ["Valor bruto", summary.gross],
    ["Rete fuente (%)", savedRates.withholding_rate], ["Rete fuente (COP)", summary.withholding],
    ["ICA (por mil)", savedRates.ica_rate], ["ICA (COP)", summary.ica], ["Otros descuentos (COP)", savedRates.other_withholdings],
    ["Neto a pagar", summary.net],
  ];
  const currencyIndexes = new Set([10, 11, 12, 14, 16, 17, 18]);
  const exportReport = async () => {
    try {
      const ExcelJS = await import("exceljs");
      const book = new ExcelJS.Workbook();
      const totals = book.addWorksheet("Resumen");
      totals.columns = [{ width: 77 }, { width: 35 }];
      totals.addRows(rule ? metrics : metrics.slice(0, 10));
      metrics.forEach((_, index) => { if (currencyIndexes.has(index) && rule) totals.getCell(index + 1, 2).numFmt = "#,##0.00"; });
      totals.getColumn(1).font = { bold: true };
      const detail = book.addWorksheet("Jornadas");
      detail.addRow(["Fecha", "Horas consulta", "Hora adicional", "Motivo", "Hora recuperación", "Lecturas", "Agendados", "Atendidos", "Inasistencias", "Broncoscopias", "Recuperación atendidos", "Observación"]);
      detail.getRow(1).font = { bold: true };
      detail.columns = [15, 16, 16, 42, 18, 12, 12, 12, 14, 15, 24, 70].map(width => ({ width }));
      for (const { day, extra, recovery } of summary.daily) {
        detail.addRow([day.work_date, day.consultation_hours, extra, extra ? additionalReason : "", recovery, day.readings,
          day.scheduled, day.attended, day.absences, day.bronchoscopies, day.recovery_attended, day.notes]);
      }
      const url = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer() as BlobPart],
        { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "honorarios-" + professional.full_name.replace(/[^\p{L}\p{N}]+/gu, "-") + "-" + period + ".xlsx";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setMessage("No se pudo generar el Excel de honorarios.");
    }
  };

  if (loading) return <p>Cargando jornadas y retenciones…</p>;
  if (loadFailed) return <p role="alert">No se pudieron cargar los honorarios del calendario. Recarga la página para volver a intentar.</p>;
  return <>
    <div className="fee-calendar-layout">
      <div className="fee-month" aria-label={"Calendario " + period}>
        {weekdays.map(day => <b key={day}>{day}</b>)}
        {Array.from({ length: (month[0].weekday + 6) % 7 }, (_, index) => <span key={"empty-" + index} />)}
        {month.map(day => {
          const saved = days.find(record => record.work_date === day.date && record.active);
          return <button key={day.date} type="button" disabled={saving} className={saved ? "worked" : ""}
            aria-pressed={draft?.work_date === day.date} aria-label={day.date + (saved ? " · Jornada guardada" : "")}
            onClick={() => setDraft(saved ?? newFeeDay(day.date, rule))}>{day.day}{saved && <small>Registrado</small>}</button>;
        })}
      </div>
      {draft && <form className="fee-day" onSubmit={event => { event.preventDefault(); void saveDay(draft); }}>
        <h3>Jornada del {draft.work_date}</h3>
        {(rule === "cardenas" || rule === "duperly") && <p>Referencia de programación: 3 pacientes por hora.</p>}
        {fields.filter(([key]) => (key !== "recovery_attended" || rule === "cardenas") && (key !== "bronchoscopies" || rule === "bronchoscopy" || !rule))
          .map(([key, name]) => <label key={key}>{name}<input type="number" min={0}
            max={key === "consultation_hours" ? 24 : key === "recovery_attended" ? 3 : 10000}
            step={key === "consultation_hours" ? 0.01 : 1} value={draft[key]}
            onChange={event => setDraft({ ...draft, [key]: Number(event.target.value) })} /></label>)}
        <label>Observación<textarea value={draft.notes} maxLength={1000} onChange={event => setDraft({ ...draft, notes: event.target.value })} /></label>
        <button className="primary" disabled={saving}>Guardar jornada</button>
        {days.some(day => day.work_date === draft.work_date && day.active) && <button type="button" disabled={saving} onClick={() => void saveDay({ ...draft, active: false })}>Desmarcar jornada</button>}
      </form>}
    </div>
    {rule ? <form className="fee-rates" onSubmit={event => { event.preventDefault(); void saveRates(); }}>
      <h3>Retenciones del mes</h3>
      <p>Valores editables. Validar con contabilidad antes de usar el neto.</p>
      {([["withholding_rate", "Rete fuente (%)", 100], ["ica_rate", "ICA (por mil)", 1000], ["other_withholdings", "Otros descuentos (COP)", 999999999]] as const)
        .map(([key, label, max]) => <label key={key}>{label}<input type="number" min={0} max={max} step="0.01" value={rates[key]}
          onChange={event => setRates({ ...rates, [key]: Number(event.target.value) })} /></label>)}
      <button disabled={saving}>Guardar retenciones</button>
    </form> : <p>Este profesional se sigue liquidando en el registro mensual.</p>}
    {message && <p role="status">{message}</p>}
    <h3>Resumen mensual</h3>
    <dl className="fee-summary-grid">
      {(rule ? metrics.slice(2) : metrics.slice(2, 10)).map(([name, value], index) => <div key={name}>
        <dt>{name}</dt><dd>{currencyIndexes.has(index + 2) ? cop.format(Number(value)) : value}</dd>
      </div>)}
    </dl>
    <button type="button" className="primary" onClick={() => void exportReport()}>Descargar resumen de honorarios</button>
  </>;
}
