/* =========================================================================
   앱 설정
   -------------------------------------------------------------------------
   * demoMode
     true  : 미리보기(데모) 모드. 가상 원아 3명으로만 조회됩니다.
     false : Supabase 실제 명단으로 조회합니다.
             (supabase_bus_setup.sql 을 Supabase SQL Editor에서 실행한 뒤 false로 바꿔 주세요)
   * supabaseUrl / supabaseKey : 아래 프로젝트 값 그대로 사용합니다.
   ========================================================================= */
window.BUS_CONFIG = {
  supabaseUrl: 'https://ibojuciymxbubquqglqx.supabase.co',
  supabaseKey: 'sb_publishable-f-_Mm6hsip8nSykyptkP0Q_jNvBsB3T',

  demoMode: true,

  /* 데모 모드 관리자 기본 비밀번호 (실제 배포 시에는 관리자 화면에서 꼭 변경) */
  demoPin: '123456',

  appVersion: '2026-12-03'
};
