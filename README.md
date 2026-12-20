# Total Tournament Reborn (Ver 3.2)

A native PC, Mobile, Web, and PortMaster handheld port & 60 FPS HD remaster of the 2008 J2ME 2D arena shooter *Total Tournament* (NET Lizard). Rebuilt from the original game logic with no emulator, adding 4 HD themes, 11 modes, 15 arenas, and up to 32-player LAN / Online / Direct P2P multiplayer.

[![Play Now](https://img.shields.io/badge/Play_Online-total--tournament.pages.dev-d91c1c?style=for-the-badge)](https://total-tournament.pages.dev)
[![Version](https://img.shields.io/badge/Reborn-Ver_3.2-facc15?style=for-the-badge)](#features)
[![PortMaster](https://img.shields.io/badge/PortMaster-RG35XX_Plus_%2F_R36S-22c55e?style=for-the-badge)](#retro-handhelds-portmaster--muos)
[![Multiplayer](https://img.shields.io/badge/LAN_%26_Online-Up_to_32P-4ade80?style=for-the-badge)](#hosting-a-server)
[![Discord](https://img.shields.io/badge/Discord-Join_Community-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/c2fc4bZc3K)
[![Telegram](https://img.shields.io/badge/Telegram-Join_Group-229ED9?style=for-the-badge&logo=telegram&logoColor=white)](https://t.me/totaltournament)
[![Support](https://img.shields.io/badge/Support-Donate_Crypto-f59e0b?style=for-the-badge&logo=buymeacoffee&logoColor=white)](#donate)

By **[@erfan2255](https://github.com/erfan2255)** &bull; **[Play in Browser](https://total-tournament.pages.dev)** &bull; **[Discord](https://discord.gg/c2fc4bZc3K)** &bull; **[Telegram](https://t.me/totaltournament)** &bull; **[Donate](#donate)**

<p align="center">
  <img src="docs/screenshots/title-screen.png" alt="Total Tournament Reborn Title Screen" width="900" />
</p>

---

## Screenshots

### 2008 Classic vs. HD Remaster (Toggle Anytime in Options)
<p align="center">
  <img src="docs/screenshots/before-after-2008-vs-2026.png" alt="2008 Classic vs HD Remaster Comparison" width="900" />
</p>

| Glacial Ice Fortress | Emerald Jungle Temple |
| :---: | :---: |
| ![Glacial Ice Fortress](docs/screenshots/glacial-ice-arena.png) | ![Emerald Jungle Temple](docs/screenshots/jungle-temple-arena.png) |

| Toxic Foundry (32P Action) | Zombie Infection |
| :---: | :---: |
| ![Toxic Foundry](docs/screenshots/arena-32p.png) | ![Zombie Infection](docs/screenshots/zombie-infection.png) |

| Scoreboard (Team Assists `K / A / D`) | Team King of the Hill |
| :---: | :---: |
| ![Scoreboard](docs/screenshots/scoreboard-assists.png) | ![Team KOTH](docs/screenshots/koth-zone-action.png) |

| Match Setup & Map Preview | Mobile Touch Controls |
| :---: | :---: |
| ![Match Setup](docs/screenshots/arena-deployment.png) | ![Mobile Touch Controls](docs/screenshots/mobile-landscape.png) |

---

## Features

- **Native Port, No Emulator:** Original 2008 physics, maps, weapons, and rules rebuilt natively at 60 FPS (with selectable 60 / 30 / 13 FPS cap).
- **4 HD Themes + Classic Toggle:** Industrial Foundry, Acid Refinery, Glacial Ice Fortress, and Emerald Jungle Temple. Switch back to 2008 pixel graphics anytime.
- **11 Game Modes & 15 Arenas:** All 5 original modes plus 6 new modes, 11 remastered classic maps, and 4 new arenas built for up to 32 players.
- **Online, LAN & Direct P2P Multiplayer:** Server browser with region tags and ping, direct browser-to-browser WebRTC P2P (`HOST P2P`), LAN play, room passwords, map voting, chat, taunts, auto-reconnect, and score preservation on disconnect.
- **Enhanced Gameplay Options:** Double jump, safe platform drop-through, chargeable frag grenades, weapon/armor/Quad drops on death, tactical supply airdrops, team assists (`K / A / D`), configurable gore (`MAX / STANDARD / OFF`), and camera zoom (`WIDE / BALANCED / CLOSE`).
- **Remastered Audio:** Full weapon/combat SFX, spatial stereo panning, arena announcer, looping soundtracks, and dedicated Zombie Infection audio.
- **Upgraded Bots:** Platform navigation, projectile dodging, weapon switching, airdrop contesting, and objective play across `Easy`, `Normal`, and `Nightmare`.
- **Cross-Platform:** Runs in desktop browsers, mobile browsers (customizable 8-way sliding touch controls + portrait classic dock), gamepads, and natively on **PortMaster** retro handhelds (RG35XX Plus, R36S, muOS) with cross-play multiplayer.

---

## Game Modes

| # | Mode | Type | Goal |
| :-: | :--- | :---: | :--- |
| 1 | **Deathmatch** | FFA | First player to reach the frag limit wins. |
| 2 | **Team Deathmatch** | Team | Soldiers vs. Mutants squad deathmatch. |
| 3 | **Survival** | FFA | Fewest deaths when time runs out wins. |
| 4 | **Capture the Flag** | Team | Capture the enemy flag and return it to your base (9 CTF maps). |
| 5 | **Last Man Standing** | FFA | One life per round. Last fighter alive wins the round. |
| 6 | **Team LMS** | Team | Soldiers vs. Mutants elimination rounds. |
| 7 | **Gun Game** | FFA | Progress through every weapon tier and get the final Golden Chainsaw kill to win. |
| 8 | **King of the Hill** | FFA | Hold the rotating capture zone to score points. |
| 9 | **Team KOTH** | Team | Squad battle for control of the rotating capture zone. |
| 10 | **Juggernaut** | Boss | One armored Boss (`280 HP`) vs. everyone. Kill the Boss to take the crown. |
| 11 | **Infection** | Outbreak | 10-second countdown, then 1–2 players turn into Mutants. Eliminated Soldiers join the horde; last survivor gets bonus armor and full ammo. |

**Match Rules & Customizers:**
- **Mutators:** `Classic`, `Instagib`, `Low Gravity`, `Vampire`
- **Weapon Loadouts:** `All`, `Classic (MG+Saw)`, `Chainsaw Only`, `Shotguns`, `Rockets`, `Plasma`, `Railguns`, `Full Arsenal`
- **Physics:** `Enhanced` (double jump, drop-through, frag grenades) or `Classic` (2008 rules)
- **Airdrops:** `Off`, `Normal`, `Frequent`

---

## Arenas (15 Maps)

- **Classic (1–11):** `1. Toxic Foundry`, `2. Slag Reactor`, `3. Sky Bridges`, `4. Acid Works`, `5. Iron Citadel`, `6. Ashen Ruins`, `7. Rust Canyon`, `8. Power Core`, `9. Wasteland Tower`, `10. Chemical Deck`, `11. Omega Arena`
- **New (12–15):** `12. Sky Citadel`, `13. Twin Fortress`, `14. The Gauntlet`, `15. Titan Coliseum (32P)`

---

## How to Play

### Browser (PC & Mobile)
Play directly with no install: **[https://total-tournament.pages.dev](https://total-tournament.pages.dev)**

### PC / Self-Hosted Server
1. Install [Node.js 18+](https://nodejs.org/).
2. Download **`Total-Tournament-Reborn-v3.2.0.zip`** from [Releases](https://github.com/erfan2255/total-tournament-reborn/releases) and extract it.
3. Run **`PLAY-WINDOWS.bat`** (Windows) or **`./play.sh`** (macOS / Linux).
4. Open **`http://localhost:3000`**.

### Retro Handhelds (PortMaster / muOS)
Tested on Anbernic RG35XX Plus and R36S.
1. In **PortMaster → Options → Runtime Manager**, install **`pmjs_v1`** (one-time).
2. Download **`Total-Tournament-Reborn-v3.2.0-PortMaster.zip`** from [Releases](https://github.com/erfan2255/total-tournament-reborn/releases) and extract it:
   - Copy **`Total Tournament Reborn.sh`** to `ROMS/Ports/` (or `ports/`).
   - Copy the **`totaltournament/`** folder to `ports/`.
3. *(Optional on muOS)* Press **`SELECT`** on the game entry and set CPU Governor to **`Performance`** for locked 60 FPS in HD mode.

### Build from Source
```bash
git clone https://github.com/erfan2255/total-tournament-reborn.git
cd total-tournament-reborn
npm install
npm run build
npm start
```

### Hosting a Server
- **LAN:** Starting the app prints your local network URL (e.g. `http://192.168.1.50:3000`). Devices on the same Wi-Fi (PC, phone, or handheld) can join directly.
- **Direct P2P:** Click **HOST P2P (UDP)** inside Multiplayer to host from your browser and share the 4-letter room code.
- **Public Server:** Run `npm run build && npm start` on any Node.js 18+ host (`PORT=3000`). Set `PUBLIC_URL`, `SERVER_NAME`, and `SERVER_REGION` (any country/region code like `EU`, `US`, `RU`, `IR`, `TR`, `DE`, `BR`) to list it in the in-game server browser.

---

## Controls

### Keyboard & Mouse
| Action | Input |
| :--- | :--- |
| Move | `A` / `D` or `◀` / `▶` |
| Jump / Double Jump | `W` / `▲` / `Right Click` |
| Drop-Through / Look Down | `S` / `▼` |
| Fire | `Space` / `J` / `Left Click` |
| Frag Grenade | `C` / `Middle Click` *(hold to charge, `S + C` to drop-lob)* |
| Switch Weapon | `Q` / `E` / `Mouse Wheel` / `1`–`6` |
| Chat / Taunt | `T` (All) • `Y` (Team) • `F` (Taunt) • `G` (Taunt Menu) |
| Scoreboard / Pause | `Tab` / `Esc` or `P` |

### Gamepad & Handhelds
- **Web Gamepad:** `D-Pad / Left Stick` Move • `A / Cross` Jump • `X / Square / R2` Fire • `Y / Triangle / L1 / R1` Switch Weapon • `L2` Frag • `Select` Scoreboard • `Start` Pause
- **PortMaster Handheld** *(swappable in Options)*: `D-Pad` Move/Jump/Drop • `A / R2` Fire • `B / L1 / R1` Switch Weapon • `Y / L2` Frag • `X` Jump • `SELECT` Scoreboard • `START` Pause • `SELECT + START` Exit

### Mobile Touch
- Slide on the bottom-left D-Pad to move, jump (`▲`), double-jump, or drop through (`▼`).
- Bottom-right buttons: `FIRE`, `WPN` (switch weapon), and `FRAG`.
- Adjust button scale (`75%–150%`) and camera zoom in **Options**.

---

<a id="donate"></a>
## Support the Project

Total Tournament Reborn is free and open-source. If you enjoy playing it and want to support development, small donations are always appreciated:

| Coin / Network | Address |
| :--- | :--- |
| **USDT (TRC20 / Tron)** | `TG9PsjzacXMPZ9mCZ3Lcoh95YAGm7NQbN7` |
| **TON / USDT (TON)** | `UQBDba-ePXPAZgVF6t43fMalSalwTv3PN21x8infHezNqL8D` |
| **Litecoin (LTC)** | `ltc1q6k99qrctc4htfctjmfwe4yxu4zpmwumfknu8qt` |

Starring the repo or joining [Discord](https://discord.gg/c2fc4bZc3K) / [Telegram](https://t.me/totaltournament) also helps a lot!

---

## License & Disclaimer

- **Code ([`LICENSE`](LICENSE)):** All original source code in this repository is licensed under **GNU GPL v3.0** — Copyright © 2026 **[@erfan2255](https://github.com/erfan2255)**.
- **Disclaimer:** This is a non-commercial fan-made port and remaster of *Total Tournament* (2008), originally created by **NET Lizard**. Original game concepts, level data (`public/assets/data/`), and classic pixel art (`public/assets/img/`) belong to their original creator and are not covered by the GPL-3.0 license.
