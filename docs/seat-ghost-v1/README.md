# AGROU — Ghế & Linh hồn V1

Mở `preview/index.html` sau khi giải nén. Demo mặc định 12 người, Minh và Dũng đã mất: 10 người còn sống ngồi cố định ở ghế; 2 ghế biến thành mộ có tên. Chọn góc nhìn người sống/linh hồn; linh hồn của bạn có thể bay bằng WASD, mũi tên hoặc click/chạm bản đồ. Mô phỏng thêm tử vong để xem transition 2.2 giây. Đặt lại vòng ghế để thử từ đầu.

- `assets/props/memorial_grave.png`: asset mới, alpha trong suốt, chưa ghi tên.
- `assets/characters/`: linh hồn và pose ngồi nam/nữ từ pack đã có.
- `assets/demo/village_no_seats.png`: cảnh demo ghế động; không chứa ghế baked.
- `runtime/seat-state.js`: model tham khảo về seat state, quyền di chuyển, tử vong; không phải backend.
- `runtime/scene.js`: renderer canvas; ghost mirror đông/tây, bob/trail độc lập.
- `preview/ghost-view.png`, `preview/living-view.png`: hai góc nhìn render thực tế bằng Canvas.
- `docs/ANTIGRAVITY_PROMPT.md`: prompt tích hợp đầy đủ.
- `tools/`: tạo base map từ pack cũ, render preview và kiểm thử.

Lưu ý: demo offline; không có server/voice/vote thực. Cảnh ngày sử dụng layered map cũ, đêm dùng tint mô phỏng. Không sử dụng `assets/source/` làm texture runtime.
