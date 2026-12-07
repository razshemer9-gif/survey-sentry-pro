-- 12 ── Cloudflare R2 as file transit (owner, 7.12.2026; TEST ONLY until he approves live).
-- docs: SHEMER CAD\docs\SHEMER_R2_TRANSIT_2026-12-07.md (his 10 principles).
--
-- Supabase stays the database. R2 holds bytes only while they travel:
--   * a worker's file  -> transit/<project>/<file>: uploaded by the phone, downloaded by the office PC, checked by
--     sha256 there (confirm_file_received), and only then deleted. A lifecycle rule in R2 removes it after 30 days
--     anyway; r2_stale() names the ones not received by day 25 so the owner is warned first.
--   * an office product -> products/<project>/<file>: kept ('retained') while it is needed; never deleted by the PC.
-- The R2 keys live only in the Edge Function `files-r2`. That function asks r2_authorize() with the caller's own
-- token, so the database decides who may move which file, and counts every operation against a monthly ceiling set
-- well under the free allowance (10 GB-month, 1M writes, 10M reads).

-- 1. ceilings (TEST values; the live ones are set when the owner approves live)
insert into projects.settings (key, value) values
  ('r2_max_file_bytes', '524288000'),     -- 500 MB a file
  ('r2_max_held_bytes', '8589934592'),    -- 8 GB in the cloud at any time (free: 10 GB)
  ('r2_max_put_month',  '400000'),        -- uploads + parts a month (free: 1,000,000)
  ('r2_max_get_month',  '4000000')        -- downloads a month (free: 10,000,000)
on conflict (key) do nothing;

-- when the bytes last reached R2 (the 25-day warning counts from here)
alter table projects.files add column if not exists cloud_uploaded_at timestamptz;

create table if not exists projects.r2_usage (
  month    date primary key,
  put_ops  bigint not null default 0,
  get_ops  bigint not null default 0,
  del_ops  bigint not null default 0,
  bytes_in bigint not null default 0,
  refused  integer not null default 0
);
alter table projects.r2_usage enable row level security;   -- no policy: read only through r2_usage_report()
revoke all on projects.r2_usage from anon, authenticated;

create or replace function projects.r2_office_role(p_role text) returns boolean
language sql immutable set search_path = '' as $$
  select p_role in ('review_pdf','final_pdf','final_dwg','final_dwf','final_zip',
                    'binder_review_pdf','final_binder_pdf','final_binder_docx');
$$;

-- Can the caller see this file row? The same test as the files_read and rollout_gate policies (principle 8). Written
-- out here because a policy is not applied inside a security definer function (that runs as the table owner).
-- Keep it in step with those two policies.
create or replace function projects.r2_can_see(p_file uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from projects.files f
     where f.id = p_file
       and projects.module_allows(auth.uid())
       and (projects.is_staff()
            or (projects.is_member(f.project_id)
                and (f.role in ('base','marking','site_photo','aerial','reference','voice','other','markup_json',
                                'markup_png','previous_plan','authority_doc','exhibit')
                     or (f.role = 'answer_attachment' and f.uploaded_by = auth.uid())
                     or (f.role in ('final_pdf','final_dwg','final_dwf','final_zip','final_binder_pdf','final_binder_docx')
                         and projects.is_delivered_final(f.id))))));
$$;

create or replace function projects.r2_setting(p_key text) returns bigint
language sql stable security definer set search_path = '' as $$
  select (select value from projects.settings where key = p_key)::bigint;
$$;

-- Bytes in the cloud now: uploaded and not deleted (worker files and products alike).
create or replace function projects.r2_held_bytes() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(size_bytes), 0)::bigint from projects.files
   where storage_path is not null and transit_deleted_at is null;
$$;

