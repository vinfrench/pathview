export const DEVICE_MAP_PARAM = '_deviceMap';
export const DEVICE_MAP_FILE_PARAM = '_deviceMapFileName';
export const DEVICE_MAP_EXPOSURES_PARAM = '_deviceMapExposures';
export const DEVICE_BUS_INPUT_KEY = 'bus:in';
export const DEVICE_BUS_OUTPUT_KEY = 'bus:out';
export const DEVICE_BUS_COLOR = '#0f9f9a';

export interface DeviceAssets {
	thumbnail?: string;
	image?: string;
}

export interface DeviceInfo {
	brand: string;
	model: string;
	category?: string;
	description?: string;
}

export interface DeviceEnumValue {
	value: number | string;
	label: string;
}

export interface DeviceBitField {
	bit: number;
	name: string;
	label: string;
}

export interface ModbusVariableMapping {
	address_dec: number;
	function_code?: string | string[];
	word_order?: string;
	byte_target?: 'msb' | 'lsb';
	bit_offset?: number;
	bit_length?: number;
}

export interface DeviceVariable {
	id: string;
	name: string;
	description?: string;
	data_type: string;
	unit?: string;
	access?: string;
	scale_factor?: number;
	mapping: {
		modbus?: ModbusVariableMapping;
		[protocol: string]: unknown;
	};
	enum_values?: DeviceEnumValue[];
	bit_fields?: DeviceBitField[];
}

export interface DeviceMapDefinition {
	schema_version: string;
	device_info: DeviceInfo;
	assets?: DeviceAssets;
	supported_protocols: string[];
	connection_settings?: Record<string, unknown>;
	variables: DeviceVariable[];
	[key: string]: unknown;
}

export type DeviceExposureRole = 'drive' | 'observe';

export interface DeviceMapExposure {
	variableId: string;
	role: DeviceExposureRole;
	bit?: number;
}

export interface VariableBitRange {
	msb: number;
	lsb: number;
	width: number;
}

