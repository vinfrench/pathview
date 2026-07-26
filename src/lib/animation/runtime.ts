import type { NodeInstance } from '$lib/nodes/types';
import { nodeRegistry } from '$lib/nodes/registry';
import {
	ANIMATION_SOURCE_TYPES
} from '$lib/nodes/animationSources';
import { areExecutionDomainsCompatible, getNodeExecutionDomain } from '$lib/nodes/executionDomain';
import { graphStore } from '$lib/stores/graph';
import { COMMUNICATION_TYPES } from '$lib/nodes/communication';
import { communicationManager } from '$lib/communication/manager';
import { animationClock, type AnimationClockStatus } from '$lib/stores/animationClock';
import {
	clearAnimationValues,
	createAnimationInputKey,
	publishAnimationValues
} from './values';

type SourceEvaluator = (node: NodeInstance, timeSeconds: number) => number;

function numericParam(node: NodeInstance, name: string, fallback = 0): number {
	const definition = nodeRegistry.get(node.type);
	const defaultValue = definition?.params.find((param) => param.name === name)?.default;
	const rawValue = node.params[name] ?? defaultValue ?? fallback;
	const value = typeof rawValue === 'number' ? rawValue : Number(rawValue);
	return Number.isFinite(value) ? value : fallback;
}

const evaluators: Readonly<Record<string, SourceEvaluator>> = {
	[ANIMATION_SOURCE_TYPES.CONSTANT]: (node) => numericParam(node, 'value', 1),

	[ANIMATION_SOURCE_TYPES.SINUSOIDAL]: (node, time) => {
		const amplitude = numericParam(node, 'amplitude', 1);
		const frequency = numericParam(node, 'frequency', 1);
		const phase = numericParam(node, 'phase', 0);
		return amplitude * Math.sin(2 * Math.PI * frequency * time + phase);
	},

	[ANIMATION_SOURCE_TYPES.STEP]: (node, time) => {
		const amplitude = numericParam(node, 'amplitude', 1);
		const delay = numericParam(node, 'tau', 0);
		return time >= delay ? amplitude : 0;
	},

	[ANIMATION_SOURCE_TYPES.SQUARE]: (node, time) => {
		const amplitude = numericParam(node, 'amplitude', 1);
		const frequency = numericParam(node, 'frequency', 1);
		const phase = numericParam(node, 'phase', 0);
		return Math.sin(2 * Math.PI * frequency * time + phase) >= 0 ? amplitude : -amplitude;
	},

	[ANIMATION_SOURCE_TYPES.TRIANGLE]: (node, time) => {
		const amplitude = numericParam(node, 'amplitude', 1);
		const frequency = numericParam(node, 'frequency', 1);
		const phase = numericParam(node, 'phase', 0);
		return (2 * amplitude / Math.PI) * Math.asin(
			Math.sin(2 * Math.PI * frequency * time + phase)
		);
	},

	[ANIMATION_SOURCE_TYPES.RAMP]: (node, time) => {
		const slope = numericParam(node, 'slope', 1);
		const initialValue = numericParam(node, 'initialValue', 0);
		const startTime = Math.max(0, numericParam(node, 'startTime', 0));
		return initialValue + slope * Math.max(0, time - startTime);
	}
};

let runtimeUsers = 0;
let unsubscribeClock: (() => void) | undefined;

function evaluate(
	elapsedMs: number,
	tick: number,
	status: Exclude<AnimationClockStatus, 'stopped'> = 'running'
) {
	const nodes = graphStore.getAllNodes();
	const nodesById = new Map(nodes.map((node) => [node.id, node]));
	const outputs = new Map<string, readonly number[]>();
	const timeSeconds = elapsedMs / 1000;

	for (const node of nodes) {
		if (getNodeExecutionDomain(node) !== 'animation') continue;
		const evaluator = evaluators[node.type];
		if (!evaluator) continue;
		outputs.set(node.id, [evaluator(node, timeSeconds)]);
	}

	const communicationSessions = communicationManager.getSnapshot();
	for (const node of nodes) {
		if (
			node.type !== COMMUNICATION_TYPES.SERIAL &&
			node.type !== COMMUNICATION_TYPES.HID
		) continue;
		const session = communicationSessions[node.id];
		outputs.set(node.id, [
			session?.lastRx ?? 0,
			session?.status === 'connected' ? 1 : 0
		]);
	}

	const inputs = new Map<string, number>();
	for (const { connection } of graphStore.getAllConnections()) {
		const source = nodesById.get(connection.sourceNodeId);
		const target = nodesById.get(connection.targetNodeId);
		if (!source || !target || !areExecutionDomainsCompatible(source, target)) continue;
		const value = outputs.get(source.id)?.[connection.sourcePortIndex];
		if (value === undefined) continue;
		inputs.set(createAnimationInputKey(target.id, connection.targetPortIndex), value);
	}

	communicationManager.processInputs(inputs, nodes);

	publishAnimationValues({
		status,
		elapsedMs,
		tick,
		outputs,
		inputs
	});
}

/**
 * Starts the browser-side animation evaluator. Calls are reference counted so
 * multiple UI consumers can safely share the singleton runtime.
 */
export function startAnimationRuntime(): () => void {
	runtimeUsers += 1;

	if (!unsubscribeClock) {
		unsubscribeClock = animationClock.subscribe((clock) => {
			if (clock.status === 'stopped') {
				clearAnimationValues(clock.tick);
				return;
			}
			if (clock.status === 'paused') {
				evaluate(clock.elapsedMs, clock.tick, 'paused');
				return;
			}
			evaluate(clock.elapsedMs, clock.tick);
		});
	}

	return () => {
		runtimeUsers = Math.max(0, runtimeUsers - 1);
		if (runtimeUsers === 0 && unsubscribeClock) {
			unsubscribeClock();
			unsubscribeClock = undefined;
		}
	};
}
