import type {
	PathAnimClockStatus,
	PathAnimExternalOutputs,
	PathAnimGraph,
	PathAnimNode,
	PathAnimNodeEvaluator,
	PathAnimPlugin,
	PathAnimPluginRegistry,
	PathAnimSnapshot
} from './types';
import {
	deviceValueKey,
	getDeviceMapExposures,
	getDeviceMapFromParams,
	readDeviceModbusRegister,
	writeDeviceModbusRegister
} from '../fieldbus/deviceMap';

const EMPTY_GRAPH: PathAnimGraph = {
	nodes: [],
	connections: []
};

function numericParam(node: PathAnimNode, name: string, fallback = 0): number {
	const value = Number(node.params[name] ?? fallback);
	return Number.isFinite(value) ? value : fallback;
}

const builtInEvaluators: Readonly<Record<string, PathAnimNodeEvaluator>> = {
	ConstantSourceAnimation: (node) => numericParam(node, 'value', 1),

	SinusoidalSourceAnimation: (node, time) => {
		const amplitude = numericParam(node, 'amplitude', 1);
		const frequency = numericParam(node, 'frequency', 1);
		const phase = numericParam(node, 'phase', 0);
		return amplitude * Math.sin(2 * Math.PI * frequency * time + phase);
	},

	StepSourceAnimation: (node, time) => {
		const amplitude = numericParam(node, 'amplitude', 1);
		const delay = numericParam(node, 'tau', 0);
		return time >= delay ? amplitude : 0;
	},

	SquareWaveAnimation: (node, time) => {
		const amplitude = numericParam(node, 'amplitude', 1);
		const frequency = numericParam(node, 'frequency', 1);
		const phase = numericParam(node, 'phase', 0);
		return Math.sin(2 * Math.PI * frequency * time + phase) >= 0
			? amplitude
			: -amplitude;
	},

	TriangleWaveAnimation: (node, time) => {
		const amplitude = numericParam(node, 'amplitude', 1);
		const frequency = numericParam(node, 'frequency', 1);
		const phase = numericParam(node, 'phase', 0);
		return (
			(2 * amplitude / Math.PI) *
			Math.asin(Math.sin(2 * Math.PI * frequency * time + phase))
		);
	},

	RampSourceAnimation: (node, time) => {
		const slope = numericParam(node, 'slope', 1);
		const initialValue = numericParam(node, 'initialValue', 0);
		const startTime = Math.max(0, numericParam(node, 'startTime', 0));
		return initialValue + slope * Math.max(0, time - startTime);
	}
};

/**
 * Framework-independent PathAnim execution kernel.
 *
 * It deliberately knows nothing about Svelte, PathView stores or browser APIs.
 * The adapter supplies a normalized graph and the host supplies external I/O.
 */
export class PathAnimCore implements PathAnimPluginRegistry {
	private graph: PathAnimGraph = EMPTY_GRAPH;
	private readonly evaluators = new Map<string, PathAnimNodeEvaluator>(
		Object.entries(builtInEvaluators)
	);
	private snapshot: PathAnimSnapshot = this.emptySnapshot();
	private readonly deviceValues = new Map<string, number>();

	loadGraph(graph: PathAnimGraph): void {
		this.graph = graph;
	}

	registerPlugin(plugin: PathAnimPlugin): void {
		plugin.register(this);
	}

	registerEvaluator(type: string, evaluator: PathAnimNodeEvaluator): void {
		this.evaluators.set(type, evaluator);
	}

	advance(
		elapsedMs: number,
		tick: number,
		status: Exclude<PathAnimClockStatus, 'stopped'>,
		externalOutputs: PathAnimExternalOutputs = new Map()
	): PathAnimSnapshot {
		const outputs = new Map<string, readonly number[]>();
		const timeSeconds = elapsedMs / 1000;

		for (const node of this.graph.nodes) {
			if (node.domain !== 'animation') continue;
			const evaluator = this.evaluators.get(node.type);
			if (!evaluator) continue;
			outputs.set(node.id, [evaluator(node, timeSeconds)]);
		}

		for (const [nodeId, values] of externalOutputs) {
			outputs.set(nodeId, values);
		}

		this.publishDeviceOutputs(outputs);
		let propagatedInputs = this.propagate(outputs);
		this.applyDeviceInputs(propagatedInputs);
		this.publishDeviceOutputs(outputs);
		propagatedInputs = this.propagate(outputs);

		this.snapshot = {
			status,
			elapsedMs,
			tick,
			outputs,
			inputs: propagatedInputs,
			deviceValues: new Map(this.deviceValues)
		};
		return this.snapshot;
	}

