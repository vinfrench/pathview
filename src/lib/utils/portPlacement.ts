import type { NodeInstance, PortInstance } from '$lib/nodes/types';
import { getPortOffset, getPortPositionCalc, NODE } from '$lib/constants/dimensions';
import { G } from '$lib/constants/grid';

export const BUS_PORT_TOP_PX = G.x2;
const DEVICE_SIGNAL_CENTER_OFFSET_PX = G.px(5);
const SERIAL_SIGNAL_CENTER_OFFSET_PX = G.x2;

export function isBusPort(port: PortInstance): boolean {
	return port.key === 'bus:in' ||
		port.key === 'bus:out' ||
		port.name.toLowerCase() === 'bus';
}

function signalPortIndex(port: PortInstance, ports: readonly PortInstance[]): {
	index: number;
	total: number;
} {
	const signalPorts = ports.filter((candidate) => !isBusPort(candidate));
	return {
		index: Math.max(0, signalPorts.indexOf(port)),
		total: signalPorts.length
	};
}

/**
 * CSS position for a handle on a left/right edge.
 * BUS is fixed near the top; Device Map value ports occupy the lower area.
 */
export function getHorizontalEdgePortPosition(
	nodeType: string,
	port: PortInstance,
	portIndex: number,
	ports: readonly PortInstance[]
): string {
	if (isBusPort(port)) return `${BUS_PORT_TOP_PX - NODE.borderWidth}px`;

	const signal = signalPortIndex(port, ports);
	if (nodeType === 'FieldbusDeviceMap') {
		const offset =
			DEVICE_SIGNAL_CENTER_OFFSET_PX + getPortOffset(signal.index, signal.total);
		return `calc(50% + ${offset}px)`;
	}
	if (nodeType === 'SerialDevice') {
		const offset =
			SERIAL_SIGNAL_CENTER_OFFSET_PX + getPortOffset(signal.index, signal.total);
		return `calc(50% + ${offset}px)`;
	}

	return getPortPositionCalc(
		signal.total > 0 ? signal.index : portIndex,
		signal.total > 0 ? signal.total : ports.length
	);
}

/**
 * Numeric counterpart used by the orthogonal router. It must mirror
 * getHorizontalEdgePortPosition so routes terminate exactly on handles.
 */
export function getHorizontalEdgePortOffset(
	node: NodeInstance,
	port: PortInstance,
	portIndex: number,
	ports: readonly PortInstance[],
	nodeHeight: number
): number {
	if (isBusPort(port)) return -nodeHeight / 2 + BUS_PORT_TOP_PX;

	const signal = signalPortIndex(port, ports);
	if (node.type === 'FieldbusDeviceMap') {
		return DEVICE_SIGNAL_CENTER_OFFSET_PX + getPortOffset(signal.index, signal.total);
	}
	if (node.type === 'SerialDevice') {
		return SERIAL_SIGNAL_CENTER_OFFSET_PX + getPortOffset(signal.index, signal.total);
	}

	return getPortOffset(
		signal.total > 0 ? signal.index : portIndex,
		signal.total > 0 ? signal.total : ports.length
	);
}
