# Cổng đại biểu Đoàn Khoa HTTT

## Chạy trên máy

Tại thư mục gốc, chạy `npm ci` khi cài mới. Các thư viện của API cũng được khai báo tại thư mục gốc để đóng gói trên Vercel. Dùng Node.js phù hợp với Angular 22.

Đặt cấu hình cá nhân trong `backend/.env` theo `backend/.env.example`. Nếu khóa từng được gửi qua chat, hãy thay khóa trước khi vận hành và cập nhật cấu hình tương ứng.

Mở hai cửa sổ terminal trong thư mục dự án.

- `npm run server` khởi động Express tại cổng 5001. Khi khởi động, Mongoose tạo collection và chỉ mục còn thiếu. Dùng Atlas hoặc MongoDB replica set có hỗ trợ giao dịch.
- `npm run start:local` khởi động Angular. Truy cập http://localhost:4200. Callback Google cục bộ là `http://localhost:5001/api/auth/google/callback`.

## Triển khai Vercel

Chọn thư mục gốc của repository. Frontend dùng đường dẫn cùng tên miền `/api`. Tệp `api/index.js` kết nối Express với MongoDB. Không đưa tệp .env vào bản triển khai.

Trong môi trường Production của Vercel, đặt MONGODB_URI, GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET bằng giá trị do BTC quản lý. Cấu hình hai biến sau nếu giữ tên miền hiện tại.

```dotenv
FRONTEND_ORIGINS=https://website-istimes.vercel.app
GOOGLE_REDIRECT_URI=https://website-istimes.vercel.app/api/auth/google/callback
```

Trong Google Cloud, đăng ký đúng URI chuyển hướng HTTPS trên cho OAuth client loại Web. Kiểm tra tài khoản UEL được phép dùng OAuth client. Kiểm tra kết nối mạng từ nơi triển khai tới Atlas và quyền đọc ghi của tài khoản cơ sở dữ liệu. Sau khi triển khai, thử đăng nhập bằng tài khoản BTV trên website, xác nhận ghi và đọc lại trên thiết bị thứ hai trước khi nhập dữ liệu chính thức.

## Vận hành

1. Kiểm tra 5 địa chỉ BTV trong `backend/auth.js` với BTC. Admin đăng nhập Google trước khi có danh sách. Các quyền cấp thêm có thể thu hồi ở Cài đặt. Người có tên trong danh sách đồng thời là Admin có thể chuyển sang Trang đại biểu.
2. Trong Cài đặt, xác nhận tên, ngày, giờ muộn, địa điểm và nhiệm kỳ. Thời gian hiển thị theo giờ Việt Nam. Cài đặt mật khẩu tùy chọn cần phiên Google mới trong vòng 10 phút.
3. Vào Quản lý đại biểu → Tải mẫu Excel. Điền mỗi đại biểu một hàng, giữ tiêu đề. Mã ĐB, MSSV, Họ và tên, Chi đoàn và Email UEL là bắt buộc. Loại đại biểu trống được hiểu là Chính thức. Lưu mã có số 0 đầu dưới dạng văn bản. Dùng trang tính đầu tiên, tối đa 2.000 dòng và 5 MB. Nhập thêm, không ghi đè. Gặp trùng sẽ hủy cả đợt.
4. Đại biểu đăng nhập Google với email trường có trong danh sách và khai báo. QR được cấp khi lưu thành công. Thẻ bị thu hồi chỉ cấp lại qua Admin. Nhấn họ tên để xem chi tiết, đổi trạng thái, xử lý thẻ hoặc hủy điểm danh có lý do. Khi thay thế, rút hồ sơ cũ và thêm người mới bằng mã riêng. Ghi lý do kèm mã người thay thế. Thao tác rút làm giảm tổng triệu tập đang sử dụng.
5. Kiểm tra danh sách chưa khai báo, sau đó khóa phiếu nếu cần. Khi quét cần kết nối mạng, HTTPS hoặc localhost và quyền camera. Nếu mất mạng, ghi riêng mã, thời gian và người phụ trách để đối soát. Điểm danh nhập bù ghi thời điểm máy chủ nhận yêu cầu. Lưu dấu thời gian gốc trong ghi chú nếu cần.
6. Thống kê lấy tất cả hồ sơ chưa rút làm mẫu số, kể cả chưa khai báo và vắng. Dashboard tự tải lại mỗi 5 giây khi tab hiển thị. Báo cáo thẩm tra → Chốt số liệu tạo bản lưu riêng, cho phép tải Excel theo từng lần chốt. File chứa dữ liệu cá nhân, chỉ lưu tại nơi BTC cho phép. Bản chốt không thay thế sao lưu Atlas. Cần kiểm tra chính sách sao lưu và thử khôi phục trên môi trường riêng trước ngày tổ chức.

## Kiểm thử

- `npm run build` tạo bản Angular trong dist/delegate-qr/browser.
- `npm run test:api` chạy kiểm thử xác thực mô phỏng Google và tích hợp trên MongoDB replica set tạm. Lần đầu có thể mất thời gian tải MongoDB. Không dùng dữ liệu Atlas để kiểm thử.
- Phiên bản này dùng một danh sách Đại hội hiện hành. Thay đổi tên hoặc ngày trong Cài đặt không tạo kỳ mới.
