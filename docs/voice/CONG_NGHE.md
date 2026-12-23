# Lựa chọn công nghệ

Chọn **mediasoup** (server 3.34, client 3.29).

| | mediasoup | LiveKit tự host | Janus | P2P mesh |
| --- | --- | --- | --- | --- |
| Cách chạy | Thư viện trong server Node sẵn có | Dịch vụ riêng (Go) | Dịch vụ riêng (C) | Không có máy chủ âm thanh |
| Cổng | 1 cổng UDP/TCP cho mỗi worker | 7880, 7881, UDP 50000-60000 (mặc định) | Dải UDP | Không, nhưng thường cần TURN |
| CPU/RAM | 1 nhân mỗi worker; số đo ở KIEM_THU.md | Chưa đo | AudioBridge phải giải mã và trộn | Dồn lên máy người chơi: 12 người thì mỗi máy gửi 11 luồng |
| Phân quyền theo luật | Máy chủ tự tạo từng đường nghe | Theo phòng và token; kênh Sói cần phòng riêng | Theo phòng | Chỉ ở client |
| Lộ thông tin | Không gửi gì cho người không có quyền | Người cùng phòng thấy danh sách và sự kiện của nhau | AudioBridge báo sự kiện tắt/mở mic cho cả phòng | Lộ IP người chơi cho nhau |
| Mở rộng | Thêm worker, thêm máy | Tốt nhất, có sẵn cụm nhiều máy | Nhiều máy | Không |
| Chi phí | Miễn phí | Miễn phí khi tự host | Miễn phí | Miễn phí |

Lý do quyết định: luật Ma Sói cần kiểm soát từng cặp người nói - người nghe, và không được để lộ ai là Sói. mediasoup cho máy chủ game quyết định trực tiếp việc đó, không cần dịch vụ thứ hai. LiveKit đáng cân nhắc lại khi cần nhiều máy chủ hoặc video.

Các dòng CPU/RAM của LiveKit và Janus là suy ra từ kiến trúc, chưa đo trên game này.

Nguồn: [mediasoup scalability](https://mediasoup.org/documentation/v3/scalability/), [mediasoup API](https://mediasoup.org/documentation/v3/mediasoup/api/), [LiveKit ports](https://docs.livekit.io/transport/self-hosting/ports-firewall/), [LiveKit VM](https://docs.livekit.io/transport/self-hosting/vm/), [Janus AudioBridge](https://janus.conf.meetecho.com/docs/audiobridge).
