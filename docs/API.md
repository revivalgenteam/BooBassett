# 서버 API 명세

모든 요청은 GAS 웹 앱 주소 하나로 보냅니다.

```
POST {API_URL}
Content-Type: text/plain;charset=utf-8     ← 반드시 text/plain (application/json 이면 브라우저가 CORS 사전 요청을 보내 막힘)
본문: {"action": "이름", ...요청 내용}
```

응답은 항상 JSON:

```json
{ "ok": true,  "data": { ... } }
{ "ok": false, "error": "사람이 읽을 메시지", "code": "오류 종류" }
```

오류 종류: `PIN`(PIN 틀림) · `CLOSED`(영업 마감) · `STOCK`(재고 부족) · `MENU_CHANGED`(없는 품목) · `NOT_FOUND` · `STATE`(지금 상태에서 불가) · `BUSY`(잠금 대기 초과, 다시 시도) · `BAD_REQUEST` · `SERVER`

상태 코드: `new`(접수) · `prep`(준비중) · `ready`(준비완료) · `picked`(수령완료) · `cancel`(취소)

---

## 손님용 (PIN 없음)

### `menu` — 메뉴 불러오기 (서버 캐시 20초)
요청: `{}`
```json
{ "shopName": "수련회 매점", "open": true,
  "items": [ { "key": "굿즈|수련회 티셔츠", "cat": "굿즈", "name": "수련회 티셔츠", "desc": "…", "optName": "사이즈", "img": "2026-12-07 10:58:02",
               "options": [ { "code": "G1", "value": "S", "price": 12000, "stock": 5, "paused": false },
                            { "code": "D1", "value": "", "price": 2000, "stock": null, "paused": true } ] } ] }
```
`stock: null` = 수량 관리 안 함. `value: ""` = 옵션 없는 품목. `paused: true` = 일시 품절(재고 숫자는 그대로, 주문 불가).

`img` 가 비어 있지 않으면 사진이 있다는 뜻이고 값은 사진의 저장 시각(버전)입니다. 사진 본문은 `images` 로 따로 받습니다.

### `images` — 제품 사진 받기 (서버 캐시 6시간)
요청: `{ "keys": ["음료|아메리카노", "굿즈|수련회 티셔츠"] }` (한 번에 12개 안팎 권장)
→ `{ "images": { "음료|아메리카노": { "data": "data:image/jpeg;base64,…" 또는 "https://…", "at": "저장시각" } } }`
화면은 `at` 이 같으면 기기에 보관한 사진을 다시 쓰고, 바뀐 것만 받습니다.

### `order` — 주문하기
요청: `{ "name": "김하은", "church": "새빛교회", "holder": "", "payMethod": "계좌"|"현금", "memo": "얼음 적게", "items": [ { "code": "D1", "qty": 2 }, { "code": "G2", "qty": 1 } ] }`
- 이름 1~10자, 요청사항 60자 이내, 품목 20줄 이내, 수량 1~20
- 가격·합계는 서버가 시트 값으로 계산 (보낸 금액은 무시)
- `church` 는 `교회` 탭 목록에 있어야 함(목록이 비면 생략 가능). `holder` 는 다른 사람 계좌로 보낼 때의 예금주(15자 이내)
- 결제 방식이 '입금 확인 후 접수'면 `status: "pay"` 로 시작하고 `payer`(입금자명 = 이름+교회)를 돌려줌
```json
{ "id": "uuid", "no": "C27", "total": 16000, "status": "new", "at": "2026-12-26 14:03:11",
  "items": [ { "name": "아메리카노", "opt": "ICE", "qty": 2, "price": 2000, "cat": "음료" } ] }
```

### `status` — 내 주문 상태 (서버 캐시, 시트를 열지 않아 빠름)
요청: `{ "id": "uuid" }` → `{ "id", "no", "status", "paid" }` — `status` 는 `pay`(결제 대기)·`new`·`prep`·`ready`·`picked`·`cancel`

`menu` 응답에는 `churches`(교회 목록)와 `pay`(`{ mode: "bank"|"none", bankName, account, holder, matchMin, expireMin, cash }`)가 함께 옵니다.

### `board` — 안내판 (서버 캐시 30초, 쓰기 작업 때마다 갱신)
요청: `{}` → `{ "prep": ["A1","C3"], "ready": [ { "no": "B2", "readyAt": "2026-12-26 14:05:40" } ] }`
- `ready` 는 최근 완료 순. `readyAt` 이 바뀌면(다시 호출) 안내판이 다시 부름.

## 직원용 (`pin`: 직원 PIN 또는 관리자 PIN)

### `queue` — 매대 목록
요청: `{ "pin": "1111" }` → `{ "orders": [ 주문… ], "time": "…" }`
진행 중인 주문 전부 + 오늘 처리한 주문(최근 80건).
```json
{ "id", "no", "name", "memo", "at", "day", "total", "status", "prepAt", "readyAt", "doneAt", "paid", "kind",
  "items": [ { "code", "cat", "name", "opt", "qty", "price" } ] }
```

