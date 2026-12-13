# TOTAL TOURNAMENT REBORN

> **A complete native TypeScript/Web HD remaster & LAN/Online multiplayer revival of the classic 2008 J2ME 2D arena shooter *Total Tournament* — rebuilt from the ground up with zero emulation.**

[![Release](https://img.shields.io/badge/release-v1.0.0-d91c1c?style=for-the-badge)](https://github.com/erfan2255/total-tournament-reborn/releases)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646cff?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Multiplayer](https://img.shields.io/badge/LAN_%26_Online-Up_to_32P-4ade80?style=for-the-badge)](#multiplayer--anti-cheat)

Developed and revived by **[@erfan2255](https://github.com/erfan2255)**

<p align="center">
  <img src="docs/screenshots/title-screen.png" alt="Total Tournament Reborn — HD Title Screen" width="900" />
</p>

---

## Screenshots

| 32-Player Mayhem (`16:9` HD — Titan Colosseum) | Live Multiplayer & Spectator HUD (`2/16` + Ping) |
| :---: | :---: |
| ![32-Player Arena Action](docs/screenshots/arena-32p.png) | ![Multiplayer Spectator Mode](docs/screenshots/multiplayer-spectate.png) |

| Mobile Landscape Pro (`844×390` — Custom SVG Touch Controls) |
| :---: |
| <img src="docs/screenshots/mobile-landscape.png" alt="Mobile Landscape Pro Touch Controls" width="680" /> |

---

## Highlights

- **100% Native Web Engine (Zero J2ME Emulator):** Reverse-engineered from the original 2008 bytecode and ported line-by-line into a headless TypeScript engine (`src/shared/`) that runs identically in Single Player and on an authoritative Node.js WebSocket server.
- **HD 4x Remaster & True Fullscreen 16:9:** All pixel-art spritesheets, tilesets, HUD elements, and bitmap fonts upscaled cleanly with **alpha-aware xBRZ 4x**, paired with remastered 2K backgrounds/portraits, **60 FPS interpolation**, **`FULLSCREEN FIT` / `16:9 FULL HD`** viewport modes, and **Instant Camera Snap**.
- **Authoritative LAN & Online Multiplayer (Up to 32 Players):** Room browser, 4-character invite codes & links, auto-detected LAN IP URLs, Lobby Chat, `READY / WAITING` system, Team Auto-Balance, Host Kick, **Client-Side Prediction**, live **Top-Right Signal Ping & Player Count HUD**, auto-hiding All (`T`) / Team (`Y`) in-game chat, live Join/Leave announcements, and Post-Match MVP Podium + Next Arena Voting.
- **Humanized Smart Arena AI:** Completely replaces the legacy 2008 waypoint bots with spatial platform awareness (safe drops vs. lethal pits, gap jumping, ledge climbing, projectile dodging, weapon-range selection, CTF/KOTH/Boss roles, and zero in-place oscillation).
- **10 Game Modes & 15 Arenas:** All 5 original modes + **5 brand-new modern modes** (`Team LMS`, `Gun Game`, `King of the Hill`, `Team KOTH`, `Juggernaut`) and all 11 classic maps + **4 custom Reborn arenas** engineered for 16:9, symmetrical CTF, and 32-player mayhem.
- **PC + Mobile Landscape Pro UX:** Authentic 2000s comic-industrial arcade UI built directly from the game's HD sprite chrome, plus custom industrial **SVG multi-touch controls** (sliding rocker D-Pad, ergonomic combat arc, haptics, safe-area insets, and 1-tap Landscape Fullscreen).

---

## Game Modes (10 Total)

| # | Mode | Type | Description |
| :-: | :--- | :---: | :--- |
| 1 | **Deathmatch** | FFA | Classic free-for-all. First to hit the frag limit wins. |
| 2 | **Team Deathmatch** | Team | Soldiers vs. Mutants squad warfare. |
| 3 | **Survival** | FFA | Stay alive — fewest deaths wins. |
| 4 | **Capture the Flag** | Team | Steal the enemy flag and return it to your base (9 CTF arenas). |
| 5 | **Last Man Standing** | FFA | One life per round. Be the last fighter standing. |
| 6 | **Team LMS** *(New)* | Team | Soldiers vs. Mutants elimination rounds — last team alive scores! |
| 7 | **Gun Game** *(New)* | FFA | Every kill upgrades your weapon (`MG → Shotgun → Plasma → Rocket → Railgun → Chainsaw`). |
| 8 | **King of the Hill** *(New)* | FFA | Hold the rotating Capture Zone beacon to rack up Hill points. |
| 9 | **Team KOTH** *(New)* | Team | Squad warfare over the rotating glowing Hill Zone. |
| 10 | **Juggernaut** *(New)* | Boss | One golden Boss (`280 HP` + full Armor) vs. the entire arena. Slay the Boss to become the next Juggernaut! |

### Mutators & Physics
- **Mutators:** `CLASSIC`, `INSTAGIB` (1-shot Railgun), `LOW GRAVITY`, `VAMPIRE` (+30 HP on kill).
- **Physics:** `CLASSIC` (faithful 2008 feel) or `ENHANCED` (Double Jump, Rocket Jump, solid wall projectile collision).
- **Fair Play:** Smart Safe Spawn (picks farthest spawn from enemies), Movement-Aware Spawn Protection (up to 6s while idle, 2s once moving, instantly cancelled on fire), and configurable Respawn Cooldown (`3S / 5S / 8S / 10S / 15S`, default `10S`) with **Universal Death Spectate (`◀ PREV / NEXT ▶`)**.

---

## Arenas (15 Total)

- **11 Classic Remastered Arenas:** `Toxic Foundry`, `Slag Reactor`, `Sky Bridges`, `Acid Works`, `Iron Citadel`, `Ashen Ruins`, `Rust Canyon`, `Power Core`, `Wasteland Tower`, `Chemical Deck`, `Omega Arena`
- **4 Custom Reborn Arenas (Symmetrical CTF & 32P Ready):**
  - `SKY CITADEL [NEW]` — 5-tier vertical spire crowned with Quad Damage.
  - `TWIN FORTRESS [NEW]` — Twin symmetrical fortresses with central war bridge and subterranean flank.
  - `THE GAUNTLET [NEW]` — Fast symmetrical duel & Instagib arena over an acid pit.
  - `TITAN COLOSSEUM [32P]` — Massive 144-tile 4-tier colosseum built for 24–32 player chaos.

---

## Controls

### PC (Keyboard & Mouse)
| Action | Key / Input |
| :--- | :--- |
| **Move Left / Right** | `A` / `D` or `◀` / `▶` |
| **Jump / Double Jump** | `W` / `▲` / `Right Click` |
| **Look Down** | `S` / `▼` |
| **Fire Weapon** | `Space` / `J` / `Left Click` |
| **Switch Weapon** | `Q` / `E` / `1`–`6` / `Mouse Wheel` |
| **In-Game Chat (MP)** | `T` (All Chat) / `Y` (Team Chat) — auto-hides after ~7s |
| **Taunt** | `F` |
| **Scoreboard** | Hold `Tab` |
| **Spectate Prev / Next** | `A` / `D` or `Left` / `Right Click` or on-screen `◀ PREV / NEXT ▶` |
| **Pause Menu** | `Esc` |

### Mobile & Tablet (Landscape Recommended)
- **Sliding Rocker D-Pad (Bottom-Left):** Slide thumb seamlessly between Left & Right without lifting, plus `▼` Look Down.
- **Combat Arc (Bottom-Right):** Primary `FIRE` crosshair trigger, `JUMP` thruster, and `WPN` swap button.
- **Top Utility Bar:** Pause, Scoreboard toggle, Taunt, Chat (MP), and 1-tap Fullscreen Landscape lock.

---

## Quick Start

### Option 1 — Download the Release (Easiest)
1. Download **`Total-Tournament-Reborn-v1.0.0.zip`** from the [Releases](https://github.com/erfan2255/total-tournament-reborn/releases) page and extract it.
2. Make sure [Node.js 18+](https://nodejs.org/) is installed.
3. **Windows:** Double-click **`PLAY-WINDOWS.bat`** (automatically installs dependencies on first run, starts the server, and opens `http://localhost:3000`).
4. **macOS / Linux:** Run `./play.sh`.

### Option 2 — Clone & Run from Source
```bash
git clone https://github.com/erfan2255/total-tournament-reborn.git
cd total-tournament-reborn
npm install
npm run build
npm start
```
Open **`http://localhost:3000`** in your browser!

### Playing LAN Multiplayer (PC + Phones on Same Wi-Fi)
When the server starts, it prints your local LAN address (for example `http://192.168.1.50:3000`).
Anyone on the same Wi-Fi/LAN (PC or mobile phone) can open that URL in their browser, enter your 4-character Room Code (or open your Invite Link), click **READY UP!**, and play together with near-zero ping!

---

## Multiplayer & Anti-Cheat

- **Server-Authoritative Simulation:** Clients only transmit button inputs (with server-side **Input Latching** so fast taps between ticks never drop). Positions, HP, damage, ammo, weapons, and frags are computed strictly on the server — eliminating speed, god-mode, ammo, and fake-hit cheats by design.
- **Hardened Networking:** WebSocket `maxPayload` cap (`8 KB`), per-client anti-flood & chat/taunt rate limiting, strict server-side match config sanitization, and `allWeaponsCheat` forcefully locked off in multiplayer.

---

## Tech Stack

- **Language:** TypeScript 5.7 (shared isomorphic client/server engine)
- **Frontend:** HTML5 Canvas 2D (native 4x HD), Vite 6, Web Audio API (procedural SFX + SMF MIDI synth)
- **Backend:** Node.js HTTP + `ws` WebSocket server (`tsx`)
- **Asset Pipeline:** Alpha-aware xBRZ 4x upscaler (`scripts/upscale-hd.mjs`)

---

## Credits & Disclaimer

- Original 2008 J2ME game *Total Tournament* created by **NET Lizard**.
- Native web engine, HD 4x remaster, custom arenas, game modes, humanized AI, mobile landscape UX, and LAN/Online multiplayer server engineered by **[@erfan2255](https://github.com/erfan2255)**.
- This project is a fan-made preservation and modernization tribute for educational and nostalgic purposes.
