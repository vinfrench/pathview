<script lang="ts">
	import { onDestroy } from 'svelte';
	import DialogShell from './shared/DialogShell.svelte';
	import Icon from '$lib/components/icons/Icon.svelte';
	import { graphStore } from '$lib/stores/graph';
	import { openNodeDialog } from '$lib/stores/nodeDialog';
	import type { NodeInstance } from '$lib/nodes/types';
	import { COMMUNICATION_TYPES } from '$lib/nodes/communication';
	import {
		communicationManager,
		type CommunicationSessionState
	} from '$lib/pathanim';

	interface Props {
		open: boolean;
		onClose: () => void;
	}

	let { open, onClose }: Props = $props();
	let nodes = $state<NodeInstance[]>([]);
	let sessions = $state<Record<string, CommunicationSessionState>>({});

	function refreshNodes(): void {
		nodes = graphStore
			.getAllNodes()
			.filter(
				(node) =>
					node.type === COMMUNICATION_TYPES.SERIAL || node.type === COMMUNICATION_TYPES.HID
			);
		communicationManager.ensureNodes(nodes);
	}

	const unsubscribeNodes = graphStore.nodesArray.subscribe(refreshNodes);
	const unsubscribeSessions = communicationManager.subscribe((next) => {
		sessions = next;
	});

	onDestroy(() => {
		unsubscribeNodes();
		unsubscribeSessions();
	});

	function sessionFor(node: NodeInstance): CommunicationSessionState | undefined {
		return sessions[node.id];
	}

	function statusText(session: CommunicationSessionState | undefined): string {
		if (!session) return 'Disconnected';
		if (session.status === 'connected') return session.active ? 'Running' : 'Connected';
		if (session.status === 'connecting') return 'Connecting…';
		if (session.status === 'disconnecting') return 'Disconnecting…';
		if (session.status === 'unavailable') return 'Unavailable';
		if (session.status === 'error') return 'Error';
		return 'Disconnected';
	}

	function isBusy(session: CommunicationSessionState | undefined): boolean {
		return session?.status === 'connecting' || session?.status === 'disconnecting';
	}

	function configure(nodeId: string): void {
		onClose();
		openNodeDialog(nodeId);
	}
</script>

<DialogShell
	{open}
	{onClose}
	ariaLabelledby="communication-manager-title"
	dataTour="dialog-communication-manager"
	dialogClass="dialog glass-panel communication-manager-dialog"
