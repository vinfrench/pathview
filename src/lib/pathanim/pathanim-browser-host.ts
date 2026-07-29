import type {
	CommunicationKind,
	CommunicationSessionState,
	CommunicationTransportConfig,
	HidTransportConfig,
	PathAnimClockState,
	PathAnimGraph,
	SerialTransportConfig
} from './types';
import { ModbusRtuSoftSlave, type ModbusRegisterBank } from './modbus-rtu';
import { PathAnimWorkerClient } from './pathanim-worker-client';
import type { WorkerSessionPatch } from './pathanim-worker-protocol';

type Subscriber<T> = (value: T) => void;
type SessionMap = Record<string, CommunicationSessionState>;

class ObservableValue<T> {
	private readonly subscribers = new Set<Subscriber<T>>();

	constructor(private value: T) {}

	subscribe(subscriber: Subscriber<T>): () => void {
		subscriber(this.value);
		this.subscribers.add(subscriber);
		return () => this.subscribers.delete(subscriber);
	}

	get(): T {
		return this.value;
	}

	set(value: T): void {
		this.value = value;
		for (const subscriber of this.subscribers) subscriber(value);
	}

	update(updater: (current: T) => T): void {
		this.set(updater(this.value));
	}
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
	getPorts(): Promise<SerialPortLike[]>;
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
	modbus: ModbusRtuSoftSlave;
	writeChain: Promise<void>;
};

type HidResource = {
	kind: 'hid';
	device: HidDeviceLike;
	onInputReport: (event: Event) => void;
};

type WorkerSerialResource = {
	kind: 'serial-worker';
};

type CommunicationResource = SerialResource | WorkerSerialResource | HidResource;

const TICK_INTERVAL_MS = 100;

function monotonicNow(): number {
	return typeof performance === 'undefined' ? Date.now() : performance.now();
}

/**
 * Browser-owned wall clock. PathAnim Core receives elapsed time from this host
 * and therefore remains independent from setInterval and browser scheduling.
 */
export class PathAnimBrowserClock {
	private readonly state = new ObservableValue<PathAnimClockState>({
		status: 'stopped',
		elapsedMs: 0,
		tick: 0
	});
	private intervalId: ReturnType<typeof setInterval> | undefined;
	private accumulatedMs = 0;
	private startedAt = 0;
	private tick = 0;

	subscribe(subscriber: Subscriber<PathAnimClockState>): () => void {
		return this.state.subscribe(subscriber);
	}

	getSnapshot(): PathAnimClockState {
		return this.state.get();
	}

	start(): void {
		if (this.intervalId !== undefined) return;
		this.startedAt = monotonicNow();
		this.publishRunningTime();
		this.intervalId = setInterval(() => this.publishRunningTime(), TICK_INTERVAL_MS);
	}

	pause(): void {
		if (this.intervalId === undefined) return;
		this.accumulatedMs += monotonicNow() - this.startedAt;
		this.clearTimer();
		this.tick += 1;
		this.state.set({
			status: 'paused',
			elapsedMs: this.accumulatedMs,
			tick: this.tick
		});
	}

	stop(): void {
		this.clearTimer();
		this.accumulatedMs = 0;
		this.startedAt = 0;
		this.tick += 1;
		this.state.set({ status: 'stopped', elapsedMs: 0, tick: this.tick });
	}

	toggle(): void {
		if (this.state.get().status === 'running') this.pause();
		else this.start();
	}

	private clearTimer(): void {
		if (this.intervalId === undefined) return;
		clearInterval(this.intervalId);
		this.intervalId = undefined;
	}

	private publishRunningTime(): void {
		this.tick += 1;
		this.state.set({
			status: 'running',
			elapsedMs: this.accumulatedMs + (monotonicNow() - this.startedAt),
			tick: this.tick
		});
	}
}

function serialApi(): SerialApi | null {
	if (typeof navigator === 'undefined' || !('serial' in navigator)) return null;
	return (navigator as Navigator & { serial: SerialApi }).serial;
}

function hidApi(): HidApi | null {
	if (typeof navigator === 'undefined' || !('hid' in navigator)) return null;
	return (navigator as Navigator & { hid: HidApi }).hid;
}

