alter table public.payroll_entries
  add column if not exists sick_days_91_180 numeric(5,2) not null default 0
  check (sick_days_91_180 >= 0);
