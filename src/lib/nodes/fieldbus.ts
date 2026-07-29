import { defineNode } from './defineNode';
import { nodeRegistry } from './registry';

export const FIELDBUS_REGISTRY_ID = 'fieldbus';
export const FIELDBUS_CATEGORY = 'Fieldbus';
export const FIELDBUS_REGISTER_MONITOR = 'FieldbusRegisterMonitor';
export const FIELDBUS_DEVICE_MAP = 'FieldbusDeviceMap';

/**
 * First browser-side Fieldbus consumer. It intentionally remains protocol
 * agnostic: later, its register metadata can be populated from a device JSON.
 */
export function registerFieldbusNodes(): void {
	nodeRegistry.register(
		defineNode({
			type: FIELDBUS_DEVICE_MAP,
			name: 'Device Map',
			category: FIELDBUS_CATEGORY,
			executionDomain: 'fieldbus',
			blockClass: FIELDBUS_DEVICE_MAP,
			description:
				'Imports a device JSON definition and displays its fieldbus memory map.',
			inputs: ['BUS'],
			outputs: ['BUS'],
			minInputs: 1,
			maxInputs: 256,
			minOutputs: 1,
			maxOutputs: 256,
			shape: 'rect',
			params: {
				deviceAddress: {
					type: 'integer',
					default: 1,
					min: 1,
					max: 247,
					description: 'Device address on the fieldbus'
				}
			}
		}),
		FIELDBUS_REGISTRY_ID
	);

	nodeRegistry.register(
		defineNode({
			type: FIELDBUS_REGISTER_MONITOR,
			name: 'Register Monitor',
			category: FIELDBUS_CATEGORY,
			executionDomain: 'fieldbus',
			blockClass: FIELDBUS_REGISTER_MONITOR,
			description:
				'Displays the current value received by a virtual fieldbus register.',
			inputs: ['value'],
			outputs: [],
			minInputs: 1,
			maxInputs: 1,
			minOutputs: 0,
			maxOutputs: 0,
			shape: 'rect',
			params: {
				registerName: {
					type: 'string',
					default: 'demo_register',
					description: 'Logical register name'
				},
				address: {
					type: 'integer',
					default: 0,
					min: 0,
					description: 'Register address'
				},
				format: {
					type: 'string',
					default: 'decimal',
					options: ['decimal', 'hexadecimal', 'binary'],
					description: 'Displayed number format'
				}
			}
		}),
		FIELDBUS_REGISTRY_ID
	);
}
