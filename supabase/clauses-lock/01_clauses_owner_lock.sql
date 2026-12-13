-- ============================================================
-- Notes and disclaimers (הערות וסייגים): only the OWNER writes them.
-- Owner decision, 13.12.2026.
--
-- Tested on the TEST project only (shemer-projects-TEST). Applying it to
-- the live project needs the owner's explicit approval, and a backup
-- first (see 00_backup_BEFORE_LIVE.sql).
--
-- What it adds. It changes no existing row and deletes nothing.
--   1. public.company_report_defaults: the list every NEW general-safety
--      report starts with. Any signed-in user reads it; only the owner
--      writes it; nobody deletes it from the app.
--   2. public.reports_clauses_guard(): a trigger on public.reports. When
--      anyone but the owner saves a report, the fields that hold its
--      clauses (data.safetyClauses, data.selectedClauses,
--      data.riskDisclaimers) stay exactly as they were:
--        * UPDATE  - the stored value is kept, whatever was sent. The
--                    rest of the save goes through, so a worker in the
--                    field never loses work over a clause.
--        * INSERT  - a duplicate (data.copiedFromId names one of the
--                    caller's own reports of the same type) takes its
--                    original's clauses. Any other new general-safety
--                    report gets the company's list; any other new risk
--                    survey gets the built-in list (the field is
--                    removed). The fields are removed from report types
--                    that do not use them, so they cannot be smuggled in
--                    under another type.
--      The owner, and server-side work (SQL editor, service role:
--      auth.uid() is null), are not limited, as before.
-- ============================================================

create table if not exists public.company_report_defaults (
  key        text        primary key,
  value      jsonb       not null,
  updated_at timestamptz not null default now(),
  updated_by uuid        default auth.uid()
);

alter table public.company_report_defaults enable row level security;

revoke all on public.company_report_defaults from anon;
grant select, insert, update on public.company_report_defaults to authenticated;

drop policy if exists "Signed-in users read company defaults" on public.company_report_defaults;
create policy "Signed-in users read company defaults"
  on public.company_report_defaults for select to authenticated
  using (true);

drop policy if exists "Owner inserts company defaults" on public.company_report_defaults;
create policy "Owner inserts company defaults"
  on public.company_report_defaults for insert to authenticated
  with check (public.get_current_user_role() = 'owner');

drop policy if exists "Owner updates company defaults" on public.company_report_defaults;
create policy "Owner updates company defaults"
  on public.company_report_defaults for update to authenticated
  using (public.get_current_user_role() = 'owner')
  with check (public.get_current_user_role() = 'owner');

-- No delete policy on purpose: the list can be replaced, never removed.

-- The owner's wording, word for word from the general-safety report he
-- wrote on 13.12.2026 (live report b196dc07-c7d9-4777-ab89-bf91c0b56242).
-- Identical to SAFETY_CLAUSES_DEFAULT in src/lib/general-safety.ts.
-- "do nothing": a list the owner has since changed is never overwritten.
insert into public.company_report_defaults (key, value)
values ('general_safety_clauses', $clauses$
[
  "הממצאים, המסקנות והאישורים, ככל שניתנו במסגרת דוח זה, מתייחסים להיקף הבדיקה שבוצעה ולמצב המקום במועד הבדיקה בלבד, בהתאם לתנאים ולממצאים שנצפו בעת הביקור.",
  "הבדיקה מבוססת על סקירה חזותית ומקצועית של האזורים שנבדקו, שהיו נגישים במועד הביקור ונכללו במסגרת השירות שהוזמן, אלא אם צוין אחרת בדוח.",
  "כל שינוי במבנה, במערכות, בציוד, בשימושים או בתנאי הפעילות, שיש בו כדי להשפיע על הבטיחות או על תנאי הבדיקה, מחייב הפסקת הפעילות המושפעת, בחינה ובדיקה מחודשת. אין להסתמך על אישור שניתן קודם לכן ביחס למצב ששונה ללא אישור מתאים.",
  "ככל שנדרשות בדיקות ייעודיות, לרבות בדיקות מערכות חשמל, גז ומערכות אחרות, או קבלת אישורים מבעלי מקצוע ומגורמים מוסמכים, באחריות המזמין לדאוג לביצוען ולקבלת האישורים הנדרשים. בדיקה זו אינה מחליפה דרישות אלה.",
  "האחריות לביצוע ההמלצות, לתיקון הליקויים, לשמירה על תנאי בטיחות נאותים, לביצוע בדיקות תקופתיות ולתחזוקה שוטפת חלה על בעלי המקום, מחזיקיו או הגורמים האחראים להפעלתו, בהתאם לחובות החלות עליהם.",
  "דוח זה אינו מהווה כשלעצמו אישור בטיחות סופי, אישור להפעלת המקום, אישור אכלוס, רישיון עסק או תחליף לאישור הנדרש על פי דין. ככל שניתן אישור מפורש במסגרת הדוח, תחולתו מוגבלת לנושאים, לתנאים ולהיקף הבדיקה המפורטים בו.",
  "עצם ביצוע הבדיקה והפקת הדוח אינם מהווים אישור לכך שהליקויים תוקנו או שההמלצות יושמו. אישור בדבר תיקון הליקויים, ככל שיידרש, יינתן רק לאחר ביצוע הבדיקות והאימותים המתאימים.",
  "דוח זה מהווה כלי מקצועי לאיתור מפגעים ולשיפור רמת הבטיחות בסביבה שנבדקה. אין בו כדי להבטיח היעדר מוחלט של סיכונים, מפגעים סמויים או מפגעים שלא אותרו במועד הבדיקה, ואין בו משום אישור לבטיחותם האישית של המשתמשים או לאופן התנהלותם במקום."
]
$clauses$::jsonb)
on conflict (key) do nothing;

create or replace function public.reports_clauses_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller  uuid := auth.uid();
  v_role    text;
  v_keys    constant text[] := array['safetyClauses', 'selectedClauses', 'riskDisclaimers'];
  k         text;
  v_type    text;
  v_source  jsonb;
  v_default jsonb;
begin
  if v_caller is null then
    return new;                              -- server side: unchanged behaviour
  end if;
  select p.role into v_role from public.profiles p where p.user_id = v_caller;
  if v_role = 'owner' then
    return new;
  end if;
  if new.data is null or jsonb_typeof(new.data) <> 'object' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    foreach k in array v_keys loop
      if (new.data -> k) is distinct from (old.data -> k) then
        if old.data ? k then
          new.data := jsonb_set(new.data, array[k], old.data -> k, true);
        else
          new.data := new.data - k;
        end if;
      end if;
    end loop;
    return new;
  end if;

  -- INSERT
  v_type := coalesce(new.data ->> 'surveyType', 'accessibility');

  -- A duplicate keeps its original's clauses: the caller's own report, of
  -- the same type. Only the three fields are read from it.
  if new.data ? 'copiedFromId' then
    select jsonb_strip_nulls(jsonb_build_object(
             'safetyClauses',   r.data -> 'safetyClauses',
             'selectedClauses', r.data -> 'selectedClauses',
             'riskDisclaimers', r.data -> 'riskDisclaimers'))
      into v_source
      from public.reports r
     where r.id = new.data ->> 'copiedFromId'
       and r.device_id = v_caller::text
       and coalesce(r.data ->> 'surveyType', 'accessibility') = v_type;
  end if;

  if v_source is not null then
    new.data := (new.data - v_keys) || v_source;
  elsif v_type = 'general_safety' then
    select d.value into v_default
      from public.company_report_defaults d
     where d.key = 'general_safety_clauses';
    if v_default is not null and jsonb_typeof(v_default) = 'array' then
      new.data := (new.data - v_keys) || jsonb_build_object('safetyClauses', v_default);
    end if;
  else
    -- A new risk survey falls back on the built-in list; other types have
    -- no clauses of this kind at all.
    new.data := new.data - v_keys;
  end if;
  return new;
end;
$$;

revoke all on function public.reports_clauses_guard() from public, anon, authenticated;

drop trigger if exists reports_clauses_guard_trg on public.reports;
create trigger reports_clauses_guard_trg
  before insert or update on public.reports
  for each row execute function public.reports_clauses_guard();
