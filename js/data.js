/* =========================================================================
   인천송도꿈유아학교 통학차량 기본 노선 데이터
   근거: 2026학년도 통학차량 등원·하원 탑승 노선 및 장소 (2026.12.2.자 기준)
        + 초록차·파랑차 등원 정류장 사진 안내(정류장 상세 위치)
   - routes의 stop 이름은 stops의 키와 같게 맞춰 두면 사진·상세위치가 자동 연결됩니다.
   - school:true 는 유치원 도착(등원) / 유치원 복귀(하원) 지점입니다.
   - 탑승인원이 0명인 정류장: pax:0 을 붙이고, 순서는 원본 노선표 순서 그대로,
     time 은 앞·뒤 정류장 사이 시간(예: '16:18~16:23')으로 적습니다.
     화면에서는 '16:18~16:23 (0명)' 처럼 표시됩니다. (2026.12.6. 원본 노선표 기준)
   - routesUpdatedAt: 이 파일의 노선이 마지막으로 바뀐 시각.
     Supabase bus_config 에 저장된 노선이 이보다 오래되면 지도는 이 파일의 노선을 씁니다.
   ========================================================================= */
window.BUS_DEFAULTS = {
  school: '인천송도꿈유아학교',
  routesUpdatedAt: '2026-12-06T11:57:00+09:00',

  /* 차량 8대 (색상은 화면 배지에 쓰는 대표색) */
  buses: [
    { id: 'red',    name: '빨강차', color: '#E23B2E', order: 1 },
    { id: 'orange', name: '주황차', color: '#EE8A3C', order: 2 },
    { id: 'yellow', name: '노랑차', color: '#F2C42B', order: 3 },
    { id: 'green',  name: '초록차', color: '#2F7D32', order: 4 },
    { id: 'blue',   name: '파랑차', color: '#1B4FD8', order: 5 },
    { id: 'purple', name: '보라차', color: '#8B4FA8', order: 6 },
    { id: 'pink',   name: '분홍차', color: '#D9548B', order: 7 },
    { id: 'gray',   name: '회색차', color: '#5F7486', order: 8 }
  ],

  /* 노선: 차량별 등원(am)/하원(pm) 정류장과 시각 */
  routes: {
    red: {
      am: [
        { stop: '롯데캐슬/롯데캐슬캠퍼스타운', time: '08:31' },
        { stop: '경인제일교회', time: '08:44' },
        { stop: '그린스케어', time: '08:53' },
        { stop: '유치원 도착', time: '09:00', school: true }
      ],
      pm: [
        { stop: '경인제일교회', time: '16:06' },
        { stop: '그린스케어', time: '16:15' },
        { stop: '롯데캐슬/롯데캐슬캠퍼스타운', time: '16:26' },
        { stop: '유치원 도착', time: '16:33', school: true }
      ]
    },
    orange: {
      am: [
        { stop: '캐슬엔해모로', time: '08:26' },
        { stop: '베르디움더퍼스트', time: '08:41' },
        { stop: '유치원 도착', time: '08:50', school: true }
      ],
      pm: [
        { stop: '베르디움더퍼스트', time: '16:09' },
        { stop: '캐슬엔해모로', time: '16:24' },
        { stop: '유치원 도착', time: '16:30', school: true }
      ]
    },
    yellow: {
      am: [
        { stop: '해모로월드뷰', time: '08:22' },
        { stop: '아메리칸타운더샵(2차)', time: '08:26' },
        { stop: '아메리칸타운아이파크(1차)', time: '08:31' },
        { stop: '글로벌파크베르디움', time: '08:45' },
        { stop: '유치원 도착', time: '08:52', school: true }
      ],
      pm: [
        { stop: '글로벌파크베르디움', time: '16:06' },
        { stop: '아메리칸타운아이파크(1차)', time: '16:14' },
        { stop: '아메리칸타운더샵(2차)', time: '16:17' },
        { stop: '해모로월드뷰', time: '16:21' },
        { stop: '유치원 도착', time: '16:33', school: true }
      ]
    },
    green: {
      am: [
        /* 원본 표 1번 - (0)명이라 08:27 퍼스트파크13·14 전에 지나갑니다 */
        { stop: '아트윈푸르지오', time: '~08:27 이전', pax: 0 },
        { stop: '퍼스트파크13·14', time: '08:27' },
        { stop: '센터니얼', time: '08:29' },
        { stop: '프라이엄뷰/마스터뷰21단지', time: '08:32' },
        { stop: '파크에비뉴/퍼스트파크15', time: '08:38' },
        /* 원본 표 6번 - (0)명, 파크에비뉴(08:38)와 센트럴시티(08:50) 사이 */
        { stop: 'SK뷰센트럴', time: '08:38~08:50', pax: 0 },
        { stop: '센트럴시티', time: '08:50' },
        { stop: '유치원 도착', time: '09:00', school: true }
      ],
      pm: [
        /* 원본 표 순서: 센트럴시티 → SK뷰센트럴 → 아트윈푸르지오 → 퍼스트파크13·14 … */
        { stop: '센트럴시티', time: '16:11' },
        { stop: 'SK뷰센트럴', time: '16:11~16:19', pax: 0 },
        { stop: '아트윈푸르지오', time: '16:11~16:19', pax: 0 },
        { stop: '퍼스트파크13·14', time: '16:19' },
        { stop: '센터니얼', time: '16:23' },
        { stop: '프라이엄뷰/마스터뷰21단지', time: '16:25' },
        { stop: '파크에비뉴/퍼스트파크15', time: '16:34' },
        { stop: '유치원 도착', time: '16:50', school: true }
      ]
    },
    blue: {
      am: [
        { stop: '성지리벨루스', time: '08:20' },
        { stop: '금호어울림/풍림아이원6', time: '08:25' },
        { stop: '풍림아이원2·3', time: '08:32' },
        { stop: '풍림아이원1', time: '08:37' },
        { stop: '풍림아이원4', time: '08:41' },
        { stop: '아이파크/한진해모로', time: '08:45' },
        { stop: '유치원 도착', time: '08:55', school: true }
      ],
      pm: [
        { stop: '성지리벨루스', time: '16:10' },
        { stop: '금호어울림/풍림아이원6', time: '16:14' },
        { stop: '풍림아이원2·3', time: '16:18' },
        /* 원본 표 4번 - (0)명, 풍림아이원2·3(16:18)와 풍림아이원4(16:23) 사이 */
        { stop: '풍림아이원1', time: '16:18~16:23', pax: 0 },
        { stop: '풍림아이원4', time: '16:23' },
        { stop: '아이파크/한진해모로', time: '16:26' },
        { stop: '유치원 도착', time: '16:39', school: true }
      ]
    },
    purple: {
      am: [
        { stop: '대경스위트리아 파크뷰', time: '08:21' },
        { stop: '더프라우2,3/푸르지오월드마크1', time: '08:25' },
        { stop: '그린워크2', time: '08:30' },
        { stop: '그린워크1·3', time: '08:32' },
        { stop: '그린워크3/푸르지오하버뷰', time: '08:34' },
        /* 원본 표 6번 - (0)명, 그린워크3(08:34)와 자이하버뷰(08:39) 사이 */
        { stop: '더샵센트럴파크1', time: '08:34~08:39', pax: 0 },
        { stop: '자이하버뷰/센트럴파크2', time: '08:39' },
        { stop: '퍼스트월드', time: '08:46' },
        { stop: '유치원 도착', time: '08:55', school: true }
      ],
      pm: [
        { stop: '퍼스트월드', time: '16:10' },
        { stop: '대경스위트리아 파크뷰', time: '16:15' },
        { stop: '더프라우2,3/푸르지오월드마크1', time: '16:20' },
        { stop: '그린워크2', time: '16:25' },
        { stop: '그린워크1·3', time: '16:26' },
        { stop: '그린워크3/푸르지오하버뷰', time: '16:27' },
        /* 원본 표 7번 - (0)명, 그린워크3(16:27)와 자이하버뷰(16:30) 사이 */
        { stop: '더샵센트럴파크1', time: '16:27~16:30', pax: 0 },
        { stop: '자이하버뷰/센트럴파크2', time: '16:30' },
        { stop: '유치원 도착', time: '16:40', school: true }
      ]
    },
    pink: {
      am: [
        { stop: '웰카운티1,2', time: '08:31' },
        { stop: '웰카운티3,4', time: '08:34' },
        { stop: '예듀프레푸르지오', time: '08:48' },
        { stop: '유치원 도착', time: '08:50', school: true }
      ],
      pm: [
        { stop: '예듀프레푸르지오', time: '16:05' },
        { stop: '웰카운티3,4', time: '16:14' },
        { stop: '웰카운티1,2', time: '16:19' },
        { stop: '유치원 도착', time: '16:34', school: true }
      ]
    },
    gray: {
      am: [
        { stop: '디에트르시그니처뷰', time: '08:31' },
        { stop: '힐스테이트송도더스카이', time: '08:33' },
        { stop: '아크베이', time: '08:37' },
        { stop: '글로벌캠퍼스푸르지오', time: '08:54' },
        { stop: '유치원 도착', time: '09:00', school: true }
      ],
      pm: [
        { stop: '글로벌캠퍼스푸르지오', time: '16:06' },
        { stop: '아크베이', time: '16:17' },
        { stop: '힐스테이트송도더스카이', time: '16:19' },
        { stop: '디에트르시그니처뷰', time: '16:24' },
        { stop: '유치원 도착', time: '16:38', school: true }
      ]
    }
  },

  /* 정류장 상세 위치 + 사진 (같은 정류장은 등·하원이 사진을 함께 씁니다) */
  stops: {
    '아트윈푸르지오':            { desc: '102동 이마트24 앞', photo: 'assets/stops/artwin.jpg' },
    '퍼스트파크13·14':           { desc: '퍼스트파크13단지 정문 인근 (GS편의점 앞)', photo: 'assets/stops/firstpark13.jpg' },
    '센터니얼':                  { desc: '정문', photo: 'assets/stops/centennial.jpg' },
    '프라이엄뷰/마스터뷰21단지':  { desc: '프라이엄뷰 20블록 후문 경로당 인근 버스정류장', photo: 'assets/stops/primview21.jpg' },
    '파크에비뉴/퍼스트파크15':    { desc: '파크에비뉴 정문 (1604동 인근)', photo: 'assets/stops/parkavenue.jpg' },
    'SK뷰센트럴':                { desc: '102동 인근 장구바이크', photo: 'assets/stops/skview.jpg' },
    '센트럴시티':                { desc: '208동 인근 버스정류장', photo: 'assets/stops/centralsity.jpg' },

    '성지리벨루스':              { desc: '피자핏 101동 인근', photo: 'assets/stops/sungji.jpg' },
    '금호어울림/풍림아이원6':     { desc: '금호어울림 후문', photo: 'assets/stops/kumho.jpg' },
    '풍림아이원2·3':             { desc: '풍림아이원 3단지 입구 (301동 인근)', photo: 'assets/stops/poongrim23.jpg' },
    '풍림아이원1':               { desc: '단지 내 111·112동 인근 P11 앞', photo: 'assets/stops/poongrim1.jpg' },
    '풍림아이원4':               { desc: '단지 내 408동 인근 (표지판 옆)', photo: 'assets/stops/poongrim4.jpg' },
    '아이파크/한진해모로':        { desc: '아이파크 정문 인근', photo: 'assets/stops/ipark.jpg' },

    '글로벌파크베르디움':         { desc: '202동 인근 버스정류장', photo: '' },

    '롯데캐슬/롯데캐슬캠퍼스타운': { desc: '', photo: '' },
    '경인제일교회':               { desc: '', photo: '' },
    '그린스케어':                 { desc: '', photo: '' },
    '캐슬엔해모로':               { desc: '', photo: '' },
    '베르디움더퍼스트':           { desc: '', photo: '' },
    '해모로월드뷰':               { desc: '', photo: '' },
    '아메리칸타운더샵(2차)':      { desc: '', photo: '' },
    '아메리칸타운아이파크(1차)':  { desc: '', photo: '' },
    '대경스위트리아 파크뷰':      { desc: '', photo: '' },
    '더프라우2,3/푸르지오월드마크1': { desc: '', photo: '' },
    '그린워크2':                  { desc: '', photo: '' },
    '그린워크1·3':                { desc: '', photo: '' },
    '그린워크3/푸르지오하버뷰':   { desc: '', photo: '' },
    '더샵센트럴파크1':            { desc: '', photo: '' },
    '자이하버뷰/센트럴파크2':     { desc: '', photo: '' },
    '퍼스트월드':                 { desc: '', photo: '' },
    '웰카운티1,2':                { desc: '', photo: '' },
    '웰카운티3,4':                { desc: '', photo: '' },
    '예듀프레푸르지오':           { desc: '', photo: '' },
    '디에트르시그니처뷰':         { desc: '', photo: '' },
    '힐스테이트송도더스카이':     { desc: '', photo: '' },
    '아크베이':                   { desc: '', photo: '' },
    '글로벌캠퍼스푸르지오':       { desc: '', photo: '' }
  },

  /* 차량별 동승보호자 (노랑차는 기존 안내장에 적힌 번호만 확인된 값) */
  escorts: {
    yellow: { name: '동승보호자', phone: '0508-4172-2093' }
  }
};

