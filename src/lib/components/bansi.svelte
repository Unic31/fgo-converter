<script>
	import { onMount } from 'svelte';
	import { dev } from '$app/environment';
	import { base } from '$app/paths';
	import { globalState } from '$lib/globalState.svelte.js';

	// 반시 누적 클릭 수. 아직 못 받았으면 null(표시하지 않음)
	let bansiCnt = $state(null);

	// GET은 조회만, POST는 +1 하고 조회. 둘 다 { total }을 돌려받는다
	async function requestBansiCnt(method) {
		try {
			const res = await fetch('https://fgo.uenic31.workers.dev/api/bansi', { method });
			const { total } = await res.json();
			// 연타하면 응답 순서가 뒤바뀔 수 있어 큰 값을 남긴다
			if (typeof total === 'number') bansiCnt = Math.max(total, bansiCnt ?? 0);
		} catch (err) {
			console.warn('반시 카운트 API 호출 실패(무시됨):', err);
		}
	}

	onMount(() => {
		requestBansiCnt('GET');
	});
</script>

<div
	class="relative col-start-2 row-start-1 mt-4 max-h-30 min-h-20 max-w-30 min-w-20 cursor-pointer self-end transition-transform hover:scale-105 active:scale-90 md:row-span-2 md:self-end"
	onclick={() => {
		globalState.toggleDarkMode();
		// 개발 중 클릭은 세지 않는다
		if (!dev) requestBansiCnt('POST');
	}}
>
	{#if bansiCnt !== null}
		<span
			class="absolute right-0 bottom-full rounded-full bg-blue-100 px-1.5 text-xs font-bold text-blue-700 dark:bg-blue-900 dark:text-blue-200"
		>
			{bansiCnt.toLocaleString()}
		</span>
	{/if}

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