	stop(tick = 0): PathAnimSnapshot {
		this.deviceValues.clear();
		this.snapshot = this.emptySnapshot(tick);
		return this.snapshot;
	}

	getSnapshot(): PathAnimSnapshot {
		return this.snapshot;
	}

	getDeviceValues(): ReadonlyMap<string, number> {
		return this.deviceValues;
	}

	/** Imports device values produced by the browser worker. */
	mergeDeviceValues(values: Iterable<readonly [string, number]>): void {
		for (const [key, value] of values) {
			if (Number.isFinite(value)) this.deviceValues.set(key, value);
		}
	}

	readModbusRegister(
		nodeId: string,
		address: number,
		functionCode: 3 | 4
	): number | undefined {
		const node = this.graph.nodes.find(
			(candidate) => candidate.id === nodeId && candidate.type === 'FieldbusDeviceMap'
		);
		const definition = node ? getDeviceMapFromParams(node.params) : null;
		if (!definition) return undefined;
		return readDeviceModbusRegister(
			definition,
			address,
			functionCode,
			(variableId) => this.deviceValues.get(deviceValueKey(nodeId, variableId)) ?? 0
		);
	}

	writeModbusRegister(
		nodeId: string,
		address: number,
		value: number,
		functionCode: 6 | 16
	): boolean {
		const node = this.graph.nodes.find(
			(candidate) => candidate.id === nodeId && candidate.type === 'FieldbusDeviceMap'
		);
		const definition = node ? getDeviceMapFromParams(node.params) : null;
		if (!definition) return false;
		return writeDeviceModbusRegister(
			definition,
			address,
			value,
			functionCode,
			(variableId, nextValue) => {
				this.deviceValues.set(deviceValueKey(nodeId, variableId), nextValue);
			}
		);
	}

	private propagate(outputs: ReadonlyMap<string, readonly number[]>): Map<string, number> {
		const inputs = new Map<string, number>();
		for (const connection of this.graph.connections) {
			const value = outputs.get(connection.sourceNodeId)?.[connection.sourcePortIndex];
			if (value === undefined) continue;
			inputs.set(`${connection.targetNodeId}:${connection.targetPortIndex}`, value);
		}
		return inputs;
	}

	private publishDeviceOutputs(outputs: Map<string, readonly number[]>): void {
		for (const node of this.graph.nodes) {
			if (node.type !== 'FieldbusDeviceMap') continue;
			const observed = getDeviceMapExposures(node.params).filter(
				(exposure) => exposure.role === 'observe'
			);
			outputs.set(node.id, observed.map((exposure) => {
				const value = this.deviceValues.get(deviceValueKey(node.id, exposure.variableId)) ?? 0;
				return exposure.bit === undefined ? value : ((Math.trunc(value) >>> exposure.bit) & 1);
			}));
		}
	}

	private applyDeviceInputs(inputs: ReadonlyMap<string, number>): void {
		for (const node of this.graph.nodes) {
			if (node.type !== 'FieldbusDeviceMap') continue;
			const driven = getDeviceMapExposures(node.params).filter(
				(exposure) => exposure.role === 'drive'
			);
			driven.forEach((exposure, index) => {
				const input = inputs.get(`${node.id}:${index}`);
				if (input === undefined || !Number.isFinite(input)) return;
				const key = deviceValueKey(node.id, exposure.variableId);
				if (exposure.bit === undefined) {
					this.deviceValues.set(key, input);
					return;
				}
				const current = Math.trunc(this.deviceValues.get(key) ?? 0);
				const mask = 1 << exposure.bit;
				this.deviceValues.set(key, input >= 0.5 ? current | mask : current & ~mask);
			});
		}
	}
	private emptySnapshot(tick = 0): PathAnimSnapshot {
		return {
			status: 'stopped',
			elapsedMs: 0,
			tick,
			outputs: new Map(),
			inputs: new Map(),
			deviceValues: new Map()
		};
	}
}

