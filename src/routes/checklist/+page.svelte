<script>
	import { globalState } from '$lib/globalState.svelte.js';
	import Bansi from '$lib/components/bansi.svelte';
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { i18n } from '$lib/i18n.js';
	let t = $derived(i18n[globalState.language] || i18n['KR']);
	const creditLinks = {
		site: { href: 'https://leaflu0315.github.io/fgo/', label: 'Servant Checklist' },
		a: { href: 'https://github.com/mgneko/mgneko.github.io', label: 'mgneko' },
		b: { href: 'https://github.com/LeafLu0315/fgo', label: 'LeafLu' }
	};
	// i18n 문구의 {키} 자리를 값으로 채운다
	const fmt = (str, vars) => str.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
	// 문구를 {키} 기준으로 텍스트/자리표시 조각으로 나눈다(링크, 아이콘을 끼워 넣을 때 사용)
	const splitTpl = (str) =>
		str.split(/(\{\w+\})/).map((part) => {
			const m = part.match(/^\{(\w+)\}$/);
			return m ? { key: m[1] } : { text: part };
		});
	import { serverServantIds, svt4Ids, svtClassMap, svtRarityMap, destinyMaxId } from '$lib/svtList.js';
	const svtImageSrc = (id) => `${base}/images/svt${svtRarityMap[id]}/${svtClassMap[id]}/${id}.png`;
	import { getGrail, getGrailCounts, grailTier } from '$lib/grail.js';
	import { SvelteMap } from 'svelte/reactivity';
	import { browser } from '$app/environment';
	import { toPng } from 'html-to-image';
	import Modal from '$lib/components/modal.svelte';
	let captureArea;
	let isLoading = $state(false);
	let isLimitNp = $state(false);
	let isDlTicketBorder = $state(false);
	let isDestiny = $state(false);
	// 데스티니 줄: 클래스 폴더 순서(위 7칸 / 아래 7칸). 선택한 서번트 ID는 계정별로 따로 저장한다.
	const destinyRows = [
		['01_saber', '02_archer', '03_lancer', '04_rider', '05_caster', '06_assassin', '07_berserker'],
		['08_ruler', '09_avenger', '10_alterego', '12_mooncancer', '11_foreigner', '13_pretender', '14_beast']
	];
	let destinyAll = $state({}); // { [accountId]: { [classFolder]: collectionNo } }
	let destinyPicks = $derived(destinyAll[currentId] ?? {});
	let destinySizeClass = $derived(
		iconSize === 's' ? 'max-w-11' : iconSize === 'l' ? 'max-w-18' : 'max-w-14'
	);
	let isDestinyModal = $state(false);
	let destinyPickClass = $state('');
	function openDestinyPicker(classFolder) {
		destinyPickClass = classFolder;
		isDestinyModal = true;
	}
	function pickDestiny(id) {
		const picks = { ...(destinyAll[currentId] ?? {}) };
		if (id) picks[destinyPickClass] = id;
		else delete picks[destinyPickClass];
		destinyAll[currentId] = picks;
		isDestinyModal = false;
	}
	const dlTicketIdSet = new Set(Object.values(serverServantIds.dlTicket).flat());
	let exportTargetWidth = $state(0); // 0이면 기본 폭, 숫자가 들어가면 캡처용 고정 폭
	let destinyExportWidth = $state(0); // 데스티니 단독 저장 시 캡처용 고정 폭
	let destinyCaptureArea = $state();
	let isSettingsLoaded = $state(false);
	let leftClickMode = $state('click');
	let rightClickMode = $state('decrease');
	let isManualModal = $state(false);
	// 사용방법 모달의 소제목별 펼침 상태
	let showGuide1 = $state(false);
	let showGuide2 = $state(false);
	let currentServer = $state('KR');
	// 등급 옵션: '5' | '4' | '5+4grandGrail'(5성 + 관위, 성배 Lv100 이상 4성) | 'all'.
	// 서버 목록(KR/JP/NA)에만 적용하고, 1억DL 확정가챠는 5성 전용
	let rarityMode = $state('5');
	let hasRarityOption = $derived(Boolean(svt4Ids[currentServer]));
	// 지금 화면에 5성 / 4성이 나오는지
	let isFiveStarShown = $derived(!hasRarityOption || rarityMode !== '4');
	let isFourStarShown = $derived(hasRarityOption && rarityMode !== '5');
	// 화면에 그릴 줄 목록 [{ key, group, ids5, ids4 }]: 클래스마다 한 줄(그 안에 5성 → 4성)
	let listRows = $derived.by(() => {
		const lists5 = isFiveStarShown ? serverServantIds[currentServer] : {};
		const lists4 = isFourStarShown ? svt4Ids[currentServer] : {};
		const groups = [...new Set([...Object.keys(lists5), ...Object.keys(lists4)])];
		// '5+4grandGrail'이면 4성은 보유 중이면서 관위이거나 성배 Lv100 이상(4성은 성배 7개 이상)인 서번트만
		const isFourStarKept = (id) => {
			if (rarityMode !== '5+4grandGrail') return true;
			const state = svtStates.get(id);
			return state?.npLv >= 1 && (Boolean(state.isGrand) || grailTier(state, 4) >= 100);
		};
		return groups.map((group) => ({
			key: group,
			group,
			ids5: lists5[group] ?? [],
			ids4: (lists4[group] ?? []).filter(isFourStarKept)
		}));
	});
	let fileInput; // json file input
	const defaultAccounts = {
		accountA: { name: 'A', svt_data: {} },
		accountB: { name: 'B', svt_data: {} },
		accountC: { name: 'C', svt_data: {} },
		accountD: { name: 'D', svt_data: {} }
	};
	let accounts = $state(defaultAccounts);
	let currentId = $state('accountA');
	let svtStates = new SvelteMap();
	let filterMode = $state('all');
	// 출력 옵션(보유/미보유)을 적용한 줄 목록 [{ key, group, ids, gapIndex, npSum, npMax }]. 빈 줄은 그릴 때 건너뛴다.
	// npSum/npMax(클래스 아이콘의 숫자)는 출력 옵션 적용 전 기준: 보유 보구레벨 합 / (서번트 수 × 5)
	// ids 는 5성 → 4성 순서이고, 둘 다 있으면 첫 4성 앞(gapIndex)에 빈 칸 하나를 둔다(없으면 -1)
	let filteredRows = $derived.by(() => {
		const isShownByFilter = (id) => {
			if (filterMode === 'all') return true;
			const isOwned = svtStates.get(id)?.npLv >= 1;
			return filterMode === 'owned' ? isOwned : !isOwned;
		};
		return listRows.map((row) => {
			const ids5 = row.ids5.filter(isShownByFilter);
			const ids4 = row.ids4.filter(isShownByFilter);
			const classIds = [...row.ids5, ...row.ids4];
			return {
				key: row.key,
				group: row.group,
				ids: [...ids5, ...ids4],
				gapIndex: ids5.length > 0 && ids4.length > 0 ? ids5.length : -1,
				npSum: classIds.reduce((sum, id) => sum + (svtStates.get(id)?.npLv ?? 0), 0),
				npMax: classIds.length * 5
			};
		});
	});
	const grandBorderColor = '#0087f5';
	let iconSize = $state('m');
	let iconClass = $derived.by(() => {
		if (iconSize === 's') return 'h-11 w-11';
		if (iconSize === 'm') return 'h-14 w-14';
		if (iconSize === 'l') return 'h-18 w-18';
		return 'h-14 w-14';
	});
	let stats = $derived.by(() => {
		let totalNpLv = 0;
		let ownedCount = 0;
		let np5PlusCount = 0;

		const uniqueIds = new Set();
		for (const row of listRows) {
			for (const id of [...row.ids5, ...row.ids4]) {
				uniqueIds.add(id);
			}
		}
		const totalAvailable = uniqueIds.size;

		for (const id of uniqueIds) {
			const state = svtStates.get(id);
			if (state && state.npLv >= 1) {
				ownedCount++;
				totalNpLv += state.npLv;

				if (state.npLv >= 5) {
					np5PlusCount++;
				}
			}
		}
		const ownedRatio =
			totalAvailable > 0 ? ((ownedCount / totalAvailable) * 100).toFixed(1) : '0.0';
		const np5Ratio =
			totalAvailable > 0 ? ((np5PlusCount / totalAvailable) * 100).toFixed(1) : '0.0';
		return {
			totalNpLv,
			ownedCount,
			np5PlusCount,
			totalAvailable,
			ownedRatio,
			np5Ratio
		};
	});

	function getClassImageName(server, group) {
		if (server !== 'luckyBag') {
			return group;
		}

		const lowerGroup = group.toLowerCase();
		if (lowerGroup.startsWith('q')) return 'quick';
		if (lowerGroup.startsWith('a')) return 'arts';
		if (lowerGroup.startsWith('b')) return 'buster';
		return 'class_1001';
	}

	function handleLeftClick(e, id, zoneAction) {
		e.stopPropagation();
		if (leftClickMode === 'grail') {
			updateServant(id, 'isGrail');
		} else if (leftClickMode === 'grand') {
			updateServant(id, 'isGrand');
		} else {
			updateServant(id, zoneAction);
		}
	}

	function handleRightClick(e, id) {
		e.preventDefault();
		e.stopPropagation();
		if (rightClickMode === 'decrease') {
			updateServant(id, 'decreaseNpLv');
		} else if (rightClickMode === 'grail') {
			updateServant(id, 'isGrail');
		} else if (rightClickMode === 'grand') {
			updateServant(id, 'isGrand');
		}
	}

	async function saveAsImage(layout) {
		if (!captureArea || isLoading) return;
		isLoading = true;

		// 캡처에 필요한 픽셀 너비 계산
		// 5성과 4성 사이 빈 칸도 한 칸으로 센다
		const rowSlotCounts = filteredRows.map((row) => row.ids.length + (row.gapIndex >= 0 ? 1 : 0));
		const maxServantsCount = rowSlotCounts.length > 0 ? Math.max(...rowSlotCounts) : 0;

		let iconPx = 56;
		if (iconSize === 's') iconPx = 44;
		if (iconSize === 'l') iconPx = 72;

		let targetWidth;
		if (currentServer == 'luckyBag') {
			const itemsPerRow = 1 + maxServantsCount;
			const singleClassWidth = itemsPerRow * iconPx + (itemsPerRow - 1) * 8 + 60;
			targetWidth = Math.max(singleClassWidth * 2 + 32, 800); // 2열 너비 + 여백
		} else {
			// 일반 모드: 한줄(single) 또는 두줄(double)
			let servantsPerRow = maxServantsCount;
			if (layout === 'double') servantsPerRow = Math.ceil(maxServantsCount / 2);

			const itemsPerRow = 1 + servantsPerRow;
			targetWidth = Math.max(itemsPerRow * iconPx + (itemsPerRow - 1) * 8 + 60, 600);
		}

		// 로딩창 뒤에서 진짜 DOM의 너비를 강제로 늘리기
		exportTargetWidth = targetWidth;

		try {
			// 브라우저가 화면을 재배열할 시간(0.3초) 대기
			await new Promise((resolve) => setTimeout(resolve, 300));

			await capturePng(captureArea, 'FGO_Checklist');
		} catch (error) {
			console.error('캡처 에러:', error);
			alert(t.imageSaveError);
		} finally {
			// 작업이 끝나면 화면을 원상 복구하고 로딩창 끄기
			exportTargetWidth = 0;
			await new Promise((resolve) => setTimeout(resolve, 50));
			isLoading = false;
		}
	}

	// 데스티니 7x2 칸만 따로 저장
	async function saveDestinyImage() {
		if (!destinyCaptureArea || isLoading) return;
		isLoading = true;

		let iconPx = 56;
		if (iconSize === 's') iconPx = 44;
		if (iconSize === 'l') iconPx = 72;
		destinyExportWidth = 7 * iconPx + 6 * 8 + 32; // 7칸 + 간격 + 좌우 여백

		try {
			await new Promise((resolve) => setTimeout(resolve, 300));
			await capturePng(destinyCaptureArea, 'FGO_CheckList_Destiny');
		} catch (error) {
			console.error('캡처 에러:', error);
			alert(t.imageSaveError);
		} finally {
			destinyExportWidth = 0;
			await new Promise((resolve) => setTimeout(resolve, 50));
			isLoading = false;
		}
	}

	async function capturePng(node, prefix) {
		const dataUrl = await toPng(node, {
			pixelRatio: 2,
			backgroundColor: document.documentElement.classList.contains('dark') ? '#1f2937' : '#f3f4f6'
		});
		const now = new Date();
		const pad = (n) => String(n).padStart(2, '0');
		const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
		const fileName = `${prefix}_${timestamp}.png`;

		const res = await fetch(dataUrl);
		const blob = await res.blob();
		const objectUrl = URL.createObjectURL(blob);

		// a 태그를 DOM에 임시로 붙여 클릭해 다운로드 후 제거
		const link = document.createElement('a');
		link.href = objectUrl;
		link.download = fileName;
		document.body.appendChild(link);
		link.click();
		document.body.removeChild(link);

		// 메모리 정리
		setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
	}

	function importJSONBtn() {
		if (fileInput) {
			fileInput.click();
		}
	}

	// 칼데아 userdata JSON → 체크리스트 상태. favorite이 칼데아의 보유 표시이며, 미보유 서번트는 상태를 만들지 않는다.
	function parseChaldeaUserdata(data) {
		const user = data?.users?.[data.curUserKey ?? 0];
		if (!user?.servants) return null;

		const checklistIds = new Set(Object.keys(svtClassMap).map(Number));
		const result = new Map();
		for (const [key, svt] of Object.entries(user.servants)) {
			const id = Number(key);
			const cur = svt?.cur;
			if (!checklistIds.has(id) || !cur?.favorite) continue;
			const state = { npLv: Math.max(Number(cur.npLv) || 1, 1) };
			// 성배는 사용 개수 그대로 저장한다(0이면 생략). 12/13 표시 단계는 개수로 계산한다.
			const grail = Math.max(Math.trunc(Number(cur.grail)) || 0, 0);
			if (grail > 0) state.grail = grail;
			if (svt.grandSvt) state.isGrand = true;
			const bond = Math.min(Math.max(Math.trunc(Number(svt.bond)) || 0, 0), 16);
			if (bond > 0) state.bond = bond;
			result.set(id, state);
		}
		return result;
	}

	function importJSON(event) {
		const file = event.target.files[0];
		if (!file) return;

		const reader = new FileReader();
		reader.onload = (e) => {
			let parsed = null;
			try {
				parsed = parseChaldeaUserdata(JSON.parse(e.target.result));
			} catch {
				parsed = null;
			}
			if (!parsed) {
				alert(t.importInvalid);
			} else if (parsed.size === 0) {
				// 보유 서번트가 하나도 없으면 기존 데이터를 지우지 않는다
				alert(t.importEmpty);
			} else {
				const items = findImportConflicts(parsed);
				if (items.length > 0) {
					// 보구 하락, 관위 해제가 있으면 항목별로 고르게 한다(기본값은 기존 유지)
					importPending = { parsed, items };
					isImportConflictModal = true;
				} else {
					applyImport(parsed, []);
				}
			}
			event.target.value = '';
		};
		reader.readAsText(file, 'UTF-8');
	}

	// 가져오기 충돌 확인용 상태: { parsed: Map, items: [{ key, kind, id, from, to, by, useImported }] }
	let importPending = $state(null);
	let isImportConflictModal = $state(false);

	// 기존 체크리스트와 비교해 보구레벨이 낮아지거나(미보유 포함) 관위가 사라지는 서번트를 찾는다
	function findImportConflicts(parsed) {
		const items = [];
		const ids = [...svtStates.keys()].sort((a, b) => a - b);
		for (const id of ids) {
			const cur = svtStates.get(id);
			const curNp = Number(cur?.npLv) || 0;
			const nextNp = parsed.get(id)?.npLv ?? 0;
			if (curNp >= 1 && nextNp < curNp) {
				items.push({ key: `np-${id}`, kind: 'np', id, from: curNp, to: nextNp, useImported: false });
			}
		}
		for (const id of ids) {
			const cur = svtStates.get(id);
			const imported = parsed.get(id);
			// 불러온 데이터에 없는(미보유) 서번트는 보구 항목에서 통째로 고르므로 제외한다.
			// 예전 isGrail: true 는 getGrail 로 등급별 Lv100 개수로 읽는다.
			if (!imported || !(Number(cur?.npLv) >= 1)) continue;
			const curGrail = getGrail(cur, svtRarityMap[id]);
			const nextGrail = getGrail(imported, svtRarityMap[id]);
			if (nextGrail < curGrail) {
				items.push({ key: `grail-${id}`, kind: 'grail', id, from: curGrail, to: nextGrail, useImported: false });
			}
		}
		for (const id of ids) {
			const cur = svtStates.get(id);
			// 예전 데이터의 isGrand: false 때문에 참/거짓으로만 판정한다
			if (!cur?.isGrand || !(Number(cur.npLv) >= 1) || parsed.get(id)?.isGrand) continue;
			// 같은 클래스에서 새로 관위가 되는 서번트(덮어쓰기 대상)
			const by = [...parsed.entries()]
				.filter(
					([otherId, s]) =>
						otherId !== id &&
						s.isGrand &&
						!svtStates.get(otherId)?.isGrand &&
						svtClassMap[otherId] === svtClassMap[id]
				)
				.map(([otherId]) => otherId);
			items.push({ key: `grand-${id}`, kind: 'grand', id, by, useImported: false });
		}
		return items;
	}

	function setAllImportChoices(useImported) {
		if (!importPending) return;
		for (const item of importPending.items) item.useImported = useImported;
	}

	function confirmImport() {
		if (!importPending) return;
		applyImport(importPending.parsed, importPending.items);
		importPending = null;
		isImportConflictModal = false;
	}

	function cancelImport() {
		importPending = null;
		isImportConflictModal = false;
	}

	// 가져온 데이터로 교체하되, '기존 유지'로 고른 항목은 기존 값을 살린다
	function applyImport(parsed, items) {
		try {
			localStorage.setItem('multi_accounts_backup_before_import', JSON.stringify(accounts));
		} catch (err) {
			console.warn('가져오기 전 백업 실패(무시됨):', err);
		}
		const result = new Map(parsed);
		for (const item of items) {
			if (item.useImported || item.kind !== 'np') continue;
			const imported = result.get(item.id);
			// 가져온 데이터에 없으면(미보유) 기존 상태를 통째로 유지한다
			result.set(item.id, imported ? { ...imported, npLv: item.from } : { ...svtStates.get(item.id) });
		}
		for (const item of items) {
			if (item.useImported || item.kind !== 'grail') continue;
			const imported = result.get(item.id);
			if (!imported) continue;
			// 기존 개수를 새 형태(grail 개수)로 저장한다
			const next = { ...imported, grail: item.from };
			delete next.isGrail;
			result.set(item.id, next);
		}
		for (const item of items) {
			if (item.useImported || item.kind !== 'grand') continue;
			const base = result.get(item.id) ?? { ...svtStates.get(item.id) };
			result.set(item.id, { ...base, isGrand: true });
			// 같은 클래스에 새로 들어온 관위는 받지 않는다
			for (const otherId of item.by) {
				const other = result.get(otherId);
				if (!other) continue;
				const next = { ...other };
				delete next.isGrand;
				result.set(otherId, next);
			}
		}
		svtStates.clear();
		for (const [id, state] of result) svtStates.set(id, state);
		saveAccountsData();
		const kept = items.filter((item) => !item.useImported).length;
		alert(
			fmt(t.importDone, { count: parsed.size }) +
				(kept > 0 ? '\n' + fmt(t.importKept, { count: kept }) : '')
		);
	}

	function handleAccountChange(e) {
		const selectedId = e.target.value;
		changeAccount(selectedId);
	}
	function changeAccount(targetAccountId) {
		// 저장
		saveAccountsData();
		// 계정 변경
		currentId = targetAccountId;
		localStorage.setItem('current_id', currentId);
		// 변경된 계정의 화면 불러오기
		loadServantsToMap(currentId);
	}
	function resetData() {
		if (confirm(t.resetConfirm)) {
			svtStates.clear();
			saveAccountsData();
			alert(t.resetDone);
		}
	}

	function saveAccountsData() {
		accounts[currentId].svt_data = Object.fromEntries(svtStates.entries());
		localStorage.setItem('multi_accounts', JSON.stringify(accounts));
	}

	function updateServant(id, action) {
		const currentState = svtStates.get(id) || { npLv: 0 };
		let newState = { ...currentState };
		if (action === 'npLv') {
			if (isLimitNp) {
				newState.npLv = currentState.npLv + 1;
			} else {
				newState.npLv = currentState.npLv >= 5 ? 0 : currentState.npLv + 1;
			}
		} else if (action === 'decreaseNpLv') {
			if (isLimitNp) {
				newState.npLv = currentState.npLv <= 0 ? 0 : currentState.npLv - 1;
			} else {
				newState.npLv = currentState.npLv <= 0 ? 5 : currentState.npLv - 1;
			}
		} else {
			if (action === 'isGrail') {
				// 성배는 개수(grail)로 저장하고 없음 → Lv100 → Lv120 → 없음 순으로 순환한다
				// (5성 5개/15개, 4성 7개/17개). 없음이면 필드를 지운다. 예전 isGrail 필드는 함께 정리한다.
				const rarity = svtRarityMap[id];
				const tier = grailTier(currentState, rarity);
				const counts = getGrailCounts(rarity);
				delete newState.isGrail;
				if (tier === 0) newState.grail = counts.lv100;
				else if (tier === 100) newState.grail = counts.lv120;
				else delete newState.grail;
			} else if (!currentState[action]) {
				// 그 외(관위)는 켜질 때만 true로 저장하고, 꺼지면 필드를 지운다
				newState[action] = true;
			} else {
				delete newState[action];
			}
			if (currentState.npLv === 0) {
				newState.npLv = 1;
			}
		}
		svtStates.set(id, newState);
		saveAccountsData();
	}

	// 서번트 데이터 화면에 그리기
	function loadServantsToMap(accountId) {
		svtStates.clear();
		const currentData = accounts[accountId].svt_data || {};
		for (const [id, data] of Object.entries(currentData)) {
			svtStates.set(Number(id), data);
		}
	}
	$effect(() => {
		if (browser && isSettingsLoaded) {
			const settingsToSave = {
				currentServer,
				rarityMode,
				filterMode,
				iconSize,
				leftClickMode,
				rightClickMode,
				isLimitNp,
				isDlTicketBorder,
				isDestiny
			};
			localStorage.setItem('svt_checklist_settings', JSON.stringify(settingsToSave));
		}
	});
	$effect(() => {
		if (browser && isSettingsLoaded) {
			try {
				localStorage.setItem('svt_destiny', JSON.stringify(destinyAll));
			} catch (err) {
				console.warn('데스티니 저장 실패:', err);
			}
		}
	});
	$effect(() => {
		if (browser && isLoading) {
			document.body.style.overflow = 'hidden';
			document.documentElement.style.overflow = 'hidden';
			return () => {
				document.body.style.overflow = '';
				document.documentElement.style.overflow = '';
			};
		}
	});
	onMount(() => {
		try {
			const savedDestiny = JSON.parse(localStorage.getItem('svt_destiny') || '{}');
			if (savedDestiny && typeof savedDestiny === 'object') destinyAll = savedDestiny;
		} catch {
			// 손상된 데이터는 무시
		}
		const savedSettings = localStorage.getItem('svt_checklist_settings');
		if (savedSettings) {
			const parsedSettings = JSON.parse(savedSettings);
			// 예전 1억DL 목록 값 'svt5'는 'dlTicket'으로 읽고, 모르는 목록 값이면 기본값(KR)을 유지한다
			const savedServer =
				parsedSettings.currentServer === 'svt5' ? 'dlTicket' : parsedSettings.currentServer;
			if (serverServantIds[savedServer]) currentServer = savedServer;
			if (['5', '4', '5+4grandGrail', 'all'].includes(parsedSettings.rarityMode)) rarityMode = parsedSettings.rarityMode;
			if (parsedSettings.filterMode) filterMode = parsedSettings.filterMode;
			if (parsedSettings.iconSize) iconSize = parsedSettings.iconSize;
			if (parsedSettings.leftClickMode) leftClickMode = parsedSettings.leftClickMode;
			if (parsedSettings.rightClickMode) rightClickMode = parsedSettings.rightClickMode;
			if (parsedSettings.isLimitNp !== undefined) isLimitNp = parsedSettings.isLimitNp;
			// 예전 이름 isSvt5Border 로 저장된 값도 읽는다(다음 저장부터 isDlTicketBorder 로 바뀜)
			const savedDlTicketBorder = parsedSettings.isDlTicketBorder ?? parsedSettings.isSvt5Border;
			if (savedDlTicketBorder !== undefined) isDlTicketBorder = savedDlTicketBorder;
			if (parsedSettings.isDestiny !== undefined) isDestiny = parsedSettings.isDestiny;
		}
		const savedCurrentId = localStorage.getItem('current_id');
		if (savedCurrentId) {
			currentId = savedCurrentId;
		}
		const savedAccounts = localStorage.getItem('multi_accounts');
		if (savedAccounts) {
			accounts = JSON.parse(savedAccounts);
		} else {
			const oldData = localStorage.getItem('svt_checklist_data');
			if (oldData) {
				accounts.accountA.svt_data = JSON.parse(oldData);
				localStorage.removeItem('svt_checklist_data');
			}
			localStorage.setItem('multi_accounts', JSON.stringify(accounts));
		}

		loadServantsToMap(currentId);
		isSettingsLoaded = true;
		console.log(localStorage);
	});
