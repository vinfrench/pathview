import { writable } from 'svelte/store';

const internal = writable<string | null>(null);

export const deviceMapDialogStore = {
	subscribe: internal.subscribe,
	open(nodeId: string): void {
		internal.set(nodeId);
	},
	close(): void {
		internal.set(null);
	}
};

export const openDeviceMapDialog = (nodeId: string) => deviceMapDialogStore.open(nodeId);
export const closeDeviceMapDialog = () => deviceMapDialogStore.close();
