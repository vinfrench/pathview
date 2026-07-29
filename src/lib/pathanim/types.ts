export type PathAnimClockStatus = 'stopped' | 'running' | 'paused';
export type PathAnimExecutionDomain = 'animation' | 'fieldbus' | 'communication';

export interface PathAnimClockState {
	status: PathAnimClockStatus;
	elapsedMs: number;
	tick: number;
}

export interface PathAnimNode {
	id: string;
	type: string;
	domain: PathAnimExecutionDomain;
	params: Readonly<Record<string, unknown>>;
}

export interface PathAnimConnection {
	sourceNodeId: string;
	sourcePortIndex: number;
	targetNodeId: string;
	targetPortIndex: number;
}

export interface PathAnimGraph {
	nodes: readonly PathAnimNode[];
	connections: readonly PathAnimConnection[];
}

export interface PathAnimSnapshot {
	status: PathAnimClockStatus;
	elapsedMs: number;
	tick: number;
	outputs: ReadonlyMap<string, readonly number[]>;
	inputs: ReadonlyMap<string, number>;
	deviceValues: ReadonlyMap<string, number>;
}

export type PathAnimExternalOutputs = ReadonlyMap<string, readonly number[]>;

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
	protocolLabel?: string;
	executionLabel?: 'Worker' | 'Main thread' | null;
	slaveCount?: number;
	modbusRequestCount?: number;
	modbusResponseCount?: number;
	modbusCrcErrorCount?: number;
	modbusExceptionCount?: number;
}

export type SerialProtocolMode = 'raw' | 'modbus_rtu_soft_slave';

export interface ModbusSlaveTransportConfig {
	nodeId: string;
	unitId: number;
}

export interface SerialTransportConfig {
	kind: 'serial';
	nodeId: string;
	protocol: SerialProtocolMode;
	modbusSlaves: readonly ModbusSlaveTransportConfig[];
	baudRate: number;
	dataBits: 7 | 8;
	stopBits: 1 | 2;
	parity: 'none' | 'even' | 'odd';
	flowControl: 'none' | 'hardware';
	bufferSize: number;
	usbVendorId?: number;
	usbProductId?: number;
}

export interface HidTransportConfig {
	kind: 'hid';
	nodeId: string;
	vendorId?: number;
	productId?: number;
	usagePage?: number;
	usage?: number;
	reportId: number;
}

export type CommunicationTransportConfig = SerialTransportConfig | HidTransportConfig;

export interface ReceivedFrame {
	timestampMs: number;
	reportId?: number;
	bytes: Uint8Array;
}

export interface PathAnimPlugin {
	id: string;
	register(core: PathAnimPluginRegistry): void;
}

export interface PathAnimPluginRegistry {
	registerEvaluator(type: string, evaluator: PathAnimNodeEvaluator): void;
}

export type PathAnimNodeEvaluator = (node: PathAnimNode, timeSeconds: number) => number;

