alter table public.payroll_report_signers
  add column if not exists manager_signature text
  check (manager_signature is null or (
    left(manager_signature, 23) = 'data:image/jpeg;base64,'
    and length(manager_signature) <= 200000
  ));
