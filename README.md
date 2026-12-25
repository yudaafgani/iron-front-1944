# Iron Front 1944 — 2D WW2 Grand Tactical Strategy

A complex, browser-based 2D World War II hexagonal grand tactical strategy game built with **TypeScript**, **Vite**, and **HTML5 Canvas**.

## Core Features
- **Hexagonal Grid & Zone of Control (ZOC)**: Odd-r axial hex grid with terrain-specific movement costs (`foot`, `wheeled`, `tracked`), elevation, concealment, and ZOC movement lock.
- **Logistics & Supply Lines**: BFS supply network radiating from controlled Supply Hubs and mobile Supply Trucks (`GMC CCKW` / `Opel Blitz`). Units cut off from supply suffer morale/HP attrition and combat penalties.
- **Fog of War (FoW)**: Dynamic line-of-sight with hill elevation bonuses, forest/urban concealment, Recon unit bonuses, and Air Recon reveals.
- **Combined Arms Tactical Combat**:
  - Soft Attack vs. Hard Attack and Armor vs. Penetration calculations
  - Combined Arms (+15% per distinct friendly unit type adjacent to target)
  - Flanking & Encirclement bonuses
  - Indirect Artillery fire (suppresses morale, blocks counter-fire)
  - Entrenchment (`Dig In`), Veterancy XP (`★`–`★★★`), Retreat & Overrun mechanics
- **Command Doctrines**: Off-Map Artillery Barrage, Air Recon Sortie, Tactical Dive Bomber (mitigated by Anti-Air), Air-Drop Resupply, and Forced March.
- **10 Distinct WW2 Unit Types**: Rifle Infantry, Combat Engineers (build pontoon bridges over rivers), Airborne/Paratroopers, Recon, Medium Tank, Heavy Tank, Field Artillery, Anti-Tank Gun, Anti-Air, and Supply Truck.
- **3 Historical Scenarios**:
  1. *Operation Overlord: Caen Breakout* (Normandy, June 1944)
  2. *Operation Citadel: Kursk Salient* (Eastern Front, July 1943)
  3. *Second Battle of El Alamein* (North Africa, October 1942)
- **Tactical AI Opponent**: Evaluates combat forecasts, uses doctrines, suppresses with artillery, captures Victory Points, repositions supply trucks, and recruits reinforcements.
- **Dynamic Weather**: Clear, Rain (slows wheeled/armor), Fog (reduces sight), Frost (freezes mud).

## Controls
- **Left Click**: Select unit / Move to highlighted cyan hex / Attack highlighted red hex
- **Drag / WASD / Arrow Keys**: Pan camera
- **Mouse Wheel / `+` `-`**: Zoom in/out
- **Hover Enemy**: Live Combat Forecast tooltip
- **`S`**: Toggle Supply Network Overlay
- **`F`**: Toggle Fog of War
- **`Esc`**: Cancel doctrine targeting / Deselect

## Development & Build
```bash
npm install
npm run dev      # Start local dev server
npm run build    # Type-check and build production bundle
```

## Architecture
- `src/types/game.ts` — Core interfaces (`GameState`, `Unit`, `HexTile`, `CombatPreview`)
- `src/data/` — Terrain rules, WW2 unit templates, doctrines, and 3 historical scenarios
- `src/engine/hexMath.ts` — Hex geometry, pixel conversion, Dijkstra pathfinding with ZOC
- `src/engine/supplyAndFog.ts` — Fog of War & BFS supply network
- `src/engine/combat.ts` — Combat forecast & resolution engine
- `src/engine/ai.ts` — Tactical AI controller
- `src/engine/gameEngine.ts` — Turn loop, economy, doctrines, save/load
- `src/renderer/canvasRenderer.ts` — HTML5 Canvas 2D renderer + minimap + particle effects
- `src/main.ts` — HUD bindings & input controller

## Continuation Roadmap (Future Enhancements)
- [ ] Playable Axis campaign mode & faction switcher
- [ ] Multi-mission linked campaign with persistent core army & veterancy carry-over
- [ ] Naval bombardment & amphibious landing reinforcements
- [ ] Scenario / Map Editor with JSON export
- [ ] Hotseat / WebSocket multiplayer
