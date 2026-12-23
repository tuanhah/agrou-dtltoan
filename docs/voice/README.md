# Voice chat DTL

Voice chạy bằng [mediasoup](https://mediasoup.org) (SFU mã nguồn mở, giấy phép ISC), nằm ngay trong tiến trình server của game. Không có dịch vụ trả phí, không ghi âm.

| Tài liệu | Nội dung |
| --- | --- |
| [CONG_NGHE.md](CONG_NGHE.md) | So sánh LiveKit, mediasoup, Janus, P2P và lý do chọn |
| [DEPLOY_VPS.md](DEPLOY_VPS.md) | Triển khai lên VPS 4 GB, cổng, tường lửa, TURN |
| [BAO_MAT.md](BAO_MAT.md) | Checklist bảo mật |
| [KIEM_THU.md](KIEM_THU.md) | Kết quả kiểm thử và tải |
| [SU_CO.md](SU_CO.md) | Xử lý sự cố |

## Kiến trúc

```mermaid
flowchart LR
  subgraph Browser[Trình duyệt]
    HUD[ChatVoiceHud<br/>nút mic, bảng âm thanh] --> Link[VoiceLink<br/>mediasoup-client]
  end
  subgraph VPS
    Nginx[Nginx<br/>HTTPS/WSS 443]
    subgraph Node[Node: server/dtlServer.mjs]
      Hub[RoomHub<br/>luật trận, ai nghe ai] -->|setRoutes| Sfu[VoiceSfu]
      Hub -->|token ngắn hạn| Hub
    end
    Worker[mediasoup worker<br/>1 nhân CPU]
    Sfu --> Worker
    Turn[coturn<br/>tuỳ chọn]
  end
  Link <-->|WSS: token, yêu cầu voice| Nginx <--> Hub
  Link <==>|Opus/SRTP, UDP hoặc TCP 44400| Worker
  Link <-.->|mạng chặn cổng voice| Turn <-.-> Worker
```

`RoomHub` biết vai trò và pha của trận nên là nơi duy nhất quyết định ai nói, ai nghe. `VoiceSfu` chỉ tạo đường âm thanh đúng theo danh sách đó; người không được nghe thì không hề nhận gói tin nào.

| Lúc | Nói được | Người nghe |
| --- | --- | --- |
| Sảnh, sau trận | Tất cả | Cả phòng |
| Ban ngày | Người sống | Cả phòng, kể cả người chết |
| Đêm, bước của Sói | Sói còn sống (từ 2 Sói) | Chỉ Sói còn sống |
| Đêm, bước khác | Không ai còn sống | |
| Bất cứ lúc nào trong trận | Người chết | Chỉ người chết |

Cô Bé không nghe được kênh Sói. Sói còn một mình không có kênh riêng.

## Chạy trên máy cá nhân

Cần Node.js 22 trở lên.

```bash
npm install
npm run dev        # http://localhost:5173, đã có voice
```

Hoặc bản production: `npm run build` rồi `npm run server` (http://127.0.0.1:4174).

Trình duyệt chỉ cho dùng mic trên `localhost` hoặc HTTPS. Mở bằng `http://192.168.x.x` thì mic không hoạt động.

## Biến môi trường

Danh sách đầy đủ kèm giải thích ở [.env.example](../../.env.example).

## Mã nguồn

| File | Việc |
| --- | --- |
| `src/online/RoomHub.ts` | Quyền nói/nghe, cấp token |
| `server/voiceSfu.mjs`, `voiceToken.mjs`, `voiceConfig.mjs` | Máy chủ âm thanh, token, cấu hình |
| `src/online/VoiceLink.ts` | Kết nối, tự nối lại |
| `src/multiplayer/microphone.ts`, `VoiceSettings.ts` | Mic, thiết bị, thiết lập đã lưu |
| `src/ui/ChatVoiceHud.ts`, `VoiceSettingsPanel.ts` | Giao diện |