function isSupported(kind: CommunicationKind): boolean {
	return kind === 'serial' ? serialApi() !== null : hidApi() !== null;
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

/**
 * Browser-specific host for physical communication.
 *
 * It depends only on normalized transport configurations from PathAnim. It
 * deliberately has no knowledge of PathView nodes, registries or Svelte.
 */
export class PathAnimBrowserHost {
	readonly clock = new PathAnimBrowserClock();

	private readonly sessions = new ObservableValue<SessionMap>({});
	private readonly configs = new Map<string, CommunicationTransportConfig>();
	private readonly resources = new Map<string, CommunicationResource>();
	private readonly lastTxValues = new Map<string, number>();
	private readonly pendingTx = new Set<string>();
	private readonly workerClient: PathAnimWorkerClient;
	private processingActive = false;

	constructor(
		private readonly registerBank: ModbusRegisterBank | null = null,
		private readonly onWorkerDeviceValues: (values: Array<[string, number]>) => void = () => undefined
	) {
		this.workerClient = new PathAnimWorkerClient(
			(nodeId, patch) => this.applyWorkerSessionPatch(nodeId, patch),
			(values) => this.onWorkerDeviceValues(values)
		);
	}

	subscribeSessions(subscriber: Subscriber<SessionMap>): () => void {
		return this.sessions.subscribe(subscriber);
	}

	syncPathAnim(graph: PathAnimGraph, clock: PathAnimClockState): void {
		this.workerClient.syncGraph(graph);
		this.workerClient.syncClock(clock);
	}

	ensureConfigs(configs: readonly CommunicationTransportConfig[]): void {
		for (const config of configs) {
			this.configs.set(config.nodeId, config);
			const existing = this.sessions.get()[config.nodeId];
			if (!existing) {
				this.patchSession(config.nodeId, config.kind, {});
				continue;
			}
			if (config.kind === 'serial') {
				const protocolLabel = config.protocol === 'modbus_rtu_soft_slave'
					? 'Modbus RTU Soft Slave'
					: 'Raw serial';
				if (
					existing.protocolLabel !== protocolLabel ||
					existing.slaveCount !== config.modbusSlaves.length
				) {
					this.patchSession(config.nodeId, 'serial', {
						protocolLabel,
						slaveCount: config.modbusSlaves.length
					});
				}
			}
		}
	}

	getSession(nodeId: string): CommunicationSessionState | undefined {
		return this.sessions.get()[nodeId];
	}

	getSessions(): Readonly<SessionMap> {
		return this.sessions.get();
	}

	getGraphOutputs(): ReadonlyMap<string, readonly number[]> {
		const outputs = new Map<string, readonly number[]>();
		for (const [nodeId, session] of Object.entries(this.sessions.get())) {
			// Serial receive/status values remain available in the communication
			// manager, but are no longer exposed as graph ports. HID publishes
			// only its received input report.
			if (this.configs.get(nodeId)?.kind !== 'hid') continue;
			outputs.set(nodeId, [session.lastRx ?? 0]);
		}
		return outputs;
	}

	async connect(config: CommunicationTransportConfig): Promise<boolean> {
		this.configs.set(config.nodeId, config);
		if (this.resources.has(config.nodeId)) await this.disconnect(config.nodeId);
		return config.kind === 'serial'
			? this.connectSerial(config)
			: this.connectHid(config);
	}

	async disconnect(nodeId: string): Promise<boolean> {
		const resource = this.resources.get(nodeId);
		const current = this.sessions.get()[nodeId];
		if (!resource || !current) return true;

		this.patchSession(nodeId, current.kind, {
			status: 'disconnecting',
			active: false,
			error: null
		});

		try {
			if (resource.kind === 'serial-worker') {
				await this.workerClient.disconnectSerial(nodeId);
			} else if (resource.kind === 'serial') {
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

			this.resources.delete(nodeId);
			this.patchSession(nodeId, current.kind, {
				status: 'disconnected',
				active: false,
				deviceLabel: null,
				executionLabel: null,
				error: null
			});
			return true;
		} catch (error) {
			this.patchSession(nodeId, current.kind, {
				status: 'error',
				active: false,
				error: errorMessage(error)
			});
			return false;
		}
	}

	processInputs(inputs: ReadonlyMap<string, number>): void {
		if (!this.processingActive) return;
		for (const config of this.configs.values()) {
			const value = inputs.get(`${config.nodeId}:0`);
			if (value === undefined) continue;
			void this.transmitValue(config, value);
		}
	}

	start(): void {
		this.processingActive = true;
		this.workerClient.setActive(true);
		this.sessions.update((current) =>
			Object.fromEntries(
				Object.entries(current).map(([id, session]) => [
					id,
					{ ...session, active: session.status === 'connected' }
				])
			)
		);
	}

	pause(): void {
		this.processingActive = false;
		this.workerClient.setActive(false);
		for (const resource of this.resources.values()) {
			if (resource.kind === 'serial') resource.modbus.reset();
		}
		this.sessions.update((current) =>
			Object.fromEntries(
				Object.entries(current).map(([id, session]) => [
					id,
					{ ...session, active: false }
				])
			)
		);
	}

	stop(): void {
		this.lastTxValues.clear();
		this.pause();
	}

	private defaultSession(
		nodeId: string,
		kind: CommunicationKind
	): CommunicationSessionState {
		return {
			nodeId,
			kind,
			status: isSupported(kind) ? 'disconnected' : 'unavailable',
			active: false,
			deviceLabel: null,
			rxCount: 0,
			txCount: 0,
			lastRx: null,
			error: null,
			modbusRequestCount: 0,
			modbusResponseCount: 0,
			modbusCrcErrorCount: 0,
			modbusExceptionCount: 0
		};
	}

	private patchSession(
		nodeId: string,
		kind: CommunicationKind,
		patch: Partial<CommunicationSessionState>
	): void {
		this.sessions.update((current) => ({
			...current,
			[nodeId]: {
				...(current[nodeId] ?? this.defaultSession(nodeId, kind)),
				...patch,
				nodeId,
				kind
			}
		}));
	}

	private applyWorkerSessionPatch(nodeId: string, patch: WorkerSessionPatch): void {
		const current = this.sessions.get()[nodeId] ?? this.defaultSession(nodeId, 'serial');
		const {
			rxCountDelta = 0,
			txCountDelta = 0,
			modbusRequestCountDelta = 0,
			modbusResponseCountDelta = 0,
			modbusCrcErrorCountDelta = 0,
			modbusExceptionCountDelta = 0,
			...sessionPatch
		} = patch;
		this.patchSession(nodeId, 'serial', {
			...sessionPatch,
			rxCount: current.rxCount + rxCountDelta,
			txCount: current.txCount + txCountDelta,
			modbusRequestCount: (current.modbusRequestCount ?? 0) + modbusRequestCountDelta,
			modbusResponseCount: (current.modbusResponseCount ?? 0) + modbusResponseCountDelta,
			modbusCrcErrorCount: (current.modbusCrcErrorCount ?? 0) + modbusCrcErrorCountDelta,
			modbusExceptionCount: (current.modbusExceptionCount ?? 0) + modbusExceptionCountDelta
		});
	}

	private async readSerial(nodeId: string, resource: SerialResource): Promise<void> {
		const reader = resource.port.readable?.getReader();
		if (!reader) return;
		resource.reader = reader;

		try {
			while (!resource.closing) {
				const { value, done } = await reader.read();
				if (done) break;
				if (!this.processingActive || !value?.length) continue;
				this.patchSession(nodeId, 'serial', {
					active: true,
					rxCount: (this.sessions.get()[nodeId]?.rxCount ?? 0) + value.length,
					lastRx: value[value.length - 1] ?? null
				});

				const config = this.configs.get(nodeId);
				if (
					config?.kind === 'serial' &&
					config.protocol === 'modbus_rtu_soft_slave' &&
					this.registerBank
				) {
					const result = resource.modbus.consume(
						value,
						config.modbusSlaves,
						this.registerBank
					);
					const current = this.sessions.get()[nodeId];
					this.patchSession(nodeId, 'serial', {
						modbusRequestCount: (current?.modbusRequestCount ?? 0) + result.requestCount,
						modbusCrcErrorCount: (current?.modbusCrcErrorCount ?? 0) + result.crcErrorCount,
						modbusExceptionCount: (current?.modbusExceptionCount ?? 0) + result.exceptionCount
					});
					for (const response of result.responses) {
						await this.writeSerial(resource, response);
						const updated = this.sessions.get()[nodeId];
						this.patchSession(nodeId, 'serial', {
							txCount: (updated?.txCount ?? 0) + response.length,
							modbusResponseCount: (updated?.modbusResponseCount ?? 0) + 1
						});
					}
				}
			}
		} catch (error) {
			if (!resource.closing) {
				this.patchSession(nodeId, 'serial', {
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

	private async writeSerial(resource: SerialResource, data: Uint8Array): Promise<void> {
		const write = resource.writeChain.then(async () => {
			const writer = resource.port.writable?.getWriter();
			if (!writer) throw new Error('The serial port is not writable.');
			try {
				await writer.write(data);
			} finally {
				writer.releaseLock();
			}
		});
		resource.writeChain = write.catch(() => undefined);
		await write;
	}

	private async connectSerial(config: SerialTransportConfig): Promise<boolean> {
		if (config.protocol === 'modbus_rtu_soft_slave') {
			const addresses = new Set<number>();
			const duplicate = config.modbusSlaves.find((slave) => {
				if (addresses.has(slave.unitId)) return true;
				addresses.add(slave.unitId);
				return false;
			});
			if (duplicate) {
				this.patchSession(config.nodeId, 'serial', {
					status: 'error',
					error: `Duplicate Modbus slave address ${duplicate.unitId} on this BUS.`
				});
				return false;
			}
		}

		const api = serialApi();
		if (!api) {
			this.patchSession(config.nodeId, 'serial', {
				status: 'unavailable',
				error: 'WebSerial is unavailable. Use Chrome or Edge over HTTPS or localhost.'
			});
			return false;
		}

		this.patchSession(config.nodeId, 'serial', {
			status: 'connecting',
			error: null
		});

		try {
			const filters = config.usbVendorId
				? [
						{
							usbVendorId: config.usbVendorId,
							...(config.usbProductId
								? { usbProductId: config.usbProductId }
								: {})
						}
					]
				: undefined;
			const port = await api.requestPort(filters ? { filters } : undefined);
			const info = port.getInfo();

			if (config.protocol === 'modbus_rtu_soft_slave') {
				const permitted = await api.getPorts();
				const matching = permitted.filter((candidate) => {
					const candidateInfo = candidate.getInfo();
					return candidateInfo.usbVendorId === info.usbVendorId &&
						candidateInfo.usbProductId === info.usbProductId;
				});
				const matchIndex = Math.max(0, matching.indexOf(port));
				const workerConnected = await this.workerClient.connectSerial(config, {
					...(info.usbVendorId !== undefined ? { usbVendorId: info.usbVendorId } : {}),
					...(info.usbProductId !== undefined ? { usbProductId: info.usbProductId } : {}),
					matchIndex
				});
				if (workerConnected) {
					this.resources.set(config.nodeId, { kind: 'serial-worker' });
					this.patchSession(config.nodeId, 'serial', {
						status: 'connected',
						active: this.processingActive,
						protocolLabel: 'Modbus RTU Soft Slave',
						executionLabel: 'Worker',
						slaveCount: config.modbusSlaves.length,
						deviceLabel: `VID ${usbId(info.usbVendorId)} / PID ${usbId(info.usbProductId)}`,
						error: null
					});
					return true;
				}
			}

			await port.open({
				baudRate: config.baudRate,
				dataBits: config.dataBits,
				stopBits: config.stopBits,
				parity: config.parity,
				flowControl: config.flowControl,
				bufferSize: config.bufferSize
			});

			const resource: SerialResource = {
				kind: 'serial',
				port,
				closing: false,
				modbus: new ModbusRtuSoftSlave(),
				writeChain: Promise.resolve()
			};
			this.resources.set(config.nodeId, resource);
			this.patchSession(config.nodeId, 'serial', {
				status: 'connected',
				active: this.processingActive,
				protocolLabel: config.protocol === 'modbus_rtu_soft_slave' ? 'Modbus RTU Soft Slave' : 'Raw serial',
				executionLabel: config.protocol === 'modbus_rtu_soft_slave'
					? 'Main thread'
					: null,
				slaveCount: config.modbusSlaves.length,
				deviceLabel: `VID ${usbId(info.usbVendorId)} · PID ${usbId(info.usbProductId)}`,
				error: null
			});
			void this.readSerial(config.nodeId, resource);
			return true;
		} catch (error) {
			this.patchSession(config.nodeId, 'serial', {
				status: 'error',
				active: false,
				deviceLabel: null,
				error: errorMessage(error)
			});
			return false;
		}
	}

	private async connectHid(config: HidTransportConfig): Promise<boolean> {
		const api = hidApi();
		if (!api) {
			this.patchSession(config.nodeId, 'hid', {
				status: 'unavailable',
				error: 'WebHID is unavailable. Use Chrome or Edge over HTTPS or localhost.'
			});
			return false;
		}

		this.patchSession(config.nodeId, 'hid', {
			status: 'connecting',
			error: null
		});

		try {
			const filter = {
				...(config.vendorId ? { vendorId: config.vendorId } : {}),
				...(config.productId ? { productId: config.productId } : {}),
				...(config.usagePage ? { usagePage: config.usagePage } : {}),
				...(config.usage ? { usage: config.usage } : {})
			};
			const filters = Object.keys(filter).length > 0 ? [filter] : [];
			const devices = await api.requestDevice({ filters });
			const device = devices[0];
			if (!device) {
				throw new DOMException('No HID device was selected.', 'NotFoundError');
			}
			if (!device.opened) await device.open();

			const onInputReport = (event: Event) => {
				if (!this.processingActive) return;
				const report = event as HidInputReportEvent;
				const bytes = new Uint8Array(
					report.data.buffer,
					report.data.byteOffset,
					report.data.byteLength
				);
				this.patchSession(config.nodeId, 'hid', {
					active: true,
					rxCount:
						(this.sessions.get()[config.nodeId]?.rxCount ?? 0) + bytes.length,
					lastRx: bytes[bytes.length - 1] ?? report.reportId
				});
			};

			device.addEventListener('inputreport', onInputReport);
			this.resources.set(config.nodeId, { kind: 'hid', device, onInputReport });
			this.patchSession(config.nodeId, 'hid', {
				status: 'connected',
				active: this.processingActive,
				deviceLabel:
					device.productName ||
					`VID ${usbId(device.vendorId)} · PID ${usbId(device.productId)}`,
				error: null
			});
			return true;
		} catch (error) {
			this.patchSession(config.nodeId, 'hid', {
				status: 'error',
				active: false,
				deviceLabel: null,
				error: errorMessage(error)
			});
			return false;
		}
	}

	private async transmitValue(
		config: CommunicationTransportConfig,
		value: number
	): Promise<void> {
		const resource = this.resources.get(config.nodeId);
		const session = this.sessions.get()[config.nodeId];
		if (!resource || !session?.active || this.pendingTx.has(config.nodeId)) return;
		if (config.kind === 'serial' && config.protocol === 'modbus_rtu_soft_slave') {
			return;
		}

		const byte = Math.round(value) & 0xff;
		if (this.lastTxValues.get(config.nodeId) === byte) return;
		this.pendingTx.add(config.nodeId);

		try {
			if (resource.kind === 'serial') {
				await this.writeSerial(resource, new Uint8Array([byte]));
			} else if (resource.kind === 'hid') {
				const reportId = config.kind === 'hid' ? config.reportId : 0;
				await resource.device.sendReport(reportId, new Uint8Array([byte]));
			}

			this.lastTxValues.set(config.nodeId, byte);
			this.patchSession(config.nodeId, session.kind, {
				txCount: (this.sessions.get()[config.nodeId]?.txCount ?? 0) + 1,
				error: null
			});
		} catch (error) {
			this.patchSession(config.nodeId, session.kind, {
				error: errorMessage(error)
			});
		} finally {
			this.pendingTx.delete(config.nodeId);
		}
	}
}

export function formatPathAnimTime(elapsedMs: number): string {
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

