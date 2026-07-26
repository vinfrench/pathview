import { browser } from '$app/environment';
import { get, writable } from 'svelte/store';
import type { NodeInstance } from '$lib/nodes/types';
import { COMMUNICATION_TYPES } from '$lib/nodes/communication';

export type CommunicationKind = 'serial' | 'hid';
export type CommunicationStatus =
	| 'unavailable'
	| 'disconnected'
	| 'connecting'
	| 'connected'
	| 'disconnecting'
	| 'error';

export interface CommunicationSessionState {
	nodeId: string;
	kind: CommunicationKind;
	status: CommunicationStatus;
	active: boolean;
	deviceLabel: string | null;
	rxCount: number;
	txCount: number;
	lastRx: number | null;
	error: string | null;
}

interface SerialPortInfo {
	usbVendorId?: number;
	usbProductId?: number;
}

interface SerialOpenOptions {
	baudRate: number;
	dataBits: 7 | 8;
	stopBits: 1 | 2;
	parity: 'none' | 'even' | 'odd';
	flowControl: 'none' | 'hardware';
	bufferSize: number;
}

interface SerialReader {
	read(): Promise<{ value?: Uint8Array; done: boolean }>;
	cancel(): Promise<void>;
	releaseLock(): void;
}

interface SerialWriter {
	write(data: Uint8Array): Promise<void>;
	releaseLock(): void;
}

interface SerialPortLike extends EventTarget {
	readonly readable: { getReader(): SerialReader } | null;
	readonly writable: { getWriter(): SerialWriter } | null;
	open(options: SerialOpenOptions): Promise<void>;
	close(): Promise<void>;
	getInfo(): SerialPortInfo;
}

interface SerialApi {
	requestPort(options?: {
		filters?: Array<{ usbVendorId: number; usbProductId?: number }>;
	}): Promise<SerialPortLike>;
}

interface HidInputReportEvent extends Event {
	data: DataView;
	reportId: number;
}

interface HidDeviceLike extends EventTarget {
	readonly opened: boolean;
	readonly vendorId: number;
	readonly productId: number;
	readonly productName: string;
	open(): Promise<void>;
	close(): Promise<void>;
	sendReport(reportId: number, data: Uint8Array): Promise<void>;
}

interface HidApi {
	requestDevice(options: {
		filters: Array<{
			vendorId?: number;
			productId?: number;
			usagePage?: number;
			usage?: number;
		}>;
	}): Promise<HidDeviceLike[]>;
}

type SerialResource = {
	kind: 'serial';
	port: SerialPortLike;
	reader?: SerialReader;
	closing: boolean;
};

type HidResource = {
	kind: 'hid';
	device: HidDeviceLike;
	onInputReport: (event: Event) => void;
};

type CommunicationResource = SerialResource | HidResource;
type SessionMap = Record<string, CommunicationSessionState>;

const sessions = writable<SessionMap>({});
const resources = new Map<string, CommunicationResource>();
const lastTxValues = new Map<string, number>();
const pendingTx = new Set<string>();
let processingActive = false;

function serialApi(): SerialApi | null {
	if (!browser || !('serial' in navigator)) return null;
	return (navigator as Navigator & { serial: SerialApi }).serial;
}

function hidApi(): HidApi | null {
	if (!browser || !('hid' in navigator)) return null;
	return (navigator as Navigator & { hid: HidApi }).hid;
}

function kindForNode(node: NodeInstance): CommunicationKind | null {
	if (node.type === COMMUNICATION_TYPES.SERIAL) return 'serial';
	if (node.type === COMMUNICATION_TYPES.HID) return 'hid';
	return null;
}

function isSupported(kind: CommunicationKind): boolean {
	return kind === 'serial' ? serialApi() !== null : hidApi() !== null;
}

function defaultSession(nodeId: string, kind: CommunicationKind): CommunicationSessionState {
	return {
		nodeId,
		kind,
		status: isSupported(kind) ? 'disconnected' : 'unavailable',
		active: false,
		deviceLabel: null,
		rxCount: 0,
		txCount: 0,
		lastRx: null,
		error: null
	};
}

function patchSession(
	nodeId: string,
	kind: CommunicationKind,
	patch: Partial<CommunicationSessionState>
): void {
	sessions.update((current) => ({
		...current,
		[nodeId]: {
			...(current[nodeId] ?? defaultSession(nodeId, kind)),
			...patch,
			nodeId,
			kind
		}
	}));
}

function numberParam(node: NodeInstance, name: string, fallback: number): number {
	const value = Number(node.params[name] ?? fallback);
	return Number.isFinite(value) ? value : fallback;
}