export interface ModbusRegisterDefinition {
	address: number;
	variables: DeviceVariable[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(
	object: Record<string, unknown>,
	property: string,
	context: string
): string {
	const value = object[property];
	if (typeof value !== 'string' || value.trim() === '') {
		throw new Error(`${context}.${property} must be a non-empty string.`);
	}
	return value;
}

/**
 * Validate the portable subset needed by the Device Map block. Unknown
 * properties are deliberately preserved so the catalogue schema can evolve.
 */
export function parseDeviceMapJson(source: string): DeviceMapDefinition {
	let parsed: unknown;
	try {
		parsed = JSON.parse(source);
	} catch (error) {
		const message = error instanceof Error ? error.message : 'invalid JSON';
		throw new Error(`Unable to parse JSON: ${message}`);
	}

	if (!isRecord(parsed)) {
		throw new Error('The JSON root must be an object.');
	}

	requiredString(parsed, 'schema_version', 'root');

	if (!isRecord(parsed.device_info)) {
		throw new Error('root.device_info must be an object.');
	}
	requiredString(parsed.device_info, 'brand', 'device_info');
	requiredString(parsed.device_info, 'model', 'device_info');

	if (!Array.isArray(parsed.supported_protocols)) {
		throw new Error('root.supported_protocols must be an array.');
	}
	for (const [index, protocol] of parsed.supported_protocols.entries()) {
		if (typeof protocol !== 'string' || protocol.trim() === '') {
			throw new Error(`supported_protocols[${index}] must be a non-empty string.`);
		}
	}

	if (!Array.isArray(parsed.variables) || parsed.variables.length === 0) {
		throw new Error('root.variables must contain at least one variable.');
	}

	const ids = new Set<string>();
	for (const [index, variable] of parsed.variables.entries()) {
		const context = `variables[${index}]`;
		if (!isRecord(variable)) {
			throw new Error(`${context} must be an object.`);
		}
		const id = requiredString(variable, 'id', context);
		if (ids.has(id)) {
			throw new Error(`Variable id "${id}" is duplicated.`);
		}
		ids.add(id);
		requiredString(variable, 'name', context);
		requiredString(variable, 'data_type', context);

		if (!isRecord(variable.mapping)) {
			throw new Error(`${context}.mapping must be an object.`);
		}

		const modbus = variable.mapping.modbus;
		if (modbus !== undefined) {
			if (!isRecord(modbus)) {
				throw new Error(`${context}.mapping.modbus must be an object.`);
			}
			const address = modbus.address_dec;
			if (
				typeof address !== 'number' ||
				!Number.isInteger(address) ||
				address < 0 ||
				address > 65535
			) {
				throw new Error(
					`${context}.mapping.modbus.address_dec must be an integer from 0 to 65535.`
				);
			}
		}

		if (variable.enum_values !== undefined && !Array.isArray(variable.enum_values)) {
			throw new Error(`${context}.enum_values must be an array.`);
		}

		if (variable.bit_fields !== undefined) {
			if (!Array.isArray(variable.bit_fields)) {
				throw new Error(`${context}.bit_fields must be an array.`);
			}
			for (const [bitIndex, bitField] of variable.bit_fields.entries()) {
				if (!isRecord(bitField)) {
					throw new Error(`${context}.bit_fields[${bitIndex}] must be an object.`);
				}
				const bit = bitField.bit;
				if (typeof bit !== 'number' || !Number.isInteger(bit) || bit < 0 || bit > 15) {
					throw new Error(
						`${context}.bit_fields[${bitIndex}].bit must be an integer from 0 to 15.`
					);
				}
				requiredString(bitField, 'name', `${context}.bit_fields[${bitIndex}]`);
				requiredString(bitField, 'label', `${context}.bit_fields[${bitIndex}]`);
			}
		}
	}

	return parsed as unknown as DeviceMapDefinition;
}

export function getDeviceMapFromParams(
	params: Record<string, unknown> | null | undefined
): DeviceMapDefinition | null {
	const value = params?.[DEVICE_MAP_PARAM];
	if (!isRecord(value) || !isRecord(value.device_info) || !Array.isArray(value.variables)) {
		return null;
	}
	return value as unknown as DeviceMapDefinition;
}

export function getDeviceMapExposures(
	params: Record<string, unknown> | null | undefined
): DeviceMapExposure[] {
	const value = params?.[DEVICE_MAP_EXPOSURES_PARAM];
	if (!Array.isArray(value)) return [];
	const exposures: DeviceMapExposure[] = [];
	for (const item of value) {
		if (!isRecord(item)) continue;
		if (typeof item.variableId !== 'string') continue;
		if (item.role !== 'drive' && item.role !== 'observe') continue;
		if (
			item.bit !== undefined &&
			!(typeof item.bit === 'number' && Number.isInteger(item.bit) && item.bit >= 0 && item.bit <= 15)
		) continue;

		// Always cross the Svelte/PathAnim boundary with fresh plain objects.
		// Returning an item from a deeply reactive node made the first exposure a
		// Svelte proxy when a second port was added. Such a proxy cannot be sent to
		// the PathAnim Worker with postMessage, leaving it with a stale Device Map.
		exposures.push({
			variableId: item.variableId,
			role: item.role,
			...(typeof item.bit === 'number' ? { bit: item.bit } : {})
		});
	}
	return exposures;
}

export function deviceExposureKey(
	exposure: Pick<DeviceMapExposure, 'variableId' | 'bit'>
): string {
	return exposure.bit === undefined
		? exposure.variableId
		: `${exposure.variableId}:bit:${exposure.bit}`;
}

export function deviceValueKey(nodeId: string, variableId: string): string {
	return `${nodeId}:${variableId}`;
}

export function exposureLabel(
	definition: DeviceMapDefinition,
	exposure: Pick<DeviceMapExposure, 'variableId' | 'bit'>
): string {
	const variable = definition.variables.find((item) => item.id === exposure.variableId);
	if (!variable) return exposure.variableId;
	if (exposure.bit === undefined) return variable.name;
	const bitField = variable.bit_fields?.find((item) => item.bit === exposure.bit);
	return `${variable.name}.${bitField?.label ?? `bit ${exposure.bit}`}`;
}
export function getModbusMapping(
	variable: DeviceVariable
): ModbusVariableMapping | null {
	const mapping = variable.mapping?.modbus;
	return isRecord(mapping) && typeof mapping.address_dec === 'number'
		? (mapping as unknown as ModbusVariableMapping)
		: null;
}

export function getModbusRegisters(
	definition: DeviceMapDefinition
): ModbusRegisterDefinition[] {
	const registers = new Map<number, DeviceVariable[]>();
	for (const variable of definition.variables) {
		const mapping = getModbusMapping(variable);
		if (!mapping) continue;
		const current = registers.get(mapping.address_dec) ?? [];
		current.push(variable);
		registers.set(mapping.address_dec, current);
	}

	return Array.from(registers, ([address, variables]) => ({
		address,
		variables: [...variables].sort(
			(a, b) => getVariableBitRange(b).msb - getVariableBitRange(a).msb
		)
	})).sort((a, b) => a.address - b.address);
}

export function getVariableBitRange(variable: DeviceVariable): VariableBitRange {
	const mapping = getModbusMapping(variable);
	if (mapping?.bit_offset !== undefined) {
		const lsb = Math.max(0, Math.min(15, Math.trunc(mapping.bit_offset)));
		const width = Math.max(1, Math.min(16 - lsb, Math.trunc(mapping.bit_length ?? 1)));
		return { msb: lsb + width - 1, lsb, width };
	}
	if (mapping?.byte_target === 'msb') return { msb: 15, lsb: 8, width: 8 };
	if (mapping?.byte_target === 'lsb') return { msb: 7, lsb: 0, width: 8 };
	return { msb: 15, lsb: 0, width: 16 };
}

export function formatFunctionCode(value: string | string[] | undefined): string {
	if (Array.isArray(value)) return value.join(' / ');
	return value || '—';
}

export function formatProtocolName(protocol: string): string {
	return protocol
		.split('_')
		.map((part) => part.toUpperCase())
		.join(' ');
}

export function accessLabel(access: string | undefined): string {
	switch (access) {
		case 'read_only':
			return 'Read only';
		case 'read_write':
			return 'Read / write';
		case 'write_only':
			return 'Write only';
		default:
			return access || 'Unspecified';
	}
}

function supportsFunction(variable: DeviceVariable, functionCode: number): boolean {
	const declared = getModbusMapping(variable)?.function_code;
	if (declared === undefined) return true;
	const text = (Array.isArray(declared) ? declared.join(' ') : declared).toUpperCase();
	return new RegExp(`(?:FC|0X)?0?${functionCode}(?!\\d)`).test(text);
}

function numericMask(width: number): number {
	return width >= 16 ? 0xffff : (1 << width) - 1;
}

function logicalToRaw(variable: DeviceVariable, value: number): number {
	const scale = Number(variable.scale_factor ?? 1);
	const scaled = scale === 0 ? value : value / scale;
	return Math.round(scaled);
}

function rawToLogical(variable: DeviceVariable, raw: number, width: number): number {
	const signed = variable.data_type.toLowerCase().startsWith('int');
	let decoded = raw;
	if (signed && width > 0) {
		const signBit = 2 ** (width - 1);
		if (decoded >= signBit) decoded -= 2 ** width;
	}
	return decoded * Number(variable.scale_factor ?? 1);
}

export function readDeviceModbusRegister(
	definition: DeviceMapDefinition,
	address: number,
	functionCode: 3 | 4,
	valueFor: (variableId: string) => number
): number | undefined {
	const variables = definition.variables.filter((variable) =>
		getModbusMapping(variable)?.address_dec === address &&
		supportsFunction(variable, functionCode)
	);
	if (variables.length === 0) return undefined;

	let register = 0;
	for (const variable of variables) {
		const range = getVariableBitRange(variable);
		const mask = numericMask(range.width);
		const raw = logicalToRaw(variable, valueFor(variable.id)) & mask;
		const positionedMask = (mask << range.lsb) & 0xffff;
		register = (register & ~positionedMask) | ((raw << range.lsb) & positionedMask);
	}
	return register & 0xffff;
}

export function writeDeviceModbusRegister(
	definition: DeviceMapDefinition,
	address: number,
	register: number,
	functionCode: 6 | 16,
	setValue: (variableId: string, value: number) => void
): boolean {
	const variables = definition.variables.filter((variable) =>
		getModbusMapping(variable)?.address_dec === address &&
		variable.access !== 'read_only' &&
		supportsFunction(variable, functionCode)
	);
	if (variables.length === 0) return false;

	for (const variable of variables) {
		const range = getVariableBitRange(variable);
		const mask = numericMask(range.width);
		const raw = (register >>> range.lsb) & mask;
		setValue(variable.id, rawToLogical(variable, raw, range.width));
	}
	return true;
}
