/// <reference lib="webworker" />

import { PathAnimCore } from './pathanim-core';
import { ModbusRtuSoftSlave } from './modbus-rtu';
import type {
	CommunicationSessionState,
	PathAnimClockState,
	SerialTransportConfig
} from './types';
import type {
	PathAnimWorkerCommand,
	PathAnimWorkerEvent,
	SerialPortSelector,
	WorkerSessionPatch
} from './pathanim-worker-protocol';

interface SerialPortInfo {
	usbVendorId?: number;
	usbProductId?: number;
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

interface SerialPortLike {
	readonly readable: { getReader(): SerialReader } | null;
	readonly writable: { getWriter(): SerialWriter } | null;
	open(options: {
		baudRate: number;
		dataBits: 7 | 8;
		stopBits: 1 | 2;
		parity: 'none' | 'even' | 'odd';
		flowControl: 'none' | 'hardware';
		bufferSize: number;
	}): Promise<void>;
	close(): Promise<void>;
	getInfo(): SerialPortInfo;
}

interface SerialApi {
	getPorts(): Promise<SerialPortLike[]>;
}

interface WorkerNavigatorWithSerial extends WorkerNavigator {
	serial?: SerialApi;
}

interface WorkerSerialResource {
	port: SerialPortLike;
	reader?: SerialReader;
	closing: boolean;
	modbus: ModbusRtuSoftSlave;
	writeChain: Promise<void>;
	config: SerialTransportConfig;
}

const workerScope = self as DedicatedWorkerGlobalScope;
const core = new PathAnimCore();
const resources = new Map<string, WorkerSerialResource>();
let processingActive = false;
let clock: PathAnimClockState = { status: 'stopped', elapsedMs: 0, tick: 0 };
let clockSynchronizedAt = performance.now();
let workerTick = 0;

function serialApi(): SerialApi | null {
	return (navigator as WorkerNavigatorWithSerial).serial ?? null;
}

function post(message: PathAnimWorkerEvent): void {
	workerScope.postMessage(message);
}

function patchSession(nodeId: string, patch: WorkerSessionPatch): void {
	post({ type: 'session-patch', nodeId, patch });
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function currentElapsedMs(): number {
	if (clock.status !== 'running') return clock.elapsedMs;
	return clock.elapsedMs + (performance.now() - clockSynchronizedAt);
}

function syncClock(next: PathAnimClockState): void {
	clock = next;
	clockSynchronizedAt = performance.now();
	if (next.status === 'stopped') core.stop(next.tick);
}

function matches(port: SerialPortLike, selector: SerialPortSelector): boolean {
	const info = port.getInfo();
	return (
		(selector.usbVendorId === undefined || info.usbVendorId === selector.usbVendorId) &&
		(selector.usbProductId === undefined || info.usbProductId === selector.usbProductId)
	);
}

async function writeSerial(
	resource: WorkerSerialResource,
	data: Uint8Array
): Promise<void> {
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

function publishDeviceValues(): void {
	post({
		type: 'device-values',
		values: Array.from(core.getDeviceValues())
	});
}

async function readSerial(
	nodeId: string,
	resource: WorkerSerialResource
): Promise<void> {
	const reader = resource.port.readable?.getReader();
	if (!reader) return;
	resource.reader = reader;

	try {
		while (!resource.closing) {
			const { value, done } = await reader.read();
			if (done) break;
			if (!processingActive || !value?.length) continue;

			patchSession(nodeId, {
				active: true,
				rxCountDelta: value.length,
				lastRx: value[value.length - 1] ?? null
			});

			// Analytical sources are evaluated when the master requests a value,
			// independently from Svelte and UI refresh ticks.
			workerTick += 1;
			core.advance(
				currentElapsedMs(),
				workerTick,
				clock.status === 'paused' ? 'paused' : 'running'
			);

			const result = resource.modbus.consume(
				value,
				resource.config.modbusSlaves,
				{
					readRegister: (targetId, address, functionCode) =>
						core.readModbusRegister(targetId, address, functionCode),
					writeRegister: (targetId, address, nextValue, functionCode) =>
						core.writeModbusRegister(targetId, address, nextValue, functionCode)
				}
			);

			patchSession(nodeId, {
				modbusRequestCountDelta: result.requestCount,
				modbusCrcErrorCountDelta: result.crcErrorCount,
				modbusExceptionCountDelta: result.exceptionCount
			});

			for (const response of result.responses) {
				await writeSerial(resource, response);
				patchSession(nodeId, {
					txCountDelta: response.length,
					modbusResponseCountDelta: 1
				});
			}
			publishDeviceValues();
		}
	} catch (error) {
		if (!resource.closing) {
			patchSession(nodeId, {
				status: 'error',
				active: false,
				error: errorMessage(error)
			});
		}
	} finally {
		try {
			reader.releaseLock();
		} catch {
			// The port may already have been detached.
		}
		resource.reader = undefined;
	}
}

async function connectSerial(
	config: SerialTransportConfig,
	selector: SerialPortSelector
): Promise<boolean> {
	const api = serialApi();
	if (!api) return false;
	const matching = (await api.getPorts()).filter((port) => matches(port, selector));
	const port = matching[selector.matchIndex] ?? matching[0];
	if (!port) {
		throw new Error('The serial port authorized by the window was not found in the Worker.');
	}

	await port.open({
		baudRate: config.baudRate,
		dataBits: config.dataBits,
		stopBits: config.stopBits,
		parity: config.parity,
		flowControl: config.flowControl,
		bufferSize: config.bufferSize
	});

	const resource: WorkerSerialResource = {
		port,
		closing: false,
		modbus: new ModbusRtuSoftSlave(),
		writeChain: Promise.resolve(),
		config
	};
	resources.set(config.nodeId, resource);
	void readSerial(config.nodeId, resource);
	return true;
}

async function disconnectSerial(nodeId: string): Promise<boolean> {
	const resource = resources.get(nodeId);
	if (!resource) return true;
	resource.closing = true;
	try {
		await resource.reader?.cancel();
	} catch {
		// Cancellation can reject after a physical disconnect.
	}
	await resource.port.close();
	resources.delete(nodeId);
	return true;
}

workerScope.onmessage = async (event: MessageEvent<PathAnimWorkerCommand>) => {
	const command = event.data;
	switch (command.type) {
		case 'sync-graph':
			core.loadGraph(command.graph);
			break;
		case 'sync-clock':
			syncClock(command.clock);
			break;
		case 'set-active':
			processingActive = command.active;
			if (!command.active) {
				for (const resource of resources.values()) resource.modbus.reset();
			}
			break;
		case 'connect-serial':
			try {
				const success = await connectSerial(command.config, command.selector);
				post({ type: 'request-result', requestId: command.requestId, success });
			} catch (error) {
				post({
					type: 'request-result',
					requestId: command.requestId,
					success: false,
					error: errorMessage(error)
				});
			}
			break;
		case 'disconnect-serial':
			try {
				const success = await disconnectSerial(command.nodeId);
				post({ type: 'request-result', requestId: command.requestId, success });
			} catch (error) {
				post({
					type: 'request-result',
					requestId: command.requestId,
					success: false,
					error: errorMessage(error)
				});
			}
			break;
	}
};

post({ type: 'ready', serialSupported: serialApi() !== null });