</script>

<svelte:head>
	<title>페그오 서번트 체크리스트 (FGO CheckList)</title>
	<meta
		name="description"
		content="페그오(FGO) 서번트 소지율, 보구 레벨 상태를 한눈에 확인하고 이미지로 저장할 수 있는 서번트 체크리스트입니다."
	/>
	<meta
		name="keywords"
		content="페그오 체크리스트, 서번트 체크리스트, FGO 서번트, 페그오 소지율, FGO CheckList, CheckList"
	/>

	<meta property="og:title" content="페그오 서번트 체크리스트 (FGO CheckList)" />
	<meta
		property="og:description"
		content="페그오(FGO) 서번트 소지율, 보구 레벨 상태를 한눈에 확인하고 이미지로 저장할 수 있는 서번트 체크리스트입니다."
	/>
	<meta property="og:url" content="https://unic31.github.io/fgo-converter/checklist" />

	<meta property="og:type" content="website" />
	<meta
		property="og:image"
		content="https://unic31.github.io/fgo-converter/images/etc/nunnos.png"
	/>
</svelte:head>

<div class="grid w-full grid-cols-[1fr_auto] grid-rows-[1fr_auto] gap-x-3 gap-y-2">
	<h1 class="col-start-1 row-start-1 flex">
		<span class="my-font self-end text-3xl leading-none">FGO CheckList</span>
	</h1>

	<div class="col-span-2 row-start-2 self-start md:col-span-1 md:col-start-1">
		<span class="my-desc-font">{t.desc2}</span>
		<button class="my-btn" onclick={() => (isManualModal = !isManualModal)}>
			{t.howtouse}
		</button>
	</div>

	<Bansi />
