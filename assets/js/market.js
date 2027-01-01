/* MC工具箱 · 市场 (MC Toolbox · Market)
   联网功能：从 catalog.json 拉当前上架内容，所有版本共用同一份目录。（Online feature: pulls the current catalogue from catalog.json; every version shares one catalogue.）
   - 低于 minApp 的条目不显示；maxApp 有值时高于它的也不显示（- entries below minApp are hidden; when maxApp is set, entries above it are hidden too）
   - 失败分七类，文案按真实原因给出（无网络 / 超时 / DNS / HTTP / 解析 / 空目录 / 无兼容项）（- failures fall into seven classes and the message names the real cause (offline / timeout / DNS / HTTP / parse / empty catalogue / nothing compatible)）
   - 全部免费，直接下载；封面与截图用 PNG，不用代码画（- all free and downloaded directly; covers and screenshots are PNG, never drawn in code）
   - 五分制评分：编辑推荐分 + 本机评分，评分越高在「推荐」里越靠前（- five-point score: editorial score plus local rating; higher scores rank earlier under Recommended）
   - 界面文案 33 种语言，缺哪种就退回英文（en_US）（- UI copy in 33 languages, falling back to English (en_US) where missing） */
(function () {
  'use strict';

  var VER = '1.2.9.7-beta3';
  var TIMEOUT = 8000;
  // 四个源依次尝试。第一个是 jsDelivr（走 GitHub 的 main 分支，国内相对可达， (Four sources are tried in order. The first is jsDelivr (serving the repo's main branch, reasonably reachable in China,)
  // 带 CORS）；第二个是主站，同源时最快；第三个是 GitHub Pages 镜像；最后是 raw。 (with CORS); the second is the main site (fastest when same-origin); the third is a GitHub Pages mirror; last is raw.)
  // 目录里的 file/cover/shots 都是相对路径，跟着命中的源一起解析。 (Paths such as file/cover/shots in the catalogue are relative and resolve against the source that answered.)
  var SOURCES = [
    'https://cdn.jsdelivr.net/gh/fsssea/mc-toolbox@main/market/catalog.json',
    'https://mctoolbox.pages.dev/market/catalog.json',
    'https://fsssea.github.io/mc-toolbox/market/catalog.json',
    'https://raw.githubusercontent.com/fsssea/mc-toolbox/main/market/catalog.json'
  ];
  var K_RATE = 'mctMktRateV1', K_DL = 'mctMktDlV1', K_SRC = 'mctMktSrcV1';
  // 上次成功的源放最前，避免每次都先撞一鼻子灰 (The last successful source goes first so every run does not start by hitting a wall)
  try {
    var lastOk = localStorage.getItem(K_SRC);
    if (lastOk) {
      var i0 = SOURCES.indexOf(lastOk);
      if (i0 > 0) { SOURCES.splice(i0, 1); SOURCES.unshift(lastOk); }
    }
  } catch (e) { }

  // 调试：?mkt=<catalog 地址> 可指定单源，用于验证各种失败分支 (Debug: ?mkt=<catalogue URL> pins a single source, handy for exercising failure branches)
  var dbg = (location.search.match(/[?&]mkt=([^&]+)/) || [])[1];
  if (dbg) SOURCES = [decodeURIComponent(dbg)];

  var KEYS = ['title', 'sub', 'all', 'ext', 'data', 'asset', 'dl', 'free', 'norate', 'fail', 'retry',
    'offline', 'timeout', 'dns', 'net', 'http', 'parse', 'empty', 'nocompat', 'search', 'close',
    'updated', 'mine', 'editor', 'detail', 'compat', 'sha', 'by', 'sortTop', 'sortNew'];

  var UI = {
    "zh_CN": ['市场', '免费下载 · 装完就能用', '全部', '扩展', '数据', '资源', '下载', '免费', '暂无评分', '加载失败', '重试', '没有联网', '连接超时', '域名解析失败', '无法连接服务器', '服务器返回错误', '返回内容无法解析', '市场暂无内容', '没有兼容当前版本的条目', '搜索', '关闭', '更新于', '我的评分', '编辑推荐', '详情', '兼容', '校验值', '作者', '推荐', '最新'],
    "zh_TW": ['市場', '免費下載 · 裝完即可用', '全部', '擴充', '資料', '資源', '下載', '免費', '尚無評分', '載入失敗', '重試', '沒有連線', '連線逾時', '網域解析失敗', '無法連線伺服器', '伺服器回傳錯誤', '回傳內容無法解析', '市場尚無內容', '沒有相容目前版本的項目', '搜尋', '關閉', '更新於', '我的評分', '編輯推薦', '詳情', '相容', '校驗值', '作者', '推薦', '最新'],
    "en_US": ['Market', 'Free downloads, ready to use', 'All', 'Extensions', 'Data', 'Assets', 'Download', 'Free', 'No rating yet', 'Couldn\'t load', 'Retry', 'No network', 'Timed out', 'DNS lookup failed', 'Server unreachable', 'Server error', 'Bad response', 'Market is empty', 'Nothing compatible with this version', 'Search', 'Close', 'Updated', 'Your rating', 'Editor\'s pick', 'Details', 'Compatible', 'SHA-256', 'By', 'Top picks', 'Newest'],
    "en_GB": ['Market', 'Free downloads, ready to use', 'All', 'Extensions', 'Data', 'Assets', 'Download', 'Free', 'No rating yet', 'Couldn\'t load', 'Retry', 'No network', 'Timed out', 'DNS lookup failed', 'Server unreachable', 'Server error', 'Bad response', 'Market is empty', 'Nothing compatible with this version', 'Search', 'Close', 'Updated', 'Your rating', 'Editor\'s pick', 'Details', 'Compatible', 'SHA-256', 'By', 'Top picks', 'Newest'],
    "ja_JP": ['マーケット', '無料ダウンロード・すぐ使える', 'すべて', '拡張', 'データ', '素材', 'ダウンロード', '無料', '評価なし', '読み込み失敗', '再試行', 'ネットワークなし', 'タイムアウト', '名前解決に失敗', 'サーバーに接続できません', 'サーバーエラー', '応答を解釈できません', 'マーケットは空です', 'このバージョンに対応する項目がありません', '検索', '閉じる', '更新', '評価（この端末）', '編集部おすすめ', '詳細', '対応', 'チェックサム', '作者', 'おすすめ', '新着'],
    "ko_KR": ['마켓', '무료 다운로드, 바로 사용', '전체', '확장', '데이터', '자료', '다운로드', '무료', '평가 없음', '불러오지 못했습니다', '다시 시도', '네트워크 없음', '시간 초과', '주소 확인 실패', '서버에 연결할 수 없음', '서버 오류', '응답을 해석할 수 없음', '마켓이 비어 있습니다', '이 버전과 호환되는 항목이 없습니다', '검색', '닫기', '업데이트', '평가(이 기기)', '편집자 추천', '상세', '호환', '체크섬', '제작', '추천', '최신'],
    "de_DE": ['Markt', 'Kostenlos, sofort nutzbar', 'Alle', 'Erweiterungen', 'Daten', 'Material', 'Herunterladen', 'Kostenlos', 'Noch keine Bewertung', 'Laden fehlgeschlagen', 'Erneut', 'Kein Netzwerk', 'Zeitüberschreitung', 'DNS fehlgeschlagen', 'Server nicht erreichbar', 'Serverfehler', 'Antwort unlesbar', 'Markt ist leer', 'Nichts für diese Version', 'Suchen', 'Schließen', 'Aktualisiert', 'Deine Bewertung', 'Empfehlung der Redaktion', 'Details', 'Kompatibel', 'Prüfsumme', 'Von', 'Empfohlen', 'Neu'],
    "fr_FR": ['Marché', 'Téléchargements gratuits, prêts à l\'emploi', 'Tout', 'Extensions', 'Données', 'Ressources', 'Télécharger', 'Gratuit', 'Pas encore de note', 'Échec du chargement', 'Réessayer', 'Pas de réseau', 'Délai dépassé', 'DNS en échec', 'Serveur injoignable', 'Erreur du serveur', 'Réponse illisible', 'Le marché est vide', 'Rien de compatible avec cette version', 'Rechercher', 'Fermer', 'Mis à jour', 'Votre note', 'Choix de la rédaction', 'Détails', 'Compatible', 'Somme de contrôle', 'Par', 'Recommandés', 'Récents'],
    "es_ES": ['Mercado', 'Descargas gratis, listas para usar', 'Todo', 'Extensiones', 'Datos', 'Recursos', 'Descargar', 'Gratis', 'Aún sin valorar', 'No se pudo cargar', 'Reintentar', 'Sin red', 'Tiempo agotado', 'Fallo de DNS', 'Servidor inaccesible', 'Error del servidor', 'Respuesta ilegible', 'El mercado está vacío', 'Nada compatible con esta versión', 'Buscar', 'Cerrar', 'Actualizado', 'Tu valoración', 'Selección del editor', 'Detalles', 'Compatible', 'Suma de verificación', 'Por', 'Recomendados', 'Recientes'],
    "es_MX": ['Mercado', 'Descargas gratis, listas para usar', 'Todo', 'Extensiones', 'Datos', 'Recursos', 'Descargar', 'Gratis', 'Aún sin valorar', 'No se pudo cargar', 'Reintentar', 'Sin red', 'Tiempo agotado', 'Fallo de DNS', 'Servidor inaccesible', 'Error del servidor', 'Respuesta ilegible', 'El mercado está vacío', 'Nada compatible con esta versión', 'Buscar', 'Cerrar', 'Actualizado', 'Tu valoración', 'Selección del editor', 'Detalles', 'Compatible', 'Suma de verificación', 'Por', 'Recomendados', 'Recientes'],
    "it_IT": ['Mercato', 'Download gratuiti, pronti all\'uso', 'Tutto', 'Estensioni', 'Dati', 'Risorse', 'Scarica', 'Gratis', 'Ancora nessun voto', 'Caricamento non riuscito', 'Riprova', 'Nessuna rete', 'Tempo scaduto', 'DNS non risolto', 'Server non raggiungibile', 'Errore del server', 'Risposta illeggibile', 'Il mercato è vuoto', 'Niente di compatibile con questa versione', 'Cerca', 'Chiudi', 'Aggiornato', 'Il tuo voto', 'Scelta della redazione', 'Dettagli', 'Compatibile', 'Checksum', 'Di', 'Consigliati', 'Recenti'],
    "pt_BR": ['Mercado', 'Downloads grátis, prontos para usar', 'Tudo', 'Extensões', 'Dados', 'Recursos', 'Baixar', 'Grátis', 'Ainda sem nota', 'Falha ao carregar', 'Tentar de novo', 'Sem rede', 'Tempo esgotado', 'Falha de DNS', 'Servidor inacessível', 'Erro do servidor', 'Resposta ilegível', 'O mercado está vazio', 'Nada compatível com esta versão', 'Pesquisar', 'Fechar', 'Atualizado', 'Sua nota', 'Escolha da equipe', 'Detalhes', 'Compatível', 'Checksum', 'Por', 'Recomendados', 'Recentes'],
    "pt_PT": ['Mercado', 'Transferências gratuitas, prontas a usar', 'Tudo', 'Extensões', 'Dados', 'Recursos', 'Transferir', 'Grátis', 'Ainda sem avaliação', 'Falha ao carregar', 'Tentar novamente', 'Sem rede', 'Tempo excedido', 'Falha de DNS', 'Servidor inacessível', 'Erro do servidor', 'Resposta ilegível', 'O mercado está vazio', 'Nada compatível com esta versão', 'Pesquisar', 'Fechar', 'Atualizado', 'A sua avaliação', 'Escolha da equipa', 'Detalhes', 'Compatível', 'Soma de verificação', 'Por', 'Recomendados', 'Recentes'],
    "ru_RU": ['Магазин', 'Бесплатно, готово к работе', 'Все', 'Расширения', 'Данные', 'Материалы', 'Скачать', 'Бесплатно', 'Пока нет оценок', 'Не удалось загрузить', 'Повторить', 'Нет сети', 'Истекло время', 'Сбой DNS', 'Сервер недоступен', 'Ошибка сервера', 'Непонятный ответ', 'Магазин пуст', 'Нет совместимых с этой версией', 'Поиск', 'Закрыть', 'Обновлено', 'Ваша оценка', 'Выбор редакции', 'Подробнее', 'Совместимо', 'Контрольная сумма', 'Автор', 'Рекомендуем', 'Новые'],
    "uk_UA": ['Магазин', 'Безкоштовно, готово до роботи', 'Усі', 'Розширення', 'Дані', 'Матеріали', 'Завантажити', 'Безкоштовно', 'Ще немає оцінок', 'Не вдалося завантажити', 'Повторити', 'Немає мережі', 'Час вичерпано', 'Збій DNS', 'Сервер недоступний', 'Помилка сервера', 'Незрозуміла відповідь', 'Магазин порожній', 'Немає сумісних із цією версією', 'Пошук', 'Закрити', 'Оновлено', 'Ваша оцінка', 'Вибір редакції', 'Докладніше', 'Сумісно', 'Контрольна сума', 'Автор', 'Рекомендуємо', 'Нові'],
    "pl_PL": ['Sklep', 'Darmowe, gotowe do użycia', 'Wszystko', 'Rozszerzenia', 'Dane', 'Materiały', 'Pobierz', 'Bezpłatne', 'Brak oceny', 'Nie udało się wczytać', 'Spróbuj ponownie', 'Brak sieci', 'Przekroczono czas', 'Błąd DNS', 'Serwer nieosiągalny', 'Błąd serwera', 'Nieczytelna odpowiedź', 'Sklep jest pusty', 'Brak zgodnych z tą wersją', 'Szukaj', 'Zamknij', 'Zaktualizowano', 'Twoja ocena', 'Wybór redakcji', 'Szczegóły', 'Zgodne', 'Suma kontrolna', 'Autor', 'Polecane', 'Najnowsze'],
    "nl_NL": ['Markt', 'Gratis downloads, direct bruikbaar', 'Alles', 'Uitbreidingen', 'Gegevens', 'Materialen', 'Downloaden', 'Gratis', 'Nog geen beoordeling', 'Laden mislukt', 'Opnieuw', 'Geen netwerk', 'Time-out', 'DNS mislukt', 'Server onbereikbaar', 'Serverfout', 'Onleesbaar antwoord', 'De markt is leeg', 'Niets compatibel met deze versie', 'Zoeken', 'Sluiten', 'Bijgewerkt', 'Jouw beoordeling', 'Keuze van de redactie', 'Details', 'Compatibel', 'Controlesom', 'Door', 'Aanbevolen', 'Nieuw'],
    "sv_SE": ['Marknad', 'Gratis nedladdningar, klara att använda', 'Alla', 'Tillägg', 'Data', 'Material', 'Ladda ner', 'Gratis', 'Inget betyg än', 'Kunde inte ladda', 'Försök igen', 'Inget nätverk', 'Tidsgräns nådd', 'DNS misslyckades', 'Servern nås inte', 'Serverfel', 'Oläsbart svar', 'Marknaden är tom', 'Inget som passar den här versionen', 'Sök', 'Stäng', 'Uppdaterad', 'Ditt betyg', 'Redaktionens val', 'Detaljer', 'Kompatibel', 'Kontrollsumma', 'Av', 'Rekommenderat', 'Nyast'],
    "da_DK": ['Marked', 'Gratis downloads, klar til brug', 'Alle', 'Udvidelser', 'Data', 'Materialer', 'Download', 'Gratis', 'Ingen vurdering endnu', 'Kunne ikke indlæse', 'Prøv igen', 'Intet netværk', 'Tidsudløb', 'DNS fejlede', 'Serveren kan ikke nås', 'Serverfejl', 'Ulæseligt svar', 'Markedet er tomt', 'Intet kompatibelt med denne version', 'Søg', 'Luk', 'Opdateret', 'Din vurdering', 'Redaktionens valg', 'Detaljer', 'Kompatibel', 'Kontrolsum', 'Af', 'Anbefalet', 'Nyeste'],
    "nb_NO": ['Marked', 'Gratis nedlastinger, klare til bruk', 'Alle', 'Utvidelser', 'Data', 'Materialer', 'Last ned', 'Gratis', 'Ingen vurdering ennå', 'Kunne ikke laste', 'Prøv igjen', 'Ingen nettverk', 'Tidsavbrudd', 'DNS feilet', 'Serveren kan ikke nås', 'Serverfeil', 'Uleselig svar', 'Markedet er tomt', 'Ingenting som passer denne versjonen', 'Søk', 'Lukk', 'Oppdatert', 'Din vurdering', 'Redaksjonens valg', 'Detaljer', 'Kompatibel', 'Kontrollsum', 'Av', 'Anbefalt', 'Nyeste'],
    "fi_FI": ['Markkina', 'Ilmaiset lataukset, heti käyttöön', 'Kaikki', 'Laajennukset', 'Tiedot', 'Materiaalit', 'Lataa', 'Ilmainen', 'Ei vielä arviota', 'Lataus epäonnistui', 'Yritä uudelleen', 'Ei verkkoa', 'Aikakatkaisu', 'DNS-virhe', 'Palvelimeen ei saa yhteyttä', 'Palvelinvirhe', 'Lukukelvoton vastaus', 'Markkina on tyhjä', 'Ei tälle versiolle sopivaa', 'Haku', 'Sulje', 'Päivitetty', 'Arviosi', 'Toimituksen valinta', 'Tiedot', 'Yhteensopiva', 'Tarkistussumma', 'Tekijä', 'Suositellut', 'Uusimmat'],
    "cs_CZ": ['Tržiště', 'Zdarma, hned použitelné', 'Vše', 'Rozšíření', 'Data', 'Materiály', 'Stáhnout', 'Zdarma', 'Zatím bez hodnocení', 'Načtení selhalo', 'Zkusit znovu', 'Bez sítě', 'Vypršel čas', 'Selhalo DNS', 'Server nedostupný', 'Chyba serveru', 'Nečitelná odpověď', 'Tržiště je prázdné', 'Nic pro tuto verzi', 'Hledat', 'Zavřít', 'Aktualizováno', 'Vaše hodnocení', 'Volba redakce', 'Podrobnosti', 'Kompatibilní', 'Kontrolní součet', 'Autor', 'Doporučené', 'Nejnovější'],
    "hu_HU": ['Piactér', 'Ingyenes, azonnal használható', 'Mind', 'Bővítmények', 'Adatok', 'Anyagok', 'Letöltés', 'Ingyenes', 'Még nincs értékelés', 'Nem sikerült betölteni', 'Újra', 'Nincs hálózat', 'Időtúllépés', 'DNS hiba', 'A szerver nem érhető el', 'Szerverhiba', 'Olvashatatlan válasz', 'A piactér üres', 'Semmi sem kompatibilis ezzel a verzióval', 'Keresés', 'Bezárás', 'Frissítve', 'Az Ön értékelése', 'Szerkesztői ajánlat', 'Részletek', 'Kompatibilis', 'Ellenőrzőösszeg', 'Szerző', 'Ajánlott', 'Legújabb'],
    "ro_RO": ['Magazin', 'Descărcări gratuite, gata de folosit', 'Toate', 'Extensii', 'Date', 'Resurse', 'Descarcă', 'Gratuit', 'Încă nicio evaluare', 'Încărcarea a eșuat', 'Reîncearcă', 'Fără rețea', 'Timp expirat', 'DNS eșuat', 'Server inaccesibil', 'Eroare de server', 'Răspuns ilizibil', 'Magazinul este gol', 'Nimic compatibil cu această versiune', 'Caută', 'Închide', 'Actualizat', 'Evaluarea ta', 'Alegerea redacției', 'Detalii', 'Compatibil', 'Sumă de control', 'De', 'Recomandate', 'Cele mai noi'],
    "el_GR": ['Αγορά', 'Δωρεάν, έτοιμα για χρήση', 'Όλα', 'Επεκτάσεις', 'Δεδομένα', 'Υλικά', 'Λήψη', 'Δωρεάν', 'Χωρίς αξιολόγηση ακόμη', 'Η φόρτωση απέτυχε', 'Δοκιμή ξανά', 'Χωρίς δίκτυο', 'Έληξε ο χρόνος', 'Αποτυχία DNS', 'Ο διακομιστής δεν είναι προσβάσιμος', 'Σφάλμα διακομιστή', 'Μη αναγνώσιμη απάντηση', 'Η αγορά είναι άδεια', 'Τίποτα συμβατό με αυτή την έκδοση', 'Αναζήτηση', 'Κλείσιμο', 'Ενημερώθηκε', 'Η αξιολόγησή σας', 'Επιλογή σύνταξης', 'Λεπτομέρειες', 'Συμβατό', 'Άθροισμα ελέγχου', 'Από', 'Προτεινόμενα', 'Νεότερα'],
    "tr_TR": ['Pazar', 'Ücretsiz, kullanıma hazır', 'Tümü', 'Uzantılar', 'Veri', 'Kaynaklar', 'İndir', 'Ücretsiz', 'Henüz puan yok', 'Yüklenemedi', 'Yeniden dene', 'Ağ yok', 'Zaman aşımı', 'DNS hatası', 'Sunucuya ulaşılamıyor', 'Sunucu hatası', 'Okunamayan yanıt', 'Pazar boş', 'Bu sürümle uyumlu bir şey yok', 'Ara', 'Kapat', 'Güncellendi', 'Puanınız', 'Editör seçimi', 'Ayrıntılar', 'Uyumlu', 'Sağlama toplamı', 'Yapan', 'Önerilenler', 'En yeni'],
    "bg_BG": ['Пазар', 'Безплатно, готово за употреба', 'Всички', 'Разширения', 'Данни', 'Ресурси', 'Изтегли', 'Безплатно', 'Още без оценка', 'Зареждането не успя', 'Опитай пак', 'Няма мрежа', 'Изтече времето', 'DNS грешка', 'Сървърът е недостъпен', 'Сървърна грешка', 'Нечетим отговор', 'Пазарът е празен', 'Няма съвместими с тази версия', 'Търсене', 'Затвори', 'Обновено', 'Вашата оценка', 'Избор на редакцията', 'Подробности', 'Съвместимо', 'Контролна сума', 'От', 'Препоръчани', 'Най-нови'],
    "ar_SA": ['المتجر', 'تنزيل مجاني وجاهز للاستخدام', 'الكل', 'إضافات', 'بيانات', 'موارد', 'تنزيل', 'مجاني', 'لا تقييم بعد', 'تعذر التحميل', 'إعادة المحاولة', 'لا شبكة', 'انتهت المهلة', 'فشل DNS', 'تعذر الوصول إلى الخادم', 'خطأ في الخادم', 'استجابة غير مقروءة', 'المتجر فارغ', 'لا يوجد ما يتوافق مع هذا الإصدار', 'بحث', 'إغلاق', 'آخر تحديث', 'تقييمك', 'اختيار المحرر', 'التفاصيل', 'متوافق', 'بصمة التحقق', 'بواسطة', 'الموصى بها', 'الأحدث'],
    "he_IL": ['חנות', 'הורדות חינם, מוכן לשימוש', 'הכול', 'הרחבות', 'נתונים', 'נכסים', 'הורדה', 'חינם', 'אין דירוג עדיין', 'הטעינה נכשלה', 'נסה שוב', 'אין רשת', 'פסק זמן', 'DNS נכשל', 'השרת לא זמין', 'שגיאת שרת', 'תגובה לא קריאה', 'החנות ריקה', 'אין משהו תואם לגרסה הזו', 'חיפוש', 'סגור', 'עודכן', 'הדירוג שלך', 'בחירת המערכת', 'פרטים', 'תואם', 'סכום ביקורת', 'מאת', 'מומלצים', 'חדשים'],
    "hi_IN": ['बाज़ार', 'मुफ़्त डाउनलोड, तुरंत इस्तेमाल', 'सभी', 'एक्सटेंशन', 'डेटा', 'संसाधन', 'डाउनलोड', 'मुफ़्त', 'अभी कोई रेटिंग नहीं', 'लोड नहीं हो सका', 'फिर कोशिश करें', 'नेटवर्क नहीं', 'समय समाप्त', 'DNS विफल', 'सर्वर उपलब्ध नहीं', 'सर्वर त्रुटि', 'अपठनीय उत्तर', 'बाज़ार खाली है', 'इस संस्करण के लिए कुछ भी अनुकूल नहीं', 'खोजें', 'बंद करें', 'अपडेट', 'आपकी रेटिंग', 'संपादक की पसंद', 'विवरण', 'अनुकूल', 'चेकसम', 'द्वारा', 'सुझाए गए', 'नवीनतम'],
    "th_TH": ['ตลาด', 'ดาวน์โหลดฟรี ใช้ได้ทันที', 'ทั้งหมด', 'ส่วนขยาย', 'ข้อมูล', 'สื่อ', 'ดาวน์โหลด', 'ฟรี', 'ยังไม่มีคะแนน', 'โหลดไม่สำเร็จ', 'ลองใหม่', 'ไม่มีเครือข่าย', 'หมดเวลา', 'DNS ล้มเหลว', 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้', 'เซิร์ฟเวอร์ผิดพลาด', 'อ่านคำตอบไม่ได้', 'ตลาดว่างเปล่า', 'ไม่มีรายการที่เข้ากับเวอร์ชันนี้', 'ค้นหา', 'ปิด', 'อัปเดต', 'คะแนนของคุณ', 'คัดเลือกโดยกองบรรณาธิการ', 'รายละเอียด', 'เข้ากันได้', 'เช็กซัม', 'โดย', 'แนะนำ', 'ล่าสุด'],
    "vi_VN": ['Chợ', 'Tải miễn phí, dùng ngay', 'Tất cả', 'Tiện ích', 'Dữ liệu', 'Tài nguyên', 'Tải xuống', 'Miễn phí', 'Chưa có đánh giá', 'Không tải được', 'Thử lại', 'Không có mạng', 'Hết thời gian', 'DNS lỗi', 'Không kết nối được máy chủ', 'Lỗi máy chủ', 'Phản hồi không đọc được', 'Chợ trống', 'Không có gì tương thích với bản này', 'Tìm kiếm', 'Đóng', 'Cập nhật', 'Đánh giá của bạn', 'Biên tập chọn', 'Chi tiết', 'Tương thích', 'Mã kiểm tra', 'Bởi', 'Đề xuất', 'Mới nhất'],
    "id_ID": ['Pasar', 'Unduhan gratis, siap pakai', 'Semua', 'Ekstensi', 'Data', 'Aset', 'Unduh', 'Gratis', 'Belum ada rating', 'Gagal memuat', 'Coba lagi', 'Tidak ada jaringan', 'Waktu habis', 'DNS gagal', 'Server tidak terjangkau', 'Kesalahan server', 'Respons tidak terbaca', 'Pasar kosong', 'Tidak ada yang cocok untuk versi ini', 'Cari', 'Tutup', 'Diperbarui', 'Rating Anda', 'Pilihan editor', 'Detail', 'Kompatibel', 'Checksum', 'Oleh', 'Rekomendasi', 'Terbaru']
  };

  var T = {};
  for (var i = 0; i < KEYS.length; i++) T[KEYS[i]] = i;

  function locale() {
    var l = '';
    try { if (window.MCT_LANG && window.MCT_LANG.resolved) l = window.MCT_LANG.resolved(); } catch (e) { }
    if (!l) {
      try { l = String((window.MCBE_LANG && window.MCBE_LANG.current) || localStorage.getItem('mcbeLang') || navigator.language || 'zh_CN').replace('-', '_'); } catch (e) { l = 'zh_CN'; }
    }
    if (UI[l]) return l;
    var keys = Object.keys(UI), base = String(l).toLowerCase().split('_')[0];
    for (var k = 0; k < keys.length; k++) if (keys[k].toLowerCase().split('_')[0] === base) return keys[k];
    return 'zh_CN';
  }
  function t(key) {
    var arr = UI[locale()] || UI.en_US;
    return arr[T[key]] != null ? arr[T[key]] : UI.en_US[T[key]];
  }

  /* ---------- 版本比较 ---------- (---------- version comparison ----------) */
  function vnum(s) {
    var a = String(s || '0').split('.'), out = [];
    for (var i = 0; i < 4; i++) out.push(parseInt(a[i] || 0, 10) || 0);
    return out;
  }
  function cmpVer(a, b) {
    var x = vnum(a), y = vnum(b);
    for (var i = 0; i < 4; i++) {
      if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
    }
    return 0;
  }
  function compatible(it) {
    if (it.minApp && cmpVer(VER, it.minApp) < 0) return false;
    if (it.maxApp && cmpVer(VER, it.maxApp) > 0) return false;
    return true;
  }

  /* ---------- 本地评分与下载记录 ---------- (---------- local ratings and download history ----------) */
  function readJson(k, dflt) {
    try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v && typeof v === 'object' ? v : dflt; } catch (e) { return dflt; }
  }
  function saveJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  var myRate = readJson(K_RATE, {});
  var myDl = readJson(K_DL, {});

  /* ---------- 评分：五分制 ---------- (---------- ratings: five-point scale ----------) */
  // 目录里的 rating.avg 是编辑推荐分（新上架时 count 为 0）。 (rating.avg in the catalogue is the editorial score (count is 0 when newly listed).)
  // 展示分：有真实用户票时按票数加权；只有编辑分时直接显示编辑分。 (Displayed score: weighted by real user votes when present, otherwise the editorial score alone.)
  // 本机打分只把自己的那一票加进去，不覆盖编辑分。 (A local rating only adds the user's own vote and never overrides the editorial score.)
  function avgOf(it) {
    var r = it.rating || {};
    var avg = Number(r.avg) || 0, cnt = Number(r.count) || 0;
    var mine = Number(myRate[it.id]) || 0;
    if (cnt) return mine ? (avg * cnt + mine) / (cnt + 1) : avg;
    return avg || mine || 0;   // 只有编辑分时，本机打分不覆盖展示值 (With only an editorial score, the local rating does not override the displayed value)
  }
  function ratingCount(it) {
    var r = it.rating || {};
    return (Number(r.count) || 0) + (myRate[it.id] ? 1 : 0);
  }
  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h / 4294967295;
  }
  // 推荐权重：编辑推荐分为主（三次方拉开差距），真实用户票做平滑， (Recommendation weight: the editorial score dominates (cubed to widen the gap), real votes smooth it,)
  // 本机打分只做微调（打 4-5 分加权，1-2 分减权），下载与上新占少量权重， (local ratings only nudge (4-5 adds weight, 1-2 removes it), downloads and freshness carry a little, and)
  // 抖动 ±5%，保证「分高者更常在前」而不至于次次一模一样。 (jitter of ±5% keeps higher scores usually on top without an identical order every time.)
  function score(it) {
    var r = it.rating || {};
    var avg = Number(r.avg) || 0, cnt = Number(r.count) || 0;
    var mine = Number(myRate[it.id]) || 0;
    var b;
    if (cnt) b = (avg * cnt + (mine || 0) + 4.0 * 6) / (cnt + (mine ? 1 : 0) + 6);
    else b = mine ? (avg * 2 + mine) / 3 : avg;
    var dl = Math.log10((Number(myDl[it.id]) || 0) + (Number(it.downloads) || 0) + 10) / 10;
    var adj = mine >= 4 ? 1.15 : (mine && mine <= 2) ? 0.6 : 1;
    return Math.pow(b, 3) * (1 + dl * 0.15) * adj * (0.95 + hash(it.id) * 0.1);
  }

  /* ---------- 拉取目录 ---------- (---------- fetch the catalogue ----------) */
  var state = { status: 'idle', err: null, code: '', items: [], all: 0, filter: 'all', q: '', sort: 'rec', url: '', updated: '', fp: '', open: {} };

  // 目录指纹：同样版本 + 同一份清单，五端算出来的这串必然一样，用来核对「显示内容是否一致」 (Catalogue fingerprint: same version plus the same manifest always yields the same string on all five platforms, used to verify displayed content matches)
  function fpOf(items) {
    var arr = items.map(function (it) { return it.id + '@' + (it.version || '') + '#' + (it.sha256 || ''); }).sort();
    var h = 0x811c9dc5;
    var str = arr.join('|');
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h * 0x01000193) >>> 0; }
    return ('0000' + h.toString(16)).slice(-8).toUpperCase();
  }

  function failCode(err, res, body) {
    if (!navigator.onLine) return 'offline';
    if (err && err.name === 'AbortError') return 'timeout';
    if (err && /ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED/i.test(err.message || '')) return 'dns';
    if (err && (err.name === 'TypeError' || /Failed to fetch|NetworkError|Load failed|ERR_/i.test(err.message || ''))) return 'net';
    if (res && !res.ok) return 'http';
    if (body === 'parse') return 'parse';
    return 'dns';
  }
  function errText(code, extra) {
    if (code === 'offline') return t('offline') + ' · net::ERR_INTERNET_DISCONNECTED';
    if (code === 'timeout') return t('timeout') + ' · ' + Math.round(TIMEOUT / 1000) + 's · net::ERR_TIMED_OUT';
    if (code === 'dns') return t('dns') + ' · net::ERR_NAME_NOT_RESOLVED';
    if (code === 'net') return t('net') + ' · net::ERR_CONNECTION_FAILED';
    if (code === 'http') return t('http') + ' · HTTP ' + (extra || '?');
    if (code === 'parse') return t('parse') + ' · JSON.parse failed';
    if (code === 'empty') return t('empty') + ' · items.length = 0';
    if (code === 'nocompat') return t('nocompat') + ' · minApp > ' + VER;
    return t('fail');
  }

  function fetchOne(url) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { try { ctl && ctl.abort(); } catch (e) { } }, TIMEOUT);
    var opt = { cache: 'no-store' };
    if (ctl) opt.signal = ctl.signal;
    return fetch(url, opt).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) { var e = new Error('HTTP ' + res.status); e.name = 'HttpError'; e.status = res.status; throw e; }
      return res.text();
    }).then(function (txt) {
      var data;
      try { data = JSON.parse(txt); } catch (e) { var pe = new Error('parse'); pe.name = 'ParseError'; throw pe; }
      if (!data || !Array.isArray(data.items)) { var se = new Error('shape'); se.name = 'ShapeError'; throw se; }
      return data;
    });
  }

  function load() {
    if (state.busy) return;
    state.busy = true;
    state.status = 'loading'; state.err = ''; state.code = '';
    render();
    var idx = 0, lastErr = null, lastCode = '';
    function next() {
      if (idx >= SOURCES.length) {
        state.status = 'error';
        state.code = lastCode || 'dns';
        state.err = errText(state.code, lastErr && lastErr.status);
        state.busy = false;
        render();
        return;
      }
      var url = SOURCES[idx++];
      fetchOne(url).then(function (data) {
        var all = data.items.filter(function (it) { return it && it.id && it.file; });
        state.all = all.length;
        var ok = all.filter(compatible);
        state.items = ok;
        state.url = url;
        try { localStorage.setItem(K_SRC, url); } catch (e) { }
        state.updated = data.updated || '';
        try { state.fp = fpOf(all); } catch (e) { state.fp = ''; }
        if (!all.length) { state.status = 'error'; state.code = 'empty'; state.err = errText('empty'); }
        else if (!ok.length) { state.status = 'error'; state.code = 'nocompat'; state.err = errText('nocompat'); }
        else state.status = 'ok';
        state.busy = false;
        render();
      }).catch(function (e) {
        lastErr = e;
        lastCode = e.name === 'HttpError' ? 'http' : e.name === 'ParseError' || e.name === 'ShapeError' ? 'parse' : failCode(e);
        next();
      });
    }
    next();
  }

  /* ---------- 渲染 ---------- (---------- render ----------) */
  var root = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function nameOf(it) {
    var n = it.name || {};
    var L = locale();
    return n[L] || n.en_US || n.zh_CN || it.id;
  }
  function descOf(it) {
    var d = it.desc || {};
    var L = locale();
    return d[L] || d.en_US || d.zh_CN || '';
  }
  function asset(base, p) {
    try { return new URL(p, base).href; } catch (e) { return p; }
  }
  function sizeText(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }
  function stars(v) {
    var pct = Math.max(0, Math.min(5, v)) / 5 * 100;
    return '<span class="mktStars" aria-label="' + v.toFixed(1) + '"><i>' + '★★★★★' + '</i><b style="width:' + pct.toFixed(1) + '%">★★★★★</b></span>';
  }
  function kindLabel(k) {
    return k === 'extension' ? t('ext') : k === 'data' ? t('data') : t('asset');
  }

  function view() {
    var q = state.q.trim().toLowerCase();
    var list = state.items.filter(function (it) {
      if (state.filter !== 'all' && it.kind !== state.filter) return false;
      if (!q) return true;
      return (nameOf(it) + ' ' + (descOf(it) || '') + ' ' + it.id).toLowerCase().indexOf(q) >= 0;
    });
    if (state.sort === 'rec') {
      list = list.slice().sort(function (a, b) { return score(b) - score(a); });
    } else if (state.sort === 'rating') {
      list = list.slice().sort(function (a, b) { return score(b) - score(a); });
    } else {
      list = list.slice().sort(function (a, b) { return String(b.added || '').localeCompare(String(a.added || '')); });
    }
    return list;
  }

  function card(it) {
    var avg = avgOf(it), cnt = ratingCount(it);
    var rate = myRate[it.id] || 0;
    var cover = it.cover ? asset(state.url, it.cover) : '';
    var dlUrl = asset(state.url, it.file);
    var open = !!state.open[it.id];
    var stars5 = '';
    for (var s = 1; s <= 5; s++) stars5 += '<button class="mktStar' + (rate >= s ? ' on' : '') + '" data-rate="' + s + '" data-id="' + esc(it.id) + '" title="' + s + '/5">★</button>';
    return '<article class="mktCard' + (open ? ' open' : '') + '" data-id="' + esc(it.id) + '">' +
      '<div class="mktTop">' +
      (cover ? '<img class="mktCover" loading="lazy" src="' + esc(cover) + '" alt="" onerror="this.style.display=\'none\'">' : '') +
      '<div class="mktInfo">' +
      '<h3><span class="mktName">' + esc(nameOf(it)) + '</span><span class="mktKind">' + esc(kindLabel(it.kind)) + '</span></h3>' +
      '<p class="mktMeta">' + esc(nameOf.length ? (it.author || 'MC工具箱') : '') + ' · v' + esc(it.version || '1.0.0') + ' · ' + sizeText(it.size) + '</p>' +
      '<p class="mktRate">' + (avg ? stars(avg) + '<em>' + avg.toFixed(1) + (cnt ? ' · ' + cnt : '') + '</em>' : '<em class="mktNone">' + t('norate') + '</em>') +
      '<span class="mktFree">' + t('free') + '</span></p>' +
      '</div></div>' +
      '<p class="mktDesc">' + esc(descOf(it)) + '</p>' +
      '<div class="mktActs">' +
      '<a class="mktDl" href="' + esc(dlUrl) + '" download data-id="' + esc(it.id) + '">↓ ' + t('dl') + '</a>' +
      '<button class="mktMore" data-more="' + esc(it.id) + '">' + t('detail') + '</button>' +
      '</div>' +
      (open ? '<div class="mktDetail">' +
        '<div class="mktMine"><span>' + t('mine') + '</span>' + stars5 + '</div>' +
        (function () {
          var imgs = (it.shots || []).slice();
          if (it.cover && imgs.indexOf(it.cover) < 0) imgs.unshift(it.cover);
          if (!imgs.length) return '';
          return '<div class="mktShots">' + imgs.map(function (q) {
            return '<img loading="lazy" src="' + esc(asset(state.url, q)) + '" alt="" onerror="this.style.display=\'none\'">';
          }).join('') + '</div>';
        })() +
        '<dl class="mktKV">' +
        '<dt>' + t('by') + '</dt><dd>' + esc(it.author || 'MC工具箱') + '</dd>' +
        '<dt>ID</dt><dd class="mono">' + esc(it.id) + '</dd>' +
        '<dt>' + t('compat') + '</dt><dd>≥ ' + esc(it.minApp || VER) + (it.maxApp ? ' → ' + esc(it.maxApp) : '') + '</dd>' +
        '<dt>' + t('sha') + '</dt><dd class="mono">' + esc((it.sha256 || '').slice(0, 32)) + '…</dd>' +
        '</dl></div>' : '') +
      '</article>';
  }

  function render() {
    if (!root) return;
    var body = root.querySelector('.mktBody');
    if (!body) return;
    var head = root.querySelector('.mktCount');
    if (head) {
      head.textContent = state.status === 'ok'
        ? (view().length + ' / ' + state.items.length + (state.updated ? ' · ' + t('updated') + ' ' + state.updated.slice(0, 10) : '') + (state.fp ? ' · #' + state.fp : ''))
        : '';
    }
    if (state.status === 'loading') {
      body.innerHTML = '<div class="mktLoading"><i></i><p>' + esc(t('sub')) + '</p></div>';
      return;
    }
    if (state.status === 'error') {
      body.innerHTML = '<div class="mktErr">' +
        '<div class="mktErrIcon">!</div>' +
        '<b>' + esc(t('fail')) + '</b>' +
        '<p class="mono">' + esc(state.err) + '</p>' +
        '<button class="mktRetry">' + esc(t('retry')) + '</button></div>';
      var rb = body.querySelector('.mktRetry');
      if (rb) rb.addEventListener('click', load);
      return;
    }
    var list = view();
    var tabs = [['all', t('all')], ['extension', t('ext')], ['data', t('data')], ['asset', t('asset')]];
    body.innerHTML =
      '<div class="mktBar">' + tabs.map(function (x) {
        return '<button class="mktTab' + (state.filter === x[0] ? ' on' : '') + '" data-f="' + x[0] + '">' + esc(x[1]) + '</button>';
      }).join('') +
      '<div class="mktSort">' +
      '<button class="mktSb' + (state.sort === 'rec' ? ' on' : '') + '" data-s="rec">' + esc(t('sortTop')) + '</button>' +
      '<button class="mktSb' + (state.sort === 'rating' ? ' on' : '') + '" data-s="rating">★</button>' +
      '<button class="mktSb' + (state.sort === 'new' ? ' on' : '') + '" data-s="new">' + esc(t('sortNew')) + '</button>' +
      '</div></div>' +
      (list.length ? '<div class="mktGrid">' + list.map(card).join('') + '</div>'
        : '<div class="mktNone2">' + esc(t('empty')) + '</div>');
    bind(body);
  }

  function bind(body) {
    body.querySelectorAll('.mktTab').forEach(function (b) {
      b.addEventListener('click', function () { state.filter = b.getAttribute('data-f'); render(); });
    });
    body.querySelectorAll('.mktSb').forEach(function (b) {
      b.addEventListener('click', function () { state.sort = b.getAttribute('data-s'); render(); });
    });
    body.querySelectorAll('[data-more]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-more');
        state.open[id] = !state.open[id];
        render();
      });
    });
    body.querySelectorAll('[data-rate]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-id'), v = parseInt(b.getAttribute('data-rate'), 10);
        if (myRate[id] === v) delete myRate[id]; else myRate[id] = v;
        saveJson(K_RATE, myRate);
        render();
      });
    });
    body.querySelectorAll('.mktDl').forEach(function (a) {
      a.addEventListener('click', function () {
        var id = a.getAttribute('data-id');
        myDl[id] = (Number(myDl[id]) || 0) + 1;
        saveJson(K_DL, myDl);
        a.classList.add('done');
        setTimeout(function () { a.classList.remove('done'); }, 1200);
      });
    });
  }

  /* ---------- 弹层 ---------- (---------- overlay ----------) */
  var CSS =
    '#mctMkt{position:fixed;inset:0;z-index:9992;background:var(--mktmask,rgba(6,9,18,.78));display:flex;align-items:stretch;justify-content:center;' +
    'padding:18px;font-family:inherit;opacity:0;transition:opacity .18s}#mctMkt.on{opacity:1}' +
    '#mctMkt .mktCard2{width:100%;max-width:860px;max-height:92vh;display:flex;flex-direction:column;background:linear-gradient(180deg,var(--panel,#151c2c),var(--panel3,#101522));' +
    'border:1px solid rgba(130,155,210,.22);border-radius:18px;overflow:hidden;color:var(--fg,#e7ecf8);box-shadow:0 24px 60px rgba(0,0,0,.55)}' +
    '#mctMkt .mktHead{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--line,#2c3340);flex:0 0 auto}' +
    '#mctMkt .mktHead h2{margin:0;font-size:16px;font-weight:700}#mctMkt .mktHead p{margin:2px 0 0;font-size:11.5px;color:var(--muted,#71809f);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}' +
    '#mctMkt .mktCount{margin-left:auto;font:11px/1.4 ui-monospace,Menlo,monospace;color:var(--sub,#8fa0c2);white-space:nowrap}' +
    '#mctMkt .mktX{border:1px solid rgba(130,155,210,.3);background:transparent;color:var(--fg2,#c3cee8);border-radius:9px;padding:6px 10px;' +
    'font:600 12px/1 inherit;cursor:pointer;flex:0 0 auto}' +
    '#mctMkt .mktRe{border:1px solid rgba(130,155,210,.3);background:transparent;color:var(--fg2,#c3cee8);border-radius:9px;padding:6px 9px;' +
    'font:400 13px/1 inherit;cursor:pointer;flex:0 0 auto}#mctMkt .mktRe:hover{color:#fff;border-color:rgba(31,194,172,.6)}' +
    '#mctMkt .mktSearch{display:flex;gap:8px;padding:12px 16px 0;flex:0 0 auto}' +
    '#mctMkt .mktSearch input{flex:1 1 auto;min-width:0;background:var(--panel3,#1a2234);border:1px solid var(--line,#2c3340);border-radius:10px;' +
    'color:var(--fg,#dbe5ff);font:13px/1 inherit;font-family:inherit;padding:9px 11px;outline:none}' +
    '#mctMkt .mktSearch input:focus{border-color:rgba(31,194,172,.65)}' +
    '#mctMkt .mktBody{overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:12px 16px 18px;flex:1 1 auto}' +
    '#mctMkt .mktBar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:10px}' +
    '#mctMkt .mktTab{border:1px solid rgba(130,155,210,.22);background:transparent;color:var(--sub,#9fabc6);border-radius:999px;' +
    'padding:6px 11px;font:600 12px/1 inherit;cursor:pointer}' +
    '#mctMkt .mktTab.on{color:var(--codetx,#cfe0ff);border-color:rgba(31,194,172,.6);background:rgba(31,194,172,.16)}' +
    '#mctMkt .mktSort{margin-left:auto;display:flex;gap:6px}#mctMkt .mktSb{border:1px solid rgba(130,155,210,.2);background:transparent;' +
    'color:#8f9db8;border-radius:8px;padding:5px 9px;font:600 11.5px/1 inherit;cursor:pointer}' +
    '#mctMkt .mktSb.on{color:#ffe08a;border-color:rgba(255,200,80,.5);background:rgba(255,200,80,.1)}' +
    '#mctMkt .mktGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:12px}' +
    '#mctMkt .mktCard{color:var(--fg,#e7ecf8);background:var(--cardbg,#151d2f);border:1px solid var(--line,#2c3340);border-radius:14px;padding:12px;display:flex;flex-direction:column}' +
    '#mctMkt .mktCard.open{grid-column:1/-1}' +
    '#mctMkt .mktTop{display:flex;gap:11px}#mctMkt .mktCover{width:112px;height:63px;object-fit:cover;border-radius:9px;flex:0 0 auto;background:var(--code,#0d1320)}' +
    '#mctMkt .mktInfo{min-width:0;flex:1 1 auto}#mctMkt .mktInfo h3{margin:0 0 4px;font-size:14px;font-weight:700;color:var(--fg,#eaf0ff);display:flex;align-items:center;gap:6px;min-width:0}' +
    '#mctMkt .mktName{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '#mctMkt .mktKind{font:600 10px/1 inherit;color:#93b6ff;border:1px solid rgba(31,194,172,.4);border-radius:6px;padding:3px 5px;flex:0 0 auto}' +
    '#mctMkt .mktMeta{margin:0 0 6px;font-size:11.5px;color:var(--muted2,#7f8db0);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '#mctMkt .mktRate{display:flex;align-items:center;gap:6px;margin:0;font-size:11.5px;color:var(--sub,#9aa6c4);flex-wrap:wrap}' +
    '#mctMkt .mktStars{position:relative;display:inline-block;font-size:12px;line-height:1;letter-spacing:1px;color:var(--line,#39425c)}' +
    '#mctMkt .mktStars b{position:absolute;left:0;top:0;overflow:hidden;white-space:nowrap;color:#ffc84a;font-weight:400}' +
    '#mctMkt .mktStars i{font-style:normal}#mctMkt .mktRate em{font-style:normal;color:var(--fg2,#c8d3ea)}' +
    '#mctMkt .mktNone{color:#6d7c9b}#mctMkt .mktFree{color:#7ad07b;border:1px solid rgba(122,208,123,.35);border-radius:6px;padding:2px 5px;font-size:10.5px}' +
    '#mctMkt .mktDesc{margin:9px 0 10px;font-size:12.5px;line-height:1.65;color:var(--fg2,#a9b5cf)}' +
    '#mctMkt .mktActs{display:flex;gap:8px;margin-top:auto}' +
    '#mctMkt .mktDl{flex:1 1 auto;text-align:center;text-decoration:none;border-radius:10px;padding:9px;font:600 13px/1 inherit;' +
    'color:#fff;background:linear-gradient(180deg,var(--primary,#4b7dff),var(--primary,#3563e6))}#mctMkt .mktDl.done{background:linear-gradient(180deg,#3fb36a,#2d8f52)}' +
    '#mctMkt .mktMore{flex:0 0 auto;border:1px solid var(--line,#2c3340);background:transparent;color:var(--fg2,#b9c6e2);border-radius:10px;' +
    'padding:9px 12px;font:600 12.5px/1 inherit;cursor:pointer}' +
    '#mctMkt .mktDetail{border-top:1px dashed rgba(130,155,210,.22);margin-top:11px;padding-top:10px}' +
    '#mctMkt .mktMine{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--sub,#8fa0c2);margin-bottom:8px}' +
    '#mctMkt .mktStar{border:0;background:transparent;color:var(--line,#39425c);font-size:19px;line-height:1;cursor:pointer;padding:0 1px}' +
    '#mctMkt .mktStar.on{color:#ffc84a}' +
    '#mctMkt .mktShots{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin:8px 0}' +
    '#mctMkt .mktShots img{width:100%;border-radius:8px;border:1px solid rgba(130,155,210,.18);display:block}' +
    '#mctMkt .mktKV{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;margin:8px 0 0;font-size:11.5px;color:var(--sub,#9fabc6)}' +
    '#mctMkt .mktKV dt{color:var(--muted,#71809f)}#mctMkt .mktKV dd{margin:0;overflow:hidden;text-overflow:ellipsis}' +
    '#mctMkt .mono{font-family:ui-monospace,Menlo,monospace}' +
    '#mctMkt .mktErr{text-align:center;padding:30px 10px}' +
    '#mctMkt .mktErrIcon{width:38px;height:38px;line-height:36px;margin:0 auto 10px;border-radius:50%;' +
    'border:1px solid rgba(255,120,120,.5);color:#ff9d9d;font-weight:700}' +
    '#mctMkt .mktErr b{display:block;font-size:14px;margin-bottom:6px}' +
    '#mctMkt .mktErr p{margin:0 0 14px;font-size:11.5px;color:var(--sub,#8fa0c2);word-break:break-all}' +
    '#mctMkt .mktRetry{border:1px solid rgba(31,194,172,.55);background:rgba(31,194,172,.16);color:var(--codetx,#cfe0ff);border-radius:10px;' +
    'padding:9px 18px;font:600 13px/1 inherit;cursor:pointer}' +
    '#mctMkt .mktLoading{text-align:center;padding:34px 10px;color:var(--sub,#8fa0c2);font-size:12px}' +
    '#mctMkt .mktLoading i{display:block;width:22px;height:22px;margin:0 auto 10px;border-radius:50%;' +
    'border:2px solid rgba(31,194,172,.3);border-top-color:var(--dir,#6ea8ff);animation:mktSpin .8s linear infinite}' +
    '@keyframes mktSpin{to{transform:rotate(360deg)}}' +
    '#mctMkt .mktNone2{text-align:center;padding:26px;color:var(--muted2,#7f8db0);font-size:12.5px}' +
    '@media(max-width:560px){#mctMkt{padding:8px}#mctMkt .mktCard2{max-height:96vh;border-radius:14px}' +
    '#mctMkt .mktGrid{grid-template-columns:1fr}#mctMkt .mktCover{width:92px;height:52px}' +
    '#mctMkt .mktHead{padding:11px 12px}#mctMkt .mktSearch{padding:9px 12px 0}#mctMkt .mktBody{padding:10px 12px 14px}}';

  function open() {
    // 打开市场前收起更新日志弹层，避免两层叠在一起 (Collapse the update-log overlay before opening the market so the two do not stack)
    try {
      var u = document.getElementById('mctUl');
      if (u) { u.classList.remove('on'); u.style.display = 'none'; }
    } catch (e) { }
    if (root) { root.classList.add('on'); return; }
    root = document.createElement('div');
    root.id = 'mctMkt';
    root.setAttribute('dir', /^(ar|he|fa|ur|yi)/i.test(locale()) ? 'rtl' : 'ltr');
    root.innerHTML = '<style>' + CSS + '</style>' +
      '<div class="mktCard2" role="dialog" aria-modal="true">' +
      '<div class="mktHead"><div><h2>' + esc(t('title')) + '</h2><p>' + esc(t('sub')) + '</p></div>' +
      '<span class="mktCount"></span>' +
      '<button class="mktRe" type="button" title="' + esc(t('retry')) + '">↻</button>' +
      '<button class="mktX" type="button">' + esc(t('close')) + '</button></div>' +
      '<div class="mktSearch"><input type="search" placeholder="' + esc(t('search')) + '" aria-label="' + esc(t('search')) + '"></div>' +
      '<div class="mktBody"></div></div>';
    document.body.appendChild(root);
    requestAnimationFrame(function () { root.classList.add('on'); });

    root.querySelector('.mktX').addEventListener('click', close);
    root.querySelector('.mktRe').addEventListener('click', load);
    root.addEventListener('click', function (e) { if (e.target === root) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && root) close(); });
    root.querySelector('.mktSearch input').addEventListener('input', function (e) {
      state.q = e.target.value; if (state.status === 'ok') render();
    });
    load();
  }
  function close() {
    if (!root) return;
    root.classList.remove('on');
    var el = root; root = null;
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 190);
  }

  /* ---------- 入口按钮 ---------- (---------- entry buttons ----------) */
  function mount() {
    var bar = document.querySelector('.hdrctl');
    if (!bar || document.getElementById('btnMarket')) return;
    var b = document.createElement('button');
    b.id = 'btnMarket';
    b.className = 'ghost mktbtn';
    b.type = 'button';
    b.textContent = t('title');
    b.title = t('sub');
    b.addEventListener('click', open);
    bar.insertBefore(b, bar.firstChild);
  }
  function relabel() {
    var b = document.getElementById('btnMarket');
    if (b) { b.textContent = t('title'); b.title = t('sub'); }
    if (root) { // 语言切换后重建，避免半截旧文案 (Rebuilt after a language switch so no half-translated copy remains)
      close(); setTimeout(open, 200);
    }
  }
  try { window.addEventListener('mctlangchange', function () { try { relabel(); } catch (e) { } }); } catch (e) { }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();

  window.MCT_MARKET = { open: open, close: close, load: load, state: state, version: VER, fp: function () { return state.fp; } };
})();