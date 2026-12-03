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

  var LS = {
    config: 'kkum-bus.config.v1',
    students: 'kkum-bus.students.v1',
    pin: 'kkum-bus.pin.v1'
  };

  var state = {
    mode: CFG.demoMode ? 'demo' : 'supabase',
    config: null,
    pin: null,
    students: [],
    editingId: null,
    activeBus: 'red',
    lastStudent: null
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
    var v = norm(busId);
    return !v || v === 'individual' || v === '개별' || v === '-';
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
    return fetch(sbBase() + path, {
      method: opts.method || 'GET',
      headers: {
        'apikey': CFG.supabaseKey,
        'Authorization': 'Bearer ' + CFG.supabaseKey,
        'Content-Type': 'application/json'
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
        if (!res.ok) {
          var d = data || {};
          var err = new Error(d.message || d.hint || d.details || ('HTTP ' + res.status));
          err.status = res.status;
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

  function loadRemoteConfig() {
    return sbRequest('/rest/v1/bus_config?id=eq.main&select=routes,stops,escorts')
      .then(function (rows) {
        var row = rows && rows[0];
        state.config = mergeConfig(DEFAULTS, row || null);
      })
      .catch(function (err) {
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
      if (err && err.status === 401) {
        m = '지금은 명단 조회를 할 수 없어요. 담임선생님께 알려 주세요.';
      } else if (err && (err.status === 404 || /function|schema cache|not find/i.test(err.message || ''))) {
        m = '아직 명단 연결(Supabase SQL)이 완료되지 않았어요. 선생님께 알려 주세요.';
      }
      showFormMsg(m, 'err');
    });
  }

  /* -------------------------------------------------------------- render */
  function busBadge(bus) {
    return '<span class="bus" style="--bus:' + esc(bus.color) + '">' +
      '<span class="bus-dot"></span>' + esc(bus.name) + '</span>';
  }

  function rideCard(stu, period) {
    var busId = period === 'am' ? stu.am_bus : stu.pm_bus;
    var stopName = period === 'am' ? stu.am_stop : stu.pm_stop;
    var label = period === 'am' ? '등원' : '하원';
    var isAm = period === 'am';
    var html = '';

    html += '<article class="ride ' + period + '">';
    html += '<div class="ride-head"><span class="period">' +
      (isAm ? '☀️' : '🌙') + ' ' + label + '</span>';

    if (isIndividual(busId)) {
      html += '<span class="bus" style="--bus:#B7C2D0"><span class="bus-dot"></span>차량 미이용</span>';
      html += '</div>';
      html += '<div class="individual-box"><span class="emoji">🚶</span>개별 ' + label + '</div>';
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
      msg.textContent = '확인하지 못했어요. ' + ((err && err.message) || '');
    });
  }

  function refreshAdmin() {
    $('data-mode').textContent = state.mode === 'demo'
      ? '현재 미리보기(데모) 모드입니다. 실제 명단 연결 전이라 이 브라우저에만 저장됩니다.'
      : 'Supabase 실제 명단에 연결되어 있습니다.';
    loadStudents();
    renderBusChips();
    renderRoutes();
  }

  /* ---- 유아 명단 ---- */
  function loadStudents() {
    Store.listStudents(state.pin).then(function (list) {
      state.students = list || [];
      renderStudents();
    }).catch(function (err) {
      $('stu-list').innerHTML = '<p class="msg err">명단을 불러오지 못했어요. ' +
        esc((err && err.message) || '') + '</p>';
    });
  }

  function renderStudents() {
    var q = norm($('stu-search').value);
    var list = state.students.filter(function (s) {
      return !q || norm(s.name).indexOf(q) >= 0 || norm(s.class_name).indexOf(q) >= 0;
    });

    var html = '';
    list.forEach(function (s) {
      var am = isIndividual(s.am_bus) ? '개별' :
        (getBus(s.am_bus).name + ' · ' + (s.am_stop || '정류장 없음'));
      var pm = isIndividual(s.pm_bus) ? '개별' :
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
    if (!list.length) html = '<p class="hint">등록된 유아가 없습니다. [+ 추가]나 [CSV 일괄 등록]으로 시작하세요.</p>';

    $('stu-list').innerHTML = html;
    $('stu-count').textContent = '전체 ' + state.students.length + '명';
  }

  function busOptions(selected) {
    var html = '<option value="">개별 (차량 미이용)</option>';
    state.config.buses.forEach(function (b) {
      html += '<option value="' + esc(b.id) + '"' + (b.id === selected ? ' selected' : '') + '>' +
        esc(b.name) + '</option>';
    });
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
    $('f-am-bus').innerHTML = busOptions(stu ? stu.am_bus : '');
    $('f-pm-bus').innerHTML = busOptions(stu ? stu.pm_bus : '');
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
    if ($('f-am-bus').value && !$('f-am-stop').value) { msg.hidden = false; msg.textContent = '등원정류장을 골라 주세요. (없으면 차량·노선에서 먼저 추가)'; return; }
    if ($('f-pm-bus').value && !$('f-pm-stop').value) { msg.hidden = false; msg.textContent = '하원정류장을 골라 주세요. (없으면 차량·노선에서 먼저 추가)'; return; }

    var stu = {
      id: state.editingId || ('stu-' + Date.now() + '-' + Math.floor(Math.random() * 1000)),
      name: name,
      birth: birth,
      class_name: $('f-class').value.trim(),
      am_bus: $('f-am-bus').value,
      am_stop: $('f-am-bus').value ? $('f-am-stop').value : '',
      pm_bus: $('f-pm-bus').value,
      pm_stop: $('f-pm-bus').value ? $('f-pm-stop').value : ''
    };

    Store.saveStudent(state.pin, stu).then(function () {
      $('stu-editor').hidden = true;
      loadStudents();
    }).catch(function (err) {
      msg.hidden = false;
      msg.textContent = '저장하지 못했어요. ' + ((err && err.message) || '');
    });
  }

  /* ---- CSV ---- */
  function parseCSV(text) {
    var rows = [], row = [], cur = '', q = false, i, ch;
    text = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    for (i = 0; i < text.length; i++) {
      ch = text.charAt(i);
      if (q) {
        if (ch === '"') {
          if (text.charAt(i + 1) === '"') { cur += '"'; i++; }
          else q = false;
        } else cur += ch;
      } else {
        if (ch === '"') q = true;
        else if (ch === ',' || ch === '\t') { row.push(cur); cur = ''; }
        else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
        else cur += ch;
      }
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) {
      return r.join('').replace(/\s/g, '') !== '';
    });
  }

  function csvToStudents(text) {
    var rows = parseCSV(text);
    if (!rows.length) return { list: [], errors: ['내용이 비어 있어요.'] };

    var head = rows[0].map(function (c) { return norm(c); });
    var isHeader = head.join('').indexOf('이름') >= 0;
    var idx = { name: 0, birth: 1, cls: 2, amBus: 3, amStop: 4, pmBus: 5, pmStop: 6 };

    if (isHeader) {
      for (var i = 0; i < head.length; i++) {
        var h = head[i];
        if (h.indexOf('이름') >= 0) idx.name = i;
        else if (h.indexOf('생년') >= 0) idx.birth = i;
        else if (h.indexOf('반') >= 0) idx.cls = i;
        else if (h.indexOf('등원차') >= 0) idx.amBus = i;
        else if (h.indexOf('등원정') >= 0 || h.indexOf('등원장소') >= 0) idx.amStop = i;
        else if (h.indexOf('하원차') >= 0) idx.pmBus = i;
        else if (h.indexOf('하원정') >= 0 || h.indexOf('하원장소') >= 0) idx.pmStop = i;
      }
      rows = rows.slice(1);
    }

    var list = [], errors = [];
    rows.forEach(function (r, n) {
      var line = n + (isHeader ? 2 : 1);
      var name = (r[idx.name] || '').trim();
      var birth = digits(r[idx.birth] || '');
      if (!name && !birth) return;
      if (!name) { errors.push(line + '번째 줄: 이름이 없어요.'); return; }
      if (birth.length !== 6) { errors.push(line + '번째 줄(' + name + '): 생년월일 6자리가 아니에요.'); return; }

      var amBusRaw = (r[idx.amBus] || '').trim();
      var pmBusRaw = (r[idx.pmBus] || '').trim();
      var amBus = isIndividual(amBusRaw) ? '' : (busByName(amBusRaw) || {}).id;
      var pmBus = isIndividual(pmBusRaw) ? '' : (busByName(pmBusRaw) || {}).id;
      if (!isIndividual(amBusRaw) && !amBus) { errors.push(line + '번째 줄(' + name + '): 등원차량 "' + amBusRaw + '"을(를) 알 수 없어요.'); return; }
      if (!isIndividual(pmBusRaw) && !pmBus) { errors.push(line + '번째 줄(' + name + '): 하원차량 "' + pmBusRaw + '"을(를) 알 수 없어요.'); return; }

      list.push({
        id: 'stu-' + Date.now() + '-' + n,
        name: name,
        birth: birth,
        class_name: (r[idx.cls] || '').trim(),
        am_bus: amBus || '',
        am_stop: amBus ? (r[idx.amStop] || '').trim() : '',
        pm_bus: pmBus || '',
        pm_stop: pmBus ? (r[idx.pmStop] || '').trim() : ''
      });
    });

    return { list: list, errors: errors };
  }

  function csvTemplate() {
    var rows = [
      ['이름', '생년월일', '반', '등원차량', '등원정류장', '하원차량', '하원정류장'],
      ['김민준', '220315', '꿈도담4반', '노랑차', '글로벌파크베르디움', '노랑차', '글로벌파크베르디움'],
      ['이서연', '220714', '꿈나래3반', '초록차', '센트럴시티', '초록차', '파크에비뉴/퍼스트파크15'],
      ['박도윤', '211128', '꿈도담4반', '파랑차', '풍림아이원2·3', '개별', '']
    ];
    var csv = rows.map(function (r) {
      return r.map(function (c) {
        c = String(c);
        return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join(',');
    }).join('\r\n');
    download("\uFEFF" + csv, '통학차량_명단_양식.csv', 'text/csv;charset=utf-8');
  }

  function download(text, filename, mime) {
    var blob = new Blob([text], { type: mime || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function applyCsv() {
    var res = csvToStudents($('csv-text').value);
    var msg = $('csv-msg');
    if (!res.list.length) {
      msg.hidden = false; msg.className = 'msg err';
      msg.textContent = res.errors.length ? res.errors.slice(0, 6).join('\n') : '등록할 행이 없어요.';
      return;
    }
    Store.bulkSave(state.pin, res.list).then(function () {
      msg.hidden = false; msg.className = 'msg ok';
      msg.textContent = res.list.length + '명을 등록했어요.' +
        (res.errors.length ? ' (건너뜀 ' + res.errors.length + '건: ' + res.errors.slice(0, 3).join(' / ') + ')' : '');
      $('csv-text').value = '';
      loadStudents();
    }).catch(function (err) {
      msg.hidden = false; msg.className = 'msg err';
      msg.textContent = '등록하지 못했어요. ' + ((err && err.message) || '');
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
      msg.hidden = false; msg.className = 'msg ok';
      msg.textContent = '저장했어요.';
      renderRoutes();
    }).catch(function (err) {
      msg.hidden = false; msg.className = 'msg err';
      msg.textContent = '저장하지 못했어요. ' + ((err && err.message) || '');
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
      msg.textContent = '미리보기 모드에서는 연결하지 않습니다. js/config.js의 demoMode를 false로 바꾸면 실제 명단에 연결됩니다.';
      return;
    }
    msg.hidden = false; msg.className = 'msg';
    msg.textContent = '확인 중…';
    sbRequest('/rest/v1/bus_config?id=eq.main&select=updated_at')
      .then(function (rows) {
        msg.className = 'msg ok';
        msg.textContent = '연결됨. 설정 ' + (rows && rows[0] && rows[0].updated_at ? rows[0].updated_at : '기본값') ;
      })
      .catch(function (err) {
        msg.className = 'msg err';
        msg.textContent = '연결 실패: ' + ((err && err.message) || '알 수 없는 오류') +
          ' — Supabase에서 supabase_bus_setup.sql을 실행했는지 확인해 주세요.';
      });
  }

  function exportJSON() {
    var data = { version: CFG.appVersion, exported_at: new Date().toISOString(), config: state.config };
    if (state.students && state.students.length) data.students = state.students;
    download(JSON.stringify(data, null, 2), 'kkum-bus-backup-' + Date.now() + '.json', 'application/json');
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
    });
    $('csv-cancel').addEventListener('click', function () { $('csv-panel').hidden = true; });
    $('csv-template').addEventListener('click', csvTemplate);
    $('csv-apply').addEventListener('click', applyCsv);
    $('csv-file').addEventListener('change', function () {
      var f = this.files && this.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () { $('csv-text').value = String(reader.result); };
      reader.readAsText(f, 'UTF-8');
    });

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
