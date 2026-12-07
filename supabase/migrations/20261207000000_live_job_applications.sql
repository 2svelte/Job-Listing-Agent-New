create table if not exists public.live_job_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  source text not null,
  source_job_id text not null,
  source_url text not null,
  created_at timestamptz not null default now(),
  unique(user_id, source, source_job_id)
);

alter table public.live_job_applications enable row level security;

create policy "Users can read own live job applications"
  on public.live_job_applications for select
  using (auth.uid() = user_id);

create policy "Users can write own live job applications"
  on public.live_job_applications for insert
  with check (auth.uid() = user_id);
