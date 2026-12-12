create table if not exists public.production_entries (
  id uuid primary key default gen_random_uuid(),
  production_date date not null,
  staff_name text not null check (char_length(trim(staff_name)) between 1 and 80),
  product text not null check (char_length(trim(product)) between 1 and 120),
  quantity numeric(12, 3) not null check (quantity > 0),
  unit text not null check (unit in ('units', 'kg', 'g', 'litres', 'boxes', 'cases', 'batches')),
  shift text not null check (shift in ('Day', 'Evening', 'Night', 'Other')),
  notes text check (notes is null or char_length(notes) <= 500),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create index if not exists production_entries_date_created_idx
  on public.production_entries (production_date, created_at desc);

alter table public.production_entries enable row level security;

drop policy if exists "Signed-in staff can read production entries" on public.production_entries;
create policy "Signed-in staff can read production entries"
  on public.production_entries for select to authenticated
  using (true);

drop policy if exists "Signed-in staff can add production entries" on public.production_entries;
create policy "Signed-in staff can add production entries"
  on public.production_entries for insert to authenticated
  with check (auth.uid() = created_by);

drop policy if exists "Signed-in staff can delete production entries" on public.production_entries;
create policy "Signed-in staff can delete production entries"
  on public.production_entries for delete to authenticated
  using (true);
