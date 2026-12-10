/**
 * 수련회 매점 주문 시스템 — 공통 업무 규칙 (서버와 시연 모드가 함께 씀)
 *
 * 이 파일은 그대로 두 곳에서 쓰입니다.
 *  1) 구글 앱스 스크립트: gas/Core.gs 로 복사되어 실제 서버 로직이 됨
 *  2) 브라우저 시연 모드: 서버 주소가 비어 있으면 assets/api.js 가 이 규칙으로 브라우저 안에서 서버를 흉내 냄
 *
 * 저장소(store)와 환경(env)만 바꿔 끼우면 같은 규칙으로 동작합니다.
 * store: getSettings, setSettings, getMenu, replaceMenu, setMenuField, adjustStock, appendOrder,
 *        listOrders, listLines, getOrder, updateOrder, cancelLines, appendStockLog,
 *        listClosings, upsertClosing, imageIndex, getImages, saveImage,
 *        listChurches, saveChurches, listDeposits, appendDeposit, updateDeposit
 * env:   now(), day(date), stamp(date), uuid()
 */

/** 앱스 스크립트 편집기에서 이 파일(Core)을 연 채로 [실행]을 누르면 맨 위 함수가 실행됩니다.
 *  이 파일의 함수는 직접 실행하는 용도가 아니므로, 안내만 남기는 함수를 맨 위에 둡니다. */
function posAbout() {
  console.log('Core 파일은 직접 실행하지 않아요. 왼쪽에서 Code 파일을 열고 함수 목록에서 setup 을 골라 실행하세요.');
}

var POS_STATUS = { pay: '결제대기', new: '접수', prep: '준비중', ready: '준비완료', picked: '수령완료', cancel: '취소' };
var POS_STATUS_CODE = { '결제대기': 'pay', '접수': 'new', '준비중': 'prep', '준비완료': 'ready', '수령완료': 'picked', '취소': 'cancel' };
var POS_CATS = ['음료', '간식', '굿즈'];
var POS_PUBLIC = { ping: 1, menu: 1, order: 1, status: 1, board: 1, images: 1 };
var POS_STAFF = { queue: 1, setStatus: 1, recall: 1, staffMenu: 1, setPaused: 1, markPaid: 1 };
var POS_ADMIN = { adminData: 1, saveMenu: 1, saveSettings: 1, report: 1, closeDay: 1, saveImage: 1, linkDeposit: 1, testDeposit: 1, saveChurches: 1 };
var POS_WRITES = { order: 1, setStatus: 1, recall: 1, saveMenu: 1, saveSettings: 1, closeDay: 1, setPaused: 1, saveImage: 1, markPaid: 1, deposit: 1, linkDeposit: 1, testDeposit: 1, saveChurches: 1, expire: 1 };
/** 매점 폰이 입금 문자를 보내는 요청: PIN 대신 '입금 연결 키'로 확인 */
var POS_KEYED = { deposit: 1 };

