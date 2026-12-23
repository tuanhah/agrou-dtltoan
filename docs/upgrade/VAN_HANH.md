# Nâng cấp làng DTL: vận hành

## Dữ liệu mới

Bạn bè, chặn, báo cáo, lịch sử trận và danh hiệu nằm trong một file SQLite **cạnh** file tài khoản:
`/data/dtl-auth-store.db` (kèm `-wal`, `-shm` khi server chạy). File tài khoản JSON không đổi cấu trúc vì phần này.

- Dùng `node:sqlite` có sẵn trong Node 24, không cài thêm dịch vụ. Dòng `ExperimentalWarning: SQLite` khi khởi động là bình thường.
- File được tạo khi có lần dùng đầu tiên. Phiên bản cấu trúc nằm ở `PRAGMA user_version`; danh sách migration ở `server/gameDb.mjs` (`MIGRATIONS`), chỉ thêm, không sửa bước cũ.
- Bảng: `friends`, `friend_requests`, `blocks`, `matches`, `match_players`, `achievements`, `titles`, `reports`.
- Ván chỉ được ghi khi server xác nhận kết thúc. Khóa chính theo mã ván nên nối lại hay khởi động lại không cộng trùng. Ván với bot không được ghi.
- File hỏng: server báo lỗi trong log, **không xóa file**, chạy tạm trong bộ nhớ. Dừng server, khôi phục bản sao lưu rồi chạy lại.

## Cập nhật VPS

```bash
docker compose stop game
mkdir -p ~/dtl-backup && docker compose cp game:/data ~/dtl-backup/data-$(date +%F-%H%M)
docker tag "$(docker compose images -q game)" dtl-game:truoc-nang-cap
# chép mã nguồn mới lên, rồi:
docker compose up -d --build
docker compose ps          # đợi "healthy"
curl -fsS https://ten-mien/healthz
```

Nginx không cần đổi: kết nối thông báo `/ws/me` đi qua cùng khối `location /`. Cập nhật vào lúc vắng: khởi động lại sẽ kết thúc các ván đang chơi.

## Quay lại bản cũ

Chạy lại mã nguồn cũ (hoặc image `dtl-game:truoc-nang-cap`). Bản cũ không biết file `.db` và bỏ qua nó, nên **không cần xóa hay khôi phục dữ liệu**. Bạn bè và lịch sử giữ nguyên cho lần nâng cấp sau. Không chép đè file tài khoản cũ lên, vì sẽ mất tài khoản và xu phát sinh từ lúc cập nhật.

## API và realtime

| Đường dẫn | Việc |
| --- | --- |
| `GET /api/friends`, `?q=` | Danh sách, tìm theo tên hoặc ID |
| `POST /api/friends/{add,accept,decline,cancel,remove,block,unblock}` | Đổi quan hệ |
| `GET /api/players/{me,:id}` | Hồ sơ công khai |
| `GET /api/matches?before=`, `/api/matches/:id` | Lịch sử (10 ván mỗi trang), chi tiết cho người trong ván |
| `POST /api/rooms/:code/invite`, `/api/invites/:id/{accept,decline}` | Mời bạn, hết hạn sau 2 phút |
| `POST /api/profile/title`, `/api/achievements/seen`, `/api/reports` | Danh hiệu, báo cáo |
| `WS /ws/me` | Server đẩy lời mời, kết bạn, danh hiệu; client không gửi gì |

Mọi đường dẫn đều cần đăng nhập và có giới hạn tần suất. Báo cáo xem ở trang quản trị, mục “Báo cáo”.

## Giao diện

| File | Nội dung |
| --- | --- |
| `src/ui/kit/` | Thành phần chung: nút, hộp thoại, tab, chân dung, thanh tiến độ, thông báo, dấu mic. Màu nằm ở `:root` của `kit.css` |
| `src/ui/PlayerMenu.ts` | Menu cạnh nhân vật. Khi đang bỏ phiếu hoặc chọn mục tiêu: chuột phải hoặc nhấn giữ |
| `src/ui/Cinematics.ts` | Cảnh chuyển, chỉ dùng dữ kiện công khai; tắt ở Cài đặt |
| `src/ui/Journal.ts` | Sổ suy luận (phím N), chỉ lưu trong trình duyệt, giữ 3 ván gần nhất |
| `src/ui/Handbook.ts` | Cẩm nang 9 trang |
| `src/ui/SocialUI.ts`, `ProfilePanel.ts`, `src/social/api.ts` | Bạn bè, hồ sơ, danh hiệu, lịch sử |

Biểu tượng nhỏ và nền giấy: sửa rồi chạy `node scripts/build-village-ui.mjs`; nó ghi `icons.webp`, `icons.json`, `paper.webp` trong `public/assets/village`.

Nút đầu trang (`tile-guide`, `tile-friends`, `tile-journal`) cùng khung với `dtl-title-v3/icons/info.png` và cũng do script đó tạo.

## Số đo ngày 22/12/2026

Trên máy phát triển, không phải VPS, nên chỉ để so sánh. Đo lại trên VPS bằng hai lệnh dưới.

| Phép đo | Kết quả |
| --- | --- |
| Server production, 3 phòng × 12 người chơi ván thật trong 40 giây, không voice | 4% một nhân CPU, tiến trình Node khoảng 100 MB |
| Dữ liệu tới mỗi người chơi | khoảng 2,9 KB/giây |
| API bạn bè, hồ sơ, lịch sử, tìm kiếm lúc đó | trung vị 2,5 ms, p95 10,6 ms |
| FPS 1366×768, 12 người, RTX 2060 | 60; thấp nhất 54 ở cảnh mở màn (một khung 150 ms khi dựng ván) |

```bash
npm run build && node scripts/match-load.mjs --rooms 3   # ván đấu, không voice
node scripts/voice-load.mjs                              # voice
```

Hai phép đo này **chưa** chứng minh VPS 4 GB chịu được bao nhiêu phòng có voice.
