<script lang="ts">
	import { graphStore } from '$lib/stores/graph';
	import { historyStore } from '$lib/stores/history';
	import { getDeviceMapFromParams } from '$lib/fieldbus/deviceMap';
	import { resolveDeviceAssetUrl } from '$lib/utils/deviceAssetUrl';

	interface Props {
		nodeId: string;
		params: Record<string, unknown>;
	}

	let { nodeId, params }: Props = $props();
	const definition = $derived(getDeviceMapFromParams(params));
	const deviceAddress = $derived.by(() => {
		const value = Number(params.deviceAddress ?? 1);
		return Number.isInteger(value) ? Math.min(247, Math.max(1, value)) : 1;
	});
	const imageSource = $derived.by(() => {
		if (!definition) return null;
		const declaredImage = definition.assets?.image ?? definition.assets?.thumbnail;
		if (declaredImage) return resolveDeviceAssetUrl(declaredImage);
		const identity = `${definition.device_info.brand} ${definition.device_info.model}`.toLowerCase();
		return identity.includes('teledyne') && identity.includes('itrans 2')
			? resolveDeviceAssetUrl('/devices/fixedgas-itrans2-1-large.png')
			: null;
	});

	function updateAddress(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const parsed = Number.parseInt(input.value, 10);
		const next = Number.isFinite(parsed) ? Math.min(247, Math.max(1, parsed)) : 1;
		input.value = String(next);
		if (next === deviceAddress) return;
		historyStore.mutate(() => graphStore.updateNodeParams(nodeId, { deviceAddress: next }));
	}
</script>

{#if definition}
	<div class="device-map-summary">
		<span class="device-model">
			{definition.device_info.brand} {definition.device_info.model}
		</span>
		{#if imageSource}
			<div class="device-image-frame">
				<img
					src={imageSource}
					alt="{definition.device_info.brand} {definition.device_info.model}"
					draggable="false"
				/>
			</div>
		{/if}
		<label class="device-address nodrag">
			<span>Adresse</span>
			<input
				type="number"
				min="1"
				max="247"
				value={deviceAddress}
				onchange={updateAddress}
				onpointerdown={(event) => event.stopPropagation()}
				ondblclick={(event) => event.stopPropagation()}
				aria-label="Adresse du capteur"
			/>
		</label>
	</div>
{:else}
	<div class="device-map-summary empty">
		<span class="device-model">Importer un appareil</span>
	</div>
{/if}

<style>
	.device-map-summary {
		display: flex;
		width: 120px;
		padding: 5px 8px;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 9px;
	}

	.device-map-summary.empty { color: var(--text-muted); }

	.device-image-frame {
		display: flex;
		width: 96px;
		height: 96px;
		box-sizing: border-box;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		overflow: hidden;
		background: #fff;
	}

	.device-image-frame img {
		width: 100%;
		height: 100%;
		object-fit: contain;
	}

	.device-model {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		white-space: normal;
		font-size: 11px;
		line-height: 1.25;
		text-align: center;
		font-weight: 600;
		color: var(--pathanim-accent);
	}

	.device-address {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 4px 5px 4px 8px;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--surface);
		color: var(--text-muted);
		font-size: 9px;
	}

	.device-address input {
		width: 38px;
		padding: 2px 3px;
		border: 1px solid transparent;
		border-radius: 999px;
		outline: none;
		background: var(--surface-raised);
		color: var(--text);
		font: 600 10px var(--font-mono);
		text-align: center;
	}

	.device-address input:focus {
		border-color: var(--accent);
	}
</style>
