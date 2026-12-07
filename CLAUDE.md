# fgo-converter

SvelteKit(Svelte 5) + Tailwind 정적 사이트(GitHub Pages). 클라이언트 전용, 백엔드 없음.
- `/converter`: 칼데아 전투 공유 URL → FGA 명령어 변환
- `/checklist`: 서번트 체크리스트 (5성 보유/보구레벨/성배/관위 표시, 데스티니, PNG 저장)
- `src/lib/svtList.js`: 서버별(KR/JP/NA/luckyBag) 5성 collectionNo 목록, `svtClassMap`(ID→클래스 폴더), `destinyMaxId`. `updateSvt.js`가 Atlas Academy API로 갱신(GitHub Actions가 하루 3번 실행)

## 공통
- 검증: `npx svelte-check --threshold error`
- 다국어: 화면 문구는 `src/lib/i18n.js`의 KR/JP/EN에 같은 키로 추가하고 `t.키`로 읽는다. 값 자리는 `{이름}`(체크리스트는 `fmt`, 링크·아이콘을 끼울 땐 `splitTpl`). dev 전용 영역(컨버터 디버그 패널, Dev 사이드바)과 SEO용 `<title>`/meta는 한국어 유지
- 모달 등 디자인은 작게 손본다(크게 바꾼 디자인은 거절된 적 있음)
- localStorage는 origin(포트 포함)별로 분리됨. `localhost` 주소가 다르면 데이터가 비어 보임(삭제된 것 아님)

## 컨버터

### 파일
- `src/routes/converter/+page.svelte`: 화면, URL 해독(`G`/`D`/`Z` 접두어 제거 → url-safe base64 → pako 압축 해제), 구분자 편집
- `src/lib/converter/atlasApi.js`: Atlas Academy API(`nice/JP`) 조회, 스킬의 퇴장 효과(`leaveEffect`) 판정
- `src/lib/converter/convert.js`: `convertToFga` — 행동을 순서대로 따라가며 필드 상태를 갱신하고 명령어 생성
- `src/lib/devUrls.js`: 테스트용 공유 URL(`{label, url}`), dev 패널에 표시

### 원칙
- 판별해야 하는 것은 두 가지: 보구가 단일인지 아닌지(광역·보조), 스킬 대상이 적/아군 선택/선택 없음인지. 카드 색은 상관없음
- 서번트 ID로 분기하지 말고 API 데이터(funcType, buff, script)로 판정한다. 남은 예외는 뇨보(605200, 두 번째 보구에서 사망) 하나
- 부활(guts)은 계산하지 않는다. 단, 발동 스킬이 부활을 주고 즉사시키는 경우(캐스터 쿠 훌린)는 퇴장이 아님
- 처리하는 것: 선택지, 오더 체인지, 자폭·후퇴(즉시 / N턴 뒤 / 보구 사용 후), 스킬로 인한 보구 단일↔광역 변경과 지속 턴, 스킬·보구로 인한 변신

### 웨이브 구분자
- `,#,`(다음 웨이브) / `,`(같은 웨이브). 퀘스트의 웨이브 수(`stages`)로 판단하고, 조회에 실패하면 제한 없음
- 1웨이브면 전부 `,`, 턴 수가 웨이브 수와 같으면 전부 `,#,`로 고정. 그 외에는 사용자가 바꿀 수 있고 경고 표시

### 알려진 한계
- 적 공격에 의한 사망은 알 수 없음
- 턴 종료에 여럿이 동시에 퇴장하면 왼쪽부터 처리(게임에서 미확인)
- 만드리카르도는 공격하지 않아도 퇴장 처리
- 변신 스킬 교체는 슬롯당 스킬이 2종이라고 가정(스킬 강화로 늘면 확인 필요)
- 히미코 2스킬의 아군 단일 대상 경우는 무시
- 실제 공유 URL로 아직 확인 못 한 것: 릴리스수영복, 아오코, 프톨레마이오스·멜루진, 뇨보, 진궁, 선택지 서번트