function stringParam(node: NodeInstance, name: string, fallback: string): string {
	const value = node.params[name];
	return typeof value === 'string' ? value : fallback;
}

function errorMessage(error: unknown): string {
	if (error instanceof DOMException && error.name === 'NotFoundError') {
		return 'No device was selected.';
	}
	return error instanceof Error ? error.message : String(error);
}

function usbId(value: number | undefined): string {
	return value === undefined ? '????' : value.toString(16).toUpperCase().padStart(4, '0');
}

async function readSerial(nodeId: string, resource: SerialResource): Promise<void> {
	const reader = resource.port.readable?.getReader();
	if (!reader) return;
	resource.reader = reader;

	try {
		while (!resource.closing) {
			const { value, done } = await reader.read();
			if (done) break;
			if (!processingActive || !value?.length) continue;
			patchSession(nodeId, 'serial', {
				active: true,
				rxCount: (get(sessions)[nodeId]?.rxCount ?? 0) + value.length,
				lastRx: value[value.length - 1] ?? null
			});
		}
	} catch (error) {
		if (!resource.closing) {
			patchSession(nodeId, 'serial', {
				status: 'error',
				active: false,
				error: errorMessage(error)
			});
		}
	} finally {
		try {
			reader.releaseLock();
		} catch {
			// Reader may already have released its lock during device removal.
		}
		resource.reader = undefined;
	}
}

async function connectSerial(node: NodeInstance): Promise<boolean> {
	const api = serialApi();
	if (!api) {
		patchSession(node.id, 'serial', {
			status: 'unavailable',
			error: 'WebSerial is unavailable. Use Chrome or Edge over HTTPS or localhost.'
		});
		return false;
	}

	patchSession(node.id, 'serial', { status: 'connecting', error: null });
	try {
		const vendorId = numberParam(node, 'usbVendorId', 0);
		const productId = numberParam(node, 'usbProductId', 0);
		const filters =
			vendorId > 0
				? [{ usbVendorId: vendorId, ...(productId > 0 ? { usbProductId: productId } : {}) }]
				: undefined;
		const port = await api.requestPort(filters ? { filters } : undefined);
		await port.open({
			baudRate: numberParam(node, 'baudRate', 115200),
			dataBits: numberParam(node, 'dataBits', 8) === 7 ? 7 : 8,
			stopBits: numberParam(node, 'stopBits', 1) === 2 ? 2 : 1,
			parity: stringParam(node, 'parity', 'none') as SerialOpenOptions['parity'],
			flowControl: stringParam(
				node,
				'flowControl',
				'none'
			) as SerialOpenOptions['flowControl'],
			bufferSize: numberParam(node, 'bufferSize', 255)
		});

		const info = port.getInfo();
		const resource: SerialResource = { kind: 'serial', port, closing: false };
		resources.set(node.id, resource);
		patchSession(node.id, 'serial', {
			status: 'connected',
			active: processingActive,
			deviceLabel: `VID ${usbId(info.usbVendorId)} · PID ${usbId(info.usbProductId)}`,
			error: null
		});
		void readSerial(node.id, resource);
		return true;
	} catch (error) {
		patchSession(node.id, 'serial', {
			status: 'error',
			active: false,
			deviceLabel: null,
			error: errorMessage(error)
		});
		return false;
	}
}

async function connectHid(node: NodeInstance): Promise<boolean> {
	const api = hidApi();
	if (!api) {
		patchSession(node.id, 'hid', {
			status: 'unavailable',
			error: 'WebHID is unavailable. Use Chrome or Edge over HTTPS or localhost.'
		});
		return false;
	}

	patchSession(node.id, 'hid', { status: 'connecting', error: null });
	try {
		const filter: {
			vendorId?: number;
			productId?: number;
			usagePage?: number;
			usage?: number;
		} = {};
		const vendorId = numberParam(node, 'vendorId', 0);
		const productId = numberParam(node, 'productId', 0);
		const usagePage = numberParam(node, 'usagePage', 0);
		const usage = numberParam(node, 'usage', 0);
		if (vendorId > 0) filter.vendorId = vendorId;
		if (productId > 0) filter.productId = productId;
		if (usagePage > 0) filter.usagePage = usagePage;
		if (usage > 0) filter.usage = usage;

		const filters = Object.keys(filter).length > 0 ? [filter] : [];
		const devices = await api.requestDevice({ filters });
		const device = devices[0];
		if (!device) throw new DOMException('No HID device was selected.', 'NotFoundError');
		if (!device.opened) await device.open();

		const onInputReport = (event: Event) => {
			if (!processingActive) return;
			const report = event as HidInputReportEvent;
			const bytes = new Uint8Array(
				report.data.buffer,
				report.data.byteOffset,
				report.data.byteLength
			);
			patchSession(node.id, 'hid', {
				active: true,
				rxCount: (get(sessions)[node.id]?.rxCount ?? 0) + bytes.length,
				lastRx: bytes[bytes.length - 1] ?? report.reportId
			});
		};
		device.addEventListener('inputreport', onInputReport);
		resources.set(node.id, { kind: 'hid', device, onInputReport });
		patchSession(node.id, 'hid', {
			status: 'connected',
			active: processingActive,
			deviceLabel:
				device.productName ||
				`VID ${usbId(device.vendorId)} · PID ${usbId(device.productId)}`,
			error: null
		});
		return true;
	} catch (error) {
		patchSession(node.id, 'hid', {
			status: 'error',
			active: false,
			deviceLabel: null,
			error: errorMessage(error)
		});
		return false;
	}
}

