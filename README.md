# 造机台 Hardware Forge · 一句话造硬件仿真与烧录台

> 参赛作品赛道：**AI 硬件**（方向：硬件配套应用 / 固件控制程序 / 仿真）
> 由 **TRAE** 从 0 到 1 创作完成。

把一句中文需求（如「做个宿舍静音倒计时番茄钟，吵了红灯闪」或「阳台湿度低于 30% 自动蜂鸣」），变成一套**同源一致、可交互验证、可下载烧录**的桌面硬件方案：

- **交互电路仿真**：SVG 面包板电路，通电导线流光、LED 光晕、蜂鸣器声波、实体按键可点、传感器滑块 <16ms 响应。
- **像素级 OLED 看板**：128×64 黄蓝双色 SSD1306 帧缓冲渲染，与生成固件的绘制坐标、字模、字距（MicroPython 8px / Adafruit 6px）对齐。
- **中文语义消歧与传感器选型**：「静音到点仅红灯闪」与「噪音超标红灯提醒」拆为两个独立开关；「阳台湿度」默认配 DHT22 测空气相对湿度，一键可切换电容土壤探头。
- **双平台可烧录固件**：非阻塞 MicroPython（`main.py` + 内置字模 `ssd1306.py`）与 Arduino C++（Uno AVR / ESP32 双兼容，零 `delay`、零 `Serial.printf`），内置 `PING / GET / SET key=value / CMD ...` 串口协议与每秒 `STATUS` 遥测。
- **接线清单 & 采购 BOM**：点击接线行在电路图高亮对应导线；勾选已有元件自动计算补购预算。
- **烧录向导 & WebSerial 真板联动**：引脚安全预检（ADC1、Strapping、Flash 保留脚、限流、I2C 上拉电平）、`esptool` + `mpremote` 参数化命令与一键 `.bat` 脚本、WebSerial 真实串口与「模拟串口回环」双向演示。
- **评委友好稳定性**：免 API Key、内置一键示例、4 段加载流水线、接口失败自动回退本地确定性 IR 引擎、单文件 HTML 支持 `file://` 离线直接打开、60 秒自动演示可随时接管。

## 本地运行与构建

```bash
npm install
npm run dev        # 开发预览 http://localhost:5173
npm test           # 引擎单测 + 16 组固件预检 + 8 组 MicroPython 真代码运行时模拟
npm run build      # 产出单文件离线版 dist/index.html
npm run preview    # 预览构建产物 http://localhost:4173
```

## 测试与质量保障

- `src/engine/engine.test.ts`：中文解析（中文数字、阈值、迟滞、消歧）、状态机边界、引脚规则、16 种 板卡×语言×模板 固件生成一致性。
- `scripts/verify_firmware.py`：把生成的 `main.py` 和 `ssd1306.py` 放进模拟的 MicroPython `machine` / `framebuf` / `select` / ADC / 串口运行时里真跑 15 秒虚拟主循环，发送真实字节流 `PING / GET / CMD / SET` 验证状态与输出。
- `scripts/e2e-check.mjs`：基于 Playwright + Chrome 的 12 个端到端验收场景，含接口 500 失败兜底、`file://` 离线运行、WebSerial 回环协议、下载工程 ZIP 后 Python `zipfile` 解压完整性校验。

## 目录结构

- `src/engine/`：Hardware IR 类型、中文解析器、引脚与接线/BOM、仿真器、字库/OLED 帧缓冲、双语言固件模板、ZIP/CSV 导出、AI 桥接兜底。
- `src/components/`：顶栏、需求与语义台、电路图、工作台（OLED/按键/滑块/示波器）、代码/接线/BOM/烧录面板、导览与自动演示字幕。
- `src/hooks/`：`useSerialLink`（WebSerial + 回环）、`useAutoDemo`（60 秒分镜导演）。