/* 데모(미리보기)용 가상 원아 - 실제 명단 아님 */
/* view_count / last_viewed_at 은 학부모 조회 확인 기록입니다(미리보기에서도 실제처럼 쌓입니다). */
window.BUS_DEMO_STUDENTS = [
  { id: 'demo-1', name: '김민준', birth: '220315', class_name: '꿈도담4반',
    am_bus: 'yellow', am_stop: '글로벌파크베르디움', pm_bus: 'yellow', pm_stop: '글로벌파크베르디움',
    view_count: 0, last_viewed_at: null },
  { id: 'demo-2', name: '이서연', birth: '220714', class_name: '꿈나래3반',
    am_bus: 'green', am_stop: '센트럴시티', pm_bus: 'green', pm_stop: '파크에비뉴/퍼스트파크15',
    view_count: 0, last_viewed_at: null },
  { id: 'demo-3', name: '박도윤', birth: '211128', class_name: '꿈도담4반',
    am_bus: 'blue', am_stop: '풍림아이원2·3', pm_bus: '', pm_stop: '',
    view_count: 0, last_viewed_at: null },
  { id: 'demo-4', name: '최하윤', birth: '210309', class_name: '꿈도담4반',
    am_bus: 'red', am_stop: '경인제일교회', pm_bus: '도보하원', pm_stop: '',
    view_count: 0, last_viewed_at: null }
];
