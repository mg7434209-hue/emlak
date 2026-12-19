"""QR üreticisini BAĞIMSIZ bir çözücüyle denetler (yalnız geliştirme; depoya bağımlılık eklemez).
Kurulum (geçici sanal ortam):  python3 -m venv /tmp/qrv && /tmp/qrv/bin/pip install zxing-cpp numpy opencv-python-headless
Kullanım: python -I tools/qr-dogrula.py <pgm klasörü> <adres listesi.json>   (tests/qr.test.js çağırır: QR_DECODER_PY=/tmp/qrv/bin/python)
Çıkış kodu 0 = zxing-cpp her kodu aynı metne çözdü."""
import sys, json
import numpy as np, zxingcpp
urls = json.load(open(sys.argv[2], encoding="utf8"))
bad = 0
for i, u in enumerate(urls):
    raw = open(f"{sys.argv[1]}/{i}.pgm", "rb").read()
    hdr, rest = raw.split(b"\n255\n", 1)
    w = int(hdr.split(b"\n")[1].split()[0])
    img = np.frombuffer(rest, dtype=np.uint8).reshape(w, w)
    r = zxingcpp.read_barcodes(img)
    ok = bool(r) and r[0].text == u
    bad += 0 if ok else 1
    print(("ok  " if ok else "HATA"), i, len(u.encode("utf8")), "bayt")
sys.exit(1 if bad else 0)
