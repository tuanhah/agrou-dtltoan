# AGROU Seat & Ghost V1 — tích hợp

Pack gốc: `README.md`, `ANTIGRAVITY_PROMPT.md`, `VALIDATION.md` trong thư mục này. Ảnh kiểm thử trình duyệt thật: `review/`.

## Luồng

1. `WerewolfServerEngine.startMatch()` gọi `SeatGhostAuthority.startRound()`: mỗi người nhận một `seatId` cố định cho cả ván (thứ tự ghế giống sân khấu lửa trại cũ, người chơi local ở `seat_07`). Ghế không có người vẫn là ghế đẩu.
2. Trong ván, `CharacterPlayground` khóa locomotion của người sống (`CharacterController.setLocomotionLocked`): không WASD, chạy, nhảy, E đứng dậy/đổi ghế. Vẫn được biểu cảm ngồi, chỉ tay và chọn mục tiêu.
3. Tử vong chỉ được công bố ở 3 điểm công khai có sẵn của engine (cùng chỗ `emitPublicSpiritEvents`): bình minh (`resolveNight`), xét xử (`resolveDayVote`) và phát bắn của Thợ Săn (`submitHunterShot`). Mỗi lô có một `deathId` (idempotent) và `revision` tăng dần. Chuỗi Cặp Đôi nằm trong cùng lô.
4. `SeatGhostLayer` đọc projection theo từng viewer mỗi frame:
   - Mộ `memorial_grave.png` đặt đúng chỗ ghế (anchor 0.5/0.99, rộng 1.13× ghế, tên viết bằng chữ live màu kem tại y=0.475). Ghế đẩu của seat đó mờ dần rồi ẩn hẳn, nên mỗi seat chỉ còn một prop.
   - Transition 2.2 giây: ghế và avatar mờ đi, mộ hiện lên kèm hạt sáng, sau đó linh hồn xuất hiện. Có âm `spirit_depart.wav` khi không tắt tiếng.
   - Với mộ do xét xử, layer chờ cinematic Judgment hiện có chạy xong mới đổi ghế thành mộ.
   - Khi reconnect (`resync()`) hoặc lần nạp snapshot đầu tiên, layer dựng lại trạng thái cuối và không phát lại transition.
   - Khi bật Reduced motion, layer đổi trạng thái ngay, không bob và không trail.
5. Linh hồn: sprite nam hoặc nữ, mirror đông/tây theo hướng bay (đi dọc thì giữ hướng cũ), glow, bob 6px, nâng 24px, trail hạt xanh. Điều khiển bằng WASD/mũi tên hoặc click/chạm. Client chỉ gửi hướng di chuyển; server chặn trong bounds, giới hạn tốc độ theo đồng hồ server và chỉ cho di chuyển sau khi reveal xong. Mộ và linh hồn dùng hai hệ tọa độ độc lập.

## Quyền

| | Người sống | Người chết |
|---|---|---|
| Mộ + tên | thấy | thấy |
| Linh hồn, trail, voice ghost | không nhận dữ liệu (`ghosts: []`) | thấy |
| Vote / skill thường | có | không (engine từ chối). Thợ Săn vẫn còn cửa sổ bắn cuối. |
| Chat / voice | kênh làng (ban ngày) | chỉ `spirit_forest`, mọi pha |

Quyền kênh linh hồn cần `isEliminatedPlayer` do server xác nhận (`engine.canUseGhostChannel`). Spectator qua URL không có quyền này.

## API mới

- `engine.getSeatGhostView(viewerId, nowMs)`, `ClientMatchStateView.seatGhost`, `ClientPlayerView.seatId`
- `engine.submitGhostMove(playerId, dx, dy, dtMs)`, `engine.requestSeatChange()` (luôn `false` trong ván), `engine.canUseGhostChannel()`
- `scene.bindSeatGhostSource({ getView, moveGhost })`, `scene.isSeatLocked()`, `scene.seatGhost.getTelemetry() / resync()`
- `worldEnv.getBenchSpec(seatId)`, `setSeatPropAlpha()`, `resetSeatProps()`, `getPropTint()`
- `derivePhaseCommPermissions({ ..., isEliminatedPlayer })` → `ghostChannel`

## File

Mới: `src/werewolf/SeatGhostAuthority.ts`, `src/world/SeatGhostLayer.ts`, `public/assets/seat-ghost-v1/*`, `tests/seatGhostV1.test.ts`, `e2e/seat-ghost.spec.ts`.
Sửa: `WerewolfServerEngine.ts`, `CharacterPlayground.ts`, `CharacterController.ts`, `WorldEnvironmentManager.ts`, `PreloadScene.ts`, `ChatVoiceRuntime.ts`, `ChatVoiceHud.ts`, `RoleCardSystem.ts`, `RoleSkillMenu.ts`, `VotingHudV2.ts`.

## Còn mock / giới hạn

- "Server" là `WerewolfServerEngine` chạy trong trình duyệt. Chưa có backend real-time. Multi-tab qua BroadcastChannel chưa đồng bộ mộ và linh hồn. Voice vẫn là adapter cục bộ như trước.
- Ghế vẫn khóa đến khi bắt đầu ván mới, kể cả ở `GAME_OVER`. Chưa có spectator state riêng cho cuối ván.
- Kích thước mộ theo spec (1.13× ghế). Nhân vật trong game lớn hơn demo khoảng 1.35× so với ghế, nên mộ trông thấp hơn nhân vật một chút so với demo.
