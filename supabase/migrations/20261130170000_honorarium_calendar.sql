begin;
alter table public.employees
  add column if not exists fee_calendar_rule text
  check (fee_calendar_rule in ('bronchoscopy', 'duperly', 'cardenas'));

create table public.honorarium_calendar_days (
  employee_id uuid not null references public.employees(id),
  work_date date not null check (work_date >= date '2026-11-01'),
  consultation_hours numeric(5,2) not null default 0 check (consultation_hours between 0 and 24),
  readings integer not null default 0 check (readings >= 0),
  scheduled integer not null default 0 check (scheduled >= 0),
  attended integer not null default 0 check (attended >= 0),
  absences integer not null default 0 check (absences >= 0),
  bronchoscopies integer not null default 0 check (bronchoscopies >= 0),
  recovery_attended integer not null default 0 check (recovery_attended between 0 and 3),
  notes text not null default '' check (length(notes) <= 1000),
  active boolean not null default true,
  primary key (employee_id, work_date)
);

create table public.honorarium_calendar_months (
  employee_id uuid not null references public.employees(id),
  month date not null check (extract(day from month) = 1 and month >= date '2026-11-01'),
  withholding_rate numeric(5,2) not null default 11 check (withholding_rate between 0 and 100),
  ica_rate numeric(6,2) not null default 3.7 check (ica_rate between 0 and 1000),
  other_withholdings numeric(12,2) not null default 0 check (other_withholdings >= 0),
  primary key (employee_id, month)
);

alter table public.honorarium_calendar_days enable row level security;
alter table public.honorarium_calendar_months enable row level security;

create policy "honorarium calendar days by branch" on public.honorarium_calendar_days
  for all to authenticated using (
    exists (select 1 from public.employees e where e.id = employee_id and e.category = 'HONORARIOS' and public.can_access_branch(e.branch))
  ) with check (
    exists (select 1 from public.employees e where e.id = employee_id and e.category = 'HONORARIOS' and public.can_access_branch(e.branch))
  );

create policy "honorarium calendar months by branch" on public.honorarium_calendar_months
  for all to authenticated using (
    exists (select 1 from public.employees e where e.id = employee_id and e.category = 'HONORARIOS' and public.can_access_branch(e.branch))
  ) with check (
    exists (select 1 from public.employees e where e.id = employee_id and e.category = 'HONORARIOS' and public.can_access_branch(e.branch))
  );

revoke all on public.honorarium_calendar_days, public.honorarium_calendar_months from anon, authenticated;
grant select, insert, update on public.honorarium_calendar_days, public.honorarium_calendar_months to authenticated;

do $provision$
declare affected integer;
begin
  update public.employees set fee_calendar_rule = 'duperly'
  where branch = 'MANIZALES' and category = 'HONORARIOS' and active and full_name = 'DR. ALEX DUPERLY BROCHERO BUENO';
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'Alex: expected one professional'; end if;

  update public.employees set fee_calendar_rule = 'bronchoscopy'
  where branch = 'MANIZALES' and category = 'HONORARIOS' and active and full_name = 'DR. JAIME SANCHEZ VALLEJO - NEUMOLOGO';
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'Jaime: expected one professional'; end if;

  update public.employees set fee_calendar_rule = 'cardenas'
  where branch = 'MANIZALES' and full_name = 'Dr. José Ricardo Cárdenas'
    and category = 'HONORARIOS' and active;
  get diagnostics affected = row_count;
  if affected = 0 then
    if exists (
      select 1 from public.employees
      where branch = 'MANIZALES' and translate(lower(full_name), 'áéíóú', 'aeiou') like '%cardenas%'
    ) then
      raise exception 'Existing Cardenas record requires verification';
    end if;
    insert into public.employees (branch, full_name, category, payment_mode, monthly_salary, transport_allowance, fee_calendar_rule)
    values ('MANIZALES', 'Dr. José Ricardo Cárdenas', 'HONORARIOS', 'HORA', 160000, 0, 'cardenas');
  end if;
end $provision$;
commit;
