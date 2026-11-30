export type FeeRule = "bronchoscopy" | "duperly" | "cardenas";
export type FeeDay = {
  work_date: string; consultation_hours: number; readings: number; scheduled: number;
  attended: number; absences: number; bronchoscopies: number; recovery_attended: number;
  notes: string; active: boolean;
};
export type FeeDeductions = { withholding_rate: number; ica_rate: number; other_withholdings: number };

export const feeCalendarStart = "2026-11";
export const readingRate = 160000;
export const defaultFeeDeductions = { withholding_rate: 11, ica_rate: 3.7, other_withholdings: 0 };

export function monthlyFees(rule: FeeRule | null, days: FeeDay[], priorReadings: number, rates: FeeDeductions) {
  const worked = days.filter(day => day.active);
  const sum = (field: "consultation_hours" | "readings" | "bronchoscopies") => worked.reduce((total, day) => total + Number(day[field]), 0);
  const consultation = sum("consultation_hours");
  const readings = sum("readings");
  const bronchoscopies = sum("bronchoscopies");
  const daily = worked.map(day => {
    const eightHours = Number(day.consultation_hours) === 8;
    const extra = eightHours && (rule === "duperly" || rule === "cardenas") ? 1 : 0;
    const recovery = rule === "cardenas" && eightHours && Number(day.recovery_attended) === 3
      && Number(day.scheduled) > 0 && Number(day.attended) >= Number(day.scheduled) && Number(day.absences) === 0 ? 1 : 0;
    return { day, extra, recovery };
  });
  const additional = daily.reduce((total, day) => total + day.extra, 0);
  const recovery = daily.reduce((total, day) => total + day.recovery, 0);
  const divisor = rule === "duperly" ? 17 : rule === "cardenas" ? 22 : 0;
  const received = divisor ? priorReadings % divisor : 0;
  const readingHours = divisor ? Math.floor((readings + received) / divisor) : 0;
  const carried = divisor ? (readings + received) % divisor : 0;
  const tariff = rule === "bronchoscopy" ? 250000 : rule ? 160000 : 0;
  const gross = rule === "bronchoscopy" ? bronchoscopies * tariff
    : (consultation + additional + recovery) * tariff + readingHours * readingRate;
  const withholding = gross * rates.withholding_rate / 100;
  const ica = gross * rates.ica_rate / 1000;
  return { daily, consultation, additional, recovery, readings, received, readingHours, carried, bronchoscopies, divisor, tariff, gross,
    withholding, ica, net: gross - withholding - ica - rates.other_withholdings };
}

export function feeMonthDays(period: string) {
  const [year, month] = period.split("-").map(Number);
  return Array.from({ length: new Date(Date.UTC(year, month, 0)).getUTCDate() }, (_, index) => {
    const day = index + 1;
    return { day, date: period + "-" + String(day).padStart(2, "0"), weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
  });
}

export function newFeeDay(date: string, rule: FeeRule | null): FeeDay {
  const saturday = new Date(date + "T00:00:00Z").getUTCDay() === 6;
  return { work_date: date, consultation_hours: saturday && rule !== "bronchoscopy" ? 4 : 0,
    readings: 0, scheduled: 0, attended: 0, absences: 0, bronchoscopies: 0, recovery_attended: 0, notes: "", active: true };
}
