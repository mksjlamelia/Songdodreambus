-- =========================================================================
--  인천송도꿈유아학교 · 통학차량 노선 조회
--  [추가 기능] 학부모 조회 확인 기록 (조회 횟수 · 마지막 조회 시각)
--  프로젝트: https://ibojuciymxbubquqglqx.supabase.co
--
--  ▶ 이 파일은 이미 supabase_bus_setup.sql 을 실행해 명단을 쓰고 있는 DB에
--    "조회 기록" 기능만 더하는 안전한 추가 SQL 입니다.
--     * 기존 원아 명단(bus_students)의 행은 하나도 지우거나 바꾸지 않습니다.
--     * 컬럼만 더하고 함수 두 개(lookup_bus_student, admin_list_students)를
--       새 버전으로 바꿔 넣습니다. 이름·생년월일·차량·정류장 값은 그대로입니다.
--     * 여러 번 실행해도 결과가 같습니다(이미 있으면 건너뜀).
--
--  ▶ 사용 방법
--    1) Supabase 대시보드 > SQL Editor 에서 이 파일 전체를 붙여넣고 [Run]
--    2) 맨 아래 "설치 확인" 결과에서 명단 수가 그대로인지 확인
--    3) 앱 관리자 화면 > 유아 명단 탭 위에 [조회 현황] 막대가 보이면 완료
--       (실행 전에도 앱은 그대로 동작하고, 그동안 모든 원아가 "미조회"로 보입니다)
-- =========================================================================

-- ---------------------------------------------------------------- 1. 컬럼
-- 조회 기록을 담을 칸을 더합니다. 기존 원아 행은 0회 / 조회 없음으로 채워집니다.
alter table public.bus_students add column if not exists view_count integer not null default 0;
alter table public.bus_students add column if not exists last_viewed_at timestamptz;

-- 이전에 일부만 실행되어 빈 값이 생겼을 때만 채워 넣습니다(값이 있는 행은 건드리지 않음).
update public.bus_students set view_count = 0 where view_count is null;

comment on column public.bus_students.view_count is '학부모 화면에서 이름+생년월일로 조회된 횟수';
comment on column public.bus_students.last_viewed_at is '학부모 화면에서 마지막으로 조회된 시각';

-- ------------------------------------------- 2. 학부모 조회 (조회 기록 남기기)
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
  -- (원아 정보 자체는 바꾸지 않습니다.)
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

-- ------------------------------------ 3. 관리자 명단 (조회 기록도 함께 돌려주기)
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

  -- view_count / last_viewed_at 은 컬럼이 없더라도 깨지지 않게 감싸서 돌려줍니다.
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

-- ---------------------------------------------------- 4. 함수 실행 권한 확인
grant execute on function public.lookup_bus_student(text, text) to anon, authenticated;
grant execute on function public.admin_list_students(text)      to anon, authenticated;

-- =========================================================================
-- 5. 설치 확인 — 아래 두 줄을 따로 선택해 실행해 보세요.
-- -------------------------------------------------------------------------
--  ① 원아 명단이 그대로인지 (기대: 8명, 이름·반이 이전과 같음)
--     select count(*) as 원아수 from public.bus_students;
--     select name, class_name, coalesce(view_count, 0) as 조회횟수, last_viewed_at
--       from public.bus_students order by class_name, name;
--
--  ② 조회 기록이 쌓이는지 (원아 한 명의 실제 이름·생년월일 6자리로 한 번만 확인)
--     select public.lookup_bus_student('원아이름', '220101');   -- ← 실제 원아 이름·생년월일 6자리로 바꿔 실행
--     → 다시 ①의 두 번째 쿼리를 실행하면 그 원아의 조회횟수가 1 늘어 있습니다.
--     (이 확인도 실제 조회 1회로 기록되니, 나중에 그 원아의 조회횟수가 1 더 높게 보여도 그대로 두시면 됩니다.)
-- =========================================================================
