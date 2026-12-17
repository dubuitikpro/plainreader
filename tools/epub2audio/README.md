# PlainReader `epub2audio` — Chuyển EPUB / PDF sang Sách Nói MP3 Neural

Công cụ Windows giúp chuyển cả cuốn sách `.epub` hoặc `.pdf` thành từng file `.mp3` theo từng chương bằng giọng AI Microsoft Edge Neural (`HoaiMyNeural`, `NamMinhNeural`, `AndrewMultilingualNeural`) **hoàn toàn miễn phí, không giới hạn thời lượng**.

## 1. Cách dùng nhanh (Không cần gõ lệnh)
1. Kéo thả file `.epub` hoặc `.pdf` vào thẳng file [`CHAY_CHUYEN_AUDIO.bat`](CHAY_CHUYEN_AUDIO.bat) (hoặc nhấp đúp mở lên rồi dán đường dẫn sách).
2. Lần đầu chạy, script sẽ tự cài `edge-tts` và `pypdf`.
3. Chọn giọng đọc và tốc độ (`1.0x`, `1.15x`, `1.25x`...).
4. File MP3 từng chương (`001_...mp3`, `002_...mp3`, `playlist.m3u`) sẽ nằm trong thư mục `tools/epub2audio/output/<ten_sach>/`.

Sau đó bạn có thể chép thư mục MP3 này vào **iPhone (ứng dụng Tệp / VLC / BookPlayer)** để nghe offline mượt mà kể cả khi tắt màn hình!

## 2. Chạy bằng dòng lệnh (CLI)

```powershell
python epub2audio.py "D:\Sach\DacNhanTam.epub" --voice hoaimy --rate 1.15x
```

Các tùy chọn:
- `--voice`: `hoaimy` (mặc định `vi-VN-HoaiMyNeural`), `namminh` (`vi-VN-NamMinhNeural`), `andrew` (`en-US-AndrewMultilingualNeural`).
- `--rate`: `+0%`, `+15%`, `-10%`, hoặc `1.15x`, `1.25x`.
- `--max-chapters 2`: chạy thử 2 chương đầu.

## 3. (Tùy chọn) Upload thẳng lên Cloudflare R2 & đồng bộ vào PlainReader
Khi nào bạn bật **R2 Object Storage** trong Cloudflare Dashboard:
1. Tạo file `tools/epub2audio/r2_config.json` (đã được `.gitignore` bỏ qua, không lộ lên GitHub):
```json
{
  "endpoint_url": "https://<ACCOUNT_ID>.r2.cloudflarestorage.com",
  "bucket": "plainreader-audio",
  "access_key_id": "...",
  "secret_access_key": "...",
  "public_base_url": "https://pub-xxxx.r2.dev"
}
```
2. Cài thêm `pip install boto3` và chạy:
```powershell
python epub2audio.py "D:\Sach\DacNhanTam.epub" --r2-upload --sync-pin "MA_PIN_CUA_BAN"
```
Các chương MP3 sẽ tự xuất hiện ngay trong tab **Sách nói** trên iPhone & máy tính!