async function disconnectResource(nodeId: string): Promise<boolean> {
	const resource = resources.get(nodeId);
	const current = get(sessions)[nodeId];
	if (!resource || !current) return true;

	patchSession(nodeId, current.kind, {
		status: 'disconnecting',
		active: false,
		error: null
	});
	try {
		if (resource.kind === 'serial') {
			resource.closing = true;
			try {
				await resource.reader?.cancel();
			} catch {
				// A detached serial reader may reject cancellation.
			}
			await resource.port.close();
		} else {
			resource.device.removeEventListener('inputreport', resource.onInputReport);
			await resource.device.close();
		}
		resources.delete(nodeId);
		patchSession(nodeId, current.kind, {
			status: 'disconnected',
			active: false,
			deviceLabel: null,
			error: null
		});
		return true;
	} catch (error) {
		patchSession(nodeId, current.kind, {
			status: 'error',
			active: false,
			error: errorMessage(error)
		});
		return false;
	}
}

async function transmitValue(node: NodeInstance, value: number): Promise<void> {
	const resource = resources.get(node.id);
	const session = get(sessions)[node.id];
	if (!resource || !session?.active || pendingTx.has(node.id)) return;

	const byte = Math.round(value) & 0xff;
	if (lastTxValues.get(node.id) === byte) return;
	pendingTx.add(node.id);

	try {
		if (resource.kind === 'serial') {
			const writer = resource.port.writable?.getWriter();
			if (!writer) return;
			try {
				await writer.write(new Uint8Array([byte]));
			} finally {
				writer.releaseLock();
			}
		} else {
			await resource.device.sendReport(
				numberParam(node, 'reportId', 0),
				new Uint8Array([byte])
			);
		}
		lastTxValues.set(node.id, byte);
		patchSession(node.id, session.kind, {
			txCount: (get(sessions)[node.id]?.txCount ?? 0) + 1,
			error: null
		});
	} catch (error) {
		patchSession(node.id, session.kind, { error: errorMessage(error) });
	} finally {
		pendingTx.delete(node.id);
	}
}
export const communicationManager = {
	subscribe: sessions.subscribe,

	ensureNodes(nodes: NodeInstance[]): void {
		for (const node of nodes) {
			const kind = kindForNode(node);
			if (!kind || get(sessions)[node.id]) continue;
			patchSession(node.id, kind, {});
		}
	},

	getSession(nodeId: string): CommunicationSessionState | undefined {
		return get(sessions)[nodeId];
	},

	getSnapshot(): Readonly<Record<string, CommunicationSessionState>> {
		return get(sessions);
	},

	processInputs(inputs: ReadonlyMap<string, number>, nodes: NodeInstance[]): void {
		if (!processingActive) return;
		for (const node of nodes) {
			if (!kindForNode(node)) continue;
			const value = inputs.get(`${node.id}:0`);
			if (value === undefined) continue;
			void transmitValue(node, value);
		}
	},

	async connect(node: NodeInstance): Promise<boolean> {
		const kind = kindForNode(node);
		if (!kind) return false;
		if (resources.has(node.id)) await disconnectResource(node.id);
		return kind === 'serial' ? connectSerial(node) : connectHid(node);
	},

	disconnect(nodeId: string): Promise<boolean> {
		return disconnectResource(nodeId);
	},

	start(): void {
		processingActive = true;
		sessions.update((current) =>
			Object.fromEntries(
				Object.entries(current).map(([id, session]) => [
					id,
					{
						...session,
						active: session.status === 'connected'
					}
				])
			)
		);
	},

	pause(): void {
		processingActive = false;
		sessions.update((current) =>
			Object.fromEntries(
				Object.entries(current).map(([id, session]) => [id, { ...session, active: false }])
			)
		);
	},

	stop(): void {
		lastTxValues.clear();
		this.pause();
	}
};