function posFail(msg, code) { var e = new Error(msg); e.posCode = code || 'BAD_REQUEST'; throw e; }
function posStr(v) { return v === null || v === undefined ? '' : String(v).trim(); }
function posNum(v) { var n = Number(v); return isFinite(n) ? n : 0; }
/** 재고 칸: 비어 있으면 관리 안 함(null), 숫자면 남은 수량 */
function posStock(v) { var s = posStr(v); if (s === '') return null; var n = Math.floor(Number(s)); return isFinite(n) ? n : null; }
function posBool(v) { return v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1' || v === 'Y' || v === 'O'; }
function posStatusCode(s) { return POS_STATUS_CODE[s] || (POS_STATUS[s] ? s : 'new'); }

/** 주문번호 머리글자: 음료·간식만 A, 굿즈만 B, 섞이면 C */
function posKind(cats) {
  var goods = false, shop = false;
  for (var i = 0; i < cats.length; i++) { if (cats[i] === '굿즈') goods = true; else shop = true; }
  return goods && shop ? 'C' : goods ? 'B' : 'A';
}

function posCheckPin(level, payload, settings) {
  var pin = posStr(payload.pin);
  var admin = posStr(settings.adminPin), staff = posStr(settings.staffPin);
  if (!pin) posFail('PIN 번호를 입력해 주세요.', 'PIN');
  if (level === 'admin' && pin !== admin) posFail('관리자 PIN이 맞지 않습니다.', 'PIN');
  if (level === 'staff' && pin !== admin && pin !== staff) posFail('PIN 번호가 맞지 않습니다.', 'PIN');
}

/** 진입점: action 이름과 요청 내용을 받아 결과 데이터를 돌려줌 (실패 시 예외) */
function posHandle(action, payload, store, env) {
  payload = payload || {};
  var settings = store.getSettings();
  if (POS_STAFF[action]) posCheckPin('staff', payload, settings);
  else if (POS_ADMIN[action]) posCheckPin('admin', payload, settings);
  else if (POS_KEYED[action]) { if (!posStr(settings.depositKey) || posStr(payload.key) !== posStr(settings.depositKey)) posFail('입금 연결 키가 맞지 않아요.', 'KEY'); }
  else if (action === 'expire') { /* 서버 안에서만 부름 (시간 트리거) */ }
  else if (!POS_PUBLIC[action]) posFail('알 수 없는 요청입니다: ' + action);
  // 입금 기한이 지난 결제대기 주문 정리 (쓰기 작업 때만)
  if (POS_WRITES[action] && action !== 'expire') posExpire(store, env, settings);

  switch (action) {
    case 'ping': return { ok: true, shopName: settings.shopName, time: env.stamp(env.now()) };
    case 'menu': return posMenu(store, settings);
    case 'images': return posImages(payload, store);
    case 'saveImage': return posSaveImage(payload, store, env);
    case 'order': return posOrder(payload, store, env, settings);
    case 'status': return posOrderStatus(payload, store);
    case 'board': return posBoard(store);
    case 'queue': return posQueue(store, env);
    case 'setStatus': return posSetStatus(payload, store, env);
    case 'recall': return posSetStatus({ id: payload.id, status: 'recall' }, store, env);
    case 'staffMenu': return posStaffMenu(store);
    case 'setPaused': return posSetPaused(payload, store, env);
    case 'adminData': return posAdminData(payload, store, env, settings);
    case 'saveMenu': return posSaveMenu(payload, store, env);
    case 'saveSettings': return posSaveSettings(payload, store);
    case 'report': return posReport(store, posStr(payload.day) || 'all');
    case 'closeDay': return posCloseDay(payload, store, env);
    case 'markPaid': return posMarkPaid(payload, store, env);
    case 'deposit': return posDeposit(payload, store, env, settings);
    case 'testDeposit': return posDeposit({ text: payload.text, at: payload.at, test: true }, store, env, settings);
    case 'linkDeposit': return posLinkDeposit(payload, store, env);
    case 'saveChurches': return posSaveChurches(payload, store);
    case 'expire': return posExpire(store, env, settings);
  }
}

/* ---------------- 손님용 ---------------- */

/** 메뉴 시트의 행(옵션 하나당 한 행)을 손님 화면용 품목 묶음으로 바꿈 */
function posMenu(store, settings) {
  var rows = store.getMenu(), groups = {}, order = [], imgs = store.imageIndex();
  rows.forEach(function (r) {
    if (!posBool(r.onSale) || !posStr(r.code) || !posStr(r.name)) return;
    var key = posStr(r.cat) + '|' + posStr(r.name); // 앞뒤 빈칸은 무시하고 묶음
    if (!groups[key]) {
      groups[key] = { key: key, cat: r.cat, name: r.name, desc: posStr(r.desc), optName: posStr(r.optName), sort: posNum(r.sort), img: imgs[key] || '', options: [] };
      order.push(key);
    }
    var g = groups[key];
    if (!g.desc && r.desc) g.desc = posStr(r.desc);
    g.options.push({ code: posStr(r.code), value: posStr(r.optValue), price: posNum(r.price), stock: posStock(r.stock), paused: posBool(r.paused) });
  });
  var items = order.map(function (k) { return groups[k]; });
  items.sort(function (a, b) { return POS_CATS.indexOf(a.cat) - POS_CATS.indexOf(b.cat) || a.sort - b.sort; });
  return { shopName: settings.shopName, open: settings.open !== '마감', items: items, churches: store.listChurches(), pay: posPayInfo(settings) };
}

/** 손님 화면에 보여 줄 결제 안내 */
function posPayInfo(s) {
  return { mode: posPayOn(s) ? 'bank' : 'none', bankName: posStr(s.bankName), account: posStr(s.bankAccount), holder: posStr(s.bankHolder),
    matchMin: posNum(s.payMatchMin) || 20, expireMin: posNum(s.payExpireMin) || 30, cash: s.cashAllowed !== '아니오' };
}
function posPayOn(s) { return s.payMode !== '바로 접수'; }

function posOrder(p, store, env, settings) {
  if (settings.open === '마감') posFail('지금은 주문을 받지 않는 시간이에요.', 'CLOSED');
  var name = posStr(p.name), memo = posStr(p.memo), church = posStr(p.church), holder = posStr(p.holder);
  if (!name) posFail('이름을 적어 주세요.');
  if (name.length > 10) posFail('이름은 10자 이내로 적어 주세요.');
  var churches = store.listChurches();
  if (churches.length && churches.indexOf(church) < 0) posFail('교회를 목록에서 골라 주세요.');
  if (holder.length > 15) posFail('예금주 이름은 15자 이내로 적어 주세요.');
  var payOn = posPayOn(settings);
  var method = !payOn ? '' : (p.payMethod === '현금' && settings.cashAllowed !== '아니오') ? '현금' : '계좌';
  if (memo.length > 60) posFail('요청 사항은 60자 이내로 적어 주세요.');
  var req = p.items;
  if (!req || !req.length) posFail('담은 품목이 없어요.');
  if (req.length > 20) posFail('한 번에 주문할 수 있는 품목 수를 넘었어요.');

  // 같은 품목을 여러 줄로 보내도 합쳐서 확인 (D1 과 D01 은 같은 코드로 봄)
  var want = {}, codes = [];
  req.forEach(function (it) {
    var code = posCodeKey(it.code), qty = Math.floor(posNum(it.qty));
    if (!code || qty < 1 || qty > 20) posFail('수량이 올바르지 않아요.');
    if (!want[code]) { want[code] = 0; codes.push(code); }
    want[code] += qty;
  });

  // 가격과 재고는 반드시 시트 값으로 다시 계산 (손님 화면이 보낸 금액은 믿지 않음)
  var menu = store.getMenu(), byCode = {};
  menu.forEach(function (r) { byCode[posCodeKey(r.code)] = r; });
  var lines = [], total = 0, short = [];
  codes.forEach(function (code) {
    var r = byCode[code];
    if (!r || !posBool(r.onSale)) posFail('판매하지 않는 품목이 들어 있어요. 메뉴를 새로 불러올게요.', 'MENU_CHANGED');
    var st = posStock(r.stock);
    var label = r.name + (posStr(r.optValue) ? ' ' + posStr(r.optValue) : '');
    if (posBool(r.paused)) { short.push(label + '(일시 품절)'); return; }
    if (st !== null && st < want[code]) short.push(label + (st > 0 ? '(' + st + '개 남음)' : '(품절)'));
    var price = posNum(r.price);
    lines.push({ code: posStr(r.code), cat: r.cat, name: r.name, opt: posStr(r.optValue), price: price, qty: want[code], amount: price * want[code] });
    total += price * want[code];
  });
  if (short.length) posFail('지금 주문할 수 없는 품목이 있어요: ' + short.join(', '), 'STOCK');

  var now = env.now(), today = env.day(now), stamp = env.stamp(now);
  // 번호 매기기: '매일 초기화'면 날짜가 바뀌면 1부터
  var last = posNum(settings.lastNo);
  if (settings.numbering !== '계속 이어서' && posStr(settings.lastNoDate) !== today) last = 0;
  var kind = posKind(lines.map(function (l) { return l.cat; }));
  var no = kind + (last + 1);
  store.setSettings({ lastNo: last + 1, lastNoDate: today });

  var id = env.uuid();
  var order = { id: id, no: no, day: today, at: stamp, name: name, memo: memo, total: total, status: payOn ? POS_STATUS.pay : POS_STATUS.new,
    prepAt: '', readyAt: '', doneAt: '', paid: payOn ? '' : '결제 생략', kind: kind,
    church: church, payer: name + church, holder: holder, payMethod: method, paidAt: payOn ? '' : stamp };
  var logs = [];
  lines.forEach(function (l) {
    l.orderId = id; l.no = no; l.day = today; l.canceled = '';
    var after = store.adjustStock(l.code, -l.qty);
    if (after !== null) logs.push({ at: stamp, code: l.code, name: l.name + (l.opt ? ' ' + l.opt : ''), delta: -l.qty, after: after, reason: '주문', no: no });
  });
  store.appendOrder(order, lines);
  if (logs.length) store.appendStockLog(logs);
  return { id: id, no: no, total: total, status: posStatusCode(order.status), at: stamp, church: church, payer: order.payer, holder: holder, payMethod: method,
    items: lines.map(function (l) { return { name: l.name, opt: l.opt, qty: l.qty, price: l.price, cat: l.cat }; }) };
}

function posOrderStatus(p, store) {
  var o = store.getOrder(posStr(p.id));
  if (!o) posFail('주문을 찾을 수 없어요.', 'NOT_FOUND');
  return { id: o.id, no: o.no, status: posStatusCode(o.status), paid: posStr(o.paid) };
}

function posActive(o) { var s = posStatusCode(o.status); return s === 'pay' || s === 'new' || s === 'prep' || s === 'ready'; }

/** 안내판: 준비 중(접수+준비중)과 준비 완료 번호만 — 개인정보 없음 */
function posBoard(store) {
  var prep = [], ready = [];
  store.listOrders().forEach(function (o) {
    var s = posStatusCode(o.status);
    if (s === 'new' || s === 'prep') prep.push({ no: o.no, at: o.at });
    else if (s === 'ready') ready.push({ no: o.no, readyAt: o.readyAt });
  });
  prep.sort(function (a, b) { return a.at < b.at ? -1 : 1; });
  ready.sort(function (a, b) { return a.readyAt < b.readyAt ? 1 : -1; });
  return { prep: prep.map(function (x) { return x.no; }), ready: ready };
}

/* ---------------- 매대용 ---------------- */

function posShape(o, linesBy) {
  return { id: o.id, no: o.no, name: o.name, memo: o.memo, at: o.at, day: o.day, total: posNum(o.total),
    status: posStatusCode(o.status), prepAt: o.prepAt, readyAt: o.readyAt, doneAt: o.doneAt, paid: posStr(o.paid), kind: o.kind,
    church: posStr(o.church), payer: posStr(o.payer), holder: posStr(o.holder), payMethod: posStr(o.payMethod), paidAt: posStr(o.paidAt),
    items: (linesBy[o.id] || []).map(function (l) { return { code: l.code, cat: l.cat, name: l.name, opt: l.opt, qty: posNum(l.qty), price: posNum(l.price) }; }) };
}
function posLinesBy(lines) { var m = {}; lines.forEach(function (l) { (m[l.orderId] = m[l.orderId] || []).push(l); }); return m; }

function posQueue(store, env) {
  var today = env.day(env.now());
  var orders = store.listOrders().filter(function (o) {
    return posActive(o) || o.day === today; // 진행 중인 주문 + 오늘 처리한 주문(처리 내역 탭)
  });
  var ids = {}; orders.forEach(function (o) { ids[o.id] = 1; });
  var linesBy = posLinesBy(store.listLines().filter(function (l) { return ids[l.orderId]; }));
  var done = orders.filter(function (o) { return !posActive(o); })
    .sort(function (a, b) { return a.doneAt < b.doneAt ? 1 : -1; }).slice(0, 80);
  var active = orders.filter(posActive);
  return { orders: active.concat(done).map(function (o) { return posShape(o, linesBy); }), time: env.stamp(env.now()) };
}

/** 상태 바꾸기: prep(만들기 시작) · ready(제조 완료) · picked(수령) · cancel(취소) · back(제조 대기로 되돌리기) · recall(다시 호출) */
function posSetStatus(p, store, env) {
  var o = store.getOrder(posStr(p.id));
  if (!o) posFail('주문을 찾을 수 없어요.', 'NOT_FOUND');
  var cur = posStatusCode(o.status), to = posStr(p.status), stamp = env.stamp(env.now()), patch = null;
  if (to === 'prep') {
    if (cur === 'new') patch = { status: POS_STATUS.prep, prepAt: stamp };
    else if (cur === 'prep') patch = {};
  } else if (to === 'ready') {
    if (cur === 'new' || cur === 'prep') patch = { status: POS_STATUS.ready, readyAt: stamp, prepAt: o.prepAt || stamp };
    else if (cur === 'ready') patch = {};
  } else if (to === 'picked') {
    if (cur === 'ready') patch = { status: POS_STATUS.picked, doneAt: stamp };
    else if (cur === 'picked') patch = {};
  } else if (to === 'back') {
    if (cur === 'ready') patch = { status: POS_STATUS.prep, readyAt: '' };
  } else if (to === 'recall') {
    if (cur === 'ready') patch = { readyAt: stamp }; // 시각이 바뀌면 안내판이 다시 부름
  } else if (to === 'cancel') {
    if (cur === 'cancel') patch = {};
    else if (cur === 'picked') posFail('이미 수령한 주문은 취소할 수 없어요.');
    else {
      patch = { status: POS_STATUS.cancel, doneAt: stamp };
      // 재고 되돌리기
      var lines = store.listLines().filter(function (l) { return l.orderId === o.id; }), logs = [];
      lines.forEach(function (l) {
        var after = store.adjustStock(posStr(l.code), posNum(l.qty));
        if (after !== null) logs.push({ at: stamp, code: l.code, name: l.name + (l.opt ? ' ' + l.opt : ''), delta: posNum(l.qty), after: after, reason: posStr(p.reason) || '주문 취소', no: o.no });
      });
      store.cancelLines(o.id);
      if (logs.length) store.appendStockLog(logs);
    }
  } else posFail('알 수 없는 상태입니다: ' + to);
  if (patch === null) posFail('지금 상태(' + POS_STATUS[cur] + ')에서는 할 수 없는 작업이에요.', 'STATE');
  if (Object.keys(patch).length) store.updateOrder(o.id, patch);
  var n = store.getOrder(o.id);
  return { id: n.id, no: n.no, status: posStatusCode(n.status), readyAt: n.readyAt };
}

/* ---------------- 제품 대표 이미지 ---------------- */
/* 이미지는 '분류|품목명' 하나당 한 장. 시트 '이미지' 탭에 작게 줄인 사진(data URL) 또는 외부 이미지 주소로 저장.
   메뉴 응답에는 버전(저장 시각)만 실어 보내고, 화면은 바뀐 것만 따로 받아 기기에 보관함 */
var POS_IMG_MAX = 48000; // 글자 수. 구글 시트 한 칸 한도(5만 자)를 넘지 않도록 화면에서 줄여 보냄

function posImages(p, store) {
  var keys = p.keys && p.keys.length ? p.keys.slice(0, 60) : null;
  return { images: store.getImages(keys) };
}

function posSaveImage(p, store, env) {
  var key = posStr(p.key), data = posStr(p.data);
  if (!key || key.indexOf('|') < 0) posFail('어느 품목의 사진인지 알 수 없어요.');
  if (data) {
    var isData = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(data);
    var isUrl = /^https:\/\/[^\s"'<>]+$/.test(data);
    if (!isData && !isUrl) posFail('사진 형식이 올바르지 않아요. JPG·PNG 사진을 올려 주세요.');
    if (data.length > POS_IMG_MAX) posFail('사진이 너무 커요. 다시 올려 주세요.');
  }
  var at = env.stamp(env.now());
  store.saveImage(key, data, at);
  return { key: key, img: data ? at : '' };
}

/* ---------------- 임시 품절 (매대·관리자) ---------------- */

/** 매대 품절 관리 패널용: 판매 중인 품목 전부, 옵션별 재고·임시 품절 여부 */
function posStaffMenu(store) {
  var groups = {}, order = [];
  store.getMenu().forEach(function (r) {
    if (!posBool(r.onSale) || !posStr(r.code) || !posStr(r.name)) return;
    var key = posStr(r.cat) + '|' + posStr(r.name); // 앞뒤 빈칸은 무시하고 묶음
    if (!groups[key]) { groups[key] = { key: key, cat: r.cat, name: r.name, sort: posNum(r.sort), options: [] }; order.push(key); }
    groups[key].options.push({ code: posStr(r.code), value: posStr(r.optValue), stock: posStock(r.stock), paused: posBool(r.paused) });
  });
  var items = order.map(function (k) { return groups[k]; });
  items.sort(function (a, b) { return POS_CATS.indexOf(a.cat) - POS_CATS.indexOf(b.cat) || a.sort - b.sort; });
  return { items: items };
}

/** 품목 코드: 분류 머리글자 + 두 자리 번호 (D01, S02 …). 두 자리로 맞춰야 시트에서 글자순 정렬해도 D01, D02 … D10 순서가 됨 */
function posPadCode(prefix, n) { return prefix + (n < 10 ? '0' + n : String(n)); }
/** 코드 비교용: D1 · D01 · d1 을 모두 'D1' 로 */
function posCodeKey(c) { var m = /^([A-Za-z])0*(\d+)$/.exec(posStr(c)); return m ? m[1].toUpperCase() + (+m[2]) : posStr(c); }

/** 임시 품절 켜기/끄기. 남은 재고 숫자는 건드리지 않음. codes 로 여러 옵션을 한 번에 */
function posSetPaused(p, store, env) {
  var codes = p.codes || (p.code ? [p.code] : []);
  if (!codes.length) posFail('바꿀 품목을 골라 주세요.');
  var on = p.paused === true || p.paused === 'true';
  var byCode = {}; store.getMenu().forEach(function (r) { byCode[posCodeKey(r.code)] = r; });
  var stamp = env.stamp(env.now()), logs = [], done = [];
  codes.forEach(function (c) {
    var r = byCode[posCodeKey(c)];
    if (!r) posFail('품목을 찾을 수 없어요: ' + c, 'NOT_FOUND');
    if (posBool(r.paused) === on) return;
    c = posStr(r.code);
    store.setMenuField(c, { paused: on });
    done.push(c);
    var st = posStock(r.stock);
    logs.push({ at: stamp, code: posStr(c), name: r.name + (posStr(r.optValue) ? ' ' + posStr(r.optValue) : ''), delta: 0, after: st === null ? '관리 안 함' : st, reason: on ? '일시 품절' : '판매 재개', no: '' });
  });
  if (logs.length) store.appendStockLog(logs);
  return { codes: done, paused: on };
}

/* ---------------- 결제 (입금 확인) ---------------- */
/*
 * 흐름: 주문 → '결제대기' → (입금 문자 자동 확인 / 매대 '결제 확인' / 현금) → '접수'(매대 제조 목록) …
 * 자동 확인 규칙
 *  1) 문자에서 입금 금액을 찾음
 *  2) 최근 N분(설정 '자동 확인 시간', 기본 15분) 안에 들어온 계좌이체 결제대기 주문 중
 *  3) 문자 속 이름이 주문 때 적은 '이름+교회' 또는 '예금주'와 맞고 (띄어쓰기·별표 무시, 문자에서 뒤가 잘려도 앞부분이 맞으면 인정)
 *  4) 금액이 같은 주문 → 가장 오래된 주문부터. 없으면 같은 사람의 여러 주문 합계가 같은지 확인
 *  5) 그래도 못 찾거나 후보가 둘 이상이면 '확인 필요'로 남겨 관리자·매대가 직접 연결
 */
var POS_SMS_STOP = ['입금', '출금', '잔액', '원', '이체', '송금', '알림', '은행', 'web발신', '농협', '국민', 'kb', '신한', '우리', '하나', '기업', 'ibk', '카카오뱅크', '토스뱅크', '케이뱅크', '새마을', '우체국', '수협', '부산', '대구', '경남', '광주', '전북', '제주', 'sc제일', '씨티'];

function posNorm(s) { return posStr(s).toLowerCase().replace(/[\s*·.\-_()\[\]<>:/,]/g, ''); }
function posMakeKey() { var c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', k = ''; for (var i = 0; i < 12; i++) k += c.charAt(Math.floor(Math.random() * c.length)); return k; }

/** 문자에서 입금 금액 찾기. 못 찾으면 0 */
function posParseAmount(text) {
  var t = posStr(text).replace(/\r/g, '');
  if (/출금/.test(t) && !/입금/.test(t)) return 0;
  var pats = [/입금\s*[:：]?\s*([0-9][0-9,]*)\s*원?/, /([0-9][0-9,]*)\s*원\s*(?:을|이|가)?\s*(?:\S{0,4}\s*)?입금/, /입금[^\n0-9]{0,6}\n\s*([0-9][0-9,]*)/, /입금[^\n]{0,30}?([0-9][0-9,]{2,})\s*원/];
  for (var i = 0; i < pats.length; i++) {
    var m = pats[i].exec(t);
    if (m) { var n = Number(m[1].replace(/,/g, '')); if (n > 0) return n; }
  }
  return 0;
}

/** key(이름+교회 등)의 앞에서부터 몇 글자가 문자 속에 그대로 들어 있는지 */
function posPrefixIn(key, textN) {
  key = posNorm(key); if (!key) return 0;
  for (var k = key.length; k >= 2; k--) if (textN.indexOf(key.slice(0, k)) >= 0) return k;
  return 0;
}

/* ---------- 가려진(마스킹) 이름 맞추기 ----------
   은행마다 입금자명을 백*옥, 백순*, *순옥, 백**, 김민준서부*, 김*서부제일 처럼 가리거나 자름.
   가림 기호: * ＊ ○ ● ◯ □ ■ ? (한 글자를 가린 것으로 보고, 맞지 않으면 여러 글자를 가린 것으로도 봄) */
var POS_MASK = /[*＊○●◯□■?？]/;
/** 문자에서 이름 후보 덩어리 뽑기: 공백·기호로 나누고, 숫자가 섞인 것(계좌번호 등)은 뺌. 가림 기호는 '?' 로 통일 */
function posMaskTokens(text) {
  return posStr(text).replace(/[*＊○●◯□■?？]/g, '?').split(/[\s,.:;()\[\]<>/|~`'"!@#$%^&+=\-_·]+/)
    .filter(function (t) { return t && t.indexOf('?') >= 0 && !/[0-9]/.test(t) && /[가-힣A-Za-z]/.test(t); })
    .map(function (t) { return t.toLowerCase(); });
}
/** 가려진 덩어리(tok)가 key(이름+교회 또는 예금주)의 앞부분과 맞는지. coverMin: 적어도 이만큼(사람 이름 길이)은 덮어야 함.
    맞으면 점수(드러난 글자 수, 한 글자=한 기호로 맞으면 +0.5), 아니면 0 */
function posMaskMatch(tok, key, coverMin) {
  if (!tok || !key) return 0;
  // 뒤에 '님', '님이' 처럼 덧붙은 글자가 있을 수 있어 뒤에서부터 한 글자씩 떼어 보며 맞춰 봄 (사람 이름 길이 밑으로는 떼지 않음)
  for (var L = tok.length; L >= Math.min(tok.length, coverMin); L--) {
    var sc = posMaskMatch1(tok.slice(0, L), key, coverMin);
    if (sc) return sc;
  }
  return 0;
}
function posMaskMatch1(tok, key, coverMin) {
  var best = 0;
  // ① 기호 하나 = 한 글자 (자리 그대로 비교, 덩어리가 더 길면 뒤는 '님' 같은 덧붙은 글자로 봄)
  var n = Math.min(tok.length, key.length), real = 0, okA = n >= coverMin;
  for (var i = 0; okA && i < n; i++) { if (tok[i] === '?') continue; if (tok[i] !== key[i]) okA = false; else real++; }
  if (okA && posMaskEnough(tok.slice(0, n), real, coverMin)) best = real + 0.5;
  // ② 기호 하나가 여러 글자를 가린 경우 (예: 김*서부제일 = 김민준서부제일). 덩어리 전체가 key 앞부분과 맞아야 함
  var parts = tok.replace(/\?+/g, '?').split('?'), pat = '^';
  for (var j = 0; j < parts.length; j++) { pat += parts[j].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); if (j < parts.length - 1) pat += '.{1,6}?'; }
  try {
    var m = new RegExp(pat).exec(key);
    if (m) {
      var realB = parts.join('').length, span = m[0].length + (/\?$/.test(tok) ? 1 : 0);
      if (Math.min(span, key.length) >= coverMin && posMaskEnough(tok, realB, coverMin)) best = Math.max(best, realB);
    }
  } catch (e) {}
  return best;
}
/** 드러난 글자가 너무 적으면 인정하지 않음: 2글자 이상, 또는 첫 글자(성)가 드러나 있으면 1글자도 인정 */
function posMaskEnough(tok, real, coverMin) {
  if (real >= 2) return true;
  return real >= 1 && tok[0] !== '?' && coverMin <= 3;
}

/** 주문 하나가 문자와 얼마나 맞는지 점수 (0이면 이름이 안 맞음) */
function posNameScore(o, textN, toks) {
  var nameN = posNorm(o.name), best = 0;
  var payerN = posNorm(o.payer || (o.name + (o.church || '')));
  var k1 = posPrefixIn(payerN, textN);
  if (k1 >= Math.max(2, nameN.length)) best = k1;                       // 이름은 다 맞아야 하고, 교회 글자가 더 맞을수록 높은 점수
  var hN = posNorm(o.holder);
  if (hN) { var k2 = posPrefixIn(hN, textN); if (k2 >= Math.min(hN.length, Math.max(2, hN.length - 1))) best = Math.max(best, k2); }
  // 가려진 이름 (백*옥, 김*준서부 …)
  (toks || []).forEach(function (t) {
    best = Math.max(best, posMaskMatch(t, payerN, Math.max(2, nameN.length)));
    if (hN) best = Math.max(best, posMaskMatch(t, hN, Math.max(2, hN.length)));
  });
  return best;
}

function posPendingOrders(store) {
  return store.listOrders().filter(function (o) { return posStatusCode(o.status) === 'pay'; })
    .sort(function (a, b) { return a.at < b.at ? -1 : 1; });
}

/** 입금 문자 처리 (매점 폰 → 서버). 관리자 '문자 시험'도 같은 길로 처리 */
function posDeposit(p, store, env, settings) {
  var text = posStr(p.text);
  if (!text) posFail('문자 내용이 비어 있어요.');
  if (text.length > 1000) text = text.slice(0, 1000);
  var now = env.now(), stamp = env.stamp(now), amount = posParseAmount(text);
  var dep = { id: env.uuid(), at: stamp, text: text, amount: amount || '', status: '확인필요', orders: '', by: p.test ? '시험' : '자동', memo: '' };
  var res = { id: dep.id, amount: amount, status: '확인필요', orders: [], reason: '' };
  if (!amount) { dep.memo = '금액을 찾지 못함'; res.reason = dep.memo; store.appendDeposit(dep); return res; }

  var textN = posNorm(text), toks = posMaskTokens(text), win = (posNum(settings.payMatchMin) || 20) * 60000, nowMs = now.getTime();
  var cands = posPendingOrders(store).filter(function (o) {
    if (posStr(o.payMethod) === '현금') return false;
    var t = posParseStamp(o.at); return t && t <= nowMs + 120000 && nowMs - t <= win;
  }).map(function (o) { return { o: o, score: posNameScore(o, textN, toks) }; }).filter(function (c) { return c.score > 0; });

  var picked = null;
  // ① 금액이 같은 주문 하나
  var same = cands.filter(function (c) { return posNum(c.o.total) === amount; });
  if (same.length) {
    var top = Math.max.apply(null, same.map(function (c) { return c.score; }));
    var best = same.filter(function (c) { return c.score === top; });
    var people = {}; best.forEach(function (c) { people[posNorm(c.o.payer) + '/' + posNorm(c.o.holder)] = 1; });
    if (Object.keys(people).length === 1) picked = [best[0].o];      // 같은 사람이면 가장 오래된 주문
    else dep.memo = '이름·금액이 같은 주문이 여러 건: ' + best.map(function (c) { return c.o.no; }).join(', ');
  }
  // ② 같은 사람의 여러 주문 합계
  if (!picked && !dep.memo) {
    var groups = {};
    // 같은 이름+교회면 예금주 입력 여부와 상관없이 한 사람. 예금주가 같으면(예: 부모가 형제 주문을 한 번에 입금) 그것도 한 묶음
    cands.forEach(function (c) {
      var g = 'p:' + posNorm(c.o.payer || (c.o.name + (c.o.church || ''))); (groups[g] = groups[g] || []).push(c.o);
      var h = posNorm(c.o.holder); if (h) (groups['h:' + h] = groups['h:' + h] || []).push(c.o);
    });
    var hits = [];
    Object.keys(groups).forEach(function (g) {
      var list = groups[g].slice(0, 10), n = list.length;
      for (var mask = 1; mask < (1 << n); mask++) {
        var sum = 0, sel = [];
        for (var i = 0; i < n; i++) if (mask & (1 << i)) { sum += posNum(list[i].total); sel.push(list[i]); }
        if (sum === amount && sel.length > 1) { hits.push(sel); break; }
      }
    });
    var seen = {}; hits = hits.filter(function (sel) { var k = sel.map(function (o) { return o.id; }).sort().join(','); if (seen[k]) return false; seen[k] = 1; return true; });
    if (hits.length === 1) picked = hits[0];
    else if (hits.length > 1) dep.memo = '합계가 맞는 사람이 여러 명';
  }
  if (!picked) {
    if (!dep.memo) dep.memo = cands.length ? '이름은 맞지만 금액이 다름' : '맞는 이름의 결제대기 주문 없음';
    res.reason = dep.memo; store.appendDeposit(dep); return res;
  }
  picked.forEach(function (o) { store.updateOrder(o.id, { status: POS_STATUS.new, paid: '계좌 자동', paidAt: stamp }); });
  dep.status = '자동확인'; dep.orders = picked.map(function (o) { return o.no; }).join(', ');
  store.appendDeposit(dep);
  res.status = dep.status; res.orders = picked.map(function (o) { return { id: o.id, no: o.no, status: 'new' }; });
  return res;
}

/** 매대·관리자가 직접 결제 확인 (현금, 이름을 잘못 적은 입금 등) */
function posMarkPaid(p, store, env) {
  var o = store.getOrder(posStr(p.id));
  if (!o) posFail('주문을 찾을 수 없어요.', 'NOT_FOUND');
  var cur = posStatusCode(o.status);
  if (cur !== 'pay') posFail(cur === 'cancel' ? '이미 취소된 주문이에요. 다시 주문해 주세요.' : '이미 결제가 확인된 주문이에요.', 'STATE');
  var method = p.method === '현금' ? '현금' : '계좌 확인';
  var stamp = env.stamp(env.now());
  store.updateOrder(o.id, { status: POS_STATUS.new, paid: method, paidAt: stamp });
  return { id: o.id, no: o.no, status: 'new', paid: method };
}

/** 관리자: '확인 필요' 입금을 주문에 연결하거나 무시 */
function posLinkDeposit(p, store, env) {
  var dep = store.listDeposits().filter(function (d) { return d.id === posStr(p.depositId); })[0];
  if (!dep) posFail('입금 기록을 찾을 수 없어요.', 'NOT_FOUND');
  if (p.ignore) { store.updateDeposit(dep.id, { status: '무시', memo: posStr(p.memo) || '관리자가 무시함' }); return { ok: true }; }
  var ids = p.orderIds || [];
  if (!ids.length) posFail('연결할 주문을 골라 주세요.');
  var stamp = env.stamp(env.now()), nos = [];
  ids.forEach(function (id) {
    var o = store.getOrder(posStr(id));
    if (!o) posFail('주문을 찾을 수 없어요.', 'NOT_FOUND');
    if (posStatusCode(o.status) === 'pay') store.updateOrder(o.id, { status: POS_STATUS.new, paid: '계좌 확인', paidAt: stamp });
    else if (posStatusCode(o.status) === 'cancel') posFail(o.no + '는 이미 취소된 주문이에요.');
    nos.push(o.no);
  });
  store.updateDeposit(dep.id, { status: '연결됨', orders: nos.join(', '), memo: '관리자 연결' });
  return { ok: true, orders: nos };
}

/** 입금 기한이 지난 결제대기 주문을 취소하고 재고를 되돌림 */
function posExpire(store, env, settings) {
  if (!posPayOn(settings)) return { canceled: 0 };
  var limit = (posNum(settings.payExpireMin) || 30) * 60000, nowMs = env.now().getTime(), n = 0;
  posPendingOrders(store).forEach(function (o) {
    var t = posParseStamp(o.at);
    if (t && nowMs - t > limit) { posSetStatus({ id: o.id, status: 'cancel', reason: '입금 기한 지남' }, store, env); n++; }
  });
  return { canceled: n };
}

/** 'yyyy-MM-dd HH:mm:ss' (한국 시간) → 밀리초. 서버·브라우저 어디서나 같은 값이 나오도록 직접 계산 */
function posParseStamp(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):?(\d{2})?/.exec(posStr(s));
  if (!m) return 0;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5], +(m[6] || 0));
}

/* ---------------- 참가 교회 목록 ---------------- */
function posSaveChurches(p, store) {
  var seen = {}, list = [];
  (p.churches || []).forEach(function (c) { c = posStr(c); if (c && !seen[c] && c.length <= 30) { seen[c] = 1; list.push(c); } });
  store.saveChurches(list);
  return { saved: list.length };
}
var POS_SAMPLE_CHURCHES = ['새빛교회', '비전교회', '사랑의교회', '은혜교회', '서부제일교회'];

/* ---------------- 관리자용 ---------------- */

function posAdminData(p, store, env, settings) {
  var day = posStr(p.day) || env.day(env.now());
  var all = store.listOrders();
  var days = {}; all.forEach(function (o) { days[o.day] = 1; });
  days[env.day(env.now())] = 1;
  var orders = day === 'all' ? all : all.filter(function (o) { return o.day === day; });
  var ids = {}; orders.forEach(function (o) { ids[o.id] = 1; });
  var linesBy = posLinesBy(store.listLines().filter(function (l) { return ids[l.orderId]; }));
  orders.sort(function (a, b) { return a.at < b.at ? 1 : -1; });
  return {
    day: day, days: Object.keys(days).sort().reverse(),
    settings: { shopName: settings.shopName, open: settings.open, numbering: settings.numbering, staffPin: posStr(settings.staffPin), adminPin: posStr(settings.adminPin), lastNo: posNum(settings.lastNo),
      payMode: posPayOn(settings) ? '입금 확인 후 접수' : '바로 접수', cashAllowed: settings.cashAllowed === '아니오' ? '아니오' : '예',
      bankName: posStr(settings.bankName), bankAccount: posStr(settings.bankAccount), bankHolder: posStr(settings.bankHolder),
      payMatchMin: posNum(settings.payMatchMin) || 20, payExpireMin: posNum(settings.payExpireMin) || 30, depositKey: posStr(settings.depositKey) },
    churches: store.listChurches(),
    deposits: store.listDeposits().slice().sort(function (a, b) { return a.at < b.at ? 1 : -1; }).slice(0, 150),
    pending: posPendingOrders(store).map(function (o) { return { id: o.id, no: o.no, name: o.name, church: posStr(o.church), payer: posStr(o.payer), holder: posStr(o.holder), total: posNum(o.total), at: o.at, payMethod: posStr(o.payMethod) }; }),
    images: store.imageIndex(),
    menu: store.getMenu().map(function (r) {
      return { code: posStr(r.code), cat: r.cat, name: r.name, optName: posStr(r.optName), optValue: posStr(r.optValue), price: posNum(r.price), stock: posStock(r.stock), onSale: posBool(r.onSale), paused: posBool(r.paused), desc: posStr(r.desc), sort: posNum(r.sort) };
    }),
    orders: orders.map(function (o) { return posShape(o, linesBy); }),
    report: posReport(store, day),
    closings: store.listClosings(),
    sheetUrl: store.sheetUrl ? store.sheetUrl() : ''
  };
}

function posSaveMenu(p, store, env) {
  var rows = p.rows;
  if (!rows || !rows.length) posFail('저장할 메뉴가 없어요.');
  var old = {}; store.getMenu().forEach(function (r) { old[posStr(r.code)] = r; });
  var used = {}, out = [], logs = [], stamp = env.stamp(env.now());
  // 새 행 코드: 분류 머리글자 + 번호 (D=음료, S=간식, G=굿즈)
  var pre = { '음료': 'D', '간식': 'S', '굿즈': 'G' }, maxN = 0;
  rows.concat(store.getMenu()).forEach(function (r) { var m = /^[A-Z](\d+)$/.exec(posStr(r.code)); if (m) maxN = Math.max(maxN, +m[1]); });
  rows.forEach(function (r, i) {
    var name = posStr(r.name), cat = posStr(r.cat);
    if (!name) posFail((i + 1) + '번째 줄: 품목명을 적어 주세요.');
    if (POS_CATS.indexOf(cat) < 0) posFail((i + 1) + '번째 줄: 분류는 음료·간식·굿즈 중 하나여야 해요.');
    var price = Math.round(posNum(r.price));
    if (price < 0) posFail((i + 1) + '번째 줄: 가격이 올바르지 않아요.');
    var code = posStr(r.code);
    if (!code) code = posPadCode(pre[cat], ++maxN);
    if (used[code]) posFail('코드가 겹쳐요: ' + code);
    used[code] = 1;
    var stock = posStock(r.stock);
    var prev = old[code] ? posStock(old[code].stock) : null;
    if (stock !== prev && (stock !== null || prev !== null)) {
      logs.push({ at: stamp, code: code, name: name + (posStr(r.optValue) ? ' ' + posStr(r.optValue) : ''), delta: (stock || 0) - (prev || 0), after: stock === null ? '관리 안 함' : stock, reason: '관리자 수정', no: '' });
    }
    out.push({ code: code, cat: cat, name: name, optName: posStr(r.optName), optValue: posStr(r.optValue), price: price, stock: stock === null ? '' : stock, onSale: r.onSale !== false && posBool(r.onSale === undefined ? true : r.onSale), paused: posBool(r.paused), desc: posStr(r.desc), sort: posNum(r.sort) || (i + 1) });
  });
  store.replaceMenu(out);
  if (logs.length) store.appendStockLog(logs);
  return { saved: out.length };
}

function posSaveSettings(p, store) {
  var patch = {};
  if (p.shopName !== undefined) { var n = posStr(p.shopName); if (!n) posFail('매점 이름을 적어 주세요.'); patch.shopName = n; }
  if (p.open !== undefined) patch.open = p.open === '마감' ? '마감' : '영업중';
  if (p.numbering !== undefined) patch.numbering = p.numbering === '계속 이어서' ? '계속 이어서' : '매일 초기화';
  ['staffPin', 'adminPin'].forEach(function (k) {
    if (p[k] === undefined) return;
    var v = posStr(p[k]);
    if (!/^\d{4,8}$/.test(v)) posFail('PIN은 숫자 4~8자리로 정해 주세요.');
    patch[k] = v;
  });
  if (patch.staffPin && patch.adminPin && patch.staffPin === patch.adminPin) posFail('직원 PIN과 관리자 PIN은 서로 달라야 해요.');
  if (p.resetNumber) { patch.lastNo = 0; patch.lastNoDate = ''; }
  if (p.payMode !== undefined) patch.payMode = p.payMode === '바로 접수' ? '바로 접수' : '입금 확인 후 접수';
  if (p.cashAllowed !== undefined) patch.cashAllowed = p.cashAllowed === '아니오' ? '아니오' : '예';
  ['bankName', 'bankAccount', 'bankHolder'].forEach(function (k) { if (p[k] !== undefined) patch[k] = posStr(p[k]).slice(0, 40); });
  ['payMatchMin', 'payExpireMin'].forEach(function (k) {
    if (p[k] === undefined) return;
    var n = Math.round(posNum(p[k])); if (n < 5 || n > 180) posFail('시간은 5~180분 사이로 정해 주세요.'); patch[k] = n;
  });
  if ((patch.payMatchMin || 0) && (patch.payExpireMin || 0) && patch.payExpireMin < patch.payMatchMin) posFail('자동 취소 시간은 자동 확인 시간보다 길어야 해요.');
  if (p.newDepositKey) patch.depositKey = posMakeKey();
  store.setSettings(patch);
  return { saved: true };
}

/** 정산 집계: day = 'yyyy-MM-dd' 또는 'all'. 취소된 주문은 매출에서 빠짐 */
function posReport(store, day) {
  var orders = store.listOrders().filter(function (o) { return day === 'all' || o.day === day; });
  var valid = {}, cnt = 0, canceled = 0, waiting = 0, unpaid = 0, unpaidSum = 0, methods = {}, churchMap = {};
  orders.forEach(function (o) {
    var s = posStatusCode(o.status);
    if (s === 'cancel') { canceled++; return; }
    if (s === 'pay') { unpaid++; unpaidSum += posNum(o.total); return; } // 결제 전 주문은 매출에서 뺌
    valid[o.id] = 1; cnt++;
    if (s !== 'picked') waiting++;
    var m = posStr(o.paid) || '기타'; methods[m] = (methods[m] || 0) + posNum(o.total);
    var c = posStr(o.church) || '(교회 없음)'; if (!churchMap[c]) churchMap[c] = { church: c, orders: 0, sales: 0 }; churchMap[c].orders++; churchMap[c].sales += posNum(o.total);
  });
  var items = {}, cats = {}, qty = 0, sales = 0;
  POS_CATS.forEach(function (c) { cats[c] = { cat: c, qty: 0, sales: 0 }; });
  store.listLines().forEach(function (l) {
    if (!valid[l.orderId]) return;
    var key = l.cat + '|' + l.name + '|' + posStr(l.opt), q = posNum(l.qty), a = posNum(l.amount) || posNum(l.price) * q;
    if (!items[key]) items[key] = { cat: l.cat, name: l.name, opt: posStr(l.opt), qty: 0, sales: 0 };
    items[key].qty += q; items[key].sales += a;
    if (cats[l.cat]) { cats[l.cat].qty += q; cats[l.cat].sales += a; }
    qty += q; sales += a;
  });
  var list = Object.keys(items).map(function (k) { return items[k]; });
  list.sort(function (a, b) { return POS_CATS.indexOf(a.cat) - POS_CATS.indexOf(b.cat) || b.qty - a.qty; });
  var stock = store.getMenu().filter(function (r) { return posStock(r.stock) !== null; }).map(function (r) {
    return { code: posStr(r.code), cat: r.cat, name: r.name, opt: posStr(r.optValue), stock: posStock(r.stock), paused: posBool(r.paused) };
  });
  var paused = store.getMenu().filter(function (r) { return posBool(r.paused) && posBool(r.onSale); }).map(function (r) {
    return { code: posStr(r.code), cat: r.cat, name: r.name, opt: posStr(r.optValue) };
  });
  var churchList = Object.keys(churchMap).map(function (k) { return churchMap[k]; }).sort(function (a, b) { return b.sales - a.sales; });
  return { day: day, orders: cnt, canceled: canceled, waiting: waiting, qty: qty, sales: sales, unpaid: unpaid, unpaidSum: unpaidSum,
    methods: Object.keys(methods).map(function (k) { return { method: k, sales: methods[k] }; }), churches: churchList,
    cats: POS_CATS.map(function (c) { return cats[c]; }), items: list, stock: stock, paused: paused };
}

function posCloseDay(p, store, env) {
  var day = posStr(p.day) || env.day(env.now());
  if (day === 'all') posFail('마감은 날짜를 골라서 해 주세요.');
  var r = posReport(store, day);
  var row = { day: day, closedAt: env.stamp(env.now()), orders: r.orders, canceled: r.canceled, qty: r.qty, sales: r.sales,
    drink: r.cats[0].sales, snack: r.cats[1].sales, goods: r.cats[2].sales,
    bank: r.methods.filter(function (m) { return m.method.indexOf('계좌') === 0; }).reduce(function (a, m) { return a + m.sales; }, 0),
    cash: r.methods.filter(function (m) { return m.method === '현금'; }).reduce(function (a, m) { return a + m.sales; }, 0), note: posStr(p.note) + (r.waiting ? (posStr(p.note) ? ' / ' : '') + '미수령 ' + r.waiting + '건 포함' : '') };
  store.upsertClosing(row);
  return row;
}

/* ---------------- 처음 설치할 때 넣는 예시 메뉴 ---------------- */
var POS_SAMPLE_MENU = [
  ['D01', '음료', '아메리카노', '온도', 'ICE', 2000, '', true, '원두 커피', 1, false],
  ['D02', '음료', '아메리카노', '온도', 'HOT', 2000, '', true, '원두 커피', 1, false],
  ['D03', '음료', '아이스티', '맛', '복숭아', 1500, '', true, '시원하게 한 잔', 2, false],
  ['D04', '음료', '아이스티', '맛', '레몬', 1500, '', true, '시원하게 한 잔', 2, false],
  ['D05', '음료', '핫초코', '', '', 2000, '', true, '달달하게', 3, false],
  ['D06', '음료', '캔음료', '종류', '콜라', 1000, 24, true, '', 4, false],
  ['D07', '음료', '캔음료', '종류', '사이다', 1000, 18, true, '', 4, false],
  ['D08', '음료', '캔음료', '종류', '환타', 1000, 0, true, '', 4, false],
  ['D09', '음료', '생수', '', '', 500, 60, true, '500ml', 5, false],
  ['S01', '간식', '컵라면', '종류', '신라면', 1500, 20, true, '뜨거운 물 부어 드려요', 1, false],
  ['S02', '간식', '컵라면', '종류', '진라면 순한맛', 1500, 4, true, '뜨거운 물 부어 드려요', 1, false],
  ['S03', '간식', '과자 세트', '', '', 1000, 35, true, '봉지과자 2종', 2, false],
  ['S04', '간식', '핫바', '', '', 2000, 12, true, '데워 드려요', 3, false],
  ['S05', '간식', '초코파이 2개', '', '', 500, 40, true, '', 4, false],
  ['G01', '굿즈', '수련회 티셔츠', '사이즈', 'S', 12000, 5, true, '올해 수련회 공식 티', 1, false],
  ['G02', '굿즈', '수련회 티셔츠', '사이즈', 'M', 12000, 12, true, '올해 수련회 공식 티', 1, false],
  ['G03', '굿즈', '수련회 티셔츠', '사이즈', 'L', 12000, 0, true, '올해 수련회 공식 티', 1, false],
  ['G04', '굿즈', '수련회 티셔츠', '사이즈', 'XL', 12000, 3, true, '올해 수련회 공식 티', 1, false],
  ['G05', '굿즈', '에코백', '', '', 8000, 30, true, '말씀 문구 인쇄', 2, false],
  ['G06', '굿즈', '말씀 스티커 세트', '', '', 2000, 50, true, '10장', 3, false],
  ['G07', '굿즈', '키링', '', '', 4000, 3, true, '수련회 로고', 4, false],
  ['G08', '굿즈', '손수건', '', '', 3000, 0, true, '', 5, false]
];
var POS_MENU_KEYS = ['code', 'cat', 'name', 'optName', 'optValue', 'price', 'stock', 'onSale', 'desc', 'sort', 'paused'];
var POS_DEFAULT_SETTINGS = { shopName: '수련회 매점', open: '영업중', numbering: '매일 초기화', staffPin: '1111', adminPin: '0000', lastNo: 0, lastNoDate: '',
  payMode: '입금 확인 후 접수', cashAllowed: '예', bankName: '○○은행', bankAccount: '000-0000-0000-00', bankHolder: '○○교회',
  payMatchMin: 20, payExpireMin: 30, depositKey: '' };
