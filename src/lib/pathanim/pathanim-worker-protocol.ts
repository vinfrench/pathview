import type {
	CommunicationSessionState,
	PathAnimClockState,
	PathAnimGraph,
	SerialTransportConfig
} from './types';

export interface SerialPortSelector {
	usbVendorId?: number;
	usbProductId?: number;
	matchIndex: number;
}

export interface WorkerSessionPatch extends Partial<CommunicationSessionState> {
	rxCountDelta?: number;
	txCountDelta?: number;
	modbusRequestCountDelta?: number;
	modbusResponseCountDelta?: number;
	modbusCrcErrorCountDelta?: number;
	modbusExceptionCountDelta?: number;
}

export type PathAnimWorkerCommand =
	| { type: 'sync-graph'; graph: PathAnimGraph }
	| { type: 'sync-clock'; clock: PathAnimClockState }
	| { type: 'set-active'; active: boolean }
	| {
			type: 'connect-serial';
			requestId: number;
			config: SerialTransportConfig;
			selector: SerialPortSelector;
		}
	| { type: 'disconnect-serial'; requestId: number; nodeId: string };

export type PathAnimWorkerEvent =
	| { type: 'ready'; serialSupported: boolean }
	| {
			type: 'request-result';
			requestId: number;
			success: boolean;
			error?: string;
		}
	| {
			type: 'session-patch';
			nodeId: string;
			patch: WorkerSessionPatch;
		}
	| { type: 'device-values'; values: Array<[string, number]> };
