import type { HardwareSpec } from '../types';

export function buildFlashSh(spec: HardwareSpec, mainFile: string): string {
  if (spec.lang === 'micropython') {
    return `#!/usr/bin/env bash
set -e
echo "=== ${spec.title} MicroPython 上传 (macOS / Linux) ==="
echo "请先执行: pip3 install esptool mpremote"
read -p "请输入串口路径 (如 /dev/ttyUSB0 或 /dev/tty.usbserial-xxx): " PORT
PORT=\${PORT:-/dev/ttyUSB0}
mpremote connect "$PORT" fs cp "${mainFile}" :main.py
if [ -f "ssd1306.py" ]; then
  mpremote connect "$PORT" fs cp "ssd1306.py" :ssd1306.py
fi
mpremote connect "$PORT" reset
echo "上传完成！"
`;
  }
  const fqbn = spec.board === 'uno' ? 'arduino:avr:uno' : 'esp32:esp32:esp32';
  return `#!/usr/bin/env bash
set -e
read -p "请输入串口路径 (如 /dev/ttyUSB0): " PORT
PORT=\${PORT:-/dev/ttyUSB0}
arduino-cli compile --fqbn ${fqbn} "$(dirname "$0")"
arduino-cli upload -p "$PORT" --fqbn ${fqbn} "$(dirname "$0")"
`;
}
