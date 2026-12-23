# Checklist bảo mật

## Đã làm trong mã nguồn

- [x] Máy chủ quyết định ai nói, ai nghe. Client sửa đổi không tự mở được luồng nào.
- [x] Token gắn với phòng, người chơi, kênh và lượt đổi pha; mặc định hết hạn sau 120 giây. Token cũ, của người khác hoặc bị sửa đều bị từ chối.
- [x] Đổi pha, chết, rời phòng: máy chủ đóng đường âm thanh ngay, không chờ client.
- [x] Người không có quyền không nhận tên kênh, sự kiện nói hay luồng nào của Sói và người chết.
- [x] Người chơi không thấy IP của nhau; âm thanh mã hoá DTLS-SRTP. Máy chủ giải mã để chuyển tiếp, nên đây không phải mã hoá đầu cuối.
- [x] Giới hạn số yêu cầu voice của mỗi người; luồng trên 160 kbit/s bị đóng.
- [x] Mic tắt khi vào phòng và được nhả khi rời.
- [x] Không có chức năng ghi âm.
- [x] Container không chạy root, hệ thống file chỉ đọc, bỏ mọi capability.

## Phải làm trên VPS

- [ ] `.env` có quyền 600, không commit.
- [ ] `DTL_ADMIN_IDS` chỉ chứa ID của bạn; tài khoản đó dùng mật khẩu dài, không dùng lại ở nơi khác. Xem [trang quản trị](../ADMIN.md).
- [ ] `DTL_VOICE_SECRET`, `DTL_METRICS_TOKEN`, `DTL_TURN_SECRET` là ba chuỗi ngẫu nhiên khác nhau.
- [ ] Từ ngoài, `https://ten-mien/internal/metrics` trả 404 và cổng 4174 không mở.
- [ ] Nginx ghi đè `X-Forwarded-For` như file mẫu; nếu không, giới hạn đăng nhập có thể bị lách.
- [ ] Sao lưu volume dữ liệu định kỳ.
- [ ] Cập nhật mediasoup và ảnh nền Docker khi có bản vá.

## Giới hạn còn lại

Người chơi vẫn có thể gọi nhau qua ứng dụng khác. Không hệ thống voice nào trong game chặn được việc này.
