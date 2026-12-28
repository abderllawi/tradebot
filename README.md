# TradeBot — منصة تداول عملات رقمية بالجوال + وكيل ذكاء اصطناعي

تطبيق موبايل (Expo / React Native) + باكند (FastAPI) يتصل بثلاث بورصات: **Binance / OKX / Bybit**، يعرض كل العملات لحظياً، ويشغّل وكيل تداول آلي يحلل ويولّد إشارات استراتيجيات وينفّذ الصفقات (وضع تجريبي Paper أو حقيقي Live بحدود مخاطر صارمة).

> ⚠️ **تحذير**: التداول الحقيقي بأموال حقيقية خطر. ابدأ دائماً بالوضع التجريبي (Paper). استخدم مفاتيح API بصلاحية **تداول فقط** مع **تعطيل السحب (Withdrawals)**. لا تشارك مفاتيحك مع أحد.

## البنية

```
backend/            FastAPI + ccxt + SQLite
  app/config.py     الإعدادات من متغيرات البيئة
  app/crypto.py     تشفير المفاتيح (Fernet AES) + توقيع توكن الدخول (HMAC)
  app/db.py         SQLite: api_keys, agent_config, trades, positions
  app/auth.py       تسجيل الدخول بكلمة مرور + Bearer token
  app/exchanges.py  طبقة ccxt الموحدة (binance/okx/bybit + testnet/sandbox)
  app/indicators.py المؤشرات الفنية + الاستراتيجيات الثلاث
  app/agent.py      حلقة الوكيل: تحليل ← إشارات ← فحص مخاطر ← تنفيذ
  app/main.py       واجهة REST
  tests/            28 اختبار (pytest)

app/                تطبيق الجوال Expo (TypeScript)
  App.tsx           التابات: السوق / الوكيل / المحفظة / المفاتيح + شاشة الدخول
  src/api.ts        عميل fetch موحد مع التوكن
  src/screens/      MarketsScreen, AgentScreen, PortfolioScreen, KeysScreen, LoginScreen
API_CONTRACT.md     عقد الواجهة بين الباكند والتطبيق
```

## التشغيل

### 1) الباكند

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env          # APP_PASSWORD= فارغ = بدون كلمة مرور (وضع مفتوح)
# أو ضع كلمة مرور: APP_PASSWORD="كلمة-سر-قوية"
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --env-file .env
```

- قاعدة البيانات: `backend/data/tradebot.db` (SQLite).
- مفتاح التشفير: يُولَّد تلقائياً في `backend/data/.master_key` (صلاحية 600)، أو ضع `MASTER_KEY` في البيئة. **احتفظ به**، بدونه لا تُفكّ مفاتيح API المخزنة.

### 2) تطبيق الجوال

```bash
cd app
npm install
npx expo start        # امسح QR بتطبيق Expo Go، أو اضغط w للويب
```

- شاشة الدخول: ضع عنوان السيرفر (مثلاً `http://<ip-الجهاز>:8000`) وكلمة المرور.
- على جهاز حقيقي يجب أن يكون السيرفر على نفس الشبكة أو على HTTPS عام (لا تستخدم HTTP في الإنتاج).

### 3) الاختبارات

```bash
cd backend && .venv/bin/python -m pytest -q
cd app && npx tsc --noEmit
```

## المزايا

- **المفاتيح**: قسم داخل التطبيق لإضافة/حذف مفاتيح Binance و OKX و Bybit مع تحقق فوري من الصلاحية، ودعم Testnet (OKX يتطلب Passphrase).
- **السوق**: كل أزواج USDT في البورصة المختارة (376–541 عملة) بأسعار و24 ساعة وتغيّر وحجم، بحث وفلترة، وشاشة عملة فيها تحليل فني.
- **الوكيل الذكي**:
  - ثلاث استراتيجيات: `ema_rsi` (تقاطع EMA + RSI)، `momentum` (اختراق + حجم)، `mean_reversion` (ارتداد من الحافة)، أو `auto` (أفضل إشارة ثقة).
  - فحص أفضل الفرص تلقائياً أو قائمة رموز خاصة.
  - وضع Paper افتراضي، أو Live عبر مفاتيح API.
  - حدود مخاطر: أقصى مبلغ للصفقة، أقصى خسارة يومية (يوقف الوكيل تلقائياً)، أقصى صفقات مفتوحة، Take Profit / Stop Loss، حد أدنى للثقة، فاصل زمني.
  - زر **إيقاف طارئ (Kill)** يوقف الوكيل فوراً.
  - سجل صفقات وأرباح/خسائر ومراكز مفتوحة.
- **المحفظة**: أرصدة كل بورصة (إجمالي/متاح بالأصل + قيمة USDT) وسجل الصفقات.

## أمان

- المفاتيح لا تُخزَّن في التطبيق إطلاقاً؛ ترسل مرة واحدة للسيرفر وتُخزَّن مشفرة بـ Fernet (AES-128-CBC + HMAC).
- المفاتيح تُستدعى فقط من السيرفر عبر ccxt.
- إذا كان `APP_PASSWORD` فارغاً يعمل الباكند بدون كلمة مرور (للاستخدام المحلي فقط). وإن كان محدداً فكل النقاط (ما عدا `/health` و`/auth/login`) تتطلب توكن محمي.
- ملف `.env` و`data/` غير متتبعة في git (.gitignore).
- **قبل الإنتاج**: شغّل خلف HTTPS (reverse proxy)، غيّر `APP_PASSWORD`، وقفل `CORS_ORIGINS` على نطاقك، وفعّل نسخ احتياطي لقاعدة البيانات ومفتاح `.master_key`.

## ملاحظات صريحة

- المؤشرات حسابية محلية (بدون نموذج لغوي خارجي)، لذلك تعمل بلا إنترنت خارجي من البورصة وبدون تكلفة API.
- التداول الفوري (Spot) فقط، شراء/بيع فوري. لا رافعة ولا فيوتشر.
- ربط المنصات يحتاج إنترنت للوصول إلى Binance/OKX/Bybit؛ بعض الدول تحظر Binance.
- التداول الآلي بأموال حقيقية مسؤوليتك القانونية والمالية؛ راجع قوانين بلدك بشأن بورصات العملات الرقمية.

## بناء APK للأندرويد

المتطلبات: JDK 17، Android SDK (platform 37، build-tools 37، NDK 27.1.12297006).

```bash
cd app
npm install
npx expo prebuild --platform android
echo "sdk.dir=$ANDROID_HOME" > android/local.properties
export JAVA_HOME=/path/to/jdk-17
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64
# الناتج: app/build/outputs/apk/release/app-release.apk
```

- APK جاهز مبني: `release/TradeBot-1.0.2.apk` (شامل: arm64-v8a + armeabi-v7a + x86 + x86_64، ~64MB، minSdk 24) — يعمل على الهواتف وBlueStacks/المحاكيات.
- التوقيع حالياً بمفتاح debug (يكفي للتثبيت المباشر). للنشر على Google Play أنشئ keystore خاصاً وعدّل `signingConfigs.release` في `android/app/build.gradle`.
- التطبيق يسمح بـ HTTP لعنوان السيرفر المحلي عبر plugin `app/plugins/withCleartext.js`؛ للإنتاج استخدم HTTPS وأزل هذا الـ plugin.
- التطبيق يحتاج أن يكون الباكند يعمل ومتاحاً من الهاتف (نفس الشبكة أو سيرفر بـ HTTPS).
