begin;

-- Hiago can teach the standard Meta Ads courses. Special-time slots and
-- Curso em Turma retain their existing Nicolas-only assignment rules.
alter table public.course_bookings
  drop constraint if exists course_bookings_instructor_check;
alter table public.course_bookings
  add constraint course_bookings_instructor_check
  check (instructor is null or instructor in ('Nicolas','Henrique','Hiago'));

alter table public.course_instructor_availability
  drop constraint if exists course_instructor_availability_instructor_check;
alter table public.course_instructor_availability
  add constraint course_instructor_availability_instructor_check
  check (instructor in ('Nicolas','Henrique','Hiago'));

alter table public.course_instructor_changes
  drop constraint if exists course_instructor_changes_new_instructor_check;
alter table public.course_instructor_changes
  add constraint course_instructor_changes_new_instructor_check
  check (new_instructor in ('Nicolas','Henrique','Hiago'));

create or replace function public.is_course_shift_disabled(p_course text,p_date date,p_shift text)
returns boolean language sql stable security definer set search_path='' as $$
 select case when p_course in ('Curso Meta Ads','Curso Meta Ads Avançado','Curso Meta Ads Online','Curso em Turma')
   then not (public.course_instructor_enabled('Nicolas',p_course,p_date,p_shift)
     or (p_course<>'Curso em Turma' and public.course_instructor_enabled('Henrique',p_course,p_date,p_shift))
     or (p_course<>'Curso em Turma' and public.course_instructor_enabled('Hiago',p_course,p_date,p_shift)))
   else public.legacy_course_shift_disabled(p_course,p_date,p_shift) end;
$$;

create or replace function public.choose_course_instructor(
  p_course text,
  p_date date,
  p_shift text,
  p_exclude uuid default null
)
returns text language plpgsql stable security definer set search_path='' as $$
declare
  teacher text;
  existing_teacher text;
  teachers text[];
begin
  if p_course not in ('Curso Meta Ads','Curso Meta Ads Avançado','Curso Meta Ads Online','Curso em Turma') then return null; end if;

  select b.instructor into existing_teacher
  from public.course_bookings b
  where b.course_name = p_course
    and b.date = p_date
    and public.course_booking_shift(b.time) = public.course_booking_shift(p_shift)
    and b.id is distinct from p_exclude
    and b.status = 'confirmed'
    and coalesce(b.course_status, '') not in ('cancelado','concluido','concluído')
    and b.instructor is not null
  order by b.created_at
  limit 1;

  teachers := case
    when p_course = 'Curso em Turma' then array['Nicolas']
    when existing_teacher is null then array['Nicolas','Henrique','Hiago']
    else array[existing_teacher]
  end;

  for teacher in select unnest(teachers) loop
    if public.course_instructor_enabled(teacher, p_course, p_date, p_shift)
      and (p_course = 'Curso em Turma' or not public.course_instructor_meeting_conflict(teacher, p_date, p_shift))
      and not exists (
        select 1 from public.course_bookings b
        where b.id is distinct from p_exclude
          and b.date = p_date
          and public.course_booking_shift(b.time) = public.course_booking_shift(p_shift)
          and b.status = 'confirmed'
          and coalesce(b.course_status, '') not in ('cancelado','concluido','concluído')
          and b.instructor = teacher
          and b.course_name <> p_course
      ) then
      return teacher;
    end if;
  end loop;
  return null;
end;
$$;

-- Keep the existing permission checks and transfer safeguards, extending
-- accepted teacher names for the two Meta course transfer RPCs.
do $migration$
declare definition text;
begin
  definition := pg_get_functiondef('public.transfer_course_instructor(uuid,text,text,date,text)'::regprocedure);
  if position('p_instructor not in (''Nicolas'',''Henrique'')' in definition) = 0 then
    raise exception 'Unexpected transfer_course_instructor validation';
  end if;
  definition := replace(definition,
    'p_instructor not in (''Nicolas'',''Henrique'')',
    'p_instructor not in (''Nicolas'',''Henrique'',''Hiago'')');
  definition := replace(definition, 'Selecione Nicolas ou Henrique', 'Selecione Nicolas, Henrique ou Hiago');
  execute definition;

  definition := pg_get_functiondef('public.transfer_selected_course_instructor(uuid,text,text,date,text,uuid[])'::regprocedure);
  if position('p_instructor not in (''Nicolas'',''Henrique'')' in definition) = 0 then
    raise exception 'Unexpected transfer_selected_course_instructor validation';
  end if;
  definition := replace(definition,
    'p_instructor not in (''Nicolas'',''Henrique'')',
    'p_instructor not in (''Nicolas'',''Henrique'',''Hiago'')');
  definition := replace(definition, 'Selecione Nicolas ou Henrique', 'Selecione Nicolas, Henrique ou Hiago');
  execute definition;
end;
$migration$;

grant execute on function public.get_course_instructor_calendar(text,date,date) to anon,authenticated;
select pg_notify('pgrst','reload schema');
commit;

