<script lang="ts">
	import { animationValuesStore } from '$lib/animation/values';

	interface Props {
		nodeId: string;
		format?: unknown;
	}

	let { nodeId, format = 'decimal' }: Props = $props();

	const inputValue = $derived($animationValuesStore.inputs.get(`${nodeId}:0`));
	const status = $derived($animationValuesStore.status);

	function formatInteger(value: number, radix: number, prefix: string): string {
		const rounded = Math.round(value);
		const sign = rounded < 0 ? '-' : '';
		return `${sign}${prefix}${Math.abs(rounded).toString(radix).toUpperCase()}`;
	}

	const displayValue = $derived.by(() => {
		if (inputValue === undefined) return '—';
		if (format === 'hexadecimal') return formatInteger(inputValue, 16, '0x');
		if (format === 'binary') return formatInteger(inputValue, 2, '0b');
		if (Number.isInteger(inputValue)) return String(inputValue);
		return inputValue.toFixed(3);
	});
</script>

<div
	class="fieldbus-value"
	class:running={status === 'running'}
	class:paused={status === 'paused'}
	title="Current browser-side fieldbus value"
>
	<span class="status-dot"></span>
	<output aria-label="Current register value">{displayValue}</output>
</div>

<style>
	.fieldbus-value {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-width: 0;
		margin-top: 2px;
		color: var(--text-muted);
	}

	.status-dot {
		width: 5px;
		height: 5px;
		flex: 0 0 auto;
		border-radius: 50%;
		background: currentColor;
		opacity: 0.55;
	}

	output {
		overflow: hidden;
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 700;
		line-height: 1;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.running {
		color: #22c55e;
	}

	.paused {
		color: #f59e0b;
	}
</style>
