# IT-CCTV 2026 – Event Management

## Phiên bản 1.1
Ứng dụng web nền Node.js + SQLite, hỗ trợ nhiều tài khoản:
- Admin: quản lý sự kiện, khách mời, tài khoản, danh sách quay thưởng.
- Check-in: chỉ truy cập tổng quan và quét QR.
- QR duy nhất cho từng khách; QR chứa mã định danh ngẫu nhiên, không chứa thông tin cá nhân.
- Check-in được ghi bằng câu lệnh cập nhật có điều kiện `checked_in_at IS NULL`, giúp ngăn hai thiết bị xác nhận cùng một mã cùng lúc.
- Danh sách quay thưởng chỉ truy vấn `group_type='paid_local' AND checked_in_at IS NOT NULL`.
- Xuất CSV mở được bằng Excel (UTF-8 BOM).
- Thiệp mời PNG cá nhân có tên khách, thông tin sự kiện và QR; có thể tải hoặc chia sẻ qua tính năng chia sẻ của thiết bị.
- Vòng quay thưởng: máy chủ chọn ngẫu nhiên trong nhóm đủ điều kiện; người đã trúng được ghi nhận và không xuất hiện trong lượt quay sau.
- Lịch sử người trúng thưởng và báo cáo tỷ lệ tham dự, phân loại khách đã đến.

## Chạy thử trên máy tính
1. Cài Node.js 20 LTS trở lên.
2. Giải nén thư mục.
3. Mở Terminal/Command Prompt tại thư mục dự án.
4. Chạy `npm install`.
5. Sao chép `.env.example` thành `.env`, đổi `JWT_SECRET` và `ADMIN_PASSWORD`.
6. Chạy `npm start`.
7. Mở `http://localhost:3000`.

Tài khoản mặc định khi chưa cấu hình biến môi trường:
- Username: `admin`
- Password: `ChangeThisPassword123!`
Đổi mật khẩu ngay trước khi sử dụng thật. Nếu đặt biến môi trường ADMIN_USERNAME/ADMIN_PASSWORD, tài khoản khởi tạo sẽ dùng các giá trị đó.

## Đưa lên Internet để nhiều điện thoại cùng dùng
Triển khai trên máy chủ/VPS hoặc nền tảng Node.js có lưu trữ đĩa bền vững. Cần:
- HTTPS bắt buộc để trình duyệt cho phép camera quét QR.
- Dùng ổ đĩa bền vững cho tệp `it-cctv-2026.sqlite`; không đặt SQLite trên filesystem tạm thời.
- Đặt `JWT_SECRET`, `ADMIN_PASSWORD` mạnh và riêng tư.
- Sao lưu database định kỳ; giới hạn truy cập quản trị.
- Nếu triển khai nhiều bản sao server hoặc lưu lượng cao, chuyển SQLite sang PostgreSQL và dùng kho lưu trữ dùng chung.

## Nhập danh sách khách bằng CSV
Tệp CSV cần có hàng tiêu đề:
`name,phone,email,group_type,note`

Ví dụ:
`Nguyen Van A,0900000000,a@example.com,paid_local,Khách tỉnh`
`Tran Thi B,0911111111,b@example.com,sponsor_guest,Nhà tài trợ`

Giá trị `group_type`:
- `sponsor_guest`: Nhà tài trợ / Khách mời
- `paid_local`: Khách đóng phí trong tỉnh

Lưu ý: Bộ nhập CSV cơ bản hiện hỗ trợ dữ liệu không chứa dấu phẩy trong từng trường. Với dữ liệu phức tạp, chuẩn hóa CSV trước khi nhập.

## Gửi thiệp mời
Phiên bản này tạo thiệp mời PNG cá nhân kèm QR. Có thể tải về hoặc dùng chức năng chia sẻ trên thiết bị; nếu thiết bị/trình duyệt không hỗ trợ chia sẻ tệp, phần mềm sao chép nội dung lời mời để gửi thủ công qua Zalo, email hoặc SMS. Gửi tự động cần tích hợp Zalo OA/ZNS, nhà cung cấp SMS hoặc SMTP/email và thông tin xác thực chính thức của đơn vị tổ chức.

## Lưu ý trước ngày diễn ra
- Kiểm thử camera trên các điện thoại thực tế.
- Cấp tài khoản check-in riêng cho từng nhân viên.
- Không chia sẻ tài khoản admin cho nhân viên cổng.
- Kiểm tra danh sách quay thưởng và sao lưu database.
- Đây là bản MVP mã nguồn khởi đầu; cần cấu hình máy chủ, HTTPS, sao lưu và kiểm thử tải/bảo mật trước khi dùng cho sự kiện thật.
