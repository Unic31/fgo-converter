<script>
	import { browser, dev } from '$app/environment';
	import pako from 'pako';
	import { base } from '$app/paths';
	import { globalState } from '$lib/globalState.svelte.js';
	import { i18n } from '$lib/i18n.js';
	import { devUrls } from '$lib/devUrls.js';
	import { fetchSvtDetails, fetchMcDetails, fetchWaveCount } from '$lib/converter/atlasApi.js';
	import { fncConvert } from '$lib/converter/convert.js';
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
				fetchMcDetails(mcId),
				fetchSvtDetails([...decodedData.team.onFieldSvts, ...decodedData.team.backupSvts]),
				fetchWaveCount(decodedData.quest)
			]);
			if (decodedData.actions.length <= 0) alert(t.noBattleData);
			fgaCommand = fncConvert(decodedData.actions, decodedData.delegate, svtData, mcData);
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
