-- Singapore Maths: one row per answer a student gives. Additive only; no existing object changes.
--
-- The server marks and records every answer with the service role. Students and their linked parents can only read.
-- The primary key makes an attempt immutable: a repeated request for the same attempt cannot change what was recorded.
-- Rollback: supabase/migrations/rollbacks/20261211090000_singapore_maths_answers.down.sql

begin;

create table public.singapore_maths_answers (
  student_id  uuid not null references public.profiles (id) on delete cascade,
  question_id text not null check (question_id ~ '^sg-[a-z0-9-]{1,60}$'),
  attempt     smallint not null check (attempt between 1 and 3),
  answer      integer not null check (answer between 0 and 10000000),
  correct     boolean not null,
  answered_at timestamptz not null default now(),
  primary key (student_id, question_id, attempt)
);

alter table public.singapore_maths_answers enable row level security;

revoke all on public.singapore_maths_answers from public, anon, authenticated;
grant select on public.singapore_maths_answers to authenticated;
grant select, insert on public.singapore_maths_answers to service_role;

create policy "singapore_maths_answers: student reads own" on public.singapore_maths_answers
  for select to authenticated using (student_id = auth.uid());
create policy "singapore_maths_answers: parent reads linked children" on public.singapore_maths_answers
  for select to authenticated using (public.is_parent_of(student_id));

commit;
