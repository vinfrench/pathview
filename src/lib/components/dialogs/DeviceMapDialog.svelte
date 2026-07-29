<script lang="ts">
	import { onDestroy } from 'svelte';
	import { graphStore } from '$lib/stores/graph';
	import { historyStore } from '$lib/stores/history';
	import { animationValuesStore, type AnimationValuesState } from '$lib/pathanim';
	import { closeDeviceMapDialog, deviceMapDialogStore } from '$lib/stores/deviceMapDialog';
	import type { NodeInstance } from '$lib/nodes';
	import {
		DEVICE_BUS_COLOR,
		DEVICE_BUS_INPUT_KEY,
		DEVICE_BUS_OUTPUT_KEY,
		DEVICE_MAP_EXPOSURES_PARAM,
		DEVICE_MAP_FILE_PARAM,
		DEVICE_MAP_PARAM,
		accessLabel,
		deviceExposureKey,
		deviceValueKey,
		exposureLabel,
		formatFunctionCode,
		formatProtocolName,
		getDeviceMapExposures,
		getDeviceMapFromParams,
		getModbusMapping,
		getModbusRegisters,
		getVariableBitRange,
		parseDeviceMapJson,
		type DeviceBitField,
		type DeviceExposureRole,
		type DeviceMapDefinition,
		type DeviceMapExposure,
		type DeviceVariable
	} from '$lib/fieldbus/deviceMap';
	import DialogShell from './shared/DialogShell.svelte';
	import Icon from '$lib/components/icons/Icon.svelte';
	import { resolveDeviceAssetUrl } from '$lib/utils/deviceAssetUrl';

	type ViewMode = 'map' | 'table';
	type SelectedItem =
		| { kind: 'variable'; variable: DeviceVariable }
		| { kind: 'bit'; variable: DeviceVariable; bit: DeviceBitField }
		| { kind: 'reserved'; variable: DeviceVariable; bit: number };

	let nodeId = $state<string | null>(null);
	let node = $state<NodeInstance | null>(null);
	let viewMode = $state<ViewMode>('map');
	let selected = $state<SelectedItem | null>(null);
	let importError = $state<string | null>(null);
	let importing = $state(false);
	let fileInput = $state<HTMLInputElement | undefined>(undefined);
	let animationSnapshot = $state<AnimationValuesState>(animationValuesStore.getSnapshot());

	const definition = $derived(getDeviceMapFromParams(node?.params));
	const exposures = $derived(getDeviceMapExposures(node?.params));
	const registers = $derived(definition ? getModbusRegisters(definition) : []);
	const fileName = $derived(
		typeof node?.params?.[DEVICE_MAP_FILE_PARAM] === 'string'
			? String(node.params[DEVICE_MAP_FILE_PARAM])
			: null
	);
	const protocolLabel = $derived(
		definition?.supported_protocols[0]
			? formatProtocolName(definition.supported_protocols[0])
			: 'Device map'
	);
	const imageSource = $derived.by(() => {
		if (!definition) return null;
		const declaredImage = definition.assets?.image ?? definition.assets?.thumbnail;
		if (declaredImage) return resolveDeviceAssetUrl(declaredImage);
		const identity = `${definition.device_info.brand} ${definition.device_info.model}`.toLowerCase();
		return identity.includes('teledyne') && identity.includes('itrans 2')
			? resolveDeviceAssetUrl('/devices/fixedgas-itrans2-1-large.png')
			: null;
	});

	const unsubscribeDialog = deviceMapDialogStore.subscribe((id) => {
		nodeId = id;
		node = id ? graphStore.getNode(id) ?? null : null;
		viewMode = 'map';
		importError = null;
		selected = null;
	});
	const unsubscribeNodes = graphStore.nodesArray.subscribe((nodes) => {
		if (nodeId) node = nodes.find((candidate) => candidate.id === nodeId) ?? null;
	});
	const unsubscribeAnimation = animationValuesStore.subscribe((snapshot) => {
		animationSnapshot = snapshot;
	});

	$effect(() => {
		const currentDefinition = definition;
		if (!currentDefinition) {
			selected = null;
			return;
		}
		if (!selected || !currentDefinition.variables.some((item) => item.id === selected?.variable.id)) {
			const first = currentDefinition.variables.find((item) => getModbusMapping(item));
			selected = first ? { kind: 'variable', variable: first } : null;
		}
	});

	onDestroy(() => {
		unsubscribeDialog();
		unsubscribeNodes();
		unsubscribeAnimation();
	});

	function openFilePicker() { fileInput?.click(); }

	function portSpecs(def: DeviceMapDefinition, items: readonly DeviceMapExposure[], role: DeviceExposureRole) {
		return items
			.filter((item) => item.role === role)
			.map((item) => ({
				key: `${role}:${deviceExposureKey(item)}`,
				name: exposureLabel(def, item)
			}));
	}

	function applyExposures(targetNodeId: string, def: DeviceMapDefinition, next: DeviceMapExposure[]) {
		graphStore.updateNodeParams(targetNodeId, { [DEVICE_MAP_EXPOSURES_PARAM]: next });
		graphStore.replaceNodePorts(
			targetNodeId,
			[
				...portSpecs(def, next, 'drive'),
				{ key: DEVICE_BUS_INPUT_KEY, name: 'BUS', color: DEVICE_BUS_COLOR }
			],
			[
				...portSpecs(def, next, 'observe'),
				{ key: DEVICE_BUS_OUTPUT_KEY, name: 'BUS', color: DEVICE_BUS_COLOR }
			]
		);
	}

	function validExposures(def: DeviceMapDefinition, items: readonly DeviceMapExposure[]) {
		return items.filter((item) => {
			const variable = def.variables.find((candidate) => candidate.id === item.variableId);
			if (!variable) return false;
			return item.bit === undefined || variable.bit_fields?.some((bit) => bit.bit === item.bit) === true;
		});
	}

	async function importFile(file: File | undefined) {
		if (!file || !nodeId) return;
		importing = true;
		importError = null;
		try {
			const parsed = parseDeviceMapJson(await file.text());
			const targetNodeId = nodeId;
			const retained = validExposures(parsed, exposures);
			historyStore.mutate(() => {
				graphStore.updateNodeParams(targetNodeId, {
					[DEVICE_MAP_PARAM]: parsed,
					[DEVICE_MAP_FILE_PARAM]: file.name
				});
				applyExposures(targetNodeId, parsed, retained);
			});
			const first = parsed.variables.find((item) => getModbusMapping(item));
			selected = first ? { kind: 'variable', variable: first } : null;
			viewMode = 'map';
		} catch (error) {
			importError = error instanceof Error ? error.message : 'Unable to import this JSON file.';
		} finally {
			importing = false;
			if (fileInput) fileInput.value = '';
		}
	}

	function handleFileChange(event: Event) {
		void importFile((event.currentTarget as HTMLInputElement).files?.[0]);
	}
	function handleDrop(event: DragEvent) {
		event.preventDefault();
		void importFile(event.dataTransfer?.files?.[0]);
	}
	function selectVariable(variable: DeviceVariable) { selected = { kind: 'variable', variable }; }
	function selectBit(variable: DeviceVariable, bit: number) {
		const field = variable.bit_fields?.find((candidate) => candidate.bit === bit);
		selected = field
			? { kind: 'bit', variable, bit: field }
			: { kind: 'reserved', variable, bit };
	}
	function isVariableSelected(variable: DeviceVariable): boolean {
		return selected?.kind === 'variable' && selected.variable.id === variable.id;
	}
	function isBitSelected(variable: DeviceVariable, bit: number): boolean {
		if (!selected || selected.variable.id !== variable.id) return false;
		if (selected.kind === 'bit') return selected.bit.bit === bit;
		if (selected.kind === 'reserved') return selected.bit === bit;
		return false;
	}
	function selectedExposure(role: DeviceExposureRole): DeviceMapExposure | null {
		if (!selected || selected.kind === 'reserved') return null;
		return {
			variableId: selected.variable.id,
			role,
			...(selected.kind === 'bit' ? { bit: selected.bit.bit } : {})
		};
	}
	function isExposed(role: DeviceExposureRole): boolean {
		const target = selectedExposure(role);
		return !!target && exposures.some((item) =>
			item.role === role && deviceExposureKey(item) === deviceExposureKey(target)
		);
	}
	function toggleExposure(role: DeviceExposureRole) {
		if (!nodeId || !definition) return;
		const target = selectedExposure(role);
		if (!target) return;
		const targetKey = deviceExposureKey(target);
		const active = exposures.some((item) => item.role === role && deviceExposureKey(item) === targetKey);
		const next = active
			? exposures.filter((item) => !(item.role === role && deviceExposureKey(item) === targetKey))
			: [...exposures, target];
		const targetNodeId = nodeId;
		historyStore.mutate(() => applyExposures(targetNodeId, definition, next));
	}
	function selectedRawValue(): number {
		if (!nodeId || !selected) return 0;
		const raw = animationSnapshot.deviceValues.get(deviceValueKey(nodeId, selected.variable.id)) ?? 0;
		if (selected.kind === 'bit') return (Math.trunc(raw) >>> selected.bit.bit) & 1;
		if (selected.kind === 'reserved') return (Math.trunc(raw) >>> selected.bit) & 1;
		return raw;
	}
	function accessClass(access: string | undefined): string {
		if (access === 'read_write') return 'read-write';
		if (access === 'write_only') return 'write-only';
		return 'read-only';
	}
	function registerGapLabel(index: number): string | null {
		if (index === 0) return null;
		const previous = registers[index - 1].address;
		const current = registers[index].address;
		if (current <= previous + 1) return null;
		return current === previous + 2
			? `Address ${previous + 1} is not described`
			: `Addresses ${previous + 1}–${current - 1} are not described`;
	}
	function selectedTitle(): string {
		if (!selected) return 'No field selected';
		if (selected.kind === 'bit') return selected.bit.label;
		if (selected.kind === 'reserved') return `Reserved bit ${selected.bit}`;
		return selected.variable.name;
	}
	function selectedDescription(): string {
		if (!selected) return '';
		if (selected.kind === 'bit') return `${selected.bit.label} (${selected.bit.name})`;
		if (selected.kind === 'reserved') return 'This bit is not described by the device profile.';
		return selected.variable.description || 'No description provided.';
	}
	function selectedLocation(): string {
		if (!selected) return '';
		const mapping = getModbusMapping(selected.variable);
		if (!mapping) return 'No Modbus mapping';
		if (selected.kind === 'bit' || selected.kind === 'reserved') {
			const bit = selected.kind === 'bit' ? selected.bit.bit : selected.bit;
			return `Register ${mapping.address_dec} · bit ${bit}`;
		}
		const range = getVariableBitRange(selected.variable);
		const target = mapping.byte_target ? ` · ${mapping.byte_target.toUpperCase()}` : '';
		return `Register ${mapping.address_dec} · bits ${range.msb}…${range.lsb}${target}`;
	}
	function selectedType(): string {
		if (!selected) return '—';
		return selected.kind === 'variable' ? selected.variable.data_type : 'bit';
	}
	function selectedFunctionCode(): string {
		if (!selected) return '—';
		return formatFunctionCode(getModbusMapping(selected.variable)?.function_code);
	}
	function selectedAccess(): string { return selected ? accessLabel(selected.variable.access) : '—'; }
	function selectedEnums() { return selected?.kind === 'variable' ? selected.variable.enum_values ?? [] : []; }
	function selectedUnit(): string | null {
		if (!selected || selected.kind !== 'variable') return null;
		return selected.variable.unit && selected.variable.unit !== '-' ? selected.variable.unit : null;
	}
