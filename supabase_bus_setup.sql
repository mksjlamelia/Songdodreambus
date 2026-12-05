-- =========================================================================
--  인천송도꿈유아학교 · 통학차량 노선 조회  (Supabase 설정)
--  프로젝트: https://ibojuciymxbubquqglqx.supabase.co
--
--  사용 방법
--   1) Supabase 대시보드 > SQL Editor 에서 이 파일 전체를 붙여넣고 [Run]
--   2) 아래 "관리자 비밀번호" 부분의 123456 을 원하는 번호로 바꿔 쓰거나,
--      앱 관리자 화면 > 데이터 탭에서 비밀번호를 변경하세요.
--   3) 앱의 js/config.js 는 demoMode: false 로 설정되어 있으므로 SQL 실행 즉시 연결됩니다.
--      관리자(기본 123456)로 로그인하면 기본 노선 8대·정류장 사진 13장이 DB에 자동 저장됩니다.
--
--  안전 설계
--   * bus_students(유아 명단)는 anon 키로 직접 SELECT 할 수 없습니다.
--     이름 + 생년월일이 정확히 일치할 때 lookup_bus_student() 로 1건만 돌려줍니다.
--   * 명단 수정/삭제, 노선 수정은 관리자 비밀번호를 검증하는 함수로만 가능합니다.
--   * 비밀번호는 bcrypt 해시로만 저장하고, 10분에 10회 이상 틀리면 잠시 막습니다.
-- =========================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- 1. 테이블
create table if not exists public.bus_config (
  id            text primary key,
  routes        jsonb not null default '{}'::jsonb,
  stops         jsonb not null default '{}'::jsonb,
  escorts       jsonb not null default '{}'::jsonb,
  updated_at    timestamptz not null default now()
);

create table if not exists public.bus_students (
  id            text primary key,
  name          text not null,
  birth         text not null,
  class_name    text not null default '',
  am_bus        text not null default '',
  am_stop       text not null default '',
  pm_bus        text not null default '',
  pm_stop       text not null default '',
  updated_at    timestamptz not null default now(),
  -- 학부모 조회 확인 기록 (학부모 화면에서 이름+생년월일로 조회될 때마다 쌓입니다)
  view_count    integer not null default 0,
  last_viewed_at timestamptz
);

-- 이미 만들어 둔 DB에도 조회 기록 컬럼을 더합니다. (기존 원아 행은 그대로 두고 0회로 시작)
alter table public.bus_students add column if not exists view_count integer not null default 0;
alter table public.bus_students add column if not exists last_viewed_at timestamptz;

-- 관리자 비밀번호(해시)만 따로 보관 -> bus_config 는 공개해도 안전
create table if not exists public.bus_admin (
  id            text primary key,
  pin_hash      text not null,
  updated_at    timestamptz not null default now()
);

-- 비밀번호 시도 기록(무차별 대입 방지)
create table if not exists public.bus_auth_attempts (
  id            bigserial primary key,
  ok            boolean not null,
  at            timestamptz not null default now()
);

create index if not exists bus_students_name_idx on public.bus_students (lower(btrim(name)));
create index if not exists bus_students_birth_idx on public.bus_students (right(regexp_replace(birth, '[^0-9]', '', 'g'), 6));

-- ------------------------------------------------------- 2. 접근 권한 (RLS)
alter table public.bus_config         enable row level security;
alter table public.bus_students       enable row level security;
alter table public.bus_admin          enable row level security;
alter table public.bus_auth_attempts  enable row level security;

grant usage on schema public to anon, authenticated;

-- 노선/정류장/동승보호자 정보는 학부모 화면에서 읽어야 하므로 공개 읽기 허용
grant select on public.bus_config to anon, authenticated;
drop policy if exists bus_config_public_read on public.bus_config;
create policy bus_config_public_read on public.bus_config
  for select to anon, authenticated using (true);

-- 유아 명단과 관리자 정보는 직접 접근 금지 (정책을 만들지 않고 권한도 회수)
revoke all on public.bus_students      from anon, authenticated;
revoke all on public.bus_admin         from anon, authenticated;
revoke all on public.bus_auth_attempts from anon, authenticated;
revoke all on sequence public.bus_auth_attempts_id_seq from anon, authenticated;

