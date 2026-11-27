alter table public.employees
  add column if not exists last_work_day date,
  add column if not exists retirement_report_period date;

create table if not exists public.payroll_report_signers (
  branch public.branch_code primary key,
  manager_name text not null,
  accountant_name text not null
);

alter table public.payroll_report_signers enable row level security;

create policy "payroll report signers: allowed branch"
  on public.payroll_report_signers for all to authenticated
  using (public.can_access_branch(branch))
  with check (public.can_access_branch(branch));

revoke delete on public.payroll_report_signers from authenticated;
grant select, insert, update on public.payroll_report_signers to authenticated;