-- 2. the one gate: may the caller do p_action on p_file? Returns the object key, or {"error": "..."} (a refusal is
--    counted, so it must not roll back). p_ops = how many R2 requests the action will make (a multipart upload: parts+2).
create or replace function projects.r2_authorize(p_file uuid, p_action text, p_ops integer default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f projects.files;
  v_month date := date_trunc('month', now())::date;
  u projects.r2_usage;
  v_office boolean;
  v_status text;
  v_err text;
  v_key text;
begin
  if p_action not in ('put','get','delete') or p_ops < 1 or p_ops > 10002 then raise exception 'projects: bad request'; end if;
  if (select value from projects.settings where key = 'storage_mode') = 'local_only' then
    return jsonb_build_object('error', 'cloud transfer is off');
  end if;
  if not projects.r2_can_see(p_file) then raise exception 'projects: not found'; end if;
  select * into f from projects.files where id = p_file;
  select status into v_status from projects.projects where id = f.project_id;
  v_office := projects.r2_office_role(f.role);

  insert into projects.r2_usage (month) values (v_month) on conflict do nothing;
  select * into u from projects.r2_usage where month = v_month for update;

  if p_action = 'put' then
    if v_office then
      if not projects.is_staff() then raise exception 'projects: not found'; end if;
    elsif not (f.uploaded_by = auth.uid() or projects.is_owner()) then
      raise exception 'projects: not found';
    end if;
    if f.transfer_state in ('received_verified','cancelled') and not v_office then
      v_err := 'nothing to upload';
    elsif v_status in ('closed','cancelled') then
      v_err := 'the project is closed';
    elsif f.size_bytes > projects.r2_setting('r2_max_file_bytes') then
      v_err := 'file too large for cloud transfer';
    elsif projects.r2_held_bytes() - (case when f.storage_path is not null and f.transit_deleted_at is null then f.size_bytes else 0 end)
          + f.size_bytes > projects.r2_setting('r2_max_held_bytes') then
      v_err := 'cloud space limit reached';
    elsif u.put_ops + p_ops > projects.r2_setting('r2_max_put_month') then
      v_err := 'monthly upload limit reached';
    end if;
    if v_err is not null then
      update projects.r2_usage set refused = refused + 1 where month = v_month;
      return jsonb_build_object('error', v_err);
    end if;
    update projects.r2_usage set put_ops = put_ops + p_ops where month = v_month;
    v_key := (case when v_office then 'products/' else 'transit/' end) || f.project_id || '/' || f.id;

  elsif p_action = 'get' then
    -- a worker's file: the office PC (or the owner); a product: whoever may see its row (files_read decides).
    if not v_office and not projects.is_staff() then raise exception 'projects: not found'; end if;
    if f.storage_path is null or f.transit_deleted_at is not null then
      return jsonb_build_object('error', 'the file is not in the cloud');
    end if;
    if u.get_ops + p_ops > projects.r2_setting('r2_max_get_month') then
      update projects.r2_usage set refused = refused + 1 where month = v_month;
      return jsonb_build_object('error', 'monthly download limit reached');
    end if;
    update projects.r2_usage set get_ops = get_ops + p_ops where month = v_month;
    v_key := f.storage_path;

  else  -- delete
    if f.storage_path is null or f.transit_deleted_at is not null then
      return jsonb_build_object('error', 'the file is not in the cloud');
    end if;
    if v_office then
      -- products stay while needed (principle 6): only the owner removes one, on purpose.
      if not projects.is_owner() then raise exception 'projects: products are kept' using errcode = '42501'; end if;
    else
      if not projects.is_staff() then raise exception 'projects: not found'; end if;
      if f.transfer_state not in ('received_verified','cancelled') then
        return jsonb_build_object('error', 'the office has not confirmed this file; the cloud copy stays');
      end if;
    end if;
    update projects.r2_usage set del_ops = del_ops + 1 where month = v_month;
    v_key := f.storage_path;
  end if;

  return jsonb_build_object('key', v_key, 'size', f.size_bytes, 'sha256', f.sha256, 'mime', f.mime_type,
                            'name', f.original_name, 'office', v_office);
end; $$;

-- 3. the upload reached R2 whole (the Edge Function checked its size there; R2 checked its sha256 on a single put)
create or replace function projects.r2_mark_uploaded(p_file uuid, p_key text)
returns text language plpgsql security definer set search_path = '' as $$
declare f projects.files; v_office boolean;
begin
  select * into f from projects.files where id = p_file for update;
  if not found or not projects.r2_can_see(p_file) then raise exception 'projects: not found'; end if;
  v_office := projects.r2_office_role(f.role);
  if v_office then
    if not projects.is_staff() then raise exception 'projects: not found'; end if;
  elsif not (f.uploaded_by = auth.uid() or projects.is_owner()) then
    raise exception 'projects: not found';
  end if;
  if p_key is distinct from ((case when v_office then 'products/' else 'transit/' end) || f.project_id || '/' || f.id) then
    raise exception 'projects: wrong object key';
  end if;
  if f.transfer_state = 'cancelled' then return 'cancelled'; end if;
  if v_office then
    update projects.files set storage_path = p_key, storage_mode = 'retained', transit_deleted_at = null,
                              cloud_uploaded_at = now() where id = p_file;
  elsif f.transfer_state = 'received_verified' then
    return 'already_received';
  else
    update projects.files set transfer_state = 'in_transit', storage_path = p_key, storage_mode = 'transit',
                              transit_deleted_at = null, cloud_uploaded_at = now() where id = p_file;
  end if;
  update projects.r2_usage set bytes_in = bytes_in + f.size_bytes where month = date_trunc('month', now())::date;
  perform projects.log_event(f.project_id, 'file_uploaded', null, null, jsonb_build_object('file_id', p_file, 'key', p_key));
  return 'uploaded';
end; $$;

-- 4. the object is gone from R2 (deleted after the PC confirmed, removed file, or expired by the 30-day rule)
create or replace function projects.r2_mark_deleted(p_file uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare f projects.files;
begin
  if p_reason not in ('received','cancelled','expired','removed_by_owner') then raise exception 'projects: bad reason'; end if;
  if not projects.is_staff() then raise exception 'projects: owner or station only' using errcode = '42501'; end if;
  select * into f from projects.files where id = p_file for update;
  if not found then raise exception 'projects: not found'; end if;
  if f.storage_path is null or f.transit_deleted_at is not null then return; end if;
  if p_reason = 'received' and f.transfer_state <> 'received_verified' then
    raise exception 'projects: the PC has not confirmed this file; the cloud copy must stay';
  end if;
  if p_reason = 'cancelled' and f.transfer_state <> 'cancelled' then raise exception 'projects: the file is not removed'; end if;
  if p_reason = 'removed_by_owner' and not projects.is_owner() then raise exception 'projects: owner only' using errcode = '42501'; end if;
  if projects.r2_office_role(f.role) and p_reason <> 'removed_by_owner' then
    raise exception 'projects: products are kept' using errcode = '42501';
  end if;
  update projects.files set transit_deleted_at = now() where id = p_file;
  perform projects.log_event(f.project_id, 'transit_deleted', null, null, jsonb_build_object('file_id', p_file, 'reason', p_reason));
end; $$;

-- 5. the office PC's work list: files waiting in R2 to be downloaded, and copies it may now delete
create or replace function projects.r2_station_queue()
returns table (file_id uuid, project_code text, project_status text, round_no integer, role text, original_name text,
               size_bytes bigint, sha256 text, transfer_state text, storage_path text, uploaded_at timestamptz, todo text)
language sql stable security definer set search_path = '' as $$
  select f.id, p.code, p.status, f.round_no, f.role, f.original_name, f.size_bytes, f.sha256, f.transfer_state,
         f.storage_path, f.cloud_uploaded_at,
         case when f.transfer_state = 'in_transit' then 'download'
              when f.transfer_state in ('received_verified','cancelled') then 'delete' end
    from projects.files f join projects.projects p on p.id = f.project_id
   where projects.is_station()
     and f.storage_path is not null and f.transit_deleted_at is null
     and not projects.r2_office_role(f.role)
     and f.transfer_state in ('in_transit','received_verified','cancelled')
   order by f.created_at;
$$;

-- 6. the owner's warning: files in R2 for 25 days or more that the office has not received (deleted at 30)
create or replace function projects.r2_stale(p_days integer default 25)
returns table (file_id uuid, project_code text, original_name text, uploaded_at timestamptz, deleted_on date)
language sql stable security definer set search_path = '' as $$
  select q.file_id, q.project_code, q.original_name, q.uploaded_at, (q.uploaded_at + interval '30 days')::date
    from (select f.id file_id, p.code project_code, f.original_name,
                 f.cloud_uploaded_at uploaded_at
            from projects.files f join projects.projects p on p.id = f.project_id
           where projects.is_staff() and f.transfer_state = 'in_transit'
             and f.storage_path is not null and f.transit_deleted_at is null) q
   where q.uploaded_at < now() - make_interval(days => p_days)
   order by q.uploaded_at;
$$;

-- 7. usage for the owner and the PC (principle 9)
create or replace function projects.r2_usage_report()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not projects.is_staff() then null else jsonb_build_object(
    'month', date_trunc('month', now())::date,
    'put_ops', coalesce(u.put_ops, 0), 'get_ops', coalesce(u.get_ops, 0), 'del_ops', coalesce(u.del_ops, 0),
    'bytes_in', coalesce(u.bytes_in, 0), 'refused', coalesce(u.refused, 0),
    'held_bytes', projects.r2_held_bytes(),
    'max_held_bytes', projects.r2_setting('r2_max_held_bytes'), 'max_file_bytes', projects.r2_setting('r2_max_file_bytes'),
    'max_put_month', projects.r2_setting('r2_max_put_month'), 'max_get_month', projects.r2_setting('r2_max_get_month'),
    'stale', (select count(*) from projects.r2_stale(25))) end
  from (select 1) one left join projects.r2_usage u on u.month = date_trunc('month', now())::date;
$$;

-- The app asks for the largest file it may send before it starts.
create or replace function projects.client_config()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('storage_mode', (select value from projects.settings where key = 'storage_mode'),
                            'contract', (select value from projects.settings where key = 'contract_version'),
                            'max_file_bytes', projects.r2_setting('r2_max_file_bytes'));
$$;

revoke all on function projects.r2_authorize(uuid, text, integer), projects.r2_mark_uploaded(uuid, text),
  projects.r2_mark_deleted(uuid, text), projects.r2_station_queue(), projects.r2_stale(integer),
  projects.r2_usage_report(), projects.r2_held_bytes(), projects.r2_setting(text), projects.r2_can_see(uuid)
  from public, anon;
grant execute on function projects.r2_authorize(uuid, text, integer), projects.r2_mark_uploaded(uuid, text),
  projects.r2_mark_deleted(uuid, text), projects.r2_station_queue(), projects.r2_stale(integer),
  projects.r2_usage_report(), projects.r2_can_see(uuid), projects.r2_office_role(text) to authenticated;
