/* =========================================================================
   엑셀(.xlsx/.xls)·CSV 명단 파싱 도우미
   -------------------------------------------------------------------------
   * 화면(DOM)과 상관없이 동작하도록 순수 함수만 모았습니다.
   * app.js 와 테스트(Node 등)에서 같이 쓸 수 있게 window.BUS_PARSE 에도 붙입니다.
   * 생년월일은 아래 어떤 형태로 들어와도 'YYMMDD' 6자리로 맞춥니다.
       - 220514            (숫자·문자 모두)
       - 2022-05-14 / 2022.5.14 / 2022/05/14 / 2022년 5월 14일
       - 22.05.14 / 22-5-14
       - 20220514
       - 엑셀 날짜 시리얼 44695 (셀 서식이 날짜면 Date 객체로도 들어옴)
   ========================================================================= */
(function (root) {
  'use strict';

  function str(v) {
    if (v == null) return '';
    if (v instanceof Date) return v.toISOString();
    return String(v);
  }

  function norm(s) {
    return str(s).replace(/\u00a0/g, ' ').replace(/\s+/g, '').replace(/[·・.]/g, '·').toLowerCase();
  }

  function digits(s) {
    return str(s).replace(/[^0-9]/g, '');
  }

  /* ---------------------------------------------------- 차량 미탑승 표기
     엑셀·붙여넣기에 "안 탄다"는 뜻으로 적는 말들.
       도보하원 / 도보등원 / 도보 / 개별등원 / 개별하원 / 개별 /
       직접등원 / 직접하원 / 미이용 / 없음 / - / 빈칸
     ※ 도보하원 처럼 적은 말은 화면에 그대로 보여 주기 위해 글자를 살립니다. */
  var INDIVIDUAL_WORDS = [
    '개별', '개별등원', '개별하원',
    '도보', '도보등원', '도보하원',
    '직접', '직접등원', '직접하원',
    '미이용', '미탑승', '없음', '해당없음',
    'individual', '-'
  ];

  function isIndividualValue(v) {
    var s = norm(v).replace(/[–—―]/g, '-');
    if (!s) return true;
    for (var i = 0; i < INDIVIDUAL_WORDS.length; i++) {
      if (s === INDIVIDUAL_WORDS[i]) return true;
    }
    return false;
  }

  /* 화면에 그대로 보여 줄 문구. 뜻이 없는 빈칸·개별·- 는 '' 로 돌려 기본 문구를 쓰게 합니다. */
  function individualLabel(v) {
    var shown = str(v).replace(/\u00a0/g, ' ').trim();
    var s = norm(shown).replace(/[–—―]/g, '-');
    if (!s || s === 'individual' || s === '-' || s === '개별') return '';
    return shown;
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  /* 연·월·일 -> YYMMDD (없는 날짜면 '') */
  function fromParts(y, m, d) {
    y = parseInt(y, 10); m = parseInt(m, 10); d = parseInt(d, 10);
    if (!isFinite(y) || !isFinite(m) || !isFinite(d)) return '';
    if (y < 100) y = (y >= 70 ? 1900 + y : 2000 + y);
    if (y < 1900 || y > 2100) return '';
    if (m < 1 || m > 12 || d < 1 || d > 31) return '';
    var dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return '';
    return pad2(y % 100) + pad2(m) + pad2(d);
  }

  /* 엑셀 날짜 시리얼(1900 체계) -> {y,m,d} */
  function serialParts(n) {
    if (root.XLSX && root.XLSX.SSF && typeof root.XLSX.SSF.parse_date_code === 'function') {
      var o = root.XLSX.SSF.parse_date_code(n);
      if (o && o.y) return { y: o.y, m: o.m, d: o.d };
    }
    /* 1899-12-30 기준(엑셀의 1900 윤년 버그 보정) */
    var ms = Math.round((Math.floor(n) - 25569) * 86400000);
    var dt = new Date(ms);
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
  }

  function birth6(v) {
    if (v == null || v === '') return '';

    if (v instanceof Date) {
      if (isNaN(v.getTime())) return '';
      return fromParts(v.getFullYear(), v.getMonth() + 1, v.getDate());
    }

    if (typeof v === 'number') {
      if (!isFinite(v)) return '';
      /* 1990~2030년대 날짜 시리얼 범위만 날짜로 해석 (220514 같은 6자리와 겹치지 않음) */
      if (v >= 20000 && v <= 80000) {
        var p = serialParts(v);
        return fromParts(p.y, p.m, p.d);
      }
      return birth6(String(Math.round(v)));
    }

    var s = str(v).replace(/\u00a0/g, ' ').trim().replace(/\.0+$/, '');
    if (!s) return '';

    /* 2022-05-14 / 2022.5.14 / 2022/05/14 / 2022년 5월 14일 (+ 뒤에 시각이 붙은 경우도) */
    var m = s.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?(?:[\sT]|$)/);
    if (m) return fromParts(m[1], m[2], m[3]);

    /* 22.05.14 / 22-5-14 / 22/05/14 */
    m = s.match(/^(\d{2})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})$/);
    if (m) return fromParts(m[1], m[2], m[3]);

    /* 2022년 5월 14일 (년/월 뒤 공백 변형) */
    m = s.match(/^(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})/);
    if (m) return fromParts(m[1], m[2], m[3]);

    var d = digits(s);
    if (!d) return '';
    if (d.length === 8) return fromParts(d.slice(0, 4), d.slice(4, 6), d.slice(6, 8));
    if (d.length === 6) return fromParts('20' + d.slice(0, 2), d.slice(2, 4), d.slice(4, 6));
    if (d.length === 5 && +d >= 20000 && +d <= 80000) {
      var q = serialParts(+d);
      return fromParts(q.y, q.m, q.d);
    }
    return '';
  }

  /* ------------------------------------------------------------ 헤더 찾기 */
  var FIELD_LABEL = { name: '이름', birth: '생년월일', cls: '반', amBus: '등원차량', amStop: '등원정류장', pmBus: '하원차량', pmStop: '하원정류장' };

  function headerField(v) {
    var h = norm(v);
    if (!h) return '';
    if (h.indexOf('이름') >= 0 || h.indexOf('성명') >= 0 || h.indexOf('유아명') >= 0 || h.indexOf('원아명') >= 0) return 'name';
    if (h.indexOf('생년월일') >= 0 || h.indexOf('생일') >= 0 || h.indexOf('생년') >= 0) return 'birth';
    if (h.indexOf('등원차') >= 0 || h.indexOf('등원버스') >= 0) return 'amBus';
    if (h.indexOf('등원정') >= 0 || h.indexOf('등원장소') >= 0 || h.indexOf('등원위치') >= 0 || h.indexOf('등원정류소') >= 0) return 'amStop';
    if (h.indexOf('하원차') >= 0 || h.indexOf('하원버스') >= 0) return 'pmBus';
    if (h.indexOf('하원정') >= 0 || h.indexOf('하원장소') >= 0 || h.indexOf('하원위치') >= 0 || h.indexOf('하원정류소') >= 0) return 'pmStop';
    if (h.indexOf('학급') >= 0 || h.indexOf('반') >= 0) return 'cls';
    return '';
  }

  function headerMap(row) {
    var map = {}, hits = 0, i, k;
    row = row || [];
    for (i = 0; i < row.length; i++) {
      k = headerField(row[i]);
      if (!k || map[k] !== undefined) continue;
      map[k] = i;
      hits++;
    }
    if (map.name === undefined || hits < 2) return null;
    return map;
  }

  function findHeader(rows) {
    var limit = Math.min(rows.length, 8), r, map;
    for (r = 0; r < limit; r++) {
      map = headerMap(rows[r]);
      if (map) return { row: r, map: map };
    }
    return null;
  }

  function hasHeader(rows) {
    return !!findHeader(rows || []);
  }

  /* ---------------------------------------------------------- 명단으로 변환 */
  /*
    opts = {
      resolveBus: function (nameText) -> busId 또는 null,
      isIndividual: function (nameText) -> true/false (위 기본 표기에 더해 쓸 말이 있으면)
      nameOf: function (busId) -> 차량 이름,
      findStop: function (busId, period, stopName) -> true/false (선택)
    }
  */
  function parseRows(rows, opts) {
    opts = opts || {};
    rows = rows || [];
    var indiv = opts.isIndividual
      ? function (v) { return isIndividualValue(v) || !!opts.isIndividual(v); }
      : isIndividualValue;

    var head = findHeader(rows);
    var idx = head ? head.map : { name: 0, birth: 1, cls: 2, amBus: 3, amStop: 4, pmBus: 5, pmStop: 6 };
    var start = head ? head.row + 1 : 0;

    var list = [], errors = [], warnings = [], seen = {}, i, r;

    function pick(row, key) {
      var c = idx[key];
      if (c === undefined || c === null || c >= row.length) return '';
      return row[c];
    }

    for (r = start; r < rows.length; r++) {
      var row = rows[r] || [];
      var rowNo = r + 1;
      var name = str(pick(row, 'name')).replace(/\u00a0/g, ' ').trim();
      var birthRaw = pick(row, 'birth');
      var cls = str(pick(row, 'cls')).replace(/\u00a0/g, ' ').trim();
      var amBusRaw = str(pick(row, 'amBus')).replace(/\u00a0/g, ' ').trim();
      var amStopRaw = str(pick(row, 'amStop')).replace(/\u00a0/g, ' ').trim();
      var pmBusRaw = str(pick(row, 'pmBus')).replace(/\u00a0/g, ' ').trim();
      var pmStopRaw = str(pick(row, 'pmStop')).replace(/\u00a0/g, ' ').trim();

      if (!name && !str(birthRaw).trim() && !amBusRaw && !pmBusRaw) continue; /* 빈 줄 */
      if (headerField(name) === 'name') continue; /* 중간에 반복된 머리글 */

      if (!name) { errors.push(rowNo + '번째 줄: 이름이 비어 있어요.'); continue; }

      var birth = birth6(birthRaw);
      if (!birth) {
        var shown = str(birthRaw).trim();
        errors.push(rowNo + '번째 줄(' + name + '): 생년월일을 알아볼 수 없어요' + (shown ? ' (“' + shown + '”)' : '') + '. 예) 2022-05-14 또는 220514');
        continue;
      }

      var amBus = '', pmBus = '', amRide = false, pmRide = false;
      if (indiv(amBusRaw)) {
        /* 안 타는 경우: 적어 둔 말(도보하원 등)을 그대로 보관합니다. */
        amBus = individualLabel(amBusRaw);
      } else {
        amBus = amBusRaw && opts.resolveBus ? opts.resolveBus(amBusRaw) : '';
        amRide = !!amBus;
        if (!amBus) {
          errors.push(rowNo + '번째 줄(' + name + '): 등원차량 “' + amBusRaw + '”을(를) 알 수 없어요. (차량·노선에 있는 이름 그대로, 안 타면 “도보등원”이나 빈칸으로 적어 주세요)');
          continue;
        }
      }
      if (indiv(pmBusRaw)) {
        pmBus = individualLabel(pmBusRaw);
      } else {
        pmBus = pmBusRaw && opts.resolveBus ? opts.resolveBus(pmBusRaw) : '';
        pmRide = !!pmBus;
        if (!pmBus) {
          errors.push(rowNo + '번째 줄(' + name + '): 하원차량 “' + pmBusRaw + '”을(를) 알 수 없어요. (차량·노선에 있는 이름 그대로, 안 타면 “도보하원”이나 빈칸으로 적어 주세요)');
          continue;
        }
      }

      var amStop = amRide ? amStopRaw : '';
      var pmStop = pmRide ? pmStopRaw : '';

      if (amRide && !amStop) warnings.push(name + ': 등원정류장이 비어 있어요.');
      if (pmRide && !pmStop) warnings.push(name + ': 하원정류장이 비어 있어요.');
      if (amRide && amStop && opts.findStop && !opts.findStop(amBus, 'am', amStop)) {
        warnings.push(name + ': 등원정류장 “' + amStop + '”이(가) ' + (opts.nameOf ? opts.nameOf(amBus) : '해당 차량') + ' 노선에 없어요.');
      }
      if (pmRide && pmStop && opts.findStop && !opts.findStop(pmBus, 'pm', pmStop)) {
        warnings.push(name + ': 하원정류장 “' + pmStop + '”이(가) ' + (opts.nameOf ? opts.nameOf(pmBus) : '해당 차량') + ' 노선에 없어요.');
      }

      var key = norm(name) + '|' + birth;
      if (seen[key]) warnings.push(name + ' (' + birth + '): 같은 명단 안에 두 번 나와요. 마지막 줄로 저장돼요.');
      seen[key] = true;

      list.push({
        id: 'stu-' + Date.now() + '-' + r,
        name: name,
        birth: birth,
        class_name: cls,
        am_bus: amBus || '',
        am_stop: amStop,
        pm_bus: pmBus || '',
        pm_stop: pmStop
      });
    }

    return { list: list, errors: errors, warnings: warnings, header: !!head };
  }

  /* ------------------------------------------------------------- 텍스트 파싱 */
  function parseDelimited(text, sep) {
    var rows = [], row = [], cur = '', q = false, i, ch;
    text = str(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    for (i = 0; i < text.length; i++) {
      ch = text.charAt(i);
      if (q) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') { cur += '"'; i++; }
          else q = false;
        } else cur += ch;
      } else if (ch === '"') {
        q = true;
      } else if (ch === sep) {
        row.push(cur); cur = '';
      } else if (ch === '\n') {
        row.push(cur); rows.push(row); row = []; cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }

    return rows.filter(function (r) {
      return r.join('').replace(/\s/g, '') !== '';
    });
  }

  /* 엑셀에서 복사한 글은 탭, CSV 는 쉼표로 구분합니다. */
  function rowsFromText(text) {
    var s = str(text);
    if (s.indexOf('\t') >= 0) return parseDelimited(s, '\t');
    return parseDelimited(s, ',');
  }

  function q(v) {
    v = str(v);
    return /[",\n\r\t]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }

  /* students -> CSV 글 (머리글 포함) */
  function toCSV(students, nameOf) {
    var out = [['이름', '생년월일', '반', '등원차량', '등원정류장', '하원차량', '하원정류장']];
    function busCell(id) {
      if (!id) return '개별';
      if (isIndividualValue(id)) return id;   /* 도보하원 등은 적은 그대로 */
      return nameOf ? nameOf(id) : id;
    }
    (students || []).forEach(function (s) {
      out.push([
        s.name, s.birth, s.class_name || '',
        busCell(s.am_bus), s.am_stop || '',
        busCell(s.pm_bus), s.pm_stop || ''
      ]);
    });
    return out.map(function (r) { return r.map(q).join(','); }).join('\r\n');
  }

  /* 엑셀 양식 (머리글 + 예시 1행) */
  function templateRows() {
    return [
      ['이름', '생년월일', '반', '등원차량', '등원정류장', '하원차량', '하원정류장'],
      ['김민준', '2022-05-14', '꿈도담4반', '노랑차', '글로벌파크베르디움', '노랑차', '글로벌파크베르디움']
    ];
  }

  /* ======================================================================
     노선 엑셀 (.xlsx) — 내보내기 · 읽기 · 정류장 사진 파일명 매칭
     ----------------------------------------------------------------------
     * 노선표 시트: 구분(등원/하원), 차량명, 순서, 정류장명, 시간, 승하차위치
     * 차량정보 시트: 차량명, 대표색, 동승보호자 이름, 연락처, 유치원 도착/출발
     * 사진은 엑셀에 담지 않습니다. 정류장 이름이 같으면 기존 photo 를 유지합니다.
     ====================================================================== */

  /* "831" "08:31" "8시31분" "8.31" / 엑셀 시간값(0.3548..) -> "08:31" */
  function normalizeTime(v) {
    if (v instanceof Date && !isNaN(v.getTime())) {
      return pad2(v.getHours()) + ':' + pad2(v.getMinutes());
    }
    if (typeof v === 'number' && isFinite(v) && v > 0 && v < 1) {
      var mins = Math.round(v * 24 * 60) % (24 * 60);
      return pad2(Math.floor(mins / 60)) + ':' + pad2(mins % 60);
    }
    var s = str(v).trim();
    if (!s) return '';
    var m = s.match(/(\d{1,2})\s*(?::|\.|시)\s*(\d{1,2})/);
    var h, mi, d;
    if (m) {
      h = parseInt(m[1], 10); mi = parseInt(m[2], 10);
    } else {
      d = s.replace(/[^0-9]/g, '');
      if (d.length === 3) { h = parseInt(d.charAt(0), 10); mi = parseInt(d.slice(1), 10); }
      else if (d.length === 4) { h = parseInt(d.slice(0, 2), 10); mi = parseInt(d.slice(2), 10); }
      else return s;
    }
    if (isNaN(h) || isNaN(mi) || h > 23 || mi > 59) return s;
    return pad2(h) + ':' + pad2(mi);
  }

  var ROUTE_LABELS = {
    sheetRoute: '노선표',
    sheetVehicle: '차량정보',
    sheetGuide: '안내',
    cols: ['구분', '차량명', '순서', '정류장명', '시간', '승하차위치', '사진'],
    vehicleCols: ['차량명', '대표색', '동승보호자 이름', '동승보호자 연락처', '등원 유치원 도착', '하원 유치원 출발']
  };

  function routeHeaderField(v) {
    var h = norm(v);
    if (!h) return '';
    if (h === '구분' || (h.indexOf('등원') >= 0 && h.indexOf('하원') >= 0)) return 'period';
    if (h.indexOf('정류장') >= 0 || h.indexOf('정류소') >= 0) return 'stop';
    if (h.indexOf('시간') >= 0 || h.indexOf('시각') >= 0) return 'time';
    if (h.indexOf('사진') >= 0 || h.indexOf('이미지') >= 0 || h.indexOf('그림') >= 0 || h.indexOf('photo') >= 0) return 'photo';
    if (h.indexOf('승하차') >= 0 || h.indexOf('위치') >= 0 || h.indexOf('설명') >= 0 || h.indexOf('메모') >= 0) return 'desc';
    if (h.indexOf('순서') >= 0 || h === '번' || h === '번호' || h.indexOf('순번') >= 0) return 'order';
    if (h.indexOf('차량') >= 0 || h.indexOf('버스') >= 0) return 'bus';
    return '';
  }

  function routeHeaderMap(row) {
    var map = {}, hits = 0, i, k;
    row = row || [];
    for (i = 0; i < row.length; i++) {
      k = routeHeaderField(row[i]);
      if (!k || map[k] !== undefined) continue;
      map[k] = i; hits++;
    }
    if (map.bus === undefined || map.stop === undefined || map.period === undefined) return null;
    if (hits < 3) return null;
    return map;
  }

  function findRouteHeader(rows) {
    var limit = Math.min((rows || []).length, 10), r, map;
    for (r = 0; r < limit; r++) {
      map = routeHeaderMap(rows[r]);
      if (map) return { row: r, map: map };
    }
    return null;
  }

  function isSchoolStop(name) {
    var s = norm(name);
    return s.indexOf('유치원') >= 0 || s.indexOf('학교도착') >= 0 || s === '학교';
  }

  /* ======================================================================
     정류장 사진·상세위치 범위별 저장
     ----------------------------------------------------------------------
     stops[정류장이름] = {
       desc, photo,                         // 공통 (모든 차량·등원·하원)
       variants: {                          // 필요할 때만 따로 저장
         'am' | 'pm'                      : { desc, photo },  // 등원·하원 따로
         '<차량id>'                        : { desc, photo },  // 차량별로 따로
         '<차량id>.am' | '<차량id>.pm'     : { desc, photo }   // 차량+등/하원 따로
       }
     }
     조회 순서(먼저 값이 있는 것): 차량+등/하원 → 등/하원 → 차량 → 공통 */
  function stopScopeKeys(busId, period) {
    var keys = [];
    if (busId && period) keys.push(busId + '.' + period);
    if (period) keys.push(period);
    if (busId) keys.push(busId);
    return keys;
  }

  function resolveStopInfo(stop, busId, period) {
    stop = stop || {};
    var out = { desc: '', photo: '', descFrom: '', photoFrom: '' };
    var vars = (stop.variants && typeof stop.variants === 'object') ? stop.variants : null;
    var keys = stopScopeKeys(busId, period), i, v;
    if (vars) {
      for (i = 0; i < keys.length; i++) {
        v = vars[keys[i]];
        if (!v) continue;
        if (!out.desc && v.desc) { out.desc = v.desc; out.descFrom = keys[i]; }
        if (!out.photo && v.photo) { out.photo = v.photo; out.photoFrom = keys[i]; }
      }
    }
    /* 좁은 범위(차량+등/하원 → 등/하원 → 차량)에 값이 없을 때만 공통 값을 씁니다 */
    if (!out.desc && stop.desc) { out.desc = stop.desc; out.descFrom = 'common'; }
    if (!out.photo && stop.photo) { out.photo = stop.photo; out.photoFrom = 'common'; }
    return out;
  }

  /* 이 차량·등원/하원 줄에 실제로 적용되는 가장 좁은 전용 범위 키.
     (차량+등/하원 → 등/하원 → 차량 순서 중 값이 있는 첫 키, 없으면 '' = 공통) */
  function governingStopScope(stop, busId, period) {
    var vars = (stop && stop.variants && typeof stop.variants === 'object') ? stop.variants : null;
    if (!vars) return '';
    var keys = stopScopeKeys(busId, period), i, v;
    for (i = 0; i < keys.length; i++) {
      v = vars[keys[i]];
      if (v && (v.desc || v.photo)) return keys[i];
    }
    return '';
  }

  /* 공유 정류장을 수정할 때 물어볼 적용 범위 선택지(키)를 추린다.
     uses : 이 정류장이 쓰이는 곳 목록 (예: ['green.am', 'green.pm', 'red.am'])
     반환 : ['', 'am', 'green', 'green.am'] 처럼 실제로 덮는 줄이 다른 것만, 순서대로.
            '' (모두 똑같이)는 늘 첫 번째. 단독 정류장이면 [''] 하나만 돌아온다.
            같은 줄들을 덮는 선택지(예: 초록차 하나만 이 정류장을 쓸 때 '등원'과 '초록차·등원')는
            더 구체적인 쪽 하나만 남긴다. */
  function scopeChoiceKeys(uses, busId, period) {
    var rowKey = (busId && period) ? (busId + '.' + period) : '';
    var all = [], seen = {}, i, u;
    for (i = 0; i < (uses || []).length; i++) {
      u = str(uses[i]);
      if (!u || seen[u]) continue;
      seen[u] = 1; all.push(u);
    }
    all.sort();
    var commonSig = all.join(',');
    function sigOf(test) {
      var a = [], j;
      for (j = 0; j < all.length; j++) if (test(all[j])) a.push(all[j]);
      return a.join(',');
    }
    var cands = [
      { key: '', sig: commonSig },
      { key: period || '', sig: period ? sigOf(function (x) { return x.split('.')[1] === period; }) : '' },
      { key: busId || '', sig: busId ? sigOf(function (x) { return x.split('.')[0] === busId; }) : '' },
      { key: rowKey, sig: (rowKey && seen[rowKey]) ? rowKey : '' }
    ];
    var lastIdx = {}, j, c;
    for (i = 1; i < cands.length; i++) {
      c = cands[i];
      if (!c.key || !c.sig || c.sig === commonSig) continue;
      lastIdx[c.sig] = i;
    }
    var out = [''];
    for (i = 1; i < cands.length; i++) {
      c = cands[i];
      if (!c.key || !c.sig || c.sig === commonSig) continue;
      if (lastIdx[c.sig] === i) out.push(c.key);
    }
    return out;
  }

  function cloneEntries(list) {
    return (list || []).map(function (e) {
      var o = { stop: e.stop, time: e.time || '' };
      if (e.school) o.school = true;
      return o;
    });
  }

  /* ------------------------------------------------------------------
     노선표 읽기
     opts = {
       resolveBus: function (nameText) -> busId | '' ,
       buses: [{id,name}],
       existingRoutes: 현재 routes (파일에 없는 구간·유치원 줄을 채울 때),
       schoolName: '유치원 도착'
     }
     반환: { ok, routes:{busId:{am:[],pm:[]}}, stopsDesc:{이름:설명}, errors, warnings, summary }
     ------------------------------------------------------------------ */
  function parseRouteRows(rows, opts) {
    opts = opts || {};
    rows = rows || [];
    var head = findRouteHeader(rows);
    if (!head) {
      return {
        ok: false, routes: {}, stopsDesc: {}, stopsScoped: {}, scopedDesc: [], errors: [
          '노선표에서 머리글(구분·차량명·정류장명)을 찾지 못했어요.\n' +
          '[현재 노선 엑셀 내려받기]로 받은 파일의 “노선표” 시트를 그대로 고쳐 올려 주세요.'
        ], warnings: [], summary: null
      };
    }

    var idx = head.map, start = head.row + 1;
    var schoolName = opts.schoolName || '유치원 도착';
    var existing = opts.existingRoutes || {};
    var errors = [], warnings = [], notes = [];
    var buckets = {};
    var stopsDesc = {};
    var descHits = {};   /* 정류장명 -> [{ row, desc }] (등원·하원 줄 모두) */
    var seenBus = {};
    var r, periodKey, busId;

    function pick(row, key) {
      var c = idx[key];
      if (c === undefined || c === null || c >= row.length) return '';
      return row[c];
    }

    for (r = start; r < rows.length; r++) {
      var row = rows[r] || [];
      var rowNo = r + 1;
      var periodRaw = str(pick(row, 'period')).replace(/\u00a0/g, ' ').trim();
      var busRaw = str(pick(row, 'bus')).replace(/\u00a0/g, ' ').trim();
      var stopRaw = str(pick(row, 'stop')).replace(/\u00a0/g, ' ').trim();
      var timeRaw = pick(row, 'time');
      var descRaw = str(pick(row, 'desc')).replace(/\u00a0/g, ' ').trim();
      var orderRaw = str(pick(row, 'order')).replace(/\u00a0/g, ' ').trim();

      if (!periodRaw && !busRaw && !stopRaw) continue;                 /* 빈 줄 */
      if (routeHeaderField(periodRaw) === 'period' && routeHeaderField(busRaw) === 'bus') continue; /* 반복 머리글 */

      if (periodRaw.indexOf('등원') === 0 || periodRaw.indexOf('오전') === 0) periodKey = 'am';
      else if (periodRaw.indexOf('하원') === 0 || periodRaw.indexOf('오후') === 0) periodKey = 'pm';
      else periodKey = '';
      if (!periodKey) {
        errors.push(rowNo + '번째 줄: 구분이 “' + (periodRaw || '빈칸') + '”이에요. 등원 또는 하원으로 적어 주세요.');
        continue;
      }
      if (!busRaw) { errors.push(rowNo + '번째 줄: 차량명이 비어 있어요.'); continue; }
      busId = opts.resolveBus ? opts.resolveBus(busRaw) : '';
      if (!busId) {
        errors.push(rowNo + '번째 줄: 차량 “' + busRaw + '”을(를) 찾지 못했어요. (빨강차~회색차 중 하나로 적어 주세요)');
        continue;
      }
      if (!stopRaw) { errors.push(rowNo + '번째 줄(' + busRaw + '): 정류장명이 비어 있어요.'); continue; }

      var school = isSchoolStop(stopRaw);
      var entry;
      if (school) {
        if (norm(stopRaw) !== norm(schoolName)) {
          warnings.push(rowNo + '번째 줄: “' + stopRaw + '”은(는) 이름에 “유치원”·“학교”가 들어가 유치원 도착 줄로 처리했어요. 일반 정류장이면 이름을 바꿔 주세요.');
        }
        entry = { stop: schoolName, time: normalizeTime(timeRaw), school: true };
      } else {
        entry = { stop: stopRaw, time: normalizeTime(timeRaw) };
        if (!descHits[stopRaw]) descHits[stopRaw] = [];
        descHits[stopRaw].push({ row: rowNo, desc: descRaw, busId: busId, period: periodKey });
      }
      entry._order = /^\d+(\.\d+)?$/.test(orderRaw) ? parseFloat(orderRaw) : null;
      entry._seq = r;
      entry._row = rowNo;

      if (!buckets[busId]) buckets[busId] = { am: [], pm: [] };
      buckets[busId][periodKey].push(entry);
      seenBus[busId] = true;
    }

    /* 승하차위치(설명) 정리
       - 모든 줄이 같은 값(또는 값이 하나)이면 지금처럼 공통 위치(stopsDesc)로 저장합니다.
       - 등원·하원 또는 차량마다 값이 다르면 공통을 덮어쓰지 않고
         범위별(등원/하원/차량/차량+등하원) 위치(stopsScoped)로 나눠 저장합니다. */
    var existingStops = opts.existingStops || {};
    var stopsScoped = {};
    var scopedDesc = [];
    function descBaselineOf(rec, vkey) {
      var parts = String(vkey).split('.');
      if (parts.length === 2) return resolveStopInfo(rec, parts[0], parts[1]).desc;
      if (vkey === 'am' || vkey === 'pm') return resolveStopInfo(rec, null, vkey).desc;
      return resolveStopInfo(rec, vkey, null).desc;
    }
    Object.keys(descHits).forEach(function (name) {
      var all = descHits[name];
      var hits = [], i, v;
      for (i = 0; i < all.length; i++) if (all[i].desc) hits.push(all[i]);
      if (!hits.length) return;                     /* 모두 빈 칸이면 기존 설명 유지 */
      var nonEmpty = [], seenV = {};
      for (i = 0; i < hits.length; i++) {
        v = hits[i].desc;
        if (!seenV[v]) { seenV[v] = 1; nonEmpty.push(v); }
      }
      if (nonEmpty.length === 1) { stopsDesc[name] = nonEmpty[0]; return; }

      /* 값이 여러 가지 → 범위별로 나눠 저장 */
      var byPeriod = { am: [], pm: [] };
      for (i = 0; i < hits.length; i++) byPeriod[hits[i].period].push(hits[i]);
      function distinctOf(list) {
        var out = [], seen = {}, j;
        for (j = 0; j < list.length; j++) if (!seen[list[j].desc]) { seen[list[j].desc] = 1; out.push(list[j].desc); }
        return out;
      }
      var plan = {};      /* vkey -> 설명 */
      var rest = [];
      ['am', 'pm'].forEach(function (p) {
        if (!byPeriod[p].length) return;
        var d = distinctOf(byPeriod[p]);
        if (d.length === 1) plan[p] = d[0];
        else { for (var j = 0; j < byPeriod[p].length; j++) rest.push(byPeriod[p][j]); }
      });
      /* 같은 방향 안에서도 차량마다 다르면 차량 단위(또는 차량+방향)로 나눕니다 */
      var restByBus = {};
      for (i = 0; i < rest.length; i++) {
        if (!restByBus[rest[i].busId]) restByBus[rest[i].busId] = [];
        restByBus[rest[i].busId].push(rest[i]);
      }
      Object.keys(restByBus).forEach(function (bid) {
        var list = restByBus[bid], d = distinctOf(list), j;
        if (d.length === 1) { plan[bid] = d[0]; return; }
        for (j = 0; j < list.length; j++) plan[bid + '.' + list[j].period] = list[j].desc;
      });

      var prevRec = existingStops[name] || {};
      var filtered = {}, keys = [];
      Object.keys(plan).forEach(function (vk) {
        if (plan[vk] === descBaselineOf(prevRec, vk)) return;   /* 이미 그 값이면 바꾸지 않음 */
        filtered[vk] = plan[vk];
        keys.push(vk);
      });
      if (keys.length) {
        stopsScoped[name] = filtered;
        scopedDesc.push({ name: name, items: keys.map(function (vk) { return { key: vk, desc: filtered[vk] }; }) });
      }
    });

    var routes = {};
    var perBus = [];
    var totalAm = 0, totalPm = 0;
    var buses = opts.buses || [];

    buses.forEach(function (bus) {
      if (!seenBus[bus.id]) return;
      var src = buckets[bus.id];
      var oldRoute = existing[bus.id] || {};
      var target = { am: cloneEntries(oldRoute.am), pm: cloneEntries(oldRoute.pm) };
      var row = { id: bus.id, name: bus.name, amOld: countStops(target.am), amNew: countStops(target.am), pmOld: countStops(target.pm), pmNew: countStops(target.pm) };
      var changed = false;

      ['am', 'pm'].forEach(function (pk) {
        var list = src[pk];
        if (!list.length) {
          notes.push(bus.name + ' ' + (pk === 'am' ? '등원' : '하원') + ': 파일에 줄이 없어 기존 노선을 그대로 두었어요.');
          return;
        }

        var sorted = list.slice().sort(function (a, b) {
          if (a._order !== null && b._order !== null) return a._order - b._order;
          return a._seq - b._seq;
        });

        var out = [], seenStop = {}, schoolCount = 0;
        var lastSchool = null;
        sorted.forEach(function (e) {
          var key = norm(e.stop);
          if (e.school) {
            schoolCount++;
            lastSchool = e;
            return;
          }
          if (seenStop[key]) {
            warnings.push(rowNoText(bus.name, pk, e._row) + ': 정류장 “' + e.stop + '”이(가) 같은 노선에 두 번 있어요. 위 줄만 씁니다.');
            return;
          }
          seenStop[key] = true;
          out.push({ stop: e.stop, time: e.time || '' });
        });
        if (schoolCount > 1) {
          warnings.push(bus.name + ' ' + (pk === 'am' ? '등원' : '하원') + ': “유치원 도착” 줄이 여러 개라 마지막 줄 시각을 씁니다.');
        }
        if (schoolCount > 0) {
          out.push({ stop: schoolName, time: lastSchool.time || '', school: true });
        } else {
          var oldSchool = schoolEntryOf(oldRoute[pk]);
          out.push({ stop: schoolName, time: oldSchool ? (oldSchool.time || '') : '', school: true });
          notes.push(bus.name + ' ' + (pk === 'am' ? '등원' : '하원') + ': 파일에 “유치원 도착” 줄이 없어 기존 시각(' + ((oldSchool && oldSchool.time) || '없음') + ')으로 채웠어요.');
        }

        /* 기존과 같은지 비교 (순서·이름·시각) */
        if (JSON.stringify(target[pk]) !== JSON.stringify(out)) changed = true;
        target[pk] = out;
        row[pk === 'am' ? 'amNew' : 'pmNew'] = countStops(out);
      });

      routes[bus.id] = target;
      totalAm += row.amNew;
      totalPm += row.pmNew;
      row.changed = changed;
      perBus.push(row);
    });

    function rowNoText(busName, pk, rowNo) {
      return busName + ' ' + (pk === 'am' ? '등원' : '하원') + ' ' + (rowNo || '?') + '번째 줄';
    }

    if (!perBus.length) {
      errors.push('노선표에서 적용할 줄을 하나도 읽지 못했어요. 구분·차량명·정류장명을 확인해 주세요.');
    }

    return {
      ok: !errors.length && !!perBus.length,
      routes: routes,
      stopsDesc: stopsDesc,
      stopsScoped: stopsScoped,
      scopedDesc: scopedDesc,
      errors: errors,
      warnings: warnings,
      notes: notes,
      summary: {
        buses: perBus.length,
        amStops: totalAm,
        pmStops: totalPm,
        perBus: perBus
      }
    };
  }

  function countStops(list) {
    var n = 0, i;
    for (i = 0; i < (list || []).length; i++) if (!list[i].school) n++;
    return n;
  }

  function schoolEntryOf(list) {
    var i;
    for (i = 0; i < (list || []).length; i++) if (list[i].school) return list[i];
    return null;
  }

  /* ---------------------------------------------------------- 차량정보 읽기 */
  function vehicleHeaderField(v) {
    var h = norm(v);
    if (!h) return '';
    if (h.indexOf('연락처') >= 0 || h.indexOf('전화') >= 0 || h.indexOf('휴대폰') >= 0) return 'phone';
    if (h.indexOf('동승') >= 0 && h.indexOf('이름') >= 0) return 'escortName';
    if (h.indexOf('동승') >= 0) return 'escortName';
    if (h.indexOf('차량') >= 0 || h.indexOf('버스') >= 0) return 'bus';
    if (h.indexOf('이름') >= 0) return 'escortName';
    return '';
  }

  function parseVehicleRows(rows, opts) {
    opts = opts || {};
    rows = rows || [];
    var map = null, headRow = -1, i, r, k, row;
    var limit = Math.min(rows.length, 10);
    for (r = 0; r < limit && !map; r++) {
      row = rows[r] || [];
      var m = {}, hits = 0;
      for (i = 0; i < row.length; i++) {
        k = vehicleHeaderField(row[i]);
        if (!k || m[k] !== undefined) continue;
        m[k] = i; hits++;
      }
      if (m.bus !== undefined && m.phone !== undefined) { map = m; headRow = r; }
    }
    if (!map) return { escorts: {}, errors: [], warnings: [], count: 0 };

    var escorts = {}, errors = [], warnings = [], count = 0;
    for (r = headRow + 1; r < rows.length; r++) {
      row = rows[r] || [];
      var rowNo = r + 1;
      function pick2(key) {
        var c = map[key];
        if (c === undefined || c >= row.length) return '';
        return str(row[c]).replace(/\u00a0/g, ' ').trim();
      }
      var busRaw = pick2('bus');
      if (!busRaw) continue;
      var busId = opts.resolveBus ? opts.resolveBus(busRaw) : '';
      if (!busId) { errors.push(rowNo + '번째 줄(차량정보): 차량 “' + busRaw + '”을(를) 찾지 못했어요.'); continue; }
      var phone = pick2('phone');
      var name = pick2('escortName');
      if (!phone) continue;                        /* 빈 칸은 기존 값 유지 */
      escorts[busId] = { name: name, phone: phone };
      count++;
    }
    return { escorts: escorts, errors: errors, warnings: warnings, count: count };
  }

  /* ------------------------------------------------------------ 내보내기 */
  function routeSheetRows(cfg) {
    cfg = cfg || {};
    var rows = [ROUTE_LABELS.cols.slice()];
    var buses = cfg.buses || [];
    var stops = cfg.stops || {};
    var routes = cfg.routes || {};
    buses.forEach(function (bus) {
      ['am', 'pm'].forEach(function (pk) {
        var list = ((routes[bus.id] || {})[pk]) || [];
        var n = 0;
        list.forEach(function (e) {
          n++;
          /* 지금 화면에 보이는 상세 위치(차량·등하원 전용 설정 우선, 없으면 공통) */
          var info = resolveStopInfo(stops[e.stop] || {}, bus.id, pk);
          rows.push([
            pk === 'am' ? '등원' : '하원',
            bus.name,
            e.school ? '' : n,
            e.stop || '',
            e.time || '',
            e.school ? '' : (info.desc || ''),
            ''   /* 사진 칸: 내려받을 때는 비워 두고, 그림을 넣어 올리면 함께 저장됩니다 */
          ]);
        });
      });
    });
    return rows;
  }

  function vehicleSheetRows(cfg, withEscorts) {
    cfg = cfg || {};
    var rows = [ROUTE_LABELS.vehicleCols.slice()];
    (cfg.buses || []).forEach(function (bus) {
      var esc = (cfg.escorts || {})[bus.id] || {};
      var am = schoolEntryOf(((cfg.routes || {})[bus.id] || {}).am);
      var pm = schoolEntryOf(((cfg.routes || {})[bus.id] || {}).pm);
      rows.push([
        bus.name,
        bus.color || '',
        withEscorts === false ? '' : (esc.name || ''),
        withEscorts === false ? '' : (esc.phone || ''),
        am ? (am.time || '') : '',
        pm ? (pm.time || '') : ''
      ]);
    });
    return rows;
  }

  function guideSheetRows() {
    return [
      ['통학차량 노선 엑셀 · 사용 안내'],
      [''],
      ['1. “노선표” 시트만 고쳐서 올리면 됩니다. (다른 시트는 그대로 두세요)'],
      ['2. 구분은 “등원” 또는 “하원”으로 적어 주세요.'],
      ['3. 차량명은 빨강차 · 주황차 · 노랑차 · 초록차 · 파랑차 · 보라차 · 분홍차 · 회색차 중 하나로 적어 주세요.'],
      ['4. 시간은 08:31 처럼 적어 주세요. 비워 두어도 됩니다. (8시31분, 831 도 알아서 바꿉니다)'],
      ['5. 순서는 정류장이 도는 차례입니다. 비어 있으면 위에서부터 차례로 봅니다.'],
      ['6. “승하차위치”는 학부모 화면에 나오는 상세 위치입니다. 줄마다 같은 값이면 공통 위치가 되고, 등원·하원(또는 차량)마다 다르게 적으면 공통을 덮어쓰지 않고 등원/하원(차량)별로 따로 저장됩니다. 비우면 기존 설명이 그대로 남습니다.'],
      ['7. “사진” 칸(맨 오른쪽)에 그림을 넣으면 노선·위치와 함께 올라갑니다. 그림은 그 줄의 사진 칸 안에 들어오게 넣어 주세요.'],
      ['   - 칸이 비어 있으면 기존 사진을 그대로 둡니다.'],
      ['   - 같은 정류장 이름의 여러 줄에 모두 같은 사진이면 공통 사진이 되고, 줄마다 다르거나 일부 줄에만 있으면 사진이 있는 그 줄(차량·등원/하원) 전용으로 저장됩니다. (공통 사진은 덮어쓰지 않음)'],
      ['   - 엑셀의 [그림 넣기]로 셀 위에 띄운 그림과 최신 엑셀의 [셀에 배치] 그림 모두 읽습니다. (PNG·JPG·GIF·WebP)'],
      ['   - 정류장 사진은 자동으로 가로 1200px·JPEG(화질 85%)로 줄여 저장됩니다.'],
      ['8. 파일에 없는 차량이나 등원/하원 줄은 기존 노선을 그대로 둡니다. (지우려면 관리자 화면에서 직접 지워 주세요)'],
      ['9. “유치원 도착” 줄은 지우지 마세요. 없으면 기존 시각으로 채웁니다.'],
      ['10. 같은 정류장 이름을 쓰면 등원·하원이 사진과 위치 설명을 함께 씁니다. 등원·하원이 다르면 줄마다 다르게 적어 주세요.'],
      [''],
      ['※ 올리면 먼저 읽은 결과를 보여 주고, [이 내용으로 적용하기]를 눌러야 실제로 저장됩니다.']
    ];
  }

  /* -------------------------------------------- 정류장 사진 파일명 매칭 */
  function photoNameKey(s, loose) {
    var v = str(s);
    if (v.normalize) { try { v = v.normalize('NFKC'); } catch (e) { /* ignore */ } }
    v = v.toLowerCase().replace(/\u00a0/g, ' ');
    v = v.replace(/[·・∙‧․]/g, '·').replace(/[–—―−]/g, '-');
    v = v.replace(/\s+/g, '');
    if (loose) v = v.replace(/[·.,_:\-\/\\()\[\]{}\"'“”‘’]/g, '');
    return v;
  }

  function stripExt(name) {
    return str(name).replace(/\.[^.\/\\]+$/, '');
  }

  /* 파일 이름에서 앞 번호(01_)와 뒤 복사 표시(_1, (2))를 떼어 냅니다. */
  function photoBase(fileName) {
    var b = stripExt(fileName).replace(/\u00a0/g, ' ').trim();
    b = b.replace(/^\d{1,3}\s*[._)\-]\s*/, '');
    b = b.replace(/\s*[_\-(]\s*\d{1,2}\s*\)?$/, '');
    return b.trim();
  }

  /* 파일 이름 앞에 붙은 범위 접두어
     예) 등원_센터니얼.jpg → 등원만 / 하원_센터니얼.jpg → 하원만
         파랑차_센터니얼.jpg → 파랑차만 / 파랑차_등원_센터니얼.jpg → 파랑차 등원만 */
  var PERIOD_TOKENS = { '등원': 'am', '오전': 'am', 'am': 'am', '하원': 'pm', '오후': 'pm', 'pm': 'pm' };
  var BUS_FALLBACK = [
    ['빨강차', 'red'], ['빨강', 'red'], ['주황차', 'orange'], ['주황', 'orange'],
    ['노랑차', 'yellow'], ['노랑', 'yellow'], ['초록차', 'green'], ['초록', 'green'],
    ['파랑차', 'blue'], ['파랑', 'blue'], ['보라차', 'purple'], ['보라', 'purple'],
    ['분홍차', 'pink'], ['분홍', 'pink'], ['회색차', 'gray'], ['회색', 'gray']
  ];
  function photoScopeSplit(base, buses) {
    var raw = str(base).trim();
    var parts = raw.split('_');
    if (parts.length < 2) return { scope: '', stopPart: raw, label: '' };
    var busId = '', period = '', used = 0, i, tok, hit;
    while (used < parts.length - 1) {
      tok = parts[used].replace(/\s+/g, '').toLowerCase();
      hit = false;
      if (!period && PERIOD_TOKENS[tok]) { period = PERIOD_TOKENS[tok]; hit = true; }
      else if (!busId) {
        if (buses && buses.length) {
          for (i = 0; i < buses.length; i++) {
            var nm = str(buses[i].name).replace(/\s+/g, '').toLowerCase();
            var id = str(buses[i].id).toLowerCase();
            if (tok === nm || tok === id || tok === nm.replace(/차$/, '')) { busId = buses[i].id; hit = true; break; }
          }
        } else {
          for (i = 0; i < BUS_FALLBACK.length; i++) {
            if (tok === BUS_FALLBACK[i][0]) { busId = BUS_FALLBACK[i][1]; hit = true; break; }
          }
        }
      }
      if (!hit) break;
      used++;
    }
    if (!used) return { scope: '', stopPart: raw, label: '' };
    var scope = (busId && period) ? (busId + '.' + period) : (period || busId);
    var label = [];
    if (busId) {
      var bname = busId;
      if (buses && buses.length) {
        for (i = 0; i < buses.length; i++) if (buses[i].id === busId) { bname = buses[i].name; break; }
      } else {
        for (i = 0; i < BUS_FALLBACK.length; i++) if (BUS_FALLBACK[i][1] === busId) { bname = BUS_FALLBACK[i][0]; break; }
      }
      label.push(bname);
    }
    if (period) label.push(period === 'am' ? '등원' : '하원');
    return { scope: scope, stopPart: parts.slice(used).join('_'), label: label.join('·') };
  }

  /*
    파일 이름 목록과 정류장 이름 목록을 맞춥니다.
    완전 일치 → 특수문자 무시 일치 → 부분 일치(후보가 하나일 때만) 순서입니다.
    파일 이름 앞에 범위 접두어(등원_·하원_·파랑차_·파랑차_등원_ 등)가 있으면
    접두어를 뺀 이름으로 정류장을 찾고 scope 에 저장 범위를 담습니다.
    결과: [{ file, base, stop, scope, scopeLabel, how, candidates }]
      how: exact | loose | partial | ambiguous | none | empty
  */
  function matchPhotoNames(fileNames, stopNames, opts) {
    opts = opts || {};
    var buses = opts.buses || null;
    var stops = [], seen = {};
    (stopNames || []).forEach(function (n) {
      var name = str(n).trim();
      if (!name || seen[name]) return;
      seen[name] = true;
      stops.push({ name: name, exact: photoNameKey(name, false), loose: photoNameKey(name, true) });
    });

    return (fileNames || []).map(function (file) {
      var base = photoBase(file);
      var sp = photoScopeSplit(base, buses);
      var out = { file: file, base: base, stop: '', scope: sp.scope, scopeLabel: sp.label, how: 'none', candidates: [] };

      function tryMatch(text) {
        var exact = photoNameKey(text, false), loose = photoNameKey(text, true), i, hits = [];
        if (!loose) return { how: 'empty', candidates: [] };
        for (i = 0; i < stops.length; i++) if (stops[i].exact === exact) hits.push(stops[i].name);
        if (hits.length === 1) return { stop: hits[0], how: 'exact', candidates: [] };
        if (hits.length > 1) return { how: 'ambiguous', candidates: hits };

        hits = [];
        for (i = 0; i < stops.length; i++) if (stops[i].loose === loose) hits.push(stops[i].name);
        if (hits.length === 1) return { stop: hits[0], how: 'loose', candidates: [] };
        if (hits.length > 1) return { how: 'ambiguous', candidates: hits };

        if (loose.length >= 3) {
          hits = [];
          for (i = 0; i < stops.length; i++) if (stops[i].loose.indexOf(loose) >= 0) hits.push(stops[i].name);
          if (hits.length === 1) return { stop: hits[0], how: 'partial', candidates: [] };
          if (hits.length > 1) return { how: 'ambiguous', candidates: hits };

          hits = [];
          for (i = 0; i < stops.length; i++) {
            if (stops[i].loose.length >= 3 && loose.indexOf(stops[i].loose) >= 0) hits.push(stops[i].name);
          }
          if (hits.length === 1) return { stop: hits[0], how: 'partial', candidates: [] };
          if (hits.length > 1) return { how: 'ambiguous', candidates: hits };
        }
        return null;
      }

      var r1 = tryMatch(sp.stopPart);
      if (r1 && r1.stop && (r1.how === 'exact' || r1.how === 'loose')) {
        out.stop = r1.stop; out.how = r1.how; return out;
      }
      /* 범위 접두어를 뗀 이름으로 정확히 못 찾으면, 정류장 이름 자체에 밑줄이 들어간 경우로 보고
         원래 이름 전체를 공통으로 먼저 찾아 봅니다. */
      if (sp.scope) {
        var r2 = tryMatch(base);
        if (r2 && r2.stop && (r2.how === 'exact' || r2.how === 'loose')) {
          out.stop = r2.stop; out.how = r2.how; out.scope = ''; out.scopeLabel = '';
          return out;
        }
        if (r1 && r1.stop) { out.stop = r1.stop; out.how = r1.how; return out; }
        if (r1) { out.how = r1.how; out.candidates = r1.candidates || []; }
        else if (r2) { out.how = r2.how; out.candidates = r2.candidates || []; }
        return out;
      }
      if (r1 && r1.stop) { out.stop = r1.stop; out.how = r1.how; return out; }
      if (r1) { out.how = r1.how; out.candidates = r1.candidates || []; }
      return out;
    });
  }

  /* ======================================================================
     노선 엑셀(.xlsx) 안에 들어 있는 사진 찾기
     ----------------------------------------------------------------------
     *.xlsx 는 ZIP 파일입니다. 브라우저에서 JSZip 으로 푼 조각을 parts = { 경로: 내용 }
     로 넘기면( XML·관계 파일은 문자열, 미디어 파일은 빈 문자열이라도 키가 있어야 함 )
     아래 두 방식의 그림 위치(행·열)와 미디어 경로(xl/media/…)를 찾아 줍니다.

       1) 셀 위에 띄운 그림 : sheetN.xml.rels → xl/drawings/drawingN.xml
          (xdr:twoCellAnchor / xdr:oneCellAnchor 의 from·to, a:blip r:embed)
       2) 최신 Excel [셀에 배치] : sheet.xml 의 <c vm="N"> → xl/metadata.xml
          → xl/richData/rdrichvalue.xml → richValueRel.xml → xl/media/*
          (xl/cellimages.xml 이 있으면 미디어 순서를 찾는 보조 자료로도 씁니다)
     ====================================================================== */

  function xmlDecode(s) {
    return str(s).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, function (all, e) {
      if (e === 'amp') return '&';
      if (e === 'lt') return '<';
      if (e === 'gt') return '>';
      if (e === 'quot') return '"';
      if (e === 'apos') return "'";
      if (e.charAt(0) === '#') {
        var n = e.charAt(1).toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return isFinite(n) ? String.fromCharCode(n) : all;
      }
      return all;
    });
  }

  /* <태그 속성="값" …> 한 줄에서 속성 이름 → 값 */
  function tagAttrs(tag) {
    var out = {}, re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, m;
    while ((m = re.exec(tag))) out[m[1]] = xmlDecode(m[2] !== undefined ? m[2] : m[3]);
    return out;
  }

  function normZipPath(p) {
    p = str(p).replace(/\\/g, '/').replace(/^\/+/, '');
    var segs = p.split('/'), out = [], i;
    for (i = 0; i < segs.length; i++) {
      var s = segs[i];
      if (!s || s === '.') continue;
      if (s === '..') { if (out.length) out.pop(); continue; }
      out.push(s);
    }
    return out.join('/');
  }

  function resolveZipPath(baseDir, target) {
    target = str(target);
    if (target.charAt(0) === '/') return normZipPath(target);
    var base = normZipPath(baseDir);
    return normZipPath((base ? base + '/' : '') + target);
  }

  function dirOf(path) {
    var p = normZipPath(path), i = p.lastIndexOf('/');
    return i < 0 ? '' : p.slice(0, i);
  }

  /* xl/worksheets/sheet1.xml → xl/worksheets/_rels/sheet1.xml.rels */
  function relsPathFor(partPath) {
    var p = normZipPath(partPath), i = p.lastIndexOf('/');
    if (i < 0) return '_rels/' + p + '.rels';
    return p.slice(0, i) + '/_rels/' + p.slice(i + 1) + '.rels';
  }

  function zipIndex(parts) {
    var idx = {}, k;
    for (k in parts) if (Object.prototype.hasOwnProperty.call(parts, k)) idx[String(k).toLowerCase()] = k;
    return idx;
  }
  function actualZipPath(idx, path) {
    var p = normZipPath(path);
    return idx[p.toLowerCase()] !== undefined ? idx[p.toLowerCase()] : '';
  }
  function zipPartText(parts, idx, path) {
    var actual = actualZipPath(idx, path);
    if (!actual) return '';
    return typeof parts[actual] === 'string' ? parts[actual] : '';
  }
  function hasZipPart(parts, idx, path) {
    return !!actualZipPath(idx, path);
  }

  /* 관계 파일(.rels) → { list: [{id,type,target,external}], byId } */
  function parseRelsXml(xml) {
    var out = { list: [], byId: {} };
    var re = /<(?:[\w.-]+:)?Relationship\b[^>]*>/g, m;
    while ((m = re.exec(str(xml)))) {
      var a = tagAttrs(m[0]);
      if (!a.Id) continue;
      var rel = { id: a.Id, type: a.Type || '', target: a.Target || '', external: String(a.TargetMode || '').toLowerCase() === 'external' };
      out.list.push(rel);
      out.byId[rel.id] = rel;
    }
    return out;
  }

  /* workbook.xml 의 <sheet name="노선표" r:id="rId1"> 목록 */
  function parseWorkbookSheets(xml) {
    var out = [], re = /<(?:[\w.-]+:)?sheet\b[^>]*>/g, m;
    while ((m = re.exec(str(xml)))) {
      var a = tagAttrs(m[0]);
      if (a.name && (a['r:id'] || a.id)) out.push({ name: a.name, rid: a['r:id'] || a.id });
    }
    return out;
  }

  function relTargetBySuffix(rels, suffix) {
    var i, r;
    for (i = 0; i < rels.list.length; i++) {
      r = rels.list[i];
      if (r.external || !r.target) continue;
      if (r.type && r.type.toLowerCase().indexOf(String(suffix).toLowerCase()) >= 0) return r.target;
    }
    return '';
  }

  function intTag(block, name) {
    var re = new RegExp('<(?:[\\w.-]+:)?' + name + '\\b[^>]*>([^<]*)<'), m = re.exec(block);
    if (!m) return 0;
    var n = parseInt(String(m[1]).replace(/[^0-9-]/g, ''), 10);
    return isFinite(n) ? n : 0;
  }

  /* drawing XML 의 twoCellAnchor / oneCellAnchor → 그림 목록 */
  function parseDrawingAnchors(xml, relsMap) {
    var out = [];
    var re = /<(?:[\w.-]+:)?(twoCellAnchor|oneCellAnchor)\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?\1>/g, m;
    while ((m = re.exec(str(xml)))) {
      var type = m[1], block = m[2];
      var fm = /<(?:[\w.-]+:)?from\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?from>/.exec(block);
      if (!fm) continue;
      var from = fm[1];
      var tm = /<(?:[\w.-]+:)?to\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?to>/.exec(block);
      var to = tm ? tm[1] : null;
      var extTag = /<(?:[\w.-]+:)?ext\b[^>]*>/.exec(block);
      var ext = extTag ? tagAttrs(extTag[0]) : {};
      var rid = '', blipRe = /<(?:[\w.-]+:)?blip\b[^>]*>/g, bm;
      while ((bm = blipRe.exec(block))) {
        var ba = tagAttrs(bm[0]);
        var cand = ba['r:embed'] || '';
        if (cand && relsMap[cand]) { rid = cand; break; }
        if (!rid && cand) rid = cand;
      }
      if (!rid) continue;
      var media = relsMap[rid] || '';
      out.push({
        kind: 'drawing', anchorType: type,
        row: intTag(from, 'row'), col: intTag(from, 'col'),
        rowOff: intTag(from, 'rowOff'), colOff: intTag(from, 'colOff'),
        toRow: to ? intTag(to, 'row') : null, toCol: to ? intTag(to, 'col') : null,
        toRowOff: to ? intTag(to, 'rowOff') : 0, toColOff: to ? intTag(to, 'colOff') : 0,
        extCx: parseInt(ext.cx, 10) || 0, extCy: parseInt(ext.cy, 10) || 0,
        rid: rid, mediaPath: media
      });
    }
    return out;
  }

  /* <row r="4" ht="90"> 에서 행 높이(px) — 1pt = 96/72 px, 기본 20px */
  function parseRowHeightsPx(sheetXml) {
    var out = {}, re = /<(?:[\w.-]+:)?row\b[^>]*>/g, m;
    while ((m = re.exec(str(sheetXml)))) {
      var a = tagAttrs(m[0]);
      if (!a.r || !a.ht) continue;
      var pt = parseFloat(a.ht);
      if (isFinite(pt) && pt > 0) out[parseInt(a.r, 10) - 1] = Math.round(pt * 96 / 72);
    }
    return out;
  }

  /* 그림이 가장 많이 속한 행.
     twoCellAnchor / oneCellAnchor 의 세로 중심이 어느 행에 있는지로 고릅니다.
     (칸 높이가 넉넉한 양식에서는 그림이 칸 안에 있으면 그 줄 그대로 나옵니다) */
  function anchorRowOf(img, heights) {
    if (!img) return -1;
    if (img.kind === 'cell') return img.row | 0;
    var fromRow = img.row | 0;
    var hOf = function (r) { return (heights && heights[r] > 0) ? heights[r] : 20; };
    var top = (img.rowOff || 0) / 9525, i;
    for (i = 0; i < fromRow; i++) top += hOf(i);
    var bottom;
    if (img.toRow !== null && img.toRow !== undefined) {
      bottom = (img.toRowOff || 0) / 9525;
      for (i = 0; i < img.toRow; i++) bottom += hOf(i);
    } else if (img.extCy > 0) {
      bottom = top + img.extCy / 9525;
    } else {
      bottom = top + hOf(fromRow);
    }
    if (!(bottom > top)) bottom = top + Math.min(hOf(fromRow), 20);
    var center = (top + bottom) / 2, acc = 0;
    var last = Math.max(fromRow, (img.toRow === null || img.toRow === undefined) ? fromRow : img.toRow);
    for (i = 0; i <= last + 200; i++) {
      var hh = hOf(i);
      if (center < acc + hh) return i;
      acc += hh;
    }
    return fromRow;
  }

  /* ---- [셀에 배치] rich value 사슬 ---- */
  function parseMetadataRcList(xml) {
    var types = [], re = /<(?:[\w.-]+:)?metadataType\b[^>]*>/g, m;
    while ((m = re.exec(xml))) types.push(String(tagAttrs(m[0]).name || ''));
    var rvType = 0, i;
    for (i = 0; i < types.length; i++) if (types[i] === 'XLRICHVALUE') { rvType = i + 1; break; }

    function innerBlocks(openRe, closeName) {
      var out = [], om;
      while ((om = openRe.exec(xml))) {
        var start = openRe.lastIndex;
        var closeRe = new RegExp('<\\/(?:[\\w.-]+:)?' + closeName + '>', 'g');
        closeRe.lastIndex = start;
        var cm = closeRe.exec(xml);
        if (!cm) break;
        out.push({ attrs: tagAttrs(om[0]), inner: xml.slice(start, cm.index) });
        openRe.lastIndex = closeRe.lastIndex;
      }
      return out;
    }

    /* futureMetadata name="XLRICHVALUE" → bk 순서대로 rvb i */
    var future = [], fblocks = innerBlocks(/<(?:[\w.-]+:)?futureMetadata\b[^>]*>/g, 'futureMetadata');
    fblocks.forEach(function (fb) {
      if (String(fb.attrs.name || '').toUpperCase() !== 'XLRICHVALUE') return;
      var bkRe = /<(?:[\w.-]+:)?bk\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?bk>/g, bm;
      while ((bm = bkRe.exec(fb.inner))) {
        var rm = /<(?:[\w.-]+:)?rvb\b[^>]*>/.exec(bm[1]);
        if (!rm) continue;
        var ai = parseInt(tagAttrs(rm[0]).i, 10);
        if (isFinite(ai)) future.push(ai);
      }
    });

    /* valueMetadata → bk 순서(1-based vm)대로 rc(t,v) */
    var vcs = [], vblocks = innerBlocks(/<(?:[\w.-]+:)?valueMetadata\b[^>]*>/g, 'valueMetadata');
    vblocks.forEach(function (vb) {
      var bkRe = /<(?:[\w.-]+:)?bk\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?bk>/g, bm;
      while ((bm = bkRe.exec(vb.inner))) {
        var rc = /<(?:[\w.-]+:)?rc\b[^>]*>/.exec(bm[1]);
        if (!rc) { vcs.push(null); continue; }
        var a = tagAttrs(rc[0]);
        vcs.push({ t: parseInt(a.t, 10), v: parseInt(a.v, 10) });
      }
    });

    var one = {}, zero = {};
    for (i = 0; i < vcs.length; i++) {
      var rc2 = vcs[i];
      if (!rc2 || !isFinite(rc2.v)) continue;
      if (rvType && rc2.t !== rvType) continue;
      if (future[rc2.v] === undefined) continue;
      one[String(i + 1)] = future[rc2.v];
      zero[String(i)] = future[rc2.v];
    }
    return { one: one, zero: zero };
  }

  function parseRichValueStructures(xml) {
    var out = [], re = /<(?:[\w.-]+:)?s\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?s>/g, m;
    while ((m = re.exec(str(xml)))) {
      var keys = [], kre = /<(?:[\w.-]+:)?k\b[^>]*>/g, km;
      while ((km = kre.exec(m[1]))) keys.push(String(tagAttrs(km[0]).n || ''));
      var pos = -1, i;
      for (i = 0; i < keys.length; i++) if (keys[i] === '_rvRel:LocalImageIdentifier') { pos = i; break; }
      out.push(pos);
    }
    return out;
  }

  function parseRichValues(xml) {
    var out = [], re = /<(?:[\w.-]+:)?rv\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?rv>/g, m;
    while ((m = re.exec(str(xml)))) {
      var open = m[0].slice(0, m[0].indexOf('>') + 1), sa = tagAttrs(open);
      var s = parseInt(sa.s, 10);
      if (!isFinite(s)) s = 0;
      var vals = [], vre = /<(?:[\w.-]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?v>/g, vm;
      while ((vm = vre.exec(m[1]))) vals.push(xmlDecode(vm[1].replace(/<[^>]*>/g, '')).trim());
      out.push({ s: s, values: vals });
    }
    return out;
  }

  function parseRelIdList(xml) {
    var ids = [], re = /<(?:[\w.-]+:)?rel\b[^>]*>/g, m;
    while ((m = re.exec(str(xml)))) {
      var a = tagAttrs(m[0]);
      if (a['r:id']) ids.push(a['r:id']);
    }
    return ids;
  }

  /* xl/cellimages.xml 의 그림들(문서 순서 → 미디어 경로) */
  function cellImagesMedia(parts, idx, wbRels) {
    var p = actualZipPath(idx, 'xl/cellimages.xml');
    if (!p) {
      var t = relTargetBySuffix(wbRels, 'cellimages.xml');
      if (t) p = actualZipPath(idx, resolveZipPath('xl', t));
    }
    if (!p) return [];
    var xml = zipPartText(parts, idx, p);
    var rels = parseRelsXml(zipPartText(parts, idx, relsPathFor(p)));
    var map = {}, i;
    for (i = 0; i < rels.list.length; i++) {
      var r = rels.list[i];
      if (r.target && !r.external) map[r.id] = actualZipPath(idx, resolveZipPath(dirOf(p), r.target));
    }
    var out = [], re = /<(?:[\w.-]+:)?blip\b[^>]*>/g, m;
    while ((m = re.exec(xml))) {
      var a = tagAttrs(m[0]);
      var rid = a['r:embed'] || a['r:link'] || '';
      if (rid && map[rid]) out.push(map[rid]);
    }
    return out;
  }

  /* vm → 미디어 경로 (Place in Cell) */
  function richValueImageMap(parts, idx, wbRels) {
    var map = { one: {}, zero: {} };
    function partPath(suffix, fallback) {
      var t = relTargetBySuffix(wbRels, suffix);
      var p = t ? actualZipPath(idx, resolveZipPath('xl', t)) : '';
      if (!p) p = actualZipPath(idx, fallback);
      return p;
    }
    var metaPath = partPath('/sheetMetadata', 'xl/metadata.xml');
    var rvPath = partPath('/rdRichValue', 'xl/richData/rdrichvalue.xml');
    var stPath = partPath('/rdRichValueStructure', 'xl/richData/rdrichvaluestructure.xml');
    var relPath = partPath('/richValueRel', 'xl/richData/richValueRel.xml');
    var metaXml = metaPath ? zipPartText(parts, idx, metaPath) : '';
    if (!metaXml) return map;
    var vmMap = parseMetadataRcList(metaXml);
    if (!Object.keys(vmMap.one).length) return map;

    var rvXml = rvPath ? zipPartText(parts, idx, rvPath) : '';
    if (!rvXml) return map;
    var rvList = parseRichValues(rvXml);
    var structures = stPath ? parseRichValueStructures(zipPartText(parts, idx, stPath)) : [];

    /* richValueRel.xml (순서 있는 rel 목록) → 미디어 경로 */
    var relMedia = [];
    var relXml = relPath ? zipPartText(parts, idx, relPath) : '';
    if (relXml) {
      var ids = parseRelIdList(relXml);
      var relRels = parseRelsXml(zipPartText(parts, idx, relsPathFor(relPath)));
      var dir = dirOf(relPath);
      for (var i = 0; i < ids.length; i++) {
        var rr = relRels.byId[ids[i]];
        relMedia.push(rr && rr.target ? actualZipPath(idx, resolveZipPath(dir, rr.target)) : '');
      }
    }
    var cellImgs = null;
    function mediaAt(slot) {
      if (slot < 0) return '';
      if (relMedia[slot]) return relMedia[slot];
      if (cellImgs === null) cellImgs = cellImagesMedia(parts, idx, wbRels);
      return cellImgs[slot] || '';
    }

    function resolve(vmKey, rvIndex) {
      var rv = rvList[rvIndex];
      if (!rv) return '';
      var pos = structures[rv.s];
      if (pos === undefined || pos < 0) pos = 0;
      var slot = parseInt(rv.values[pos], 10);
      if (!isFinite(slot)) return '';
      return mediaAt(slot);
    }

    var k;
    for (k in vmMap.one) {
      if (!Object.prototype.hasOwnProperty.call(vmMap.one, k)) continue;
      var m1 = resolve(k, vmMap.one[k]);
      if (m1) map.one[k] = m1;
    }
    for (k in vmMap.zero) {
      if (!Object.prototype.hasOwnProperty.call(vmMap.zero, k)) continue;
      if (map.one[k]) continue;                 /* 1-based(vm=1,2…)을 먼저 믿음 */
      var m0 = resolve(k, vmMap.zero[k]);
      if (m0) map.zero[k] = m0;
    }
    return map;
  }

  function colLettersToIndex(letters) {
    var s = String(letters || '').toUpperCase(), n = 0, i;
    for (i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }

  /* sheet XML 의 <c r="G4" vm="1"> → 셀에 배치한 그림 */
  function parseSheetVmCells(sheetXml, vmMap) {
    var out = [], re = /<(?:[\w.-]+:)?c\b[^>]*>/g, m;
    while ((m = re.exec(str(sheetXml)))) {
      var a = tagAttrs(m[0]);
      if (!a.vm || !a.r) continue;
      var mm = /^([A-Za-z]+)(\d+)$/.exec(a.r);
      if (!mm) continue;
      var media = vmMap.one[a.vm] || vmMap.zero[a.vm] || '';
      if (!media) continue;
      out.push({ kind: 'cell', row: parseInt(mm[2], 10) - 1, col: colLettersToIndex(mm[1]), ref: a.r, vm: a.vm, mediaPath: media });
    }
    return out;
  }

  /* 노선표 시트 하나에 연결된 그림(띄운 그림 + 셀에 배치) → { sheetPath, drawing:[], cells:[] } */
  function xlsxSheetPhotoTargets(parts, sheetName, opts) {
    opts = opts || {};
    parts = parts || {};
    var idx = zipIndex(parts);
    var out = { sheetPath: '', drawing: [], cells: [] };
    var wbPath = actualZipPath(idx, 'xl/workbook.xml') || 'xl/workbook.xml';
    var wbXml = zipPartText(parts, idx, wbPath);
    var wbRels = parseRelsXml(zipPartText(parts, idx, relsPathFor(wbPath)));
    var sheets = wbXml ? parseWorkbookSheets(wbXml) : [];
    var chosen = null, i;
    if (sheetName) {
      for (i = 0; i < sheets.length; i++) if (sheets[i].name === sheetName) { chosen = sheets[i]; break; }
      if (!chosen) for (i = 0; i < sheets.length; i++) if (norm(sheets[i].name) === norm(sheetName)) { chosen = sheets[i]; break; }
    }
    if (!chosen && opts.sheetIndex != null && sheets[opts.sheetIndex]) chosen = sheets[opts.sheetIndex];
    if (!chosen && sheets.length) chosen = sheets[0];
    if (!chosen) return out;
    var srel = wbRels.byId[chosen.rid];
    var sheetPath = srel && srel.target ? actualZipPath(idx, resolveZipPath('xl', srel.target)) : '';
    out.sheetPath = sheetPath;
    if (!sheetPath) return out;
    var sheetXml = zipPartText(parts, idx, sheetPath);

    /* 1) 셀 위에 띄운 그림 */
    var sheetRels = parseRelsXml(zipPartText(parts, idx, relsPathFor(sheetPath)));
    var drawingPaths = [], seenD = {};
    sheetRels.list.forEach(function (r) {
      if (r.external || !r.target) return;
      if (!r.type || r.type.toLowerCase().indexOf('drawing') < 0) return;
      var p = actualZipPath(idx, resolveZipPath(dirOf(sheetPath), r.target));
      if (p && !seenD[p]) { seenD[p] = 1; drawingPaths.push(p); }
    });
    drawingPaths.forEach(function (dpath) {
      var dxml = zipPartText(parts, idx, dpath);
      if (!dxml) return;
      var drels = parseRelsXml(zipPartText(parts, idx, relsPathFor(dpath)));
      var rmap = {};
      drels.list.forEach(function (r) {
        if (r.external || !r.target || !r.id) return;
        if (r.type && r.type.toLowerCase().indexOf('image') < 0 &&
            !/\.(png|jpe?g|gif|webp|bmp|tiff?|emf|wmf|svg)$/i.test(r.target)) return;
        rmap[r.id] = actualZipPath(idx, resolveZipPath(dirOf(dpath), r.target));
      });
      var anchors = parseDrawingAnchors(dxml, rmap);
      anchors.forEach(function (a) {
        if (!a.mediaPath) return;
        a.drawingPath = dpath;
        out.drawing.push(a);
      });
    });

    /* 2) [셀에 배치] 그림 */
    var vmMap = richValueImageMap(parts, idx, wbRels);
    if (Object.keys(vmMap.one).length || Object.keys(vmMap.zero).length) {
      out.cells = parseSheetVmCells(sheetXml, vmMap);
    }
    return out;
  }

  /* 이미지 바이트 서명 (같은 사진인지 비교용) */
  function bytesSig(bytes) {
    bytes = bytes || [];
    var h = 2166136261, i;
    for (i = 0; i < bytes.length; i++) {
      h ^= (bytes[i] & 255);
      h = (h * 16777619) >>> 0;
    }
    return bytes.length + ':' + h.toString(16);
  }

  /* ======================================================================
     노선표 줄과 그림을 맞춰 저장 계획 만들기
     ----------------------------------------------------------------------
     images : [{ row(0부터 시작하는 시트 행 번호), col, dataUrl, sig? }]
     반환 : {
       recognized, unmatched,
       common:   [{ stop, photo, unify }],              // stops[stop].photo 공통
       variants: [{ stop, items: [{ key, busId, period, photo, row }] }], // 줄 전용
       items, counts: { common, scoped, scopedItems }, warnings
     }
       - 단독 정류장(그 정류장을 쓰는 줄이 하나) → 공통
       - 여러 줄 모두 사진이 있고 모두 같은 사진 → 공통 (기존 범위별 사진은 걷어냄)
       - 줄마다 사진이 다르거나 일부 줄에만 사진이 있음 → 사진이 있는 줄만 범위별
         (차량·등/하원 key = 'busId.am' / 'busId.pm')로 저장, 공통은 건드리지 않음
       - 사진이 없는 칸은 아무것도 하지 않음(기존 사진 유지)
     ====================================================================== */
  function buildRoutePhotoPlan(routeRows, res, images, opts) {
    opts = opts || {};
    var out = {
      recognized: 0, unmatched: 0, common: [], variants: [], items: [],
      counts: { common: 0, scoped: 0, scopedItems: 0 }, warnings: []
    };
    if (!routeRows || !res || !res.routes) return out;
    var head = findRouteHeader(routeRows);
    if (!head) return out;
    var idx = head.map, start = head.row + 1, r;
    var rowMap = {};
    function pick(row, key) {
      var c = idx[key];
      if (c === undefined || c === null || c >= row.length) return '';
      return row[c];
    }
    for (r = start; r < routeRows.length; r++) {
      var row = routeRows[r] || [];
      var periodRaw = str(pick(row, 'period')).replace(/\u00a0/g, ' ').trim();
      var busRaw = str(pick(row, 'bus')).replace(/\u00a0/g, ' ').trim();
      var stopRaw = str(pick(row, 'stop')).replace(/\u00a0/g, ' ').trim();
      if (!periodRaw && !busRaw && !stopRaw) continue;
      if (routeHeaderField(periodRaw) === 'period' && routeHeaderField(busRaw) === 'bus') continue;
      var periodKey = (periodRaw.indexOf('등원') === 0 || periodRaw.indexOf('오전') === 0) ? 'am'
        : (periodRaw.indexOf('하원') === 0 || periodRaw.indexOf('오후') === 0) ? 'pm' : '';
      if (!periodKey || !busRaw || !stopRaw) continue;
      var busId = opts.resolveBus ? opts.resolveBus(busRaw) : '';
      if (!busId) continue;
      if (isSchoolStop(stopRaw)) continue;       /* 유치원 도착 줄에는 사진을 넣지 않음 */
      rowMap[r] = { row: r, stop: stopRaw, busId: busId, period: periodKey, key: busId + '.' + periodKey };
    }

    /* 이 파일을 적용하면 노선에서 그 정류장이 쓰이는 줄들 (버스·등하원) */
    var useByStop = {};
    var srcRoutes = opts.allRoutes || res.routes;
    Object.keys(srcRoutes || {}).forEach(function (bid) {
      ['am', 'pm'].forEach(function (pk) {
        var list = (srcRoutes[bid] || {})[pk] || [];
        list.forEach(function (e) {
          if (!e || e.school || !e.stop) return;
          var nk = norm(e.stop);
          if (!useByStop[nk]) useByStop[nk] = { name: e.stop, keys: [] };
          var uk = bid + '.' + pk;
          if (useByStop[nk].keys.indexOf(uk) < 0) useByStop[nk].keys.push(uk);
        });
      });
    });

    var photosByStop = {};
    var seenRow = {};
    (images || []).forEach(function (img) {
      if (!img || !img.dataUrl) return;
      var info = rowMap[img.row];
      if (!info) { out.unmatched++; return; }
      var nk = norm(info.stop);
      if (!photosByStop[nk]) photosByStop[nk] = { name: info.stop, byKey: {}, order: [] };
      var g = photosByStop[nk];
      if (seenRow[img.row] || g.byKey[info.key]) {
        out.warnings.push('한 줄에 사진이 여러 장이면 첫 장만 씁니다: ' + info.stop + ' (' +
          (info.period === 'am' ? '등원' : '하원') + ')');
        return;
      }
      seenRow[img.row] = 1;
      g.byKey[info.key] = {
        key: info.key, busId: info.busId, period: info.period, stop: info.stop,
        photo: img.dataUrl, sig: img.sig || img.dataUrl, row: img.row
      };
      g.order.push(info.key);
      out.recognized++;
    });

    Object.keys(photosByStop).forEach(function (nk) {
      var g = photosByStop[nk];
      var use = useByStop[nk] || { name: g.name, keys: g.order.slice() };
      var usageKeys = use.keys.slice();
      if (!usageKeys.length) usageKeys = g.order.slice();
      g.order.forEach(function (pk) { if (usageKeys.indexOf(pk) < 0) usageKeys.push(pk); });
      var withPhoto = usageKeys.filter(function (pk) { return !!g.byKey[pk]; });
      var sigs = {}, distinct = 0;
      withPhoto.forEach(function (pk) {
        var s = g.byKey[pk].sig;
        if (!sigs[s]) { sigs[s] = 1; distinct++; }
      });
      var stopName = use.name || g.name;
      var single = usageKeys.length <= 1;
      var allSame = !single && withPhoto.length === usageKeys.length && distinct === 1;
      if (single || allSame) {
        var firstKey = withPhoto.length ? withPhoto[0] : g.order[0];
        var first = g.byKey[firstKey];
        out.common.push({ stop: stopName, photo: first.photo, unify: allSame, photoRow: first.row });
        out.items.push({ mode: 'common', stop: stopName, key: '', photo: first.photo, row: first.row, unify: allSame });
        out.counts.common++;
      } else {
        var items = [];
        g.order.forEach(function (pk) {
          var it = g.byKey[pk];
          items.push({ key: pk, busId: it.busId, period: it.period, photo: it.photo, row: it.row });
          out.items.push({ mode: 'variant', stop: stopName, key: pk, busId: it.busId, period: it.period, photo: it.photo, row: it.row });
        });
        out.variants.push({ stop: stopName, items: items });
        out.counts.scoped++;
        out.counts.scopedItems += items.length;
      }
    });
    return out;
  }

  var api = {
    norm: norm,
    digits: digits,
    isIndividualValue: isIndividualValue,
    individualLabel: individualLabel,
    birth6: birth6,
    serialParts: serialParts,
    hasHeader: hasHeader,
    parseRows: parseRows,
    rowsFromText: rowsFromText,
    parseDelimited: parseDelimited,
    toCSV: toCSV,
    templateRows: templateRows,
    FIELDS: FIELD_LABEL,

    /* 노선 엑셀·사진 매칭 */
    normalizeTime: normalizeTime,
    ROUTE_LABELS: ROUTE_LABELS,
    findRouteHeader: findRouteHeader,
    parseRouteRows: parseRouteRows,
    parseVehicleRows: parseVehicleRows,
    routeSheetRows: routeSheetRows,
    vehicleSheetRows: vehicleSheetRows,
    guideSheetRows: guideSheetRows,
    isSchoolStop: isSchoolStop,
    countStops: countStops,
    stopScopeKeys: stopScopeKeys,
    resolveStopInfo: resolveStopInfo,
    governingStopScope: governingStopScope,
    scopeChoiceKeys: scopeChoiceKeys,
    photoNameKey: photoNameKey,
    photoBase: photoBase,
    photoScopeSplit: photoScopeSplit,
    matchPhotoNames: matchPhotoNames,

    /* 노선 엑셀 안의 사진 읽기 */
    xmlDecode: xmlDecode,
    tagAttrs: tagAttrs,
    parseRelsXml: parseRelsXml,
    parseDrawingAnchors: parseDrawingAnchors,
    parseRowHeightsPx: parseRowHeightsPx,
    anchorRowOf: anchorRowOf,
    xlsxSheetPhotoTargets: xlsxSheetPhotoTargets,
    bytesSig: bytesSig,
    buildRoutePhotoPlan: buildRoutePhotoPlan
  };

  root.BUS_PARSE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
