# ChatBaku — real-time başlanğıc layihəsi

## Kompüterdə işə salmaq
1. Node.js 20 və ya daha yeni versiyanı quraşdırın.
2. Bu qovluqda terminal açın.
3. `npm install`
4. `.env.example` faylının surətini `.env` adı ilə yaradın və `SESSION_SECRET` dəyərini uzun, təsadüfi mətnlə əvəz edin.
5. `npm start`
6. Brauzerdə `http://localhost:3000` açın.

## Hazır olanlar
- Qeydiyyat və giriş (bcrypt ilə şifrələrin heşlənməsi)
- Ümumi və tematik otaqlarda Socket.IO canlı mesajları
- İstifadəçilər siyahısı
- Şəxsi mesajların serverdə saxlanması və qarşı tərəfə göndərilməsi
- SQLite verilənlər bazası

## İstehsala çıxarmazdan əvvəl vacib işlər
Bu başlanğıc versiya prototipdir, ictimai istifadəyə hazır deyil. HTTPS və secure cookie, davamlı session store, rate limiting, CSRF müdafiəsi, mesaj/istifadəçi moderasiyası, bloklama və şikayət sistemi, admin rolları, ehtiyat nüsxələr, məxfilik qaydaları və təhlükəsizlik testləri əlavə edilməlidir. `SESSION_SECRET` mütləq dəyişdirilməlidir. SQLite faylı diskdə qalıcı saxlanılan hostinq tələb edir.


## Railway-də pulsuz sınaq yerləşdirməsi
1. Layihəni GitHub repository-yə yükləyin.
2. Railway hesabı yaradıb GitHub repository-dən yeni project deploy edin.
3. Service Settings bölməsində Start Command `npm start` olsun.
4. Service-ə Volume əlavə edin və mount path-i `/app/data` seçin.
5. Variables bölməsində `DB_PATH=/app/data/chatbaku.sqlite` və uzun təsadüfi `SESSION_SECRET` əlavə edin.
6. Deploy tamamlandıqda Railway-in verdiyi public domain-i açın.

Railway Free planında aylıq istifadə krediti və resurs limitləri var; servis boş qalanda yuxuya gedə bilər. İstifadə həddi bitərsə servis növbəti billing dövrünə qədər dayana bilər. Həqiqi ictimai istifadədən əvvəl davamlı hostinq, təhlükəsizlik və məlumat ehtiyat nüsxəsi planı qurulmalıdır.
