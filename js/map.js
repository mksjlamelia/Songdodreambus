/* =========================================================================
   인천송도꿈유아학교 · 통학차량 탑승안내 시스템 8개 노선 지도
   -------------------------------------------------------------------------
   * 노선·시각·색상: js/data.js 의 BUS_DEFAULTS (없으면 Supabase bus_config)
   * 정류장 좌표: js/stop_coords.js 의 BUS_STOP_COORDS
   * 지도: Leaflet + OpenStreetMap / CARTO Voyager 타일
   * 원아 명단(bus_students)은 읽지 않습니다. 노선 설정(bus_config)만 읽습니다.
   * 인앱 브라우저 호환을 위해 ES5 문법(문자열 연결, function)으로 작성했습니다.
   ========================================================================= */
(function () {
  'use strict';

  var CFG = window.BUS_CONFIG || {};
  var DEF = window.BUS_DEFAULTS || { buses: [], routes: {}, stops: {} };
  var CO = window.BUS_STOP_COORDS || { stops: {}, alias: [] };
  var P = window.BUS_PARSE || null;

  /* ---------------------------------------------------------------- util */
  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* '0명(미탑승) 정류장' 표시용: data.js 에 pax:0 으로 적힌 정류장 */
  function isZero(e) { return !!e && e.pax === 0; }
  function tmOf(e) { return (e && e.time) ? String(e.time) : ''; }

  /* DB·파일의 시각 문자열을 브라우저별 차이 없이 밀리초로 바꿉니다.
     (Postgres 는 2026-12-03T22:45:20.89795+00:00 처럼 소수점을 길게 돌려줍니다) */
  function parseTs(s) {
    var v = String(s == null ? '' : s).trim();
    if (!v) return NaN;
    var m = v.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,9}))?\s*(Z|[+-]\d{2}:?\d{2})?$/i);
    if (!m) return Date.parse(v);
    var tz = m[8] || '+09:00';            /* 시간대가 없으면 한국 시각으로 봅니다 */
    if (/^[+-]\d{4}$/.test(tz)) tz = tz.slice(0, 3) + ':' + tz.slice(3);
    if (/^z$/i.test(tz)) tz = 'Z';
    var ms = m[7] ? (m[7] + '000').slice(0, 3) : '000';
    var iso = m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + (m[6] || '00') + '.' + ms + tz;
    var t = Date.parse(iso);
    return isNaN(t) ? Date.parse(v) : t;
  }

  /* 내장 기본 노선(js/data.js)이 DB 저장본보다 새로운지 */
  function defaultRoutesNewer(savedAt) {
    var mine = parseTs(DEF.routesUpdatedAt);
    var db = parseTs(savedAt);
    if (isNaN(mine) || isNaN(db)) return false;
    return mine > db;
  }
  /* 2026-12-06T11:10:00+09:00 -> 2026.12.6. */
  function dstr(iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    return m[1] + '.' + parseInt(m[2], 10) + '.' + parseInt(m[3], 10) + '.';
  }

  /* 정류장 이름 비교용: 띄어쓰기·가운뎃점·쉼표·괄호 차이 무시 */
  function normBase(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[·ㆍ・.,\/\-()\[\]]/g, '');
  }
  /* 자주 다르게 적히는 표기 통일 (예: 리벤루스 ↔ 리벨루스)
     nk() 를 거친 값은 띄어쓰기·가운뎃점·쉼표·괄호가 지워져 있으므로
     별칭도 같은 방식으로 지워서 비교합니다. */
  function aliasClean(x) {
    return String(x == null ? '' : x).replace(/\s+/g, '').replace(/[·ㆍ・.,\/\-()\[\]]/g, '');
  }
  function applyAlias(v) {
    var al = CO.alias || [], i, a, b;
    for (i = 0; i < al.length; i++) {
      a = aliasClean(al[i][0]);
      b = aliasClean(al[i][1]);
      /* 이미 지금 표기로 적혀 있으면(예: 위드프리상뜨주상복합/풍림아이원1) 건너뜁니다 */
      if (!a || a === b || v.indexOf(a) < 0) continue;
      if (b && v.indexOf(b) > -1) continue;
      v = v.split(a).join(b);
    }
    return v;
  }
  /* 관리자 화면·엑셀에서 정류장 이름을 바꾼 기록(stops['#renames']: 옛 이름 → 새 이름).
     좌표는 옛 이름으로 저장돼 있으므로, 새 이름으로 찾으면 옛 이름(좌표 키)으로 되돌려 찾습니다. */
  var DYN_COORD = {};
  function nkBase(s) { return applyAlias(normBase(s)); }
  function nk(s) {
    var v = nkBase(s), n = 0;
    /* 이름을 여러 번 바꿨으면 옛 이름까지 이어 따라갑니다 */
    while (DYN_COORD[v] && DYN_COORD[v] !== v && n < 5) { v = DYN_COORD[v]; n++; }
    return v;
  }
  function rebuildDynCoords() {
    DYN_COORD = {};
    var st = state.config && state.config.stops;
    var r = st && st['#renames'];
    var k;
    if (!r || typeof r !== 'object') return;
    for (k in r) {
      if (!Object.prototype.hasOwnProperty.call(r, k) || !r[k]) continue;
      DYN_COORD[nkBase(r[k])] = nkBase(k);
    }
  }

  /* 밝은 색 위에는 어두운 글자 */
  function inkDark(color) {
    var m = String(color || '').match(/^#?([0-9a-f]{6})$/i);
    if (!m) return false;
    var n = parseInt(m[1], 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    function lin(c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    var L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    return (L + 0.05) / 0.05 > 4.5;
  }

  /* 정류장 설명·사진 합치기
     preferBase: 앱의 노선 파일(js/data.js)이 서버 저장본보다 새 노선도일 때 true.
     이때는 새 노선도에 적힌 상세 위치(data.js 설명)를 쓰고,
     관리자 화면에서 올린 사진(data:…)은 그대로 살립니다. */
  function mergeStopPair(bv, sv, preferBase) {
    bv = bv || {}; sv = sv || {};
    var photo = (sv.photo && sv.photo.indexOf('data:') === 0) ? sv.photo : (bv.photo || sv.photo || '');
    var desc = (preferBase && bv.desc) ? bv.desc : (sv.desc || bv.desc || '');
    return { desc: desc || '', photo: photo || '' };
  }
  function mergeStops(baseStops, savedStops, preferBase) {
    var out = baseStops || {}, k;
    if (!savedStops || typeof savedStops !== 'object') return out;
    for (k in savedStops) {
      if (!Object.prototype.hasOwnProperty.call(savedStops, k)) continue;
      if (k === '#cleared' || k === '#renames') continue;   /* 예약 키 */
      var sv = savedStops[k];
      if (!sv || typeof sv !== 'object') continue;
      var bv = out[k];
      if (!bv) { out[k] = sv; continue; }
      var m = mergeStopPair(bv, sv, preferBase);
      /* 범위별 전용 설정(variants) 합치기 */
      var bvar = (bv.variants && typeof bv.variants === 'object') ? bv.variants : {};
      var svar = (sv.variants && typeof sv.variants === 'object') ? sv.variants : {};
      var keys = {}, has = false, vk;
      for (vk in bvar) if (Object.prototype.hasOwnProperty.call(bvar, vk)) keys[vk] = 1;
      for (vk in svar) if (Object.prototype.hasOwnProperty.call(svar, vk)) keys[vk] = 1;
      var vars = {};
      for (vk in keys) {
        if (!Object.prototype.hasOwnProperty.call(keys, vk)) continue;
        var vm = mergeStopPair(bvar[vk], svar[vk], preferBase);
        if (vm.desc || vm.photo) { vars[vk] = vm; has = true; }
      }
      if (has) m.variants = vars;
      out[k] = m;
    }
    return out;
  }

  /* 정류장 이름 + 차량·방향에 맞는 상세위치·사진 (없으면 공통)
     조회 순서: 차량+등/하원 → 등/하원 → 차량 → 공통 */
  function stopResolve(name, busId, period) {
    var st = (state.config.stops && state.config.stops[name]) || {};
    if (P && P.resolveStopInfo) return P.resolveStopInfo(st, busId, period);
    return { desc: st.desc || '', photo: st.photo || '', descFrom: st.desc ? 'common' : '', photoFrom: st.photo ? 'common' : '' };
  }

  function mergeConfig(base, saved, preferBaseStops) {
    var out = clone(base);
    if (!saved || typeof saved !== 'object') return out;
    if (saved.routes && Object.keys(saved.routes).length) out.routes = saved.routes;
    if (saved.stops && saved.stops['#cleared']) {
      out.stops = mergeStops({}, saved.stops, !!preferBaseStops);
    } else if (saved.stops) out.stops = mergeStops(out.stops || {}, saved.stops, !!preferBaseStops);
    if (saved.buses && saved.buses.length === 8) out.buses = saved.buses;
    return out;
  }

  /* ------------------------------------------------------- 좌표 찾기 색인 */
  var CI = {};
  (function () {
    var s = CO.stops || {}, k;
    for (k in s) {
      if (!Object.prototype.hasOwnProperty.call(s, k)) continue;
      if (typeof s[k].lat !== 'number' || typeof s[k].lng !== 'number') continue;
      CI[nk(k)] = { name: k, lat: s[k].lat, lng: s[k].lng, place: s[k].place || '' };
    }
  })();
  function coord(name) { return CI[nk(name)] || null; }

  /* ----------------------------------------------------------------- 상태 */
  var SC = CO.school || { name: DEF.school || '유치원', lat: 37.370479, lng: 126.661495 };
  var state = {
    period: 'am',
    solo: null,      /* 한 대만 강조 */
    off: {},         /* 지도에서 숨긴 차량 */
    config: mergeConfig(DEF, null),
    source: 'default',
    dbAt: '',
    missing: {}
  };

  var map = null;
  var schoolMarker = null;
  var busMarkers = {};   /* busId -> { 정류장이름: marker } */
  var stopRows = {};     /* 정류장이름 -> [{bus,time,idx}] (등·하원 현재 시간대 전체) */

  function busById(id) {
    var list = state.config.buses || [], i;
    for (i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return { id: id, name: id, color: '#8A97A8' };
  }
  function routeOf(id) {
    var r = state.config.routes || {};
    return (r[id] || {})[state.period] || [];
  }
  function isOn(id) { return !state.off[id]; }
  function anyOff() {
    var k;
    for (k in state.off) if (Object.prototype.hasOwnProperty.call(state.off, k) && state.off[k]) return true;
    return false;
  }

  /* 차량별 총 운행 소요시간·거리 (2027학년도 1차 노선도 비고)
     정류장별 시각이 없을 때 '운행 25분 · 8km' 처럼 보여 줍니다. */
  function routeMeta(id) {
    var m = (DEF && DEF.routeMeta) || {};
    var b = m[id] || {};
    var v = b[state.period] || null;
    return (v && (v.minutes || v.km)) ? v : null;
  }
  function metaText(m) {
    if (!m) return '';
    var parts = [];
    if (m.minutes) parts.push(m.minutes + '분');
    if (m.km) parts.push(m.km + 'km');
    return parts.length ? '운행 ' + parts.join(' · ') : '';
  }

  /* -------------------------------------------------------- 원격 노선 읽기 */
  function sbBase() { return String(CFG.supabaseUrl || '').replace(/\/+$/, ''); }

  function loadRemoteConfig() {
    var key = String(CFG.supabaseKey || '');
    if (!CFG.supabaseUrl || !key || !window.fetch) return Promise.resolve();

    var headers = { 'apikey': key };
    /* sb_publishable_... 공개 키는 apikey 헤더로만 인증합니다. */
    if (key.indexOf('sb_publishable_') !== 0 && key.indexOf('sb_secret_') !== 0) {
      headers['Authorization'] = 'Bearer ' + key;
    }

    var opts = { headers: headers };
    /* 노선을 저장한 직후 예전 응답이 남지 않도록 */
    opts.cache = 'no-store';
    var ctl = null, timer = null;
    if (window.AbortController) {
      ctl = new AbortController();
      opts.signal = ctl.signal;
      timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 6000);
    }

    var url = sbBase() + '/rest/v1/bus_config?id=eq.main&select=routes,stops,updated_at';
    return fetch(url, opts)
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (rows) {
        var row = rows && rows[0];
        if (row && row.routes && Object.keys(row.routes).length) {
          if (defaultRoutesNewer(row.updated_at)) {
            /* DB에 저장된 노선이 이 파일(data.js)보다 오래된 옛날 노선이면
               기본 노선을 그대로 씁니다. (정류장 설명·사진만 DB 값 반영)
               관리자 화면에서 노선을 새로 저장하면 DB 시각이 더 최근이 되어 DB 노선을 씁니다. */
            state.config = mergeConfig(DEF, { stops: row.stops }, true);
            state.source = 'default-newer';
            state.dbAt = row.updated_at || '';
          } else {
            state.config = mergeConfig(DEF, row);
            state.source = 'db';
          }
          rebuildDynCoords();
        }
      })
      .catch(function () { /* 실패하면 내장 기본 노선 그대로 사용 */ });
  }

  /* ------------------------------------------------------------------ 지도 */
  function initMap() {
    map = L.map('map', {
      zoomControl: true,
      minZoom: 10,
      maxZoom: 19,
      worldCopyJump: true
    });
    map.setView([SC.lat, SC.lng], 13);

    /* 오픈스트리트맵 기본 타일 (키가 필요 없고 한국어 지명이 나옵니다) */
    var tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      subdomains: 'abc',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 기여자'
    }).addTo(map);

    /* 타일이 여러 번 실패하면 다른 오픈스트리트맵 타일 서버로 한 번 바꿔 봅니다. */
    var errs = 0, swapped = false;
    tiles.on('tileerror', function () {
      errs++;
      if (errs >= 4 && !swapped) {
        swapped = true;
        try { map.removeLayer(tiles); } catch (e) {}
        L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 기여자'
        }).addTo(map);
      }
    });

    /* 팝업의 차량 줄을 누르면 그 차량만 강조 */
    map.getContainer().addEventListener('click', function (e) {
      var t = e.target, hit = null;
      while (t && t !== map.getContainer()) {
        if (t.getAttribute && t.getAttribute('data-gob')) { hit = t.getAttribute('data-gob'); break; }
        t = t.parentNode;
      }
      if (hit) { setSolo(hit); map.closePopup(); }
    });

    L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);
  }

  /* 같은 정류장을 여러 차량이 쓸 때 마커가 겹치지 않게 살짝 밀기 */
  function offsetLatLng(lat, lng, i, n) {
    if (n < 2) return [lat, lng];
    var ang = (-Math.PI / 2) + (2 * Math.PI * i / n);
    var r = 0.00024;
    return [lat + r * Math.sin(ang), lng + (r * Math.cos(ang)) / Math.cos(lat * Math.PI / 180)];
  }

  function clearBusLayers() {
    if (schoolMarker) { try { map.removeLayer(schoolMarker); } catch (e) {} schoolMarker = null; }
    var old = [], i;
    map.eachLayer(function (l) { if (l.__bus) old.push(l); });
    for (i = 0; i < old.length; i++) { try { map.removeLayer(old[i]); } catch (e) {} }
    busMarkers = {};
    stopRows = {};
  }

  function popupHtml(name, focusBusId) {
    var rows = stopRows[name] || [];
    /* 이 정류장 마커를 누른 차량의 등·하원(현재 방향) 기준 상세위치·사진 */
    var info = stopResolve(name, focusBusId || null, state.period);
    var h = '<div class="pp"><div class="pp-h">' + esc(name) + '</div>';
    if (info.desc) h += '<p class="pp-d">' + esc(info.desc) + '</p>';
    h += '<div class="pp-rows">';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var ri = stopResolve(name, r.bus.id, state.period);
      var diffDesc = ri.desc && ri.desc !== info.desc;
      var diffPhoto = ri.photo && ri.photo !== info.photo;
      h += '<button type="button" class="pp-row" data-gob="' + esc(r.bus.id) + '">' +
             '<span class="sw" style="background:' + esc(r.bus.color) + '"></span>' +
             '<b>' + esc(r.bus.name) + '</b>' +
             '<span class="tm' + (isZero(r) ? ' is-zero' : '') + '">' + esc(tmOf(r) || '시각 미정') +
               (isZero(r) ? '<span class="pax0">(0명)</span>' : '') + '</span>' +
             '<span class="tm nth">' + r.idx + '번째</span>' +
           '</button>';
      if (diffDesc || diffPhoto) {
        h += '<div class="pp-row-extra">' +
             (diffPhoto ? '<img class="pp-mini" src="' + esc(ri.photo) + '" alt="' + esc(r.bus.name) + ' 정류장 사진" loading="lazy">' : '') +
             (diffDesc ? '<span>' + esc(ri.desc) + '</span>' : '') + '</div>';
      }
    }
    h += '</div>';
    if (info.photo) {
      h += '<img class="pp-img" src="' + esc(info.photo) + '" alt="' + esc(name) + ' 정류장 사진" loading="lazy">';
    }
    h += '<p class="pp-n">' + (state.period === 'am' ? '등원' : '하원') + ' 순서 기준입니다.</p>';
    return h;
  }

  function draw() {
    clearBusLayers();

    var buses = state.config.buses || [], i, j;

    /* 1) 정류장별 차량·시각 (숨긴 차량도 팝업에는 표시) */
    state.missing = {};
    for (i = 0; i < buses.length; i++) {
      var b = buses[i];
      var list = routeOf(b.id), order = 0;
      for (j = 0; j < list.length; j++) {
        var e = list[j];
        if (e.school) continue;
        order++;
        if (!coord(e.stop)) { state.missing[e.stop] = true; continue; }
        if (!stopRows[e.stop]) stopRows[e.stop] = [];
        stopRows[e.stop].push({ bus: b, time: e.time, pax: e.pax, idx: order });
      }
    }

    /* 2) 보이는 차량의 정류장 수 (겹침 방지용) */
    var count = {}, pos = {};
    for (i = 0; i < buses.length; i++) {
      if (!isOn(buses[i].id)) continue;
      var l2 = routeOf(buses[i].id);
      for (j = 0; j < l2.length; j++) {
        if (l2[j].school || !coord(l2[j].stop)) continue;
        count[l2[j].stop] = (count[l2[j].stop] || 0) + 1;
      }
    }

    /* 3) 차량별 선·방향 화살표·번호 마커 */
    for (i = 0; i < buses.length; i++) {
      var bus = buses[i];
      if (!isOn(bus.id)) continue;

      var dim = !!(state.solo && state.solo !== bus.id);
      var route = routeOf(bus.id);
      var pts = [];

      if (state.period === 'pm') pts.push([SC.lat, SC.lng]);
      for (j = 0; j < route.length; j++) {
        if (route[j].school) continue;
        var c = coord(route[j].stop);
        if (c) pts.push([c.lat, c.lng]);
      }
      if (state.period === 'am') pts.push([SC.lat, SC.lng]);

      if (pts.length > 1) {
        /* 흰 테두리 → 색 선 순서로 겹쳐 그려 어두운 지도 위에서도 잘 보이게 */
        var halo = L.polyline(pts, {
          color: '#FFFFFF', weight: dim ? 4 : 9, opacity: dim ? 0.35 : 0.75,
          lineCap: 'round', lineJoin: 'round', interactive: false
        }).addTo(map);
        halo.__bus = 1;

        var line = L.polyline(pts, {
          color: bus.color, weight: dim ? 2 : 4.5, opacity: dim ? 0.28 : 0.92,
          lineCap: 'round', lineJoin: 'round'
        }).addTo(map);
        line.__bus = 1;

        /* 진행 방향 화살표 */
        for (j = 0; j < pts.length - 1; j++) {
          var a = L.latLng(pts[j][0], pts[j][1]);
          var z = L.latLng(pts[j + 1][0], pts[j + 1][1]);
          if (map.distance(a, z) < 280) continue;
          var mid = [(a.lat + z.lat) / 2, (a.lng + z.lng) / 2];
          var deg = Math.atan2((z.lng - a.lng) * Math.cos(a.lat * Math.PI / 180), (z.lat - a.lat)) * 180 / Math.PI;
          var arrow = L.marker(mid, {
            interactive: false,
            icon: L.divIcon({
              className: 'arw-ico',
              html: '<span class="arw" style="color:' + esc(bus.color) + ';opacity:' + (dim ? 0.25 : 0.95) +
                    ';transform:rotate(' + deg.toFixed(1) + 'deg)">▲</span>',
              iconSize: [12, 12], iconAnchor: [6, 6]
            })
          }).addTo(map);
          arrow.__bus = 1;
        }
      }

      /* 번호 마커 */
      busMarkers[bus.id] = {};
      var order2 = 0;
      for (j = 0; j < route.length; j++) {
        var st = route[j];
        if (st.school) continue;
        order2++;
        var cc = coord(st.stop);
        if (!cc) continue;
        if (!pos[st.stop]) pos[st.stop] = 0;
        var at = offsetLatLng(cc.lat, cc.lng, pos[st.stop], count[st.stop] || 1);
        pos[st.stop]++;

        var mk = L.marker(at, {
          title: st.stop,
          riseOnHover: true,
          icon: L.divIcon({
            className: 'stop-ico',
            html: '<div class="nm' + (inkDark(bus.color) ? ' dark' : '') + '" style="background:' + esc(bus.color) +
                  '">' + order2 + '</div>',
            iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -11]
          })
        }).addTo(map);
        mk.__bus = 1;
        mk.bindPopup(popupHtml(st.stop, bus.id), {
          maxWidth: 268, minWidth: 200, offset: [0, -4],
          autoPan: true, autoPanPadding: [26, 64], keepInView: true
        });

        if (state.solo === bus.id && map.getSize().x >= 620) {
          mk.bindTooltip(st.stop, { permanent: true, direction: 'right', offset: [11, 0], className: 'plain' });
        } else {
          mk.bindTooltip(st.stop, { direction: 'top', offset: [0, -12], className: 'plain' });
        }
        if (dim) mk.setOpacity(0.35);

        busMarkers[bus.id][st.stop] = mk;
      }
    }

    /* 4) 유치원 */
    schoolMarker = L.marker([SC.lat, SC.lng], {
      title: SC.name,
      zIndexOffset: 1200,
      icon: L.divIcon({
        className: 'school-ico',
        html: '<div class="school-pin">🏫</div>',
        iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -15]
      })
    }).addTo(map);
    schoolMarker.__bus = 1;
    schoolMarker.bindTooltip(SC.name, { permanent: true, direction: 'top', offset: [0, -22], className: 'plain strong' });
    schoolMarker.bindPopup(
      '<div class="pp"><div class="pp-h">🏫 ' + esc(SC.name) + '</div>' +
      (SC.addr ? '<p class="pp-d">' + esc(SC.addr) + '</p>' : '') +
      '<p class="pp-n">' + (state.period === 'am' ? '등원: 모든 차량이 마지막에 도착하는 곳' : '하원: 모든 차량이 처음 출발하는 곳') + '</p></div>',
      { maxWidth: 250, autoPan: true, autoPanPadding: [26, 64], keepInView: true }
    );

    renderMissing();
  }

  function fit() {
    var buses = state.config.buses || [], pts = [], i, j;
    for (i = 0; i < buses.length; i++) {
      if (!isOn(buses[i].id)) continue;
      if (state.solo && state.solo !== buses[i].id) continue;
      var list = routeOf(buses[i].id);
      for (j = 0; j < list.length; j++) {
        if (list[j].school) continue;
        var c = coord(list[j].stop);
        if (c) pts.push([c.lat, c.lng]);
      }
    }
    pts.push([SC.lat, SC.lng]);
    var narrow = (map.getSize().x < 820);
    map.fitBounds(L.latLngBounds(pts), {
      padding: narrow ? [20, 26] : [38, 38],
      maxZoom: narrow ? 16 : 15
    });
  }

  /* ------------------------------------------------------------------ 화면 */
  function renderList() {
    var buses = state.config.buses || [], h = '', i;
    for (i = 0; i < buses.length; i++) {
      var b = buses[i];
      var on = isOn(b.id), sel = state.solo === b.id;
      var list = routeOf(b.id), times = [], cnt = 0, j;
      for (j = 0; j < list.length; j++) {
        if (list[j].school) continue;
        cnt++;
        /* 0명(미탑승) 정류장의 구간 시각은 대표 시간에서 뺍니다. */
        if (list[j].time && !isZero(list[j])) times.push(list[j].time);
      }
      var range = times.length ? (times[0] + ' ~ ' + times[times.length - 1]) : '시각 미정';
      /* 시각이 없는 노선도(2027 1차)면 차량 운행 소요시간을 대신 보여 줍니다. */
      if (!times.length) range = metaText(routeMeta(b.id)) || '시각 미정';
      h += '<div class="bus' + (on ? '' : ' off') + (sel ? ' sel' : '') + '" style="--c:' + esc(b.color) + '">' +
             '<button type="button" class="b-btn" data-solo="' + esc(b.id) + '" aria-pressed="' + (sel ? 'true' : 'false') + '">' +
               '<span class="sw" style="background:' + esc(b.color) + '"></span>' +
               '<span class="b-txt"><span class="b-nm">' + esc(b.name) + '</span>' +
               '<span class="b-tm">' + esc(range) + ' · ' + cnt + '곳</span></span>' +
             '</button>' +
             '<button type="button" class="tg" data-tg="' + esc(b.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '"' +
               ' aria-label="' + esc(b.name) + ' 지도에 ' + (on ? '표시 중, 끄기' : '숨김, 켜기') + '"></button>' +
           '</div>';
    }
    $('bus-list').innerHTML = h;
    $('bus-cnt').textContent = buses.length;
    $('reset').hidden = !(state.solo || anyOff());
  }

  function renderDetail() {
    var box = $('detail');
    if (!state.solo) {
      box.innerHTML = '<p class="hint">차량 이름을 누르면 <b>그 차량만 진하게</b> 표시되고, 정류장 순서와 시각이 여기에 나옵니다.</p>' +
                      '<p class="hint dim">오른쪽 스위치로 차량을 지도에서 숨길 수 있고, 위의 <b>등원·하원</b>으로 시간대를 바꿉니다.</p>';
      return;
    }
    var b = busById(state.solo);
    var list = routeOf(b.id), li = '', order = 0, j;
    var dark = inkDark(b.color);
    var firstTime = '', lastTime = '', schoolTime = '';
    for (j = 0; j < list.length; j++) {
      if (list[j].school) { if (list[j].time) schoolTime = list[j].time; }
      else if (list[j].time && !isZero(list[j])) { if (!firstTime) firstTime = list[j].time; lastTime = list[j].time; }
    }
    var meta = metaText(routeMeta(b.id));
    var anyTime = !!(firstTime || lastTime || schoolTime);
    var dirTxt = state.period === 'am'
      ? '정류장 → 유치원' + (schoolTime ? ' (' + schoolTime + ' 도착)' : (meta ? ' · ' + meta : ''))
      : '유치원 출발 → 정류장' + (firstTime ? ' (첫 정류장 ' + firstTime + ')' : (meta ? ' · ' + meta : ''));

    for (j = 0; j < list.length; j++) {
      var e = list[j];
      var isS = !!e.school;
      if (!isS) order++;
      var desc = '';
      if (!isS) {
        desc = stopResolve(e.stop, b.id, state.period).desc || '';
        if (state.missing[e.stop]) desc = (desc ? desc + ' · ' : '') + '지도 좌표 없음';
      }
      li += '<li data-stop="' + esc(e.stop) + '" data-school="' + (isS ? '1' : '0') + '"' +
              (isZero(e) ? ' class="is-zero"' : '') + '>' +
              '<span class="num' + (isS ? ' is-school' : (dark ? ' dark' : '')) + '"' +
                (isS ? '' : ' style="background:' + esc(b.color) + '"') + '>' + (isS ? '🏫' : order) + '</span>' +
              '<span class="d-body"><b>' + esc(e.stop) + '</b>' +
                (desc ? '<span class="d-desc">' + esc(desc) + '</span>' : '') +
                (isZero(e) ? '<span class="d-desc">탑승 0명 · 지나가기만 하는 정류장</span>' : '') + '</span>' +
              '<span class="d-tm' + (isZero(e) ? ' is-zero' : '') + '">' +
                esc(e.time || (anyTime ? '미정' : '—')) + (isZero(e) ? ' (0명)' : '') + '</span>' +
            '</li>';
    }
    box.innerHTML = '<h3><span class="sw" style="background:' + esc(b.color) + '"></span>' +
                      esc(b.name) + ' · ' + (state.period === 'am' ? '등원' : '하원') +
                      '<span class="d-tm" style="margin-left:auto;font-size:12px">정류장 ' + order + '곳</span></h3>' +
                    '<p class="hint dim" style="margin:-4px 0 7px">' + esc(dirTxt) + '</p>' +
                    '<ol class="seq">' + li + '</ol>' +
                    (anyTime ? '' : '<p class="hint dim">정류장별 출발 시각은 아직 정해지지 않았어요. 확정되면 알려 드립니다.</p>') +
                    '<p class="hint dim">정류장을 누르면 지도에서 그 자리로 이동합니다.</p>';
  }

  function renderMissing() {
    var names = [], k;
    for (k in state.missing) if (Object.prototype.hasOwnProperty.call(state.missing, k)) names.push(k);
    var el = $('missing');
    if (!names.length) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = '지도 좌표를 찾지 못한 정류장: <b>' + names.map(esc).join(', ') + '</b><br>' +
                   'js/stop_coords.js에 같은 이름으로 좌표를 추가하면 표시됩니다.';
  }

  function renderSrc() {
    var el = $('src-txt');
    if (state.source === 'db') {
      el.textContent = '노선 자료: 원 데이터베이스(최근 저장본)';
    } else if (state.source === 'default-newer') {
      var at = dstr(DEF.routesUpdatedAt);
      el.textContent = '노선 자료: 앱에 들어 있는 최신 노선' + (at ? ' (' + at + ' 기준)' : '') +
                       (state.dbAt ? ' · 서버 저장본(' + dstr(state.dbAt) + ')보다 새 노선' : '');
    } else {
      el.textContent = '노선 자료: 앱에 들어 있는 기본 노선';
    }
  }

  function render() {
    renderList();
    draw();
    renderDetail();
    renderSrc();
  }

  /* ------------------------------------------------------------------ 동작 */
  function setSolo(id) {
    state.solo = (state.solo === id) ? null : id;
    if (state.solo) state.off[state.solo] = false;
    render();
    fit();
  }

  function focusStop(busId, name, isSchool) {
    var mk = isSchool ? schoolMarker : (busMarkers[busId] && busMarkers[busId][name]);
    if (!mk) return;
    map.setView(mk.getLatLng(), Math.max(map.getZoom(), 15), { animate: true });
    mk.openPopup();
  }

  function bind() {
    var seg = document.querySelector('.seg');
    seg.addEventListener('click', function (e) {
      var b = e.target;
      if (!b || !b.getAttribute || !b.getAttribute('data-period')) return;
      var p = b.getAttribute('data-period');
      if (p === state.period) return;
      state.period = p;
      var btns = seg.querySelectorAll('button'), i;
      for (i = 0; i < btns.length; i++) {
        var on = btns[i].getAttribute('data-period') === p;
        btns[i].className = on ? 'on' : '';
        btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      render();
      fit();
    });

    $('bus-list').addEventListener('click', function (e) {
      var t = e.target;
      while (t && t !== $('bus-list')) {
        if (t.getAttribute) {
          var tg = t.getAttribute('data-tg');
          if (tg) {
            state.off[tg] = !state.off[tg];
            if (state.off[tg] && state.solo === tg) state.solo = null;
            render(); fit();
            return;
          }
          var solo = t.getAttribute('data-solo');
          if (solo) { setSolo(solo); return; }
        }
        t = t.parentNode;
      }
    });

    $('reset').addEventListener('click', function () {
      state.solo = null;
      state.off = {};
      render();
      fit();
    });

    $('detail').addEventListener('click', function (e) {
      var li = e.target;
      while (li && li.tagName !== 'LI') li = li.parentNode;
      if (!li || li.tagName !== 'LI' || !state.solo) return;
      focusStop(state.solo, li.getAttribute('data-stop'), li.getAttribute('data-school') === '1');
    });
  }

  /* ------------------------------------------------------------------ 시작 */
  function boot() {
    initMap();
    render();
    fit();
    bind();

    loadRemoteConfig().then(function () {
      if (state.source === 'db' || state.source === 'default-newer') {
        render();
        fit();
      }
      renderSrc();
    });
  }

  if (window.L) boot();
  else {
    document.addEventListener('DOMContentLoaded', function () {
      if (window.L) boot();
      else $('detail').innerHTML = '<p class="miss">지도 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.</p>';
    });
  }
})();
