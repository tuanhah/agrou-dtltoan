# AGROU — Skill HUD V2 (thay bảng kỹ năng góc trên trái)

Đọc repo AGROU thực tế, không thay thế cả game bằng mock. Xem `preview/skill-states-preview.png`, `preview/skill-hud-preview.png`, mở `preview/index.html`; dùng asset PNG có sẵn và `skill-hud-manifest.json`. Mục tiêu: sửa ô kỹ năng hiện đang khó dùng, giữ nguyên map, timer, nhân vật nam/nữ, gesture chỉ tay, chat/voice, lật vai, biểu quyết ẩn danh, death/ghost và endgame MVP.

## 1. Layout & interaction
- Thay panel cũ nhiều đoạn text bằng khung gỗ + viền đồng, bên trái phía trên map, khoảng 320–340 CSS px desktop, 17–20px border nine-slice từ `assets/ui/vote_board_wood.png` (source slice 105 px). Asset `skill_panel_wood.png` có thể dùng làm reference skin.
- Header: nhãn phase ngắn, tên vai + icon, pill trạng thái (Đến lượt / Đang chờ / Đang gửi / Hoàn tất / Quan sát), nút thu gọn. Không đưa role/phase debug dropdown lên game thật.
- Hiện skill card có icon, tên, số lượt còn lại, disabled rõ và lý do nếu chưa dùng được. Với Phù Thủy có 2 ô Bình cứu / Bình độc; hiện stock 1/1 hoặc 0/1 đã dùng, không biến mất icon sau khi dùng trong lượt.
- Một nút primary rõ ràng cao 44–48px: chọn mục tiêu → xác nhận kỹ năng (nút disabled trước khi đủ target), có nút Bỏ qua nếu server cho phép. Không tự submit khi click map. Không click-through panel đến game map.
- Chọn bằng click/chạm nhân vật hoặc danh sách accessible; tên/avatar mục tiêu và counter 1/1 hoặc 1/2; Bỏ chọn, đổi mục tiêu. Với Cupid/Piper đủ hai mục tiêu khác nhau mới confirm, hỗ trợ bỏ từng mục tiêu nếu game có.
- Giữ cơ chế chỉ tay/target highlight từ pack Point Target đã làm. Dùng đúng sprite và anchor, chỉ local observer thấy gesture/line/highlight riêng. Không làm thay đổi vị trí đang ngồi.
- Khi không có action: chỉ ghi lý do ngắn (chưa đến lượt / đã hết lượt / đã bị loại / chuyển pha). Không hiển thị nút mở bỏ phiếu cho người thường khi chưa đến vote. Phase advance / quản trò / host controls phải nằm riêng, server-authorized.
- Nhật ký riêng mặc định thu gọn, có số mục mới và scroll. Không đẩy primary action ra xa. Public announcement bình minh/đêm/treo cổ đứng riêng trong banner/toast; không gộp vào private journal. Không dùng chữ "An toàn" chỉ vì Cô Bé thoáng thấy ai đó.
- Mobile dưới 700px: panel ở dưới map hoặc bottom sheet, mở khi tới lượt, không che ghế/lửa, input >=44px. Desktop đặt panel tránh nhân vật, timer/vote board; khi thu gọn giữ role header. Test 1920×1080, 1366×768, 390×844. Reduced motion nằm settings, ngoài primary action.

