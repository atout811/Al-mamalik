# النشر: أول مرة

الخطة: **Northflank** (مجاني، خدمتين شغالين دايمًا) للسيرفر والـ worker، و**Cloudflare Pages** (مجاني) للعميل، و**Supabase** زي ما هو.
مفيش أي سر (مفتاح أو `DATABASE_URL`) يتحط في الريبو. كله بيتحط في لوحات المواقع.

## 0. قبل ما تبدأ

- الاستضافة بتبني من فرع `codex/deploy-playtest` بس. الشغل كله على `main`، والنشر بيتعمل بالأمر ده بعد موافقة هشام:
  `git push origin main:codex/deploy-playtest`. ما تعملش checkout لفرع النشر ولا commit عليه.
- دفعة واحدة في المرة: لو بعتّ دفعتين ورا بعض، Northflank ممكن يبني الأولى ويسيب التانية، والموقع يسبق السيرفر. بعد كل نشر
  اتأكد إن الخدمتين على نفس الـ commit: `gh api repos/atout811/Al-mamalik/deployments --jq '.[0:2][]|.sha,.environment'`.
- جهّز القيم من لوحة Supabase بتاعة مشروع الـ playtest (`sssmxfuakzooxovzkaju`، مش مشروع التطوير `veqnaetalbqvvdzthuew`):
  - `SUPABASE_URL` و `VITE_SUPABASE_URL`: Project Settings → API → Project URL.
  - `VITE_SUPABASE_ANON_KEY`: نفس الصفحة، المفتاح الـ anon/publishable (عادي يظهر في المتصفح).
  - `DATABASE_URL`: Project Settings → Database → Connection string → **Session pooler** (بورت 5432). لا تستعمل الـ direct لأنه IPv6 بس.

## 1. مفاتيح الإشعارات (VAPID)

نفّذ مرة واحدة على جهازك:

```powershell
npx web-push generate-vapid-keys
```

هتاخد Public وPrivate. هيتحطوا في Northflank (الخطوة 2): `VAPID_PUBLIC_KEY` في السيرفر والـ worker، و`VAPID_PRIVATE_KEY` و`VAPID_SUBJECT` (مثلًا `mailto:بريدك`) في الـ worker (والأحسن في الاتنين).
لو سبتهم فاضيين الإشعارات بتتقفل بس واللعبة شغالة.

## 2. Northflank

1. اعمل حساب → **Create project** (اختار Sandbox المجاني ومنطقة قريبة، مثلًا أوروبا).
2. من Project → **Add new service → Combined service** → اربط GitHub واختار الريبو والفرع.
3. **الخدمة الأولى: `server`**
   - Build: **Dockerfile**، المسار `/Dockerfile`، السياق `/`.
   - Build argument: `SERVICE=server`.
   - Runtime environment variables: `SERVICE=server`, `DATABASE_URL`, `SUPABASE_URL`, `VAPID_PUBLIC_KEY`, `APP_URL`, `CORS_ORIGINS`.
   - Ports: بورت `3000`، بروتوكول HTTP، **Public**. Northflank بيدّيك رابط زي `https://....code.run`.
   - Health check (اختياري): HTTP على `/health`.
4. **الخدمة التانية: `worker`** (نفس الريبو)
   - نفس الـ Dockerfile، Build argument: `SERVICE=worker`.
   - Env: `SERVICE=worker`, `DATABASE_URL`, `SUPABASE_URL`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
   - **من غير أي بورت** (مش محتاج رابط).
5. القيم دي بتتلصق في: الخدمة → **Environment** → **Add variable** (علّم السرّي منها Secret).
   - `APP_URL` = رابط Cloudflare Pages بدون `/` في الآخر (بتجيبه في الخطوة 3، فارجع املاه بعدها).
   - `CORS_ORIGINS` = نفس الرابط (ممكن أكتر من رابط بينهم فاصلة).
6. الـ worker لازم يفضل شغال 24/7 وإلا المعارك والبناء مش هتخلص في معادها.

## 3. Cloudflare Pages

1. Workers & Pages → **Create → Pages → Connect to Git** → الريبو.
2. الإعدادات:
   - Build command: `pnpm install --frozen-lockfile && pnpm --filter @mamalik/client build`
   - Build output directory: `apps/client/dist`
   - Root directory: سيبه فاضي (جذر الريبو).
   - Environment variable: `NODE_VERSION` = `22`.
3. Environment variables (Production):
   - `VITE_API_URL` = رابط Northflank للسيرفر (بدون `/` في الآخر).
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. ملف `_redirects` موجود في الريبو، فالروابط العميقة وروابط المشاركة (`/s/...`) شغالة.
   لينك المشاركة نفسه بيروح للسيرفر (`VITE_API_URL/s/...`) وبعدين بيحوّل على `APP_URL`.
5. بعد أول build انسخ الرابط (`https://xxx.pages.dev`) وارجع حطه في `APP_URL` و`CORS_ORIGINS` في السيرفر، وأعد تشغيل الخدمة.

## 4. Supabase

**الجداول:** أول مرة: `supabase/apply-v2-live.sql` في SQL Editor. وبعده (أو بعد أي migration جديد): `supabase/apply-live-catchup.sql`.
الملف ده آمن لو اتشغّل أكتر من مرة، ولازم يتشغّل **قبل** ما السيرفر الجديد يتنشر، وإلا البناء والتدريب هيرجعوا 500.

Authentication → **URL Configuration**:

- **Site URL** = رابط Pages.
- **Redirect URLs** = رابط Pages (وكمان `https://xxx.pages.dev/**` لو حابب).
  من غير ده رابط الدخول (magic link) هيرجّعك على localhost.

## 5. اختبار بعد النشر

- [ ] `https://رابط-السيرفر/health` بيرد `{"ok":true,...}`.
- [ ] افتح رابط Pages، اكتب إيميلك، الرابط وصل، دخلت.
- [ ] اعمل غرفة وموسم، وتأكد إن الخريطة بتتحمل (لو بتفشل: CORS_ORIGINS غلط).
- [ ] أندرويد: افتح من Chrome، اسمح بالإشعارات، وتأكد إن إشعار وصل.
- [ ] آيفون (iOS 16.4+): Safari → مشاركة → **Add to Home Screen**، افتح اللعبة من الأيقونة، وبعدين اسمح بالإشعارات (مش بتشتغل من Safari العادي).
- [ ] اعمل لينك مشاركة لمعركة وافتحه من WhatsApp.
- [ ] شوف لوج الـ worker في Northflank: لازم تلاقي `worker: polling every 10s`.

## 6. لو خدمة Northflank المجانية نامت أو وقفت

الـ worker لازم يفضل صاحي. لو لقيته بيوقف:

- انقل السيرفر والـ worker على **Render** (خدمة ويب + background worker، أو ويب واحدة تشغّل الاتنين).
- وخدمة Render المجانية بتنام بعد شوية خمول، فخلّيها صاحية بـ **`pg_cron`** في Supabase بتعمل ping على `/health` كل 10 دقايق (باستخدام إضافة `pg_net`، `net.http_get` من job بـ `cron.schedule`).
- ده مش متنفّذ في الريبو، نعمله لو احتجناه.
