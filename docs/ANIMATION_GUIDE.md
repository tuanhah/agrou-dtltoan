# Character motion and visual review

Open [Motion study](http://localhost:4173/docs/animation-review/) with the Vite server running. It compares the previous mesh renderer with the game puppet in Phaser. Both receive the same requested clip, direction and time step. The old character has its own idle and blink timing. The right panel shows the production renderer at double drawing resolution. The checkerboard sits behind a transparent canvas. In game uses a capture of the playground floor.

## Why the previous rig broke

The reference views contain complete, flattened characters. The exported arm layers are transparent. The hoodie sleeve, torso, hair and relaxed hand share one image. Splitting this image into a grid, weighting triangles by coordinates and moving the arm away exposed missing pixels at the armpit. Wrist replacement faded part of the existing image while adding a second hand. Dissolving between two meshes also doubled the silhouette during a turn. Finite coordinates and correct bone lengths did not catch these visual failures. See [the archived wave](animation-review/mesh-wave.png).

The old male-only animation sheets contain two idle frames and four frames for each walk or sit sequence. They are useful pose references. They lack run, gestures, role actions and most directional breakdowns. The game uses a purpose-built illustrated puppet. It does not bind the flat body PNG to the skeleton.

## Runtime

| Module | Responsibility |
| --- | --- |
| CharacterStateMachine and Character | Timed actions, seat ownership, motion input, pause, frame advance and world-space attachment queries |
| CharacterController | Acceleration, collision resolution and projected movement |
| PuppetMotion | Body timing, projected joint chains, foot constraints, gaze, limb ordering inputs and pose transitions |
| PuppetArt | Original rigid directional heads, closed eyelids, replacement mouth drawings, illustrated torso, continuous sleeves and trousers, cuffs, hands, shoes and wardrobe details |
| PuppetBody | Transparent 256 by 256 actor surface, origin at 128,242, one upload per rendered frame |
| RoleActing and RoleArt | Per-role posture and reach timing, held equipment, string draw, wolf features and claws |
| WerewolfAnimationDirector and RoleAbilityVFXEngine | Campfire phases, targets, authoritative event stages, physical projectile release and optional effects |
| CharacterAnimator and ArticulatedMotion | Event markers, compatibility poses for older catalog gestures and input to the archived comparison |

The gameplay joint source is Character.getRenderedBody().renderedSkeleton. The left and right arm names refer to the canonical drawing before mirroring. Use Character.getWorldJointPosition for external attachments. SkinnedCharacter, SkeletonSkin, SkinProfiles and PreviousCharacter are kept for the historical comparison and its tests. The gameplay character does not instantiate a mesh.

## Timing and controls

The visual clock is in seconds. Travel is measured after collision resolution. Walk and run strides span 96 and 138 local pixels. The horizontal speeds are 86 and 172 world pixels per second at the default 0.56 scale. Vertical screen travel uses a 0.46 projection factor. A stance foot stays in world coordinates. During recovery one foot steps in before the second. Stationary walk and run previews advance in place. Running has shorter stance and an unsupported interval.

The sit and stand curves have independent anticipation, weight transfer and recovery keys. Projected knees bend forward in profile and recede into depth in front. The raising gesture keys shoulder and forearm angles separately. Arm transitions interpolate segment angles and projected lengths. Turns step through available direction cells without alpha blending two complete bodies. Gaze, blinking and speech are independent of the arm gesture.

The main game offers six campfire actors under Werewolf Campfire. Next speaker changes the focus. The role event engine runs with VFX off. Held objects, thrown bottles and arrows belong to the action. Decorative trails, glow, impact art, banners and camera pulses are optional. Role projectiles are aimed at an offstage target in Motion study.

In the review choose a second action to interrupt the first at 68 percent of its review interval. The cut frame is shown below the scrubber. Use Play, Pause, Back, Step, the speed menu and Loop. Space and the arrow keys work when a form control does not have focus. Joints overlays the visible rig. The optional frame query pauses on a sample, for example [hand raise at frame 46](http://localhost:4173/docs/animation-review/?clip=raise_one_hand&frame=46) or [stance change](http://localhost:4173/docs/animation-review/?clip=sitting_down&dir=east&next=standing_up).

## Reproduce and review

```sh
npm.cmd run dev -- --host 0.0.0.0 --port 4173
npm.cmd test
npm.cmd run test:browser
node scripts/proof-poses.mjs
node scripts/record-animation-review.mjs
npm.cmd run build
```

Use a second terminal after starting Vite. On non-Windows machines use npm and set PLAYWRIGHT_CHROMIUM_EXECUTABLE for the recording and proof scripts. The browser suite reuses the server. Build includes the interactive review at /docs/animation-review/.

The [core frame check](animation-review/core-qa.json) reads the actual drawing surface every tick of the five priority clips at 60 Hz in all eight directions. It samples limb centerlines for alpha gaps and tests borders, foot height, hand clearance and end posture. The [catalog check](animation-review/runtime-coverage.json) steps all registered clips at 50 ms, checks finite joint values and samples the first frame of 289 interruptions. Additional tests exercise role events, collisions, speaker changes, seating, recovery, the twelve-bot scene, speed changes and review controls. The strips are selected frames. Automated checks cannot certify natural acting or replace an animator's frame-by-frame review.

## Remaining art work

See [the asset handoff](MISSING_ANIMATION_ASSETS.md). The default hoodie and the female character have four source angles each. The south and southeast head share a three-quarter drawing. Ten other identities lack side and rear artwork. Their retained front-view facial and costume inserts are provisional. The male has a separate blink drawing and mouth treatment. Secondary identities lack matching expression sets. Wolf transformations retain the player's human face with articulated ears, snout, claws and tail. Older acrobatic, costume signature and floor clips still rely on compatibility targets.