-- ------------------------------------------------------ 3. 비밀번호 검증부
create or replace function public._bus_pin_ok(p_pin text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_ok    boolean := false;
  v_fails integer := 0;
begin
  -- 오래된 시도 기록 정리
  delete from public.bus_auth_attempts where at < now() - interval '1 day';

  select count(*) into v_fails
    from public.bus_auth_attempts
   where ok = false and at > now() - interval '10 minutes';

  if v_fails >= 10 then
    raise exception 'TOO_MANY_TRIES: 비밀번호를 여러 번 틀렸습니다. 10분 뒤에 다시 시도해 주세요.';
  end if;

  select (pin_hash = crypt(coalesce(p_pin, ''), pin_hash)) into v_ok
    from public.bus_admin where id = 'main';

  insert into public.bus_auth_attempts (ok) values (coalesce(v_ok, false));
  return coalesce(v_ok, false);
end;
$$;

-- ---------------------------------------------- 4. 학부모 조회 (단 1명만)
create or replace function public.lookup_bus_student(p_name text, p_birth text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name  text := btrim(coalesce(p_name, ''));
  v_birth text := right(regexp_replace(coalesce(p_birth, ''), '[^0-9]', '', 'g'), 6);
  v_row   public.bus_students%rowtype;
begin
  if v_name = '' or length(v_birth) < 6 then
    return null;
  end if;

  select * into v_row
    from public.bus_students s
   where btrim(s.name) = v_name
     and right(regexp_replace(s.birth, '[^0-9]', '', 'g'), 6) = v_birth
   limit 1;

  if not found then
    return null;
  end if;

  -- 조회 확인 기록: 학부모가 실제로 조회한 횟수와 마지막 조회 시각을 남깁니다.
  -- (관리자 화면의 "조회 현황"에 쓰입니다. 원아 정보는 바꾸지 않습니다.)
  update public.bus_students
     set view_count     = coalesce(view_count, 0) + 1,
         last_viewed_at = now()
   where id = v_row.id;

  -- 생년월일 자체는 돌려주지 않습니다.
  return jsonb_build_object(
    'name',       v_row.name,
    'class_name', v_row.class_name,
    'am_bus',     v_row.am_bus,
    'am_stop',    v_row.am_stop,
    'pm_bus',     v_row.pm_bus,
    'pm_stop',    v_row.pm_stop
  );
end;
$$;

-- --------------------------------------------------- 5. 관리자 기능 (RPC)
create or replace function public.admin_list_students(p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_rows jsonb;
begin
  if not public._bus_pin_ok(p_pin) then
    raise exception 'BAD_PIN: 비밀번호가 맞지 않습니다.';
  end if;

  -- view_count / last_viewed_at 은 아직 컬럼이 없는 DB에서도 깨지지 않게 감싸서 돌려줍니다.
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id',             s.id,
             'name',           s.name,
             'birth',          s.birth,
             'class_name',     s.class_name,
             'am_bus',         s.am_bus,
             'am_stop',        s.am_stop,
             'pm_bus',         s.pm_bus,
             'pm_stop',        s.pm_stop,
             'updated_at',     s.updated_at,
             'view_count',     coalesce(s.view_count, 0),
             'last_viewed_at', s.last_viewed_at
           ) order by s.class_name, s.name
         ), '[]'::jsonb)
    into v_rows
    from public.bus_students s;

  return jsonb_build_object('ok', true, 'students', v_rows);
end;
$$;

