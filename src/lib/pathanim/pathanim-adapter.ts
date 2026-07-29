import { get, writable } from 'svelte/store';
import { graphStore } from '$lib/stores/graph';
import type { NodeInstance } from '$lib/nodes/types';
import { getNodeExecutionDomain } from '$lib/nodes/executionDomain';
import { COMMUNICATION_TYPES } from '$lib/nodes/communication';
import { FIELDBUS_DEVICE_MAP } from '$lib/nodes/fieldbus';
import { getDeviceMapFromParams } from '$lib/fieldbus/deviceMap';
import { PathAnimCore } from './pathanim-core';
import {
	PathAnimBrowserHost,
	formatPathAnimTime
} from './pathanim-browser-host';
import type {
	CommunicationSessionState,
	CommunicationTransportConfig,
	PathAnimClockState,
	PathAnimGraph,
	PathAnimSnapshot
} from './types';

const core = new PathAnimCore();
const host = new PathAnimBrowserHost({
	readRegister(nodeId, address, functionCode) {
		return core.readModbusRegister(nodeId, address, functionCode);
	},
	writeRegister(nodeId, address, value, functionCode) {
		return core.writeModbusRegister(nodeId, address, value, functionCode);
	}
}, (values) => core.mergeDeviceValues(values));

const emptySnapshot: PathAnimSnapshot = {
	status: 'stopped',
	elapsedMs: 0,
	tick: 0,
	outputs: new Map(),
	inputs: new Map(),
	deviceValues: new Map()
};

const valuesState = writable<PathAnimSnapshot>(emptySnapshot);

function numberParam(node: NodeInstance, name: string, fallback: number): number {
	const value = Number(node.params[name] ?? fallback);
	return Number.isFinite(value) ? value : fallback;
}

function stringParam(node: NodeInstance, name: string, fallback: string): string {
	const value = node.params[name];
	return typeof value === 'string' ? value : fallback;
}

function isPathAnimNode(node: NodeInstance): boolean {
	return getNodeExecutionDomain(node) !== 'pathsim';
}

function toPathAnimGraph(nodes: readonly NodeInstance[]): PathAnimGraph {
	const retainedNodes = nodes.filter(isPathAnimNode);
	const retainedIds = new Set(retainedNodes.map((node) => node.id));

	return {
		nodes: retainedNodes.map((node) => ({
			id: node.id,
			type: node.type,
			domain: getNodeExecutionDomain(node) as 'animation' | 'fieldbus' | 'communication',
			params: { ...node.params }
		})),
		connections: graphStore
			.getAllConnections()
			.map(({ connection }) => connection)
			.filter(
				(connection) =>
					connection.kind !== 'bus' &&
					retainedIds.has(connection.sourceNodeId) &&
					retainedIds.has(connection.targetNodeId)
			)
			.map((connection) => ({
				sourceNodeId: connection.sourceNodeId,
				sourcePortIndex: connection.sourcePortIndex,
				targetNodeId: connection.targetNodeId,
				targetPortIndex: connection.targetPortIndex
			}))
	};
}

function connectedModbusSlaves(
	serialNodeId: string,
	nodes: readonly NodeInstance[]
): Array<{ nodeId: string; unitId: number }> {
	const adjacency = new Map<string, Set<string>>();
	for (const { connection } of graphStore.getAllConnections()) {
		if (connection.kind !== 'bus') continue;
		const source = adjacency.get(connection.sourceNodeId) ?? new Set<string>();
		const target = adjacency.get(connection.targetNodeId) ?? new Set<string>();
		source.add(connection.targetNodeId);
		target.add(connection.sourceNodeId);
		adjacency.set(connection.sourceNodeId, source);
		adjacency.set(connection.targetNodeId, target);
	}

	const reachable = new Set<string>([serialNodeId]);
	const pending = [serialNodeId];
	while (pending.length > 0) {
		const current = pending.shift();
		if (!current) break;
		for (const neighbor of adjacency.get(current) ?? []) {
			if (reachable.has(neighbor)) continue;
			reachable.add(neighbor);
			pending.push(neighbor);
		}
	}

	const slaves: Array<{ nodeId: string; unitId: number }> = [];
	for (const node of nodes) {
		if (node.type !== FIELDBUS_DEVICE_MAP || !reachable.has(node.id)) continue;
		const definition = getDeviceMapFromParams(node.params);
		if (!definition?.supported_protocols.includes('modbus_rtu')) continue;
		const unitId = Math.trunc(numberParam(node, 'deviceAddress', 1));
		if (unitId < 1 || unitId > 247) continue;
		slaves.push({ nodeId: node.id, unitId });
	}
	return slaves;
}

