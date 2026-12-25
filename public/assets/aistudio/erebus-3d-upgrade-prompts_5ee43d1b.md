# Erebus Expanse: 3D upgrade prompts

Save a copy of the current project first. Attach `3d-planet.html` with Prompt A. Send one prompt, test it, then send the next.

---

## Prompt A: 3D galaxy map

```text
Upgrade the sector map to 3D using Three.js (install from npm). Keep all game rules, economy, AI, saves and the React HUD working.

The attached 3d-planet.html is a visual reference. REUSE its renderer setup (ACES tone mapping, bloom), sun shader and glow, star field, asteroid belts, planet halos and rings, damped orbit camera, and raycaster click selection. DO NOT bring over its lore, Gautalus names, dossier text or impact simulation. Do not hotlink textures or scripts from other sites: generate planet surfaces procedurally with seeded noise (color and bump maps, clouds, atmosphere rim).

DESIGN: a tilted tactical view of the Erebus Expanse.
- Each of the 12 sectors is its own world or landmark with a unique look: Aurelia Citadel (fortified world with orbital ring), the Vantex home (industrial world with shipyard ring), Erebus Core (black hole with accretion disk), Obsidian Maw (dark broken planet), Helios Drift (star), Kestrel Belt (asteroids), others gas giants, ice and desert worlds.
- Sectors sit at slightly different heights but keep the same connections.
- Hyperlanes are glowing curves with moving pulses on routes you can use.
- Ownership shows as a colored ring: Thanaric red-gold, Vantex cyan, neutral grey.
- Fleets are small 3D ship clusters that visibly travel along lanes.
- Built structures appear in orbit.
- Unexplored sectors are dim silhouettes in fog.
- Clicking a sector flies the camera to it and opens the existing side panel. Add a "Reset view" button and limit camera angles so the player never gets lost.
- Labels stay readable and never overlap the planets.
```

## Prompt B: 3D ship models

```text
Replace the flat ship art with 3D Three.js models, built in code. The current ships reuse one hull with different decals, small craft look like plain arrows, and frigate stripes stick out past the hull. Fix all of that.

- Make a modular kit: beveled extruded hulls, armor slabs, bridge towers, rotating turrets, hangar bays, engine nozzles, antennas, lit windows. Use metal PBR materials with a generated panel texture.
- Every unit gets a different silhouette that shows its role: carriers have long open flight decks, the Imperator is built around its supercannon, the Aegis carries shield emitter rings, the Hound has disruptor prongs, bombers have visible payloads.
- Thanaric: heavy wedges and blades, gunmetal, dark red, gold, orange engines. Vantex: segmented, modular, white and graphite, cyan lights.
- Use instancing for fighters, and merged geometry and level of detail for larger ships.
- The Ship Gallery shows a large rotatable model of the selected unit.

First do ONLY Mars, Imperator, Alpha Carrier, Wasp, Piercer and Lynx, and wait for my approval.
```

## Prompt C: 3D battles

```text
Move battles into Three.js. Movement and combat logic stay on a flat plane; visuals are fully 3D. Keep existing orders, damage rules and controls.
- Camera: angled by default, with rotate, zoom, pan, a top-down toggle and "focus selected". Right-drag rotates; right-click still orders.
- Ships bank and turn with weight. Fighters weave slightly above and below the plane.
- Selection circles, health bars and order lines stay clear at every zoom. Show distant ships as faction icons.
- Turrets aim and fire from real muzzle points. 3D projectiles, shield ripples, hull fires, debris and staged capital ship explosions.
- The battlefield backdrop matches the sector being fought over (its planet, star or asteroids).
- Target 60 FPS with 300 units and add a graphics quality setting.
```
