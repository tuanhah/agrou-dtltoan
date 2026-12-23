# Trang quản trị `/admin`

## Bật lần đầu

1. Vào game, đăng ký hoặc đăng nhập tài khoản của bạn, mở **Hồ sơ** và chép ID (dạng `DTL-100001`).
2. Thêm vào file `.env` ở thư mục dự án (nhiều người thì cách nhau bằng dấu phẩy):
   ```
   DTL_ADMIN_IDS=DTL-100001
   ```
3. Khởi động lại server (`npm run dev`, `npm run server`, hoặc `docker compose up -d`).
4. Mở `/admin`, đăng nhập bằng email và mật khẩu của tài khoản đó.

Quyền gắn với ID chứ không gắn với email, vì game chưa xác minh email: ai cũng có thể đăng ký trước một email chưa dùng.

## Các mục

| Mục | Việc |
| --- | --- |
| Tổng quan | Số người chơi, phòng, doanh thu hôm nay và tháng này, đơn chờ |
| Thông báo | Đăng, sửa, hẹn giờ, ghim, tắt, xoá. Người chơi thấy ở sảnh; loại Bảo trì còn hiện một dòng cho người đang trong phòng, chậm nhất khoảng 1 phút |
| Người chơi | Tìm, xem giao dịch, ghi nhận nạp tiền, cộng/trừ xu, đổi tên, gỡ ảnh, cấp mã khôi phục, khóa, mở khóa, xóa và khôi phục tài khoản |
| Voucher | Tạo, tìm kiếm, sao chép, tạm dừng, mở lại và xem số lượt đã dùng |
| Nạp tiền | Xem mọi đơn, duyệt hoặc từ chối đơn chờ |
| Phòng chơi | Xem ai đang ở đâu, đóng phòng |
| Nhật ký | 5000 việc gần nhất của quản trị viên |

**Ghi nhận nạp tiền** dùng khi đã nhận chuyển khoản: có mã giao dịch và tính vào doanh thu. **Cộng/trừ xu** dùng cho quà hoặc sửa sai: không tính vào doanh thu.

## Quản lý người chơi

Vào `/admin#players`, tìm theo tên, ID hoặc email, rồi bấm tên người chơi. Đối chiếu ID trước khi thao tác.

- **Cộng/trừ xu** nhận số dương để tặng xu hoặc số âm để trừ. Ghi lý do để đối soát trong nhật ký. Số dư không được âm. Mở lại ví hoặc tải lại trang để thấy số dư mới.
- **Khoá tài khoản** cho phép chọn thời hạn hoặc khóa vĩnh viễn. **Mở khoá** cho phép đăng nhập lại.
- **Xóa tài khoản** yêu cầu nhập lại ID và lý do. Hệ thống đăng xuất người chơi, ẩn hồ sơ khỏi tìm kiếm và giữ email, ID, số dư, vật phẩm, lịch sử. Để hoàn tác, chọn bộ lọc **Đã xóa**, mở người chơi rồi chọn **Khôi phục tài khoản**. Lệnh khóa trước đó vẫn áp dụng nếu còn hạn. Đây là thao tác lưu trữ có thể khôi phục, dữ liệu cá nhân vẫn tồn tại.
- **Tạo mã khôi phục** chỉ dành cho tài khoản thường đang hoạt động. Xác minh người yêu cầu thực sự sở hữu tài khoản qua kênh đã biết trước khi gửi riêng mã. Hệ thống chưa tự gửi email. Sao chép ngay khi mã xuất hiện. Mã mới thay thế mã cũ. Có thể chọn **Hủy mã khôi phục** nếu gửi nhầm.
- Người chơi vào `/login` → **Quên mật khẩu?**, nhập email, mã và hai lần mật khẩu mới, rồi chọn **Lưu mật khẩu**. Mã dùng được một lần trong 15 phút. Việc phát mã giữ nguyên mật khẩu cũ. Đổi thành công sẽ thu hồi phiên chơi cũ và yêu cầu đăng nhập lại. Máy chủ chỉ lưu giá trị băm của mã. Tham khảo [hướng dẫn khôi phục mật khẩu của OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).

## Phát voucher

1. Vào `/admin#vouchers` → **Tạo voucher**. Tự nhập mã hoặc dùng **Tạo ngẫu nhiên**.
2. Chọn xu hoặc một vật phẩm từ danh mục cửa hàng. Thêm vật phẩm mới vào `DTL_SHOP_CATALOG` trong `server/dtlAuthCore.mjs` cùng ảnh của nó để đưa vào danh sách. Giữ ID vật phẩm đã phát hành ổn định.
3. Đặt tổng lượt dùng, hạn dùng tùy chọn rồi bấm **Phát hành**. Mỗi tài khoản chỉ nhận một lần cho mỗi mã. Mã một lượt thuộc về người nhập hợp lệ đầu tiên, không gắn sẵn với ID. Nếu muốn tặng xu trực tiếp cho đúng người, dùng **Cộng/trừ xu**.
4. Chọn **Sao chép mã** và gửi cho người nhận. Người chơi mở **Voucher** ở sảnh hoặc `/voucher`, nhập mã và bấm **Nhận quà**. Nếu đã sở hữu vật phẩm, người chơi không mất lượt. Có thể kiểm tra trong ví, tủ đồ và lịch sử giao dịch của người chơi.
5. Dùng **Tạm dừng** để ngừng phát thưởng. Với mã sai quà, dừng mã cũ rồi tạo mã khác. Các phần quà đã nhận vẫn giữ nguyên.

## Dữ liệu và triển khai

Dùng một tiến trình máy chủ cho mỗi tệp tài khoản. Trước khi cập nhật hãy sao lưu tệp cấu hình và dữ liệu tại `DTL_STORE_PATH` cùng thư mục ảnh và cơ sở dữ liệu xã hội. Chạy `npm run build` và khởi động lại máy chủ bằng `npm run server` hoặc xây lại container bằng `docker compose up -d --build game` trên VPS đã cấu hình. Giữ nguyên volume. Kiểm tra ID quản trị trên từng máy chủ vì mỗi kho tài khoản cấp ID riêng.

Tệp JSON cũ được đọc trực tiếp. Khi lưu, hệ thống bổ sung `vouchers`, các thuộc tính tài khoản tùy chọn `recovery`, `deleted` và giao dịch `voucher` trong sổ cái. Không cần chạy SQL. Khi quay lại bản cũ, dừng ghi và giữ một bản sao dữ liệu mới để đối soát. Bản cũ bỏ qua trạng thái xóa và có thể làm mất cấu hình mã khi ghi lại. Chỉ khôi phục bản sao trước cập nhật sau khi đã đối soát mọi thay đổi số dư và tài khoản phát sinh.

## An toàn

- Phiên quản trị tách khỏi phiên chơi game, hết hạn sau 2 giờ không dùng hoặc tối đa 12 giờ.
- Mỗi mã giao dịch ngân hàng chỉ cộng xu một lần.
- Khoá tài khoản có hiệu lực ngay: người chơi bị đăng xuất và rời phòng. Không khoá được tài khoản quản trị.
- Muốn bỏ quyền ai đó: xoá ID khỏi `DTL_ADMIN_IDS` rồi khởi động lại.
- File tài khoản hỏng khi khởi động sẽ được giữ lại thành `dtl-auth-store.json.hong-…` thay vì bị ghi đè.
