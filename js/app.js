/* =========================================================================
   인천송도꿈유아학교 · 통학차량 노선 조회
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
    seeding: false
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

  /* "831" "08:31" "8시31분" -> "08:31" */
  function normalizeTime(v) {
    var s = String(v == null ? '' : v).trim();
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
    return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
  }

  /* --------------------------------------------------------------- config */
  function mergeConfig(base, saved) {
    var out = clone(base);
    if (!saved || typeof saved !== 'object') return out;
    if (saved.routes && Object.keys(saved.routes).length) out.routes = saved.routes;
    if (saved.stops) {
      for (var k in saved.stops) {
        if (!Object.prototype.hasOwnProperty.call(saved.stops, k)) continue;
        out.stops[k] = saved.stops[k] || { desc: '', photo: '' };
      }
    }
    if (saved.escorts) out.escorts = saved.escorts;
    if (saved.buses && saved.buses.length === 8) out.buses = saved.buses;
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
    var s = state.config.stops[name];
    if (!s) { s = { desc: '', photo: '' }; state.config.stops[name] = s; }
    return s;
  }

  function routeOf(busId, period) {
    var r = state.config.routes[busId];
    if (!r) return [];
    return (period === 'am' ? r.am : r.pm) || [];
  }

  function findStopEntry(list, stopName) {
    var n = norm(stopName), i;
    for (i = 0; i < list.length; i++) {
      if (!list[i].school && norm(list[i].stop) === n) return list[i];
    }
    return null;
  }

  function schoolEntry(list) {
    var i;
    for (i = 0; i < list.length; i++) if (list[i].school) return list[i];
    return null;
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

    return fetch(sbBase() + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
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
    return sbRequest('/rest/v1/bus_config?id=eq.main&select=routes,stops,escorts')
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
          if (state.students[i].id === stu.id) { state.students[i] = stu; found = true; }
        }
        if (!found) state.students.push(stu);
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
          if (hit >= 0) { list[i].id = merged[hit].id; merged[hit] = list[i]; }
          else merged.push(list[i]);
        }
        state.students = merged;
        writeLS(LS.students, state.students);
        return Promise.resolve({ ok: true, count: list.length });
      }
      return sbRpc('admin_bulk_save_students', { p_pin: pin, p_students: list });
    },
    saveConfig: function (pin, cfg) {
      if (state.mode === 'demo') {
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
    var info = stopInfo(stopName);
    var time = entry && entry.time ? entry.time : '';
    var school = schoolEntry(list);
    var escort = state.config.escorts[busId] || {};
    var phone = digits(escort.phone);

    html += busBadge(bus) + '</div>';

    html += '<div class="time-wrap">';
    html += '<span class="time">' + (time ? esc(time) : '시간 미정') + '</span>';
    if (time) html += '<span class="time-unit">출발</span>';
    html += '</div>';

    html += '<div class="stop-name">' + esc(stopName || '정류장 미지정') + '</div>';
    if (info.desc) html += '<div class="stop-desc">' + esc(info.desc) + '</div>';

    if (info.photo) {
      html += '<button class="stop-photo" type="button" data-photo="' + esc(info.photo) + '"' +
        ' data-caption="' + esc((stopName || '') + (info.desc ? ' · ' + info.desc : '')) + '">' +
        '<img src="' + esc(info.photo) + '" alt="' + esc(stopName) + ' 정류장 사진" loading="lazy">' +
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

    if (isAm && school && school.time) {
      html += '<div class="school-line">🏫 유치원 도착 <strong>' + esc(school.time) + '</strong></div>';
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
    html += '<p class="result-foot">표시된 시각은 각 정류장에서 차량이 출발하는 시각입니다.</p>';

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
    var list = state.students.filter(function (s) {
      return !q || norm(s.name).indexOf(q) >= 0 || norm(s.class_name).indexOf(q) >= 0;
    });

    var html = '';
    list.forEach(function (s) {
      var am = isIndividual(s.am_bus) ? individualLabel(s.am_bus, 'am') :
        (getBus(s.am_bus).name + ' · ' + (s.am_stop || '정류장 없음'));
      var pm = isIndividual(s.pm_bus) ? individualLabel(s.pm_bus, 'pm') :
        (getBus(s.pm_bus).name + ' · ' + (s.pm_stop || '정류장 없음'));
      html += '<div class="stu-item">';
      html += '<div class="stu-line1"><span class="stu-name">' + esc(s.name) + '</span>' +
        '<span class="stu-meta">' + esc(s.birth) + '</span>' +
        (s.class_name ? '<span class="stu-meta">' + esc(s.class_name) + '</span>' : '') + '</div>';
      html += '<div class="stu-line2">등원 ' + esc(am) + '<br>하원 ' + esc(pm) + '</div>';
      html += '<div class="stu-actions">' +
        '<button class="btn" type="button" data-edit="' + esc(s.id) + '">수정</button>' +
        '<button class="btn" type="button" data-del="' + esc(s.id) + '">삭제</button></div>';
      html += '</div>';
    });
    if (!list.length) html = '<p class="hint">등록된 유아가 없습니다. [+ 추가]나 [엑셀·CSV 일괄 등록]으로 시작하세요.</p>';

    $('stu-list').innerHTML = html;
    $('stu-count').textContent = '전체 ' + state.students.length + '명';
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
      html += '<option value="' + esc(e.stop) + '"' + (e.stop === selected ? ' selected' : '') + '>' +
        esc(e.stop) + '</option>';
    });
    // 하원에만 있는 정류장도 선택할 수 있게
    routeOf(busId, 'pm').forEach(function (e) {
      if (e.school) return;
      if (findStopEntry(routeOf(busId, 'am'), e.stop)) return;
      html += '<option value="' + esc(e.stop) + '"' + (e.stop === selected ? ' selected' : '') + '>' +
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
    var sources = ['vendor/xlsx.full.min.js?v=20261203f', CFG.xlsxCdn];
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
      var info = stopInfo(e.stop);
      html += '<div class="stop-row" data-period="' + period + '" data-i="' + i + '">' +
        '<div class="stop-row-main">' +
        '<input class="input time-in" type="text" inputmode="numeric" maxlength="5" data-f="time" value="' + esc(e.time || '') + '" placeholder="08:00">' +
        '<input class="input stop-title" type="text" data-f="stop" value="' + esc(e.stop) + '" placeholder="정류장 이름">' +
        '</div>' +
        '<div class="stop-sub">' +
        '<input class="input stop-desc-in" type="text" data-f="desc" value="' + esc(info.desc || '') + '" placeholder="상세 위치 (예: 202동 인근 버스정류장)">' +
        '</div>' +
        '<div class="stop-tools">' +
        (info.photo ? '<img class="stop-thumb" src="' + esc(info.photo) + '" alt="">' : '') +
        '<button class="btn photo-btn" type="button" data-act="photo">사진 ' + (info.photo ? '변경' : '추가') + '</button>' +
        (info.photo ? '<button class="btn photo-btn" type="button" data-act="delphoto">사진 삭제</button>' : '') +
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

    ['am', 'pm'].forEach(function (period) {
      var rows = $('route-' + period).querySelectorAll('.stop-row');
      var arr = [];
      Array.prototype.forEach.call(rows, function (row) {
        var timeEl = row.querySelector('[data-f="time"]');
        var stopEl = row.querySelector('[data-f="stop"]');
        var descEl = row.querySelector('[data-f="desc"]');
        if (!stopEl) {
          var note = row.querySelector('.school-note');
          var t = note ? note.textContent.replace('🏫', '').trim() : '유치원 도착';
          arr.push({ stop: t, time: timeEl ? normalizeTime(timeEl.value) : '', school: true });
          return;
        }
        var name = stopEl.value.trim();
        if (!name) return;
        if (descEl) stopInfo(name).desc = descEl.value.trim();
        arr.push({ stop: name, time: timeEl ? normalizeTime(timeEl.value) : '' });
      });
      if (!state.config.routes[busId]) state.config.routes[busId] = { am: [], pm: [] };
      state.config.routes[busId][period] = arr;
    });
  }

  function saveRoutes() {
    collectRoutesFromDOM();
    var msg = $('route-msg');
    Store.saveConfig(state.pin, state.config).then(function () {
      state.remoteConfigEmpty = false;
      updateSeedBox();
      msg.hidden = false; msg.className = 'msg ok';
      msg.textContent = '저장했어요.';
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
        var maxW = 640;
        var scale = Math.min(1, maxW / img.width);
        var w = Math.round(img.width * scale);
        var h = Math.round(img.height * scale);
        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        try { cb(canvas.toDataURL('image/jpeg', 0.72)); }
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
        var idx = parseInt(rowEl.getAttribute('data-i'), 10);
        var period = rowEl.getAttribute('data-period');
        var stopInput = rowEl.querySelector('[data-f="stop"]');
        var stopName = stopInput ? stopInput.value.trim() : '';
        if (!stopName) { window.alert('정류장 이름을 먼저 입력해 주세요.'); return; }
        stopInfo(stopName).photo = dataUrl;
        // 입력 중이던 다른 칸(시각·설명)도 잃지 않도록 먼저 모은 뒤 다시 그립니다.
        collectRoutesFromDOM();
        renderRoutes();
        void idx; void period;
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
            stopInfo(nm).photo = '';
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
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-add-stop]'), function (btn) {
      btn.addEventListener('click', function () {
        addStop(btn.getAttribute('data-add-stop'));
      });
    });

    $('route-save').addEventListener('click', saveRoutes);

    $('btn-ping').addEventListener('click', pingSupabase);
    $('btn-export').addEventListener('click', exportJSON);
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
      if (!$('photo-modal').hidden) closePhoto();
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
      if (!readLS(LS.students, null)) writeLS(LS.students, state.students);
      state.config = mergeConfig(DEFAULTS, readLS(LS.config, null));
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