</div>
<div class="my-div flex flex-col gap-2">
	<div class="grid grid-cols-[repeat(auto-fill,minmax(max(160px,calc((100%_-_24px)/4)),1fr))] gap-2">
		<label class="option-label">
			<span class="option-title"> {t.listOption1} </span>
			<select value={currentId} onchange={handleAccountChange} class="option-select">
				{#each Object.keys(accounts) as id (id)}
					<option value={id}>{accounts[id].name}</option>
				{/each}
			</select>
		</label>
		<label class="option-label">
			<span class="option-title"> {t.listOption2} </span>
			<select bind:value={currentServer} class="option-select">
				<option value="KR">KR</option>
				<option value="JP">JP</option>
				<option value="NA">NA</option>
				<option value="luckyBag">{t.listOption2luckyBag}</option>
				<option value="dlTicket">{t.listOption2dlTicket}</option>
			</select>
		</label>
		<label class="option-label">
			<span class="option-title"> {t.listOption10} </span>
			<!-- 1억DL, 확정가챠는 5성 전용이라 ★5로 고정해서 보여준다 -->
			<select
				value={hasRarityOption ? rarityMode : '5'}
				onchange={(e) => (rarityMode = e.currentTarget.value)}
				disabled={!hasRarityOption}
				class="option-select disabled:cursor-not-allowed disabled:opacity-50"
			>
				<option value="5">★5</option>
				<option value="4">★4</option>
				<option value="5+4grandGrail">{t.listOption10grandGrail}</option>
				<option value="all">{t.listOption3a}</option>
			</select>
		</label>
		<label class="option-label">
			<span class="option-title"> {t.listOption3} </span>
			<select bind:value={filterMode} class="option-select">
				<option value="all">{t.listOption3a}</option>
				<option value="owned">{t.listOption3b}</option>
				<option value="unowned">{t.listOption3c}</option>
			</select>
		</label>
		<label class="option-label">
			<span class="option-title"> {t.listOption4} </span>
			<select bind:value={iconSize} class="option-select">
				<option value="s">S</option>
				<option value="m">M</option>
				<option value="l">L</option>
			</select>
		</label>
		<label class="option-label">
			<span class="option-title"> {t.listOption5} </span>
			<select bind:value={leftClickMode} class="option-select">
				<option value="click">{t.listOption5a}</option>
				<option value="grail">{t.listOption5b}</option>
				<option value="grand">{t.listOption5c}</option>
			</select>
		</label>
		<label class="option-label">
			<span class="option-title"> {t.listOption6} </span>
			<select bind:value={rightClickMode} class="option-select">
				<option value="decrease">{t.listOption6a}</option>
				<option value="grail">{t.listOption6b}</option>
				<option value="grand">{t.listOption6c}</option>
			</select>
		</label>
		<label class="option-label">
			<span class="option-title"> {t.listOption7} </span>
			<select bind:value={isLimitNp} class="option-select">
				<option value={false}>{t.listOption7a}</option>
				<option value={true}>{t.listOption7b}</option>
			</select>
		</label>
		<label class="option-label">
			<span class="option-title"> {t.listOption8} </span>
			<span class="option-select flex items-center justify-center">
				<input type="checkbox" bind:checked={isDlTicketBorder} class="h-5 w-5 cursor-pointer" />
			</span>
		</label>
		<label class="option-label">
			<span class="option-title"> {t.listOption9} </span>
			<span class="option-select flex items-center justify-center">
				<input type="checkbox" bind:checked={isDestiny} class="h-5 w-5 cursor-pointer" />
			</span>
		</label>
	</div>
	<!-- 1줄: 불러오기/초기화, 2줄: 저장 버튼들(데스티니 켜면 3개가 한 줄에 균등 배치) -->
	<div class="flex flex-col gap-2 break-keep">
		<div class="flex gap-2">
			<button class="option-btn color-green flex-1" onclick={importJSONBtn}>{t.btnImport}</button>
			<button class="option-btn color-orange flex-1" onclick={resetData}>{t.btnReset}</button>
		</div>
		<div class="flex gap-2">
			{#if currentServer == 'luckyBag'}
				<button class="option-btn color-blue flex-1" onclick={() => saveAsImage('luckyBag')}>
					{t.btnSave}
				</button>
			{:else}
				<button class="option-btn color-blue flex-1" onclick={() => saveAsImage('single')}>
					{t.btnSaveSingle}
				</button>
				<button class="option-btn color-blue flex-1" onclick={() => saveAsImage('double')}>
					{t.btnSaveDouble}
				</button>
			{/if}
			{#if isDestiny}
				<button class="option-btn color-blue flex-1" onclick={saveDestinyImage}>
					{t.btnSaveDestiny}
				</button>
			{/if}
		</div>
	</div>
</div>
<input bind:this={fileInput} type="file" class="hidden" accept=".json" onchange={importJSON} />
<div
	bind:this={captureArea}
	class="relative space-y-2 rounded-xl border border-blue-200 bg-blue-50/30 p-2 transition-all duration-300 dark:border-gray-600 dark:bg-gray-700/50 {exportTargetWidth >
	0
		? ''
		: 'mx-auto'}"
	style={exportTargetWidth > 0
		? `width: ${exportTargetWidth}px; min-width: ${exportTargetWidth}px; max-width: none; margin: 0 !important;`
		: 'width: 100%;'}
>
	<div
		class="svt-list-container {currentServer === 'luckyBag'
			? exportTargetWidth > 0
				? 'grid grid-cols-2 gap-4'
				: 'grid grid-cols-1 gap-4 md:grid-cols-2'
			: 'flex flex-col gap-4'}"
	>
		{#each filteredRows as row (row.key)}
			{#if row.ids.length > 0}
				<div class="flex flex-wrap gap-2">
					<div class="relative {iconClass} shrink-0 transition-all duration-300">
						<img
							src="{base}/images/class/{getClassImageName(currentServer, row.group)}.png"
							alt={row.group}
							class="h-full w-full object-contain"
						/>
						<svg viewBox="0 0 56 56" class="pointer-events-none absolute inset-0 h-full w-full">
							<text
								x="54.5"
								y="53"
								text-anchor="end"
								fill="white"
								stroke="black"
								stroke-width="3"
								paint-order="stroke fill"
								font-family="sans-serif"
								font-weight="900"
								font-size="13"
							>
								{row.npSum}/{row.npMax}
							</text>
						</svg>
					</div>
					{#each row.ids as id, index (id)}
						{@const classFolder = svtClassMap[id]}
						{#if index === row.gapIndex}
							<!-- 5성과 4성 사이 빈 칸 하나 -->
							<div class="{iconClass} shrink-0"></div>
						{/if}
						{#if classFolder}
							<div
								class="relative {iconClass} {isDlTicketBorder && dlTicketIdSet.has(id)
									? 'ring-2 ring-red-500'
									: ''} cursor-pointer overflow-hidden rounded-md bg-gray-200 transition-all duration-300 hover:scale-105 active:scale-95 dark:bg-gray-700"
								oncontextmenu={(e) => handleRightClick(e, id)}
							>
								<img
									src={svtImageSrc(id)}
									alt="SVT {id}"
									onclick={(e) => handleLeftClick(e, id, 'npLv')}
									class="absolute inset-0 h-full w-full object-cover transition-all {svtStates.get(
										id
									)?.npLv >= 1
										? 'brightness-100'
										: 'brightness-[0.9] grayscale'}"
								/>
								{#if svtStates.get(id)?.npLv >= 1}
									<div
										class="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-1/2 bg-linear-to-t from-black/80 to-transparent"
									></div>

									{#if svtStates.get(id)?.isGrand}
										<div
											class="pointer-events-none absolute inset-0 z-5 rounded-md border-4"
											style="border-color: {grandBorderColor}"
										></div>
									{/if}

									<div class="absolute inset-x-0 bottom-0 z-10 grid h-1/2 grid-cols-3">
										<button
											class="flex h-full w-full items-end justify-center transition-colors hover:bg-white/20"
											onclick={(e) => handleLeftClick(e, id, 'isGrail')}
										>
											{#if grailTier(svtStates.get(id), svtRarityMap[id]) > 0}
												<img
													src="{base}/images/grail{grailTier(svtStates.get(id), svtRarityMap[id])}.png"
													alt="grail"
													class="w-full object-contain drop-shadow-md"
												/>
											{/if}
										</button>
										<button
											class="flex h-full w-full items-end justify-center transition-colors hover:bg-white/20"
											onclick={(e) => handleLeftClick(e, id, 'isGrand')}
										>
											{#if svtStates.get(id)?.isGrand}
												<img
													src="{base}/images/grand5.png"
													alt="grand"
													class="w-full object-contain drop-shadow-md"
												/>
											{/if}
										</button>
										<button
											class="flex h-full w-full items-end justify-center transition-colors hover:bg-white/20"
											onclick={(e) => handleLeftClick(e, id, 'npLv')}
										>
											<svg viewBox="0 0 40 40" class="w-full drop-shadow-md">
												<text
													x="50%"
													y="85%"
													text-anchor="middle"
													fill={svtStates.get(id).npLv >= 6 ? '#ef4444' : 'white'}
													stroke="black"
													stroke-width="5"
													paint-order="stroke fill"
													font-family="sans-serif"
													font-weight="900"
													font-size="40"
												>
													{svtStates.get(id).npLv}
												</text>
											</svg>
										</button>
									</div>
								{/if}
							</div>
						{/if}
					{/each}
				</div>
			{/if}
		{/each}
	</div>
	{#if isDestiny}
		<div
			bind:this={destinyCaptureArea}
			class="flex flex-col gap-3 {destinyExportWidth > 0 ? 'm-0! rounded-xl p-4' : 'mt-8'}"
			style={destinyExportWidth > 0
				? `width: ${destinyExportWidth}px; min-width: ${destinyExportWidth}px; max-width: none;`
				: ''}
		>
			{#each destinyRows as row (row[0])}
				<div class="grid grid-cols-7 justify-items-center gap-1 sm:gap-2">
					{#each row as classFolder (classFolder)}
						{@const pickedId = destinyPicks[classFolder]}
						{@const pickedState = svtStates.get(pickedId)}
						<div class="flex w-full min-w-0 flex-col items-center gap-1">
							<img
								src="{base}/images/class/{classFolder}.png"
								alt={classFolder}
								class="aspect-square w-full {destinySizeClass} object-contain"
							/>
							<button
								type="button"
								class="relative aspect-square w-full {destinySizeClass} cursor-pointer overflow-hidden rounded-md transition-all duration-300 hover:scale-105 active:scale-95 {pickedId
									? 'bg-gray-200 dark:bg-gray-700'
									: exportTargetWidth > 0 || destinyExportWidth > 0
										? 'opacity-0'
										: 'border-2 border-dashed border-gray-400 text-gray-400 dark:border-gray-500'}"
								onclick={() => openDestinyPicker(classFolder)}
							>
								{#if pickedId}
									<img
										src={svtImageSrc(pickedId)}
										alt="SVT {pickedId}"
										class="absolute inset-0 h-full w-full object-cover"
									/>
									<div
										class="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-1/2 bg-linear-to-t from-black/80 to-transparent"
									></div>
									{#if pickedState?.isGrand}
										<div
											class="pointer-events-none absolute inset-0 z-5 rounded-md border-4"
											style="border-color: {grandBorderColor}"
										></div>
									{/if}
									<div class="pointer-events-none absolute inset-x-0 bottom-0 z-10 grid h-1/2 grid-cols-3">
										<div class="flex h-full w-full items-end justify-center">
											{#if grailTier(pickedState, svtRarityMap[pickedId]) > 0}
												<img
													src="{base}/images/grail{grailTier(pickedState, svtRarityMap[pickedId])}.png"
													alt="grail"
													class="w-full object-contain drop-shadow-md"
												/>
											{/if}
										</div>
										<div class="flex h-full w-full items-end justify-center">
											{#if pickedState?.isGrand}
												<img
													src="{base}/images/grand5.png"
													alt="grand"
													class="w-full object-contain drop-shadow-md"
												/>
											{/if}
										</div>
										<div class="flex h-full w-full items-end justify-center">
											<svg viewBox="0 0 40 40" class="w-full drop-shadow-md">
												<text
													x="50%"
													y="85%"
													text-anchor="middle"
													fill={(pickedState?.npLv ?? 0) >= 6 ? '#ef4444' : 'white'}
													stroke="black"
													stroke-width="5"
													paint-order="stroke fill"
													font-family="sans-serif"
													font-weight="900"
													font-size="40"
												>
													{pickedState?.npLv ?? 0}
												</text>
											</svg>
										</div>
									</div>
								{:else}
									<span class="text-2xl leading-none">+</span>
								{/if}
							</button>
						</div>
					{/each}
				</div>
			{/each}
		</div>
	{/if}
	<div
		class="whitespace-wrap flex flex-wrap justify-start gap-x-10 p-1 text-lg font-bold text-gray-900 transition-colors dark:text-gray-100"
	>
		<div>Total NP Lv : {stats.totalNpLv}</div>
		<div>NP5 Rate : {stats.np5Ratio}%</div>
		<div>Ownership Rate : {stats.ownedRatio}%</div>
		<div>https://unic31.github.io/fgo-converter</div>
	</div>
</div>
<div class="text-right font-bold text-gray-900 transition-colors dark:text-gray-100">
	{#each splitTpl(t.credit) as part, i (i)}
		{#if part.key && creditLinks[part.key]}
			<a
				href={creditLinks[part.key].href}
				target="_blank"
				rel="noopener noreferrer"
				class="transition-colors hover:text-gray-800 hover:underline dark:hover:text-gray-300"
				>{creditLinks[part.key].label}</a
			>
		{:else}{part.text}{/if}
	{/each}
</div>
<Modal bind:isModal={isDestinyModal} header={t.destinyPick}>
	<div class="custom-scrollbar flex max-h-[50vh] flex-wrap justify-center gap-2 overflow-y-scroll p-1">
		{#each (serverServantIds.JP[destinyPickClass] ?? []).filter((id) => id <= (destinyMaxId ?? Infinity)) as id (id)}
			<button
				type="button"
				class="h-14 w-14 cursor-pointer overflow-hidden rounded-md transition-transform hover:scale-105 active:scale-95 {destinyPicks[
					destinyPickClass
				] === id
					? 'ring-2 ring-blue-500'
					: ''}"
				onclick={() => pickDestiny(id)}
			>
				<img
					src={svtImageSrc(id)}
					alt="SVT {id}"
					class="h-full w-full object-cover"
				/>
			</button>
		{/each}
	</div>
	{#snippet footer()}
		<button class="my-btn" onclick={() => pickDestiny(0)}>{t.destinyClear}</button>
	{/snippet}
</Modal>
<Modal bind:isModal={isImportConflictModal} header={t.importConflict.title}>
	{#if importPending}
		<div class="flex flex-col gap-3 text-sm">
			<div class="my-desc-font">
				{t.importConflict.desc}
			</div>
			<div class="flex gap-2">
				<button class="option-btn color-blue py-1" onclick={() => setAllImportChoices(false)}>
					{t.importConflict.allKeep}
				</button>
				<button class="option-btn color-orange py-1" onclick={() => setAllImportChoices(true)}>
					{t.importConflict.allImported}
				</button>
			</div>
			<div class="flex flex-col gap-2">
				{#each importPending.items as item (item.key)}
					{@const classFolder = svtClassMap[item.id]}
					<div class="flex items-center gap-2 rounded-lg bg-gray-100 p-2 dark:bg-gray-700">
						{#if classFolder}
							<img
								src={svtImageSrc(item.id)}
								alt="SVT {item.id}"
								class="h-10 w-10 shrink-0 rounded-md object-cover"
							/>
						{/if}
						<div class="min-w-0 flex-1 break-keep">
							{#if item.kind === 'np'}
								{fmt(t.importConflict.np, { lv: item.from })} →
								{item.to >= 1 ? fmt(t.importConflict.np, { lv: item.to }) : t.importConflict.unowned}
							{:else if item.kind === 'grail'}
								{fmt(t.importConflict.grail, { count: item.from })} →
								{item.to > 0 ? fmt(t.importConflict.grail, { count: item.to }) : t.importConflict.none}
							{:else}
								{#if item.by.length > 0}
									{#each splitTpl(t.importConflict.grandChange) as part, i (i)}
										{#if part.key === 'svt'}
											{#each item.by as otherId (otherId)}
												<img
													src={svtImageSrc(otherId)}
													alt="SVT {otherId}"
													class="mx-0.5 inline-block h-6 w-6 rounded object-cover align-middle"
												/>
											{/each}
										{:else}{part.text}{/if}
									{/each}
								{:else}
									{t.importConflict.grandRemove}
								{/if}
							{/if}
						</div>
						<div class="flex shrink-0 overflow-hidden rounded-md border border-gray-300 dark:border-gray-500">
							<button
								class="cursor-pointer px-2 py-1 {item.useImported
									? 'text-gray-500'
									: 'bg-blue-500 text-white'}"
								onclick={() => (item.useImported = false)}
							>
								{t.importConflict.keep}
							</button>
							<button
								class="cursor-pointer px-2 py-1 {item.useImported
									? 'bg-orange-500 text-white'
									: 'text-gray-500'}"
								onclick={() => (item.useImported = true)}
							>
								{t.importConflict.imported}
							</button>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}
	{#snippet footer()}
		<div class="flex gap-2">
			<button class="my-btn" onclick={cancelImport}>{t.importConflict.cancel}</button>
			<button class="my-btn" onclick={confirmImport}>{t.importConflict.apply}</button>
		</div>
	{/snippet}
</Modal>
<Modal bind:isModal={isManualModal} header={t.howtouse}>
	<div class="flex flex-col gap-2">
		<button
			class="w-full cursor-pointer rounded bg-gray-100 p-2 text-left font-bold dark:bg-gray-700"
			onclick={() => (showGuide1 = !showGuide1)}
		>
			{t.checkListGuide.step1}
			{showGuide1 ? '▲' : '▼'}
		</button>

		{#if showGuide1}
			<div class="flex flex-col gap-1 rounded border border-gray-200 p-2 dark:border-gray-700">
				<img src="{base}/images/manual3.png" class="w-full" alt="manual3" />
			</div>
		{/if}

		<button
			class="w-full cursor-pointer rounded bg-gray-100 p-2 text-left font-bold dark:bg-gray-700"
			onclick={() => (showGuide2 = !showGuide2)}
		>
			{t.checkListGuide.step2}
			{showGuide2 ? '▲' : '▼'}
		</button>

		{#if showGuide2}
			<div class="flex flex-col gap-1 rounded border border-gray-200 p-2 dark:border-gray-700">
				<img src="{base}/images/manual4.png" class="w-full" alt="manual4" />
			</div>
		{/if}
	</div>
</Modal>
{#if isLoading}
	<div class="fixed inset-0 z-100 flex items-center justify-center bg-black/60 backdrop-blur-sm">
		<div class="flex flex-col items-center rounded-xl bg-white p-8 shadow-2xl dark:bg-gray-800">
			<img src="{base}/images/etc/davinci.webp" class="w-100" alt="davinci" />
			<div class="text-xl font-bold dark:text-white">{t.imageSaving}</div>
		</div>
	</div>
{/if}

<style>
</style>
