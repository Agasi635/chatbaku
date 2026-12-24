# ChatBaku

Sadə real-vaxt söhbət tətbiqi: qeydiyyat, giriş, ümumi otaqlar və şəxsi mesajlar.

## Lokal işə salmaq

1. Node.js 22 quraşdırın.
2. Layihə qovluğunda `npm install` işlədin.
3. `npm start` işlədin.
4. Brauzerdə `http://localhost:3000` açın.

## Railway yerləşdirməsi

Railway servisində:

- Source: bu GitHub repozitoriyası
- Root Directory: `/chatbaku_project` (əgər `package.json` və `server.js` bu qovluqdadırsa)
- Build Command: `npm install`
- Start Command: `npm start`
- Website type: `Server`

Variables bölməsində:

- `SESSION_SECRET`: uzun, təsadüfi məxfi dəyər
- `DB_PATH`: `/data/chatbaku.sqlite`
- `NODE_ENV`: `production`

Railway-də Volume yaradın və mount path olaraq `/data` seçin. DB_PATH yalnız Volume qoşulduqdan sonra `/data/chatbaku.sqlite` olmalıdır.

## Vacib qeydlər

- Bu starter versiyada sessiyalar Express-in standart MemoryStore yaddaşında saxlanılır. İstehsal istifadəsi üçün davamlı session store əlavə edilməlidir.
- Bir neçə server instansı üçün Socket.IO adapteri və ortaq sessiya yaddaşı lazımdır.
- İctimai istifadədən əvvəl HTTPS, rate limiting, spam qoruması, moderasiya və məxfilik qaydaları əlavə edilməlidir.
