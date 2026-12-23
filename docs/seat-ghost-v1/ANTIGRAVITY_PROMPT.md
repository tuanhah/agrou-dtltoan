# AGROU — GHẾ CỐ ĐỊNH & LINH HỒN V1

Bạn là kỹ sư game/full-stack cho AGROU. Đọc repo thực tế, `seat-ghost-manifest.json`, `README.md`, demo và runtime reference. Giữ nguyên đồ họa/map, nhân vật nam/nữ, voice, vote, role/skill và cinematic đã có. Tích hợp gameplay mới theo yêu cầu sau. Không thay thế cả game bằng demo.

## 1. Trạng thái của người đang sống
- Mỗi người được cấp `seatId` cố định khi bắt đầu ván. Server sở hữu mapping playerId → seatId; vị trí ghế có trong layout hiện tại.
- Khi round bắt đầu, mọi người còn sống phải ngồi ở đúng ghế. Khóa WASD, click-to-move, joystick, đứng, nhảy và hành vi di chuyển do client. Chỉ cho phép pose ngồi, biểu cảm ngồi, chỉ tay/chọn mục tiêu và skill UI hợp lệ theo pha. Nếu có animator đang walk/run, chuyển về seated idle; không thay đổi ground anchor.
- Không cho client tự ý đổi ghế hoặc gửi vị trí. Camera có thể pan/zoom nhưng không thay đổi tọa độ nhân vật.
- Ngoại lệ duy nhất: cinematic do server phát lệnh (ví dụ xét xử), là trình diễn render-only, không phải quyền di chuyển của người sống.
- Ghế chưa có người là ghế trống; không biến ghế trống thành mộ. Khi disconnect/reconnect giữa ván, không tự tạo mộ hoặc giải phóng ghế.

## 2. Khi người chơi chết
- Server giải quyết bảo vệ/bình cứu/Già Làng, kỹ năng cuối Thợ Săn, Cặp Đôi, các chuỗi tử vong và điều kiện thắng theo luật game thật. Chỉ công bố kết quả tử vong đã được phép công khai. Người có skill cuối được quyền hành động theo cửa sổ riêng dù không còn quyền đi/voice/vote thông thường.
- Không bắt đầu biến đổi khi mới có target, vote đang dẫn, Sói đang chọn hoặc dữ liệu chưa xác nhận. Không lộ nguồn sát thương hoặc vai trò nếu luật không công bố.
- Sự kiện round/player/seat/revision/deathId phải được xử lý idempotent. Elimination batch có thể nhiều người; xử lý đồng thời theo kết quả authoritative, không đổi seatId.
- Với cinematic xét xử, chạy cinematic đã có trước; khi đến thời điểm reveal do server điều phối, cập nhật ghế cũ thành mộ **đúng chỗ ghế**. Không đặt mộ tại bục, không di chuyển ghế.
- Dùng `assets/props/memorial_grave.png` (PNG alpha 480×552). Dùng anchor bottom-center (~0.5,0.99), width xấp xỉ 1.13 lần width ghế gốc, điều chỉnh depth/scale theo camera. Nameplate x=0.5 y=0.475 (tính từ top), khắc bằng text live màu kem, giới hạn độ dài/fit, không bake tên vào ảnh.
- VFX 2.2 giây: 0–0.84s ghế và avatar mờ đi; 0.62–1.45s mộ xuất hiện dần với hạt sáng; 1.06–1.83s linh hồn hiện lên riêng với viewer được phép. Kết thúc 2.2s ghế hoàn toàn biến mất, mộ nhìn thấy cho tất cả, linh hồn bắt đầu tự điều khiển. Đây là timeline minh họa, giảm chuyển động bằng đổi state đơn giản.
- Không vẽ mộ đè trên ghế đã bake trong ảnh nền: nếu map hiện dùng ảnh reference có ghế baked, chuyển sang layer ghế động hoặc nền được tách `assets/demo/village_no_seats.png` trong demo. Dùng đúng layout live và kiểm tra anchor. Trong ván, mỗi seat chỉ có một prop cuối: stool hoặc grave. Không thay asset bản đồ live một cách mù quáng.

## 3. Điều khiển linh hồn
- Hai PNG full-body `male_ghost.png`, `female_ghost.png` tái sử dụng asset linh hồn đã có, giữ tóc/mặt/áo. Căn theo body, mirror đông/tây tùy vận tốc. Hướng bắc/nam giữ hướng ngang gần nhất (không xoay cả ảnh, không tách tay/chân). Nếu cần 4 hướng thực, bổ sung sprite ghost tương ứng sau.
- Bay qua lại bằng WASD/mũi tên, click/touch; speed demo 185 design-px/s, normalize đường chéo, interpolation mượt, bob render-only 6px, độ nâng khoảng 24px, trail hạt xanh nhỏ. Ghost x/y và seat anchor là hai hệ tọa độ độc lập: mộ không đi theo ghost.
- Ghost không va chạm, không cản người sống; có thể qua props trong vùng được phép nhưng không ra ngoài map/phòng bí mật. Không tác động vào ghế, items, role target, lửa trại, skill, vote hay physics.
- Server validate movement chỉ cho dead ghost sau reveal khả dụng; clamp/rate-limit, kiểm tra bounds/nav policy, position snapshot. Không tin client. Không gửi ghost transform/trajectory đến người sống. Khi viewer chết, join ghost visibility room và hydrate snapshot được cấp quyền. Khi kết thúc ván/reset/hồi sinh nếu game hỗ trợ, revoke quyền và reset đúng thứ tự.

## 4. Quyền và hiển thị
- Mộ và tên công khai với mọi người sau reveal hợp lệ. Tên không chứa vai trò hoặc nguyên nhân tử vong chưa công bố.
- Người sống chỉ thấy mộ; không thấy linh hồn, đường bay, particle trail, chỉ báo voice ghost, tin nhắn ghost hay ID hoạt động ghost. Không chỉ CSS hide; server chỉ gửi dữ liệu được quyền.
- Linh hồn thấy nhau và có thể bay; chat/voice riêng chỉ trong ghost channel. Không gửi chat/vote/skill vào nhóm người sống, không thể cung cấp thông tin bí mật của trận nếu server chưa công bố.
- Tại phase end, cho phép spectator state riêng theo luật hiện tại; không làm lộ dữ liệu trong lúc trận đang chạy.
- Giữ vote ẩn danh (chỉ count) và VFX kỹ năng riêng trước đây.

## 5. Test nghiệm thu
- 12 ghế/12 người, sống khóa toàn bộ locomotion; ghế trống giữ nguyên; không rời ghế khi chọn mục tiêu; đổi phase/reconnect không thay đổi seat.
- Một người chết, nhiều người chết cùng lượt, Cặp Đôi + Thợ Săn chain; bị cứu không có mộ; cinematic xét xử chỉ tạo đúng một mộ khi public death được phép.
- Hai client: A sống không thấy, không nhận ghost B; B chết nhìn thấy A ngồi, mộ cố định và ghost khác. B bay, mộ không đi theo; B không được vote/skill/voice sống.
- Mất kết nối rồi vào lại: snapshot hiển thị mộ/ghost nhất quán, không replay transition cũ, không nhân đôi vật thể. Reset trận mới gỡ toàn bộ grave/ghost/trail và cấp lại ghế.
- Tối ưu desktop/mobile; hiệu ứng reduced motion; không gắn indicator vào phần cơ thể sprite.
- Chạy lint, build, test multiplayer thực tế nếu có. Báo rõ file đã thay, event API, mục còn mock. Không tuyên bố đã tích hợp real-time nếu mới là demo.
