import { defineNode } from './defineNode';
import { nodeRegistry } from './registry';

export const COMMUNICATION_REGISTRY_ID = 'communication';
export const COMMUNICATION_CATEGORY = 'Communication';

export const COMMUNICATION_TYPES = {
	SERIAL: 'SerialDevice',
	HID: 'UsbHidDevice'
} as const;

export function registerCommunicationNodes(): void {
	nodeRegistry.register(
		defineNode({
			type: COMMUNICATION_TYPES.SERIAL,
			name: 'Serial Device',
			category: COMMUNICATION_CATEGORY,
			executionDomain: 'communication',
			blockClass: COMMUNICATION_TYPES.SERIAL,
			description: 'Browser WebSerial transport connected to a physical serial device.',
			inputs: ['tx', 'BUS'],
			outputs: ['rx', 'connected', 'BUS'],
			minInputs: 1,
			maxInputs: 2,
			minOutputs: 2,
			maxOutputs: 3,
			shape: 'rect',
			params: {
				protocol: {
					type: 'string',
					default: 'modbus_rtu_soft_slave',
					options: ['modbus_rtu_soft_slave', 'raw'],
					description: 'Soft Slave serves Device Maps connected to the BUS port'
				},
				baudRate: { type: 'integer', default: 115200, min: 1 },
				dataBits: { type: 'integer', default: 8, options: ['7', '8'] },
				stopBits: { type: 'integer', default: 1, options: ['1', '2'] },
				parity: {
					type: 'string',
					default: 'none',
					options: ['none', 'even', 'odd']
				},
				flowControl: {
					type: 'string',
					default: 'none',
					options: ['none', 'hardware']
				},
				bufferSize: { type: 'integer', default: 255, min: 1 },
				usbVendorId: {
					type: 'integer',
					default: 0,
					min: 0,
					description: 'Optional USB vendor filter; 0 accepts all devices'
				},
				usbProductId: {
					type: 'integer',
					default: 0,
					min: 0,
					description: 'Optional USB product filter; 0 accepts all devices'
				}
			}
		}),
		COMMUNICATION_REGISTRY_ID
	);

	nodeRegistry.register(
		defineNode({
			type: COMMUNICATION_TYPES.HID,
			name: 'USB HID Device',
			category: COMMUNICATION_CATEGORY,
			executionDomain: 'communication',
			blockClass: COMMUNICATION_TYPES.HID,
			description: 'Browser WebHID transport connected to a physical HID device.',
			inputs: ['output report'],
			outputs: ['input report', 'connected'],
			minInputs: 1,
			maxInputs: 1,
			minOutputs: 2,
			maxOutputs: 2,
			shape: 'rect',
			params: {
				vendorId: {
					type: 'integer',
					default: 0,
					min: 0,
					description: 'Optional HID vendor filter; 0 accepts all devices'
				},
				productId: {
					type: 'integer',
					default: 0,
					min: 0,
					description: 'Optional HID product filter; 0 accepts all devices'
				},
				usagePage: {
					type: 'integer',
					default: 0,
					min: 0,
					description: 'Optional HID usage page filter'
				},
				usage: {
					type: 'integer',
					default: 0,
					min: 0,
					description: 'Optional HID usage filter'
				},
				reportId: {
					type: 'integer',
					default: 0,
					min: 0,
					description: 'Default output report identifier'
				}
			}
		}),
		COMMUNICATION_REGISTRY_ID
	);
}
