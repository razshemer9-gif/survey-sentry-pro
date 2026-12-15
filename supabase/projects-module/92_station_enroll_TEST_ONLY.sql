-- TEST PROJECT ONLY. One-time enrollment of the PC station (D5) without the
-- password ever passing through anyone: the PC generates it, sends it here
-- over HTTPS once, and keeps it in Windows Credential Manager.
-- The live project will instead use: the OWNER opens the account in the app
-- and types its password once into the Windows prompt ("bridge setup-station --store").

create table if not exists bridge_test.enroll_tokens (
  token      text primary key,
  email      text not null,
  expires_at timestamptz not null,
  used_at    timestamptz
);
revoke all on bridge_test.enroll_tokens from public, anon, authenticated;

create or replace function public.bridge_enroll_station(p_token text, p_email text, p_password text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_tok bridge_test.enroll_tokens; v_id uuid := gen_random_uuid();
begin
  select * into v_tok from bridge_test.enroll_tokens where token = p_token for update;
  if not found or v_tok.used_at is not null or v_tok.expires_at < now() or v_tok.email <> lower(p_email) then
    raise exception 'enroll: invalid or used token';
  end if;
  if length(p_password) < 32 then raise exception 'enroll: password too short'; end if;
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', lower(p_email),
          extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}', '{"full_name":"TEST תחנת שרטוט"}', now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, jsonb_build_object('sub', v_id::text, 'email', lower(p_email)), 'email', v_id::text, now(), now(), now());
  -- What the OWNER does in the app: mark the account as the station. Minimal rights:
  -- cannot open projects, is the station, active.
  insert into projects.user_permissions (user_id, can_create_projects, is_station, active, updated_by)
  values (v_id, false, true, true, null);
  update bridge_test.enroll_tokens set used_at = now() where token = p_token;
  return v_id;
end $$;
revoke all on function public.bridge_enroll_station(text, text, text) from public, authenticated;
grant execute on function public.bridge_enroll_station(text, text, text) to anon;

-- After enrollment (done once): drop function public.bridge_enroll_station(text, text, text);
