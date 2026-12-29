-- Hati — Auto-generate active recurring bills & allowances for the current
-- Manila month (called by the daily Vercel cron on the 1st of every month).

create or replace function public.auto_generate_recurring_bills()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now_ph timestamp := now() at time zone 'Asia/Manila';
  v_cycle text := to_char(v_now_ph, 'YYYY-MM');
  v_year int := extract(year from v_now_ph)::int;
  v_month int := extract(month from v_now_ph)::int;
  v_last_day int := extract(day from (date_trunc('month', v_now_ph) + interval '1 month - 1 day'))::int;
  t record;
  v_second_day int;
  v_days int[];
  v_day int;
  v_due date;
  v_ord text;
  v_title text;
  v_amount bigint;
  v_has_amount boolean;
  v_expense_id uuid;
  v_mode text;
  v_shares jsonb;
  v_target_member uuid;
  v_member_ids uuid[];
  v_count int;
  v_base bigint;
  v_rem bigint;
  i int;
  v_created int := 0;
begin
  for t in
    select *
    from public.recurring_templates
    where is_active = true
  loop
    v_second_day := nullif(t.default_splits_json->>'second_day', '')::int;
    if v_second_day is not null and v_second_day between 1 and 31 and v_second_day <> t.billing_day then
      v_days := array[t.billing_day, v_second_day];
    else
      v_days := array[t.billing_day];
    end if;

    v_amount := coalesce(t.default_amount_centavos, 0);
    v_has_amount := v_amount > 0;
    v_mode := coalesce(t.default_splits_json->>'mode', 'equal');
    v_shares := coalesce(t.default_splits_json->'shares', '[]'::jsonb);

    foreach v_day in array v_days loop
      v_due := make_date(v_year, v_month, least(greatest(v_day, 1), v_last_day));

      if exists (
        select 1
        from public.expenses
        where template_id = t.id
          and cycle_month = v_cycle
          and due_date = v_due
      ) then
        continue;
      end if;

      v_ord := v_day::text || case
        when (v_day % 100) between 11 and 13 then 'th'
        when (v_day % 10) = 1 then 'st'
        when (v_day % 10) = 2 then 'nd'
        when (v_day % 10) = 3 then 'rd'
        else 'th'
      end;

      v_title := case
        when array_length(v_days, 1) > 1 then t.title || ' (' || v_ord || ')'
        else t.title
      end;

      v_expense_id := null;
      insert into public.expenses (
        household_id,
        title,
        total_centavos,
        paid_by_member_id,
        expense_date,
        cycle_month,
        due_date,
        category,
        template_id,
        status,
        created_by_member_id
      )
      values (
        t.household_id,
        v_title,
        v_amount,
        t.default_payer_id,
        v_due,
        v_cycle,
        v_due,
        'recurring',
        t.id,
        case when v_has_amount then 'unpaid' else 'draft' end,
        t.default_payer_id
      )
      on conflict (template_id, cycle_month, due_date) do nothing
      returning id into v_expense_id;

      if v_expense_id is null then
        continue;
      end if;

      if v_has_amount then
        if v_mode = 'full' then
          v_target_member := nullif(v_shares->0->>'member_id', '')::uuid;
          if v_target_member is not null then
            insert into public.expense_splits (expense_id, member_id, owed_centavos)
            values (v_expense_id, v_target_member, v_amount);
          end if;

        elsif v_mode = 'exact' then
          insert into public.expense_splits (expense_id, member_id, owed_centavos)
          select v_expense_id, (s->>'member_id')::uuid, (s->>'value')::bigint
          from jsonb_array_elements(v_shares) as s
          where coalesce((s->>'value')::bigint, 0) > 0;

        elsif v_mode = 'percent' then
          with raw as (
            select
              (s->>'member_id')::uuid as member_id,
              coalesce((s->>'value')::bigint, 0) as weight,
              ord::int as idx
            from jsonb_array_elements(v_shares) with ordinality as j(s, ord)
            where coalesce((s->>'value')::bigint, 0) > 0
          ),
          totals as (
            select sum(weight)::bigint as wsum from raw
          ),
          calc as (
            select
              r.member_id,
              r.idx,
              (v_amount * r.weight) / tot.wsum as base_amt,
              (v_amount * r.weight) % tot.wsum as rem
            from raw r
            cross join totals tot
            where tot.wsum > 0
          ),
          ranked as (
            select
              c.member_id,
              c.base_amt,
              row_number() over (order by c.rem desc, c.idx asc) as rn,
              v_amount - sum(c.base_amt) over () as leftover
            from calc c
          )
          insert into public.expense_splits (expense_id, member_id, owed_centavos)
          select
            v_expense_id,
            member_id,
            base_amt + case when rn <= leftover then 1 else 0 end
          from ranked;

        else
          -- 'equal'
          select array_agg(m.id order by m.sort_order, m.created_at, m.id)
          into v_member_ids
          from public.members m
          where m.household_id = t.household_id
            and (
              jsonb_array_length(v_shares) = 0
              or m.id in (select (s->>'member_id')::uuid from jsonb_array_elements(v_shares) as s)
            );

          v_count := coalesce(array_length(v_member_ids, 1), 0);
          if v_count > 0 then
            v_base := v_amount / v_count;
            v_rem := v_amount % v_count;
            for i in 1..v_count loop
              insert into public.expense_splits (expense_id, member_id, owed_centavos)
              values (v_expense_id, v_member_ids[i], v_base + case when i <= v_rem then 1 else 0 end);
            end loop;
          end if;
        end if;
      end if;

      v_created := v_created + 1;
    end loop;
  end loop;

  return v_created;
end;
$$;

grant execute on function public.auto_generate_recurring_bills() to anon, authenticated;
