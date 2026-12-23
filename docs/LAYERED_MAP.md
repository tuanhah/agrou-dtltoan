# Agrou layered village

Run `npm run dev` and open **Maps** in the game toolbar. The inspector is available in development builds. The standalone [map review](./map-review/index.html) uses the same Phaser renderer and has a separate camera.

- In the inspector, toggle terrain, water, shadows, objects, stools, fire, lighting, weather and foreground independently. **Animate** pauses environmental motion. **Time lighting** bypasses the time-of-day grading. Esc closes the inspector without changing the selected settings.
- **Collisions** draws the walkable boundary and object footprints in red. The controller adds clearance for the character’s feet. **12 Seats** marks cushion contact, feet and stand-up positions in green.
- **Seat all 12 players** keeps the local skin. **Return to free movement** removes the seat preview. Move with WASD or the arrows and press E to sit or stand. E uses the floor pose if no vacant stool is in reach.
- Approach the bridge on the southeast path. The deck sits below the player and a separate cutout of the near railing covers the feet. The judgment preview walks the selected actor to the west stairs and restores the camera and actor when finished.

## Artwork and coordinates

The original layered archive and its integration documents were unavailable. The project uses the supplied artwork listed in [the source directory](../assets_src/README.md) and a measured [layout](../src/world/map-layout.json). All generated runtime assets are in `public/assets/maps/layered`. To repeat extraction from the original PNGs, run `node scripts/prepare-layered-map.mjs` at the project root.

| Source image | Use |
| --- | --- |
| `village-objects.png` | Transparent structures, furniture, waterfall, logs and firepit |
| `campfire-frames.png` | Eight fire frames registered to a shared baseline |
| `village-terrain.png` | Empty daylight terrain |
| `village_night.png`, `village-dawn.png` | Night and dawn sky, river, banks and lighting references |
| `tavern-lobby.png` | Tavern interior and doorway occlusion |

The preparation script masks painted objects on the night and dawn plates and blends in color-adjusted empty terrain under those areas. The static terrain contains the painted river. Moving highlights, ripples, waterfall and spray render above it. The lobby has a separate foreground doorway and twelve additional stools on the open floor.

The layout uses the 1672 × 941 reference coordinate space. The loader scales coordinates into the existing 1280 × 720 game world. Object x and y identify the bottom centre of the image, ground controls depth, and footprint gives the collision ellipse radii. Village stool rows contain top x, top y, width, height, exit x and exit y. Stool order starts at twelve o’clock and proceeds clockwise. The V3 chair frames have a hip-to-foot offset of 23 world units. Sitting uses the 8-direction drawings in `public/assets/characters/seated_v2` (see `SeatedSpritesV2.ts`): each seat faces the fire, computed from its own coordinates, while locomotion uses the four cardinal directions.

## Verification

Run `npm test`, `npm run test:browser` and `npm run build`. The browser suite uses port 5193 by default. If that port is occupied, set `PLAYWRIGHT_PORT` to a free port so that the browser suite runs against Vite development modules. The browser suite uses the project's loopback adapter. It does not exercise a deployed multiplayer server.
