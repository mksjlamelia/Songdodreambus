/* =========================================================================
   인천송도꿈유아학교 통학차량 기본 노선 데이터
   근거: 2027학년도 인천송도꿈유치원 전체 통학차량 예상 노선도(1차) — 2026.12.16. 수령
        (등원 TABLE 0 · 하원 TABLE 1, 차량 8대 정류장 순서와 상세 탑승 위치)
   - routes의 stop 이름은 stops의 키와 같게 맞춰 두면 사진·상세위치가 자동 연결됩니다.
   - school:true 는 유치원 도착(등원) / 유치원 복귀(하원) 지점입니다.
   - 1차 예상 노선도에는 정류장별 출발·도착 시각이 아직 없고 차량별 총 소요시간(분)과
     거리(km)만 있습니다. 그래서 route의 time 은 빈 값('')으로 두고,
     차량별 소요시간·거리는 routeMeta 에 적습니다.
     (화면에서는 시각 자리에 '시간 미정'/'시각 미정'으로 표시되고,
      차량 운행 25분 · 8km 처럼 소요시간을 함께 보여 줍니다)
   - routesUpdatedAt: 이 파일의 노선이 마지막으로 바뀐 시각.
     Supabase bus_config 에 저장된 노선이 이보다 오래되면 지도는 이 파일의 노선을 씁니다.
   ========================================================================= */