</script>

<DialogShell
	open={!!(nodeId && node)}
	onClose={closeDeviceMapDialog}
	ariaLabelledby="device-map-title"
	dialogClass="device-map-dialog glass-panel"
>
	{#if nodeId && node}
		<div class="dialog-header">
			<div class="device-heading">
				{#if imageSource}
				<img class="device-image" src={imageSource} alt="" />
			{:else}
				<div class="device-icon"><Icon name="map" size={20} /></div>
			{/if}
				<div>
					{#if definition}
						<span id="device-map-title" class="device-title">
							{definition.device_info.brand} · {definition.device_info.model}
						</span>
						<span class="device-subtitle">
							{definition.device_info.category || 'Device'} · {protocolLabel}
						</span>
					{:else}
						<span id="device-map-title" class="device-title">Device Map</span>
						<span class="device-subtitle">Import a device description</span>
					{/if}
				</div>
			</div>
			<div class="header-actions">
				{#if definition}
					<span class="valid-badge"><Icon name="check" size={12} /> JSON valid</span>
					<button class="secondary-btn compact" onclick={openFilePicker}>
						<Icon name="upload" size={14} />
						Replace JSON
					</button>
				{/if}
				<button class="icon-btn ghost" onclick={closeDeviceMapDialog} aria-label="Close">
					<Icon name="x" size={16} />
				</button>
			</div>
		</div>

		<input
			bind:this={fileInput}
			class="hidden-file-input"
			type="file"
			accept=".json,application/json"
			onchange={handleFileChange}
		/>

		<div class="dialog-body">
			{#if importError}
				<div class="import-error" role="alert">{importError}</div>
			{/if}

			{#if !definition}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="import-empty"
					ondragover={(event) => event.preventDefault()}
					ondrop={handleDrop}
				>
					<div class="import-symbol"><Icon name="upload" size={26} /></div>
					<div class="import-copy">
						<strong>Import a device JSON</strong>
						<span>Choose a local file or drop it here.</span>
						<span class="import-note">
							The validated definition will be stored inside the PathView project.
						</span>
					</div>
					<button class="primary-btn" onclick={openFilePicker} disabled={importing}>
						<Icon name="upload" size={15} />
						{importing ? 'Importing…' : 'Choose JSON file'}
					</button>
				</div>
			{:else}
				<div class="viewer-toolbar">
					<div class="view-switch" role="group" aria-label="View mode">
						<button
							class:active={viewMode === 'map'}
							aria-pressed={viewMode === 'map'}
							onclick={() => (viewMode = 'map')}
						>
							<Icon name="grid" size={14} />
							Memory map
						</button>
						<button
							class:active={viewMode === 'table'}
							aria-pressed={viewMode === 'table'}
							onclick={() => (viewMode = 'table')}
						>
							<Icon name="list" size={14} />
							Table
						</button>
					</div>
					<div class="map-summary">
						<span>{registers.length} registers</span>
						<span>{definition.variables.length} variables</span>
						<span>{exposures.length} exposed ports</span>
						{#if fileName}<span>{fileName}</span>{/if}
					</div>
					<div class="legend">
						<span><i class="read-only-dot"></i>Read only</span>
						<span><i class="read-write-dot"></i>Read / write</span>
						<span><i class="reserved-dot"></i>Reserved</span>
					</div>
				</div>

				<div class="viewer-layout">
					<div class="map-content">
						{#if viewMode === 'map'}
							<div class="register-list">
								{#each registers as register, registerIndex (register.address)}
									{@const gap = registerGapLabel(registerIndex)}
									{#if gap}
										<div class="address-gap">{gap}</div>
									{/if}
									<div class="register-row">
										<div class="register-label">
											<code>HR {register.address}</code>
											<span>{register.variables.length === 1 ? register.variables[0].name : 'Shared register'}</span>
										</div>
										<div class="word">
											<div class="bit-numbers" aria-hidden="true">
												{#each Array.from({ length: 16 }, (_, index) => 15 - index) as bit}
													<span>{bit}</span>
												{/each}
											</div>
											{#if register.variables.length === 1 && register.variables[0].bit_fields?.length}
												{@const statusVariable = register.variables[0]}
												<div class="bit-grid">
													{#each Array.from({ length: 16 }, (_, index) => 15 - index) as bit}
														{@const field = statusVariable.bit_fields?.find((item) => item.bit === bit)}
														<button
															class="bit-button"
															class:reserved={!field}
															class:selected={isBitSelected(statusVariable, bit)}
															onclick={() => selectBit(statusVariable, bit)}
															aria-label={field ? `Bit ${bit}: ${field.label}` : `Bit ${bit}: reserved`}
															title={field?.label || 'Reserved'}
														>
															{bit}
														</button>
													{/each}
												</div>
											{:else}
												<div class="field-grid">
													{#each register.variables as variable (variable.id)}
														{@const range = getVariableBitRange(variable)}
														<button
															class="field-button {accessClass(variable.access)}"
															class:selected={isVariableSelected(variable)}
															style="grid-column: span {range.width};"
															onclick={() => selectVariable(variable)}
														>
															<span>{variable.name}</span>
															<small>{range.msb}…{range.lsb} · {variable.data_type}</small>
														</button>
													{/each}
												</div>
											{/if}
										</div>
									</div>
								{/each}
							</div>
						{:else}
							<div class="table-wrap">
								<table>
									<thead>
										<tr>
											<th>Address</th>
											<th>Variable</th>
											<th>Bits</th>
											<th>Type</th>
											<th>Access</th>
											<th>Function</th>
										</tr>
									</thead>
									<tbody>
										{#each definition.variables as variable (variable.id)}
											{@const mapping = getModbusMapping(variable)}
											{@const range = getVariableBitRange(variable)}
											{#if mapping}
												<tr
													class:selected={isVariableSelected(variable)}
													onclick={() => selectVariable(variable)}
												>
													<td><code>{mapping.address_dec}</code></td>
													<td>
														<button onclick={() => selectVariable(variable)}>
															{variable.name}
														</button>
													</td>
													<td>{range.msb}…{range.lsb}</td>
													<td>{variable.data_type}</td>
													<td>{accessLabel(variable.access)}</td>
													<td>{formatFunctionCode(mapping.function_code)}</td>
												</tr>
											{/if}
										{/each}
									</tbody>
								</table>
							</div>
						{/if}
					</div>

					<aside class="inspector">
						<span class="inspector-label">SELECTED FIELD</span>
						<h3>{selectedTitle()}</h3>
						<span class="location">{selectedLocation()}</span>
						<p>{selectedDescription()}</p>

						<div class="metadata">
							<span>{selectedType()}</span>
							<span>{selectedAccess()}</span>
							<span>{selectedFunctionCode()}</span>
							{#if selectedUnit()}<span>{selectedUnit()}</span>{/if}
						</div>
						<div class="live-value">
							<span>Current animation value</span>
							<strong>{selectedRawValue()}</strong>
						</div>

						<div class="exposure-actions">
							<span class="inspector-label">BLOCK PORTS</span>
							<p>Expose only the values that need to be wired on the canvas.</p>
							<div>
								<button
									class:active={isExposed('drive')}
									disabled={!selected || selected.kind === 'reserved'}
									onclick={() => toggleExposure('drive')}
								>
									{isExposed('drive') ? '✓ ' : ''}Piloter
								</button>
								<button
									class:active={isExposed('observe')}
									disabled={!selected || selected.kind === 'reserved'}
									onclick={() => toggleExposure('observe')}
								>
									{isExposed('observe') ? '✓ ' : ''}Observer
								</button>
							</div>
						</div>

						{#if selected?.kind === 'variable' && selected.variable.scale_factor !== undefined}
							<div class="property-line">
								<span>Scale factor</span>
								<code>{selected.variable.scale_factor}</code>
							</div>
						{/if}

						{#if selectedEnums().length > 0}
							<div class="enum-section">
								<span class="inspector-label">ENUM VALUES</span>
								<div class="enum-list">
									{#each selectedEnums() as item}
										<div><code>{item.value}</code><span>{item.label}</span></div>
									{/each}
								</div>
							</div>
						{/if}

						{#if selected?.kind === 'variable' && selected.variable.bit_fields?.length}
							<div class="enum-section">
								<span class="inspector-label">DEFINED BITS</span>
								<div class="enum-list">
									{#each [...selected.variable.bit_fields].sort((a, b) => b.bit - a.bit) as bit}
										<button onclick={() => selectBit(selected!.variable, bit.bit)}>
											<code>{bit.bit}</code><span>{bit.label}</span>
										</button>
									{/each}
								</div>
							</div>
						{/if}
					</aside>
				</div>
			{/if}
		</div>

		{#if definition}
			<div class="dialog-footer">
				<span class="hint">
					Select a field or named bit, then expose it as a Piloter input or Observer output.
				</span>
				<span class="hint">
					Schema {definition.schema_version} · {protocolLabel}
				</span>
			</div>
		{/if}
	{/if}
</DialogShell>

<style>
	:global(.device-map-dialog) {
		width: min(1120px, calc(100vw - 48px));
		height: min(820px, calc(100vh - 48px));
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	.device-heading,
	.header-actions,
	.viewer-toolbar,
	.map-summary,
	.legend,
	.metadata {
		display: flex;
		align-items: center;
	}

	.device-heading {
		gap: var(--space-sm);
		min-width: 0;
	}

	.device-heading > div:last-child {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.device-image {
		width: 34px;
		height: 42px;
		flex: 0 0 auto;
		object-fit: contain;
	}
	.device-icon {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		border-radius: var(--radius-md);
		color: var(--accent);
		background: var(--accent-bg);
		flex-shrink: 0;
	}

	.device-title {
		font-size: 14px;
		font-weight: 600;
		color: var(--text);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.device-subtitle {
		font-size: 10px;
		color: var(--text-muted);
	}

	.header-actions {
		gap: var(--space-sm);
	}

	.valid-badge {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 4px 8px;
		border-radius: 999px;
		font-size: 10px;
		color: var(--success);
		background: var(--success-bg);
	}

	.secondary-btn,
	.primary-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		border-radius: var(--radius-sm);
		cursor: pointer;
		font-size: 11px;
	}

	.secondary-btn {
		padding: 6px 10px;
		border: 1px solid var(--border);
		background: var(--surface-raised);
		color: var(--text);
	}

	.secondary-btn:hover {
		border-color: var(--border-focus);
		background: var(--surface-hover);
	}

	.primary-btn {
		padding: 8px 14px;
		border: 1px solid var(--accent);
		background: var(--accent);
		color: white;
	}

	.primary-btn:disabled {
		opacity: 0.6;
		cursor: wait;
	}

	.hidden-file-input {
		display: none;
	}

	.dialog-body {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: var(--space-md);
	}

	.import-error {
		margin-bottom: var(--space-md);
		padding: var(--space-sm) var(--space-md);
		border: 1px solid color-mix(in srgb, var(--error) 35%, var(--border));
		border-radius: var(--radius-sm);
		background: var(--error-bg);
		color: var(--error);
		font-size: 11px;
	}

	.import-empty {
		height: 100%;
		min-height: 360px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-lg);
		border: 1px dashed var(--border-focus);
		border-radius: var(--radius-md);
		background: color-mix(in srgb, var(--surface-raised) 45%, transparent);
		text-align: center;
	}

	.import-symbol {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 64px;
		height: 64px;
		border-radius: 18px;
		color: var(--accent);
		background: var(--accent-bg);
	}

	.import-copy {
		display: flex;
		flex-direction: column;
		gap: 5px;
		color: var(--text-muted);
		font-size: 12px;
	}

	.import-copy strong {
		color: var(--text);
		font-size: 15px;
	}

	.import-note {
		font-size: 10px;
	}

	.viewer-toolbar {
		justify-content: space-between;
		gap: var(--space-md);
		flex-wrap: wrap;
		padding-bottom: var(--space-md);
		border-bottom: 1px solid var(--border);
	}

	.view-switch {
		display: flex;
		padding: 3px;
		border-radius: var(--radius-sm);
		background: var(--surface);
	}

	.view-switch button {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 6px 10px;
		border: none;
		border-radius: calc(var(--radius-sm) - 2px);
		background: transparent;
		color: var(--text-muted);
		font-size: 10px;
		cursor: pointer;
	}

	.view-switch button.active {
		background: var(--surface-raised);
		color: var(--accent);
		box-shadow: var(--shadow-sm);
	}

	.map-summary,
	.legend {
		gap: var(--space-sm);
		color: var(--text-muted);
		font-size: 10px;
	}

	.map-summary span {
		padding: 4px 7px;
		border-radius: 999px;
		background: var(--surface);
	}

	.legend span {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.legend i {
		width: 9px;
		height: 9px;
		border-radius: 3px;
	}

	.read-only-dot {
		background: color-mix(in srgb, var(--accent) 30%, var(--surface-raised));
	}

	.read-write-dot {
		background: color-mix(in srgb, var(--warning) 30%, var(--surface-raised));
	}

	.reserved-dot {
		background: color-mix(in srgb, var(--text-muted) 22%, var(--surface-raised));
	}

	.viewer-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 280px;
		gap: var(--space-md);
		padding-top: var(--space-md);
		min-height: 0;
	}

	.map-content {
		min-width: 0;
	}

	.register-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-md);
	}

	.register-row {
		display: grid;
		grid-template-columns: 118px minmax(0, 1fr);
		gap: var(--space-md);
		align-items: center;
	}

	.register-label {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}

	.register-label code {
		color: var(--accent);
		font-weight: 600;
	}

	.register-label span {
		color: var(--text-muted);
		font-size: 9px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.word {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}

	.bit-numbers,
	.field-grid,
	.bit-grid {
		display: grid;
		grid-template-columns: repeat(16, minmax(0, 1fr));
		gap: 3px;
	}

	.bit-numbers span {
		text-align: center;
		color: var(--text-disabled);
		font-size: 8px;
		font-variant-numeric: tabular-nums;
	}

	.field-button,
	.bit-button {
		min-width: 0;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		cursor: pointer;
		transition: border-color var(--transition-fast), box-shadow var(--transition-fast);
	}

	.field-button {
		min-height: 54px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		padding: 6px;
		color: var(--text);
	}

	.field-button span {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 10px;
		font-weight: 600;
	}

	.field-button small {
		color: var(--text-muted);
		font-size: 8px;
	}

	.field-button.read-only,
	.bit-button {
		background: color-mix(in srgb, var(--accent) 13%, var(--surface-raised));
	}

	.field-button.read-write,
	.field-button.write-only {
		background: color-mix(in srgb, var(--warning) 15%, var(--surface-raised));
	}

	.field-button:hover,
	.bit-button:hover,
	.field-button.selected,
	.bit-button.selected {
		border-color: var(--accent);
	}

	.field-button.selected,
	.bit-button.selected {
		box-shadow: 0 0 0 2px var(--accent-bg);
	}

	.bit-button {
		height: 46px;
		padding: 0;
		color: var(--text-muted);
		font-size: 9px;
		font-variant-numeric: tabular-nums;
	}

	.bit-button.reserved {
		background: color-mix(in srgb, var(--text-muted) 9%, var(--surface-raised));
		color: var(--text-disabled);
	}

	.address-gap {
		margin-left: 134px;
		padding: 7px var(--space-sm);
		border-block: 1px dashed var(--border);
		color: var(--text-disabled);
		font-size: 9px;
	}

	.inspector {
		align-self: start;
		display: flex;
		flex-direction: column;
		gap: var(--space-sm);
		padding: var(--space-md);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface-raised);
	}

	.inspector-label {
		color: var(--text-disabled);
		font-size: 9px;
		font-weight: 600;
		letter-spacing: 0.6px;
	}

	.inspector h3 {
		margin: 0;
		color: var(--text);
		font-size: 13px;
	}

	.inspector .location {
		color: var(--accent);
		font-family: var(--font-mono);
		font-size: 9px;
	}

	.inspector p {
		margin: 0;
		color: var(--text-muted);
		font-size: 10px;
		line-height: 1.5;
	}

	.metadata {
		gap: 5px;
		flex-wrap: wrap;
	}

	.metadata span {
		padding: 3px 6px;
		border-radius: 999px;
		background: var(--surface);
		color: var(--text-muted);
		font-size: 9px;
	}

	.live-value {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 10px;
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text-muted);
		font-size: 10px;
	}

	.live-value strong {
		color: var(--accent);
		font-family: var(--font-mono);
		font-size: 15px;
	}

	.exposure-actions {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding-block: var(--space-sm);
		border-block: 1px solid var(--border);
	}

	.exposure-actions p { margin: 0; }
	.exposure-actions > div { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
	.exposure-actions button {
		padding: 7px 8px;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text-muted);
		font-size: 10px;
		cursor: pointer;
	}
	.exposure-actions button.active {
		border-color: var(--accent);
		background: var(--accent-bg);
		color: var(--accent);
	}
	.exposure-actions button:disabled { opacity: 0.45; cursor: not-allowed; }
	.property-line {
		display: flex;
		justify-content: space-between;
		padding-top: var(--space-sm);
		border-top: 1px solid var(--border);
		color: var(--text-muted);
		font-size: 10px;
	}

	.enum-section {
		display: flex;
		flex-direction: column;
		gap: var(--space-xs);
		padding-top: var(--space-sm);
		border-top: 1px solid var(--border);
	}

	.enum-list {
		display: flex;
		flex-direction: column;
		max-height: 220px;
		overflow-y: auto;
	}

	.enum-list > div,
	.enum-list > button {
		display: grid;
		grid-template-columns: 34px minmax(0, 1fr);
		gap: var(--space-xs);
		align-items: start;
		padding: 5px 0;
		border: none;
		border-bottom: 1px solid var(--border);
		background: transparent;
		color: var(--text-muted);
		text-align: left;
		font-size: 9px;
	}

	.enum-list > button {
		cursor: pointer;
	}

	.enum-list > button:hover {
		color: var(--text);
	}

	.enum-list code {
		color: var(--accent);
	}

	.table-wrap {
		overflow-x: auto;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 10px;
	}

	th,
	td {
		padding: 9px var(--space-sm);
		border-bottom: 1px solid var(--border);
		text-align: left;
	}

	th {
		color: var(--text-disabled);
		font-size: 9px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.4px;
	}

	td {
		color: var(--text-muted);
	}

	tbody tr {
		cursor: pointer;
	}

	tbody tr:hover,
	tbody tr.selected {
		background: var(--surface-hover);
	}

	td button {
		padding: 0;
		border: none;
		background: transparent;
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	.dialog-footer {
		display: flex;
		justify-content: space-between;
		gap: var(--space-md);
	}

	@media (max-width: 820px) {
		.viewer-layout {
			grid-template-columns: 1fr;
		}

		.inspector {
			position: static;
		}
	}

	@media (max-width: 620px) {
		:global(.device-map-dialog) {
			width: calc(100vw - 20px);
			height: calc(100vh - 20px);
		}

		.valid-badge,
		.secondary-btn.compact {
			display: none;
		}

		.register-row {
			grid-template-columns: 1fr;
			gap: var(--space-xs);
		}

		.register-label {
			flex-direction: row;
			gap: var(--space-sm);
		}

		.address-gap {
			margin-left: 0;
		}

		.field-button span {
			white-space: normal;
		}

		.legend {
			display: none;
		}
	}
</style>
