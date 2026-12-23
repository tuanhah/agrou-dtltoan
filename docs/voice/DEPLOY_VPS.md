# Triển khai lên VPS 4 GB

Dùng Ubuntu/Debian có Docker, Docker Compose và Nginx. Nếu VPS đang chạy bản cũ, **sao lưu file tài khoản trước** (bước 2).

## Cổng cần mở

| Cổng | Dùng cho | Bắt buộc |
| --- | --- | --- |
| 22/tcp | SSH | Có |
| 80, 443/tcp | Web, WSS | Có |
| 44400/udp và 44400/tcp | Âm thanh (TCP là dự phòng) | Có |
| 3478/udp+tcp, 5349/tcp, 49160-49259/udp | coturn | Chỉ khi bật TURN |

Cổng 4174 chỉ mở trên 127.0.0.1; không mở ra ngoài.

```bash
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp
sudo ufw allow 44400/udp && sudo ufw allow 44400/tcp
sudo ufw enable
```

Nhà cung cấp VPS có tường lửa riêng thì mở cùng các cổng ở đó.

## Các bước

1. Trỏ tên miền về IP của VPS, chép mã nguồn lên.
2. Tạo cấu hình:
   ```bash
   cp .env.example .env && chmod 600 .env
   openssl rand -hex 32     # chạy hai lần: DTL_VOICE_SECRET và DTL_METRICS_TOKEN
   ```
   Điền `DTL_DOMAIN` và `DTL_VOICE_ANNOUNCED_ADDRESS` (IP công khai). Thiếu IP này thì người ở ngoài không nghe được gì. Muốn dùng trang quản trị thì điền thêm `DTL_ADMIN_IDS` (xem [ADMIN.md](../ADMIN.md)).
3. Chạy game:
   ```bash
   docker compose up -d --build
   docker compose ps        # phải thấy "healthy"
   ```
   Nếu có dữ liệu tài khoản cũ, chép vào volume khi container đang dừng:
   ```bash
   docker compose stop game
   docker compose cp /duong/dan/dtl-auth-store.json game:/data/dtl-auth-store.json
   docker compose run --rm --user root --cap-add CHOWN --entrypoint chown game -R node:node /data
   docker compose start game
   ```
   Ảnh đại diện nằm ở thư mục `dtl-avatars` cạnh file đó; chép cùng cách.
4. HTTPS: lấy chứng chỉ trước, rồi mới bật cấu hình có SSL.
   ```bash
   sudo certbot certonly --webroot -w /var/www/html -d ten-mien-cua-ban
   sudo cp deploy/nginx/dtl.conf /etc/nginx/sites-available/dtl.conf   # sửa tên miền
   sudo ln -s /etc/nginx/sites-available/dtl.conf /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   ```
5. Kiểm tra: `curl https://ten-mien/healthz` trả `{"ok":true,"voice":true}`. Sau đó cho hai người ở **hai mạng khác nhau** (ví dụ Wi-Fi và 4G) vào cùng phòng nói thử.

## TURN (tuỳ chọn)

Chỉ cần khi có người chơi ở mạng chặn cổng 44400. Đặt trong `.env`:

```
DTL_TURN_URLS=turn:ten-mien:3478,turns:ten-mien:5349?transport=tcp
DTL_TURN_SECRET=<openssl rand -hex 32>
```

Chép `fullchain.pem`, `privkey.pem` vào `deploy/coturn/certs/` (người dùng trong container phải đọc được), mở cổng, rồi `docker compose --profile turn up -d`. Chép lại chứng chỉ mỗi lần gia hạn.

## Theo dõi

```bash
curl -s -H "Authorization: Bearer $DTL_METRICS_TOKEN" http://127.0.0.1:4174/internal/metrics
docker stats
docker compose logs -f game
```

Có CPU, RAM, băng thông vào/ra, mất gói, jitter và độ trễ. Log ghi một dòng số liệu mỗi 5 phút khi có phòng.

`workerCpuSeconds` là tổng cộng dồn: lấy hai lần, chia hiệu cho số giây. Vượt 0,7 (70% một nhân) thì đặt `DTL_VOICE_WORKERS=2` nếu VPS còn nhân, rồi mở và publish thêm cổng 44401.

## Cập nhật và quay lại

```bash
docker tag dtl-game dtl-game:truoc         # giữ bản đang chạy
docker compose up -d --build               # cập nhật; phòng đang chơi sẽ mất
docker tag dtl-game:truoc dtl-game && docker compose up -d --no-build   # quay lại
```

Không dùng `docker compose down -v`: lệnh đó xoá dữ liệu tài khoản.

Muốn tắt riêng voice: đặt `DTL_VOICE_ENABLED=0` rồi `docker compose up -d`. Game vẫn chạy.
