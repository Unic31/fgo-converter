// 칼데아 전투 기록을 FGA 명령어로 변환
const SVT_SKILL_CMDS = [
	['a', 'b', 'c'],
	['d', 'e', 'f'],
	['g', 'h', 'i']
];
const MASTER_SKILL_CMDS = ['j', 'k', 'l'];
// 효과 이름의 순서 = 게임의 선택값(1, 2, 3) = tdTypeChangeIDs의 순서
const TD_CHANGE_TYPES = ['tdTypeChangeArts', 'tdTypeChangeBuster', 'tdTypeChangeQuick'];

export function convertToFga(actions, delegate, svtData, mcData) {
	// ---------- 전투 상태 ----------
	let frontSvtList = [svtData[0], svtData[1], svtData[2]];
	let backSvtList = [svtData[3], svtData[4], svtData[5]];
	// 던전마다 몹 배치가 다르므로 시작 몹 타겟은 설정하지 않음
	let currentEnemyTarget = null;
	// 전투 중 선택한 값들. 사용한 순서대로 하나씩 꺼내 씀
	const swapList = [...(delegate?.replaceMemberIndexes ?? [])]; // 오더 체인지 [전열, 후열]
	const skillSelectList = [...(delegate?.skillActSelectSelections ?? [])]; // 스킬 선택지
	const tdTypeChangeList = [...(delegate?.tdTypeChanges ?? [])]; // 보구 타입 선택

	// ---------- 공통 ----------
	// 전열 서번트를 내보내고 후열의 첫 서번트를 투입. 후퇴면 후열 맨 뒤로 보냄
	function replaceSvt(fieldIdx, isRetreat) {
		const leavingSvt = frontSvtList[fieldIdx];
		const nextSvt = backSvtList.find(Boolean) ?? null;
		frontSvtList[fieldIdx] = nextSvt;

		backSvtList = backSvtList.filter((svt) => svt && svt !== nextSvt);
		if (isRetreat) backSvtList.push(leavingSvt);
		while (backSvtList.length < 3) backSvtList.push(null);
	}

	// 적 타겟이 필요하고 이전과 달라졌을 때만 타겟 명령(t1~t3)을 만듦
	function buildEnemyTargetCmd(needsEnemyTarget, enemyTarget) {
		if (!needsEnemyTarget || enemyTarget === undefined || enemyTarget === currentEnemyTarget) {
			return '';
		}
		currentEnemyTarget = enemyTarget;
		return `t${3 - enemyTarget}`;
	}

	const targetsEnemy = (skill) => !!skill?.functions?.some((f) => f.funcTargetType === 'enemy');

	// 아군을 골라야 하는 스킬인지 판별
	// ptOne: 아군 1명, ptOneOther: 선택한 아군을 제외한 아군 (아군 선택은 똑같이 필요)
	// 대상에 따라 효과가 갈라지는 스킬은 functions가 비어 있어 condBranchSkillInfo로 확인 (하산사바흐 2스킬)
	const targetsAlly = (skill) =>
		!!skill?.functions?.some((f) => ['ptOne', 'ptOneOther'].includes(f.funcTargetType)) ||
		skill?.script?.condBranchSkillInfo?.length > 0;

	// ---------- 스킬 효과 ----------
	// 자폭/후퇴 예약. 자리가 아니라 서번트에게 기록해서 교체돼도 따라감
	function applyLeaveBySkill(svt, skill, choiceIdx, playerTarget) {
		const effect = skill?.leaveEffect;
		if (!effect || (effect.selectIdx !== undefined && effect.selectIdx !== choiceIdx)) return;

		if (effect.onNp) {
			svt.npLeaveTurn = effect.turn;
			return;
		}
		const leavingSvt = effect.targetType === 'ptOne' ? frontSvtList[playerTarget] : svt;
		// 이미 더 빨리 퇴장할 예정이면 그대로 둠
		if (leavingSvt && !(leavingSvt.leaveReserve?.turn < effect.turn)) {
			leavingSvt.leaveReserve = { type: effect.type, turn: effect.turn };
		}
	}

	// 보구가 바뀌는 스킬 (단일인지 광역/보조인지에 따라 적 타겟 지정이 달라짐)
	// 보구 선택 버튼을 눌러야 하는 스킬이면 그 위치를 반환
	function applyNpChangeBySkill(svt, skill, choiceIdx) {
		const funcs = skill?.functions ?? [];
		const changeFuncs = funcs.filter((f) => f.buffs?.some((b) => TD_CHANGE_TYPES.includes(b.type)));
		if (changeFuncs.length === 0) return;

		let changeType; // 바뀔 보구 번호. 0이면 원래 보구
		let buttonCmd;
		if (funcs.some((f) => f.buffs?.some((b) => b.type === 'tdTypeChange'))) {
			// 보구를 고르는 창이 뜨는 스킬 (에미야, BB두바이, 어린슈)
			changeType = tdTypeChangeList.shift();
			if (changeType !== undefined) {
				// 선택지가 3개인 스킬과 2개인 스킬은 누르는 위치가 다름
				const buttonMap =
					changeFuncs.length === 3 ? { 1: '2', 2: '3', 3: '1' } : { 1: '7', 2: '8' };
				buttonCmd = buttonMap[changeType] || '';
			}
		} else if (choiceIdx !== undefined) {
			// 스킬 선택지에 따라 바뀌는 스킬 (시키수영복, UDK 바게스트)
			const changeFunc = changeFuncs.find((f) => f.svals[0].ActSelectIndex === choiceIdx);
			changeType = TD_CHANGE_TYPES.indexOf(changeFunc?.buffs[0].type) + 1;
		}

		if (changeType !== undefined) {
			const newNpId = changeType
				? svt.activeNP?.script?.tdTypeChangeIDs?.[changeType - 1]
				: svt.tdId;
			const newNP = svt.details.noblePhantasms?.find((np) => np.id === newNpId);
			if (newNP) {
				svt.activeNP = newNP;
				svt.npChangeTurn = changeFuncs[0].svals[0].Turn; // 효과가 유지되는 턴 (-1이면 영구)
			}
		}
		return buttonCmd;
	}

	// 변신하면서 단일 <-> 광역 보구가 바뀌는 스킬 (프톨레마이오스, 멜루진)
	function applyTransformBySkill(svt, skill, slot) {
		if (!skill?.functions?.some((f) => f.funcType === 'transformServant')) return;

		const isSingle = (np) => np?.effectFlags?.includes('attackEnemyOne');
		const newNP = svt.details.noblePhantasms?.find((np) => isSingle(np) !== isSingle(svt.activeNP));
		if (!newNP) return;
		svt.activeNP = newNP;
		// 변신 후의 스킬로 교체 (멜루진은 다시 써도 변신하지 않음)
		const newSkill = svt.details.skills.find((s) => s.num === skill.num && s.id !== skill.id);
		if (newSkill) svt.activeSkills[slot] = newSkill;
	}

	// ---------- 보구 효과 ----------
	function applyLeaveByNp(fieldIdx) {
		const svt = frontSvtList[fieldIdx];
		const hasNpFunc = (funcType, targetType) =>
			svt?.activeNP?.functions?.some(
				(f) => f.funcType === funcType && f.funcTargetType === targetType
			);

		// 자폭 (보구 자체의 효과이거나, 스킬로 걸어둔 '보구 사용 후 즉사')
		if (svt?.npLeaveTurn > 0 || hasNpFunc('forceInstantDeath', 'self')) {
			// 뇨보는 보구 두번 사용시 사망
			if (svt.svtId === 605200) {
				svt.npUseCnt = (svt.npUseCnt ?? 0) + 1;
				if (svt.npUseCnt < 2) return;
			}
			replaceSvt(fieldIdx, false);
		}
		// 진궁: 자신을 제외한 가장 왼쪽 서번트 희생
		else if (hasNpFunc('forceInstantDeath', 'ptSelfAnotherFirst')) {
			const sacrificeIdx = frontSvtList.findIndex((other, i) => i !== fieldIdx && other);
			if (sacrificeIdx !== -1) replaceSvt(sacrificeIdx, false);
		}
		// 후퇴
		else if (hasNpFunc('moveToLastSubmember', 'self')) {
			replaceSvt(fieldIdx, true);
		}
	}

	// 보구 사용 후 변신 (아오코, 지킬)
	function applyTransformByNp(svt) {
		if (!svt?.npForm) return;
		Object.assign(svt, svt.npForm);
		delete svt.npForm;
	}

	// ---------- 행동별 변환 ----------
	function convertSkill(action) {
		const svt = frontSvtList[action.svt];
		if (!svt?.details?.skills) return '';
		const skill = svt.activeSkills[action.skill];
		const { playerTarget, enemyTarget } = action.options ?? {};
		const enemyTargetCmd = buildEnemyTargetCmd(targetsEnemy(skill), enemyTarget);

		// 선택지가 있는 스킬: [Ch2A] 형태
		let choiceIdx;
		let optionCmd = '';
		const optionCnt = skill?.script?.SelectAddInfo?.[0]?.btn?.length ?? 0;
		if (optionCnt > 0) {
			choiceIdx = skillSelectList.shift();
			if (choiceIdx < optionCnt && 'ABCDE'[choiceIdx]) {
				optionCmd = `[Ch${optionCnt}${'ABCDE'[choiceIdx]}]`;
			}
		}

		let targetCmd =
			targetsAlly(skill) && playerTarget !== undefined ? String(playerTarget + 1) : '';

		applyLeaveBySkill(svt, skill, choiceIdx, playerTarget);
		// 보구 선택 버튼은 대상 지정과 같은 자리에 붙임
		targetCmd = applyNpChangeBySkill(svt, skill, choiceIdx) ?? targetCmd;
		applyTransformBySkill(svt, skill, action.skill);

		const skillCmd = SVT_SKILL_CMDS[action.svt][action.skill];
		if (optionCmd && targetCmd) return `${enemyTargetCmd}${skillCmd}(${optionCmd}${targetCmd})`;
		return enemyTargetCmd + skillCmd + optionCmd + targetCmd;
	}

	function convertMasterSkill(action) {
		if (!mcData) return '';
		const skill = mcData.skills[action.skill];
		const { playerTarget, enemyTarget } = action.options ?? {};
		const enemyTargetCmd = buildEnemyTargetCmd(targetsEnemy(skill), enemyTarget);

		// 오더 체인지: x + 전열 번호 + 남아있는 후열 중 몇 번째인지
		if (skill.functions.some((f) => f.funcType === 'replaceMember') && swapList.length > 0) {
			const [fieldIdx, backupIdx] = swapList.shift();
			const backupNo = backSvtList.slice(0, backupIdx + 1).filter(Boolean).length;
			[frontSvtList[fieldIdx], backSvtList[backupIdx]] = [
				backSvtList[backupIdx],
				frontSvtList[fieldIdx]
			];
			return `${enemyTargetCmd}x${fieldIdx + 1}${backupNo}`;
		}

		const targetCmd =
			targetsAlly(skill) && playerTarget !== undefined ? String(playerTarget + 1) : '';
		return enemyTargetCmd + MASTER_SKILL_CMDS[action.skill] + targetCmd;
	}

	function convertAttack(action) {
		// 평타가 있거나 단일 보구가 있으면 적 타겟 필요
		const needsEnemyTarget = action.attacks.some(
			(atk) => !atk.isTD || frontSvtList[atk.svt]?.activeNP?.effectFlags?.includes('attackEnemyOne')
		);
		const enemyTargetCmd = buildEnemyTargetCmd(needsEnemyTarget, action.options?.enemyTarget);

		let cardCnt = 0; // 보구 전 평타 횟수
		let npCmd = '';
		for (const atk of action.attacks) {
			if (!atk.isTD) {
				if (npCmd === '') cardCnt++;
				continue;
			}
			npCmd += atk.svt + 4;
			const svt = frontSvtList[atk.svt];
			applyLeaveByNp(atk.svt);
			applyTransformByNp(svt);
		}
		const cardCmd = cardCnt > 0 && cardCnt < 3 ? `n${cardCnt}` : '';
		return `${enemyTargetCmd}${cardCmd}${npCmd},#,`;
	}

	// 턴 종료(공격 후): 전열 서번트들의 남은 턴을 줄이고, 다 된 효과를 처리
	function endTurn() {
		frontSvtList.forEach((svt, fieldIdx) => {
			if (!svt) return;
			if (svt.npLeaveTurn > 0) svt.npLeaveTurn -= 1;
			// 바뀐 보구의 유지 턴이 끝나면 원래 보구로
			if (svt.npChangeTurn > 0 && --svt.npChangeTurn === 0) {
				svt.activeNP = svt.details.noblePhantasms.find((np) => np.id === svt.tdId);
			}
			if (svt.leaveReserve && --svt.leaveReserve.turn <= 0) {
				const isRetreat = svt.leaveReserve.type === 'retreat';
				delete svt.leaveReserve;
				replaceSvt(fieldIdx, isRetreat);
			}
		});
	}

	// ---------- 실행 ----------
	let command = '';
	for (const action of actions) {
		if (action.type === 'attack') {
			command += convertAttack(action);
			endTurn();
		} else if (action.type === 'skill') {
			command += action.svt === undefined ? convertMasterSkill(action) : convertSkill(action);
		}
	}
	return command.replace(/,#,$/, '');
}