create or replace function public.admin_save_student(p_pin text, p_student jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id text := coalesce(nullif(btrim(p_student->>'id'), ''), 'stu-' || gen_random_uuid()::text);
begin
  if not public._bus_pin_ok(p_pin) then
    raise exception 'BAD_PIN: 비밀번호가 맞지 않습니다.';
  end if;

  insert into public.bus_students (id, name, birth, class_name, am_bus, am_stop, pm_bus, pm_stop, updated_at)
  values (
    v_id,
    btrim(p_student->>'name'),
    right(regexp_replace(coalesce(p_student->>'birth', ''), '[^0-9]', '', 'g'), 6),
    coalesce(p_student->>'class_name', ''),
    coalesce(p_student->>'am_bus', ''),
    coalesce(p_student->>'am_stop', ''),
    coalesce(p_student->>'pm_bus', ''),
    coalesce(p_student->>'pm_stop', ''),
    now()
  )
  on conflict (id) do update set
    name       = excluded.name,
    birth      = excluded.birth,
    class_name = excluded.class_name,
    am_bus     = excluded.am_bus,
    am_stop    = excluded.am_stop,
    pm_bus     = excluded.pm_bus,
    pm_stop    = excluded.pm_stop,
    updated_at = now();

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.admin_delete_student(p_pin text, p_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not public._bus_pin_ok(p_pin) then
    raise exception 'BAD_PIN: 비밀번호가 맞지 않습니다.';
  end if;

  delete from public.bus_students where id = p_id;
  return jsonb_build_object('ok', true, 'deleted', p_id);
end;
$$;

-- CSV/붙여넣기 일괄 등록: 이름+생년월일이 같으면 새로 넣지 않고 수정합니다.
create or replace function public.admin_bulk_save_students(p_pin text, p_students jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  item      jsonb;
  v_name    text;
  v_birth   text;
  v_id      text;
  v_count   integer := 0;
begin
  if not public._bus_pin_ok(p_pin) then
    raise exception 'BAD_PIN: 비밀번호가 맞지 않습니다.';
  end if;

  for item in select * from jsonb_array_elements(coalesce(p_students, '[]'::jsonb))
  loop
    v_name  := btrim(coalesce(item->>'name', ''));
    v_birth := right(regexp_replace(coalesce(item->>'birth', ''), '[^0-9]', '', 'g'), 6);
    continue when v_name = '' or length(v_birth) < 6;

    select s.id into v_id
      from public.bus_students s
     where lower(btrim(s.name)) = lower(v_name)
       and right(regexp_replace(s.birth, '[^0-9]', '', 'g'), 6) = v_birth
     limit 1;

    if v_id is null then
      insert into public.bus_students (id, name, birth, class_name, am_bus, am_stop, pm_bus, pm_stop, updated_at)
      values (
        'stu-' || gen_random_uuid()::text, v_name, v_birth,
        coalesce(item->>'class_name', ''),
        coalesce(item->>'am_bus', ''),
        coalesce(item->>'am_stop', ''),
        coalesce(item->>'pm_bus', ''),
        coalesce(item->>'pm_stop', ''),
        now()
      );
    else
      update public.bus_students set
        class_name = coalesce(item->>'class_name', class_name),
        am_bus     = coalesce(item->>'am_bus', am_bus),
        am_stop    = coalesce(item->>'am_stop', am_stop),
        pm_bus     = coalesce(item->>'pm_bus', pm_bus),
        pm_stop    = coalesce(item->>'pm_stop', pm_stop),
        updated_at = now()
      where id = v_id;
    end if;

    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('ok', true, 'count', v_count);
end;
$$;

create or replace function public.admin_save_config(p_pin text, p_config jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not public._bus_pin_ok(p_pin) then
    raise exception 'BAD_PIN: 비밀번호가 맞지 않습니다.';
  end if;

  insert into public.bus_config (id, routes, stops, escorts, updated_at)
  values (
    'main',
    coalesce(p_config->'routes', '{}'::jsonb),
    coalesce(p_config->'stops', '{}'::jsonb),
    coalesce(p_config->'escorts', '{}'::jsonb),
    now()
  )
  on conflict (id) do update set
    routes     = excluded.routes,
    stops      = excluded.stops,
    escorts    = excluded.escorts,
    updated_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_set_pin(p_pin text, p_new_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not public._bus_pin_ok(p_pin) then
    raise exception 'BAD_PIN: 비밀번호가 맞지 않습니다.';
  end if;
  if length(coalesce(p_new_pin, '')) < 6 then
    raise exception 'WEAK_PIN: 새 비밀번호는 6자리 이상이어야 합니다.';
  end if;

  update public.bus_admin
     set pin_hash = crypt(p_new_pin, gen_salt('bf', 10)),
         updated_at = now()
   where id = 'main';

  -- 관리자 행이 아직 없는 경우에도 바꿀 수 있게 합니다.
  if not found then
    insert into public.bus_admin (id, pin_hash)
    values ('main', crypt(p_new_pin, gen_salt('bf', 10)))
    on conflict (id) do update set
      pin_hash = excluded.pin_hash,
      updated_at = now();
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- 함수 실행 권한 (함수 안에서 비밀번호를 검증합니다)
revoke all on function public._bus_pin_ok(text) from public, anon, authenticated;
grant execute on function public.lookup_bus_student(text, text)      to anon, authenticated;
grant execute on function public.admin_list_students(text)           to anon, authenticated;
grant execute on function public.admin_save_student(text, jsonb)     to anon, authenticated;
grant execute on function public.admin_delete_student(text, text)    to anon, authenticated;
grant execute on function public.admin_bulk_save_students(text, jsonb) to anon, authenticated;
grant execute on function public.admin_save_config(text, jsonb)      to anon, authenticated;
grant execute on function public.admin_set_pin(text, text)           to anon, authenticated;

-- ------------------------------------------------------------- 6. 기본값
-- bus_config 의 노선·정류장·동승보호자는 앱이 관리자 로그인 직후 자동으로 저장합니다.
-- (빈 행만 만들어 두어 앱이 "아직 노선이 없다"를 알 수 있게 합니다.)
insert into public.bus_config (id) values ('main')
on conflict (id) do nothing;

-- 관리자 비밀번호: 아래 '123456' 을 원하는 번호로 바꿔 실행하세요.
-- (이미 만들어져 있으면 바뀌지 않습니다. 앱 관리자 화면에서도 변경할 수 있습니다.)
do $$
begin
  set local search_path = public, extensions;
  insert into public.bus_admin (id, pin_hash)
  values ('main', crypt('123456', gen_salt('bf', 10)))
  on conflict (id) do nothing;
end $$;

-- =========================================================================
-- 7. 설치 확인 (직접 실행해 보세요)
-- -------------------------------------------------------------------------
--  ① 명단이 anon 에게 직접 노출되지 않는지: 아래는 0건/권한오류가 나야 정상
--     select * from public.bus_students;            -- (SQL Editor는 관리자라 보일 수 있음)
--
--  ② 조회 함수 동작 확인 (등록한 원아가 있을 때)
--     select public.lookup_bus_student('김민준', '220315');
--
--  ③ 관리자 함수 동작 확인
--     select public.admin_list_students('123456');
-- =========================================================================
