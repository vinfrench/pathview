import type {
	PathAnimClockState,
	PathAnimGraph,
	SerialTransportConfig
} from './types';
import type {
	PathAnimWorkerCommand,
	PathAnimWorkerEvent,
	SerialPortSelector,
	WorkerSessionPatch
} from './pathanim-worker-protocol';

type SessionPatchHandler = (nodeId: string, patch: WorkerSessionPatch) => void;
type DeviceValuesHandler = (values: Array<[string, number]>) => void;

/**
 * Small browser-side proxy. The worker is created lazily so SSR and browsers
 * without Worker support keep using the original main-thread implementation.
 */
export class PathAnimWorkerClient {
	private worker: Worker | null = null;
	private ready: Promise<boolean> | null = null;
	private requestId = 0;
	private readonly pending = new Map<number, (success: boolean) => void>();

	constructor(
		private readonly onSessionPatch: SessionPatchHandler,
		private readonly onDeviceValues: DeviceValuesHandler
	) {}

	syncGraph(graph: PathAnimGraph): void {
		this.post({ type: 'sync-graph', graph });
	}

	syncClock(clock: PathAnimClockState): void {
		this.post({ type: 'sync-clock', clock });
	}

	setActive(active: boolean): void {
		this.post({ type: 'set-active', active });
	}

	async connectSerial(
		config: SerialTransportConfig,
		selector: SerialPortSelector
	): Promise<boolean> {
		if (!(await this.ensureReady())) return false;
		return this.request({
			type: 'connect-serial',
			requestId: this.nextRequestId(),
			config,
			selector
		});
	}

	async disconnectSerial(nodeId: string): Promise<boolean> {
		if (!(await this.ensureReady())) return false;
		return this.request({
			type: 'disconnect-serial',
			requestId: this.nextRequestId(),
			nodeId
		});
	}

	private nextRequestId(): number {
		this.requestId += 1;
		return this.requestId;
	}

	private request(command: PathAnimWorkerCommand & { requestId: number }): Promise<boolean> {
		return new Promise((resolve) => {
			this.pending.set(command.requestId, resolve);
			this.worker?.postMessage(command);
		});
	}

	private post(command: PathAnimWorkerCommand): void {
		void this.ensureReady().then((ready) => {
			if (ready) this.worker?.postMessage(command);
		});
	}

	private ensureReady(): Promise<boolean> {
		if (this.ready) return this.ready;
		if (typeof window === 'undefined' || typeof Worker === 'undefined') {
			this.ready = Promise.resolve(false);
			return this.ready;
		}

		this.ready = new Promise((resolve) => {
			try {
				const worker = new Worker(
					new URL('./pathanim-worker.ts', import.meta.url),
					{ type: 'module', name: 'pathanim-runtime' }
				);
				this.worker = worker;
				const timeout = window.setTimeout(() => resolve(false), 2000);

				worker.onmessage = (event: MessageEvent<PathAnimWorkerEvent>) => {
					const message = event.data;
					if (message.type === 'ready') {
						window.clearTimeout(timeout);
						resolve(message.serialSupported);
						return;
					}
					if (message.type === 'request-result') {
						const pending = this.pending.get(message.requestId);
						this.pending.delete(message.requestId);
						pending?.(message.success);
						return;
					}
					if (message.type === 'session-patch') {
						this.onSessionPatch(message.nodeId, message.patch);
						return;
					}
					if (message.type === 'device-values') {
						this.onDeviceValues(message.values);
					}
				};
				worker.onerror = () => {
					window.clearTimeout(timeout);
					resolve(false);
				};
			} catch {
				resolve(false);
			}
		});
		return this.ready;
	}
}
