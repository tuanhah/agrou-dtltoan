# AGROU Skill HUD V2

Redesign ô kỹ năng phía trên trái, đồng nhất với khung gỗ AGROU. 14 vai trong dropdown demo (không phải toàn bộ logic role game); tách skill, lựa chọn mục tiêu, nút xác nhận, stock và nhật ký riêng. Minh họa Cô Bé bình minh/đêm và Phù Thủy.

- Mở `preview/index.html` sau khi giải nén. Chọn vai/pha/đêm trên thanh demo; bấm nhân vật trên bản đồ hoặc chọn từ danh sách; xác nhận mô phỏng; giữ-nhả skill Cô Bé; đóng mở nhật ký.
- `preview/skill-hud-preview.png` và `preview/skill-states-preview.png`: minh họa Canvas cùng asset, không phải screenshot browser.
- `assets/icons/`: 4 icon mới PNG alpha và icon cũ reuse. `assets/ui/`: khung, timer. `assets/demo/`: map/avatar tham khảo, không overwrite asset live. 
- `runtime/model.js`: model presentation với data mock, demo ACK sau 500ms. Không phải logic phase/permission server. 
- `docs/ANTIGRAVITY_PROMPT.md`: hướng dẫn tích hợp cụ thể, `skill-hud-manifest.json`: metadata.

Timer mô phỏng tĩnh, quyền/action target là ví dụ, không có multiplayer/voice server. UI thật phải đọc action descriptors máy chủ cấp, không hardcode danh sách mục tiêu hoặc pha theo model demo.
