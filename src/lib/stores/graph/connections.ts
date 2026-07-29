/**
 * Graph store - Connection operations
 */

import { get } from 'svelte/store';
import type { Connection, Waypoint } from '$lib/types/nodes';
import {
	rootNodes,
	rootConnections,
	generateId,
	getCurrentGraph,
	updateCurrentConnections
} from './state';
import { queueAddConnection, queueRemoveConnection } from '$lib/pyodide/mutationQueue';
import { areExecutionDomainsCompatible } from '$lib/nodes/executionDomain';

/**
 * Add a connection between two ports
 */
export function addConnection(
	sourceNodeId: string,
	sourcePortIndex: number,
	targetNodeId: string,
	targetPortIndex: number
): Connection | null {
	const currentGraph = getCurrentGraph();
	const sourceNode = currentGraph.nodes.get(sourceNodeId);
	const targetNode = currentGraph.nodes.get(targetNodeId);

	if (!sourceNode || !targetNode) {
		console.error('Invalid node IDs for connection');
		return null;
	}

	if (!areExecutionDomainsCompatible(sourceNode, targetNode)) {
		console.warn('Cannot connect nodes from different execution domains');
		return null;
	}

	if (sourcePortIndex >= sourceNode.outputs.length || targetPortIndex >= targetNode.inputs.length) {
		console.error('Invalid port indices for connection');
		return null;
	}

	const sourcePort = sourceNode.outputs[sourcePortIndex];
	const targetPort = targetNode.inputs[targetPortIndex];
	const sourceIsBus = sourcePort.key === 'bus:out' || sourcePort.name.toLowerCase() === 'bus';
	const targetIsBus = targetPort.key === 'bus:in' || targetPort.name.toLowerCase() === 'bus';
	if (sourceIsBus !== targetIsBus) {
		console.warn('A fieldbus connection must link BUS output to BUS input');
		return null;
	}
	// Check if target port already has a connection
	const connections = currentGraph.connections;
	const portOccupied = connections.some(
		c => c.targetNodeId === targetNodeId && c.targetPortIndex === targetPortIndex
	);

	if (portOccupied) {
		console.warn('Target port already has a connection');
		return null;
	}

	const connection: Connection = {
		id: generateId(),
		sourceNodeId,
		sourcePortIndex,
		targetNodeId,
		targetPortIndex,
		...(sourceIsBus && targetIsBus ? { kind: 'bus' as const } : {})
	};

	updateCurrentConnections(c => [...c, connection]);

	// Queue mutation for runtime graph changes (no-op if no simulation active)
	if (connection.kind !== 'bus') queueAddConnection(connection);

	return connection;
}

/**
 * Remove a connection
 */
export function removeConnection(id: string): void {
	const connection = getCurrentGraph().connections.find((item) => item.id === id);
	if (connection?.kind !== 'bus') queueRemoveConnection(id);
	updateCurrentConnections(c => c.filter(conn => conn.id !== id));
}

/**
 * Get all connections recursively (for code generation)
 */
export function getAllConnections(): { connection: Connection; subsystemId?: string }[] {
	const all: { connection: Connection; subsystemId?: string }[] = [];

	// Root connections
	for (const conn of get(rootConnections)) {
		all.push({ connection: conn });
	}

	// Collect from subsystems
	const collectConnections = (nodes: Map<string, unknown> | unknown[], parentId?: string) => {
		const nodeList = nodes instanceof Map ? Array.from(nodes.values()) : nodes;
		for (const node of nodeList as { id: string; graph?: { connections: Connection[]; nodes: unknown[] } }[]) {
			if (node.graph) {
				for (const conn of node.graph.connections) {
					all.push({ connection: conn, subsystemId: node.id });
				}
				collectConnections(node.graph.nodes, node.id);
			}
		}
	};
	collectConnections(get(rootNodes));

	return all;
}

/**
 * Update waypoints for a connection
 */
export function updateConnectionWaypoints(id: string, waypoints: Waypoint[]): void {
	updateCurrentConnections((connections) =>
		connections.map((c) => (c.id === id ? { ...c, waypoints } : c))
	);
}
