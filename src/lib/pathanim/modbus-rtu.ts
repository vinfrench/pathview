export interface ModbusSlaveBinding {
	nodeId: string;
	unitId: number;
}

export interface ModbusRegisterBank {
	readRegister(nodeId: string, address: number, functionCode: 3 | 4): number | undefined;
	writeRegister(nodeId: string, address: number, value: number, functionCode: 6 | 16): boolean;
}

export interface ModbusConsumeResult {
	responses: Uint8Array[];
	requestCount: number;
	crcErrorCount: number;
	exceptionCount: number;
}

function concatBytes(left: Uint8Array, right: Uint8Array): Uint8Array {
	const result = new Uint8Array(left.length + right.length);
	result.set(left);
	result.set(right, left.length);
	return result;
}

function uint16(bytes: Uint8Array, offset: number): number {
	return (bytes[offset] << 8) | bytes[offset + 1];
}

export function modbusCrc16(bytes: Uint8Array): number {
	let crc = 0xffff;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit += 1) {
			crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
		}
	}
	return crc & 0xffff;
}

export function appendModbusCrc(payload: Uint8Array): Uint8Array {
	const frame = new Uint8Array(payload.length + 2);
	frame.set(payload);
	const crc = modbusCrc16(payload);
	frame[frame.length - 2] = crc & 0xff;
	frame[frame.length - 1] = crc >>> 8;
	return frame;
}

function hasValidCrc(frame: Uint8Array): boolean {
	if (frame.length < 4) return false;
	const expected = modbusCrc16(frame.subarray(0, -2));
	return frame[frame.length - 2] === (expected & 0xff) &&
		frame[frame.length - 1] === (expected >>> 8);
}

function requestLength(buffer: Uint8Array): number | null {
	if (buffer.length < 2) return null;
	switch (buffer[1]) {
		case 3:
		case 4:
		case 6:
			return 8;
		case 16:
			return buffer.length < 7 ? null : 9 + buffer[6];
		default:
			return 8;
	}
}

function exceptionResponse(unitId: number, functionCode: number, exceptionCode: number): Uint8Array {
	return appendModbusCrc(new Uint8Array([unitId, functionCode | 0x80, exceptionCode]));
}

function readResponse(
	frame: Uint8Array,
	slave: ModbusSlaveBinding,
	bank: ModbusRegisterBank
): Uint8Array {
	const functionCode = frame[1] as 3 | 4;
	const startAddress = uint16(frame, 2);
	const quantity = uint16(frame, 4);
	if (quantity < 1 || quantity > 125) {
		return exceptionResponse(slave.unitId, functionCode, 3);
	}

	const values: number[] = [];
	for (let offset = 0; offset < quantity; offset += 1) {
		const value = bank.readRegister(slave.nodeId, startAddress + offset, functionCode);
		if (value === undefined) {
			return exceptionResponse(slave.unitId, functionCode, 2);
		}
		values.push(value & 0xffff);
	}

	const payload = new Uint8Array(3 + values.length * 2);
	payload[0] = slave.unitId;
	payload[1] = functionCode;
	payload[2] = values.length * 2;
	values.forEach((value, index) => {
		payload[3 + index * 2] = value >>> 8;
		payload[4 + index * 2] = value & 0xff;
	});
	return appendModbusCrc(payload);
}

function writeSingle(
	frame: Uint8Array,
	slave: ModbusSlaveBinding,
	bank: ModbusRegisterBank
): Uint8Array {
	const address = uint16(frame, 2);
	const value = uint16(frame, 4);
	if (!bank.writeRegister(slave.nodeId, address, value, 6)) {
		return exceptionResponse(slave.unitId, 6, 2);
	}
	return frame.slice();
}

function writeMultiple(
	frame: Uint8Array,
	slave: ModbusSlaveBinding,
	bank: ModbusRegisterBank
): Uint8Array {
	const startAddress = uint16(frame, 2);
	const quantity = uint16(frame, 4);
	const byteCount = frame[6];
	if (quantity < 1 || quantity > 123 || byteCount !== quantity * 2) {
		return exceptionResponse(slave.unitId, 16, 3);
	}

	for (let offset = 0; offset < quantity; offset += 1) {
		const value = uint16(frame, 7 + offset * 2);
		if (!bank.writeRegister(slave.nodeId, startAddress + offset, value, 16)) {
			return exceptionResponse(slave.unitId, 16, 2);
		}
	}

	return appendModbusCrc(frame.subarray(0, 6));
}

/**
 * Incremental Modbus RTU server decoder.
 *
 * WebSerial chunks have no relationship with Modbus frame boundaries, so the
 * decoder keeps a byte buffer and validates every complete request with CRC16.
 */
export class ModbusRtuSoftSlave {
	private buffer: Uint8Array<ArrayBufferLike> = new Uint8Array();

	reset(): void {
		this.buffer = new Uint8Array();
	}

	consume(
		bytes: Uint8Array,
		slaves: readonly ModbusSlaveBinding[],
		bank: ModbusRegisterBank
	): ModbusConsumeResult {
		this.buffer = concatBytes(this.buffer, bytes);
		const responses: Uint8Array[] = [];
		let requestCount = 0;
		let crcErrorCount = 0;
		let exceptionCount = 0;

		while (this.buffer.length >= 4) {
			const length = requestLength(this.buffer);
			if (length === null || this.buffer.length < length) break;

			const frame = this.buffer.slice(0, length);
			if (!hasValidCrc(frame)) {
				crcErrorCount += 1;
				this.buffer = this.buffer.slice(1);
				continue;
			}
			this.buffer = this.buffer.slice(length);

			const unitId = frame[0];
			const targets = unitId === 0
				? slaves
				: slaves.filter((slave) => slave.unitId === unitId);
			if (targets.length === 0) continue;
			requestCount += 1;

			for (const slave of targets) {
				let response: Uint8Array;
				switch (frame[1]) {
					case 3:
					case 4:
						response = readResponse(frame, slave, bank);
						break;
					case 6:
						response = writeSingle(frame, slave, bank);
						break;
					case 16:
						response = writeMultiple(frame, slave, bank);
						break;
					default:
						response = exceptionResponse(slave.unitId, frame[1], 1);
				}

				if (unitId !== 0) {
					if ((response[1] & 0x80) !== 0) exceptionCount += 1;
					responses.push(response);
				}
			}
		}

		if (this.buffer.length > 4096) this.buffer = this.buffer.slice(-256);
		return { responses, requestCount, crcErrorCount, exceptionCount };
	}
}
