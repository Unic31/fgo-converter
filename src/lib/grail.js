const GRAIL_COUNTS = {
	5: { lv100: 5, lv120: 15 },
	4: { lv100: 7, lv120: 17 }
};

export const getGrailCounts = (rarity) => GRAIL_COUNTS[rarity] ?? GRAIL_COUNTS[5];

// svt_data[id].grail 은 성배 사용 개수(선택 필드, 없으면 0).
// 예전 데이터에는 개수 없이 isGrail: true 만 있으므로, grail 이 없을 때만 isGrail 을 Lv100 개수로 본다.
export function getGrail(state, rarity) {
	const n = Math.trunc(Number(state?.grail));
	if (Number.isFinite(n) && n > 0) return n;
	return state?.isGrail ? getGrailCounts(rarity).lv100 : 0;
}

// 표시 단계: 0(없음) / 100 / 120
export function grailTier(state, rarity) {
	const n = getGrail(state, rarity);
	const { lv100, lv120 } = getGrailCounts(rarity);
	if (n >= lv120) return 120;
	if (n >= lv100) return 100;
	return 0;
}