### `setStatus` — 상태 바꾸기
요청: `{ "pin", "id", "status": "prep" | "ready" | "picked" | "back" | "cancel" }`
- `prep`: 접수 → 준비중 · `ready`: 접수/준비중 → 준비완료 · `picked`: 준비완료 → 수령완료
- `back`: 준비완료 → 준비중(되돌리기) · `cancel`: 수령완료 전이면 취소 + 재고 복구
→ `{ "id", "no", "status", "readyAt" }`

### `staffMenu` — 매대 품절 관리 패널용 품목 목록
요청: `{ "pin" }` → `{ "items": [ { "key", "cat", "name", "options": [ { "code", "value", "stock", "paused" } ] } ] }`

### `setPaused` — 임시 품절 켜기/끄기
요청: `{ "pin", "codes": ["S4"] , "paused": true }` (여러 옵션을 한 번에 가능) → `{ "codes", "paused" }`
재고 숫자는 건드리지 않고, `재고기록` 탭에 '일시 품절' / '판매 재개'로 남습니다.

### `markPaid` — 매대에서 결제 확인
요청: `{ "pin", "id", "method": "현금"|"계좌" }` → `{ "id", "no", "status": "new", "paid": "현금"|"계좌 확인" }`
- 결제 대기 주문만 가능. `queue` 에는 결제 대기 주문도 함께 옴

### `recall` — 다시 호출
요청: `{ "pin", "id" }` (준비완료 상태에서만) → `readyAt` 갱신

## 관리자용 (`pin`: 관리자 PIN)

### `adminData`
요청: `{ "pin", "day": "2026-12-26" | "all" }`
→ `{ day, days[], settings{shopName, open, numbering, staffPin, adminPin, lastNo}, menu[], orders[], report, closings[], sheetUrl }`

### `report`
요청: `{ "pin", "day" }` → `{ day, orders, canceled, waiting, qty, sales, cats[{cat,qty,sales}], items[{cat,name,opt,qty,sales}], stock[{code,cat,name,opt,stock}] }`

### `saveMenu` — 메뉴 전체 저장 (덮어쓰기)
요청: `{ "pin", "rows": [ { "code", "cat", "name", "optName", "optValue", "price", "stock", "onSale", "paused", "desc", "sort" } ] }`
- `code` 가 비면 자동 부여(D/S/G + 번호) · `stock` 빈 문자열 = 관리 안 함 · 재고 변경은 `재고기록` 탭에 남음

### `saveSettings`
요청: `{ "pin", "shopName"?, "open"?: "영업중"|"마감", "numbering"?: "매일 초기화"|"계속 이어서", "staffPin"?, "adminPin"?, "resetNumber"?: true, "payMode"?: "입금 확인 후 접수"|"바로 접수", "cashAllowed"?: "예"|"아니오", "bankName"?, "bankAccount"?, "bankHolder"?, "payMatchMin"?: 5~180, "payExpireMin"?: 5~180, "newDepositKey"?: true }`

### `saveChurches` — 교회 목록 덮어쓰기
요청: `{ "pin", "churches": ["새빛교회", …] }` → `{ "saved" }` (중복 제거, 30자 이내)

### `testDeposit` — 입금 문자 시험
요청: `{ "pin", "text" }` → `deposit` 과 같은 결과 (기록의 `받은 경로`가 '시험')

### `linkDeposit` — 확인 필요 입금 처리
요청: `{ "pin", "depositId", "orderIds": ["uuid", …] }` 또는 `{ "pin", "depositId", "ignore": true }`

### `saveImage` — 제품 사진 저장/삭제
요청: `{ "pin", "key": "분류|품목명", "data": "data:image/jpeg;base64,…" | "https://…" | "" }` (빈 값이면 삭제)
- data URL 은 48,000자 이하 (구글 시트 한 칸 한도 때문). 화면에서 정사각형으로 잘라 줄여 보냄
→ `{ "key", "img": "저장시각" }`

### `closeDay` — 일일 마감 기록
요청: `{ "pin", "day", "note"? }` → 마감 행 (같은 날 다시 하면 덮어씀)

## 매점 폰용 (`key`: 입금 연결 키)

### `deposit` — 입금 문자 받기
요청: `{ "action": "deposit", "key": "…", "text": "문자 원문" }`
→ `{ "id", "amount", "status": "자동확인"|"확인필요", "orders": [ { "id", "no" } ], "reason" }`
- 금액이 없거나 '출금'만 있는 문자는 `확인필요`(금액 0)로 기록만 함

## 확인용
`GET {API_URL}` → 서버 작동 메시지. `ping` 액션도 있음.
