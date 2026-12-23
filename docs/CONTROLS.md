# Controls & Startup Guide

## Quick Start

```bash
npm install
npm run process-assets   # Optional: regenerates processed character PNGs from the V3 reference and assets_src/characters
npm run dev              # Starts Vite dev server at http://localhost:5173
```

### Build & Test

```bash
npm test                 # Runs automated Vitest suite
npm run build            # TypeScript check + production Vite build
npm run test:browser     # Checks body animations in Chrome/Chromium
```

## Keyboard Controls

Use **Werewolf Campfire · VFX Off** in the main panel to preview discussion, voting, night, dawn and wolf actions. **Next speaker** changes the speaker and listener attention. The Lab exposes the live skeleton, slow motion, pause and frame stepping. See [the body animation review](animation-review/index.html) for before/after poses and a game recording.

| Key | Action |
| --- | --- |
| `W A S D` / `Arrow Keys` | Move in 8 directions (normalized diagonal speed) |
| `Shift` (hold) | Run |
| `Space` | Jump |
| `E` | Sit in nearest available seat / Stand up |
| `T` | Toggle speaking indicator & talk animation |
| `1` | Wave |
| `2` | Laugh |
| `3` | Dance |
| `4` | Clap |
| `5` | Celebrate |
| `6` | Angry |
| `7` | Cry |
| `8` | Shocked |
| `9` | Sleep |
| `0` | Thinking |
| `V` (hold) | Push to talk in online rooms; see [voice chat](voice/README.md) |

## Playground Features
- **Character Selector**: Switch between the official default Male and Female characters.
- **Animation Selector**: Preview any of the 25 locomotion, interaction, and emotion animations.
- **VFX Selector**: Trigger any of the 18 visual effects on demand.
- **12-Bot Stress Test Mode**: Spawns 12 independently animated **simulated local bots** (`[SIM]`) that roam, claim seats exclusively, play cards, chat, jump, and emote. These are local simulated characters, not connected network players.
- **Multiplayer State Snapshot**: Displays the live JSON state structure (`playerId`, `characterType`, `x`, `y`, `direction`, `animation`, `isSitting`, `seatId`, `isSpeaking`, `emote`) synced via `INetworkAdapter` (`LocalLoopbackNetworkAdapter` in playground mode). Real WebSocket multiplayer and WebRTC microphone audio are architecturally prepared via interfaces in `src/multiplayer/NetworkAdapter.ts` but not connected to a live server.
