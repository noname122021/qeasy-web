# Qeasy M1 (H3102) Web App

An open-source Web Bluetooth (BLE) application for controlling legacy **Qeasy M1 / H3102** Electrical Muscle Stimulation (EMS) devices.

The original mobile apps were abandoned around 2018 and no longer function on modern operating systems. This project is a standalone, client-side replacement that runs directly in the browser without installations or backend servers.

> **Live Demo:** [https://noname122021.github.io/qeasy-web/](https://noname122021.github.io/qeasy-web/)

<p align="center">
  <img src=".github/assets/device-photo.png" alt="Qeasy M1 Hardware Device" width="290">&nbsp;&nbsp;&nbsp;&nbsp;
  <img src=".github/assets/app-preview.png" alt="Qeasy Web App" width="290">
</p>

## Hardware Specifications

From the backplate label of the Qeasy M1:
- **Model**: M1 (H3102)
- **Power Supply**: 1x CR2032 3V Lithium coin cell battery
- **Operating Current**: 2.5mA – 18mA
- **Pulse Frequency**: 1 – 330 Hz
- **Electrodes**: Dual-pad snap connection cable

## Browser Compatibility

| Platform | Supported Browsers | Notes |
| :--- | :--- | :--- |
| **Android** | Chrome, Edge, Brave | Native Web Bluetooth |
| **macOS / Windows / Linux** | Chrome, Edge, Chromium | Native Web Bluetooth |
| **iOS / iPadOS** | [Bluefy Browser](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055) | WebKit blocks Web Bluetooth; use Bluefy — [Open in Bluefy](bluefy://open?url=https://noname122021.github.io/qeasy-web/) |

> **Requirement:** Web Bluetooth APIs require HTTPS (or `localhost` for development).

## Features

- **Direct BLE communication**: Connects locally to the hardware using standard Web Bluetooth without any backend servers or cloud services.
- **7 Stimulation Modes**: Massage, Cupping, Acupuncture, Scraping, Tapping, Kneading, and Combination.
- **Intensity & Presets**: 7-level intensity scale with 5, 10, 20, and 30-minute session timers.
- **Hardware safety feedback**: Automatically catches device notifications for electrode detachment or low battery and resets safely.
- **Offline ready**: Caches all assets via a minimal Service Worker for full offline availability.

## Running Locally

Serve the static directory with any web server:

```bash
# Python
python3 -m http.server 8080

# Node
npx http-server -p 8080
```

Open `http://localhost:8080` in a supported browser.

## BLE Protocol Reference

The hardware exposes a custom vendor service for commands and notifications:

- **Service UUID**: `0000ffea-0000-1000-8000-00805f9b34fb`
- **Characteristic UUID**: `0000ffeb-0000-1000-8000-00805f9b34fb` (Write / Notify)
- **Advertised Name Filter**: `H3102`, `Qeasy`

### Command Frame (TX)
Packets are 6 bytes fixed length:

```
[ 0x08, opcode, mode, intensity, duration, 0x80 ]
```

| Field | Range / Values | Description |
| :--- | :--- | :--- |
| `Header` | `0x08` | Frame start marker |
| `Opcode` | `0x02`, `0x03`, `0x04`, `0x07` | `0x02`: Set intensity, `0x03`: Set mode, `0x04`: Set duration, `0x07`: Start / Stop |
| `Mode` | `1..7` | Active stimulation wave pattern |
| `Intensity` | `1..7` | Output power level (reset to 1 on mode switch) |
| `Duration` | `5, 10, 20, 30` | Session timer in minutes |
| `End` | `0x80` | Frame end marker |

*Note: To stop the device, send `[0x08, 0x07, 0x00, 0x00, 0x00, 0x80]` twice with a 1000ms delay.*

### Status Notifications (RX)
The device emits notifications on the same characteristic:

```
[ 0x09, event, 0x90, ... ]
```

- `event = 0x00`: Session completed normally (timer expired).
- `event = 0x01`: Emergency stop (electrode pad detached from skin or low battery).

## License & Disclaimer

MIT License. See [LICENSE](LICENSE) for details.

*This project is an independent clean-room implementation created for hardware interoperability with abandoned devices. It is not affiliated with or endorsed by Haozo, Qeasy, or the original equipment manufacturers.*
