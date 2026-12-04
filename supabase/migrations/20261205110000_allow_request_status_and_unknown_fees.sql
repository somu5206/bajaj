alter table public.appointments
  alter column consultation_fee drop not null,
  alter column status set default 'Requested',
  drop constraint if exists appointments_status_check;

alter table public.appointments
  add constraint appointments_status_check
  check (status in ('Requested', 'Confirmed', 'Completed', 'Cancelled'));
