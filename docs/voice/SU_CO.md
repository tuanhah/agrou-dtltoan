# Xử lý sự cố

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
| --- | --- | --- |
| Không hỏi quyền mic | Mở bằng HTTP | Dùng HTTPS hoặc `localhost` |
| Báo bị từ chối quyền | Người chơi đã chặn mic | Bấm biểu tượng ổ khoá trên thanh địa chỉ, cho phép mic, tải lại |
| Trong cùng mạng thì nghe, ngoài thì không | Sai hoặc thiếu `DTL_VOICE_ANNOUNCED_ADDRESS`; chưa mở cổng | Đặt IP công khai; mở 44400 UDP và TCP ở cả tường lửa nhà cung cấp |
| Chỉ vài người không kết nối được | Mạng của họ chặn cổng lạ | Bật TURN |
| Vào phòng báo mất kết nối, web vẫn mở | Nginx thiếu `Upgrade` hoặc sai `Host` | Dùng `deploy/nginx/dtl.conf` |
| `healthz` trả 503 | Worker không chạy hoặc cổng đã bị chiếm | `docker compose logs game`; `ss -lunp \| grep 44400` |
| Tiếng ngắt quãng | Mất gói, CPU đầy | Xem `/internal/metrics`; thêm worker hoặc nâng VPS |
| Bị vọng | Loa ngoài | Dùng tai nghe; kiểm tra "Khử tiếng vọng" đang bật |
| Không có mục chọn loa | Trình duyệt không hỗ trợ đổi loa | Đổi loa trong hệ điều hành |
| Không nói được | Đang là pha không được nói, hoặc bật "Giữ phím V" | Xem dòng trạng thái cạnh nút mic |
| `npm install` không tải được worker | Mạng chặn GitHub | Cho phép tải từ GitHub rồi cài lại |

Khi worker âm thanh chết, server tự khởi động lại và client tự nối lại.

Đo lại: `npm run test:voice-capacity` (sức của worker), `npm run build && npm run test:voice-load` (cả đường đi, cần Chrome).
