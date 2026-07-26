<script lang="ts">
	import { communicationManager } from '$lib/communication/manager';

	interface Props {
		nodeId: string;
	}

	let { nodeId }: Props = $props();
	const session = $derived($communicationManager[nodeId]);
	const label = $derived.by(() => {
		if (!session) return 'Disconnected';
		if (session.status === 'connected') return session.active ? 'Running' : 'Connected';
		if (session.status === 'connecting') return 'Connecting';
		if (session.status === 'unavailable') return 'Unavailable';
		if (session.status === 'error') return 'Error';
		return 'Disconnected';
	});
</script>

<div
	class="communication-status"
	class:connected={session?.status === 'connected'}
	class:active={session?.active}
	class:error={session?.status === 'error' || session?.status === 'unavailable'}
	title={session?.deviceLabel ?? label}
>
	<span class="status-dot"></span>
	<span>{label}</span>
</div>

<style>
	.communication-status {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		margin-top: 2px;
		color: var(--text-muted);
		font-size: 8px;
	}

	.status-dot {
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: currentColor;
	}

	.connected {
		color: var(--warning);
	}

	.active {
		color: var(--success);
	}

	.error {
		color: var(--danger);
	}
</style>
