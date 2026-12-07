// 칼데아 전투 기록을 FGA 명령어로 변환
const svtSkillMap = [
	['a', 'b', 'c'],
	['d', 'e', 'f'],
	['g', 'h', 'i']
];
const masterSkill = ['j', 'k', 'l'];

export function fncConvert(actions, delegate, svtData, mcData) {
	let command = '';
	// 던전마다 몹 배치가 다르므로 시작 몹 타겟은 설정하지 않음. 스킬 쓸때만 타겟이 적이면 그것만 계산
	let currentEnemyTarget = null;
	// 서번트 교체가 있었을경우 해당 위치 미리 저장
	let swapList = delegate?.replaceMemberIndexes ? [...delegate.replaceMemberIndexes] : [];
	// 스킬에 선택 옵션이 있을 경우
	let skillSelectList = delegate?.skillActSelectSelections
		? [...delegate.skillActSelectSelections]
		: [];
	let tdTypeChangeList = delegate?.tdTypeChanges ? [...delegate.tdTypeChanges] : [];
	let frontSvtList = [svtData[0], svtData[1], svtData[2]];
	let backSvtList = [svtData[3], svtData[4], svtData[5]];

	const replaceSvt = (fieldIdx, isRetreat = false) => {
		const retreatingSvt = isRetreat ? frontSvtList[fieldIdx] : null;
		const nextIdx = backSvtList.findIndex((b) => b !== null && b !== undefined);

		if (nextIdx !== -1) {
			frontSvtList[fieldIdx] = backSvtList[nextIdx];
			backSvtList[nextIdx] = null;
		} else {
			frontSvtList[fieldIdx] = null;
		}

		let newBackList = backSvtList.filter((b) => b !== null && b !== undefined);
		if (isRetreat) newBackList.push(retreatingSvt);
		while (newBackList.length < 3) newBackList.push(null);
		backSvtList = newBackList;
	};

	// 아군을 골라야 하는 스킬인지 판별
	// 대상에 따라 효과가 갈라지는 스킬은 functions가 비어 있어 condBranchSkillInfo로 확인 (하산사바흐 2스킬)
	const isPtOneTargetingSkill = (skillObj) => {
		if (!skillObj) return false;
		// ptOne: 아군 1명, ptOneOther: 선택한 아군을 제외한 아군 (아군 선택은 똑같이 필요)
		if (skillObj.functions?.some((f) => ['ptOne', 'ptOneOther'].includes(f.funcTargetType)))
			return true;
		if (skillObj.script?.condBranchSkillInfo?.length > 0) return true;
		return false;
	};

	actions.forEach((action) => {
		let enemyTargetCmd = '';
		if (action.type === 'skill') {
			// 타겟검사
			let needsEnemyTarget = false;
			if (action.svt === undefined && mcData) {
				const skillData = mcData.skills[action.skill];
				needsEnemyTarget = skillData?.functions?.some((f) => f.funcTargetType === 'enemy');
			} else {
				const svtInfo = frontSvtList[action.svt];
				if (svtInfo?.details?.skills && svtInfo?.activeSkills) {
					const latestSkill = svtInfo.activeSkills[action.skill];
					needsEnemyTarget = latestSkill?.functions?.some((f) => f.funcTargetType === 'enemy');
				}
			}
			// 타겟이 있거나 타겟 바꼈으면 커맨드 추가
			if (
				needsEnemyTarget &&
				action.options?.enemyTarget !== undefined &&
				action.options.enemyTarget !== currentEnemyTarget
			) {
				currentEnemyTarget = action.options.enemyTarget;
				enemyTargetCmd = `t${3 - currentEnemyTarget}`;
			}

			// 스킬커맨드생성
			let skillActionCmd = '';
			if (action.svt === undefined && mcData) {
				// 마스터 스킬
				const skillData = mcData.skills[action.skill];
				const isOrderChange = skillData.functions.some((f) => f.funcType === 'replaceMember');
				const isTargeting = isPtOneTargetingSkill(skillData);

				if (isOrderChange && swapList.length > 0) {
					const swap = swapList.shift();
					const fieldIdx = swap[0];
					const backupIdx = swap[1];

					let relativeBackupIdx = 0;
					for (let i = 0; i <= backupIdx; i++) {
						if (backSvtList[i] !== null && backSvtList[i] !== undefined) {
							relativeBackupIdx++;
						}
					}

					skillActionCmd += `x${fieldIdx + 1}${relativeBackupIdx}`;

					const temp = frontSvtList[fieldIdx];
					frontSvtList[fieldIdx] = backSvtList[backupIdx];
					backSvtList[backupIdx] = temp;
				} else {
					skillActionCmd += masterSkill[action.skill];
					if (isTargeting && action.options?.playerTarget !== undefined) {
						skillActionCmd += action.options.playerTarget + 1;
					}
				}
			} else {
				// 서번트 스킬
				const svtInfo = frontSvtList[action.svt];
				if (svtInfo?.details?.skills) {
					const latestSkill = svtInfo.activeSkills[action.skill];
					const isTargeting = isPtOneTargetingSkill(latestSkill);

					let skillCmd = svtSkillMap[action.svt][action.skill];
					let optionCmd = '';
					let choiceIdx;
					let targetCmd =
						isTargeting && action.options?.playerTarget !== undefined
							? (action.options.playerTarget + 1).toString()
							: '';

					if (latestSkill?.script?.SelectAddInfo) {
						const optionCount = latestSkill.script.SelectAddInfo[0]?.btn?.length || 0;
						if (optionCount > 0) {
							choiceIdx = skillSelectList.shift();
							if (choiceIdx !== undefined) {
								const options = [];
								const alphabet = ['A', 'B', 'C', 'D', 'E'];
								for (let i = 0; i < optionCount; i++) {
									options.push(`[Ch${optionCount}${alphabet[i]}]`);
								}
								optionCmd = options[choiceIdx] || '';
							}
						}
					}

					// 자폭/후퇴 예약. 자리가 아니라 서번트에게 기록해서 교체돼도 따라감
					const leave = latestSkill?.leave;
					if (leave && (leave.selectIdx === undefined || leave.selectIdx === choiceIdx)) {
						if (leave.onNp) {
							svtInfo.npLeaveTurn = leave.turn;
						} else {
							const leaveSvt =
								leave.targetType === 'ptOne' ? frontSvtList[action.options?.playerTarget] : svtInfo;
							if (leaveSvt && !(leaveSvt.leave?.turn < leave.turn)) {
								leaveSvt.leave = { type: leave.type, turn: leave.turn };
							}
						}
					}

					// 보구가 바뀌는 스킬 (단일인지 광역/보조인지에 따라 적 타겟 지정이 달라짐)
					const funcs = latestSkill?.functions ?? [];
					// 효과 이름의 순서 = 게임의 선택값(1, 2, 3) = tdTypeChangeIDs의 순서
					const tdChangeTypes = ['tdTypeChangeArts', 'tdTypeChangeBuster', 'tdTypeChangeQuick'];
					const changeFuncs = funcs.filter((f) =>
						f.buffs?.some((b) => tdChangeTypes.includes(b.type))
					);
					if (changeFuncs.length > 0) {
						let changeType; // 바뀔 보구 번호. 0이면 원래 보구
						if (funcs.some((f) => f.buffs?.some((b) => b.type === 'tdTypeChange'))) {
							// 보구를 고르는 창이 뜨는 스킬 (에미야, BB두바이, 어린슈)
							changeType = tdTypeChangeList.shift();
							if (changeType !== undefined) {
								// 타깃선택 스킬은 아니지만 옵션 붙이는 용도로 targetCmd 변수 사용
								// 선택지가 3개인 스킬과 2개인 스킬은 누르는 위치가 다름
								const typeMap =
									changeFuncs.length === 3 ? { 1: '2', 2: '3', 3: '1' } : { 1: '7', 2: '8' };
								targetCmd = typeMap[changeType] || '';
							}
						} else if (choiceIdx !== undefined) {
							// 스킬 선택지에 따라 바뀌는 스킬 (시키수영복, UDK 바게스트)
							const changeFunc = changeFuncs.find((f) => f.svals[0].ActSelectIndex === choiceIdx);
							changeType = tdChangeTypes.indexOf(changeFunc?.buffs[0].type) + 1;
						}

						if (changeType !== undefined) {
							const newNpId = changeType
								? svtInfo.activeNP?.script?.tdTypeChangeIDs?.[changeType - 1]
								: svtInfo.tdId;
							const newNP = svtInfo.details.noblePhantasms?.find((np) => np.id === newNpId);
							if (newNP) {
								svtInfo.activeNP = newNP;
								// 효과가 유지되는 턴 (-1이면 영구)
								svtInfo.npChangeTurn = changeFuncs[0].svals[0].Turn;
							}
						}
					}

					// 변신하면서 단일 <-> 광역 보구가 바뀌는 스킬 (프톨레마이오스, 멜루진)
					if (funcs.some((f) => f.funcType === 'transformServant')) {
						const isSingle = (np) => np?.effectFlags?.includes('attackEnemyOne');
						const newNP = svtInfo.details.noblePhantasms?.find(
							(np) => isSingle(np) !== isSingle(svtInfo.activeNP)
						);
						if (newNP) {
							svtInfo.activeNP = newNP;
							// 변신 후의 스킬로 교체 (멜루진은 다시 써도 변신하지 않음)
							const newSkill = svtInfo.details.skills.find(
								(sk) => sk.num === latestSkill.num && sk.id !== latestSkill.id
							);
							if (newSkill) svtInfo.activeSkills[action.skill] = newSkill;
						}
					}

					if (optionCmd && targetCmd) {
						skillActionCmd += `${skillCmd}(${optionCmd}${targetCmd})`;
					} else {
						skillActionCmd += skillCmd + optionCmd + targetCmd;
					}
				}
			}
			command += enemyTargetCmd + skillActionCmd;
		} else if (action.type === 'attack') {
			// 타겟검사
			let needsEnemyTarget = false;
			action.attacks.forEach((atk) => {
				if (!atk.isTD) {
					needsEnemyTarget = true;
				} else {
					const svtInfo = frontSvtList[atk.svt];
					if (svtInfo?.activeNP?.effectFlags?.includes('attackEnemyOne')) {
						needsEnemyTarget = true;
					}
				}
			});
			// 타겟이 있거나 타겟 바꼈으면 커맨드 추가
			if (
				needsEnemyTarget &&
				action.options?.enemyTarget !== undefined &&
				action.options.enemyTarget !== currentEnemyTarget
			) {
				currentEnemyTarget = action.options.enemyTarget;
				enemyTargetCmd = `t${3 - currentEnemyTarget}`;
			}

			// 공격커맨드생성
			let atkCnt = 0; // 보구 전 평타 횟수
			let npCommand = ''; // 보구 커맨드 문자열
			let attackActionCmd = '';

			action.attacks.forEach((atk) => {
				if (!atk.isTD) {
					// 보구를 안 썼을 때만 평타 횟수 추가
					if (npCommand === '') atkCnt++;
				} else {
					npCommand += atk.svt + 4;
					const svtInfo = frontSvtList[atk.svt];
					const currentNP = svtInfo?.activeNP;

					// 자폭 (보구 자체의 효과이거나, 스킬로 걸어둔 '보구 사용 후 즉사')
					if (
						svtInfo?.npLeaveTurn > 0 ||
						currentNP?.functions?.some(
							(func) => func.funcType === 'forceInstantDeath' && func.funcTargetType === 'self'
						)
					) {
						// 뇨보는 보구 두번 사용시 사망
						if (svtInfo.svtId === 605200) {
							svtInfo.npUseCnt = (svtInfo.npUseCnt ?? 0) + 1;
						}
						if (svtInfo.svtId !== 605200 || svtInfo.npUseCnt >= 2) {
							replaceSvt(atk.svt, false);
						}
					}
					// 진궁으로 발사
					else if (
						currentNP?.functions?.some(
							(func) =>
								func.funcType === 'forceInstantDeath' &&
								func.funcTargetType === 'ptSelfAnotherFirst'
						)
					) {
						// 자신을 제외한 가장 왼쪽(0번부터) 서번트 희생
						for (let i = 0; i < 3; i++) {
							if (i !== atk.svt && frontSvtList[i]) {
								replaceSvt(i, false);
								break;
							}
						}
					}
					// 후퇴
					else if (
						currentNP?.functions?.some(
							(func) => func.funcType === 'moveToLastSubmember' && func.funcTargetType === 'self'
						)
					) {
						replaceSvt(atk.svt, true);
					}

					// 보구 사용 후 변신
					if (svtInfo?.npForm) {
						Object.assign(svtInfo, svtInfo.npForm);
						delete svtInfo.npForm;
					}
				}
			});
			if (atkCnt > 0 && atkCnt < 3) {
				attackActionCmd += `n${atkCnt}`;
			}
			attackActionCmd += npCommand;
			attackActionCmd += ',#,';
			command += enemyTargetCmd + attackActionCmd;

			// 턴 종료시(attack 후) 전열 서번트들의 남은 턴을 줄이고, 다 된 서번트는 퇴장
			frontSvtList.forEach((svt, idx) => {
				if (svt?.npLeaveTurn > 0) svt.npLeaveTurn -= 1;
				// 바뀐 보구의 유지 턴이 끝나면 원래 보구로
				if (svt?.npChangeTurn > 0 && --svt.npChangeTurn === 0) {
					svt.activeNP = svt.details.noblePhantasms.find((np) => np.id === svt.tdId);
				}
				if (!svt?.leave) return;
				svt.leave.turn -= 1;
				if (svt.leave.turn <= 0) {
					const isRetreat = svt.leave.type === 'retreat';
					delete svt.leave;
					replaceSvt(idx, isRetreat);
				}
			});
		}
	});
	if (command.endsWith(',#,')) {
		command = command.slice(0, -3);
	}
	return command;
}
