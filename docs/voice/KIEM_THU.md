# Báo cáo kiểm thử voice (22/12/2026)

Máy đo: Windows 11, Intel i5-12400F, 16 GB RAM; phần Linux chạy trong Docker trên cùng máy. **Chưa đo trên VPS thật.**

## Chức năng

| Bài kiểm tra | Chrome | Edge | Firefox |
| --- | --- | --- | --- |
| Trọn trận: sảnh, đêm, Sói, ngày, người chết | Đạt | Đạt | Đạt |
| Giữ phím V, chỉnh/tắt từng người, tắt nghe, rời phòng | Đạt | Đạt | Đạt |
| Mất mạng rồi tự nối lại | Đạt | Đạt | Đạt |
| Từ chối quyền, không có mic, rút mic | Đạt | Đạt | Đạt |
| Client sửa đổi tìm cách vào kênh Sói/người chết | Bị chặn | Bị chặn | Bị chặn |

Chạy lại: `npx playwright test e2e/voice.spec.ts`; thêm `VOICE_BROWSER=msedge` hoặc `firefox`.

Đã chạy thêm: 254/254 unit test, phòng 12 người qua trọn trận, container production sau Nginx HTTPS, worker chết rồi tự dậy, chuyển dữ liệu cũ vào container. TURN được thử chuyển tiếp thật với UDP; đường TLS 5349 mới chỉ kiểm tra là khởi động được.

## Phòng thật trong Chrome

Mọi người nói cùng lúc, mỗi người nhận và giải mã tất cả những người còn lại. Server chạy trực tiếp trên Windows.

| Phòng | Người/phòng | Luồng nhận đủ | Mất gói | Jitter | Bộ đệm | CPU âm thanh | RAM âm thanh + Node | Gửi ra |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 2 | 2/2 | 0% | 0 ms | 30 ms | 1,6% | 96 MB | 0,1 Mbit/s |
| 1 | 4 | 12/12 | 0% | 10 ms | 34 ms | 1,8% | 103 MB | 0,5 Mbit/s |
| 1 | 8 | 56/56 | 0% | 10 ms | 37 ms | 11,4% | 109 MB | 2,3 Mbit/s |
| 1 | 12 | 132/132 | 0% | 10 ms | 37 ms | 17,3% | 116 MB | 5,4 Mbit/s |
| 3 | 12 | 396/396 | 0% | 10 ms | 36 ms | 46,5% | 145 MB | 16,2 Mbit/s |

CPU tính theo phần trăm của **một nhân**.

Cùng bài 3 phòng nhưng server ở trong Docker Desktop: không mất gói, CPU 28-38%, nhưng bộ đệm lên 234-262 ms. Bỏ giới hạn CPU cũng không đổi nên không phải do thiếu CPU; chưa xác định được nguyên nhân. Cần đo lại trên VPS.

## Mạng xấu

Giả lập mất 5% gói và trễ 40 ± 10 ms trên chiều từ server tới người nghe.

| | Âm thanh phải vá, 4 người | 12 người |
| --- | --- | --- |
| Trước khi bật gửi lại gói mất | 5,7% | 4,8% |
| Sau khi bật | 0,4% | 0,3% |

## Sức chứa của một worker trên Linux

| Tình huống | Phòng 12 người | CPU một nhân | RAM worker | Mất gói | Gửi ra |
| --- | --- | --- | --- | --- | --- |
| 3 người nói cùng lúc | 10 | 17% | 24 MB | 0% | 18 Mbit/s |
| | 20 | 30% | 35 MB | 0% | 36 Mbit/s |
| | 30 | 44% | 46 MB | 0% | 53 Mbit/s |
| Cả 12 người nói liên tục | 3 | 16% | 22 MB | 0% | 21 Mbit/s |
| | 6 | 28% | 30 MB | 0% | 43 Mbit/s |
| | 9 | 49% | 39 MB | 0% | 64 Mbit/s |

Phép đo gồm giải mã, chuyển tiếp và mã hoá gói thật; không gồm bắt tay kết nối, luật trận và Nginx.

## Kết luận

- **RAM 4 GB không phải giới hạn.** CPU và băng thông mới là giới hạn.
- Đề xuất bắt đầu với **10 phòng 12 người** cùng lúc. Đây là ước lượng thận trọng, giả định nhân VPS chậm hơn máy đo khoảng 3 lần, không phải số đo trên VPS.
- Nếu cả 10 phòng cùng nói một lúc, nhân VPS chậm có thể quá tải. Theo dõi CPU theo hướng dẫn ở DEPLOY_VPS.md.
- Trước khi mở rộng, chạy trên VPS: `docker compose run --rm -v ./scripts:/app/scripts:ro game node scripts/voice-capacity.mjs`. Nâng số phòng khi CPU còn dưới 70% một nhân và không mất gói.

## Chưa kiểm tra

- VPS thật và người chơi ở các mạng khác nhau.
- iPhone/Safari và điện thoại Android thật. Giao diện điện thoại chỉ xem qua khung mô phỏng.
- Chất lượng nghe bằng tai người, khử vọng/khử ồn với mic thật: các bài test dùng âm thanh giả.
- Chạy liên tục nhiều giờ.

## Bài test cũ của dự án đang hỏng

Không do voice; đã đối chiếu với bản mã trước khi sửa:

- `body-animation`, `layered-map`, `puppet`, `seat-ghost`, `skill-hud`, `study`: hỏng như nhau trên bản gốc. Các bài đã đọc lỗi đều chờ sân thử nhân vật mở ngay ở trang `/`.
- `bot-match` (bài chơi trọn trận): chập chờn, hỏng 4/4 lần trên bản gốc.
- `seating`: đạt với riêng thay đổi voice, hỏng khi có thêm phần ghế ngồi đang được sửa song song.
