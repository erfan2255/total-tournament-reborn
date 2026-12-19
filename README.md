# TOTAL TOURNAMENT REBORN (Ver 3.2)

> **A native PC, Mobile, Web & PortMaster Retro Handheld decompilation port and 60 FPS HD Remaster of the classic 2008 J2ME (Java) 2D arena shooter *Total Tournament* (NET Lizard) — reverse-engineered from the original bytecode with zero emulator and expanded with 32-player LAN, Online & Direct P2P multiplayer.**

[![Play Now](https://img.shields.io/badge/Play_Online-total--tournament.pages.dev-d91c1c?style=for-the-badge)](https://total-tournament.pages.dev)
[![Release](https://img.shields.io/badge/release-v3.2.0-d91c1c?style=for-the-badge)](https://github.com/erfan2255/total-tournament-reborn/releases)
[![Version](https://img.shields.io/badge/Reborn-Ver_3.2-facc15?style=for-the-badge)](#highlights)
[![PortMaster](https://img.shields.io/badge/PortMaster-RG35XX_Plus_%2F_R36S-22c55e?style=for-the-badge)](#option-2--retro-handhelds-portmaster--rg35xx-plus--r36s--muos)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue?style=for-the-badge)](LICENSE)
[![Multiplayer](https://img.shields.io/badge/LAN_%26_Online-Up_to_32P-4ade80?style=for-the-badge)](#multiplayer--anti-cheat)
[![Discord](https://img.shields.io/badge/Discord-Join_Community-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/c2fc4bZc3K)
[![Telegram](https://img.shields.io/badge/Telegram-Join_Group-229ED9?style=for-the-badge&logo=telegram&logoColor=white)](https://t.me/totaltournament)

Developed and revived by **[@erfan2255](https://github.com/erfan2255)** &bull; **[Play in Browser](https://total-tournament.pages.dev)** &bull; **[Join Discord](https://discord.gg/c2fc4bZc3K)** &bull; **[Join Telegram](https://t.me/totaltournament)**

<p align="center">
  <img src="docs/screenshots/title-screen.png" alt="Total Tournament Reborn Ver 3.2 — HD Title Screen" width="900" />
</p>

---

## Screenshots

### 2008 J2ME Classic vs. 2026 HD Remaster (1-Click Toggle Anytime!)
<p align="center">
  <img src="docs/screenshots/before-after-2008-vs-2026.png" alt="2008 J2ME Classic vs 2026 HD Remaster Comparison" width="900" />
</p>

| Glacial Ice Fortress (Theme #3 • 16:9 HD • Quad Aura & Rockets) | Emerald Jungle Temple (Theme #4 • 16:9 HD • Arsenal Airdrop & Shield) |
| :---: | :---: |
| ![Glacial Ice Fortress HD Combat](docs/screenshots/glacial-ice-arena.png) | ![Emerald Jungle Temple HD Combat](docs/screenshots/jungle-temple-arena.png) |

| Toxic Foundry (16:9 HD • Railgun Spiral Rings, Max Gore & Quad) | Zombie Infection Outbreak (16:9 HD • 32P Horde vs. Soldiers) |
| :---: | :---: |
| ![HD Arena Combat](docs/screenshots/arena-32p.png) | ![Zombie Infection HD Biohazard](docs/screenshots/zombie-infection.png) |

| HD Cutout Portrait Scoreboard (16:9 HD • Team Assists `K / A / D`) | Electric Team KOTH & Quake III Railgun Action |
| :---: | :---: |
| ![Team Scoreboard with Assists](docs/screenshots/scoreboard-assists.png) | ![Electric Team KOTH & Railgun Action](docs/screenshots/koth-zone-action.png) |

| Arena Deployment (4x HD Map Preview, Loadouts & Tactical Airdrops) | Mobile Landscape Pro (`844×390` — CTF & Custom SVG Touch Controls) |
| :---: | :---: |
| ![Arena Deployment Setup](docs/screenshots/arena-deployment.png) | ![Mobile Landscape Pro Touch Controls](docs/screenshots/mobile-landscape.png) |

---

## Highlights

- **100% Native Web Engine (Zero J2ME Emulator):** Reverse-engineered from the original 2008 bytecode and ported line-by-line into a shared isomorphic TypeScript engine (`src/shared/`) that runs identically in Single Player, Direct P2P, and on an authoritative Node.js WebSocket server — with true **full simulation & visual freeze on Single-Player pause**.
- **4 Complete Hand-Painted HD Arena Themes & Seamless Parallax Worlds:** Includes **4 distinct hand-painted HD environments** — `Industrial Steel Foundry`, `Acid Rust Refinery`, **`Glacial Ice Fortress` (Cryo-Outpost)**, and **`Emerald Jungle Temple` (Mayan Ruins)** — each with 100% naturally seamless zero-mirror parallax backgrounds, modular walls/slopes/bridges, environmental ambience (snow, aurora, waterfalls, fireflies, drifting leaves), and a 1-click toggle back to `CLASSIC (PIXEL)` anytime.
- **Custom Hand-Painted HD Comic FX & Fighter Animations:** Features custom-animated **Soldier & Mutant arms** for Frag Grenade charging/throwing and Victory waves, 4-frame animated **Zombie Claw Slashes**, 4-frame animated **Quad Damage Blue Electric Aura**, **X-Ray Electrocution Skeletons**, bold comic muzzle flashes, barrel smoke, 3D hexagonal Spawn Protection domes, Quake III Railgun spiral rings, physical weapon casings, visual weapon recoil kick, jump/skid/heavy-landing dust waves, CoD Hardpoint-style electric KOTH zones, animated golden `YOU` pointers, and **adaptive edge-to-edge framing** (`746×420` 16:9 on PC, `746×336` 20:9 on phones, `448×336` 4:3 on retro handhelds).
- **Tactical Arsenal Airdrop Plane (`OFF / NORMAL / FREQUENT`):** An animated overhead cargo aircraft periodically flies across the arena at resolution-safe altitude, parachuting **Arsenal Crates** stocked with ammo, medkits, grenades, and powerups — complete with radio announcer callouts, propeller flyby & landing SFX, and humanized bots that opportunistically contest drops.
- **Rebalanced Quad Damage + Quake III Drop-on-Death:** Reworked for intense fair play (`18s` duration, `55s` respawn, `2.5×` firearm damage) with an animated electric blue aura, 2-stage expiration blink warning, HUD countdown bar, and **Drop-on-Death** so eliminating a Quad carrier drops their remaining boost for rivals to steal!
- **Team Assists (`K / A / D` Scoreboard):** All team modes (`TDM`, `CTF`, `Team LMS`, `Team KOTH`) award **Assists (`A`)** to teammates who deal `>= 15` damage within 5 seconds of a kill, displayed alongside crisp **Soldier & Mutant cutout portraits** in the live Tab Scoreboard and Post-Match MVP Podium.
- **Configurable Comic Blood & Gore System (`BLOODY (MAX)` / `STANDARD` / `OFF`):** Custom hand-painted comic blood & gore sprite pack featuring weapon-specific directional blood sprays, crimson mist, properly scaled bouncing gibs & faction armor shards, health-based wounded bleeding, bloody footprints, spreading blood pools with cliff-edge drips, 2-second dimmed corpse layering behind live fighters, and smooth 1.5s pixel-dissolve fade-out.
- **Centered Pro 2D Arena Camera & Safe Drop-Through:** Smooth horizontal deadzone camera with zero turn-around whip (plus optional `CLASSIC (2008)` toggle), paired with **Safe Drop-Through (`S` / `▼`)** with automatic pit-protection so you can drop through thin platforms without accidentally falling into lethal voids.
- **Live Online Presence, Global Server Browser & Direct P2P (Up to 32 Players):** Features a live **`🟢 ONLINE`** player counter & **`● LIVE`** multiplayer badge on the Title Screen (100% privacy-friendly anonymous presence — zero raw IP storage), Counter-Strike-style **Global Server Browser** (`IR / EU / US / RU / AS` region badges + live RTT ping), **Direct Browser-to-Browser WebRTC P2P (`HOST P2P UDP`)** with zero server setup needed, Room Passwords (`🔒`), Host Moderation (Kick with 60s cooldown, Ban, Lock Room, Host Transfer, Auto-Balance), synchronized `3... 2... 1... FIGHT!` countdown, CS-style Weapon Kill Feed, **16 Comic Taunts + Quick Picker (`G` / `1–8`)**, Lobby & In-Game Chat, and Post-Match Map Voting.
- **90 Studio-Mastered Audio Tracks & Gapless Music:** Custom 3-bus Web Audio engine (`SFX` / `Music` / `Announcer`) with spatial stereo panning, Master Compressor, **Gapless Dual-Deck Crossfade** industrial metal loops, **14 dedicated Zombie Infection SFX** (claw swings, flesh bites, feeding chews, turn screams, spatial proximity chase growls), Airdrop cargo flyby/parachute/crate audio, Frag Grenade throw/bounce/blast SFX, and the **Xavier Arena Announcer** with automatic music ducking.
- **Smart Humanized Bot AI & Dynamic 32P Safe Spawn Grid:** Spatial tactics including safe drop-through platforming, jump-shots, mid-air double-jump rocket dodging, weapon-tier preference & range positioning, opportunistic Airdrop contesting, low-HP retreat, active ammo/powerup hunting, KOTH hill rushing, CTF flag-carrier sprinting, and a **Dynamic 3-Zone Expanded Safe Spawn Grid** guaranteeing **32/32 unique spawn coordinates** across all 15 arenas.
- **11 Game Modes, Weapon Loadouts & 15 Rebalanced Arenas:** All 5 original modes + **6 modern modes** (*Team LMS*, *Gun Game Arms Race*, *KOTH*, *Team KOTH*, *Juggernaut*, and *Zombie Infection Outbreak*), custom **Weapon Loadout Presets**, **Asymmetric Team Balance**, and **15 numbered arenas** rotating across all 4 HD themes.
- **Native PortMaster Retro Handheld Edition (60 FPS OpenGL ES GPU!):** Runs **100% natively on Anbernic RG35XX Plus, R36S, RGB30, TrimUI Smart Pro & muOS / PortMaster** via `pmjs_v1` (zero browser/Electron overhead!) with hardware-accelerated Mali-G31 OpenGL ES 3.2 sprite batching, 2× Lanczos HD & Classic Pixel modes, **3 Camera Zoom presets (`CLOSE 1:1 HD / BALANCED / WIDE`)**, full `SPEC` spectator/respawn HUD, all 90 studio SFX/music, and **real Wi-Fi Cross-Play Multiplayer** against PC & Mobile players!
- **PC, Mobile Landscape Pro & Universal Controller Support:** Full plug-and-play **Gamepad support** (Xbox, PlayStation, DirectInput, Android Bluetooth) with **100% zero-mouse menu navigation**, plus redesigned **Pro 8-Way Sliding Mobile Touch Controls** with seamless thumb-glide Up-Jump, mid-air dip-and-push Double-Jump without lifting your finger, taller Drop-Through pad, and an uncluttered 3-button Right Combat Cluster (`FIRE`, `WPN`, `FRAG`).

---

## Game Modes (11 Total)

| # | Mode | Type | Description |
| :-: | :--- | :---: | :--- |
| 1 | **Deathmatch** | FFA | Classic free-for-all. First to hit the frag limit wins. |
| 2 | **Team Deathmatch** | Team | Soldiers vs. Mutants squad warfare with top-right Blue/Red score HUD. |
| 3 | **Survival** | FFA | Stay alive — fewest deaths wins. |
| 4 | **Capture the Flag** | Team | Steal the enemy flag and return it to your base (9 CTF arenas). |
| 5 | **Last Man Standing** | FFA | One life per round. Be the last fighter standing. |
| 6 | **Team LMS** *(New)* | Team | Soldiers vs. Mutants elimination rounds — last squad standing scores! |
| 7 | **Gun Game** *(Arms Race)* | FFA | Classic Arms Race (`MG → Shotgun → Plasma → Rocket → Railgun → Golden Chainsaw`). Configurable `2–4` kills per firearm tier (default `3`), `1` final **Golden Chainsaw** kill to win, plus a glowing **Leader Bounty** crown/radar beacon (killing the Final-Tier leader drops them 1 step back to Railgun!). |
| 8 | **King of the Hill** *(New)* | FFA | Hold the rotating Capture Zone beacon to rack up Hill points. |
| 9 | **Team KOTH** *(New)* | Team | Squad warfare over the rotating glowing Hill Zone. |
| 10 | **Juggernaut** *(New)* | Boss | One golden Boss (`280 HP` + full Armor) vs. the entire arena. Slay the Boss to become the next Juggernaut! |
| 11 | **Infection** *(Biohazard)* | Outbreak | Suspenseful **10-second pre-outbreak countdown** where everyone spawns as a Soldier — then 1–2 random players mutate into high-jumping **Alpha Mutants** (`280 HP`, 4-frame Claw Slash FX & 14 dedicated Zombie SFX including proximity chase growls & feeding chews, Auto-Regen, dripping mixed red+green acid/blood). Mutant slashes inflict **Toxic Bleed** (cured by Medkits!), Shotgun/Rockets knock mutants back, **any Soldier death (combat, void fall, or self-blast) joins the Horde** (with live top-right Survivors vs. Infected counter), and the final human triggers **LAST SURVIVOR** (+100 Armor & full ammo)! |

### Mutators, Weapon Loadouts, Airdrops & Match Rules
- **Mutators:** `CLASSIC`, `INSTAGIB` (1-shot Railgun), `LOW GRAVITY`, `VAMPIRE` (+30 HP on kill).
- **Weapon Loadouts:** `ALL (ARENA)`, `CLASSIC (MG+SAW)`, `CHAINSAW ONLY`, `SHOTGUNS`, `ROCKETS`, `PLASMA`, `RAILGUNS`, `FULL ARSENAL`.
- **Tactical Airdrops:** `OFF`, `NORMAL` (default), or `FREQUENT` — animated cargo plane drops parachuted Arsenal Crates across the battlefield.
- **Physics:** `ENHANCED` (default — Double Jump, Safe Drop-Through, Chargeable Frag Grenades, Rocket Jump, crisp weapon-tuned projectile speeds with swept collision & closest-target-first hit priority, solid wall collision, and fair 16:9 balanced weapon ranges) or `CLASSIC` (pure 2008 J2ME feel — single jump, no drop-through, no frag grenades, and classic shot speeds).
- **Team Balance (`TEAMS S vs M`):** Defaults to equal 50/50 split and lets you customize asymmetric matchups (e.g. `2S vs 10M` co-op vs bots).
- **Tactical Chargeable Frag Grenades (`C` / Middle Click / `L2` / Touch `FRAG`):** Custom 4x HD comic pineapple Frag Grenades with dedicated hand-painted Soldier & Mutant throw/charge arm animations — **tap for a quick short toss or hold to charge throw power** (with live power gauge + parabolic arc preview dots!), parabolic wall/floor/slope bouncing physics, **Underhand Ledge Drop-Lob (`S + C`)**, ~2.15s fuse with blinking red LED & final-0.9s danger pulse ring, distance-falloff splash damage & concussive knockback (with 50% self-damage for tactical **Grenade Jumps**), dedicated Kill Feed frag icon, HUD counter, comic starburst/fireball/shrapnel/scorch/gore FX, **studio-mastered pin-pull/whoosh, metallic clink-bounce & concussive frag explosion SFX**, ammo/loot resupply (`2` start / `3` max), smart Bot tactical lobbing, and full SP / Dedicated Server / Direct P2P sync.
- **Fair Play, Death Loot Drops & Quad Drop-on-Death:** Eliminated fighters dynamically drop their **active weapon (+ ammo), ~50% of remaining Armor, and any active Quad Damage remaining time** in physical parabolic arcs that bounce onto platforms, glow with golden/cyan/electric beacons, and blink in the final 3s before despawning (fully synced in SP, Online & P2P). Includes Smart Safe Spawn, Movement-Aware Spawn Protection, configurable Respawn Cooldown (`3S / 5S / 8S / 10S / 15S`, default `10S`) with **1.8s Death-Cam Hold + Top-Ranked Leaderboard Spectate (`◀ PREV / NEXT ▶`) + Live Countdown Bar**, and automatic settings persistence across sessions.

---

## Arenas (15 Numbered & Rebalanced Maps)

All 15 arenas have been audited and rebalanced so every map features verified flat-deck item placement, complete weapon diversity (`Shotgun`, `Rocket`, `Plasma`, `Railgun`), `Quad Damage`, `Medkits`, `Armor`, and matching `Ammo`:

- **11 Classic Remastered Arenas:** `1. Toxic Foundry`, `2. Slag Reactor`, `3. Sky Bridges`, `4. Acid Works`, `5. Iron Citadel`, `6. Ashen Ruins`, `7. Rust Canyon`, `8. Power Core`, `9. Wasteland Tower`, `10. Chemical Deck`, `11. Omega Arena`
- **4 Custom Reborn Arenas (Symmetrical CTF & 32P Ready):**
  - `12. SKY CITADEL [NEW]` — 5-tier vertical spire crowned with Quad Damage.
  - `13. TWIN FORTRESS [NEW]` — Twin symmetrical fortresses with central war bridge and subterranean flank.
  - `14. THE GAUNTLET [NEW]` — Fast symmetrical duel & Instagib arena over an acid pit.
  - `15. TITAN COLOSSEUM [32P]` — Massive 144-tile 4-tier colosseum built for 24–32 player chaos.

---

## Controls

### PC (Keyboard & Mouse)
| Action | Key / Input |
| :--- | :--- |
| **Move Left / Right** | `A` / `D` or `◀` / `▶` |
| **Jump / Double Jump** | `W` / `▲` / `Right Click` |
| **Safe Drop-Through / Look Down** | `S` / `▼` |
| **Fire Weapon** | `Space` / `J` / `Left Click` |
| **Throw Frag Grenade** | `C` / `Middle Click` (Tap = short, Hold = charge power bar; `S + C` = drop-lob; swap weapon to cancel) |
| **Switch Weapon** | `E` / `Wheel Down` (Next) • `Q` / `Wheel Up` (Prev) • `1`–`6` (Direct) |
| **In-Game Chat (MP)** | `T` (All Chat) / `Y` (Team Chat) — auto-hides after ~7s |
| **Quick Taunt / Taunt Picker** | `F` (Instant Random from 16 Lines) / `G` or `V` (Open `1`–`8` Picker) |
| **Scoreboard** | Hold `Tab` |
| **Spectate Prev / Next** | `A` / `D` or `Left` / `Right Click` or on-screen `◀ PREV / NEXT ▶` |
| **Pause Menu** | `Esc` / `P` (also pauses cleanly on Fullscreen exit) |

### Gamepad / Controller & Retro Handhelds (RG35XX Plus / R36S / Xbox / PS)
| Action | Gamepad Input |
| :--- | :--- |
| **Move / Menu Navigate** | `D-Pad` or `Left Stick` |
| **Jump / Confirm Menu** | `A` / `Cross` |
| **Fire Weapon** | `X` / `Square` / `R2` / `RT` |
| **Switch Weapon / Spectate** | `Y` / `Triangle` / `L1` / `R1` (`LB` / `RB`) |
| **Drop-Through / Look Down** | `D-Pad Down` / `Left Stick Down` |
| **Throw Frag Grenade** | `L2` / `LT` |
| **Scoreboard** | Hold `Select` / `Back` / `View` |
| **Pause / Menu Back** | `Start` / `B` / `Circle` |

### Mobile & Tablet (Pro 8-Way Slide Controls — Landscape Recommended)
- **Unified 8-Way Sliding D-Pad (Bottom-Left):** Features `▲ JUMP` directly above the `◀ | ▶` rocker and a taller `▼` Drop-Through pad below — slide diagonally Up-Left / Up-Right to run & jump seamlessly, dip slightly and push back up **without lifting your thumb** for instant mid-air Double-Jumps, or slide down to drop through platforms!
- **Clean 3-Button Combat Cluster (Bottom-Right):** Large primary `FIRE` crosshair trigger, adjacent `WPN` swap button right beside `FIRE` for instant close-quarters weapon switching, and dedicated `FRAG` grenade throw button perched cleanly above `FIRE`.
- **Customizable Touch Controls & Top Bar:** Adjustable **`TOUCH SIZE` (`75%–150%`)** slider in `SYSTEM OPTIONS` for phones & tablets, `✕` close button & backdrop tap-to-close on Scoreboard, Pause, Taunt, Chat (MP), and 1-tap Fullscreen Landscape lock (auto-hides touch overlay whenever a controller is connected).

---

## Quick Start

### Option 1 — Play Instantly Online or Download PC/Server Release
- **Play Now in Browser (Zero Install):** Visit **[https://total-tournament.pages.dev](https://total-tournament.pages.dev)** (Single Player + Direct P2P + Global Servers).
- **PC / Self-Hosted LAN & Online Server:**
  1. Download **`Total-Tournament-Reborn-v3.2.0.zip`** from the [Releases](https://github.com/erfan2255/total-tournament-reborn/releases) page and extract it.
  2. Make sure [Node.js 18+](https://nodejs.org/) is installed.
  3. **Windows:** Double-click **`PLAY-WINDOWS.bat`** (automatically installs dependencies on first run, starts the server, and opens `http://localhost:3000`).
  4. **macOS / Linux:** Run `./play.sh`.

### Option 2 — Retro Handhelds (PortMaster — RG35XX Plus / R36S / muOS)
1. In **PortMaster → Options → Runtime Manager**, install **`pmjs_v1`** (one-time setup).
2. Download **`Total-Tournament-Reborn-v3.2.0-PortMaster.zip`** (~6.4 MB) from [Releases](https://github.com/erfan2255/total-tournament-reborn/releases) and extract it:
   - Copy **`Total Tournament Reborn.sh`** to your SD card's **`ROMS/Ports/`** (or `ports/`) folder.
   - Copy the **`totaltournament/`** folder to your SD card's **`ports/`** folder.
3. *(Tip on muOS)*: Press **`SELECT`** on the game in Ports and set CPU Governor to **`Performance`** for locked 60 FPS HD combat!
4. **Handheld Controls (Swappable in Options):** `D-Pad` Move/Jump/Drop • `A / R2` Fire • `B / R1 / L1` Switch Weapon • `Y / L2` Frag Grenade • `X / Up` Jump • `SELECT` Scoreboard • `START` Pause • `SELECT + START` Exit.

### Option 3 — Clone & Run from Source
```bash
git clone https://github.com/erfan2255/total-tournament-reborn.git
cd total-tournament-reborn
npm install
npm run build
npm start
```
Open **`http://localhost:3000`** in your browser!

### Hosting a LAN, Direct P2P, or Dedicated Multiplayer Server
- **LAN Multiplayer (Same Wi-Fi):** When you start the server (`PLAY-WINDOWS.bat`, `./play.sh`, or `npm start`), it prints your local LAN URL (e.g. `http://192.168.1.50:3000`). Anyone on the same Wi-Fi (PC, phone, or retro handheld) can open that URL, enter your 4-character Room Code, and play with near-zero ping!
- **Direct P2P (Zero Server Needed):** Click **HOST P2P (UDP)** inside Multiplayer to host directly from your browser via WebRTC DataChannels and share your 4-character P2P code (`/?p2p=CODE`) with friends.
- **Dedicated Community Server (Optional):** Run `npm run build && npm start` on any Node.js 18+ host (default `PORT=3000`). Set `PUBLIC_URL`, `SERVER_NAME`, and `SERVER_REGION` (`EU`, `US`, `IR`, `RU`, `AS`) to automatically list your dedicated server in the in-game **GLOBAL SERVERS** browser!

---

## Multiplayer & Anti-Cheat

- **Teeworlds-Grade 0ms Prediction & Lag-Compensated Netcode:** Full deterministic client-side movement & jump prediction (`prediction.ts`) with exact per-tick physics state sync (`jumpDelay`, `airJumpsLeft`, `dropThroughTileY`, `maxSpeed`), per-tick FIFO `inputQueue` with exact `processedSeq` acks, `TCP_NODELAY` WebSocket transport, inter-tick pulse latching (so fast jump/fire taps never drop), and a 6-snapshot adaptive jitter buffer for ultra-smooth LAN & Online combat even over Wi-Fi or high-ping connections.
- **Server-Authoritative Simulation & Hard FPS Cap (`60 / 30 / 13 FPS`):** Clients only transmit button inputs while the server runs a locked fixed simulation tickrate (`75ms`) — and the client enforces a hard render cap (`SMOOTH 60 FPS` / `BALANCED 30 FPS` / `CLASSIC 13 FPS`). Even if players mix 13/30/60 FPS or 144Hz+ monitors in the same lobby, movement speed, jump arcs, fire rates, and hitboxes remain 100% identical and cheat-proof.
- **Hardened Networking:** WebSocket `maxPayload` cap (`8 KB`), per-client anti-flood & chat/taunt rate limiting, strict server-side match config sanitization, and `allWeaponsCheat` / SP round-skip forcefully locked off in multiplayer.

---

## Tech Stack

- **Language:** TypeScript 5.7 (shared isomorphic client/server engine)
- **Frontend:** HTML5 Canvas 2D (4 hand-painted HD themes, native 4x HD remaster, true 60 FPS interpolation), offline bundled WOFF2 arcade fonts, Vite 6, 3-Bus Web Audio API engine (90 mastered studio SFX, spatial stereo panning, Xavier Arena Announcer with automatic music ducking, Master Compressor, and Gapless Crossfade industrial metal soundtracks)
- **Backend:** Node.js HTTP + `ws` WebSocket server (`tsx`, `TCP_NODELAY`) & WebRTC P2P DataChannels
- **Graphics:** Hand-painted 4x HD remaster artwork alongside authentic toggleable Classic 2008 pixel art

---

## ☕ Support the Project

Total Tournament Reborn is **100% free and open-source** — built with love as a solo passion project (HD remaster artwork, 60 FPS engine, netcode, smart bots, and native retro handheld port). If it brought back great 2008 memories and you'd like to buy me a coffee, even **$2–$3** means a lot and helps keep future updates coming! 💛

| Network / Coin | Wallet Address |
| :--- | :--- |
| **USDT (TRC20 / Tron)** | `TG9PsjzacXMPZ9mCZ3Lcoh95YAGm7NQbN7` |
| **TON / USDT (TON Network)** | `UQBDba-ePXPAZgVF6t43fMalSalwTv3PN21x8infHezNqL8D` |
| **Litecoin (LTC)** | `ltc1q6k99qrctc4htfctjmfwe4yxu4zpmwumfknu8qt` |

*(No pressure at all — starring the repo ⭐, sharing the game with friends, or joining our [Discord](https://discord.gg/c2fc4bZc3K) & [Telegram](https://t.me/totaltournament) helps just as much!)*

---

## License, Credits & Disclaimer

- **Source Code License ([`LICENSE`](LICENSE)):** All original source code in this repository (`src/`, `master-server/`, `scripts/`, UI, netcode, AI, audio engine, and custom modes) is licensed under the **GNU General Public License v3.0 (GPL-3.0)** — Copyright © 2026 **[@erfan2255](https://github.com/erfan2255)**. Anyone who modifies or redistributes the code must keep it open-source under GPL-3.0 and preserve attribution.
- **Original Game Attribution & Non-Commercial Disclaimer:** This project is a **non-commercial fan-made remaster and preservation tribute** to the classic 2008 J2ME game *Total Tournament*, originally created by **NET Lizard**. All original 2008 game concepts, level data (`public/assets/data/`), and classic pixel art (`public/assets/img/`) remain the property of their original creator (**NET Lizard**) and are not covered by the GPL-3.0 code license. No copyright infringement is intended.
