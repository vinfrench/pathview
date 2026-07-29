#!/usr/bin/env python3
"""Small Modbus RTU master used to exercise PathView Soft Slave over WebSerial.

Examples:
    python scripts/modbus_rtu_test.py --self-test
    python scripts/modbus_rtu_test.py read --port COM6 --register 100
    python scripts/modbus_rtu_test.py write --port COM6 --register 100 --interval 1
"""

from __future__ import annotations

import argparse
import sys
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol


class SerialPort(Protocol):
    timeout: float | None

    def read(self, size: int = 1) -> bytes: ...
    def write(self, data: bytes) -> int: ...
    def flush(self) -> None: ...
    def reset_input_buffer(self) -> None: ...


class ModbusError(RuntimeError):
    """Raised when a Modbus response is missing or invalid."""


EXCEPTION_NAMES = {
    1: "illegal function",
    2: "illegal data address",
    3: "illegal data value",
    4: "server device failure",
}


@dataclass(frozen=True)
class CommonOptions:
    slave: int
    register: int
    interval: float
    count: int


def crc16(data: bytes) -> int:
    """Return the Modbus RTU CRC16 as an integer."""
    crc = 0xFFFF
    for byte in data:
        crc ^= byte
        for _ in range(8):
            crc = ((crc >> 1) ^ 0xA001) if crc & 1 else crc >> 1
    return crc & 0xFFFF


def add_crc(payload: bytes) -> bytes:
    crc = crc16(payload)
    return payload + bytes((crc & 0xFF, crc >> 8))


def valid_crc(frame: bytes) -> bool:
    if len(frame) < 4:
        return False
    expected = crc16(frame[:-2])
    return frame[-2:] == bytes((expected & 0xFF, expected >> 8))


def read_holding_request(slave: int, register: int) -> bytes:
    return add_crc(bytes((slave, 0x03, register >> 8, register & 0xFF, 0x00, 0x01)))


def write_single_request(slave: int, register: int, value: int) -> bytes:
    return add_crc(
        bytes(
            (
                slave,
                0x06,
                register >> 8,
                register & 0xFF,
                value >> 8,
                value & 0xFF,
            )
        )
    )


def read_exact(port: SerialPort, size: int) -> bytes:
    result = bytearray()
    while len(result) < size:
        chunk = port.read(size - len(result))
        if not chunk:
            break
        result.extend(chunk)
    if len(result) != size:
        raise ModbusError(f"timeout: expected {size} byte(s), received {len(result)}")
    return bytes(result)


def read_response(port: SerialPort, expected_slave: int, expected_function: int) -> bytes:
    header = read_exact(port, 3)
    slave, function, third = header

    if function & 0x80:
        frame = header + read_exact(port, 2)
    elif function == 0x03:
        frame = header + read_exact(port, third + 2)
    elif function == 0x06:
        frame = header + read_exact(port, 5)
    else:
        raise ModbusError(f"unexpected function 0x{function:02X}")

    if not valid_crc(frame):
        raise ModbusError(f"invalid CRC in response: {hex_bytes(frame)}")
    if slave != expected_slave:
        raise ModbusError(f"response from slave {slave}, expected {expected_slave}")
    if function & 0x80:
        name = EXCEPTION_NAMES.get(third, "unknown exception")
        raise ModbusError(f"slave exception {third}: {name}")
    if function != expected_function:
        raise ModbusError(
            f"response function 0x{function:02X}, expected 0x{expected_function:02X}"
        )
    return frame


def transact(port: SerialPort, request: bytes, slave: int, function: int) -> bytes:
    port.reset_input_buffer()
    written = port.write(request)
    port.flush()
    if written != len(request):
        raise ModbusError(f"only {written}/{len(request)} request bytes were written")
    return read_response(port, slave, function)


def hex_bytes(data: bytes) -> str:
    return " ".join(f"{byte:02X}" for byte in data)


def timestamp() -> str:
    return datetime.now().strftime("%H:%M:%S.%f")[:-3]


def should_continue(iteration: int, count: int) -> bool:
    return count == 0 or iteration < count


def wait_for_next(started_at: float, interval: float) -> None:
    remaining = interval - (time.monotonic() - started_at)
    if remaining > 0:
        time.sleep(remaining)


def run_read_loop(port: SerialPort, options: CommonOptions) -> None:
    iteration = 0
    while should_continue(iteration, options.count):
        started_at = time.monotonic()
        request = read_holding_request(options.slave, options.register)
        try:
            response = transact(port, request, options.slave, 0x03)
            if response[2] != 2:
                raise ModbusError(f"unexpected byte count {response[2]}")
            value = (response[3] << 8) | response[4]
            signed = value - 0x10000 if value & 0x8000 else value
            print(
                f"{timestamp()}  HR {options.register} = {value:5d} "
                f"(0x{value:04X}, signed {signed:+d})  "
                f"TX [{hex_bytes(request)}]  RX [{hex_bytes(response)}"
                "]"
            )
        except ModbusError as error:
            print(f"{timestamp()}  ERROR: {error}  TX [{hex_bytes(request)}]", file=sys.stderr)
        iteration += 1
        wait_for_next(started_at, options.interval)


