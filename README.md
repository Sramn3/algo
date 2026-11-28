# Aazhian Algo - Safari Style PWA Hub & Trading Workspace (algo.aazhian.com)

**Aazhian Enterprises** நிறுவனத்தின் சப்டொமைனான `algo.aazhian.com`-ல் தனிப்பட்ட பயன்பாட்டிற்காக இயங்கும் **Apple Safari பாணியிலான பிரவுசர் ஹப் மற்றும் PWA தளம்**.

---

## 🌟 புதிய வடிவமைப்பு சிறப்பம்சங்கள்:

1. **மேல் பகுதி (Brokers & Web Apps):**
   - **Groww** (`https://groww.in`)
   - **Zerodha Kite** (`https://kite.zerodha.com`)
   - **Dhan HQ** (`https://web.dhan.co`)
   - நீங்கள் விரும்பும் பிற தளங்களைச் சேர்க்க **`+ புதிய தளம் சேர்`** பொத்தான் கடைசியில் வைக்கப்பட்டுள்ளது.

2. **கோடு போட்ட இடைவெளி & கீழ் பகுதி (Custom Trading Apps):**
   - நடுவில் நேர்த்தியான டிவைடர் கோடு உள்ளது.
   - அதன் கீழ் உங்கள் பிரத்யேக அப்ளிகேஷன்கள் தனி கட்டங்களாக உள்ளன:
     - 🪙 **GSRT** (Gold Silver Ratio Trade) -> `algo/gsrt/`
     - 📊 **GSINAV** (Gold Silver Indicative Net Asset Value) -> `algo/gsinav/`

3. **PWA ஆட்டோ-லாகின் (Auto-Bypass in Home Screen):**
   - உங்கள் போனில் **"Add to Home Screen"** கொடுத்து PWA-வாக திறக்கும்போது, பாஸ்வேர்டு கேட்காமல் நேரடியாக உங்கள் சஃபாரி கிரிட்டுக்குச் செல்லும்!
   - சாதாரண பிரவுசரில் திறந்தால் மட்டும் பாதுகாப்புக்காக `1234` பின் கேட்கும்.

---

## 📂 ஃபோல்டர் கட்டமைப்பு (Folder Structure):
```
/Users/sivaramanvelu/development/algo/
├── gsrt/               # Gold Silver Ratio Trade ஆப் ஃபோல்டர்
│   ├── index.html
│   └── manifest.json
├── gsinav/             # Gold Silver Indicative NAV Flutter Web Build
│   ├── index.html
│   ├── main.dart.js
│   └── manifest.json
├── index.html          # பிரதான Safari PWA தளம்
├── app.js              # PWA லாஜிக், Favicon Loader, ஆட்டோ-லாகின்
├── style.css           # Safari Squircle Grid & அனிமேஷன்கள்
└── manifest.json       # மெயின் PWA Manifest
```
