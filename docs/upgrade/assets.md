# Kiểm kê trước khi sửa DTL

Xem inventory.txt (đường dẫn, số byte). Không có kho ZIP trong workspace ngoài thư viện phụ thuộc.

| Phase | Dùng lại | Cần bổ sung |
| --- | --- | --- |
| 1 | GameShell, GameHud, dtl-title-v3, chân dung, RoleSkillMenu, VotingHudV2, VoiceSettings | Cờ báo cáo, kết bạn, menu theo vị trí |
| 2 | chat-voice-v1, VoiceLink, SFU | Dấu khóa, ngắt kết nối, sóng và vòng ghế |
| 3 | maps/layered, environment, seating-v4, judgment-v3, role-intro-v1, role-effects, DtlAudioEngine | Ánh sáng chuyển cảnh, âm thanh làng, MVP |
| 4 | BotMatch, nhân vật và thẻ vai | Cẩm nang |
| 5 | Roster, portrait, biểu tượng wolf, check | Sổ da, dấu nghi vấn |
| 6 | ResultDialog, trophy, icon vai | Đồng hồ, bảng lịch sử |
| 7 | Tìm kiếm, login, phòng, icon search | Biểu tượng đôi bạn, thông báo |
| 8 | Hồ sơ, DTL Title, avatar | Tám huy hiệu |

Bảng màu từ game-hud.css và dtl-lobby-v1.css. Giữ nguyên logo, map, sprite, bản quyền font. Atlas nguyên bản từ ImageGen tích hợp, tham chiếu role-intro-v1/icons/guardian_shield.png và dtl-title-v3/icons/info.png, tách ô và thu nhỏ bằng Sharp.

## Prompt

Create a single transparent game UI sprite atlas for DTL, landscape 3:2. Use the provided DTL images as style references only. EXACTLY 12 separate square icons, on a strict regular 4 column x 3 row grid with equal cells, centers at 12.5%,37.5%,62.5%,87.5% width and 16.67%,50%,83.33% height. Each icon centered in its own cell with generous clear margins, no overlap, no grid lines, no text or letters, no watermark. Original hand painted chibi forest fantasy game art, dark brown contour, warm antique gold bevels, teal and moss green enamel, clear chunky silhouettes legible small. First 2 rows are matching ornate round achievement medals with a tiny ribbon tail. Row 1 left to right: village cottage with sprout, magnifying glass with star, mischievous gray wolf head, red healing potion with green leaf. Row 2: guardian tree shield, luminous crystal orb, village chief crown, legendary golden campfire. Last row is 4 standalone toolbar objects without medals: leather journal and feather quill, two friendly villagers together, red report flag, hourglass. Transparent background everywhere between and around sprites.
