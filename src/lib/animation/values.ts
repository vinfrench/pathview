import { get, writable } from 'svelte/store';
import type { AnimationClockStatus } from '$lib/stores/animationClock';

export interface AnimationValuesState {
	status: AnimationClockStatus;
	elapsedMs: number;
	tick: number;
	outputs: ReadonlyMap<string, readonly number[]>;
	inputs: ReadonlyMap<string, number>;
}

const emptyState: AnimationValuesState = {
	status: 'stopped',
	elapsedMs: 0,
	tick: 0,
	outputs: new Map(),
	inputs: new Map()
};

const state = writable<AnimationValuesState>(emptyState);

function inputKey(nodeId: string, portIndex: number): string {
	return `${nodeId}:${portIndex}`;
}

export const animationValuesStore = {
	subscribe: state.subscribe,

	getOutput(nodeId: string, portIndex = 0): number | undefined {
		return get(state).outputs.get(nodeId)?.[portIndex];
	},

	getInput(nodeId: string, portIndex = 0): number | undefined {
		return get(state).inputs.get(inputKey(nodeId, portIndex));
	},

	getSnapshot(): AnimationValuesState {
		return get(state);
	}
};

export function publishAnimationValues(next: AnimationValuesState): void {
	state.set(next);
}

export function clearAnimationValues(tick = 0): void {
	state.set({
		...emptyState,
		tick,
		outputs: new Map(),
		inputs: new Map()
	});
}

export function createAnimationInputKey(nodeId: string, portIndex: number): string {
	return inputKey(nodeId, portIndex);
}
