-- Multiple exception dates per clinic service.
-- Legacy exception_* columns remain for backward compatibility.
create table if not exists public.clinic_service_exceptions (
  id uuid primary key default gen_random_uuid(),
  service_id text not null references public.clinic_services(id) on delete cascade,
  exception_date date not null,
  exception_capacity integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clinic_service_exceptions_capacity_check check (exception_capacity is null or exception_capacity > 0),
  constraint clinic_service_exceptions_unique_date unique (service_id, exception_date)
);

create index if not exists clinic_service_exceptions_service_date_idx
  on public.clinic_service_exceptions(service_id, exception_date);

alter table public.clinic_service_exceptions enable row level security;

-- Reads are used by the public booking flow through the server-side admin client.
-- Writes are performed only after the application verifies the ADMIN role.
drop policy if exists "clinic_service_exceptions_no_direct_access" on public.clinic_service_exceptions;
create policy "clinic_service_exceptions_no_direct_access"
  on public.clinic_service_exceptions for all
  using (false)
  with check (false);

comment on table public.clinic_service_exceptions is 'Multiple date-specific booking exceptions for a clinic service; legacy exception columns are retained.';