## 체크리스트

### 저장 데이터 (기존 사용자 데이터를 항상 읽을 수 있어야 함 — 저장 값이 사라지면 안 됨)
- localStorage 키
  - `multi_accounts` = `{ accountA..D: { name, svt_data } }`, `current_id`
  - `svt_checklist_settings`: 화면 옵션(서버, 출력, 크기, 클릭 모드, 보구 상한, 1억DL 테두리, `isDestiny`)
  - `svt_destiny` = `{ [accountId]: { [classFolder]: collectionNo } }` (체크리스트 데이터와 별개라 초기화/불러오기에 영향 없음)
  - `multi_accounts_backup_before_import`: JSON 불러오기 직전 `multi_accounts` 전체 백업(최근 1회)
- `svt_data[collectionNo] = { npLv, grail?, isGrand?, bond? }`. 보유 판정은 `npLv >= 1`(미보유는 항목 없음 또는 0)
- `grail`/`isGrand`/`bond`는 해당될 때만 저장하고 없으면 0/false와 같은 뜻. 예전 데이터의 `isGrail: false, isGrand: false` 때문에 `=== false` 비교 대신 참/거짓으로만 판정. 일괄 변환하지 않고, 사용자가 건드린 서번트만 새 형태가 됨
- `grail`은 성배 사용 개수. 5개=Lv100, 15개=Lv120(최대). 표시 단계는 `src/lib/grail.js`의 `grailTier`, 클릭은 0→5→15→0. 예전 `isGrail: true`는 5개로 해석하며 `getGrail`/`grailTier`로만 읽는다
- `bond`는 인연 0~16 정수. 저장만 하고 화면 표시는 없음

### 칼데아 JSON 불러오기
- 칼데아 앱 "사용자 데이터" 내보내기(`.json`)만 받음. 함수: `parseChaldeaUserdata`, `importJSON`, `findImportConflicts`, `applyImport`
- `users[curUserKey].servants[collectionNo]`만 사용. rarity가 없어 `svtList.js`의 5성 목록으로 거른다
- 변환: 보유=`cur.favorite`, `npLv=cur.npLv`, `grail=cur.grail`, `isGrand=grandSvt`, `bond=servants[id].bond`
- 보유 판정은 favorite만 사용하기로 결정(미보유 서번트를 즐겨찾기한 계정에서는 틀릴 수 있음)
- 현재 계정 데이터를 교체한다. 단,
  - 가져온 보유 서번트가 0개면 덮어쓰지 않음
  - 보구레벨 하락(미보유 포함), 성배 감소, 관위 해제·교체가 있으면 확인 모달에서 항목별로 선택(기본 기존 유지)

### 데스티니 (옵션 '데스티니(KR)')
- 클래스 14칸(7×2)에 계정별로 1명씩 선택. 후보는 JP 목록 중 `destinyMaxId` 이하
- `saveDestinyImage`: 캡처할 때 고정 폭을 주고 `mt-8`을 없애야 아래가 잘리지 않음. 빈 칸은 숨김

### 이미지
- PNG 저장은 `html-to-image`의 `toPng`(공통 함수 `capturePng`)
- `static/images/manual4.png`: JSON 내보내기 안내(설정→사용자 데이터→다른이름으로 저장). `manual4_csv.png`는 옛 CSV 버전 백업

## 보류
- 인연 표시 + 타일 터치 3구역(성배/관위/인연): 인연 색은 1~9 `#f9a8d4`, 10~15 `#facc15`, 16 `#ef4444`. 작업하면 터치 안내 이미지 `static/images/manual3.png`도 교체
  - 상세 스펙과 패치는 회사 노트북의 Claude 메모리(`project_checklist_bond_grand.md`, `checklist_bond_grand.patch`)
