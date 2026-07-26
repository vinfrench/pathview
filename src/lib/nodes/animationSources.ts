import { defineNode } from './defineNode';
import { nodeRegistry } from './registry';
import type { NodeTypeDefinition } from './types';

export const ANIMATION_SOURCE_REGISTRY_ID = 'animation-sources';
export const ANIMATION_SOURCE_CATEGORY = 'Animation Sources';

export const ANIMATION_SOURCE_TYPES = {
	CONSTANT: 'ConstantSourceAnimation',
	SINUSOIDAL: 'SinusoidalSourceAnimation',
	STEP: 'StepSourceAnimation',
	SQUARE: 'SquareWaveAnimation',
	TRIANGLE: 'TriangleWaveAnimation',
	RAMP: 'RampSourceAnimation'
} as const;

function cloneSource(
	baseType: string,
	type: string,
	name: string,
	description: string
): NodeTypeDefinition {
	const base = nodeRegistry.get(baseType);
	if (!base) {
		throw new Error(`Cannot create animation source: PathSim block "${baseType}" is missing`);
	}

	return {
		...base,
		type,
		name,
		category: ANIMATION_SOURCE_CATEGORY,
		executionDomain: 'animation',
		description,
		docstring: undefined,
		shape: 'pill',
		ports: {
			...base.ports,
			inputs: base.ports.inputs.map((port) => ({ ...port })),
			outputs: base.ports.outputs.map((port) => ({ ...port }))
		},
		params: base.params.map((param) => ({ ...param }))
	};
}

export function registerAnimationSourceNodes(): void {
	const definitions: NodeTypeDefinition[] = [
		cloneSource(
			'Constant',
			ANIMATION_SOURCE_TYPES.CONSTANT,
			'Constant Source Animation',
			'Produces a constant value using the browser animation runtime.'
		),
		cloneSource(
			'SinusoidalSource',
			ANIMATION_SOURCE_TYPES.SINUSOIDAL,
			'Sinusoidal Source Animation',
			'Produces a sinusoid paced by the browser animation clock.'
		),
		cloneSource(
			'StepSource',
			ANIMATION_SOURCE_TYPES.STEP,
			'Step Source Animation',
			'Produces a delayed step paced by the browser animation clock.'
		),
		cloneSource(
			'SquareWaveSource',
			ANIMATION_SOURCE_TYPES.SQUARE,
			'Square Wave Animation',
			'Produces a square wave paced by the browser animation clock.'
		),
		cloneSource(
			'TriangleWaveSource',
			ANIMATION_SOURCE_TYPES.TRIANGLE,
			'Triangle Wave Animation',
			'Produces a triangle wave paced by the browser animation clock.'
		),
		defineNode({
			type: ANIMATION_SOURCE_TYPES.RAMP,
			name: 'Ramp Source Animation',
			category: ANIMATION_SOURCE_CATEGORY,
			executionDomain: 'animation',
			blockClass: ANIMATION_SOURCE_TYPES.RAMP,
			description: 'Produces a ramp paced by the browser animation clock.',
			inputs: [],
			outputs: ['out'],
			minInputs: 0,
			maxInputs: 0,
			minOutputs: 1,
			maxOutputs: 1,
			shape: 'pill',
			params: {
				slope: {
					type: 'number',
					default: 1,
					description: 'Value change per second'
				},
				initialValue: {
					type: 'number',
					default: 0,
					description: 'Output value before the ramp starts'
				},
				startTime: {
					type: 'number',
					default: 0,
					min: 0,
					description: 'Animation time at which the ramp starts'
				}
			}
		})
	];

	for (const definition of definitions) {
		nodeRegistry.register(definition, ANIMATION_SOURCE_REGISTRY_ID);
	}
}
