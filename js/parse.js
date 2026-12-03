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
    FIELDS: FIELD_LABEL
  };

  root.BUS_PARSE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