def run_write_loop(
    port: SerialPort,
    options: CommonOptions,
    start_value: int,
    step: int,
) -> None:
    iteration = 0
    value = start_value & 0xFFFF
    while should_continue(iteration, options.count):
        started_at = time.monotonic()
        request = write_single_request(options.slave, options.register, value)
        try:
            response = transact(port, request, options.slave, 0x06)
            if response != request:
                raise ModbusError(
                    f"FC06 echo differs: TX [{hex_bytes(request)}], RX [{hex_bytes(response)}]"
                )
            print(
                f"{timestamp()}  HR {options.register} <- {value:5d} "
                f"(0x{value:04X})  TX/RX [{hex_bytes(response)}]"
            )
        except ModbusError as error:
            print(f"{timestamp()}  ERROR: {error}  TX [{hex_bytes(request)}]", file=sys.stderr)
        value = (value + step) & 0xFFFF
        iteration += 1
        wait_for_next(started_at, options.interval)


def self_test() -> None:
    vectors = {
        "read HR100": (read_holding_request(1, 100), "01 03 00 64 00 01 C5 D5"),
        "write HR100": (
            write_single_request(1, 100, 0x0301),
            "01 06 00 64 03 01 09 25",
        ),
    }
    for name, (frame, expected) in vectors.items():
        actual = hex_bytes(frame)
        if actual != expected or not valid_crc(frame):
            raise AssertionError(f"{name}: expected {expected}, got {actual}")
    print("Self-test passed: Modbus CRC and FC03/FC06 request vectors are correct.")


def ranged_int(name: str, minimum: int, maximum: int):
    def parse(value: str) -> int:
        try:
            result = int(value, 0)
        except ValueError as error:
            raise argparse.ArgumentTypeError(f"{name} must be an integer") from error
        if not minimum <= result <= maximum:
            raise argparse.ArgumentTypeError(
                f"{name} must be between {minimum} and {maximum}"
            )
        return result

    return parse


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Read or write a PathView Modbus RTU Soft Slave through a COM port."
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="validate CRC/request vectors without opening a serial port",
    )
    parser.add_argument("mode", nargs="?", choices=("read", "write"))
    parser.add_argument("--port", default="COM6", help="master serial port (default: COM6)")
    parser.add_argument("--baudrate", type=int, default=9600)
    parser.add_argument("--data-bits", type=int, choices=(7, 8), default=8)
    parser.add_argument("--parity", choices=("none", "even", "odd"), default="none")
    parser.add_argument("--stop-bits", type=int, choices=(1, 2), default=1)
    parser.add_argument("--timeout", type=float, default=1.0, help="response timeout in seconds")
    parser.add_argument("--slave", type=ranged_int("slave", 1, 247), default=1)
    parser.add_argument("--register", type=ranged_int("register", 0, 65535), default=100)
    parser.add_argument("--interval", type=float, default=1.0, help="seconds between requests")
    parser.add_argument("--count", type=int, default=0, help="transactions; 0 loops forever")
    parser.add_argument(
        "--start-value",
        type=ranged_int("start value", 0, 65535),
        default=0,
        help="first value in write mode",
    )
    parser.add_argument("--step", type=int, default=1, help="increment in write mode")
    return parser


def open_serial(args: argparse.Namespace):
    try:
        import serial
    except ModuleNotFoundError as error:
        raise SystemExit(
            "pyserial is required. Install it with: python -m pip install pyserial"
        ) from error

    parity = {
        "none": serial.PARITY_NONE,
        "even": serial.PARITY_EVEN,
        "odd": serial.PARITY_ODD,
    }[args.parity]
    return serial.Serial(
        port=args.port,
        baudrate=args.baudrate,
        bytesize=args.data_bits,
        parity=parity,
        stopbits=args.stop_bits,
        timeout=args.timeout,
        write_timeout=args.timeout,
    )


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return 0
    if args.mode is None:
        parser.error("mode is required unless --self-test is used")
    if args.interval <= 0 or args.timeout <= 0:
        parser.error("--interval and --timeout must be greater than zero")
    if args.count < 0:
        parser.error("--count cannot be negative")

    options = CommonOptions(args.slave, args.register, args.interval, args.count)
    print(
        f"Opening {args.port}: {args.baudrate} baud, {args.data_bits}{args.parity[0].upper()}"
        f"{args.stop_bits}; slave {args.slave}, HR {args.register}. Ctrl+C to stop."
    )
    try:
        with open_serial(args) as port:
            if args.mode == "read":
                run_read_loop(port, options)
            else:
                run_write_loop(port, options, args.start_value, args.step)
    except KeyboardInterrupt:
        print("\nStopped by user.")
    except (OSError, ModbusError) as error:
        print(f"Serial error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
