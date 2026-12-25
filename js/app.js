/* =========================================================================
   인천송도꿈유아학교 · 통학차량 탑승안내 시스템
   - 학부모: 이름 + 생년월일 6자리 -> 등·하원 카드
   - 선생님: 관리자 비밀번호 -> 유아 명단 / 차량·노선 관리
   * 인앱 브라우저 호환을 위해 ES5 문법(문자열 연결, function)만 사용합니다.
   ========================================================================= */
(function () {
  'use strict';

  var CFG = window.BUS_CONFIG || {};
  var DEFAULTS = window.BUS_DEFAULTS;
  var DEMO_SEED = window.BUS_DEMO_STUDENTS || [];
  var P = window.BUS_PARSE;

  var LS = {
    config: 'kkum-bus.config.v1',
    students: 'kkum-bus.students.v1',
    pin: 'kkum-bus.pin.v1'
  };

  /* 주소 뒤에 ?demo=1 을 붙이면 실제 DB 대신 샘플로 미리보기 */
  function previewRequested() {
    return /[?&]demo=1(?:&|$)/.test(String(window.location.search || ''));
  }

  var state = {
    mode: (CFG.demoMode || previewRequested()) ? 'demo' : 'supabase',
    config: null,
    pin: null,
    students: [],
    editingId: null,
    activeBus: 'red',
    lastStudent: null,
    configLoaded: false,
    remoteConfigEmpty: false,
    configError: null,
    seeding: false,
    routePreview: null,
    photoUndo: null,
    photoBusy: false,
    scopePrompt: null,  /* 공유 정류장 적용 범위 선택 모달에서 기다리는 수정 내용 */
    stuFilter: 'all',  /* 유아 명단 필터: all | none(미조회) | done(조회 완료) */
    resetKind: null,   /* 초기화 확인 모달에서 기다리는 대상: students | routes | all */
    resetBusy: false   /* 초기화 실행 중에는 모달을 닫거나 다시 실행하지 않음 */
  };

  /* ---------------------------------------------------------------- util */
  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function norm(s) {
    return String(s == null ? '' : s).replace(/\s+/g, '').replace(/[·・.]/g, '·').toLowerCase();
  }
  /* 정류장 이름의 옛 표기를 지금 표기로 맞춥니다.
     (명단·서버에 옛 이름이 남아 있어도 같은 정류장으로 찾도록
      js/stop_coords.js 의 alias 목록과 같은 내용으로 맞춰 둡니다) */
  var STOP_ALIAS = [
    ['리벤루스', '리벨루스'],
    ['프라이엄뷰', '프라임뷰'],
    ['마스터뷰21단지', '마스터뷰21블록'],
    ['마스터뷰22·23', '더샵마스터뷰22·23'],
    ['예듀프레', '에듀포레'],
    ['그린스케어', '그린스퀘어'],
    ['캐슬엔', '캐슬앤'],
    ['파크애비뉴', '파크에비뉴'],
    ['아크베이', '더샵송도아크베이'],
    ['풍림아이원1', '위드프리상뜨주상복합/풍림아이원1'],
    ['웰카운티1,2', '웰카운티1·2'],
    ['웰카운티3,4', '웰카운티3·4'],
    ['더프라우2,3', '더프라우2·3'],
    ['더샾', '더샵']
  ];
  /* 관리자 화면·엑셀에서 정류장 이름을 바꾼 기록(옛 이름 → 새 이름).
     stops 의 예약 키(#renames)에 함께 저장해 두고, 학부모 명단·지도 좌표 등
     옛 이름이 남아 있는 곳에서도 새 정류장을 찾는 데 씁니다. */
  var RENAME_KEY = '#renames';
  /* 노선·사진을 의도적으로 비운 상태 표시. stops 에 이 표시가 있으면
     앱의 기본 노선(data.js)의 정류장 사진·상세위치를 다시 채우지 않습니다. */
  var CLEARED_KEY = '#cleared';
  function hasOwn(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function renameMap() {
    var st = state.config && state.config.stops;
    var r = st && st[RENAME_KEY];
    return (r && typeof r === 'object') ? r : {};
  }
  function stopNorm(s) {
    var v = norm(s), i, a, b, rm = renameMap(), k, pass, hit;
    /* 이름을 바꾼 정류장의 옛 이름이면 새 이름으로 맞춥니다 (예: 센터니얼 → 센터니어, 여러 번 바뀐 경우는 이어 따라감) */
    for (pass = 0; pass < 5; pass++) {
      hit = false;
      for (k in rm) {
        if (hasOwn(rm, k) && norm(k) === v && rm[k]) { v = norm(rm[k]); hit = true; break; }
      }
      if (!hit) break;
    }
    for (i = 0; i < STOP_ALIAS.length; i++) {
      a = norm(STOP_ALIAS[i][0]);
      b = norm(STOP_ALIAS[i][1]);
      /* 이미 지금 표기로 적혀 있으면(예: 위드프리상뜨주상복합/풍림아이원1) 건너뜁니다 */
      if (!a || a === b || v.indexOf(a) < 0) continue;
      if (b && v.indexOf(b) > -1) continue;
      v = v.split(a).join(b);
    }
    return v;
  }
  function digits(s) { return String(s == null ? '' : s).replace(/[^0-9]/g, ''); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function readLS(key, fallback) {
    try {
      var v = window.localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) { return fallback; }
  }
  function writeLS(key, val) {
    try { window.localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { return false; }
  }

  function isIndividual(busId) {
    if (P && P.isIndividualValue) return P.isIndividualValue(busId);
    var v = norm(busId);
    return !v || v === 'individual' || v === '개별' || v === '-';
  }

  /* 차량 미탑승 문구: 엑셀에 적은 그대로(도보하원 등), 없으면 '개별 하원' */
  function individualLabel(busId, period) {
    var shown = P && P.individualLabel ? P.individualLabel(busId) : '';
    if (shown) return shown;
    return '개별 ' + (period === 'am' ? '등원' : '하원');
  }

  /* 차량 색 위에 읽히는 글자색 (밝은 노랑차는 어두운 글자) */
  function inkFor(color) {
    var m = String(color || '').match(/^#?([0-9a-f]{6})$/i);
    if (!m) return '#FFFFFF';
    var n = parseInt(m[1], 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    function lin(c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    var L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    return (L + 0.05) / 0.05 > 4.5 ? '#1B2430' : '#FFFFFF';
  }

  function softFor(color) {
    var m = String(color || '').match(/^#?([0-9a-f]{6})$/i);
    if (!m) return 'transparent';
    var n = parseInt(m[1], 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',0.13)';
  }

  /* "831" "08:31" "8시31분" -> "08:31" (parse.js 와 같은 규칙) */
  function normalizeTime(v) {
    if (P && P.normalizeTime) return P.normalizeTime(v);
    return String(v == null ? '' : v).trim();
  }

  /* '16:18~16:23' 처럼 구간으로 적힌 시각의 첫 시각('16:18')만 꺼냅니다 */
  function firstHhmm(t) {
    var m = String(t == null ? '' : t).match(/(\d{1,2})\s*:\s*(\d{1,2})/);
    if (!m) return String(t == null ? '' : t).trim();
    var h = parseInt(m[1], 10), mi = parseInt(m[2], 10);
    if (isNaN(h) || isNaN(mi)) return String(t).trim();
    return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
  }

  /* ------------------------------------------------------ 조회 확인 기록 */
  /* 아직 Supabase 에 view_count 컬럼을 넣기 전(마이그레이션 SQL 실행 전)에도
     명단이 깨지지 않도록 항상 0 / null 로 안전하게 다룹니다. */
  function viewCountOf(stu) {
    var n = parseInt(stu && stu.view_count, 10);
    return isFinite(n) && n > 0 ? n : 0;
  }
  function viewedAtOf(stu) {
    var v = stu && stu.last_viewed_at;
    if (!v) return null;
    var d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  /* ISO 문자열 -> MM/DD HH:MM (이 기기 시간대) */
  function fmtViewedAt(stu) {
    var d = viewedAtOf(stu);
    if (!d) return '';
    return p2(d.getMonth() + 1) + '/' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }
  function viewBadgeHTML(stu) {
    var n = viewCountOf(stu);
    if (!n) return '<span class="view-badge is-none">미조회</span>';
    var at = fmtViewedAt(stu);
    return '<span class="view-badge is-done">조회 ' + n + '회' + (at ? ' (' + esc(at) + ')' : '') + '</span>';
  }

  /* --------------------------------------------------------------- config */
  /* DB 저장본 시각과 js/data.js 의 노선 시각을 비교합니다.
     (Postgres 는 2026-12-03T22:45:20.89795+00:00 처럼 소수점을 길게 돌려줍니다) */
  function parseTs(s) {
    var v = String(s == null ? '' : s).trim();
    if (!v) return NaN;
    var m = v.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,9}))?\s*(Z|[+-]\d{2}:?\d{2})?$/i);
    if (!m) return Date.parse(v);
    var tz = m[8] || '+09:00';
    if (/^[+-]\d{4}$/.test(tz)) tz = tz.slice(0, 3) + ':' + tz.slice(3);
    if (/^z$/i.test(tz)) tz = 'Z';
    var ms = m[7] ? (m[7] + '000').slice(0, 3) : '000';
    var iso = m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + (m[6] || '00') + '.' + ms + tz;
    var t = Date.parse(iso);
    return isNaN(t) ? Date.parse(v) : t;
  }
  /* 서버 저장본보다 js/data.js 의 노선이 더 새로운가 */
  function fileRoutesNewer(dbAt) {
    var mine = parseTs(DEFAULTS && DEFAULTS.routesUpdatedAt);
    var db = parseTs(dbAt);
    if (isNaN(mine) || isNaN(db)) return false;
    return mine > db;
  }

  function mergeConfig(base, saved) {
    var out = clone(base);
    if (!saved || typeof saved !== 'object') return out;
    /* 앱의 노선 파일(data.js)이 서버 저장본보다 새 노선도인가 */
    var fileNewer = !!(saved.updated_at && fileRoutesNewer(saved.updated_at));
    if (saved.routes && Object.keys(saved.routes).length) {
      /* 서버 저장본이 앱에 들어 있는 노선(data.js)보다 오래되었으면 앱의 최신 노선을 씁니다.
         관리자 화면에서 노선을 저장하면 서버 시각이 더 최근이 되어 서버 노선을 씁니다. */
      if (!saved.updated_at || !fileNewer) out.routes = saved.routes;
    }
    if (saved.stops) {
      /* 관리자가 노선·사진을 비운 저장본이면 기본 정류장(사진·상세위치)을 다시 채우지 않습니다 */
      if (hasOwn(saved.stops, CLEARED_KEY)) out.stops = {};
      for (var k in saved.stops) {
        if (!Object.prototype.hasOwnProperty.call(saved.stops, k)) continue;
        if (k === RENAME_KEY || k === CLEARED_KEY) { out.stops[k] = saved.stops[k]; continue; }
        var sv = saved.stops[k];
        if (!sv || typeof sv !== 'object') continue;
        out.stops[k] = mergeStopEntry(out.stops[k], sv, fileNewer);
      }
      /* 이름을 바꾼 정류장(#renames)의 옛 칸이 기본값(data.js)에 남아 있으면 지웁니다 */
      var rm0 = out.stops[RENAME_KEY];
      if (rm0 && typeof rm0 === 'object') {
        for (var rk0 in rm0) {
          if (hasOwn(rm0, rk0) && rm0[rk0] && hasOwn(out.stops, rk0) && hasOwn(out.stops, rm0[rk0])) delete out.stops[rk0];
        }
      }
    }
    if (saved.escorts) out.escorts = saved.escorts;
    if (saved.buses && saved.buses.length === 8) out.buses = saved.buses;
    return out;
  }

  /* 정류장 한 곳(공통 + 범위별 variants) 합치기.
     사진: 관리자 화면에서 올린 data:… 사진을 살립니다.
     상세위치: 앱 노선 파일(data.js)이 더 새로우면 그 노선도에 적힌 위치를 씁니다. */
  function mergeStopPair(bv, sv, fileNewer) {
    bv = bv || {}; sv = sv || {};
    var photo = (sv.photo && sv.photo.indexOf('data:') === 0) ? sv.photo : (bv.photo || sv.photo || '');
    var desc = (fileNewer && bv.desc) ? bv.desc : (sv.desc || bv.desc || '');
    return { desc: desc || '', photo: photo || '' };
  }
  function mergeStopEntry(bv, sv, fileNewer) {
    var out = mergeStopPair(bv, sv, fileNewer);
    var bvar = (bv && bv.variants && typeof bv.variants === 'object') ? bv.variants : {};
    var svar = (sv && sv.variants && typeof sv.variants === 'object') ? sv.variants : {};
    var keys = {}, k, has = false;
    for (k in bvar) if (hasOwn(bvar, k)) keys[k] = 1;
    for (k in svar) if (hasOwn(svar, k)) keys[k] = 1;
    var vars = {};
    for (k in keys) {
      if (!hasOwn(keys, k)) continue;
      var m = mergeStopPair(bvar[k], svar[k], fileNewer);
      if (m.desc || m.photo) { vars[k] = m; has = true; }
    }
    if (has) out.variants = vars;
    return out;
  }

  function getBus(busId) {
    var list = state.config.buses, i;
    for (i = 0; i < list.length; i++) {
      if (list[i].id === busId) return list[i];
    }
    return { id: busId, name: busId || '차량', color: '#8A97A8' };
  }

  function busByName(name) {
    var v = norm(name), list = state.config.buses, i, b;
    if (!v) return null;
    for (i = 0; i < list.length; i++) {
      b = list[i];
      if (norm(b.name) === v || norm(b.id) === v) return b;
      if (norm(b.name.replace(/차$/, '')) === v) return b;
    }
    return null;
  }

  function stopInfo(name) {
    var key = stopKey(name);
    var s = state.config.stops[key];
    if (!s) { s = { desc: '', photo: '' }; state.config.stops[key] = s; }
    return s;
  }
  /* 같은 정류장의 다른 표기가 저장돼 있으면 그 키를 씁니다. */
  function stopKey(name) {
    var rm = renameMap(), k;
    /* 이름을 바꾼 정류장의 옛 이름이면 새 이름 칸을 씁니다 */
    for (k in rm) {
      if (hasOwn(rm, k) && norm(k) === norm(name) && rm[k] && rm[k] !== name && state.config.stops[rm[k]]) return rm[k];
    }
    if (hasOwn(state.config.stops, name)) return name;
    var n = stopNorm(name);
    for (k in state.config.stops) {
      if (k === RENAME_KEY || k === CLEARED_KEY) continue;
      if (hasOwn(state.config.stops, k) && stopNorm(k) === n) return k;
    }
    return name;
  }

  /* ------------------------------------------- 정류장 범위별 사진·상세위치
     stops[이름] = { desc, photo, variants?: {
       'am'|'pm'                    : 등원·하원 따로
       '<차량id>'                   : 차량별로 따로
       '<차량id>.am'|'<차량id>.pm'  : 차량+등/하원 따로
     } }
     찾는 순서: 차량+등/하원 → 등/하원 → 차량 → 공통 */
  function parseVariantKey(vkey) {
    var p = String(vkey || '').split('.');
    if (p.length === 2) return { busId: p[0], period: p[1] };
    if (vkey === 'am' || vkey === 'pm') return { busId: '', period: vkey };
    return { busId: vkey || '', period: '' };
  }
  function periodKo(period) { return period === 'am' ? '등원' : (period === 'pm' ? '하원' : ''); }
  function scopeLabelOf(vkey) {
    if (!vkey) return '공통';
    var q = parseVariantKey(vkey), parts = [];
    if (q.busId) parts.push(getBus(q.busId).name);
    if (q.period) parts.push(periodKo(q.period));
    return parts.join('·');
  }
  function ownVariant(rec, vkey) {
    return (rec && vkey && rec.variants && typeof rec.variants === 'object') ? rec.variants[vkey] : null;
  }
  function variantCount(rec) {
    if (!rec || !rec.variants || typeof rec.variants !== 'object') return 0;
    var n = 0, k;
    for (k in rec.variants) {
      if (!hasOwn(rec.variants, k)) continue;
      var v = rec.variants[k];
      if (v && (v.desc || v.photo)) n++;
    }
    return n;
  }
  /* 상세위치(desc)가 범위별로 다르게 저장된 가지 수 */
  function descVariantCount(rec) {
    if (!rec || !rec.variants || typeof rec.variants !== 'object') return 0;
    var n = 0, k;
    for (k in rec.variants) if (hasOwn(rec.variants, k) && rec.variants[k] && rec.variants[k].desc) n++;
    return n;
  }
  function photoPvThumb(url) {
    return '<img class="photo-pv-thumb" src="' + esc(url) + '" alt="">';
  }
  function pruneVariant(rec, vkey) {
    if (!rec || !rec.variants) return;
    var v = rec.variants[vkey];
    if (v && !v.desc && !v.photo) delete rec.variants[vkey];
    var any = false, k;
    for (k in rec.variants) if (hasOwn(rec.variants, k)) { any = true; break; }
    if (!any) delete rec.variants;
  }
  function setVariantField(rec, vkey, field, value) {
    value = value || '';
    if (!vkey) { rec[field] = value; return; }
    if (!rec.variants || typeof rec.variants !== 'object') rec.variants = {};
    if (!rec.variants[vkey]) rec.variants[vkey] = { desc: '', photo: '' };
    rec.variants[vkey][field] = value;
    pruneVariant(rec, vkey);
  }
  function clearVariantField(rec, vkey, field) {
    if (!vkey) { rec[field] = ''; return; }
    var v = ownVariant(rec, vkey);
    if (!v) return;
    v[field] = '';
    pruneVariant(rec, vkey);
  }
  function deleteVariant(rec, vkey) {
    if (!rec || !rec.variants || !vkey) return;
    delete rec.variants[vkey];
    pruneVariant(rec, vkey);
  }
  /* 정류장 이름 + 차량·방향에 맞는 사진·상세위치 (없으면 공통 값으로 채웁니다) */
  function resolveStop(name, busId, period) {
    var rec = stopInfo(name);
    var out = { desc: '', photo: '', descFrom: '', photoFrom: '', rec: rec };
    var keys = [];
    if (busId && period) keys.push(busId + '.' + period);
    if (period) keys.push(period);
    if (busId) keys.push(busId);
    var i, v;
    for (i = 0; i < keys.length; i++) {
      v = ownVariant(rec, keys[i]);
      if (!v) continue;
      if (!out.desc && v.desc) { out.desc = v.desc; out.descFrom = keys[i]; }
      if (!out.photo && v.photo) { out.photo = v.photo; out.photoFrom = keys[i]; }
    }
    if (!out.desc && rec.desc) { out.desc = rec.desc; out.descFrom = 'common'; }
    if (!out.photo && rec.photo) { out.photo = rec.photo; out.photoFrom = 'common'; }
    return out;
  }
  /* 이 차량·등원/하원 줄에 지금 적용되는 가장 좁은 전용 범위 키 (없으면 '' = 공통) */
  function governingKey(name, busId, period) {
    var rec = state.config.stops[stopKey(name)];
    return (P && P.governingStopScope) ? P.governingStopScope(rec, busId, period) : '';
  }
  /* 이 정류장 이름이 쓰이는 곳들: ['green.am', 'green.pm', ...] */
  function stopUseKeys(name) {
    var n = stopNorm(name), out = [], seen = {};
    var routes = state.config.routes || {}, id, pi, list, i, e, k;
    var periods = ['am', 'pm'];
    for (id in routes) {
      if (!hasOwn(routes, id)) continue;
      for (pi = 0; pi < 2; pi++) {
        list = routes[id][periods[pi]] || [];
        for (i = 0; i < list.length; i++) {
          e = list[i];
          if (!e || e.school || !e.stop) continue;
          if (stopNorm(e.stop) !== n) continue;
          k = id + '.' + periods[pi];
          if (!seen[k]) { seen[k] = 1; out.push(k); }
        }
      }
    }
    return out;
  }
  /* 공유 정류장이면 적용 범위 선택지 키 목록 (단독이면 [''] 하나) */
  function scopeKeysFor(name, busId, period) {
    var uses = stopUseKeys(name);
    if (P && P.scopeChoiceKeys) return P.scopeChoiceKeys(uses, busId, period);
    return uses.length <= 1 ? [''] : ['', busId + '.' + period];
  }
  /* 범위 하나에 사진·상세위치 넣기/지우기 (vkey 가 '' 면 공통) */
  function setStopPhoto(name, vkey, url) {
    var rec = stopInfo(name);
    if (vkey) setVariantField(rec, vkey, 'photo', url || '');
    else rec.photo = url || '';
  }
  function getOwnStopPhoto(name, vkey) {
    var rec = stopInfo(name);
    if (!vkey) return rec.photo || '';
    var v = ownVariant(rec, vkey);
    return (v && v.photo) || '';
  }
  function applyStopDesc(name, vkey, value) {
    var rec = stopInfo(name);
    value = value || '';
    if (!vkey) { rec.desc = value; return; }
    /* 비우거나 공통과 같게 두면 전용 설정을 지우고 공통 값을 따릅니다 */
    if (!value || value === (rec.desc || '')) clearVariantField(rec, vkey, 'desc');
    else setVariantField(rec, vkey, 'desc', value);
  }
  function applyStopPhotoScoped(name, vkey, url) {
    var rec = stopInfo(name);
    url = url || '';
    if (!vkey) { rec.photo = url; return; }
    if (url) setVariantField(rec, vkey, 'photo', url);
    else clearVariantField(rec, vkey, 'photo');
  }
  function writeStopField(name, vkey, field, value) {
    if (field === 'desc') applyStopDesc(name, vkey, value);
    else applyStopPhotoScoped(name, vkey, value);
  }

  function routeOf(busId, period) {
    var r = state.config.routes[busId];
    if (!r) return [];
    return (period === 'am' ? r.am : r.pm) || [];
  }

  function findStopEntry(list, stopName) {
    var n = stopNorm(stopName), i;
    for (i = 0; i < list.length; i++) {
      if (!list[i].school && stopNorm(list[i].stop) === n) return list[i];
    }
    return null;
  }

  /* 명단에 적힌 정류장 이름을 노선의 지금 표기로 바꿔 보여 줍니다. */
  function shownStopName(busId, period, stopName) {
    var e = findStopEntry(routeOf(busId, period), stopName);
    return e ? e.stop : stopName;
  }

  /* ------------------------------------------------------------- supabase */
  function sbBase() { return String(CFG.supabaseUrl || '').replace(/\/+$/, ''); }

  function sbRequest(path, opts) {
    opts = opts || {};
    var key = String(CFG.supabaseKey || '');
    var headers = {
      'apikey': key,
      'Content-Type': 'application/json'
    };
    /* sb_publishable_... 새 공개 키는 apikey 헤더로만 인증합니다.
       (Authorization: Bearer 를 붙이면 401 이 납니다)
       예전 방식(eyJ... JWT) 키를 넣은 경우에만 Bearer 를 함께 보냅니다. */
    if (key.indexOf('sb_publishable_') !== 0 && key.indexOf('sb_secret_') !== 0) {
      headers['Authorization'] = 'Bearer ' + key;
    }

    var fetchOpts = {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    };
    /* 노선을 저장한 직후 새로고침했을 때 휴대폰 브라우저가 예전 응답을 보여 주지 않도록 */
    if (!opts.method || opts.method === 'GET') fetchOpts.cache = 'no-store';

    return fetch(sbBase() + path, fetchOpts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
        if (!res.ok) {
          var d = data || {};
          var err = new Error(d.message || d.hint || d.details || ('HTTP ' + res.status));
          err.status = res.status;
          err.code = d.code || '';
          err.payload = data;
          throw err;
        }
        return data;
      });
    });
  }

  function sbRpc(fn, args) {
    return sbRequest('/rest/v1/rpc/' + fn, { method: 'POST', body: args || {} });
  }

  /* --------------------------------------------------------- 오류 안내문 */
  function errText(err) {
    return String((err && (err.message || err.hint || err.details)) || '');
  }
  function isKeyInvalid(err) {
    return !!err && err.status === 401 && /api key/i.test(errText(err));
  }
  function isSetupMissing(err) {
    if (!err) return false;
    if (/PGRST20[25]/i.test(String(err.code || ''))) return true;
    return /could not find the (function|table)|schema cache|undefined (table|function)|does not exist/i.test(errText(err));
  }
  function isNetworkError(err) {
    return /failed to fetch|networkerror|load failed|network request failed/i.test(errText(err));
  }

  function friendlyError(err) {
    if (isKeyInvalid(err)) return 'Supabase 키가 맞지 않아요. js/config.js의 supabaseKey 값을 확인해 주세요.';
    if (isSetupMissing(err)) return '아직 Supabase 준비(SQL 실행)가 끝나지 않았어요. supabase_bus_setup.sql을 실행한 뒤 다시 시도해 주세요.';
    if (isNetworkError(err)) return '인터넷 연결을 확인해 주세요.';
    var m = errText(err) || '알 수 없는 오류';
    if (/BAD_PIN/i.test(m)) return '비밀번호가 맞지 않아요.';
    if (/TOO_MANY_TRIES/i.test(m)) return '비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 시도해 주세요.';
    if (/WEAK_PIN/i.test(m)) return '새 비밀번호는 6자리 이상이어야 해요.';
    return m;
  }

  function loadRemoteConfig() {
    return sbRequest('/rest/v1/bus_config?id=eq.main&select=routes,stops,escorts,updated_at')
      .then(function (rows) {
        var row = rows && rows[0];
        state.configLoaded = true;
        state.configError = null;
        state.remoteConfigEmpty = !row || !row.routes || !Object.keys(row.routes).length;
        state.config = mergeConfig(DEFAULTS, row || null);
        if ($('admin-app') && !$('admin-app').hidden) { updateSeedBox(); renderBusChips(); renderRoutes(); }
        maybeSeedConfig();
      })
      .catch(function (err) {
        state.configLoaded = false;
        state.remoteConfigEmpty = false;
        state.configError = err;
        console.warn('[bus] 원격 설정을 불러오지 못해 기본 노선으로 표시합니다.', err);
      });
  }

  /* ---------------------------------------------------------------- store */
  var Store = {
    listStudents: function (pin) {
      if (state.mode === 'demo') {
        return Promise.resolve(clone(state.students));
      }
      return sbRpc('admin_list_students', { p_pin: pin }).then(function (d) {
        return (d && d.students) || [];
      });
    },
    saveStudent: function (pin, stu) {
      if (state.mode === 'demo') {
        var i, found = false;
        for (i = 0; i < state.students.length; i++) {
          if (state.students[i].id === stu.id) {
            /* 수정해도 조회 기록은 남겨 둡니다. */
            stu.view_count = viewCountOf(state.students[i]);
            stu.last_viewed_at = state.students[i].last_viewed_at || null;
            state.students[i] = stu;
            found = true;
          }
        }
        if (!found) {
          stu.view_count = viewCountOf(stu);
          state.students.push(stu);
        }
        writeLS(LS.students, state.students);
        return Promise.resolve({ ok: true });
      }
      return sbRpc('admin_save_student', { p_pin: pin, p_student: stu });
    },
    deleteStudent: function (pin, id) {
      if (state.mode === 'demo') {
        state.students = state.students.filter(function (s) { return s.id !== id; });
        writeLS(LS.students, state.students);
        return Promise.resolve({ ok: true });
      }
      return sbRpc('admin_delete_student', { p_pin: pin, p_id: id });
    },
    bulkSave: function (pin, list) {
      if (state.mode === 'demo') {
        var i, j, merged = state.students.slice();
        for (i = 0; i < list.length; i++) {
          var hit = -1;
          for (j = 0; j < merged.length; j++) {
            if (norm(merged[j].name) === norm(list[i].name) &&
                digits(merged[j].birth).slice(-6) === digits(list[i].birth).slice(-6)) { hit = j; break; }
          }
          if (hit >= 0) {
            list[i].id = merged[hit].id;
            /* 명단을 다시 올려도 그 원아의 조회 기록(횟수·시각)은 유지합니다. */
            list[i].view_count = viewCountOf(merged[hit]);
            list[i].last_viewed_at = merged[hit].last_viewed_at || null;
            merged[hit] = list[i];
          } else {
            list[i].view_count = 0;
            list[i].last_viewed_at = null;
            merged.push(list[i]);
          }
        }
        state.students = merged;
        writeLS(LS.students, state.students);
        return Promise.resolve({ ok: true, count: list.length });
      }
      return sbRpc('admin_bulk_save_students', { p_pin: pin, p_students: list });
    },
    saveConfig: function (pin, cfg) {
      if (state.mode === 'demo') {
        /* 데모에 저장한 시각을 함께 남겨, 나중에 앱의 노선 파일(data.js)이 더 새로우면
           옛 데모 노선 대신 새 노선도를 보여 줍니다. */
        cfg.updated_at = new Date().toISOString();
        if (!writeLS(LS.config, cfg)) {
          return Promise.reject(new Error('브라우저 저장 공간이 부족해요. 사진 수를 줄이거나 JSON으로 백업해 주세요.'));
        }
        return Promise.resolve({ ok: true });
      }
      writeLS(LS.config, cfg);
      return sbRpc('admin_save_config', {
        p_pin: pin,
        p_config: { routes: cfg.routes, stops: cfg.stops, escorts: cfg.escorts }
      });
    },
    checkPin: function (pin) {
      if (state.mode === 'demo') {
        var saved = readLS(LS.pin, CFG.demoPin || '123456');
        return Promise.resolve(String(pin) === String(saved));
      }
      return Store.listStudents(pin).then(function () { return true; })
        .catch(function (err) {
          if (isKeyInvalid(err) || isSetupMissing(err)) throw err; /* 안내가 필요한 연결 오류 */
          if (/TOO_MANY_TRIES/i.test(errText(err))) throw err;   /* 잠금 안내 */
          if (err && (err.status === 400 || err.status === 401 || err.status === 403)) return false;
          throw err;
        });
    },
    setPin: function (pin, newPin) {
      if (state.mode === 'demo') {
        writeLS(LS.pin, newPin);
        return Promise.resolve({ ok: true });
      }
      return sbRpc('admin_set_pin', { p_pin: pin, p_new_pin: newPin });
    }
  };

  /* -------------------------------------------------------------- lookup */
  function showFormMsg(text, kind) {
    var el = $('form-msg');
    if (!text) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.className = 'msg' + (kind === 'err' ? ' err' : '');
    el.textContent = text;
  }

  function doLookup() {
    var name = $('in-name').value.trim();
    var birth = digits($('in-birth').value);

    showFormMsg('');
    if (!name) { showFormMsg('유아 이름을 입력해 주세요.', 'err'); $('in-name').focus(); return; }
    if (birth.length !== 6) {
      showFormMsg('생년월일 6자리를 입력해 주세요. (예: 220514)', 'err');
      $('in-birth').focus();
      return;
    }

    var btn = $('lookup-btn');
    btn.disabled = true;
    btn.textContent = '조회 중…';

    var job;
    if (state.mode === 'demo') {
      job = new Promise(function (resolve) {
        var i, hit = null;
        for (i = 0; i < state.students.length; i++) {
          var s = state.students[i];
          if (norm(s.name) === norm(name) && digits(s.birth).slice(-6) === birth) { hit = s; break; }
        }
        /* 데모(미리보기)에서도 실제 DB 처럼 조회 횟수·마지막 조회 시각을 남깁니다. */
        if (hit) {
          hit.view_count = viewCountOf(hit) + 1;
          hit.last_viewed_at = new Date().toISOString();
          writeLS(LS.students, state.students);
        }
        resolve(hit);
      });
    } else {
      job = sbRpc('lookup_bus_student', { p_name: name, p_birth: birth });
    }

    job.then(function (stu) {
      btn.disabled = false;
      btn.textContent = '조회하기';
      if (!stu) {
        $('result').hidden = true;
        showFormMsg('입력하신 이름과 생년월일로 등록된 정보를 찾지 못했어요.\n생년월일 6자리를 다시 확인하시고, 계속 안 되면 담임선생님께 알려 주세요.', 'err');
        return;
      }
      state.lastStudent = stu;
      renderResult(stu);
      showFormMsg('');
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = '조회하기';
      console.error('[bus] 조회 실패', err);
      var m = '조회 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.';
      if (isKeyInvalid(err)) {
        m = '지금은 명단 조회를 할 수 없어요(연결 설정 확인 필요). 담임선생님께 알려 주세요.';
      } else if (isSetupMissing(err)) {
        m = '아직 명단 연결(Supabase SQL)이 완료되지 않았어요. 담임선생님께 알려 주세요.';
      } else if (isNetworkError(err)) {
        m = '인터넷 연결을 확인하고 다시 시도해 주세요.';
      } else if (err && err.status === 401) {
        m = '지금은 명단 조회를 할 수 없어요. 담임선생님께 알려 주세요.';
      }
      showFormMsg(m, 'err');
    });
  }

  /* -------------------------------------------------------------- render */
  function busBadge(bus) {
    return '<span class="bus" style="--bus:' + esc(bus.color) + ';--bus-ink:' + esc(inkFor(bus.color)) + '">' +
      '<span class="bus-ico" aria-hidden="true">🚌</span>' + esc(bus.name) + '</span>';
  }

  function rideCard(stu, period) {
    var busId = period === 'am' ? stu.am_bus : stu.pm_bus;
    var stopName = period === 'am' ? stu.am_stop : stu.pm_stop;
    var label = period === 'am' ? '등원' : '하원';
    var isAm = period === 'am';
    var none = isIndividual(busId);
    var accent = none ? '#C9D3E0' : getBus(busId).color;
    var html = '';

    html += '<article class="ride ' + period + (none ? ' ride-individual' : '') + '"' +
      ' style="--bus:' + esc(accent) + ';--bus-soft:' + esc(none ? 'transparent' : softFor(accent)) + '">';
    html += '<div class="ride-head"><span class="period">' +
      (isAm ? '☀️' : '🌙') + ' ' + label + '</span>';

    if (none) {
      var walkLabel = individualLabel(busId, period);
      html += '<span class="bus is-none" style="--bus:#DCE3ED;--bus-ink:#39465A">차량 미이용</span>';
      html += '</div>';
      html += '<div class="individual-box"><span class="emoji" aria-hidden="true">🚶</span>' +
        '<span class="individual-label">' + esc(walkLabel) + '</span></div>';
      html += '<div class="school-line">' + label +
        '은 차량을 타지 않습니다. 정확한 시간은 담임선생님께 확인해 주세요.</div>';
      html += '</article>';
      return html;
    }

    var bus = getBus(busId);
    var list = routeOf(busId, period);
    var entry = findStopEntry(list, stopName);
    /* 명단에 옛 표기가 남아 있으면 노선의 지금 표기로 보여 줍니다. */
    var shownStop = entry ? entry.stop : stopName;
    /* 이 유아의 차량·방향(등원/하원) 전용 사진·상세위치가 있으면 우선, 없으면 공통 */
    var info = resolveStop(shownStop || stopName, busId, period);
    var time = entry && entry.time ? entry.time : '';
    var escort = state.config.escorts[busId] || {};
    var phone = digits(escort.phone);

    html += busBadge(bus) + '</div>';

    html += '<div class="time-wrap">';
    html += '<span class="time' + (time ? '' : ' is-tbd') + '">' + (time ? esc(time) : '시간 미정') + '</span>';
    if (time) html += '<span class="time-unit">' + (isAm ? '탑승' : '하차') + '</span>';
    html += '</div>';

    html += '<div class="stop-name">' + esc(shownStop || '정류장 미지정') + '</div>';
    if (info.desc) html += '<div class="stop-desc">' + esc(info.desc) + '</div>';

    if (info.photo) {
      html += '<button class="stop-photo" type="button" data-photo="' + esc(info.photo) + '"' +
        ' data-caption="' + esc((shownStop || '') + (info.desc ? ' · ' + info.desc : '')) + '">' +
        '<img src="' + esc(info.photo) + '" alt="' + esc(shownStop) + ' 정류장 사진" loading="lazy">' +
        '<span class="photo-tag">사진 크게 보기</span></button>';
    }

    if (phone) {
      html += '<a class="call" href="tel:' + esc(phone) + '">' +
        '<span aria-hidden="true">📞</span>' +
        '<span class="call-num">' + esc(escort.phone) + '</span>' +
        '<span class="call-label">' + esc(escort.name || '동승보호자') + '</span></a>';
    } else {
      html += '<div class="call is-off">동승보호자 연락처는 원에서 안내드립니다</div>';
    }

    if (stopName && !entry) {
      html += '<div class="school-line">등록된 노선에서 이 정류장을 찾지 못했어요. 담임선생님께 알려 주세요.</div>';
    }

    html += '</article>';
    return html;
  }

  function renderResult(stu) {
    var html = '';
    html += '<div class="student-head">';
    html += '<span class="student-name">' + esc(stu.name) + '</span>';
    if (stu.class_name) html += '<span class="student-class">' + esc(stu.class_name) + '</span>';
    html += '</div>';
    html += rideCard(stu, 'am');
    html += rideCard(stu, 'pm');

    var box = $('result');
    box.innerHTML = html;
    box.hidden = false;
    if (box.scrollIntoView) {
      window.setTimeout(function () {
        box.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }

  /* --------------------------------------------------------- photo modal */
  function openPhoto(src, caption) {
    $('photo-img').src = src;
    $('photo-img').alt = caption || '정류장 사진';
    $('photo-cap').textContent = caption || '';
    $('photo-modal').hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closePhoto() {
    $('photo-modal').hidden = true;
    $('photo-img').src = '';
    document.body.style.overflow = '';
  }

  /* ---------------------------------------------------------------- admin */
  function openAdmin() {
    $('admin').hidden = false;
    document.body.style.overflow = 'hidden';
    if (state.pin) {
      $('admin-login').hidden = true;
      $('admin-app').hidden = false;
      refreshAdmin();
    } else {
      $('admin-login').hidden = false;
      $('admin-app').hidden = true;
      $('admin-pin').value = '';
      $('admin-pin-msg').hidden = true;
    }
  }
  function closeAdmin() {
    if (state.resetBusy) return;
    if ($('reset-modal') && !$('reset-modal').hidden) closeResetPrompt();
    $('admin').hidden = true;
    document.body.style.overflow = '';
  }

  function login() {
    var pin = $('admin-pin').value.trim();
    var msg = $('admin-pin-msg');
    if (!pin) { msg.hidden = false; msg.className = 'msg err'; msg.textContent = '비밀번호를 입력해 주세요.'; return; }

    var btn = $('admin-login-btn');
    btn.disabled = true;
    btn.textContent = '확인 중…';

    Store.checkPin(pin).then(function (ok) {
      btn.disabled = false;
      btn.textContent = '들어가기';
      if (!ok) {
        msg.hidden = false; msg.className = 'msg err';
        msg.textContent = '비밀번호가 맞지 않아요.';
        return;
      }
      state.pin = pin;
      $('admin-login').hidden = true;
      $('admin-app').hidden = false;
      refreshAdmin();
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = '들어가기';
      msg.hidden = false; msg.className = 'msg err';
      msg.textContent = friendlyError(err) +
        (isSetupMissing(err) ? '\n(Supabase SQL Editor에서 supabase_bus_setup.sql 전체를 한 번 실행해 주세요.)' : '');
    });
  }

  function refreshAdmin() {
    $('data-mode').textContent = state.mode === 'demo'
      ? '현재 미리보기(데모) 모드입니다. 실제 명단 연결 전이라 이 브라우저에만 저장됩니다.'
      : (state.configError
        ? 'Supabase에 아직 연결하지 못했어요. 아래 [Supabase 연결 확인]을 눌러 이유를 확인해 주세요.'
        : 'Supabase 실제 명단에 연결되어 있습니다.');
    loadStudents();
    renderBusChips();
    renderRoutes();
    updateSeedBox();
    maybeSeedConfig();
  }

  /* ---- 기본 노선 DB 초기화 ---- */
  function showRouteMsg(text, kind) {
    var el = $('route-msg');
    el.hidden = !text;
    el.className = 'msg' + (kind === 'err' ? ' err' : kind === 'ok' ? ' ok' : '');
    el.textContent = text || '';
  }

  function updateSeedBox() {
    var box = $('route-seed-wrap');
    if (!box) return;
    box.hidden = !(state.mode === 'supabase' && state.remoteConfigEmpty);
  }

  /* DB에 노선이 하나도 없으면 관리자 로그인 직후 기본 노선을 자동 저장합니다. */
  function maybeSeedConfig() {
    if (state.mode !== 'supabase' || !state.pin) return;
    if (!state.configLoaded || !state.remoteConfigEmpty) return;
    seedDefaultConfig(false);
  }

  function seedDefaultConfig(manual) {
    if (state.mode !== 'supabase') {
      showRouteMsg('미리보기 모드에서는 이 브라우저에만 저장됩니다.', '');
      return;
    }
    if (!state.pin) { showRouteMsg('관리자 비밀번호로 들어온 뒤 저장할 수 있어요.', 'err'); return; }
    if (state.seeding) return;

    state.seeding = true;
    showRouteMsg('기본 노선 8대·정류장 사진 13장을 DB에 저장하는 중…', '');
    Store.saveConfig(state.pin, DEFAULTS).then(function () {
      state.seeding = false;
      state.remoteConfigEmpty = false;
      state.config = mergeConfig(DEFAULTS, null);
      updateSeedBox();
      renderBusChips();
      renderRoutes();
      showRouteMsg('기본 노선을 DB에 저장했어요. 이제 학부모 화면에도 노선이 보입니다.', 'ok');
    }).catch(function (err) {
      state.seeding = false;
      showRouteMsg('기본 노선을 DB에 저장하지 못했어요. ' + friendlyError(err), 'err');
    });
    void manual;
  }

  /* ---- 유아 명단 ---- */
  function loadStudents() {
    Store.listStudents(state.pin).then(function (list) {
      state.students = list || [];
      renderStudents();
    }).catch(function (err) {
      $('stu-list').innerHTML = '<p class="msg err">명단을 불러오지 못했어요. ' + esc(friendlyError(err)) + '</p>';
    });
  }

  function renderStudents() {
    var q = norm($('stu-search').value);
    var all = state.students || [];

    /* ---- 조회 현황 요약 (검색·필터와 무관하게 전체 기준) ---- */
    var doneCount = 0;
    all.forEach(function (s) { if (viewCountOf(s)) doneCount++; });
    var noneCount = all.length - doneCount;
    var pct = all.length ? Math.round(doneCount / all.length * 100) : 0;

    $('view-summary-text').textContent = doneCount + ' / ' + all.length + '명 (' + pct + '%)';
    $('view-bar-fill').style.width = pct + '%';
    var bar = $('view-bar');
    bar.setAttribute('aria-valuenow', String(pct));
    bar.setAttribute('aria-valuetext', all.length + '명 중 ' + doneCount + '명 조회');
    $('cnt-all').textContent = all.length;
    $('cnt-none').textContent = noneCount;
    $('cnt-done').textContent = doneCount;

    var filter = state.stuFilter || 'all';
    Array.prototype.forEach.call(document.querySelectorAll('#stu-filters .view-filter'), function (b) {
      b.className = 'view-filter' + (b.getAttribute('data-filter') === filter ? ' is-on' : '');
    });

    var list = all.filter(function (s) {
      if (filter === 'none' && viewCountOf(s)) return false;
      if (filter === 'done' && !viewCountOf(s)) return false;
      return !q || norm(s.name).indexOf(q) >= 0 || norm(s.class_name).indexOf(q) >= 0;
    });

    var html = '';
    list.forEach(function (s) {
      var am = isIndividual(s.am_bus) ? individualLabel(s.am_bus, 'am') :
        (getBus(s.am_bus).name + ' · ' + (shownStopName(s.am_bus, 'am', s.am_stop) || '정류장 없음'));
      var pm = isIndividual(s.pm_bus) ? individualLabel(s.pm_bus, 'pm') :
        (getBus(s.pm_bus).name + ' · ' + (shownStopName(s.pm_bus, 'pm', s.pm_stop) || '정류장 없음'));
      html += '<div class="stu-item">';
      html += '<div class="stu-line1"><span class="stu-name">' + esc(s.name) + '</span>' +
        '<span class="stu-meta">' + esc(s.birth) + '</span>' +
        (s.class_name ? '<span class="stu-meta">' + esc(s.class_name) + '</span>' : '') +
        viewBadgeHTML(s) + '</div>';
      html += '<div class="stu-line2">등원 ' + esc(am) + '<br>하원 ' + esc(pm) + '</div>';
      html += '<div class="stu-actions">' +
        '<button class="btn" type="button" data-edit="' + esc(s.id) + '">수정</button>' +
        '<button class="btn" type="button" data-del="' + esc(s.id) + '">삭제</button></div>';
      html += '</div>';
    });
    if (!list.length) {
      if (filter === 'none' && all.length) html = '<p class="hint">미조회 원아가 없습니다. 모든 원아가 조회를 마쳤어요.</p>';
      else if (filter === 'done') html = '<p class="hint">아직 조회한 원아가 없습니다. 학부모님이 링크로 조회하면 여기에 표시됩니다.</p>';
      else if (!all.length) html = '<p class="hint">등록된 유아가 없습니다. [+ 추가]나 [엑셀·CSV 일괄 등록]으로 시작하세요.</p>';
      else html = '<p class="hint">찾는 원아가 없습니다. 이름을 다시 확인해 주세요.</p>';
    }

    $('stu-list').innerHTML = html;
    var countText = '전체 ' + all.length + '명 · 조회 ' + doneCount + '명 · 미조회 ' + noneCount + '명';
    if (list.length !== all.length) countText += ' · 지금 보이는 ' + list.length + '명';
    $('stu-count').textContent = countText;
  }

  function busOptions(selected, period) {
    var walk = period === 'pm' ? ['도보하원', '직접하원'] : ['도보등원', '직접등원'];
    var html = '<option value="">개별 (차량 미이용)</option>';
    walk.forEach(function (w) {
      html += '<option value="' + esc(w) + '"' + (w === selected ? ' selected' : '') + '>' + esc(w) + '</option>';
    });
    state.config.buses.forEach(function (b) {
      html += '<option value="' + esc(b.id) + '"' + (b.id === selected ? ' selected' : '') + '>' +
        esc(b.name) + '</option>';
    });
    /* 엑셀에서 적은 다른 표기(개별하원·없음 등)도 그대로 보이게 */
    if (selected && html.indexOf('value="' + esc(selected) + '"') < 0) {
      var shown = (P && P.individualLabel ? P.individualLabel(selected) : '') || selected;
      html += '<option value="' + esc(selected) + '" selected>' + esc(shown) + '</option>';
    }
    return html;
  }

  function stopOptions(busId, selected) {
    var html = '<option value="">정류장 선택</option>';
    if (isIndividual(busId)) return html;
    routeOf(busId, 'am').forEach(function (e) {
      if (e.school) return;
      html += '<option value="' + esc(e.stop) + '"' + (stopNorm(e.stop) === stopNorm(selected) ? ' selected' : '') + '>' +
        esc(e.stop) + '</option>';
    });
    // 하원에만 있는 정류장도 선택할 수 있게
    routeOf(busId, 'pm').forEach(function (e) {
      if (e.school) return;
      if (findStopEntry(routeOf(busId, 'am'), e.stop)) return;
      html += '<option value="' + esc(e.stop) + '"' + (stopNorm(e.stop) === stopNorm(selected) ? ' selected' : '') + '>' +
        esc(e.stop) + '</option>';
    });
    if (selected && html.indexOf('value="' + esc(selected) + '"') < 0) {
      html += '<option value="' + esc(selected) + '" selected>' + esc(selected) + '</option>';
    }
    return html;
  }

  function openEditor(stu) {
    state.editingId = stu ? stu.id : null;
    $('stu-editor-title').textContent = stu ? '유아 수정' : '유아 추가';
    $('f-name').value = stu ? stu.name : '';
    $('f-birth').value = stu ? stu.birth : '';
    $('f-class').value = stu ? stu.class_name : '';
    $('f-am-bus').innerHTML = busOptions(stu ? stu.am_bus : '', 'am');
    $('f-pm-bus').innerHTML = busOptions(stu ? stu.pm_bus : '', 'pm');
    $('f-am-stop').innerHTML = stopOptions(stu ? stu.am_bus : '', stu ? stu.am_stop : '');
    $('f-pm-stop').innerHTML = stopOptions(stu ? stu.pm_bus : '', stu ? stu.pm_stop : '');
    $('stu-editor-msg').hidden = true;
    $('stu-editor').hidden = false;
    $('f-name').focus();
  }

  function saveStudentFromEditor() {
    var name = $('f-name').value.trim();
    var birth = digits($('f-birth').value);
    var msg = $('stu-editor-msg');
    if (!name) { msg.hidden = false; msg.textContent = '이름을 입력해 주세요.'; return; }
    if (birth.length !== 6) { msg.hidden = false; msg.textContent = '생년월일 6자리를 입력해 주세요.'; return; }
    if (!isIndividual($('f-am-bus').value) && !$('f-am-stop').value) { msg.hidden = false; msg.textContent = '등원정류장을 골라 주세요. (없으면 차량·노선에서 먼저 추가)'; return; }
    if (!isIndividual($('f-pm-bus').value) && !$('f-pm-stop').value) { msg.hidden = false; msg.textContent = '하원정류장을 골라 주세요. (없으면 차량·노선에서 먼저 추가)'; return; }

    var stu = {
      id: state.editingId || ('stu-' + Date.now() + '-' + Math.floor(Math.random() * 1000)),
      name: name,
      birth: birth,
      class_name: $('f-class').value.trim(),
      am_bus: $('f-am-bus').value,
      am_stop: isIndividual($('f-am-bus').value) ? '' : $('f-am-stop').value,
      pm_bus: $('f-pm-bus').value,
      pm_stop: isIndividual($('f-pm-bus').value) ? '' : $('f-pm-stop').value
    };

    Store.saveStudent(state.pin, stu).then(function () {
      $('stu-editor').hidden = true;
      loadStudents();
    }).catch(function (err) {
      msg.hidden = false;
      msg.textContent = '저장하지 못했어요. ' + ((err && err.message) || '');
    });
  }

  /* ---- 엑셀 / CSV 일괄 등록 ---- */
  function showCsvMsg(text, kind) {
    var el = $('csv-msg');
    el.hidden = !text;
    el.className = 'msg' + (kind === 'err' ? ' err' : kind === 'ok' ? ' ok' : '');
    el.textContent = text || '';
  }

  function csvCell(v) {
    v = String(v == null ? '' : v);
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }

  /* SheetJS 는 필요할 때만 불러옵니다(내장 파일 우선, 없으면 CDN). */
  function ensureXlsx(cb) {
    if (window.XLSX) { cb(true); return; }
    var sources = ['vendor/xlsx.full.min.js?v=20261205a', CFG.xlsxCdn];
    var i = 0;
    function next() {
      if (window.XLSX) { cb(true); return; }
      if (i >= sources.length || !sources[i]) { cb(false); return; }
      var s = document.createElement('script');
      s.src = sources[i++];
      s.onload = function () { if (window.XLSX) cb(true); else next(); };
      s.onerror = function () { if (s.parentNode) s.parentNode.removeChild(s); next(); };
      document.head.appendChild(s);
    }
    next();
  }

  function parseOpts() {
    return {
      resolveBus: function (name) {
        var b = busByName(name);
        return b ? b.id : '';
      },
      isIndividual: isIndividual,
      nameOf: function (id) { return getBus(id).name; },
      findStop: function (busId, period, stopName) {
        return !!findStopEntry(routeOf(busId, period), stopName);
      }
    };
  }

  /* 엑셀에서 저장한 CSV 는 CP949(euc-kr)일 때가 많아 두 가지로 읽어 봅니다. */
  function decodeText(buf) {
    var bytes = new Uint8Array(buf), text = '', i;
    if (window.TextDecoder) {
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch (e) {
        try { text = new TextDecoder('euc-kr').decode(bytes); }
        catch (e2) { text = new TextDecoder('utf-8').decode(bytes); }
      }
    } else {
      /* 아주 오래된 브라우저용 UTF-8 해석 */
      var bin = '';
      for (i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      try { text = decodeURIComponent(escape(bin)); } catch (e3) { text = bin; }
    }
    return String(text).replace(/^\uFEFF/, '');
  }

  function pickSheetRows(wb) {
    var names = wb.SheetNames || [];
    var best = null, bestHeader = false, bestCount = 0, i, ws, rows, hasHead;
    for (i = 0; i < names.length; i++) {
      ws = wb.Sheets[names[i]];
      if (!ws) continue;
      rows = window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false });
      if (!rows || !rows.length) continue;
      hasHead = P.hasHeader(rows);
      if (hasHead && !bestHeader) { best = rows; bestHeader = true; bestCount = rows.length; }
      else if (!bestHeader && rows.length > bestCount) { best = rows; bestCount = rows.length; }
    }
    return best || [];
  }

  function applyRowsToTextarea(rows, fileName) {
    var res = P.parseRows(rows, parseOpts());
    if (!res.list.length) {
      $('csv-text').value = '';
      showCsvMsg(res.errors.length
        ? res.errors.slice(0, 8).join('\n')
        : '등록할 유아를 찾지 못했어요. 머리글과 내용을 확인해 주세요.', 'err');
      return;
    }
    $('csv-text').value = P.toCSV(res.list, function (id) { return getBus(id).name; });
    var text = (fileName ? '“' + fileName + '”에서 ' : '') + res.list.length + '명을 읽었어요.\n' +
      '아래 내용을 확인한 뒤 [일괄 등록하기]를 눌러 주세요.';
    if (res.errors.length) text += '\n건너뛴 줄 ' + res.errors.length + '건: ' + res.errors.slice(0, 3).join(' / ');
    if (res.warnings.length) text += '\n확인할 점 ' + res.warnings.length + '건: ' + res.warnings.slice(0, 3).join(' / ');
    showCsvMsg(text, (res.errors.length || res.warnings.length) ? '' : 'ok');
  }

  function handleUploadFile(file) {
    var name = String(file.name || '').toLowerCase();
    var isCsv = /\.(csv|txt)$/.test(name);
    var isXls = /\.(xlsx|xls|xlsm)$/.test(name);
    if (!isCsv && !isXls) {
      showCsvMsg('엑셀(.xlsx, .xls) 또는 CSV 파일만 올릴 수 있어요.', 'err');
      return;
    }

    showCsvMsg('파일을 읽는 중…', '');
    var reader = new FileReader();
    reader.onload = function () {
      var buf = reader.result;

      if (isCsv) {
        try {
          applyRowsToTextarea(P.rowsFromText(decodeText(buf)), file.name);
        } catch (e) {
          console.error('[bus] CSV 읽기 실패', e);
          showCsvMsg('CSV 파일을 읽지 못했어요. 내용을 복사해 붙여넣어 주세요.', 'err');
        }
        return;
      }

      ensureXlsx(function (ok) {
        if (!ok) {
          showCsvMsg('엑셀 파일을 읽는 기능을 불러오지 못했어요(오프라인).\n' +
            '엑셀에서 [다른 이름으로 저장 → CSV]로 저장해 올리시거나, 내용을 복사해 붙여넣어 주세요.', 'err');
          return;
        }
        try {
          var wb = window.XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true });
          var rows = pickSheetRows(wb);
          if (!rows.length) { showCsvMsg('파일 안에서 표를 찾지 못했어요.', 'err'); return; }
          applyRowsToTextarea(rows, file.name);
        } catch (e) {
          console.error('[bus] 엑셀 읽기 실패', e);
          showCsvMsg('엑셀 파일을 읽지 못했어요. 파일이 열리는지 확인하거나 CSV로 저장해 다시 시도해 주세요.', 'err');
        }
      });
    };
    reader.onerror = function () { showCsvMsg('파일을 읽지 못했어요.', 'err'); };
    reader.readAsArrayBuffer(file);
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function downloadText(text, filename, mime) {
    downloadBlob(new Blob([text], { type: mime || 'application/octet-stream' }), filename);
  }

  /* 엑셀 양식(.xlsx) 내려받기 — 라이브러리가 없으면 CSV 양식으로 대신합니다. */
  function downloadTemplate() {
    var rows = P.templateRows();
    ensureXlsx(function (ok) {
      if (!ok) {
        var csv = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
        downloadText('\uFEFF' + csv, '통학차량_명단_양식.csv', 'text/csv;charset=utf-8');
        showCsvMsg('엑셀 기능을 불러오지 못해 CSV 양식으로 내려받았어요. 엑셀에서 열어 쓰실 수 있습니다.', '');
        return;
      }
      try {
        var ws = window.XLSX.utils.aoa_to_sheet(rows);
        ws['!cols'] = [{ wch: 11 }, { wch: 14 }, { wch: 13 }, { wch: 10 }, { wch: 28 }, { wch: 10 }, { wch: 28 }];
        var wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, '유아명단');
        var out = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        downloadBlob(new Blob([out], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }), '통학차량_명단_양식.xlsx');
        showCsvMsg('엑셀 양식을 내려받았어요. 둘째 줄 예시는 지우고 실제 명단을 적어 주세요.', 'ok');
      } catch (e) {
        console.error('[bus] 양식 만들기 실패', e);
        showCsvMsg('양식을 만들지 못했어요. 잠시 후 다시 시도해 주세요.', 'err');
      }
    });
  }

  function applyCsv() {
    var res = P.parseRows(P.rowsFromText($('csv-text').value), parseOpts());
    if (!res.list.length) {
      showCsvMsg(res.errors.length
        ? res.errors.slice(0, 8).join('\n')
        : '등록할 행이 없어요. 머리글과 내용을 확인해 주세요.', 'err');
      return;
    }

    var btn = $('csv-apply');
    btn.disabled = true;
    btn.textContent = '등록 중…';

    Store.bulkSave(state.pin, res.list).then(function () {
      btn.disabled = false;
      btn.textContent = '일괄 등록하기';
      var text = res.list.length + '명을 등록했어요.';
      if (res.errors.length) text += '\n건너뛴 줄 ' + res.errors.length + '건: ' + res.errors.slice(0, 3).join(' / ');
      if (res.warnings.length) text += '\n확인할 점 ' + res.warnings.slice(0, 4).join(' / ');
      showCsvMsg(text, (res.errors.length || res.warnings.length) ? '' : 'ok');
      $('csv-text').value = '';
      $('csv-file').value = '';
      loadStudents();
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = '일괄 등록하기';
      showCsvMsg('등록하지 못했어요. ' + friendlyError(err), 'err');
    });
  }

  /* ---- 차량·노선 ---- */
  function renderBusChips() {
    var html = '';
    state.config.buses.forEach(function (b) {
      html += '<button type="button" class="chip' + (b.id === state.activeBus ? ' is-on' : '') +
        '" data-bus="' + esc(b.id) + '" style="--bus:' + esc(b.color) + '">' +
        '<span class="bus-dot"></span>' + esc(b.name) + '</button>';
    });
    $('bus-chips').innerHTML = html;
  }

  function renderRoutes() {
    var busId = state.activeBus;
    var esc0 = state.config.escorts[busId] || {};
    $('esc-name').value = esc0.name || '';
    $('esc-phone').value = esc0.phone || '';
    $('route-am').innerHTML = routeRowsHTML(busId, 'am');
    $('route-pm').innerHTML = routeRowsHTML(busId, 'pm');
  }

  function routeRowsHTML(busId, period) {
    var list = routeOf(busId, period);
    var html = '';
    if (!list.length) html = '<p class="hint">등록된 정류장이 없습니다.</p>';
    list.forEach(function (e, i) {
      if (e.school) {
        html += '<div class="stop-row is-school" data-period="' + period + '" data-i="' + i + '">' +
          '<div class="stop-row-main">' +
          '<input class="input time-in" type="text" inputmode="numeric" maxlength="5" data-f="time" value="' + esc(e.time || '') + '" placeholder="09:00">' +
          '<span class="school-note">🏫 ' + esc(e.stop) + '</span></div></div>';
        return;
      }
      var nm = e.stop || '';
      var rec = nm ? stopInfo(nm) : null;
      var eff = nm ? resolveStop(nm, busId, period) : { desc: '', photo: '' };
      /* 따로 설정된 줄에만 작은 배지와 [공통으로 되돌리기]를 보여 줍니다 */
      var gov = (nm && rec) ? governingKey(nm, busId, period) : '';
      var govV = gov && rec ? ownVariant(rec, gov) : null;
      var hasOwnPhoto = !!(gov && govV && govV.photo);
      html += '<div class="stop-row" data-period="' + period + '" data-i="' + i + '">' +
        '<div class="stop-row-main">' +
        '<input class="input time-in" type="text" inputmode="numeric" maxlength="5" data-f="time" value="' + esc(e.time || '') + '" placeholder="08:00">' +
        '<input class="input stop-title" type="text" data-f="stop" value="' + esc(e.stop) + '" placeholder="정류장 이름">' +
        '</div>' +
        (gov ? '<div class="stop-scope-line">' +
          '<span class="scope-tag is-own">' + esc(scopeLabelOf(gov)) + '만 따로</span>' +
          '<button class="scope-reset" type="button" data-act="clearvariant">공통으로 되돌리기</button>' +
          '</div>' : '') +
        '<div class="stop-sub">' +
        '<input class="input stop-desc-in" type="text" data-f="desc" value="' + esc(eff.desc || '') + '" placeholder="상세 위치 (예: 202동 인근 버스정류장)">' +
        '</div>' +
        '<div class="stop-tools">' +
        (eff.photo ? '<img class="stop-thumb" src="' + esc(eff.photo) + '" alt="">' : '') +
        '<button class="btn photo-btn" type="button" data-act="photo">사진 ' + (eff.photo ? '변경' : '추가') + '</button>' +
        (hasOwnPhoto ? '<button class="btn photo-btn" type="button" data-act="delphoto">사진 지우기</button>' : '') +
        '<button class="btn photo-btn" type="button" data-act="del">정류장 삭제</button>' +
        '</div></div>';
    });
    return html;
  }

  function collectRoutesFromDOM() {
    var busId = state.activeBus;
    var escName = $('esc-name').value.trim();
    var escPhone = $('esc-phone').value.trim();
    if (escName || escPhone) {
      state.config.escorts[busId] = { name: escName, phone: escPhone };
    } else {
      delete state.config.escorts[busId];
    }

    var beforeRoutes = clone(state.config.routes);

    ['am', 'pm'].forEach(function (period) {
      var rows = $('route-' + period).querySelectorAll('.stop-row');
      var arr = [];
      /* 0명(미탑승) 정류장 표시는 시각을 그대로 두면 저장해도 유지합니다. */
      var prevList = (state.config.routes[busId] || {})[period] || [];
      function prevOf(name) {
        for (var k = 0; k < prevList.length; k++) {
          if (!prevList[k].school && prevList[k].stop === name) return prevList[k];
        }
        return null;
      }
      Array.prototype.forEach.call(rows, function (row) {
        var timeEl = row.querySelector('[data-f="time"]');
        var stopEl = row.querySelector('[data-f="stop"]');
        if (!stopEl) {
          var note = row.querySelector('.school-note');
          var t = note ? note.textContent.replace('🏫', '').trim() : '유치원 도착';
          arr.push({ stop: t, time: timeEl ? normalizeTime(timeEl.value) : '', school: true });
          return;
        }
        var name = stopEl.value.trim();
        if (!name) return;
        var entry = { stop: name, time: timeEl ? normalizeTime(timeEl.value) : '' };
        var prev = prevOf(name);
        if (prev && prev.pax === 0 && firstHhmm(prev.time) === entry.time) entry.pax = 0;
        arr.push(entry);
      });
      if (!state.config.routes[busId]) state.config.routes[busId] = { am: [], pm: [] };
      state.config.routes[busId][period] = arr;
    });

    /* 상세위치 편집은 stop-desc-in 의 change(적용 범위 선택 모달)에서 바로 반영합니다. */

    /* 정류장 이름이 바뀌었으면 사진·상세위치를 새 이름으로 옮기고 옛 이름 → 새 이름 별칭을 남깁니다 */
    var rn = findStopRenames(beforeRoutes, state.config.routes);
    applyStopRenames(rn.renames);
    return rn;
  }

  /* 정류장 줄의 사진·상세위치 수정을 적용합니다.
     이미 따로 설정된 줄이면 그 범위를 바로 갱신하고,
     공통 줄이면 다른 노선·방향과 함께 쓰는 정류장일 때만 적용 범위를 물어봐요. */
  function applyStopEdit(rowEl, field, value) {
    var stopEl = rowEl.querySelector('[data-f="stop"]');
    var nm = stopEl ? stopEl.value.trim() : '';
    if (!nm) return;
    collectRoutesFromDOM();
    applyStopEditResolved(rowEl, field, value, nm);
  }

  function applyStopEditResolved(rowEl, field, value, nm) {
    var period = rowEl.getAttribute('data-period');
    var busId = state.activeBus;
    var gov = governingKey(nm, busId, period);
    if (gov) { writeStopField(nm, gov, field, value); renderRoutes(); return; }
    var keys = scopeKeysFor(nm, busId, period);
    if (keys.length <= 1) { writeStopField(nm, '', field, value); renderRoutes(); return; }
    openScopePrompt({ type: field, name: nm, busId: busId, period: period, value: value });
  }

  /* 상세 위치 칸을 고친 뒤(change) 다른 칸을 누르거나 저장할 때 불립니다. */
  function onDescChange(rowEl) {
    if (state.scopePrompt) return;
    var period = rowEl.getAttribute('data-period');
    var busId = state.activeBus;
    var stopEl = rowEl.querySelector('[data-f="stop"]');
    var descEl = rowEl.querySelector('[data-f="desc"]');
    if (!stopEl || !descEl) return;
    var nm = stopEl.value.trim();
    if (!nm) return;
    collectRoutesFromDOM();
    var dv = descEl.value.trim();
    if (dv === (resolveStop(nm, busId, period).desc || '')) return;
    applyStopEditResolved(rowEl, 'desc', dv, nm);
  }

  /* 아직 change 가 안 걸린 상세 위치 칸(저장을 바로 누른 경우)을 마저 반영합니다.
     공유 정류장이면 모달을 띄우고 false 를 돌려줍니다. */
  function commitPendingDescEdits() {
    var busId = state.activeBus, items = [], i;
    ['am', 'pm'].forEach(function (period) {
      var box = $('route-' + period);
      if (!box) return;
      Array.prototype.forEach.call(box.querySelectorAll('.stop-row'), function (row) {
        var stopEl = row.querySelector('[data-f="stop"]');
        var descEl = row.querySelector('[data-f="desc"]');
        if (!stopEl || !descEl) return;
        var nm = stopEl.value.trim();
        if (!nm) return;
        var dv = descEl.value.trim();
        if (dv === (resolveStop(nm, busId, period).desc || '')) return;
        items.push({ row: row, period: period, name: nm, value: dv });
      });
    });
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      var gov = governingKey(it.name, busId, it.period);
      if (gov) { applyStopDesc(it.name, gov, it.value); continue; }
      var keys = scopeKeysFor(it.name, busId, it.period);
      if (keys.length <= 1) { applyStopDesc(it.name, '', it.value); continue; }
      openScopePrompt({ type: 'desc', name: it.name, busId: busId, period: it.period, value: it.value });
      return false;
    }
    return true;
  }

  /* ---------------- 공유 정류장 적용 범위 선택 모달 ---------------- */
  function scopeOptionLabel(key) {
    return key ? (scopeLabelOf(key) + '만 따로') : '모두 똑같이 바꾸기';
  }
  function scopeOptionNote(key, busId, period) {
    var bus = getBus(busId), p = periodKo(period);
    if (!key) return '이 정류장을 쓰는 모든 노선에 같은 내용으로 바뀌어요';
    if (key === period) return '모든 차량의 ' + p + '에만 바뀌어요';
    if (key === busId) return bus.name + '의 등원·하원에 함께 바뀌어요';
    return bus.name + ' ' + p + ', 이 줄에만 바뀌어요';
  }
  function openScopePrompt(opts) {
    var modal = $('scope-modal');
    if (!modal) return;
    state.scopePrompt = opts;
    $('scope-title').textContent = '“' + opts.name + '” 정류장은 다른 노선에서도 함께 써요. 어디에 적용할까요?';
    if (opts.type === 'photo') {
      $('scope-detail').textContent = opts.value ? '올린 사진을 어디에 적용할지 골라 주세요.' : '사진을 어느 범위에서 지울지 골라 주세요.';
    } else {
      $('scope-detail').textContent = '상세 위치: “' + (opts.value || '') + '”';
    }
    var pv = $('scope-photo');
    if (pv) {
      if (opts.type === 'photo' && opts.value) { pv.src = opts.value; pv.hidden = false; }
      else { pv.removeAttribute('src'); pv.hidden = true; }
    }
    var keys = scopeKeysFor(opts.name, opts.busId, opts.period);
    var html = '';
    keys.forEach(function (key) {
      html += '<button type="button" class="scope-opt' + (key ? '' : ' is-common') + '" data-scope-key="' + esc(key) + '">' +
        '<span class="scope-opt-label">' + esc(scopeOptionLabel(key)) + '</span>' +
        '<span class="scope-opt-note">' + esc(scopeOptionNote(key, opts.busId, opts.period)) + '</span>' +
        '</button>';
    });
    $('scope-options').innerHTML = html;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeScopePrompt(apply) {
    if (!state.scopePrompt) return;
    state.scopePrompt = null;
    $('scope-modal').hidden = true;
    if (!apply) renderRoutes();   /* 취소: 방금 고친 칸을 원래 값으로 되돌립니다 */
  }
  function chooseScope(key) {
    var opts = state.scopePrompt;
    if (!opts) return;
    state.scopePrompt = null;
    $('scope-modal').hidden = true;
    writeStopField(opts.name, key, opts.type, opts.value);
    renderRoutes();
  }

  function saveRoutes() {
    if (state.scopePrompt) return;
    collectRoutesFromDOM();
    if (!commitPendingDescEdits()) return;
    var rn = collectRoutesFromDOM();
    var msg = $('route-msg');
    Store.saveConfig(state.pin, state.config).then(function () {
      state.remoteConfigEmpty = false;
      updateSeedBox();
      msg.hidden = false; msg.className = 'msg ok';
      msg.textContent = '저장했어요.' + renameNote(rn);
      renderRoutes();
    }).catch(function (err) {
      msg.hidden = false; msg.className = 'msg err';
      msg.textContent = '저장하지 못했어요. ' + friendlyError(err);
    });
  }

  function compressImage(file, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var maxW = 1200;
        var scale = Math.min(1, maxW / img.width);
        var w = Math.round(img.width * scale);
        var h = Math.round(img.height * scale);
        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        var ctx = canvas.getContext('2d');
        /* 화질 우선: 축소할 때 고품질 보간을 쓰고 JPEG 85%로 저장합니다. */
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        try { cb(canvas.toDataURL('image/jpeg', 0.85)); }
        catch (e) { cb(null); }
      };
      img.onerror = function () { cb(null); };
      img.src = reader.result;
    };
    reader.onerror = function () { cb(null); };
    reader.readAsDataURL(file);
  }

  function pickPhoto(rowEl) {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = function () {
      var file = input.files && input.files[0];
      if (!file) return;
      compressImage(file, function (dataUrl) {
        if (!dataUrl) { window.alert('사진을 읽지 못했어요. 다른 사진으로 시도해 주세요.'); return; }
        var stopInput = rowEl.querySelector('[data-f="stop"]');
        var stopName = stopInput ? stopInput.value.trim() : '';
        if (!stopName) { window.alert('정류장 이름을 먼저 입력해 주세요.'); return; }
        applyStopEdit(rowEl, 'photo', dataUrl);
      });
    };
    input.click();
  }

  function addStop(period) {
    collectRoutesFromDOM();
    var busId = state.activeBus;
    var route = state.config.routes[busId] || (state.config.routes[busId] = { am: [], pm: [] });
    var arr = period === 'am' ? route.am : route.pm;
    var idx = arr.length;
    for (var i = 0; i < arr.length; i++) { if (arr[i].school) { idx = i; break; } }
    arr.splice(idx, 0, { stop: '', time: '' });
    $('route-' + period).innerHTML = routeRowsHTML(busId, period);
  }

  /* ====================================================================
     노선 엑셀(.xlsx) 내려받기 · 올리기
     ==================================================================== */
  function showRouteXlsxMsg(text, kind) {
    var el = $('route-xlsx-msg');
    if (!el) return;
    el.hidden = !text;
    el.className = 'msg' + (kind === 'err' ? ' err' : kind === 'ok' ? ' ok' : '');
    el.textContent = text || '';
  }

  function routeXlsxOpts() {
    return {
      resolveBus: function (name) { var b = busByName(name); return b ? b.id : ''; },
      buses: state.config.buses,
      existingRoutes: state.config.routes,
      existingStops: state.config.stops,
      schoolName: '유치원 도착'
    };
  }

  /* 노선에 나오는 정류장 이름 (사진 매칭·새 정류장 생성에 씀) */
  function collectStopNames() {
    var seen = {}, out = [];
    state.config.buses.forEach(function (bus) {
      ['am', 'pm'].forEach(function (p) {
        var list = routeOf(bus.id, p);
        list.forEach(function (e) {
          if (e.school || !e.stop || seen[e.stop]) return;
          seen[e.stop] = 1;
          out.push(e.stop);
        });
      });
    });
    return out;
  }

  /* 노선에 나오는 정류장 이름 + 예전에 바뀐 옛 이름(별칭) — 사진 파일명 매칭용 */
  function collectPhotoStopNames() {
    var names = collectStopNames(), rm = renameMap(), k;
    for (k in rm) {
      if (!hasOwn(rm, k) || !rm[k]) continue;
      if (names.indexOf(rm[k]) >= 0 && names.indexOf(k) < 0) names.push(k);
    }
    return names;
  }

  /* 정류장의 지금 상세 위치 (항목을 새로 만들지 않고 읽기만 함) */
  function peekStopDesc(name) {
    var s = state.config.stops[stopKey(name)];
    return (s && s.desc) || '';
  }

  /* 노선 전체에 쓰인 정류장 이름 집합 (stopNorm 키 -> 실제 표기) */
  function stopNormsOf(routes) {
    var set = {}, id, pk, i, list;
    routes = routes || {};
    for (id in routes) {
      if (!hasOwn(routes, id)) continue;
      for (pk = 0; pk < 2; pk++) {
        list = routes[id][pk ? 'pm' : 'am'] || [];
        for (i = 0; i < list.length; i++) {
          if (!list[i].school && list[i].stop) set[stopNorm(list[i].stop)] = list[i].stop;
        }
      }
    }
    return set;
  }

  /* 정류장 이름 변경(개명) 찾기
     같은 차량·구간(등원/하원)의 같은 자리에서 이름만 바뀌었고,
     옛 이름이 다른 노선 어디에도 남아 있지 않고 새 이름이 원래 없던 이름이면 '이름 바뀜'으로 봅니다.
     (한쪽 구간만 바꿔 옛 이름이 다른 구간에 그대로 남아 있으면 partial 로 알려 줍니다) */
  function findStopRenames(oldRoutes, newRoutes) {
    var oldSet = stopNormsOf(oldRoutes), newSet = stopNormsOf(newRoutes);
    var renames = [], partial = [];
    (state.config.buses || []).forEach(function (b) {
      ['am', 'pm'].forEach(function (pk) {
        var a = [], c = [], i, j;
        var oa = ((oldRoutes || {})[b.id] || {})[pk] || [];
        var nc = ((newRoutes || {})[b.id] || {})[pk] || [];
        oa.forEach(function (e) { if (!e.school) a.push(e); });
        nc.forEach(function (e) { if (!e.school) c.push(e); });
        if (a.length !== c.length) return;
        for (i = 0; i < a.length; i++) {
          var from = String(a[i].stop || ''), to = String(c[i].stop || '');
          if (!from || !to || stopNorm(from) === stopNorm(to)) continue;
          var fullRename = !oldSet[stopNorm(to)] && !newSet[stopNorm(from)];
          if (fullRename) {
            var dup = false;
            for (j = 0; j < renames.length; j++) if (renames[j].from === from && renames[j].to === to) dup = true;
            if (!dup) renames.push({ from: from, to: to });
          } else {
            partial.push({ bus: b.name, period: pk, from: from, to: to });
          }
        }
      });
    });
    return { renames: renames, partial: partial };
  }

  /* 이름을 바꾼 정류장의 사진·상세위치를 새 이름 칸으로 옮기고, 옛 이름 → 새 이름 별칭을 남깁니다.
     (학부모 명단 bus_students·지도 좌표는 옛 이름을 쓰고 있어도 stopNorm·alias 로 새 이름 정류장을 찾음) */
  function applyStopRenames(renames) {
    if (!renames || !renames.length) return;
    var st = state.config.stops;
    var rm = (st[RENAME_KEY] && typeof st[RENAME_KEY] === 'object') ? st[RENAME_KEY] : {};
    renames.forEach(function (r) {
      var fromKey = hasOwn(st, r.from) ? r.from : null, k;
      if (!fromKey) {
        var nf = norm(r.from);
        for (k in st) {
          if (k === RENAME_KEY || k === CLEARED_KEY || !hasOwn(st, k)) continue;
          if (norm(k) === nf) { fromKey = k; break; }
        }
      }
      var dst = stopInfo(r.to);
      var src = fromKey ? st[fromKey] : null;
      if (src) {
        if (!dst.photo && src.photo) dst.photo = src.photo;
        if (!dst.desc && src.desc) dst.desc = src.desc;
        /* 범위별 전용 설정도 새 이름으로 함께 옮깁니다 */
        if (src.variants && typeof src.variants === 'object') {
          if (!dst.variants || typeof dst.variants !== 'object') dst.variants = {};
          var svk, j;
          for (svk in src.variants) {
            if (!hasOwn(src.variants, svk)) continue;
            j = src.variants[svk];
            if (!j) continue;
            if (!dst.variants[svk]) dst.variants[svk] = { desc: j.desc || '', photo: j.photo || '' };
            else {
              if (!dst.variants[svk].desc && j.desc) dst.variants[svk].desc = j.desc;
              if (!dst.variants[svk].photo && j.photo) dst.variants[svk].photo = j.photo;
            }
          }
          var anyV = false, vk2;
          for (vk2 in dst.variants) if (hasOwn(dst.variants, vk2)) { anyV = true; break; }
          if (!anyV) delete dst.variants;
        }
      }
      rm[r.from] = r.to;
      if (fromKey && fromKey !== r.to) delete st[fromKey];
    });
    st[RENAME_KEY] = rm;
  }

  /* 저장 결과 안내문에 붙일 이름 변경 요약 */
  function renameNote(rn) {
    var s = '';
    if (rn && rn.renames && rn.renames.length) {
      s += ' (정류장 이름 바뀜: ' + rn.renames.map(function (r) { return r.from + ' → ' + r.to; }).join(', ') + ')';
    }
    return s;
  }

  function todayStamp() {
    var d = new Date();
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }

  function makeSheet(rows, widths) {
    var ws = window.XLSX.utils.aoa_to_sheet(rows);
    if (widths) ws['!cols'] = widths.map(function (w) { return { wch: w }; });
    return ws;
  }

  /* 노선표 시트: 사진 열 너비와 줄 높이를 넉넉히 잡아 그림을 넣기 쉽게 합니다. */
  function makeRouteSheet(rows) {
    var ws = makeSheet(rows, [7, 10, 6, 26, 8, 40, 22]);
    var range = ws['!ref'] ? window.XLSX.utils.decode_range(ws['!ref']) : { e: { r: rows.length - 1 } };
    var meta = [], ri;
    for (ri = 0; ri <= range.e.r; ri++) meta.push({ hpt: ri === 0 ? 24 : 96 });
    ws['!rows'] = meta;
    return ws;
  }

  function downloadRouteXlsx(templateOnly) {
    ensureXlsx(function (ok) {
      if (!ok) {
        showRouteXlsxMsg('엑셀 기능을 불러오지 못했어요(오프라인). 인터넷 연결을 확인하고 다시 시도해 주세요.', 'err');
        return;
      }
      try {
        var lab = P.ROUTE_LABELS;
        var wb = window.XLSX.utils.book_new();

        var routeRows = templateOnly ? [lab.cols.slice()] : P.routeSheetRows(state.config);
        window.XLSX.utils.book_append_sheet(wb, makeRouteSheet(routeRows), lab.sheetRoute);

        var vehRows;
        if (templateOnly) {
          vehRows = [lab.vehicleCols.slice()];
          state.config.buses.forEach(function (b) { vehRows.push([b.name, b.color || '', '', '', '', '']); });
        } else {
          vehRows = P.vehicleSheetRows(state.config);
        }
        window.XLSX.utils.book_append_sheet(wb, makeSheet(vehRows, [10, 10, 15, 19, 16, 16]), lab.sheetVehicle);

        window.XLSX.utils.book_append_sheet(wb, makeSheet(P.guideSheetRows(), [90]), lab.sheetGuide);

        var out = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        downloadBlob(new Blob([out], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }), templateOnly ? '통학차량_노선_양식.xlsx' : ('통학차량_노선_' + todayStamp() + '.xlsx'));
        showRouteXlsxMsg(templateOnly
          ? '빈 양식을 내려받았어요. “노선표” 시트에 정류장을 적고, 사진은 맨 오른쪽 “사진” 칸에 그림을 넣어 올려 주세요.'
          : '현재 노선을 엑셀로 내려받았어요. 엑셀에서 고치고 “사진” 칸에 그림을 넣은 뒤 그대로 올리면 됩니다.', 'ok');
      } catch (e) {
        console.error('[bus] 노선 엑셀 만들기 실패', e);
        showRouteXlsxMsg('엑셀 파일을 만들지 못했어요. 잠시 후 다시 시도해 주세요.', 'err');
      }
    });
  }

  /* 워크북에서 시트 하나를 고릅니다. 이름이 맞으면 그 시트, 아니면 내용으로 찾습니다.
     행 번호가 그림 위치(anchor row)와 같도록, 빈 줄도 빠지지 않는 촘촘한 2차원 배열로 읽습니다.
     (rows[r] = 시트의 r번째 행, 0부터 시작) */
  function denseSheetRows(ws) {
    if (!ws || !ws['!ref']) return [];
    var X = window.XLSX.utils;
    var range = X.decode_range(ws['!ref']);
    var rows = [], R, C, row, cell;
    for (R = 0; R <= range.e.r; R++) {
      row = [];
      for (C = 0; C <= range.e.c; C++) {
        cell = ws[X.encode_cell({ r: R, c: C })];
        row.push(cell ? (cell.v == null ? '' : cell.v) : '');
      }
      rows.push(row);
    }
    return rows;
  }

  function chooseSheet(wb, wantName, tester) {
    var names = wb.SheetNames || [], i, ws, rows;
    if (wantName) {
      for (i = 0; i < names.length; i++) {
        if (names[i] !== wantName || !wb.Sheets[names[i]]) continue;
        ws = wb.Sheets[names[i]];
        rows = denseSheetRows(ws);
        if (!tester || tester(rows)) return { name: names[i], rows: rows, ws: ws };
      }
    }
    for (i = 0; i < names.length; i++) {
      ws = wb.Sheets[names[i]];
      if (!ws) continue;
      rows = denseSheetRows(ws);
      if (!tester || tester(rows)) return { name: names[i], rows: rows, ws: ws };
    }
    return null;
  }

  function showRouteFileMsg(text, kind) { showRouteXlsxMsg(text, kind); }

  function handleRouteFile(file) {
    var name = String(file.name || '').toLowerCase();
    var isCsv = /\.(csv|txt)$/.test(name);
    var isXls = /\.(xlsx|xls|xlsm)$/.test(name);
    var isXlsx = /\.(xlsx|xlsm)$/.test(name);
    if (!isCsv && !isXls) {
      showRouteFileMsg('노선 엑셀(.xlsx, .xls) 또는 CSV 파일만 올릴 수 있어요.', 'err');
      return;
    }
    /* 새 파일을 고르면 지난번 미리보기는 지웁니다. */
    state.routePreview = null;
    if ($('route-xlsx-preview')) { $('route-xlsx-preview').hidden = true; $('route-xlsx-preview').innerHTML = ''; }
    showRouteFileMsg('파일을 읽는 중…', '');
    var reader = new FileReader();
    reader.onload = function () {
      var buf = reader.result;
      if (isCsv) {
        try {
          finishRouteRead(P.rowsFromText(decodeText(buf)), null, file.name, null);
        } catch (e) {
          showRouteFileMsg('CSV 파일을 읽지 못했어요. 엑셀(.xlsx) 파일로 올려 주세요.', 'err');
        }
        return;
      }
      ensureXlsx(function (ok) {
        if (!ok) {
          showRouteFileMsg('엑셀 파일을 읽는 기능을 불러오지 못했어요(오프라인). 잠시 후 다시 시도해 주세요.', 'err');
          return;
        }
        try {
          /* 노선표의 시간 칸은 숫자/문자 어느 쪽이어도 되게 날짜 변환 없이 읽습니다. */
          var bytes = new Uint8Array(buf);
          var wb = window.XLSX.read(bytes, { type: 'array', cellDates: false });
          var opts = routeXlsxOpts();
          var routeSheet = chooseSheet(wb, P.ROUTE_LABELS.sheetRoute, function (rows) {
            return !!P.findRouteHeader(rows);
          });
          var vehSheet = chooseSheet(wb, P.ROUTE_LABELS.sheetVehicle, function (rows) {
            return P.parseVehicleRows(rows, opts).count > 0;
          });
          var photoCtx = isXlsx ? { bytes: bytes, sheetName: routeSheet ? routeSheet.name : '' } : null;
          finishRouteRead(routeSheet ? routeSheet.rows : null, vehSheet ? vehSheet.rows : null, file.name, photoCtx);
        } catch (e) {
          console.error('[bus] 노선 엑셀 읽기 실패', e);
          showRouteFileMsg('엑셀 파일을 읽지 못했어요. 파일이 열리는지 확인한 뒤 다시 시도해 주세요.', 'err');
        }
      });
    };
    reader.onerror = function () { showRouteFileMsg('파일을 읽지 못했어요.', 'err'); };
    reader.readAsArrayBuffer(file);
  }

  function finishRouteRead(routeRows, vehicleRows, fileName, photoCtx) {
    if (!routeRows || !routeRows.length) {
      state.routePreview = null;
      showRouteFileMsg('“노선표” 시트를 찾지 못했어요.\n[현재 노선 엑셀 내려받기]로 받은 파일을 그대로 고쳐 올려 주세요.', 'err');
      return;
    }
    var res = P.parseRouteRows(routeRows, routeXlsxOpts());
    var esc = null;
    if (vehicleRows) {
      var e = P.parseVehicleRows(vehicleRows, routeXlsxOpts());
      if (e.count) esc = e;
    }
    state.routePreview = { res: res, esc: esc, fileName: fileName,
      renames: findStopRenames(state.config.routes, res.routes),
      photos: null, photoError: '', photoPending: !!photoCtx };
    if (photoCtx) {
      showRouteFileMsg('노선표에 들어 있는 사진을 읽는 중…', '');
      var pvRef = state.routePreview;
      extractRoutePhotos(photoCtx, routeRows, res, function (plan, errMsg) {
        if (state.routePreview !== pvRef) return;   /* 그사이 취소하거나 다른 파일을 골랐으면 무시 */
        pvRef.photoPending = false;
        pvRef.photos = plan;
        pvRef.photoError = errMsg || '';
        showRouteFileMsg('', '');
        renderRoutePreview();
      });
      return;
    }
    showRouteFileMsg('', '');
    renderRoutePreview();
  }

  /* 노선 엑셀 안의 그림(띄운 그림 · 셀에 배치)을 꺼내 줄이고, 줄과 맞춰 저장 계획을 만듭니다. */
  function routePhotoPlanOpts(res) {
    var all = clone(state.config.routes || {});
    Object.keys((res && res.routes) || {}).forEach(function (id) { all[id] = res.routes[id]; });
    return { resolveBus: routeXlsxOpts().resolveBus, allRoutes: all, buses: state.config.buses };
  }

  var PHOTO_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' };

  function extractRoutePhotos(photoCtx, routeRows, res, cb) {
    if (!photoCtx || !photoCtx.bytes) { cb(null, ''); return; }
    if (!window.JSZip) {
      cb(null, '사진 읽기 기능을 불러오지 못했어요. (사진 없이 노선·위치만 적용됩니다)');
      return;
    }
    var donePlan = function (images) {
      var plan = P.buildRoutePhotoPlan(routeRows, res, images, routePhotoPlanOpts(res));
      cb(plan, '');
    };
    window.JSZip.loadAsync(photoCtx.bytes).then(function (zip) {
      var parts = {}, entryByLower = {}, tasks = [];
      zip.forEach(function (relPath, entry) {
        if (!entry || entry.dir) return;
        var path = String(entry.name || relPath || '').replace(/\\/g, '/');
        entryByLower[path.toLowerCase()] = entry;
        if (/\.(xml|rels)$/i.test(path)) {
          tasks.push(entry.async('string').then(function (txt) { parts[path] = txt; }).catch(function () { parts[path] = ''; }));
        } else {
          parts[path] = '';       /* 미디어 파일: 있다는 표시만 */
        }
      });
      return Promise.all(tasks).then(function () { return { zip: zip, parts: parts, entryByLower: entryByLower }; });
    }).then(function (z) {
      var targets = P.xlsxSheetPhotoTargets(z.parts, photoCtx.sheetName || '');
      var sheetXml = z.parts[targets.sheetPath] || '';
      var heights = P.parseRowHeightsPx(sheetXml);
      var jobs = [];
      (targets.drawing || []).forEach(function (a) {
        jobs.push({ row: P.anchorRowOf(a, heights), col: a.col, mediaPath: a.mediaPath });
      });
      (targets.cells || []).forEach(function (c) {
        jobs.push({ row: c.row, col: c.col, mediaPath: c.mediaPath });
      });
      if (!jobs.length) { donePlan([]); return; }

      var cache = {}, images = [], i = 0, failed = 0;
      function next() {
        if (i >= jobs.length) {
          var plan = P.buildRoutePhotoPlan(routeRows, res, images, routePhotoPlanOpts(res));
          if (failed) plan.warnings.push('브라우저에서 읽지 못한 그림 ' + failed + '장이 있어요. (PNG·JPG·GIF·WebP만 읽힘)');
          cb(plan, '');
          return;
        }
        var job = jobs[i++];
        var key = job.mediaPath;
        if (!key) { failed++; next(); return; }
        if (cache[key] !== undefined) {
          if (cache[key]) images.push({ row: job.row, col: job.col, dataUrl: cache[key].dataUrl, sig: cache[key].sig, mediaPath: key });
          next();
          return;
        }
        var entry = z.entryByLower[String(key).toLowerCase()];
        var ext = (String(key).split('.').pop() || '').toLowerCase();
        var mime = PHOTO_MIME[ext];
        if (!entry || !mime) { cache[key] = null; failed++; next(); return; }
        entry.async('uint8array').then(function (bytes) {
          var sig = P.bytesSig(bytes);
          compressImage(new Blob([bytes], { type: mime }), function (dataUrl) {
            cache[key] = dataUrl ? { dataUrl: dataUrl, sig: sig } : null;
            if (dataUrl) images.push({ row: job.row, col: job.col, dataUrl: dataUrl, sig: sig, mediaPath: key });
            else failed++;
            window.setTimeout(next, 0);
          });
        }).catch(function () { cache[key] = null; failed++; next(); });
      }
      next();
    }).catch(function (e) {
      console.error('[bus] 노선 엑셀 사진 읽기 실패', e);
      cb(null, '엑셀 안의 사진을 읽지 못했어요. (노선·위치는 그대로 적용됩니다)');
    });
  }

  function renderRoutePreview() {
    var pv = state.routePreview;
    var box = $('route-xlsx-preview');
    if (!box) return;
    if (!pv) { box.hidden = true; box.innerHTML = ''; return; }

    var res = pv.res, sum = res.summary;
    var html = '';
    if (sum) {
      html += '<p class="preview-line"><b>' + esc(pv.fileName) + '</b>';
      html += '<br>차량 ' + sum.buses + '대 · 등원 정류장 ' + sum.amStops + '곳 · 하원 정류장 ' + sum.pmStops + '곳을 읽었어요.</p>';
      html += '<ul class="preview-list">';
      sum.perBus.forEach(function (b) {
        html += '<li><span class="bus-name">' + esc(b.name) + '</span> 등원 ' + b.amOld + '→' + b.amNew +
          ' · 하원 ' + b.pmOld + '→' + b.pmNew + (b.changed ? '' : ' (노선 그대로)') + '</li>';
      });
      html += '</ul>';

      /* 승하차위치(설명)가 바뀌는 정류장 */
      var descChanged = [];
      var unified = [];
      Object.keys(res.stopsDesc || {}).forEach(function (nm) {
        if (res.stopsDesc[nm] !== peekStopDesc(nm)) descChanged.push(nm);
        var rec0 = state.config.stops[stopKey(nm)];
        if (rec0 && descVariantCount(rec0)) unified.push(nm);
      });
      if (descChanged.length) {
        html += '<p class="preview-line">승하차위치 ' + descChanged.length + '곳 바뀜: ' +
          esc(descChanged.slice(0, 6).join(', ')) + (descChanged.length > 6 ? ' 외 ' + (descChanged.length - 6) + '곳' : '') + '</p>';
      }
      if (unified.length) {
        html += '<p class="preview-line">전용 설정이 있던 정류장을 공통 위치 하나로 통일: ' +
          esc(unified.slice(0, 5).join(', ')) + (unified.length > 5 ? ' 외 ' + (unified.length - 5) + '곳' : '') + '</p>';
      }

      /* 등원·하원(또는 차량별) 승하차위치가 달라 따로 저장되는 정류장 */
      var scoped = res.scopedDesc || [];
      if (scoped.length) {
        html += '<p class="preview-line">승하차위치가 달라 범위별로 따로 저장: ' + scoped.length + '곳</p>' +
          '<ul class="preview-list">';
        scoped.slice(0, 6).forEach(function (sc) {
          html += '<li><span class="bus-name">' + esc(sc.name) + '</span> ' +
            sc.items.map(function (it) {
              return '<span class="scope-tag is-own">' + esc(scopeLabelOf(it.key)) + '</span> “' + esc(it.desc) + '”';
            }).join(' · ') + '</li>';
        });
        if (scoped.length > 6) html += '<li>… 외 ' + (scoped.length - 6) + '곳</li>';
        html += '</ul>';
      }

      /* 정류장 이름이 바뀌는 곳 */
      var rn = pv.renames || { renames: [], partial: [] };
      if (rn.renames.length) {
        html += '<p class="preview-line">정류장 이름 바뀜: ' +
          rn.renames.map(function (r) { return esc(r.from) + ' → ' + esc(r.to); }).join(', ') +
          '<br><span class="hint">사진·상세위치는 새 이름으로 옮기고, 옛 이름으로 저장된 유아 명단·지도 좌표도 새 이름으로 이어 줍니다.</span></p>';
      }
      if (rn.partial.length) {
        html += '<p class="msg">확인: 이름이 한쪽 구간만 바뀐 곳이 있어요. 같은 정류장이면 등원·하원 줄을 함께 고쳐 주세요.<br>' +
          rn.partial.slice(0, 6).map(function (q) {
            return esc(q.bus + ' ' + (q.period === 'am' ? '등원' : '하원') + ': ' + q.from + ' → ' + q.to +
              ' (다른 구간에는 “' + q.from + '”가 그대로)');
          }).join('<br>') + '</p>';
      }
    }

    if (pv.esc && pv.esc.count) {
      html += '<p class="preview-line">동승보호자 연락처 ' + pv.esc.count + '대도 함께 바뀝니다.</p>';
    }

    /* 엑셀 “사진” 칸에서 꺼낸 그림 */
    if (pv.photoError) {
      html += '<p class="msg">' + esc(pv.photoError) + '</p>';
    }
    var ph = pv.photos;
    if (ph && (ph.recognized || ph.unmatched || (ph.warnings && ph.warnings.length))) {
      html += '<p class="preview-line">📷 사진 ' + ph.recognized + '장 인식 (공통 ' + ph.counts.common + '곳 · 범위별 ' + ph.counts.scoped + '곳)</p>';
      if (ph.common.length || ph.variants.length) {
        html += '<ul class="preview-list photo-preview-list">';
        ph.common.forEach(function (it) {
          html += '<li>' + photoPvThumb(it.photo) + ' <span class="bus-name">' + esc(it.stop) + '</span> ' +
            '<span class="scope-tag is-common">공통</span>' +
            (it.unify ? ' <span class="match-note">(모든 줄 같은 사진으로 통일)</span>' : '') + '</li>';
        });
        ph.variants.forEach(function (v) {
          html += '<li><span class="bus-name">' + esc(v.stop) + '</span> ' +
            v.items.map(function (it) {
              return photoPvThumb(it.photo) + ' <span class="scope-tag is-own">' + esc(scopeLabelOf(it.key)) + '</span>';
            }).join(' ') +
            ' <span class="match-note">(줄마다 따로 저장 · 공통 사진은 그대로)</span></li>';
        });
        html += '</ul>';
      }
      if (ph.unmatched) {
        html += '<p class="hint">노선표의 정류장 줄 밖에 있는 그림 ' + ph.unmatched + '장은 넣지 않았어요.</p>';
      }
      if (ph.warnings && ph.warnings.length) {
        html += '<p class="msg">' + esc(ph.warnings.slice(0, 4).join('\n')) +
          (ph.warnings.length > 4 ? '\n… 외 ' + (ph.warnings.length - 4) + '개' : '') + '</p>';
      }
    }

    if (res.errors.length) {
      html += '<p class="preview-sub">적용할 수 없는 줄 ' + res.errors.length + '개</p>';
      html += '<p class="msg err">' + esc(res.errors.slice(0, 8).join('\n')) +
        (res.errors.length > 8 ? '\n… 외 ' + (res.errors.length - 8) + '개' : '') + '</p>';
    }
    if (res.warnings.length) {
      html += '<p class="preview-sub">확인할 점 ' + res.warnings.length + '개</p>';
      html += '<p class="msg">' + esc(res.warnings.slice(0, 6).join('\n')) +
        (res.warnings.length > 6 ? '\n… 외 ' + (res.warnings.length - 6) + '개' : '') + '</p>';
    }
    if (res.notes && res.notes.length) {
      html += '<p class="msg">' + esc(res.notes.slice(0, 4).join('\n')) +
        (res.notes.length > 4 ? '\n… 외 ' + (res.notes.length - 4) + '개' : '') + '</p>';
    }

    html += '<p class="hint">적용하면 저장된 노선이 바뀌고 학부모 화면에 바로 반영됩니다.\n' +
      '정류장 사진은 “사진” 칸에 그림이 있으면 함께 저장되고, 빈 칸이면 기존 사진을 그대로 둡니다.\n' +
      '정류장 이름을 바꾸면 사진·상세위치가 새 이름으로 옮겨집니다.</p>';
    var blocked = !!(res.errors && res.errors.length) || !!pv.photoPending;
    if (blocked) {
      html += '<p class="hint">' + (pv.photoPending
        ? '사진을 읽는 중이에요. 잠시 뒤 적용할 수 있어요.'
        : '적용할 수 없는 줄이 있어 아직 적용할 수 없어요. 위 오류를 고친 파일을 다시 올려 주세요.') + '</p>';
    }
    html += '<div class="btn-row">';
    html += '<button id="route-xlsx-apply" class="btn btn-primary btn-sm" type="button"' +
      ((!sum || !sum.buses || blocked) ? ' disabled' : '') + '>이 내용으로 적용하기</button>';
    html += '<button id="route-xlsx-cancel" class="btn btn-ghost btn-sm" type="button">취소</button>';
    html += '</div>';

    box.innerHTML = html;
    box.hidden = false;
  }

  function closeRoutePreview() {
    state.routePreview = null;
    var box = $('route-xlsx-preview');
    if (box) { box.hidden = true; box.innerHTML = ''; }
    if ($('route-xlsx-file')) $('route-xlsx-file').value = '';
    showRouteXlsxMsg('', '');
  }

  function applyRoutePreview() {
    var pv = state.routePreview;
    if (!pv || !pv.res || !pv.res.summary || !pv.res.summary.buses) return;
    var res = pv.res;
    if (res.errors && res.errors.length) return;   /* 적용할 수 없는 줄이 있으면 적용하지 않습니다 */
    if (pv.photoPending) return;
    var snapshot = clone(state.config);

    Object.keys(res.routes).forEach(function (id) { state.config.routes[id] = res.routes[id]; });
    Object.keys(res.stopsDesc).forEach(function (name) {
      var rec = stopInfo(name);
      rec.desc = res.stopsDesc[name];
      /* 공통 위치 하나로 통일되면 범위별 “상세위치”만 지워 공통을 따르게 합니다.
         (같은 정류장의 범위별 사진은 그대로 남깁니다) */
      if (rec.variants) {
        Object.keys(rec.variants).forEach(function (vk) { clearVariantField(rec, vk, 'desc'); });
      }
    });
    Object.keys(res.stopsScoped || {}).forEach(function (name) {
      var rec = stopInfo(name);
      var items = res.stopsScoped[name];
      Object.keys(items).forEach(function (vk) {
        if (items[vk] === (rec.desc || '')) clearVariantField(rec, vk, 'desc');
        else setVariantField(rec, vk, 'desc', items[vk]);
      });
    });
    collectStopNames().forEach(function (name) { stopInfo(name); });     /* 새 정류장은 빈 항목으로 */
    /* 정류장 이름을 바꿨으면 사진·상세위치를 새 이름으로 옮기고 옛 이름 → 새 이름 별칭을 남깁니다 */
    var rn = findStopRenames(snapshot.routes, state.config.routes);
    applyStopRenames(rn.renames);

    /* 엑셀 “사진” 칸에서 꺼낸 그림 반영
       - 공통: stops[name].photo (모든 줄 같은 사진으로 통일된 경우 범위별 사진은 걷어냄)
       - 범위별: stops[name].variants[차량id.등/하원].photo — 공통 사진은 그대로 둠 */
    var ph = pv.photos;
    if (ph) {
      (ph.common || []).forEach(function (it) {
        if (!it || !it.photo) return;
        var rec = stopInfo(it.stop);
        rec.photo = it.photo;
        if (rec.variants) {
          Object.keys(rec.variants).forEach(function (vk) { clearVariantField(rec, vk, 'photo'); });
        }
      });
      (ph.variants || []).forEach(function (g) {
        if (!g || !g.stop || !g.items || !g.items.length) return;
        var rec = stopInfo(g.stop);
        g.items.forEach(function (it) {
          if (it && it.key && it.photo) setVariantField(rec, it.key, 'photo', it.photo);
        });
      });
    }
    if (pv.esc && pv.esc.escorts) {
      Object.keys(pv.esc.escorts).forEach(function (id) { state.config.escorts[id] = pv.esc.escorts[id]; });
    }

    var btn = $('route-xlsx-apply');
    if (btn) { btn.disabled = true; btn.textContent = '저장 중…'; }
    var photoNote = (ph && ph.recognized) ? (' 사진 ' + ph.recognized + '장도 함께 저장했어요.') : '';

    Store.saveConfig(state.pin, state.config).then(function () {
      state.remoteConfigEmpty = false;
      updateSeedBox();
      renderBusChips();
      renderRoutes();
      closeRoutePreview();
      showRouteXlsxMsg('노선 엑셀을 적용했어요. 학부모 화면에도 바로 반영됩니다.' + photoNote + renameNote(rn), 'ok');
    }).catch(function (err) {
      state.config = snapshot;
      renderBusChips();
      renderRoutes();
      if (btn) { btn.disabled = false; btn.textContent = '이 내용으로 적용하기'; }
      showRouteXlsxMsg('저장하지 못해 원래 노선으로 되돌렸어요. ' + friendlyError(err), 'err');
    });
  }

  /* ====================================================================
     정류장 사진 여러 장 한꺼번에 (파일 이름으로 정류장 자동 매칭)
     ==================================================================== */
  function showBulkPhotoMsg(text, kind) {
    var el = $('bulk-photo-msg');
    if (!el) return;
    el.hidden = !text;
    el.className = 'msg' + (kind === 'err' ? ' err' : kind === 'ok' ? ' ok' : '');
    el.textContent = text || '';
  }

  function handleBulkPhotos(fileList) {
    if (state.photoBusy) return;
    var files = Array.prototype.slice.call(fileList || []).filter(function (f) {
      return /^image\//.test(f.type || '') || /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(f.name || '');
    });
    var box = $('bulk-photo-preview');
    if (box) { box.hidden = true; box.innerHTML = ''; }
    state.photoUndo = null;

    if (!files.length) { showBulkPhotoMsg('사진 파일(jpg·png 등)을 골라 주세요.', 'err'); return; }
    var names = collectPhotoStopNames();
    if (!names.length) {
      showBulkPhotoMsg('먼저 노선을 저장해 주세요. 노선에 있는 정류장 이름과 사진 파일 이름을 맞춥니다.', 'err');
      return;
    }

    var matches = P.matchPhotoNames(files.map(function (f) { return f.name; }), names, { buses: state.config.buses });
    var byKey = {}, order = [], unmatched = [], dupNames = [];
    matches.forEach(function (m, i) {
      if (!m.stop) { unmatched.push({ m: m, file: files[i] }); return; }
      var scope = m.scope || '';
      var jk = m.stop + '|' + scope;
      if (byKey[jk]) dupNames.push(files[i].name);
      else order.push(jk);
      byKey[jk] = { stop: m.stop, scope: scope, scopeLabel: m.scopeLabel || '', file: files[i], how: m.how, name: files[i].name };
    });
    var jobs = order.map(function (k) { return byKey[k]; });

    if (!jobs.length) {
      renderBulkPhotoResult(0, [], [], unmatched, [], dupNames);
      showBulkPhotoMsg('정류장 이름과 맞는 사진이 없어요. 파일 이름을 정류장 이름과 같게 바꿔 주세요.', 'err');
      return;
    }

    var snapshot = clone(state.config);
    var before = [];
    jobs.forEach(function (j) {
      j.prev = getOwnStopPhoto(j.stop, j.scope);
      before.push({ stop: j.stop, scope: j.scope, photo: j.prev });
    });
    var replaced = jobs.filter(function (j) { return !!j.prev; }).map(function (j) { return j.stop + '|' + j.scope; });

    state.photoBusy = true;
    var label = $('bulk-photo-label');
    if (label) label.className = 'btn btn-sm btn-primary file-label is-busy';
    var i = 0, okCount = 0, failed = [];

    function next() {
      if (i >= jobs.length) { saveBulk(); return; }
      var j = jobs[i];
      showBulkPhotoMsg('사진을 줄여 넣는 중… (' + (i + 1) + '/' + jobs.length + ') ' + j.name, '');
      compressImage(j.file, function (url) {
        if (url) { setStopPhoto(j.stop, j.scope, url); okCount++; }
        else failed.push(j.name);
        i++;
        window.setTimeout(next, 0);
      });
    }

    function saveBulk() {
      if (!okCount) {
        state.photoBusy = false;
        state.config = snapshot;
        if (label) label.className = 'btn btn-sm btn-primary file-label';
        showBulkPhotoMsg('사진을 읽지 못했어요. 다른 사진(jpg·png)으로 다시 시도해 주세요.', 'err');
        return;
      }
      /* 입력 중이던 노선 칸(시각·설명)도 함께 잃지 않도록 먼저 모읍니다. */
      collectRoutesFromDOM();
      Store.saveConfig(state.pin, state.config).then(function () {
        state.photoBusy = false;
        if (label) label.className = 'btn btn-sm btn-primary file-label';
        state.photoUndo = { items: before, at: Date.now() };
        renderBusChips();
        renderRoutes();
        renderBulkPhotoResult(okCount, jobs, replaced, unmatched, failed, dupNames);
        showBulkPhotoMsg(okCount + '장을 정류장 사진으로 저장했어요.', 'ok');
      }).catch(function (err) {
        state.photoBusy = false;
        state.config = snapshot;
        if (label) label.className = 'btn btn-sm btn-primary file-label';
        renderBusChips();
        renderRoutes();
        showBulkPhotoMsg('저장하지 못해 원래 사진으로 되돌렸어요. ' + friendlyError(err), 'err');
      });
    }

    next();
  }

  function renderBulkPhotoResult(okCount, jobs, replaced, unmatched, failed, dupNames) {
    var box = $('bulk-photo-preview');
    if (!box) return;
    var html = '';
    if (okCount) {
      html += '<p class="preview-sub">연결한 정류장 사진 ' + okCount + '장</p><ul class="preview-list">';
      jobs.forEach(function (j) {
        if (failed.indexOf(j.name) >= 0) return;
        html += '<li><span class="bus-name">' + esc(j.stop) + '</span> ' +
          '<span class="scope-tag' + (j.scope ? ' is-own' : ' is-common') + '">' + esc(j.scopeLabel || '공통') + '</span> ← ' + esc(j.name) +
          (replaced.indexOf(j.stop + '|' + j.scope) >= 0 ? ' <span class="match-note">(기존 사진 바뀜)</span>' : '') + '</li>';
      });
      html += '</ul>';
    }
    if (failed.length) {
      html += '<p class="preview-sub">읽지 못한 사진 ' + failed.length + '장</p>';
      html += '<p class="msg err">' + esc(failed.join(', ')) + '</p>';
    }
    if (unmatched.length) {
      html += '<p class="preview-sub">연결하지 못한 파일 ' + unmatched.length + '장</p><ul class="preview-list">';
      unmatched.forEach(function (u) {
        var why = u.m.how === 'ambiguous'
          ? '여러 정류장과 비슷해요: ' + u.m.candidates.slice(0, 4).join(', ')
          : (u.m.scope ? '범위 접두어(' + (u.m.scopeLabel || u.m.scope) + ')를 뺀 이름과 맞는 정류장이 없어요' : '같은 이름의 정류장이 없어요');
        html += '<li><span class="bus-name">' + esc(u.file.name) + '</span> <span class="match-note">' + esc(why) + '</span></li>';
      });
      html += '</ul>';
    }
    if (dupNames.length) {
      html += '<p class="hint">같은 정류장·같은 범위에 여러 장이 맞아 마지막 사진만 넣었어요: ' + esc(dupNames.join(', ')) + '</p>';
    }
    if (okCount && state.photoUndo) {
      html += '<div class="btn-row"><button id="bulk-photo-undo" class="btn btn-ghost btn-sm" type="button">방금 바꾼 사진 되돌리기</button></div>';
    }
    box.innerHTML = html;
    box.hidden = !html;
  }

  function undoBulkPhotos() {
    if (!state.photoUndo) return;
    var items = state.photoUndo.items || [];
    var btn = $('bulk-photo-undo');
    if (btn) { btn.disabled = true; btn.textContent = '되돌리는 중…'; }
    items.forEach(function (it) { setStopPhoto(it.stop, it.scope, it.photo || ''); });
    Store.saveConfig(state.pin, state.config).then(function () {
      state.photoUndo = null;
      renderBusChips();
      renderRoutes();
      var box = $('bulk-photo-preview');
      if (box) { box.hidden = true; box.innerHTML = ''; }
      showBulkPhotoMsg('사진을 되돌렸어요.', 'ok');
    }).catch(function (err) {
      if (btn) { btn.disabled = false; btn.textContent = '방금 바꾼 사진 되돌리기'; }
      showBulkPhotoMsg('되돌리지 못했어요. ' + friendlyError(err), 'err');
    });
  }

  /* ---- 데이터 ---- */
  function pingSupabase() {
    var msg = $('ping-msg');
    if (state.mode === 'demo') {
      msg.hidden = false; msg.className = 'msg';
      msg.textContent = '미리보기 모드에서는 연결하지 않습니다. (실제 화면은 주소에서 ?demo=1 을 빼면 열립니다)'; 
      return;
    }
    msg.hidden = false; msg.className = 'msg';
    msg.textContent = '확인 중…';
    sbRequest('/rest/v1/bus_config?id=eq.main&select=updated_at')
      .then(function (rows) {
        msg.className = 'msg ok';
        if (!rows || !rows[0]) {
          msg.textContent = '연결됐지만 DB에 노선이 아직 없어요. 차량·노선 탭에서 [기본 노선 DB에 초기 저장]을 눌러 주세요.';
          state.remoteConfigEmpty = true;
          updateSeedBox();
          return;
        }
        msg.textContent = '연결됨. 설정 ' + (rows[0].updated_at || '기본값');
      })
      .catch(function (err) {
        msg.className = 'msg err';
        msg.textContent = '연결 실패: ' + friendlyError(err);
      });
  }

  function exportJSON() {
    var data = { version: CFG.appVersion, exported_at: new Date().toISOString(), config: state.config };
    if (state.students && state.students.length) data.students = state.students;
    downloadText(JSON.stringify(data, null, 2), 'kkum-bus-backup-' + Date.now() + '.json', 'application/json');
  }

  function importJSON(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result));
        if (data.config) {
          state.config = mergeConfig(DEFAULTS, data.config);
          writeLS(LS.config, state.config);
        }
        if (data.students && state.mode === 'demo') {
          state.students = data.students;
          writeLS(LS.students, state.students);
        }
        renderBusChips(); renderRoutes(); renderStudents();
        window.alert('가져왔어요.');
      } catch (e) {
        window.alert('JSON 파일을 읽지 못했어요.');
      }
    };
    reader.readAsText(file);
  }

  /* ---- 데이터 초기화 (되돌릴 수 없음) ----
     세 가지 모두 확인 모달에서 '초기화'를 정확히 입력해야 실행 버튼이 열립니다. */
  var RESET_WORD = '초기화';

  function resetKindInfo(kind) {
    if (kind === 'students') {
      return {
        title: '유아 명단만 전체 삭제',
        detail: '등록된 유아 명단과 학부모 조회 기록(조회 횟수·마지막 조회 시각)을 모두 삭제합니다.',
        keep: '노선·정류장 사진·동승보호자 연락처는 그대로 유지됩니다.',
        action: '유아 명단 삭제'
      };
    }
    if (kind === 'routes') {
      return {
        title: '노선·정류장 사진만 비우기',
        detail: '8대 차량의 등원·하원 노선, 동승보호자 이름·연락처, 정류장 사진과 상세 위치를 모두 비웁니다.',
        keep: '유아 명단은 그대로 유지됩니다.',
        action: '노선·사진 비우기'
      };
    }
    return {
      title: '시스템 전체 초기화',
      detail: '유아 명단과 조회 기록, 8대 차량의 노선·동승보호자 정보·정류장 사진·상세 위치를 모두 비웁니다.',
      keep: '이 작업은 되돌릴 수 없습니다.',
      action: '전체 초기화'
    };
  }

  function showResetMsg(text, kind) {
    var el = $('reset-modal-msg');
    if (!el) return;
    el.hidden = !text;
    el.className = 'msg' + (kind === 'err' ? ' err' : kind === 'ok' ? ' ok' : '');
    el.textContent = text || '';
  }

  function showResetStatus(text, kind) {
    var el = $('reset-status');
    if (!el) return;
    el.hidden = !text;
    el.className = 'msg' + (kind === 'err' ? ' err' : kind === 'ok' ? ' ok' : '');
    el.textContent = text || '';
  }

  /* 확인 입력값이 정확히 '초기화'일 때만 실행 버튼을 연다 */
  function syncResetConfirm() {
    var btn = $('reset-confirm');
    if (!btn || state.resetBusy) return;
    var v = $('reset-input') ? $('reset-input').value.trim() : '';
    btn.disabled = !(state.resetKind && v === RESET_WORD);
  }

  function openResetPrompt(kind) {
    if (state.resetBusy) return;
    var info = resetKindInfo(kind);
    state.resetKind = kind;
    $('reset-title').textContent = info.title;
    $('reset-detail').textContent = info.detail;
    $('reset-keep').textContent = info.keep;
    $('reset-input').value = '';
    $('reset-confirm').textContent = info.action;
    $('reset-confirm').disabled = true;
    showResetMsg('');
    $('reset-modal').hidden = false;
    document.body.style.overflow = 'hidden';
    try { $('reset-input').focus(); } catch (e) {}
  }

  function closeResetPrompt() {
    if (state.resetBusy) return;
    state.resetKind = null;
    $('reset-modal').hidden = true;
    $('reset-input').value = '';
    showResetMsg('');
  }

  /* 유아 명단과 조회 기록을 모두 삭제 (노선·사진·연락처는 유지) */
  function clearStudentsNow(onProgress) {
    if (state.mode === 'demo') {
      var n = (state.students || []).length;
      state.students = [];
      state.lastStudent = null;
      writeLS(LS.students, []);
      renderStudents();
      return Promise.resolve({ count: n });
    }
    return Store.listStudents(state.pin).then(function (list) {
      list = list || [];
      var total = list.length;
      if (!total) {
        state.students = [];
        renderStudents();
        return { count: 0 };
      }
      var pos = 0, done = 0, active = 0, firstErr = null, settled = false;
      return new Promise(function (resolve, reject) {
        function finishOk() {
          if (settled) return;
          settled = true;
          state.students = [];
          state.lastStudent = null;
          renderStudents();
          resolve({ count: done });
        }
        function launch() {
          if (settled || firstErr) return;
          while (active < 5 && pos < total) {
            (function (s) {
              active++;
              Store.deleteStudent(state.pin, s.id).then(function () {
                active--;
                done++;
                if (onProgress) onProgress(done, total);
                if (pos >= total && active === 0) finishOk();
                else launch();
              }).catch(function (err) {
                active--;
                if (!firstErr) firstErr = err;
                if (active === 0 && !settled) {
                  settled = true;
                  loadStudents();
                  reject({ error: firstErr, deleted: done, total: total });
                }
              });
            })(list[pos++]);
          }
        }
        launch();
      });
    });
  }

  /* 노선·동승보호자·정류장 사진·상세위치를 비운 빈 설정.
     DB에 config 가 비어 보이면 maybeSeedConfig()가 기본 노선을 다시 자동 저장하므로,
     8대 차량 틀과 '비움' 표시(#cleared)가 든 빈 구조를 저장해 빈 상태를 유지합니다. */
  function clearedConfig() {
    var routes = {}, stops = {}, escorts = {};
    var buses = (state.config && state.config.buses) || (DEFAULTS && DEFAULTS.buses) || [];
    buses.forEach(function (b) { routes[b.id] = { am: [], pm: [] }; });
    stops[CLEARED_KEY] = { desc: '', photo: '' };
    return {
      school: (DEFAULTS && DEFAULTS.school) || (state.config && state.config.school) || '',
      routesUpdatedAt: new Date().toISOString(),
      routesNotice: '',
      buses: clone(buses),
      routes: routes,
      stops: stops,
      escorts: escorts
    };
  }

  /* 노선·정류장 사진만 비우기 (유아 명단은 유지) */
  function clearRoutesNow() {
    var snapshot = clone(state.config);
    var cleared = clearedConfig();
    return Store.saveConfig(state.pin, cleared).then(function () {
      state.config = mergeConfig(DEFAULTS, cleared);
      state.remoteConfigEmpty = false;
      state.routePreview = null;
      state.photoUndo = null;
      if ($('route-xlsx-preview')) { $('route-xlsx-preview').hidden = true; $('route-xlsx-preview').innerHTML = ''; }
      updateSeedBox();
      renderBusChips();
      renderRoutes();
      return { ok: true };
    }).catch(function (err) {
      state.config = snapshot;
      renderBusChips();
      renderRoutes();
      throw err;
    });
  }

  function runConfirmedReset() {
    var kind = state.resetKind;
    if (!kind || state.resetBusy) return;
    var typed = $('reset-input') ? $('reset-input').value.trim() : '';
    if (typed !== RESET_WORD) { syncResetConfirm(); return; }

    state.resetBusy = true;
    var btn = $('reset-confirm');
    var cancelBtn = $('reset-cancel');
    btn.disabled = true;
    btn.textContent = '초기화하는 중…';
    if (cancelBtn) cancelBtn.disabled = true;
    showResetMsg('');
    showResetStatus('');

    function onProgress(done, total) {
      showResetMsg('유아 명단을 삭제하는 중… (' + done + '/' + total + ')', '');
    }

    var job;
    if (kind === 'students') {
      job = clearStudentsNow(onProgress).then(function (r) { return { students: r.count }; });
    } else if (kind === 'routes') {
      job = clearRoutesNow().then(function () { return {}; });
    } else {
      job = clearStudentsNow(onProgress).then(function (r) {
        return clearRoutesNow().then(function () { return { students: r.count }; });
      });
    }

    job.then(function (res) {
      state.resetBusy = false;
      if (cancelBtn) cancelBtn.disabled = false;
      state.resetKind = null;
      $('reset-modal').hidden = true;
      $('reset-input').value = '';
      var text;
      if (kind === 'students') {
        text = '유아 명단 ' + (res.students || 0) + '명과 학부모 조회 기록을 모두 삭제했어요. 노선·정류장 사진·동승보호자 연락처는 그대로입니다.';
      } else if (kind === 'routes') {
        text = '노선·정류장 사진·동승보호자 정보를 모두 비웠어요. 새 노선 엑셀을 올리거나 차량·노선에서 다시 입력해 저장하면 바로 반영됩니다.';
      } else {
        text = '시스템 전체 초기화를 마쳤어요. 유아 명단 ' + (res.students || 0) + '명과 노선·사진·연락처를 모두 비웠습니다.';
      }
      showResetStatus(text, 'ok');
    }).catch(function (err) {
      state.resetBusy = false;
      if (cancelBtn) cancelBtn.disabled = false;
      var info = resetKindInfo(kind);
      btn.textContent = info.action;
      if (err && typeof err === 'object' && err.deleted != null) {
        showResetMsg('유아 명단을 모두 삭제하지 못했어요. ' + err.total + '명 중 ' + err.deleted + '명만 삭제했어요. ' + friendlyError(err.error), 'err');
        showResetStatus('유아 명단 삭제가 중간에 멈췄어요(' + err.deleted + '명 삭제됨). 잠시 후 다시 시도해 주세요.', 'err');
      } else {
        showResetMsg('초기화하지 못했어요. ' + friendlyError(err), 'err');
      }
      syncResetConfirm();
    });
  }

  function setNewPin() {
    var v = $('pin-new').value.trim();
    var msg = $('pin-msg');
    if (v.length < 6) {
      msg.hidden = false; msg.className = 'msg err';
      msg.textContent = '6자리 이상으로 정해 주세요.';
      return;
    }
    Store.setPin(state.pin, v).then(function () {
      state.pin = v;
      msg.hidden = false; msg.className = 'msg ok';
      msg.textContent = '비밀번호를 바꿨어요.';
      $('pin-new').value = '';
    }).catch(function (err) {
      msg.hidden = false; msg.className = 'msg err';
      msg.textContent = '바꾸지 못했어요. ' + ((err && err.message) || '');
    });
  }

  /* -------------------------------------------------------------- events */
  function bindEvents() {
    $('lookup-form').addEventListener('submit', function (e) {
      e.preventDefault();
      doLookup();
    });
    $('in-birth').addEventListener('input', function () {
      this.value = digits(this.value).slice(0, 6);
    });
    $('in-name').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); $('in-birth').focus(); }
    });

    $('demo-fill').addEventListener('click', function () {
      $('in-name').value = '김민준';
      $('in-birth').value = '220315';
      doLookup();
    });

    $('result').addEventListener('click', function (e) {
      var t = e.target;
      while (t && t !== this) {
        if (t.getAttribute && t.getAttribute('data-photo')) {
          openPhoto(t.getAttribute('data-photo'), t.getAttribute('data-caption'));
          return;
        }
        t = t.parentNode;
      }
    });
    $('photo-close').addEventListener('click', closePhoto);
    $('photo-modal').addEventListener('click', function (e) {
      if (e.target === this) closePhoto();
    });

    $('admin-open').addEventListener('click', openAdmin);
    Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (el) {
      el.addEventListener('click', closeAdmin);
    });
    $('admin-login-btn').addEventListener('click', login);
    $('admin-pin').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); login(); }
    });

    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (btn) {
      btn.addEventListener('click', function () {
        Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
          b.className = 'tab' + (b === btn ? ' is-on' : '');
        });
        ['students', 'routes', 'data'].forEach(function (t) {
          $('tab-' + t).hidden = (t !== btn.getAttribute('data-tab'));
        });
      });
    });

    $('stu-search').addEventListener('input', renderStudents);
    $('stu-filters').addEventListener('click', function (e) {
      var t = e.target;
      while (t && t !== this && !(t.getAttribute && t.getAttribute('data-filter'))) t = t.parentNode;
      if (!t || t === this) return;
      state.stuFilter = t.getAttribute('data-filter') || 'all';
      renderStudents();
    });
    $('view-refresh').addEventListener('click', function () {
      var btn = this;
      btn.disabled = true;
      loadStudents();
      window.setTimeout(function () { btn.disabled = false; }, 800);
    });
    $('stu-add').addEventListener('click', function () { openEditor(null); });
    $('stu-save').addEventListener('click', saveStudentFromEditor);
    $('stu-cancel').addEventListener('click', function () { $('stu-editor').hidden = true; });
    $('stu-list').addEventListener('click', function (e) {
      var t = e.target;
      if (t.getAttribute('data-edit')) {
        var id = t.getAttribute('data-edit');
        var hit = state.students.filter(function (s) { return s.id === id; })[0];
        if (hit) openEditor(hit);
      } else if (t.getAttribute('data-del')) {
        var did = t.getAttribute('data-del');
        var s = state.students.filter(function (x) { return x.id === did; })[0];
        if (!s) return;
        if (!window.confirm(s.name + ' 원아를 명단에서 삭제할까요?')) return;
        Store.deleteStudent(state.pin, did).then(function () { loadStudents(); });
      }
    });
    $('f-am-bus').addEventListener('change', function () {
      $('f-am-stop').innerHTML = stopOptions(this.value, '');
    });
    $('f-pm-bus').addEventListener('change', function () {
      $('f-pm-stop').innerHTML = stopOptions(this.value, '');
    });

    $('csv-toggle').addEventListener('click', function () {
      $('csv-panel').hidden = !$('csv-panel').hidden;
      if (!$('csv-panel').hidden) ensureXlsx(function () {}); /* 미리 불러 둠 */
    });
    $('csv-cancel').addEventListener('click', function () { $('csv-panel').hidden = true; });
    $('csv-template').addEventListener('click', downloadTemplate);
    $('csv-apply').addEventListener('click', applyCsv);
    $('csv-file').addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = ''; /* 같은 파일을 다시 골라도 읽도록 */
      if (!f) return;
      handleUploadFile(f);
    });
    $('route-seed').addEventListener('click', function () { seedDefaultConfig(true); });

    $('bus-chips').addEventListener('click', function (e) {
      if (state.scopePrompt) return;
      var t = e.target;
      while (t && t !== this && !(t.getAttribute && t.getAttribute('data-bus'))) t = t.parentNode;
      if (!t || t === this) return;
      collectRoutesFromDOM();
      state.activeBus = t.getAttribute('data-bus');
      renderBusChips();
      renderRoutes();
    });

    ['am', 'pm'].forEach(function (period) {
      $('route-' + period).addEventListener('click', function (e) {
        var t = e.target;
        while (t && t !== this && !(t.getAttribute && t.getAttribute('data-act'))) t = t.parentNode;
        if (!t || t === this) return;
        var act = t.getAttribute('data-act');
        var row = t;
        while (row && row !== this && !(row.getAttribute && row.getAttribute('data-i') !== null)) row = row.parentNode;
        if (!row || row === this) return;
        var i = parseInt(row.getAttribute('data-i'), 10);

        if (act === 'photo') { pickPhoto(row); return; }
        if (act === 'delphoto') {
          var stopInput = row.querySelector('[data-f="stop"]');
          var nm = stopInput ? stopInput.value.trim() : '';
          if (nm) {
            collectRoutesFromDOM();
            var gov = governingKey(nm, state.activeBus, period);
            if (gov) {
              clearVariantField(stopInfo(nm), gov, 'photo');
            } else {
              if (stopUseKeys(nm).length > 1 &&
                  !window.confirm('이 정류장 사진을 공통에서 지울까요?\n따로 설정한 차량·방향 사진은 그대로 남아요.')) return;
              stopInfo(nm).photo = '';
            }
            renderRoutes();
          }
          return;
        }
        if (act === 'clearvariant') {
          var stopInput2 = row.querySelector('[data-f="stop"]');
          var nm2 = stopInput2 ? stopInput2.value.trim() : '';
          if (nm2) {
            collectRoutesFromDOM();
            var gov2 = governingKey(nm2, state.activeBus, period);
            if (gov2) deleteVariant(stopInfo(nm2), gov2);
            renderRoutes();
          }
          return;
        }
        if (act === 'del') {
          if (!window.confirm('이 정류장을 노선에서 뺄까요? (저장해야 반영됩니다)')) return;
          collectRoutesFromDOM();
          var route = state.config.routes[state.activeBus];
          var arr = period === 'am' ? route.am : route.pm;
          arr.splice(i, 1);
          $('route-' + period).innerHTML = routeRowsHTML(state.activeBus, period);
        }
      });
      /* 상세 위치 칸을 고치고 다른 곳을 누르면(change) 바로 반영하거나 적용 범위를 물어봐요 */
      $('route-' + period).addEventListener('change', function (e) {
        var t = e.target;
        if (!t || !t.getAttribute || t.getAttribute('data-f') !== 'desc') return;
        var row = t;
        while (row && row !== this && !(row.getAttribute && row.getAttribute('data-i') !== null)) row = row.parentNode;
        if (!row || row === this) return;
        onDescChange(row);
      });
    });

    if ($('scope-options')) {
      $('scope-options').addEventListener('click', function (e) {
        var t = e.target;
        while (t && t !== this && !(t.getAttribute && t.getAttribute('data-scope-key') !== null)) t = t.parentNode;
        if (!t || t === this) return;
        chooseScope(t.getAttribute('data-scope-key') || '');
      });
      $('scope-cancel').addEventListener('click', function () { closeScopePrompt(false); });
      $('scope-modal').addEventListener('click', function (e) {
        if (e.target && e.target.getAttribute && e.target.getAttribute('data-scope-cancel')) closeScopePrompt(false);
      });
    }

    Array.prototype.forEach.call(document.querySelectorAll('[data-add-stop]'), function (btn) {
      btn.addEventListener('click', function () {
        addStop(btn.getAttribute('data-add-stop'));
      });
    });

    $('route-save').addEventListener('click', saveRoutes);

    $('route-xlsx-download').addEventListener('click', function () { downloadRouteXlsx(false); });
    $('route-xlsx-template').addEventListener('click', function () { downloadRouteXlsx(true); });
    $('route-xlsx-file').addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = ''; /* 같은 파일을 다시 골라도 읽도록 */
      if (!f) return;
      handleRouteFile(f);
    });
    $('route-xlsx-preview').addEventListener('click', function (e) {
      var id = e.target && e.target.id;
      if (id === 'route-xlsx-apply') applyRoutePreview();
      else if (id === 'route-xlsx-cancel') closeRoutePreview();
    });
    $('bulk-photo-file').addEventListener('change', function () {
      var list = Array.prototype.slice.call(this.files || []);
      this.value = '';
      if (!list.length) return;
      handleBulkPhotos(list);
    });
    $('bulk-photo-preview').addEventListener('click', function (e) {
      if (e.target && e.target.id === 'bulk-photo-undo') undoBulkPhotos();
    });

    $('btn-ping').addEventListener('click', pingSupabase);
    $('btn-export').addEventListener('click', exportJSON);

    /* 데이터 초기화 3종 + 확인 모달 */
    $('btn-reset-students').addEventListener('click', function () { openResetPrompt('students'); });
    $('btn-reset-routes').addEventListener('click', function () { openResetPrompt('routes'); });
    $('btn-reset-all').addEventListener('click', function () { openResetPrompt('all'); });
    $('reset-input').addEventListener('input', syncResetConfirm);
    $('reset-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); if (!$('reset-confirm').disabled) runConfirmedReset(); }
    });
    $('reset-confirm').addEventListener('click', runConfirmedReset);
    $('reset-cancel').addEventListener('click', closeResetPrompt);
    $('reset-modal').addEventListener('click', function (e) {
      if (e.target && e.target.getAttribute && e.target.getAttribute('data-reset-cancel')) closeResetPrompt();
    });
    $('file-import').addEventListener('change', function () {
      var f = this.files && this.files[0];
      if (f) importJSON(f);
    });
    $('btn-setpin').addEventListener('click', setNewPin);
    $('btn-logout').addEventListener('click', function () {
      state.pin = null;
      $('admin-app').hidden = true;
      $('admin-login').hidden = false;
      $('admin-pin').value = '';
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if ($('reset-modal') && !$('reset-modal').hidden) closeResetPrompt();
      else if ($('scope-modal') && !$('scope-modal').hidden) closeScopePrompt(false);
      else if (!$('photo-modal').hidden) closePhoto();
      else if (!$('admin').hidden) closeAdmin();
    });
  }

  /* ------------------------------------------------------------------ boot */
  function boot() {
    $('app-ver').textContent = CFG.appVersion || '';
    if (state.mode === 'demo') {
      $('demo-bar').hidden = false;
      if (previewRequested() && !CFG.demoMode) {
        var label = $('demo-bar').querySelector('span');
        if (label) label.textContent = '미리보기 · 샘플 데이터로 보입니다';
      }
      state.students = readLS(LS.students, DEMO_SEED);
      if (!state.students || typeof state.students.slice !== 'function') state.students = clone(DEMO_SEED);
      /* 예전에 저장된 데모 명단에 없던 조회 기록 칸을 0 으로 맞춥니다. */
      state.students.forEach(function (s) { s.view_count = viewCountOf(s); });
      if (!readLS(LS.students, null)) writeLS(LS.students, state.students);
      var lsCfg = readLS(LS.config, null);
      /* 예전 데모 저장본(저장 시각 없음)은 옛 노선으로 보고, 새 노선도(data.js)를 씁니다. */
      if (lsCfg && !lsCfg.updated_at) lsCfg.updated_at = '2000-01-01T00:00:00+09:00';
      state.config = mergeConfig(DEFAULTS, lsCfg);
    } else {
      state.config = mergeConfig(DEFAULTS, null);
      loadRemoteConfig();
    }
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
