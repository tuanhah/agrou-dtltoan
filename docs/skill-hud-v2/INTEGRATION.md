# AGROU Skill HUD V2 — tích hợp

Pack gốc: `README.md`, `ANTIGRAVITY_PROMPT.md`, `VALIDATION.md`. Ảnh kiểm thử trình duyệt thật nằm trong `review/` (1920×1080, 1366×768, 390×844).

## Thay đổi

- Bảng kỹ năng cũ (`.rfx-skill-menu`, nhiều đoạn text) được thay bằng panel gỗ `src/ui/SkillHudV2.ts`. Panel giữ id `#rfx-skill-menu` và vẫn do `mountRoleSkillMenu` điều khiển.
- Khung dùng `vote_board_wood.png` (nine-slice 105, viền 20px). 4 icon mới là `peek_eye`, `white_wolf`, `magic_flute`, `elder_staff`; các icon còn lại dùng lại asset `role-effects/items` (giống hệt byte với pack).
- Panel có các phần:
  - Header: pha, vai và icon, trạng thái (Đến lượt / Đang chờ / Đang gửi / Hoàn tất / Đang nhìn / Quan sát), nút thu gọn.
  - Thẻ kỹ năng có số lượt còn lại. Thẻ bị khóa vẫn hiện, kèm lý do.
  - Khu chọn mục tiêu: bộ đếm n/m, chip có nút ×, nút Bỏ chọn, danh sách thả xuống.
  - Nút xác nhận (≥ 44px) và nút Bỏ qua.
  - Gợi ý riêng cho hành động đang chọn.
  - Nhật ký riêng, mặc định thu gọn, có bộ đếm mục mới.
- Ba khu vực được tách riêng:
  - **Thông báo chung**: toast `#shv2-public-toast`, lấy từ `publicLog` công khai.
  - **Nhật ký cá nhân**: lấy từ các trường server đã lọc theo viewer.
  - **Điều khiển quản trò**: thanh `#shv2-host` (kết thúc đêm / mở biểu quyết / bước đêm / giảm chuyển động). Ô đổi góc nhìn chỉ có trong chế độ dev.
- Mọi trạng thái kỹ năng lấy từ server: `buildRoleSkillMenuItems` và `getValidTargetsForSkill` đọc `ClientMatchStateView`. Xác nhận và bỏ qua gửi qua `submitNightAction` / `submitDayVote` / `submitHunterShot` / `skip*`. Lượt chỉ bị trừ khi server chấp nhận.
- Cô Bé dùng thao tác nhấn giữ (chuột, chạm, Space/Enter):
  - Server cấp quyền nhìn khi bắt đầu nhấn.
  - Overlay chỉ chủ sở hữu thấy và tắt ngay khi thả tay, blur, ẩn tab, đổi pha, hoặc hết 6 giây.
  - Nhật ký ghi "không bị phát hiện" chứ không ghi "An toàn".
- Hiệu ứng chỉ tay khi chọn mục tiêu được giữ nguyên (`selectLocalPointTarget`, chỉ người chơi local thấy).
- Sửa lỗi click-through: vùng chọn mục tiêu trong thế giới (`RoleSkillEffectsEngine`, `VotingWorldOverlay`) bỏ qua các lần nhấn rơi vào panel HUD.
- Điện thoại (< 700px): panel thành bottom sheet nằm trên voice dock. Camera đẩy bản đồ lên vừa đủ để ghế và lửa trại không bị che (`scene.setHudBottomReserve`). Hàng nút hành động dính đáy sheet. Sheet tự mở khi đến lượt.

## Còn mock / giới hạn

- "Server" vẫn là `WerewolfServerEngine` chạy trong trình duyệt, nên ACK là đồng bộ và trạng thái "Đang gửi" chỉ hiện thoáng qua.
- Chưa có deadline đêm từ server, nên panel không có đồng hồ đếm ngược. Đồng hồ biểu quyết vẫn nằm ở Voting HUD V2.
- Pha biểu quyết vẫn dùng bảng Voting HUD V2 như trước; panel kỹ năng ẩn trong pha này.
- Cặp Đôi và Trưởng Làng là trạng thái gắn trên vai gốc (hiện thành tag trên header), không phải thẻ kỹ năng riêng, vì engine mô hình hóa chúng như vậy.
- Trên 390×844, thanh top bar có sẵn của game cao khoảng 200px, nên sheet chỉ còn khoảng 200px và phải cuộn. Nút xác nhận vẫn luôn hiển thị.
