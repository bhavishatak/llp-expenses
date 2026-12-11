-- LLP Expense Tracker: run this once in Supabase → SQL Editor → New query → Run.
-- Safe to run again; it won't delete anything.

-- 1. The expenses table
create table if not exists public.expenses (
  id            bigint generated always as identity primary key,
  expense_date  date          not null,
  amount        numeric(14,2) not null check (amount > 0),
  gst_amount    numeric(14,2) not null default 0 check (gst_amount >= 0),
  spent_on      text          not null,
  vendor        text,
  category      text,
  payment_mode  text,
  paid_by       text,
  invoice_no    text,
  notes         text,
  proof_path    text,          -- file inside the "proofs" storage bucket
  proof_name    text,          -- original file name
  created_by    uuid default auth.uid() references auth.users(id) on delete set null,
  created_at    timestamptz   not null default now(),
  updated_at    timestamptz   not null default now()
);
create index if not exists expenses_date_idx on public.expenses (expense_date);

-- 2. Only logged-in partners can see or change expenses (all partners share the same list)
alter table public.expenses enable row level security;
revoke all on public.expenses from anon;
grant select, insert, update, delete on public.expenses to authenticated;

drop policy if exists "partners read"   on public.expenses;
drop policy if exists "partners add"    on public.expenses;
drop policy if exists "partners edit"   on public.expenses;
drop policy if exists "partners delete" on public.expenses;
create policy "partners read"   on public.expenses for select to authenticated using (true);
create policy "partners add"    on public.expenses for insert to authenticated with check (true);
create policy "partners edit"   on public.expenses for update to authenticated using (true) with check (true);
create policy "partners delete" on public.expenses for delete to authenticated using (true);

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists expenses_touch on public.expenses;
create trigger expenses_touch before update on public.expenses
  for each row execute function public.touch_updated_at();

-- 3. Private storage for bill photos / PDFs (25 MB max per file)
insert into storage.buckets (id, name, public, file_size_limit)
values ('proofs', 'proofs', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;

drop policy if exists "partners read proofs"   on storage.objects;
drop policy if exists "partners add proofs"    on storage.objects;
drop policy if exists "partners change proofs" on storage.objects;
drop policy if exists "partners delete proofs" on storage.objects;
create policy "partners read proofs"   on storage.objects for select to authenticated using (bucket_id = 'proofs');
create policy "partners add proofs"    on storage.objects for insert to authenticated with check (bucket_id = 'proofs');
create policy "partners change proofs" on storage.objects for update to authenticated using (bucket_id = 'proofs');
create policy "partners delete proofs" on storage.objects for delete to authenticated using (bucket_id = 'proofs');
