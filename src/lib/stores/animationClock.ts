import { get, writable } from 'svelte/store';

export type AnimationClockStatus = 'stopped' | 'running' | 'paused';

export interface AnimationClockState {
	status: AnimationClockStatus;
	elapsedMs: number;
	tick: number;
}

const TICK_INTERVAL_MS = 100;

const state = writable<AnimationClockState>({
	status: 'stopped',
	elapsedMs: 0,
	tick: 0
});

let intervalId: ReturnType<typeof setInterval> | undefined;
let accumulatedMs = 0;
let startedAt = 0;
let tick = 0;

function now(): number {
	return typeof performance === 'undefined' ? Date.now() : performance.now();
}

function clearTimer() {
	if (intervalId !== undefined) {
		clearInterval(intervalId);
		intervalId = undefined;
	}
}

function publishRunningTime() {
	tick += 1;
	state.set({
		status: 'running',
		elapsedMs: accumulatedMs + (now() - startedAt),
		tick
	});
}

export const animationClock = {
	subscribe: state.subscribe,

	start(): void {
		if (intervalId !== undefined) return;
		startedAt = now();
		publishRunningTime();
		intervalId = setInterval(publishRunningTime, TICK_INTERVAL_MS);
	},

	pause(): void {
		if (intervalId === undefined) return;
		accumulatedMs += now() - startedAt;
		clearTimer();
		tick += 1;
		state.set({ status: 'paused', elapsedMs: accumulatedMs, tick });
	},

	stop(): void {
		clearTimer();
		accumulatedMs = 0;
		startedAt = 0;
		tick += 1;
		state.set({ status: 'stopped', elapsedMs: 0, tick });
	},

	toggle(): void {
		const status = get(state).status;

		if (status === 'running') {
			this.pause();
		} else {
			this.start();
		}
	}
};

export function formatAnimationTime(elapsedMs: number): string {
	const totalSeconds = Math.floor(elapsedMs / 1000);
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds % 60;
	const tenths = Math.floor((elapsedMs % 1000) / 100);

	return [
		String(hours).padStart(2, '0'),
		String(minutes).padStart(2, '0'),
		String(seconds).padStart(2, '0'),
		String(tenths)
	].join(':');
}
