/* =========================================================================
   앱 설정
   -------------------------------------------------------------------------
   * demoMode
     false : Supabase 실제 명단으로 조회합니다. (2026-12-03 부터 기본)
     true  : 미리보기(데모) 모드. 가상 원아 4명으로만 조회됩니다.
             주소 뒤에 ?demo=1 을 붙여도 미리보기로 열립니다.
   * supabaseUrl / supabaseKey
     새 공개 키(sb_publishable_...)는 apikey 헤더로만 인증합니다.
     Authorization: Bearer 헤더는 보내지 않습니다. (app.js 참고)
   ========================================================================= */
window.BUS_CONFIG = {
  supabaseUrl: 'https://ibojuciymxbubquqglqx.supabase.co',
  supabaseKey: 'sb_publishable_f-_Mm6hsip8nSykyptkP0Q_jNvBsB3T',

  demoMode: false,

  /* 데모 모드 관리자 기본 비밀번호 (실제 배포 시에는 관리자 화면에서 꼭 변경) */
  demoPin: '123456',

  /* 오프라인 등으로 내장 엑셀 라이브러리를 못 읽을 때만 쓰는 예비 주소 */
  xlsxCdn: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',

  appVersion: '20261225g (통학차량 탑승안내 시스템 · 데이터 초기화 3종 · 사진 화질 상향 · 도보하원 안내 간소화)'
};