window.BUS_DEFAULTS = {
  school: '인천송도꿈유아학교',
  routesUpdatedAt: '2026-12-16T21:30:00+09:00',
  routesNotice: '2027학년도 1차 예상 노선 (2026.12.16. 기준) · 정류장별 시각은 추후 안내',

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

  /* 노선: 차량별 등원(am)/하원(pm) 정류장 순서 (2027학년도 1차 예상 노선도) */
  routes: {
    red: {
      am: [
        { stop: '롯데캐슬/롯데캐슬캠퍼스타운', time: '' },
        { stop: '베르디움더퍼스트', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ],
      pm: [
        { stop: '베르디움더퍼스트', time: '' },
        { stop: '롯데캐슬/롯데캐슬캠퍼스타운', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ]
    },
    orange: {
      am: [
        { stop: '캐슬앤해모로', time: '' },
        { stop: '글로벌파크베르디움', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ],
      pm: [
        { stop: '글로벌파크베르디움', time: '' },
        { stop: '캐슬앤해모로', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ]
    },
    yellow: {
      am: [
        { stop: '해모로월드뷰', time: '' },
        { stop: '아메리칸타운더샵(2차)', time: '' },
        { stop: '아메리칸타운아이파크(1차)', time: '' },
        { stop: '에듀포레푸르지오', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ],
      pm: [
        { stop: '에듀포레푸르지오', time: '' },
        { stop: '해모로월드뷰', time: '' },
        { stop: '아메리칸타운아이파크(1차)', time: '' },
        { stop: '아메리칸타운더샵(2차)', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ]
    },
    green: {
      am: [
        { stop: '아트윈푸르지오', time: '' },
        { stop: '퍼스트파크13·14', time: '' },
        { stop: '센터니얼', time: '' },
        { stop: '프라임뷰/마스터뷰21블록', time: '' },
        { stop: '더샵마스터뷰22·23블록', time: '' },
        { stop: '파크에비뉴/퍼스트파크15', time: '' },
        { stop: 'SK뷰센트럴', time: '' },
        { stop: '센트럴시티', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ],
      pm: [
        { stop: '센트럴시티', time: '' },
        { stop: 'SK뷰센트럴', time: '' },
        { stop: '아트윈푸르지오', time: '' },
        { stop: '퍼스트파크13·14', time: '' },
        { stop: '센터니얼', time: '' },
        { stop: '프라임뷰/마스터뷰21블록', time: '' },
        { stop: '더샵마스터뷰22·23블록', time: '' },
        { stop: '파크에비뉴/퍼스트파크15', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ]
    },
    blue: {
      am: [
        { stop: '풍림아이원2·3', time: '' },
        { stop: '위드프리상뜨주상복합/풍림아이원1', time: '' },
        { stop: '풍림아이원4', time: '' },
        { stop: '성지리벨루스', time: '' },
        { stop: '아이파크/한진해모로', time: '' },
        { stop: '금호어울림/풍림아이원6', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ],
      pm: [
        { stop: '풍림아이원2·3', time: '' },
        { stop: '위드프리상뜨주상복합/풍림아이원1', time: '' },
        { stop: '풍림아이원4', time: '' },
        { stop: '성지리벨루스', time: '' },
        { stop: '아이파크/한진해모로', time: '' },
        { stop: '금호어울림/풍림아이원6', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ]
    },
    purple: {
      am: [
        { stop: '대경스위트리아 파크뷰', time: '' },
        { stop: '더프라우2·3/푸르지오월드마크1', time: '' },
        { stop: '더샵엑스포10단지', time: '' },
        { stop: '그린워크2', time: '' },
        { stop: '그린워크1·3', time: '' },
        { stop: '그린워크3/푸르지오하버뷰', time: '' },
        { stop: '더샵센트럴파크1', time: '' },
        { stop: '자이하버뷰/센트럴파크2', time: '' },
        { stop: '퍼스트월드', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ],
      pm: [
        { stop: '퍼스트월드', time: '' },
        { stop: '대경스위트리아 파크뷰', time: '' },
        { stop: '더프라우2·3/푸르지오월드마크1', time: '' },
        { stop: '더샵엑스포10단지', time: '' },
        { stop: '그린워크2', time: '' },
        { stop: '그린워크1·3', time: '' },
        { stop: '그린워크3/푸르지오하버뷰', time: '' },
        { stop: '더샵센트럴파크1', time: '' },
        { stop: '자이하버뷰/센트럴파크2', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ]
    },
    pink: {
      am: [
        { stop: '웰카운티1·2', time: '' },
        { stop: '웰카운티3·4', time: '' },
        { stop: '그린스퀘어', time: '' },
        { stop: '경인제일교회', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ],
      pm: [
        { stop: '경인제일교회', time: '' },
        { stop: '그린스퀘어', time: '' },
        { stop: '웰카운티3·4', time: '' },
        { stop: '웰카운티1·2', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ]
    },
    gray: {
      am: [
        { stop: '디에트르시그니처뷰', time: '' },
        { stop: '힐스테이트송도더스카이', time: '' },
        { stop: '더샵송도아크베이', time: '' },
        { stop: '글로벌캠퍼스푸르지오', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ],
      pm: [
        { stop: '글로벌캠퍼스푸르지오', time: '' },
        { stop: '더샵송도아크베이', time: '' },
        { stop: '힐스테이트송도더스카이', time: '' },
        { stop: '디에트르시그니처뷰', time: '' },
        { stop: '유치원 도착', time: '', school: true }
      ]
    }
  },

  /* 차량별 총 운행 소요시간(분) · 거리(km) — 1차 예상 노선도 비고 */
  routeMeta: {
    red:    { am: { minutes: 25, km: 8 },  pm: { minutes: 30, km: 8 } },
    orange: { am: { minutes: 25, km: 7 },  pm: { minutes: 35, km: 7 } },
    yellow: { am: { minutes: 25, km: 8 },  pm: { minutes: 30, km: 8 } },
    green:  { am: { minutes: 45, km: 18 }, pm: { minutes: 45, km: 18 } },
    blue:   { am: { minutes: 32, km: 15 }, pm: { minutes: 35, km: 14 } },
    purple: { am: { minutes: 45, km: 18 }, pm: { minutes: 48, km: 18 } },
    pink:   { am: { minutes: 25, km: 13 }, pm: { minutes: 35, km: 13 } },
    gray:   { am: { minutes: 25, km: 12 }, pm: { minutes: 30, km: 12 } }
  },

  /* 정류장 상세 위치 + 사진 (같은 정류장은 등·하원이 사진을 함께 씁니다)
     desc 뒤 괄호는 하원 때 위치가 다른 경우입니다. */
  stops: {
    '아트윈푸르지오':            { desc: '102동 이마트24 앞', photo: 'assets/stops/artwin.jpg' },
    '퍼스트파크13·14':           { desc: '퍼스트파크13단지 정문 인근 (GS편의점 앞)', photo: 'assets/stops/firstpark13.jpg' },
    '센터니얼':                  { desc: '정문', photo: 'assets/stops/centennial.jpg' },
    '프라임뷰/마스터뷰21블록':    { desc: '프라임뷰 20블록 후문 경로당 인근 버스정류장', photo: 'assets/stops/primview21.jpg' },
    '더샵마스터뷰22·23블록':      { desc: '서문 인근', photo: '' },
    '파크에비뉴/퍼스트파크15':    { desc: '파크애비뉴 정문 (1604동 인근)', photo: 'assets/stops/parkavenue.jpg' },
    'SK뷰센트럴':                { desc: '102동 인근 짱구바이크 (하원은 102동 인근 의쥬얼리 앞)', photo: 'assets/stops/skview.jpg' },
    '센트럴시티':                { desc: '208동 인근 버스정류장', photo: 'assets/stops/centralsity.jpg' },

    '성지리벨루스':              { desc: '112동 인근', photo: 'assets/stops/sungji.jpg' },
    '금호어울림/풍림아이원6':     { desc: '풍림아이원 6단지 후문', photo: 'assets/stops/kumho.jpg' },
    '풍림아이원2·3':             { desc: '풍림아이원 3단지 입구 (301동 인근)', photo: 'assets/stops/poongrim23.jpg' },
    '위드프리상뜨주상복합/풍림아이원1': { desc: '풍림아이원 102동 인근', photo: 'assets/stops/poongrim1.jpg' },
    '풍림아이원4':               { desc: '풍림아이원4단지 입구 (406동 인근)', photo: 'assets/stops/poongrim4.jpg' },
    '아이파크/한진해모로':        { desc: '한진해모로 후문 인근', photo: 'assets/stops/ipark.jpg' },

    '롯데캐슬/롯데캐슬캠퍼스타운': { desc: '롯데캐슬캠퍼스타운 106동 어린이승강장 인근 (하원은 롯데캐슬 106동 버스정류장 인근)', photo: '' },
    '베르디움더퍼스트':           { desc: '호반1차 104동 인근 버스정류장', photo: '' },
    '캐슬앤해모로':               { desc: 'GATE A 인근 버스정류장 (하원은 GATE B 인근)', photo: '' },
    '글로벌파크베르디움':         { desc: '호반2차 202동 인근 버스정류장', photo: '' },
    '해모로월드뷰':               { desc: '어린이승하차대기소 앞 (남문 부근)', photo: '' },
    '아메리칸타운더샵(2차)':      { desc: 'GS편의점 송도아메리칸타운더샵점 앞', photo: '' },
    '아메리칸타운아이파크(1차)':  { desc: '교촌치킨(송도캠퍼스타운점) 앞', photo: '' },
    '에듀포레푸르지오':           { desc: '206동 인근 버스정류장', photo: '' },
    '대경스위트리아 파크뷰':      { desc: '치킨마루 앞', photo: '' },
    '더프라우2·3/푸르지오월드마크1': { desc: '더프라우2 202동 인근 버스정류장 (오르카 앞)', photo: '' },
    '더샵엑스포10단지':           { desc: '정문 인근 (컨벤시아대로42번길 쪽)', photo: '' },
    '그린워크2':                  { desc: '정문 (1102동 인근 승하차대기소)', photo: '' },
    '그린워크1·3':                { desc: '그린워크3차 1702동 인근', photo: '' },
    '그린워크3/푸르지오하버뷰':   { desc: '그린워크3차 정문 (1801동 인근)', photo: '' },
    '더샵센트럴파크1':            { desc: '동문 센트럴파크부동산 앞', photo: '' },
    '자이하버뷰/센트럴파크2':     { desc: '동문 태양부동산 앞', photo: '' },
    '퍼스트월드':                 { desc: 'H동 동문 근처 버스정류장 (하원은 G동 상가 선일금고 앞)', photo: '' },
    '웰카운티1·2':                { desc: '212동 인근 육교 아래', photo: '' },
    '웰카운티3·4':                { desc: '웰카운티3단지 301동 인근', photo: '' },
    '그린스퀘어':                 { desc: '104동 인근 버스정류장', photo: '' },
    '경인제일교회':               { desc: '경인제일교회 앞 (하원은 길 건너 자동크리넷 앞)', photo: '' },
    '디에트르시그니처뷰':         { desc: '102동 앞 버스정류장', photo: '' },
    '힐스테이트송도더스카이':     { desc: '부동산 다름 앞 버스정류장 (하원은 백억 힐스카이부동산 앞)', photo: '' },
    '더샵송도아크베이':           { desc: '맘스테이션 (하원은 송도의아침부동산 인근)', photo: '' },
    '글로벌캠퍼스푸르지오':       { desc: '202동 상가 세탁수선 앞 버스정류장', photo: '' }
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
    am_bus: 'yellow', am_stop: '해모로월드뷰', pm_bus: 'yellow', pm_stop: '해모로월드뷰',
    view_count: 0, last_viewed_at: null },
  { id: 'demo-2', name: '이서연', birth: '220714', class_name: '꿈나래3반',
    am_bus: 'green', am_stop: '센트럴시티', pm_bus: 'green', pm_stop: '파크에비뉴/퍼스트파크15',
    view_count: 0, last_viewed_at: null },
  { id: 'demo-3', name: '박도윤', birth: '211128', class_name: '꿈도담4반',
    am_bus: 'blue', am_stop: '풍림아이원2·3', pm_bus: '', pm_stop: '',
    view_count: 0, last_viewed_at: null },
  { id: 'demo-4', name: '최하윤', birth: '210309', class_name: '꿈도담4반',
    am_bus: 'red', am_stop: '롯데캐슬/롯데캐슬캠퍼스타운', pm_bus: '도보하원', pm_stop: '',
    view_count: 0, last_viewed_at: null }
];
