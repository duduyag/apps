# Patient Call

Two Guition JC3636W518V2 round touch screens (ESP32-S3, 360x360): operating room and front desk.
They talk directly over ESP-NOW, no Wi-Fi network needed. Same firmware on both; role, language and orientation are chosen on the screen.

- `PatientCall/` firmware (`logic.h` protocol, `ui.h` renderer, `panel_v2.h` screen setup, `labels.h` generated)
- `tools/make_labels.py` renders all Hebrew/English texts to `labels.h` (needs Pillow and python-bidi)
- `test/sim.cpp` simulates both units with lost messages and draws every screen: `mkdir -p out && g++ -O2 -o sim sim.cpp && ./sim` inside `test/`
- `installer/` Windows installer scripts. The ready installer is `downloads/PatientCall.zip`

Build: arduino-esp32 3.1.1, GFX Library for Arduino 1.7.0
`arduino-cli compile --fqbn "esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M,FlashMode=qio,USBMode=hwcdc,CDCOnBoot=cdc,PartitionScheme=app3M_fat9M_16MB" PatientCall`

Screen setup values come from ESPHome's mipi_spi driver. Font: Rubik (SIL OFL).
