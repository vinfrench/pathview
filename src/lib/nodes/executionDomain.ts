import type {
	Connection,
	NodeExecutionDomain,
	NodeInstance,
	SubsystemGraph
} from './types';
import { nodeRegistry } from './registry';
import { isSubsystem } from './shapes';

export function getNodeExecutionDomain(node: NodeInstance): NodeExecutionDomain {
	return nodeRegistry.get(node.type)?.executionDomain ?? 'pathsim';
}

export function isPathsimNode(node: NodeInstance): boolean {
	return getNodeExecutionDomain(node) === 'pathsim';
}

export function areExecutionDomainsCompatible(
	source: NodeInstance,
	target: NodeInstance
): boolean {
	const sourceDomain = getNodeExecutionDomain(source);
	const targetDomain = getNodeExecutionDomain(target);
	if (sourceDomain === targetDomain) return true;

	const browserDomains = new Set<NodeExecutionDomain>(['animation', 'fieldbus', 'communication']);
	return browserDomains.has(sourceDomain) && browserDomains.has(targetDomain);
}

function filterSubsystemGraph(graph: SubsystemGraph): SubsystemGraph {
	const nodes = filterPathsimNodes(graph.nodes);
	const retainedIds = new Set(nodes.map((node) => node.id));
	const connections = graph.connections.filter(
		(connection) =>
			retainedIds.has(connection.sourceNodeId) && retainedIds.has(connection.targetNodeId)
	);

	return {
		...graph,
		nodes,
		connections
	};
}

export function filterPathsimNodes(nodes: NodeInstance[]): NodeInstance[] {
	const result: NodeInstance[] = [];

	for (const node of nodes) {
		if (!isPathsimNode(node)) continue;
		if (isSubsystem(node) && node.graph) {
			result.push({ ...node, graph: filterSubsystemGraph(node.graph) });
		} else {
			result.push(node);
		}
	}

	return result;
}

export function filterPathsimGraph(
	nodes: NodeInstance[],
	connections: Connection[]
): { nodes: NodeInstance[]; connections: Connection[] } {
	const filteredNodes = filterPathsimNodes(nodes);
	const retainedIds = new Set(filteredNodes.map((node) => node.id));

	return {
		nodes: filteredNodes,
		connections: connections.filter(
			(connection) =>
				retainedIds.has(connection.sourceNodeId) && retainedIds.has(connection.targetNodeId)
		)
	};
}
