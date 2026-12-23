# ChatBaku

## Daxildir
- Mobilə uyğun, kənar menyusu bağlı başlayan söhbət interfeysi
- Qeydiyyat və giriş
- Ümumi və tematik otaqlarda canlı mesajlar
- Şəxsi mesajlar
- JPG, PNG, GIF və WEBP şəkil göndərilməsi (maksimum 5 MB)
- YouTube, youtu.be, Shorts və embed linklərinin söhbətdə video pleyer kimi göstərilməsi

## Railway yeniləməsi
1. GitHub-da `chatbaku_project` qovluğundakı faylları bu versiyadakı fayllarla əvəz edin.
2. Railway service üçün Root Directory `/chatbaku_project` qalsın.
3. `package.json` dəyişdiyi üçün yeni deploy zamanı `multer` paketi quraşdırılacaq.
4. Railway-də Volume qoşun və mount path `/app/data` seçin.
5. Variables əlavə edin:
   - `DB_PATH=/app/data/chatbaku.sqlite`
   - `UPLOAD_DIR=/app/data/uploads`
   - `SESSION_SECRET` üçün uzun, təsadüfi gizli dəyər
6. Yenidən deploy edin.

Şəkillərin deploy-dan sonra itməməsi üçün `UPLOAD_DIR` mütləq persistent Volume daxilində olmalıdır. Bu kod başlanğıc versiyadır; geniş ictimai istifadədən əvvəl session store, rate limit, moderasiya, şikayət/bloklama, backup və təhlükəsizlik yoxlamaları əlavə olunmalıdır.