function toTransportConfig(
	node: NodeInstance,
	nodes: readonly NodeInstance[]
): CommunicationTransportConfig | null {
	if (node.type === COMMUNICATION_TYPES.SERIAL) {
		const vendorId = numberParam(node, 'usbVendorId', 0);
		const productId = numberParam(node, 'usbProductId', 0);
		return {
			kind: 'serial',
			nodeId: node.id,
			protocol: stringParam(node, 'protocol', 'modbus_rtu_soft_slave') === 'raw' ? 'raw' : 'modbus_rtu_soft_slave',
			modbusSlaves: connectedModbusSlaves(node.id, nodes),
			baudRate: numberParam(node, 'baudRate', 115200),
			dataBits: numberParam(node, 'dataBits', 8) === 7 ? 7 : 8,
			stopBits: numberParam(node, 'stopBits', 1) === 2 ? 2 : 1,
			parity: stringParam(node, 'parity', 'none') as 'none' | 'even' | 'odd',
			flowControl: stringParam(node, 'flowControl', 'none') as 'none' | 'hardware',
			bufferSize: numberParam(node, 'bufferSize', 255),
			...(vendorId > 0 ? { usbVendorId: vendorId } : {}),
			...(productId > 0 ? { usbProductId: productId } : {})
		};
	}

	if (node.type === COMMUNICATION_TYPES.HID) {
		const vendorId = numberParam(node, 'vendorId', 0);
		const productId = numberParam(node, 'productId', 0);
		const usagePage = numberParam(node, 'usagePage', 0);
		const usage = numberParam(node, 'usage', 0);
		return {
			kind: 'hid',
			nodeId: node.id,
			reportId: numberParam(node, 'reportId', 0),
			...(vendorId > 0 ? { vendorId } : {}),
			...(productId > 0 ? { productId } : {}),
			...(usagePage > 0 ? { usagePage } : {}),
			...(usage > 0 ? { usage } : {})
		};
	}

	return null;
}

function communicationConfigs(
	nodes: readonly NodeInstance[]
): CommunicationTransportConfig[] {
	return nodes
		.map((node) => toTransportConfig(node, nodes))
		.filter((config): config is CommunicationTransportConfig => config !== null);
}

function evaluateClock(clock: PathAnimClockState): void {
	const nodes = graphStore.getAllNodes();
	const graph = toPathAnimGraph(nodes);
	core.loadGraph(graph);
	host.ensureConfigs(communicationConfigs(nodes));
	host.syncPathAnim(graph, clock);

	if (clock.status === 'stopped') {
		valuesState.set(core.stop(clock.tick));
		return;
	}
	const snapshot = core.advance(
		clock.elapsedMs,
		clock.tick,
		clock.status,
		host.getGraphOutputs()
	);
	host.processInputs(snapshot.inputs);
	valuesState.set(snapshot);
}

let runtimeUsers = 0;
let unsubscribeClock: (() => void) | undefined;

export function startPathAnimRuntime(): () => void {
	runtimeUsers += 1;
	if (!unsubscribeClock) unsubscribeClock = host.clock.subscribe(evaluateClock);

	return () => {
		runtimeUsers = Math.max(0, runtimeUsers - 1);
		if (runtimeUsers === 0 && unsubscribeClock) {
			unsubscribeClock();
			unsubscribeClock = undefined;
		}
	};
}

export const animationClock = {
	subscribe: (subscriber: (state: PathAnimClockState) => void) =>
		host.clock.subscribe(subscriber),
	start: () => host.clock.start(),
	pause: () => host.clock.pause(),
	stop: () => host.clock.stop(),
	toggle: () => host.clock.toggle()
};

export const animationValuesStore = {
	subscribe: valuesState.subscribe,

	getOutput(nodeId: string, portIndex = 0): number | undefined {
		return get(valuesState).outputs.get(nodeId)?.[portIndex];
	},

	getInput(nodeId: string, portIndex = 0): number | undefined {
		return get(valuesState).inputs.get(`${nodeId}:${portIndex}`);
	},

	getSnapshot(): PathAnimSnapshot {
		return get(valuesState);
	}
};

export const communicationManager = {
	subscribe: (subscriber: (sessions: Record<string, CommunicationSessionState>) => void) =>
		host.subscribeSessions(subscriber),

	ensureNodes(_nodes: NodeInstance[]): void {
		host.ensureConfigs(communicationConfigs(graphStore.getAllNodes()));
	},

	getSession(nodeId: string): CommunicationSessionState | undefined {
		return host.getSession(nodeId);
	},

	getSnapshot(): Readonly<Record<string, CommunicationSessionState>> {
		return host.getSessions();
	},

	processInputs(inputs: ReadonlyMap<string, number>, nodes: NodeInstance[]): void {
		host.ensureConfigs(communicationConfigs(nodes));
		host.processInputs(inputs);
	},

	async connect(node: NodeInstance): Promise<boolean> {
		const nodes = graphStore.getAllNodes();
		const graph = toPathAnimGraph(nodes);
		core.loadGraph(graph);
		host.syncPathAnim(graph, host.clock.getSnapshot());
		const config = toTransportConfig(node, nodes);
		return config ? host.connect(config) : false;
	},

	disconnect(nodeId: string): Promise<boolean> {
		return host.disconnect(nodeId);
	},

	start(): void {
		host.start();
	},

	pause(): void {
		host.pause();
	},

	stop(): void {
		host.stop();
	}
};

export const pathAnimAdapter = {
	core,
	host,
	startRuntime: startPathAnimRuntime,
	getSnapshot: () => core.getSnapshot(),
	loadCurrentGraph(): void {
		const nodes = graphStore.getAllNodes();
		const graph = toPathAnimGraph(nodes);
		core.loadGraph(graph);
		host.ensureConfigs(communicationConfigs(nodes));
		host.syncPathAnim(graph, host.clock.getSnapshot());
	}
};

export const formatAnimationTime = formatPathAnimTime;
export type AnimationValuesState = PathAnimSnapshot;

