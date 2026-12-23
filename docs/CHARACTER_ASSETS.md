# Character Assets Guide

## Source and runtime
The project-supplied reference sheets provide directional heads, color references and costume details. The game draws new limbs and clothing from the puppet geometry. See [the animation guide](ANIMATION_GUIDE.md) and [art handoff](MISSING_ANIMATION_ASSETS.md).

## Automated Processing Pipeline
Run the asset processor whenever `vendor/agrou-male-v3/assets/reference/character_turnaround.png` is updated:

```bash
npm run process-assets
```

`scripts/process-characters.mjs` uses `sharp` to perform:
1. **Automatic bounding-box detection** across both character rows (male & female, 4 canonical views each).
2. **Edge flood-fill background removal** targeting the warm cream background (`RGB [253, 243, 230]`) with an anti-aliased edge defringe pass. Interior cream/white details (sneakers, sweater collar, hoodie drawstrings, eye highlights) are 100% preserved.
3. **Normalization & Ground Anchor Alignment** onto `256x256` transparent PNG canvases with consistent visual height (`216px`) and feet-center ground anchor at `(128, 242)`.
4. **8-Direction View Export** (`public/assets/characters/{male,female}/views/`):
   - `south.png`, `south-east.png`, `south-west.png`
   - `east.png`, `west.png`
   - `north-east.png`, `north-west.png`
   - `north.png`
5. **Articulated Rig Layer Export** (`public/assets/characters/{male,female}/rig/`):
   - Per canonical view (`front`, `side`, `back_side`, `back`): `head`, `hair_back`, `torso`, `arm_l`, `arm_r`, `leg_l`, `leg_r`.
6. **Modular Body-Part Catalog** (`public/assets/characters/{male,female}/parts/`):
   - `head.png`, `hair.png`, `face.png`, `eyes.png`, `mouth.png`, `torso.png`, `clothing.png`, `upper_arm.png`, `forearm.png`, `hand.png`, `upper_leg.png`, `lower_leg.png`, `shoe.png`, `accessories.png`.

## Export limits
The rig and parts folders are legacy references. Arm layers may be blank and their artwork baked into the torso. The runtime does not use these as complete cutouts. South shares three-quarter artwork with southeast. Only male and female have profile and rear source views.