## 2. State server-driven
- Server gửi view theo viewer gồm phaseId/revision/time left, aliveState, roleId (chỉ owner), authorizedActionDescriptors[]: actionId, name, icon, enabled, disabledReason, remainingCharges, mode=target/hold/passive, requiredTargetCount, eligibleTargetIds, canSkip, actionWindowId. UI chỉ render dữ liệu có quyền; **không tự quyết định eligibility theo role name** như mock demo.
- Chọn target local, xác nhận gửi actionId + targetIds + requestId duy nhất + revision/actionWindowId; server validate phase, actor, participant alive, role, cooldown/stock, target count, duplicate, team/self/protection rules. Pending disable, ACK success cập nhật stock và complete; ACK reject hiển thị lý do, không trừ lượt; stale ACK sau đổi phase/reset phải ignore. Chuyển phase xóa selection/hold/pending cũ; resync authoritative snapshot sau reconnect. Nút bỏ qua cũng phải gửi request & nhận ACK nếu luật cho bỏ qua.
- Role skill pending/cooldown/stock/disabled reason lấy từ server. Countdown ở header hiện có lấy deadline server, không hardcode demo 00:24. Không gửi thông tin "ai vote ai" qua client public, chỉ count như yêu cầu cũ; private vote target chỉ sender nhìn thấy nếu rules cho. Không công khai target skill hay role, eligible list và kết quả riêng.
- Người chết vô hiệu skill thông thường; Thợ Săn có cửa sổ last action được server cấp. Khi đó chỉ render action đó, không mở voice/vote người sống. Không dùng panel như quyền client.

## 3. Các vai trò cần kiểm tra
- Cô Bé: chỉ có nút Giữ để nhìn trộm khi wolf phase thực sự mở theo luật hiện tại. Nhấn giữ pointer/touch/keyboard; khi nhả/blur/pointercancel/lostcapture/hidden/phase change/timeout/death/network loss dừng nhìn ngay. Server authorize start/stop, giới hạn window/cooldown và view filtering; không tải data Sói ngầm vào client. Hiệu ứng màn hình riêng, kết quả quan sát riêng có thể ghi nhật ký nếu server phát. Không coi Cô Bé là Tiên Tri, không tự cho chọn mục tiêu không đúng luật.
- Tiên Tri/Bảo Vệ: một mục tiêu khi server cho phép, không suy luận bảo vệ tự thân/đêm liên tiếp tùy ý.
- Phù Thủy: 2 ô, stock thật, bình cứu chỉ mục tiêu server cung cấp, bình độc chỉ target hợp lệ, thứ tự/skip theo phase thật, không trừ khi mới chọn.
- Sói thường/Sói Trắng: lượt đàn Sói và lượt riêng là hai action window khác nhau. Sói Trắng lượt riêng đêm chẵn chỉ target Sói hợp lệ do server cấp. Không tiết lộ role/cơ hội riêng cho đàn Sói.
- Cupid: đêm đầu theo rules, chọn đúng 2 người. Kẻ Thổi Sáo: 2 người chưa bị thôi miên hợp lệ (tùy rule). Thợ Săn: last action. Dân Làng/Trưởng Làng/Già Làng/Cặp Đôi/Thằng Ngố: chỉ hành động được cấp, passive text ngắn và vote khi hợp lệ; không tạo skill giả.
- 14 vai của AGROU có thể có rule khác nhau: config demo không phải luật authoritative của repo, map đúng descriptor vào backend hiện có. Không tiết lộ dữ liệu chưa được server cho phép.

## 4. Test
1. Dawn: Cô Bé thấy khóa, log riêng thu gọn, không có nút skill. Public toast riêng. Night đến lượt: giữ/nha/CANCEL hoạt động, đổi pha kết thúc nhìn ngay.
2. Witch: chọn bình, chọn mục tiêu hợp lệ, clear/đổi, submit duy nhất, pending, ACK, stock 0, reject/reconnect đúng. Không cho click target không hợp lệ.
3. Seer/guard/vote single, cupid/piper dual; hai target không trùng; phase/role changes clear; white wolf private even night and hunter last action. 
4. 12 client live test: người khác không nhận thông tin target/peek/role/phiếu bí mật, mọi người sống ngồi cố định. Test accessibility keyboard/touch, mobile, reduced motion, panel collapsed. 
5. Lint/build/test repo; báo những phần thực sự tích hợp thật và phần còn mock. Demo offline gửi ACK giả lập, không kết nối server hay logic hidden game thật.