>
	<div class="dialog-header">
		<div class="title">
			<Icon name="connect" size={18} />
			<div>
				<strong id="communication-manager-title">Communication Manager</strong>
				<span>WebSerial and WebHID devices used by this graph</span>
			</div>
		</div>
		<button class="icon-btn ghost" onclick={onClose} aria-label="Close">
			<Icon name="x" size={16} />
		</button>
	</div>

	<div class="dialog-body">
		{#if nodes.length === 0}
			<div class="empty-state">
				<Icon name="connect" size={28} />
				<strong>No Communication blocks</strong>
				<span>Add a Serial Device or USB HID Device block to the graph.</span>
			</div>
		{:else}
			{#each nodes as node (node.id)}
				{@const session = sessionFor(node)}
				{@const connected = session?.status === 'connected'}
				<div class="device-card" class:connected class:active={session?.active}>
					<div class="device-main">
						<span class="status-dot"></span>
						<div class="device-copy">
							<div class="device-title">
								<strong>{node.name}</strong>
								<span class="kind">
									{node.type === COMMUNICATION_TYPES.SERIAL ? 'WebSerial' : 'WebHID'}
								</span>
							</div>
							<span>{session?.deviceLabel ?? 'No physical device selected'}</span>
							{#if session?.protocolLabel}
								<span>
									{session.protocolLabel}{session.executionLabel ? ` / ${session.executionLabel}` : ''}
									- {session.slaveCount ?? 0} virtual slave(s)
								</span>
							{/if}
							{#if session?.error}
								<span class="error">{session.error}</span>
							{/if}
						</div>
						<span class="state">{statusText(session)}</span>
					</div>

					<div class="device-stats">
						<span>RX <strong>{session?.rxCount ?? 0}</strong></span>
						<span>TX <strong>{session?.txCount ?? 0}</strong></span>
						<span>
							Last RX
							<strong>{session?.lastRx === null || session?.lastRx === undefined ? '—' : session.lastRx}</strong>
						</span>
						{#if session?.protocolLabel === 'Modbus RTU Soft Slave'}
							<span>Requests <strong>{session.modbusRequestCount ?? 0}</strong></span>
							<span>Responses <strong>{session.modbusResponseCount ?? 0}</strong></span>
							<span>CRC errors <strong>{session.modbusCrcErrorCount ?? 0}</strong></span>
						{/if}
					</div>

					<div class="device-actions">
						<button class="secondary" onclick={() => configure(node.id)}>
							<Icon name="settings" size={14} />
							Configure
						</button>
						{#if connected}
							<button
								class="disconnect"
								disabled={isBusy(session)}
								onclick={() => communicationManager.disconnect(node.id)}
							>
								Disconnect
							</button>
						{:else}
							<button
								class="connect"
								disabled={isBusy(session) || session?.status === 'unavailable'}
								onclick={() => communicationManager.connect(node)}
							>
								<Icon name="connect" size={14} />
								{session?.status === 'connecting' ? 'Selecting…' : 'Select and connect'}
							</button>
						{/if}
					</div>
				</div>
			{/each}
		{/if}
	</div>

	<div class="dialog-footer">
		<span>Run Animation processes data only for devices already connected.</span>
		<button onclick={onClose}>Close</button>
	</div>
</DialogShell>

<style>
	:global(.communication-manager-dialog) {
		width: 620px;
		max-width: 94vw;
		max-height: 84vh;
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	.title,
	.device-main,
	.device-title,
	.device-stats,
	.device-actions {
		display: flex;
		align-items: center;
	}

	.title {
		gap: var(--space-sm);
	}

	.title > div {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.title span,
	.empty-state span,
	.device-copy > span,
	.dialog-footer {
		color: var(--text-muted);
		font-size: 10px;
	}

	.dialog-body {
		display: flex;
		flex-direction: column;
		gap: var(--space-md);
		padding: var(--space-md);
		overflow-y: auto;
	}

	.empty-state {
		min-height: 170px;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-direction: column;
		gap: var(--space-sm);
		color: var(--text-muted);
	}

	.device-card {
		padding: var(--space-md);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface-raised);
	}

	.device-card.connected {
		border-color: color-mix(in srgb, var(--success) 40%, var(--border));
	}

	.device-card.active {
		box-shadow: inset 3px 0 0 var(--success);
	}

	.device-main {
		gap: var(--space-sm);
	}

	.status-dot {
		width: 8px;
		height: 8px;
		flex: 0 0 auto;
		border-radius: 50%;
		background: var(--text-disabled);
	}

	.connected .status-dot {
		background: var(--success);
		box-shadow: 0 0 0 3px var(--success-bg);
	}

	.device-copy {
		min-width: 0;
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.device-title {
		gap: var(--space-sm);
	}

	.kind,
	.state {
		padding: 2px 6px;
		border-radius: 999px;
		background: var(--surface-sunken);
		color: var(--text-muted);
		font-size: 9px;
	}

	.error {
		color: var(--danger) !important;
	}

	.device-stats {
		flex-wrap: wrap;
		gap: var(--space-lg);
		margin-top: var(--space-md);
		padding: var(--space-sm);
		border-radius: var(--radius-sm);
		background: var(--surface-sunken);
		font-family: var(--font-mono);
		font-size: 10px;
		color: var(--text-muted);
	}

	.device-stats strong {
		color: var(--text);
	}

	.device-actions {
		justify-content: flex-end;
		gap: var(--space-sm);
		margin-top: var(--space-md);
	}

	.device-actions button {
		display: inline-flex;
		align-items: center;
		gap: var(--space-xs);
	}

	.connect {
		color: var(--success);
		border-color: color-mix(in srgb, var(--success) 50%, var(--border));
	}

	.disconnect {
		color: var(--danger);
		border-color: color-mix(in srgb, var(--danger) 50%, var(--border));
	}

	.dialog-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-md);
		padding: var(--space-sm) var(--space-md);
		border-top: 1px solid var(--border);
		background: var(--surface-raised);
	}
</style>
