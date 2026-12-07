// 일섭기준으로
const API_URL = 'https://api.atlasacademy.io/nice/JP';

// 나중에 다른 스킬을 발동시키는 버프. svals의 Value가 발동할 스킬 ID
const TRIGGER_BUFF_TYPES = [
	'delayFunction', // 정해진 턴이 지나면 발동 (하베트롯, 앙리마유, 아스칼리포스, 클로에수영복)
	'selfturnendFunction', // 자신의 턴이 끝날 때마다 발동 (종토리)
	'attackAfterFunction', // 공격한 뒤 발동 (만드리카르도)
	'treasureDeviceAfterFunction' // 보구를 사용한 뒤 발동 (릴리스수영복)
];

// 발동되는 스킬을 끝까지 따라가서 자신에게 일어나는 일을 찾음: 'death' | 'retreat' | 'hpLoss' | null
async function findTriggeredResult(skillId, depth = 0) {
	if (depth > 5) return null;
	const res = await fetch(`${API_URL}/skill/${skillId}`);
	if (!res.ok) {
		console.warn(`발동 스킬(ID: ${skillId}) 로드 실패`);
		return null;
	}
	const skill = await res.json();
	// 부활을 먼저 주고 즉사시키는 스킬(캐훌린)은 되살아나서 자리에 남으므로 퇴장이 아님
	const isRevived = skill.functions.some(
		(f) =>
			f.funcTargetType === 'self' &&
			f.buffs?.some((b) => b.type === 'guts' || b.type === 'gutsRatio')
	);
	if (isRevived) return null;
	let result = null;
	const nextSkillIds = [...(skill.script?.additionalSkillId ?? [])];
	for (const func of skill.functions) {
		if (func.funcTargetType === 'self') {
			if (func.funcType === 'forceInstantDeath') return 'death';
			if (func.funcType === 'moveToLastSubmember') return 'retreat';
			if (func.funcType === 'lossHp') result = 'hpLoss';
		}
		if (func.buffs?.some((b) => TRIGGER_BUFF_TYPES.includes(b.type))) {
			nextSkillIds.push(func.svals[0].Value);
		}
	}
	for (const nextId of nextSkillIds) {
		const nextResult = await findTriggeredResult(nextId, depth + 1);
		if (nextResult === 'death' || nextResult === 'retreat') return nextResult;
		result ??= nextResult;
	}
	return result;
}

// 스킬 사용 후 퇴장(자폭/후퇴)하는지 판정 (퇴장 없으면 null)
async function findLeaveEffect(skill) {
	// HP를 1만 남기는 스킬(종토리)은 이어지는 HP 감소로 그 턴에 사망
	const isHpDrained = skill.functions.some(
		(f) => f.funcType === 'lossHpPerSafe' && f.funcTargetType === 'self' && f.svals[0].Value >= 1000
	);
	for (const func of skill.functions) {
		if (!func.buffs?.some((b) => TRIGGER_BUFF_TYPES.includes(b.type))) continue;
		const result = await findTriggeredResult(func.svals[0].Value);
		if (result === 'death' || result === 'retreat') {
			return {
				type: result, // 'death'(자폭) | 'retreat'(후퇴)
				turn: func.svals[0].Turn, // 몇 번째 턴 종료에 퇴장 (onNp면 효과가 유지되는 턴)
				targetType: func.funcTargetType, // 'self'(자신) | 'ptOne'(선택한 아군)
				onNp: func.buffs.some((b) => b.type === 'treasureDeviceAfterFunction'), // 보구를 써야 퇴장
				selectIdx: func.svals[0].ActSelectIndex // 이 선택지를 골랐을 때만 해당 (선택 없으면 undefined)
			};
		}
		if (result === 'hpLoss' && isHpDrained) {
			return { type: 'death', turn: 1, targetType: 'self' };
		}
	}
	return null;
}

// 불러오기에 실패하면 에러를 던져서 변환을 중단
async function fetchJson(apiUrl) {
	const res = await fetch(apiUrl);
	if (!res.ok) throw new Error(`불러오기 실패(${res.status}): ${apiUrl}`);
	return res.json();
}

export async function fetchSvtDetails(svtList) {
	if (!svtList) return [];
	const svtPromises = svtList.map(async (svt) => {
		// 빈 자리(null)는 그대로 null 반환
		if (!svt || !svt.svtId) return null;

		const [data, ceData] = await Promise.all([
			fetchJson(`${API_URL}/svt/${svt.svtId}`),
			// 예장은 있는 경우에만. 화면 표시용이라 실패해도 변환은 계속
			svt.ceId
				? fetchJson(`${API_URL}/equip/${svt.ceId}`).catch((err) => {
						console.warn(err);
						return null;
					})
				: null
		]);

		// 서번트가 사용하는 보구, 스킬
		const activeNP = data.noblePhantasms?.find((np) => np.id === svt.tdId) || null;
		const activeSkills = await Promise.all(
			(svt.skillIds ?? []).map(async (skillId) => {
				const skill = data.skills?.find((s) => s.id === skillId);
				return skill ? { ...skill, leaveEffect: await findLeaveEffect(skill) } : null;
			})
		);

		// 보구를 쓰면 변신하는 서번트(아오코, 지킬)는 변신 후의 스킬, 보구를 미리 받아둠
		let npForm = null;
		const formId = activeNP?.functions.find((f) => f.funcType === 'transformServant')?.svals[0]
			.Value;
		if (formId) {
			const form = await fetchJson(`${API_URL}/svt/${formId}`);
			npForm = {
				activeNP: form.noblePhantasms[0],
				activeSkills: activeSkills.map(
					(skill, i) => form.skills.find((sk) => sk.num === i + 1) ?? skill
				)
			};
		}

		let svtImg;
		if (svt.limitCount <= 4) {
			svtImg = data.extraAssets?.faces?.ascension?.[Math.max(1, svt.limitCount)] || '';
		} else {
			svtImg = data.extraAssets?.faces?.costume?.[svt.limitCount] || '';
		}

		return {
			...svt,
			details: data,
			ceDetails: ceData,
			activeNP,
			activeSkills,
			npForm,
			svtImg
		};
	});
	return await Promise.all(svtPromises);
}

export async function fetchMcDetails(mcId) {
	return mcId ? fetchJson(`${API_URL}/MC/${mcId}`) : null;
}

export async function fetchWaveCount(quest) {
	if (!quest?.id) return null;
	try {
		const res = await fetch(`${API_URL}/quest/${quest.id}/${quest.phase ?? 1}`);
		if (!res.ok) return null;
		const data = await res.json();
		return Array.isArray(data.stages) && data.stages.length > 0 ? data.stages.length : null;
	} catch (err) {
		console.warn('퀘스트 웨이브 수 조회 실패(무시됨):', err);
		return null;
	}
}
