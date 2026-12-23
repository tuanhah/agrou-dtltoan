# Animation artwork handoff

## Outstanding work

| Art | Needed for acceptance |
| --- | --- |
| Male blue hoodie | True straight-on head and neutral front expression, matched front and three-quarter eyes, lids and mouth, left-facing asymmetry checks, heel-strike and toe-off sneaker drawings, folded sleeves and foreshortened seated legs |
| Female | Matched blink and speech sets for all visible face angles, front head, isolated rear hair and collar, occlusion masks for arms moving behind hair |
| Blaze, Streamer, Nerdy, Frost, Yuna, Wony, Nova, CR7, M10, Neymar | Turnarounds including true front, three-quarter front, profile, three-quarter rear and rear, complete arms and legs, outfit and footwear sets, facial expression sets. Preserve lettering and headset orientation on left-facing views. |
| Long costumes | Separate cape, coat tails, hair and skirt front and rear layers with overlap underneath, seated fold variants and knee occlusion masks |
| Werewolf and White Wolf | Full-form model sheets and intermediate transformation breakdowns for distinct head, shoulders, paws, muzzle, tail and silhouette, if a full creature swap is required. Current forms retain the hoodie and player identity. |

Do not approve the old two-frame blink and four-frame gait/sit strips as complete motion libraries. The legacy rig export contains transparent arms and baked sleeves. A torso with hands still painted into it fails intake.

## File and alignment contract

Deliver a layered editable source per identity and canonical direction under assets_src/puppets/<id>/<direction>/. Include a neutral composite, drawing order, color swatches, landmarks.json and separate full-canvas PNG layers. Use sRGB straight alpha, transparent exterior, no matte, lights, floor, chair, shadow or effects. Author at 512 by 512 with a 2x scale and export a 256 by 256 reference. Preserve native 216 px standing height, feet midpoint (128,242), top hair around y=26 and outer ink around 1.5 px at reference resolution. Keep all outlines inside the canvas. Pad exceptional equipment symmetrically with a documented replacement origin.

Use the source character pack and normalized directional PNGs as identity references. Keep neck, head, hair, eyelids, mouth, hood, drawstrings, pocket, torso, pelvis, upper sleeves, forearms, cuffs, hands, thighs, shins and shoes separate. Paint the obscured halves of joints and the torso under each sleeve. Include at least 8 reference pixels of overlap at bends. Provide relaxed, open, point, fist, grip, bow draw, bottle and flute hands in both orientations. Preserve finger occlusion in front of shafts. Export eyes open, half, closed, narrowed and surprised, plus closed, small-open, wide-open and rounded speech shapes.

Record canvas width, height, scale, origin, direction, layer names, pivot coordinates, socket coordinates, numeric draw order, occlusion group and mirror permission per layer. At reference size the hoodie landmarks are pelvis (128,169), chest (128,121), neck (128,103), shoulders (106,116) and (150,116), ankles (108,232) and (148,232). Supply individually approved landmarks for profile and rear views. Register approved replacements in PuppetArt and PreloadScene. The old strip processor is not a layered puppet importer.

## Motion sign-off

For a cel replacement deliver 8 distinct idle beats plus blink, 12 walk poses, 12 run poses with flight, 10 sit and 10 separate stand-up poses, 10 hand-raise and return poses, and 12 to 24 poses for multi-stage actions. Include exposure times, support foot, planted interval, grip socket and release events in the clip manifest. For a rig deliver equivalent keys and breakdowns, angular limits, draw-order changes and unhidden joints. Review at 1x, 0.25x and frame by frame in all directions with VFX disabled. Reject disconnected outlines, contaminated alpha, duplicate hands, face collisions, clothing tears, unintended foot drift or a gap at the loop seam. Compare against the source lineup at game size and 2x before signing off.

## Default Female Animation V1 — Documented Prototype Asset Limitations

The integrated `AGROU Default Female Animation V1` pack (`vendor/agrou-female-v1`, copied to `public/assets/characters/female_v1`) provides 78 pre-cut 384×384 full-body transparent PNGs (48 source + 30 deterministic west mirrors) with canonical anchor `(192, 352)`, matching `Default Male Animation V3` clip IDs, frame IDs, and timings. As a V1 visual prototype, the following sprites are NOT supplied and have NOT been fabricated or bitmap-rotated:

| Missing Asset | Scope | Current Runtime Behavior |
| --- | --- | --- |
| Directional campfire chair views (`chair_north`, `chair_south`, `chair_north_east`, `chair_north_west`) | Female V1 (`default-female`) | Uses supplied 3/4 `chair_east` / `chair_west` poses without rotating bitmaps |
| North & south poses for `floor`, `standFromChair`, `standFromFloor`, `jump` | Both Male V3 & Female V1 | Resolves to east/west 3/4 poses matching `directionPolicy` |
| North & south poses for emotes (`heart`, `like`, `dislike`, `think`, `point`, `vote`, `surprised`) | Both Male V3 & Female V1 | Selects left/right target-facing 3/4 pose (`east`/`west`) |
| Native west-illustrated asymmetry frames (non-mirrored) | Both Male V3 & Female V1 | West frames are supplied deterministic horizontal mirrors of east |
| Intermediate in-between emote frames & facial blink/speech frames | Both Male V3 & Female V1 | Emotes play the supplied 2–4 manifest key poses cleanly without looping |
| Seated sleep / night rest & seated discussion variants | Both Male V3 & Female V1 | Seated characters hold `chair` pose on stools rather than splitting limbs |
