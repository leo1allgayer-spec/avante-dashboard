begin;

-- Support lessons are now taught by Kauan. Busy-time checks must use his
-- meetings and agenda blocks so public availability reflects the instructor.
create or replace function public.list_support_slots(
  p_from date default current_date,
  p_to date default (current_date + 60)
)
returns table(slot_date date, start_time time, capacity integer, booked integer)
language sql security definer set search_path = public
as $$
  with days as (
    select d::date as day
    from generate_series(
      greatest(p_from, (now() at time zone 'America/Sao_Paulo')::date)::timestamp,
      least(p_to, (now() at time zone 'America/Sao_Paulo')::date + 90)::timestamp,
      interval '1 day'
    ) d
  ), effective as (
    select d.day, r.start_time, r.capacity
    from days d
    join public.support_availability_rules r
      on r.weekday = extract(dow from d.day)::integer and r.active
    where not exists (
      select 1 from public.support_date_overrides o
      where o.slot_date = d.day and o.start_time = r.start_time
    )
    union all
    select o.slot_date, o.start_time, o.capacity
    from public.support_date_overrides o
    join days d on d.day = o.slot_date
    where o.active
  )
  select rule.day, rule.start_time, rule.capacity, count(booking.id)::integer
  from effective rule
  left join public.support_bookings booking
    on booking.booking_date = rule.day
   and booking.start_time = rule.start_time
   and booking.status <> 'cancelado'
  where rule.day + rule.start_time > now() at time zone 'America/Sao_Paulo'
    and not exists (
      select 1 from public.meetings m
      where m.date::date = rule.day
        and m.status <> 'cancelled'
        and (
          m.responsible = 'Kauan'
          or m.professional = 'Kauan'
          or 'Kauan' = any(coalesce(m.participants, array[]::text[]))
        )
        and (m.time::time, m.time::time + (coalesce(m.duration_minutes, 60) || ' minutes')::interval)
          overlaps (rule.start_time, rule.start_time + interval '60 minutes')
    )
    and not exists (
      select 1 from public.agenda_blocks b
      where rule.day between b.start_date and b.end_date
        and lower(btrim(b.responsible)) = 'kauan'
        and (b.all_day or (b.start_time, b.end_time) overlaps (rule.start_time, rule.start_time + interval '60 minutes'))
    )
  group by rule.day, rule.start_time, rule.capacity
  having count(booking.id) < rule.capacity
  order by rule.day, rule.start_time;
$$;

revoke all on function public.list_support_slots(date, date) from public;
grant execute on function public.list_support_slots(date, date) to anon, authenticated;

-- Route future support notices and reminders to Kauan (and retain the
-- existing Emanoel copy); stop queuing the legacy Nicolas destinations.
create or replace function public.schedule_support_booking_notifications()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_support_at timestamptz;
begin
  v_support_at := (new.booking_date + new.start_time) at time zone 'America/Sao_Paulo';
  if tg_op = 'INSERT' then
    insert into public.support_notification_jobs (booking_id, message_type, scheduled_for)
    values
      (new.id, 'student_confirmation', now()),
      (new.id, 'admin_kauan_notice', now()),
      (new.id, 'admin_emanoel_notice', now()),
      (new.id, 'student_reminder_1h', v_support_at - interval '1 hour'),
      (new.id, 'admin_kauan_reminder_1h', v_support_at - interval '1 hour'),
      (new.id, 'admin_emanoel_reminder_1h', v_support_at - interval '1 hour')
    on conflict (booking_id, message_type) do nothing;
  elsif new.status = 'cancelado' and old.status is distinct from new.status then
    update public.support_notification_jobs set status = 'cancelled'
    where booking_id = new.id and status in ('pending', 'processing');
  elsif old.booking_date is distinct from new.booking_date or old.start_time is distinct from new.start_time then
    update public.support_notification_jobs
    set scheduled_for = v_support_at - interval '1 hour', status = 'pending', attempts = 0, last_error = null
    where booking_id = new.id
      and message_type in ('student_reminder_1h', 'admin_kauan_reminder_1h', 'admin_emanoel_reminder_1h')
      and status <> 'sent';
  end if;
  return new;
end;
$$;

update public.support_notification_jobs
set status = 'cancelled',
    last_error = 'Aviso legado direcionado ao antigo responsável; substituído por aviso para Kauan.'
where message_type in ('admin_notice', 'admin_reminder_1h', 'admin_leonardo_reminder_1h')
  and status = 'pending';

select pg_notify('pgrst', 'reload schema');
commit;

