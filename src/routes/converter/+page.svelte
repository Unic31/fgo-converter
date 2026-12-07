<script>
	import { browser, dev } from '$app/environment';
	import pako from 'pako';
	import { base } from '$app/paths';
	import { globalState } from '$lib/globalState.svelte.js';
	import { i18n } from '$lib/i18n.js';
	import { devUrls } from '$lib/devUrls.js';
	let t = $derived(i18n[globalState.language] || i18n['KR']);
	import Modal from '$lib/components/modal.svelte';

	let isLoading = $state(false);
	let url = $state('');
	let decodedData = $state(null);
	let fgaCommand = $state('');
	// 턴 구분자(,#,) on/off 상태. index i는 commandSegments[i]와 [i+1] 사이의 구분자.
	let turnSeparatorStates = $state([]);
	let commandSegments = $derived(fgaCommand ? fgaCommand.split(',#,') : []);
	let finalCommand = $derived(
		commandSegments.reduce((acc, seg, i) => {
			if (i === 0) return seg;
			return acc + (turnSeparatorStates[i - 1] ? ',#,' : ',') + seg;
		}, '')
	);
	// 웨이브 수. null이면 알 수 없음(조회 실패 등)은 기존처럼 다음 웨이브 기본값
	let waveCount = $state(null);
	// 웨이브가 1개뿐인 퀘스트(관위전, 레이드 등)는 다음 웨이브로 갈 일이 없으므로 항상 동일 웨이브 다음턴(,)
	let isSingleWave = $derived(waveCount === 1);
	// 턴 전환 횟수(구분자 개수)가 웨이브 전환 횟수(웨이브 수 - 1)와 같으면 동일 웨이브가 없음(,#,)
	let isAllNextWave = $derived(
		waveCount !== null && waveCount > 1 && commandSegments.length - 1 === waveCount - 1
	);
	// 구분자 상태가 정해져 있어 토글할 수 없는 경우
	let isSeparatorLocked = $derived(isSingleWave || isAllNextWave);
	// 웨이브가 2개 이상이고 턴 전환 횟수가 웨이브 수 - 1 과 다르면, 같은 웨이브 다음 턴(,)이 섞여 있을 수 있어
	// 구분자를 직접 확인하라는 경고를 띄운다. 웨이브 1개(관위전, 레이드)와 턴 전환이 없는 경우는 제외.
	let waveWarning = $derived.by(() => {
		const turns = commandSegments.length - 1;
		if (waveCount === null || waveCount <= 1 || turns < 1 || turns === waveCount - 1) return '';
		return t.waveWarnMixed.replace('{waves}', waveCount).replace('{turns}', turns);
	});
	$effect(() => {
		turnSeparatorStates =
			commandSegments.length > 0 ? new Array(commandSegments.length - 1).fill(!isSingleWave) : [];
	});
	function toggleTurnSeparator(idx) {
		if (isSeparatorLocked) return;
		turnSeparatorStates[idx] = !turnSeparatorStates[idx];
	}
	let svtData = $state([]);
	let mcData = $state(null);
	let errorText = $state('');
	let isWarningsModal = $state(false);
	let isManualModal = $state(false);
	const emptySvtList = ['Jeanne', 'Tomoe', 'Meltryllis', 'Mari', 'Tenochtitlan', 'Ereshkigal'];
	let showGuide1 = $state(false);
	let showGuide2 = $state(false);

	const svtSkillMap = [
		['a', 'b', 'c'],
		['d', 'e', 'f'],
		['g', 'h', 'i']
	];
	const masterSkill = ['j', 'k', 'l'];
	$effect(() => {
		if (browser) {
			if (isManualModal || isWarningsModal) {
				document.body.style.overflow = 'hidden';
				document.documentElement.style.overflow = 'hidden';
			} else {
				document.body.style.overflow = '';
				document.documentElement.style.overflow = '';
			}
		}
	});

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
		const res = await fetch(`https://api.atlasacademy.io/nice/JP/skill/${skillId}`);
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
	async function findSkillLeave(skill) {
		// HP를 1만 남기는 스킬(종토리)은 이어지는 HP 감소로 그 턴에 사망
		const isHpDrained = skill.functions.some(
			(f) =>
				f.funcType === 'lossHpPerSafe' && f.funcTargetType === 'self' && f.svals[0].Value >= 1000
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

	async function fetchSvtDetails(svtList) {
		if (!svtList) return [];
		const svtPromises = svtList.map(async (svt) => {
			// 빈 자리(null)는 그대로 null 반환
			if (!svt || !svt.svtId) return null;

			const [data, ceData] = await Promise.all([
				fetchJson(`https://api.atlasacademy.io/nice/JP/svt/${svt.svtId}`),
				// 예장은 있는 경우에만. 화면 표시용이라 실패해도 변환은 계속
				svt.ceId
					? fetchJson(`https://api.atlasacademy.io/nice/JP/equip/${svt.ceId}`).catch((err) => {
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
					return skill ? { ...skill, leave: await findSkillLeave(skill) } : null;
				})
			);

			// 보구를 쓰면 변신하는 서번트(아오코, 지킬)는 변신 후의 스킬·보구를 미리 받아둠
			let npForm = null;
			const formId = activeNP?.functions.find((f) => f.funcType === 'transformServant')?.svals[0]
				.Value;
			if (formId) {
				const form = await fetchJson(`https://api.atlasacademy.io/nice/JP/svt/${formId}`);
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

	async function fetchWaveCount(quest) {
		if (!quest?.id) return null;
		try {
			const res = await fetch(
				`https://api.atlasacademy.io/nice/JP/quest/${quest.id}/${quest.phase ?? 1}`
			);
			if (!res.ok) return null;
			const data = await res.json();
			return Array.isArray(data.stages) && data.stages.length > 0 ? data.stages.length : null;
		} catch (err) {
			console.warn('퀘스트 웨이브 수 조회 실패(무시됨):', err);
			return null;
		}
	}

	async function fncConvertBtn() {
		try {
			waveCount = null;
			decodedData = null;
			fgaCommand = '';
			svtData = [];
			mcData = null;
			isLoading = true;
			errorText = '';

			const urlObj = new URL(url.trim());
			const dataParam = urlObj.searchParams.get('data');

			// url에 data 없으면
			if (!dataParam) {
				errorText = t.error1;
				return;
			}

			// 맨 앞의 압축 방식 표시 글자(G, D, Z)를 떼고, URL용 base64를 원래 문자로 되돌림
			const base64 = dataParam
				.replace(/^[GDZ]/, '')
				.replace(/-/g, '+')
				.replace(/_/g, '/');
			const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
			decodedData = JSON.parse(pako.inflate(bytes, { to: 'string' }));

			const mcId = decodedData.team?.mysticCode?.mysticCodeId;
			[mcData, svtData, waveCount] = await Promise.all([
				mcId ? fetchJson(`https://api.atlasacademy.io/nice/JP/MC/${mcId}`) : null,
				fetchSvtDetails([...decodedData.team.onFieldSvts, ...decodedData.team.backupSvts]),
				fetchWaveCount(decodedData.quest)
			]);
			fgaCommand = fncConvert(decodedData.actions, decodedData.delegate);
			if (!dev) {
				fetch('https://fgo.uenic31.workers.dev/api/count', {
					method: 'POST'
				}).catch((err) => {
					console.warn('카운트 API 호출 실패(무시됨):', err);
				});
			}
		} catch (err) {
			console.error('fncConvertBtn:', err);
			// 링크를 해독했다면 그 뒤의 실패는 데이터 불러오기·변환 문제
			errorText = decodedData ? t.errorLoad : t.error1;
			decodedData = null;
		} finally {
			isLoading = false;
		}
	}

	function fncConvert(actions, delegate) {
		if (actions.length <= 0) {
			alert(t.noBattleData);
			return '';
		}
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
									leave.targetType === 'ptOne'
										? frontSvtList[action.options?.playerTarget]
										: svtInfo;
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

	function copyToClipboard(json) {
		if (!decodedData) return;

		// 텍스트로 변환 (들여쓰기 2칸 적용)
		const text = JSON.stringify(json, null, 2);

		// 브라우저 클립보드 API 호출
		navigator.clipboard
			.writeText(text)
			.then(() => {
				alert('데이터가 복사되었습니다');
			})
			.catch((err) => {
				console.error('복사 실패:', err);
			});
	}
	
</script>

<svelte:head>
	<title>페그오 컨버터 (FGO Converter)</title>
	<meta
		name="description"
		content="칼데아앱(Chaldea)의 공유 URL을 폰닉(FGA)용 커맨드로 변환합니다."
	/>
	<meta name="keywords" content="페그오 컨버터, FGO Converter, 칼데아, FGA, 폰닉, 변환기" />

	<meta property="og:title" content="페그오 컨버터 (FGO Converter)" />
	<meta
		property="og:description"
		content="칼데아앱(Chaldea)의 공유 URL을 폰닉(FGA)용 커맨드로 변환합니다."
	/>
	<meta property="og:url" content="https://unic31.github.io/fgo-converter/" />

	<meta property="og:type" content="website" />
	<meta
		property="og:image"
		content="https://unic31.github.io/fgo-converter/images/etc/nunnos.png"
	/>
</svelte:head>

<div class="grid w-full grid-cols-[1fr_auto] grid-rows-[1fr_auto] gap-x-3 gap-y-2">
	<h1 class="col-start-1 row-start-1 flex">
		<span class="my-font self-end text-3xl leading-none">FGO Converter</span>
	</h1>

	<div class="col-span-2 row-start-2 self-start md:col-span-1 md:col-start-1">
		<span class="my-desc-font">{t.desc}</span>
		<button class="my-btn" onclick={() => (isManualModal = !isManualModal)}>
			{t.howtouse}
		</button>
	</div>

	<div
		class="col-start-2 row-start-1 max-h-30 min-h-20 max-w-30 min-w-20 cursor-pointer self-end transition-transform hover:scale-105 active:scale-90 md:row-span-2 md:self-end"
		onclick={() => globalState.toggleDarkMode()}
	>
		<img
			src="{base}/images/etc/bansi1_no_bg.png"
			alt="Bansi Light Mode"
			class="block h-full w-full object-contain dark:hidden"
		/>

		<img
			src="{base}/images/etc/bansi3_no_bg.png"
			alt="Bansi Dark Mode"
			class="hidden h-full w-full object-contain dark:block"
		/>
	</div>
</div>

<div class="my-div flex w-full items-center gap-2 focus-within:ring-2 focus-within:ring-blue-500">
	<input
		type="text"
		bind:value={url}
		placeholder="https://link.chaldea.center/laplace/share?data=..."
		class="my-desc-font flex-1 outline-none dark:placeholder-gray-400"
	/>

	<button type="button" onclick={() => (url = '')} class="my-desc-font" aria-label="Clear url">
		<svg class="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<path
				stroke-linecap="round"
				stroke-linejoin="round"
				d="M9.75 9.75l4.5 4.5m0-4.5l-4.5 4.5M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
			/>
		</svg>
	</button>
</div>
<button
	onclick={fncConvertBtn}
	class="w-full cursor-pointer rounded-lg bg-blue-600 py-3 font-bold text-white transition-colors hover:bg-blue-700 active:bg-blue-900 dark:bg-blue-500 dark:hover:bg-blue-600"
>
	{isLoading ? t.loading1 : t.loading2}
</button>

{#if errorText}
	<div class="rounded-lg bg-red-200 p-3 text-red-600 dark:bg-red-900/30 dark:text-red-400">
		{errorText}
	</div>
{/if}
<div class="custom-scrollbar flex w-full gap-2 overflow-x-auto pb-2">
	<div class="my-svt-div">
		{#if svtData.length === 0 && !mcData}
			<img
				src="{base}/images/etc/bansi_mystic_code.png"
				alt="bansi_mystic_code"
				class="h-full w-full rounded-lg object-cover"
			/>
		{:else if svtData.length > 0 && !mcData}
			<div
				class="flex h-full w-full items-center justify-center rounded-xl border-2 border-dashed border-gray-200 text-lg text-gray-300 dark:border-gray-600 dark:text-gray-500"
			>
				Empty
			</div>
		{:else if svtData.length > 0 && mcData}
			<img
				src={mcData?.extraAssets?.item?.female || mcData?.extraAssets?.item?.male}
				alt={mcData?.name || ''}
				class="h-full w-full rounded-lg object-cover"
				onclick={() => console.log('mcData :', $state.snapshot(mcData))}
			/>
		{/if}
	</div>

	{#if svtData.length === 0}
		{#each emptySvtList as svtName, idx (idx)}
			<div class="my-svt-div">
				<img
					src="{base}/images/etc/{svtName}.png"
					alt={svtName}
					class="h-full w-full rounded-lg object-cover"
				/>
			</div>
		{/each}
	{:else}
		{#each svtData as item, idx (idx)}
			<div class="my-svt-div">
				{#if item && item.details}
					<!-- 서번트 -->
					<div class="mb-2 flex-1 overflow-hidden rounded-lg bg-white dark:bg-gray-800">
						<img
							src={item.svtImg || `${base}/images/etc/nunnos.png`}
							alt={item.details.name}
							onclick={() => console.log('svtData :', $state.snapshot(item))}
							class="h-full w-full object-cover transition-opacity hover:opacity-80"
						/>
					</div>
					<!-- 예장 -->
					{#if item.ceDetails}
						<div class="relative h-[28%] w-full shrink-0">
							<img
								src={item.ceDetails.extraAssets?.equipFace?.equip?.[item.ceDetails.id]}
								alt={item.ceDetails.name}
								class="h-full w-full rounded object-cover"
							/>
							{#if item.equip1?.limitBreak}
								<div
									class="absolute -right-1 -bottom-1 h-5 w-5 rounded-full border-2 border-white bg-yellow-400 text-center text-[15px] leading-3.75 text-white dark:border-gray-700"
								>
									★
								</div>
							{/if}
						</div>
					{:else}
						<div
							class="flex h-[28%] w-full shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-gray-200 text-lg text-gray-300 dark:border-gray-600 dark:text-gray-500"
						>
							Empty
						</div>
					{/if}
				{:else}
					<div
						class="mb-2 flex w-full flex-1 items-center justify-center rounded-xl border-2 border-dashed border-gray-200 text-lg text-gray-300 dark:border-gray-600 dark:text-gray-500"
					>
						Empty
					</div>
					<div
						class="flex h-[28%] w-full shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-gray-200 text-lg text-gray-300 dark:border-gray-600 dark:text-gray-500"
					>
						Empty
					</div>
				{/if}
			</div>
		{/each}
	{/if}
</div>

<div class="my-div">
	<div class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
		<h2 class="text-lg font-bold text-gray-900 dark:text-gray-100">
			{t.commandText}
		</h2>
		<div
			class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600 dark:text-gray-300"
		>
			<span class="flex items-center gap-1 {isSingleWave ? 'line-through opacity-40' : ''}">
				<span
					class="rounded bg-blue-200 px-1 font-mono text-blue-900 dark:bg-blue-700 dark:text-blue-100"
					>,#,</span
				>
				:
				{t.wave2}
			</span>
			<span class="flex items-center gap-1 {isAllNextWave ? 'line-through opacity-40' : ''}">
				<span
					class="rounded bg-red-200 px-1 font-mono text-red-900 dark:bg-red-700 dark:text-red-100"
					>,</span
				>
				:
				{t.wave3}
			</span>
		</div>
	</div>
	<div
		class="flex cursor-pointer items-center rounded border border-gray-200 bg-white p-3 font-mono break-all text-gray-900 transition-colors dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
	>
		<div class="flex flex-1 flex-wrap items-center">
			{#each commandSegments as segment, i (i)}
				<span>{segment}</span>
				{#if i < commandSegments.length - 1}
					<span
						class="relative mx-0.5 inline-block cursor-pointer rounded px-1 select-none {turnSeparatorStates[
							i
						]
							? 'bg-blue-200 text-blue-900 dark:bg-blue-700 dark:text-blue-100'
							: 'bg-red-200 text-red-900 dark:bg-red-700 dark:text-red-100'}"
						onclick={(e) => {
							e.stopPropagation();
							toggleTurnSeparator(i);
						}}
					>
						{turnSeparatorStates[i] ? ',#,' : ','}
					</span>
				{/if}
			{/each}
		</div>
		<button
			class="my-btn ms-3"
			onclick={() => {
				navigator.clipboard.writeText(finalCommand);
				alert(t.clipboardAlert);
			}}
		>
			{t.copy}
		</button>
	</div>
	{#if waveWarning}
		<div class="mt-1 rounded-lg bg-red-200 p-3 text-red-600 dark:bg-red-900/30 dark:text-red-400">
			⚠️ {waveWarning}
		</div>
	{/if}
</div>
{#if dev}
	<div
		class="flex flex-col gap-2 rounded-xl border border-blue-200 bg-blue-50/30 p-3 transition-colors dark:border-gray-600 dark:bg-gray-700/50"
	>
		<div
			class="rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-600 dark:bg-gray-800"
		>
			<h3 class="mb-2 text-sm font-bold text-gray-700 dark:text-gray-200">
				저장된 테스트 URL (src/lib/devUrls.js)
			</h3>
			<ul class="flex flex-col gap-2">
				{#each devUrls as item, i (i)}
					<li class="flex items-center gap-2">
						<span class="flex-1 text-sm text-gray-900 dark:text-gray-100">{item.label}</span>
						<button
							type="button"
							class="rounded bg-blue-600 px-3 py-1 text-xs font-bold text-white transition-colors hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600"
							onclick={() => {
								url = item.url;
								fncConvertBtn();
							}}
						>
							변환
						</button>
					</li>
				{/each}
			</ul>
		</div>
		<div class="flex items-end justify-between">
			<h2 class="mb-2 text-lg font-bold text-gray-900 dark:text-gray-100">
				커맨드를 기반으로 작성된 시뮬레이터 화면
			</h2>
		</div>
		<div
			class="flex cursor-pointer items-center rounded border border-gray-200 bg-white p-3 font-mono break-all text-gray-900 transition-colors dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
		></div>
		<div class="relative rounded-lg bg-gray-900 p-4">
			<div class="mb-2 flex items-center justify-between">
				<h3 class="text-sm font-bold text-gray-400">압축 해제된 전체 JSON 데이터</h3>
				<button
					onclick={() => copyToClipboard(decodedData)}
					class="rounded bg-gray-700 px-2 py-1 text-xs text-gray-200 transition-colors hover:bg-gray-600"
				>
					복사하기 📑
				</button>
			</div>

			<div class="max-h-50 overflow-auto text-xs text-green-400">
				<pre>{JSON.stringify(decodedData, null, 2)}</pre>
			</div>
		</div>
		<div class="relative rounded-lg bg-gray-900 p-4">
			<div class="mb-2 flex items-center justify-between">
				<h3 class="text-sm font-bold text-gray-400">압축 해제된 DELEGATE JSON 데이터</h3>
				<button
					onclick={() => copyToClipboard(decodedData.delegate)}
					class="rounded bg-gray-700 px-2 py-1 text-xs text-gray-200 transition-colors hover:bg-gray-600"
				>
					복사하기 📑
				</button>
			</div>

			<div class="max-h-50 overflow-auto text-xs text-green-400">
				<pre>{JSON.stringify(decodedData?.delegate, null, 2)}</pre>
			</div>
		</div>
		<div class="relative rounded-lg bg-gray-900 p-4">
			<div class="mb-2 flex items-center justify-between">
				<h3 class="text-sm font-bold text-gray-400">압축 해제된 ACTIONS JSON 데이터</h3>
				<button
					onclick={() => copyToClipboard(decodedData.actions)}
					class="rounded bg-gray-700 px-2 py-1 text-xs text-gray-200 transition-colors hover:bg-gray-600"
				>
					복사하기 📑
				</button>
			</div>

			<div class="max-h-50 overflow-auto text-xs text-blue-400">
				<pre>{JSON.stringify(decodedData?.actions, null, 2)}</pre>
			</div>
		</div>
	</div>
{/if}
<div class="text-red-600 transition-colors dark:text-red-400">
	{t.warningTitle}
	<ul class="list-disc pl-5">
		<li>{t.warnings1}</li>
		<li>
			<div>{t.unsupportedTitle}</div>
			{#each t.unsupportedList as item, idx (idx)}
				<div>{item}</div>
			{/each}
		</li>

		<li>
			<span>{t.orderChangeWarning}</span>
			<button class="my-btn" onclick={() => (isWarningsModal = true)}>
				{t.detailsBtn}
			</button>
		</li>
	</ul>
</div>
<Modal bind:isModal={isWarningsModal} header={t.warningTitle}>
	<img src="{base}/images/manual0.png" alt="svt" />
</Modal>
<Modal bind:isModal={isManualModal} header={t.howtouse}>
	<div class="flex flex-col gap-2">
		<button
			class="w-full cursor-pointer rounded bg-gray-100 p-2 text-left font-bold dark:bg-gray-700"
			onclick={() => (showGuide1 = !showGuide1)}
		>
			{t.converterGuide.guide1}
			{showGuide1 ? '▲' : '▼'}
		</button>

		{#if showGuide1}
			<div class="flex flex-col gap-1 rounded border border-gray-200 p-2 dark:border-gray-700">
				<div>{t.converterGuide.g1}</div>
				<img src="{base}/images/manual1.png" class="w-full" alt="sample1" />
				<div>{t.converterGuide.g2}</div>
				<br />
				<div>{t.converterGuide.g3}</div>
				<img src="{base}/images/manual2.png" class="w-full" alt="sample2" />
				<div>{t.converterGuide.g4}</div>
			</div>
		{/if}

		<button
			class="w-full cursor-pointer rounded bg-gray-100 p-2 text-left font-bold dark:bg-gray-700"
			onclick={() => (showGuide2 = !showGuide2)}
		>
			{t.converterGuide.guide2}
			{showGuide2 ? '▲' : '▼'}
		</button>

		{#if showGuide2}
			<div class="flex flex-col gap-1 rounded border border-gray-200 p-2 dark:border-gray-700">
				<img src="{base}/images/manual5.png" class="w-full" alt="sample3" />
				<img src="{base}/images/manual6.png" class="w-full" alt="sample4" />
			</div>
		{/if}
	</div>
</Modal>
