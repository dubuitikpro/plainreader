@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
cd /d "%~dp0"

echo ========================================================
echo   PlainReader - CHUYEN EPUB / PDF SANG SACH NOI MP3
echo ========================================================
echo.

where python >nul 2>&1
if errorlevel 1 (
    echo [LOI] Khong tim thay Python trong PATH. Hay cai Python 3 truoc.
    pause
    exit /b 1
)

python -c "import edge_tts" >nul 2>&1
if errorlevel 1 (
    echo [CAIDAT] Dang cai thu vien edge-tts va pypdf lan dau...
    python -m pip install --upgrade edge-tts pypdf
    if errorlevel 1 (
        echo [LOI] Khong the cai edge-tts / pypdf.
        pause
        exit /b 1
    )
) else (
    python -c "import pypdf" >nul 2>&1
    if errorlevel 1 (
        python -m pip install pypdf
    )
)

set "INPUT_FILE=%~1"
if "%INPUT_FILE%"=="" (
    set /p INPUT_FILE="Keo tha file .epub hoac .pdf vao day roi nhan Enter: "
)
set "INPUT_FILE=%INPUT_FILE:"=%"

if "%INPUT_FILE%"=="" (
    echo Ban chua chon file nao.
    pause
    exit /b 1
)

echo.
echo Chon giong doc AI:
echo   1. Hoai My (Nu Mien Bac - Mac dinh)
echo   2. Nam Minh (Nam Mien Bac)
echo   3. Andrew (Tieng Anh Da Ngu)
set /p VOICE_CHOICE="Nhap so (1-3, Enter = 1): "
set "VOICE=vi-VN-HoaiMyNeural"
if "%VOICE_CHOICE%"=="2" set "VOICE=vi-VN-NamMinhNeural"
if "%VOICE_CHOICE%"=="3" set "VOICE=en-US-AndrewMultilingualNeural"

echo.
set /p RATE_INPUT="Toc do doc (Enter = 1.0x, hoac 1.15x / 1.25x / +15%%): "
if "%RATE_INPUT%"=="" set "RATE_INPUT=+0%%"

echo.
echo Dang chay chuyen doi... Vui long doi.
python "%~dp0epub2audio.py" "%INPUT_FILE%" --voice "%VOICE%" --rate "%RATE_INPUT%"

if errorlevel 1 (
    echo.
    echo [LOI] Qua trinh chuyen doi gap su co.
    pause
    exit /b 1
)

echo.
echo Thanh cong! Mo thu muc output...
if exist "%~dp0output" start "" "%~dp0output"
pause
