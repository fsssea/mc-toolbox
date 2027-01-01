/* MC工具箱 · 账号 (MC Toolbox · Account)
   规则（与需求逐条对应）：（Rules (one per requirement):）
   1. 注册时由服务器分配唯一 ID，五端共用同一个账号；ID 由 D1 主键保证不重复，客户端无法改（1. The server assigns a unique ID at registration and all five platforms share one account; the D1 primary key guarantees uniqueness and clients cannot change it）
   2. 不需要手机号和邮箱；注册完必须取昵称，昵称在五端唯一（数据库唯一索引，物理防重）（2. No phone number or email; a nickname must be chosen after registering and is unique across all five platforms (a database unique index prevents duplicates)）
   3. 生成 ID 那一步必须联网，离线直接拒绝；注册完成后本地记住，之后完全离线可用（3. Generating the ID requires the network and is refused offline; once registered the account is kept locally and works fully offline）
   4. 界面文案 33 种语言，缺哪种回退英文（4. UI copy in 33 languages, falling back to English where missing） */
(function () {
  'use strict';

  var KEY = 'mctAccV1';
  var BASE = 'https://mctoolbox.pages.dev/api/account';
  var dbg = (location.search.match(/[?&]acc=([^&]+)/) || [])[1];
  if (dbg) BASE = decodeURIComponent(dbg);

  var KEYS = ['t', 's', 'reg', 'gen', 'genTip', 'id', 'next', 'nick', 'nickTip', 'done',
    'have', 'bindTip', 'code', 'copy', 'copied', 'close', 'out', 'offline', 'timeout',
    'taken', 'badName', 'reserved', 'fail', 'okdone', 'team', 'founder'];

  var UI = {
    "zh_CN": ['账号', '注册后五端通用，不需要手机号和邮箱', '注册账号', '生成 ID', '这一步必须联网，ID 由服务器分配', '账号 ID', '下一步', '昵称', '昵称在五端唯一，注册后不能改', '完成注册', '我已有 ID', '输入 ID 和恢复码，把账号接到这台设备', '恢复码', '复制', '已复制', '关闭', '解除本机账号', '没有联网，注册需要联网', '连接超时', '这个昵称已被占用', '昵称要 2–16 个字符，不能含尖括号和斜杠', '这个昵称不能使用', '注册失败', '注册完成', '官方团队', '创始人'],
    "zh_TW": ['帳號', '註冊後五端通用，不需要手機號和電子郵件', '註冊帳號', '產生 ID', '這一步必須連網，ID 由伺服器分配', '帳號 ID', '下一步', '暱稱', '暱稱在五端唯一，註冊後不能改', '完成註冊', '我已有 ID', '輸入 ID 和恢復碼，把帳號接到這台裝置', '恢復碼', '複製', '已複製', '關閉', '解除本機帳號', '沒有連線，註冊需要連網', '連線逾時', '這個暱稱已被使用', '暱稱要 2–16 個字元，不能含尖括號和斜線', '這個暱稱不能使用', '註冊失敗', '註冊完成', '官方團隊', '創始人'],
    "en_US": ['Account', 'One account across all five builds. No phone number, no email.', 'Create account', 'Generate ID', 'This step needs the network. The server assigns the ID.', 'Account ID', 'Next', 'Display name', 'Unique across all builds. It cannot be changed later.', 'Finish', 'I already have an ID', 'Enter your ID and recovery code to use this account here', 'Recovery code', 'Copy', 'Copied', 'Close', 'Remove account from this device', 'No network. Registration needs a connection.', 'Timed out', 'That name is taken', 'Name must be 2–16 characters, no angle brackets or slashes', 'That name is not allowed', 'Registration failed', 'Registered'],
    "en_GB": ['Account', 'One account across all five builds. No phone number, no email.', 'Create account', 'Generate ID', 'This step needs the network. The server assigns the ID.', 'Account ID', 'Next', 'Display name', 'Unique across all builds. It cannot be changed later.', 'Finish', 'I already have an ID', 'Enter your ID and recovery code to use this account here', 'Recovery code', 'Copy', 'Copied', 'Close', 'Remove account from this device', 'No network. Registration needs a connection.', 'Timed out', 'That name is taken', 'Name must be 2–16 characters, no angle brackets or slashes', 'That name is not allowed', 'Registration failed', 'Registered'],
    "ja_JP": ['アカウント', '5つの版で同じアカウント。電話番号もメールも不要です。', 'アカウント作成', 'ID を発行', 'この手順はネットワークが必要です。ID はサーバーが割り当てます。', 'アカウント ID', '次へ', '表示名', '5つの版で一意。後から変更できません。', '登録を完了', 'ID を持っています', 'ID と復元コードを入力して、この端末で同じアカウントを使う', '復元コード', 'コピー', 'コピーしました', '閉じる', 'この端末のアカウントを解除', 'ネットワークがありません。登録には接続が必要です。', 'タイムアウト', 'この名前は使用済みです', '名前は 2〜16 文字。山括弧とスラッシュは使えません', 'この名前は使えません', '登録に失敗しました', '登録完了'],
    "ko_KR": ['계정', '다섯 빌드에서 같은 계정. 전화번호와 이메일이 필요 없습니다.', '계정 만들기', 'ID 생성', '이 단계는 네트워크가 필요합니다. ID는 서버가 발급합니다.', '계정 ID', '다음', '표시 이름', '다섯 빌드에서 고유하며 나중에 바꿀 수 없습니다.', '등록 완료', 'ID가 있습니다', 'ID와 복구 코드를 입력해 이 기기에서 같은 계정을 사용', '복구 코드', '복사', '복사됨', '닫기', '이 기기에서 계정 해제', '네트워크가 없습니다. 등록하려면 연결이 필요합니다.', '시간 초과', '이미 사용 중인 이름입니다', '이름은 2~16자, 꺾쇠와 슬래시는 사용할 수 없습니다', '사용할 수 없는 이름입니다', '등록 실패', '등록 완료'],
    "fr_FR": ['Compte', 'Un seul compte pour les cinq versions. Sans numéro ni e-mail.', 'Créer un compte', 'Générer un ID', 'Cette étape exige le réseau. L\'ID est attribué par le serveur.', 'ID du compte', 'Suivant', 'Nom affiché', 'Unique sur les cinq versions. Non modifiable ensuite.', 'Terminer', 'J\'ai déjà un ID', 'Saisissez l\'ID et le code de récupération pour utiliser ce compte ici', 'Code de récupération', 'Copier', 'Copié', 'Fermer', 'Retirer le compte de cet appareil', 'Pas de réseau. L\'inscription en exige un.', 'Délai dépassé', 'Ce nom est déjà pris', 'Le nom doit faire 2 à 16 caractères, sans chevrons ni barres', 'Ce nom est interdit', 'Échec de l\'inscription', 'Inscrit'],
    "de_DE": ['Konto', 'Ein Konto für alle fünf Builds. Ohne Telefonnummer, ohne E-Mail.', 'Konto erstellen', 'ID erzeugen', 'Dieser Schritt braucht das Netz. Die ID vergibt der Server.', 'Konto-ID', 'Weiter', 'Anzeigename', 'In allen fünf Builds eindeutig. Später nicht änderbar.', 'Fertigstellen', 'Ich habe schon eine ID', 'ID und Wiederherstellungscode eingeben, um das Konto hier zu nutzen', 'Wiederherstellungscode', 'Kopieren', 'Kopiert', 'Schließen', 'Konto von diesem Gerät entfernen', 'Kein Netz. Die Registrierung braucht eine Verbindung.', 'Zeitüberschreitung', 'Dieser Name ist vergeben', 'Name: 2–16 Zeichen, keine spitzen Klammern oder Schrägstriche', 'Dieser Name ist nicht erlaubt', 'Registrierung fehlgeschlagen', 'Registriert'],
    "es_ES": ['Cuenta', 'Una cuenta para las cinco versiones. Sin teléfono ni correo.', 'Crear cuenta', 'Generar ID', 'Este paso necesita red. El servidor asigna el ID.', 'ID de cuenta', 'Siguiente', 'Nombre visible', 'Único en las cinco versiones. No se puede cambiar después.', 'Finalizar', 'Ya tengo un ID', 'Introduce el ID y el código de recuperación para usar la cuenta aquí', 'Código de recuperación', 'Copiar', 'Copiado', 'Cerrar', 'Quitar la cuenta de este dispositivo', 'Sin red. El registro necesita conexión.', 'Tiempo agotado', 'Ese nombre ya está ocupado', 'El nombre debe tener 2–16 caracteres, sin ángulos ni barras', 'Ese nombre no está permitido', 'Error de registro', 'Registrado'],
    "es_MX": ['Cuenta', 'Una cuenta para las cinco versiones. Sin teléfono ni correo.', 'Crear cuenta', 'Generar ID', 'Este paso necesita red. El servidor asigna el ID.', 'ID de cuenta', 'Siguiente', 'Nombre visible', 'Único en las cinco versiones. No se puede cambiar después.', 'Finalizar', 'Ya tengo un ID', 'Ingresa el ID y el código de recuperación para usar la cuenta aquí', 'Código de recuperación', 'Copiar', 'Copiado', 'Cerrar', 'Quitar la cuenta de este dispositivo', 'Sin red. El registro necesita conexión.', 'Tiempo agotado', 'Ese nombre ya está ocupado', 'El nombre debe tener 2–16 caracteres, sin ángulos ni barras', 'Ese nombre no está permitido', 'Error de registro', 'Registrado'],
    "pt_BR": ['Conta', 'Uma conta nas cinco versões. Sem telefone e sem e-mail.', 'Criar conta', 'Gerar ID', 'Esta etapa precisa de rede. O servidor define o ID.', 'ID da conta', 'Avançar', 'Nome de exibição', 'Único nas cinco versões. Não pode ser alterado depois.', 'Concluir', 'Já tenho um ID', 'Informe o ID e o código de recuperação para usar a conta aqui', 'Código de recuperação', 'Copiar', 'Copiado', 'Fechar', 'Remover a conta deste dispositivo', 'Sem rede. O cadastro precisa de conexão.', 'Tempo esgotado', 'Esse nome já está em uso', 'O nome precisa ter 2–16 caracteres, sem sinais de maior/menor ou barras', 'Esse nome não é permitido', 'Falha no cadastro', 'Cadastrado'],
    "pt_PT": ['Conta', 'Uma conta nas cinco versões. Sem telefone e sem e-mail.', 'Criar conta', 'Gerar ID', 'Este passo precisa de rede. O servidor atribui o ID.', 'ID da conta', 'Seguinte', 'Nome apresentado', 'Único nas cinco versões. Não pode ser alterado depois.', 'Concluir', 'Já tenho um ID', 'Introduza o ID e o código de recuperação para usar a conta aqui', 'Código de recuperação', 'Copiar', 'Copiado', 'Fechar', 'Remover a conta deste dispositivo', 'Sem rede. O registo precisa de ligação.', 'Tempo excedido', 'Esse nome já está a ser usado', 'O nome precisa de 2–16 caracteres, sem sinais ou barras', 'Esse nome não é permitido', 'Falha no registo', 'Registado'],
    "ru_RU": ['Аккаунт', 'Один аккаунт на все пять версий. Без телефона и почты.', 'Создать аккаунт', 'Создать ID', 'Этот шаг требует сети. ID выдаёт сервер.', 'ID аккаунта', 'Далее', 'Отображаемое имя', 'Уникально во всех пяти версиях. Изменить нельзя.', 'Завершить', 'У меня есть ID', 'Введите ID и код восстановления, чтобы использовать аккаунт здесь', 'Код восстановления', 'Копировать', 'Скопировано', 'Закрыть', 'Убрать аккаунт с этого устройства', 'Нет сети. Для регистрации нужна связь.', 'Время истекло', 'Это имя уже занято', 'Имя: 2–16 символов, без угловых скобок и слэшей', 'Это имя недоступно', 'Регистрация не удалась', 'Зарегистрировано'],
    "it_IT": ['Account', 'Un account per tutte e cinque le versioni. Senza telefono né email.', 'Crea account', 'Genera ID', 'Questo passo richiede la rete. L\'ID lo assegna il server.', 'ID account', 'Avanti', 'Nome visibile', 'Unico nelle cinque versioni. Non modificabile dopo.', 'Completa', 'Ho già un ID', 'Inserisci ID e codice di recupero per usare l\'account qui', 'Codice di recupero', 'Copia', 'Copiato', 'Chiudi', 'Rimuovi l\'account da questo dispositivo', 'Nessuna rete. La registrazione richiede la connessione.', 'Tempo scaduto', 'Questo nome è già in uso', 'Il nome deve avere 2–16 caratteri, senza parentesi angolari o barre', 'Questo nome non è consentito', 'Registrazione non riuscita', 'Registrato'],
    "pl_PL": ['Konto', 'Jedno konto na wszystkie pięć wersji. Bez telefonu i e-maila.', 'Załóż konto', 'Wygeneruj ID', 'Ten krok wymaga sieci. ID przydziela serwer.', 'ID konta', 'Dalej', 'Nazwa widoczna', 'Unikalna w pięciu wersjach. Nie można jej zmienić.', 'Zakończ', 'Mam już ID', 'Podaj ID i kod odzyskiwania, aby użyć konta na tym urządzeniu', 'Kod odzyskiwania', 'Kopiuj', 'Skopiowano', 'Zamknij', 'Usuń konto z tego urządzenia', 'Brak sieci. Rejestracja wymaga połączenia.', 'Przekroczono czas', 'Ta nazwa jest zajęta', 'Nazwa: 2–16 znaków, bez nawiasów ostrokątnych i ukośników', 'Ta nazwa jest niedozwolona', 'Rejestracja nieudana', 'Zarejestrowano'],
    "tr_TR": ['Hesap', 'Beş sürümde tek hesap. Telefon ve e-posta gerekmez.', 'Hesap oluştur', 'ID üret', 'Bu adım ağ gerektirir. ID\'yi sunucu verir.', 'Hesap ID', 'İleri', 'Görünen ad', 'Beş sürümde benzersiz. Sonradan değiştirilemez.', 'Bitir', 'ID\'m var', 'Bu cihazda aynı hesabı kullanmak için ID ve kurtarma kodunu gir', 'Kurtarma kodu', 'Kopyala', 'Kopyalandı', 'Kapat', 'Hesabı bu cihazdan kaldır', 'Ağ yok. Kayıt için bağlantı gerekir.', 'Zaman aşımı', 'Bu ad alınmış', 'Ad 2–16 karakter olmalı; açılı parantez ve eğik çizgi kullanılamaz', 'Bu ada izin verilmiyor', 'Kayıt başarısız', 'Kayıtlı'],
    "nl_NL": ['Account', 'Eén account voor alle vijf versies. Geen telefoonnummer of e-mail.', 'Account aanmaken', 'ID genereren', 'Deze stap vereist netwerk. De server geeft het ID uit.', 'Account-ID', 'Volgende', 'Weergavenaam', 'Uniek in alle vijf versies. Later niet te wijzigen.', 'Voltooien', 'Ik heb al een ID', 'Voer ID en herstelcode in om het account hier te gebruiken', 'Herstelcode', 'Kopiëren', 'Gekopieerd', 'Sluiten', 'Account van dit apparaat verwijderen', 'Geen netwerk. Registratie vereist verbinding.', 'Time-out', 'Die naam is bezet', 'Naam moet 2–16 tekens zijn, zonder punthaken of schuine strepen', 'Die naam mag niet', 'Registratie mislukt', 'Geregistreerd'],
    "sv_SE": ['Konto', 'Ett konto för alla fem versioner. Ingen telefon, ingen e-post.', 'Skapa konto', 'Skapa ID', 'Det här steget kräver nätverk. Servern tilldelar ID:t.', 'Konto-ID', 'Nästa', 'Visningsnamn', 'Unikt i alla fem versioner. Går inte att ändra senare.', 'Slutför', 'Jag har redan ett ID', 'Ange ID och återställningskod för att använda kontot här', 'Återställningskod', 'Kopiera', 'Kopierat', 'Stäng', 'Ta bort kontot från den här enheten', 'Inget nätverk. Registrering kräver anslutning.', 'Tidsgräns nådd', 'Namnet är upptaget', 'Namnet måste vara 2–16 tecken, utan vinkelparenteser eller snedstreck', 'Namnet är inte tillåtet', 'Registreringen misslyckades', 'Registrerad'],
    "da_DK": ['Konto', 'Én konto til alle fem versioner. Ingen telefon, ingen e-mail.', 'Opret konto', 'Generér ID', 'Dette trin kræver netværk. Serveren tildeler ID\'et.', 'Konto-ID', 'Næste', 'Vist navn', 'Unikt i alle fem versioner. Kan ikke ændres senere.', 'Afslut', 'Jeg har allerede et ID', 'Indtast ID og gendannelseskode for at bruge kontoen her', 'Gendannelseskode', 'Kopiér', 'Kopieret', 'Luk', 'Fjern kontoen fra denne enhed', 'Intet netværk. Registrering kræver forbindelse.', 'Tidsudløb', 'Navnet er taget', 'Navnet skal være 2–16 tegn, uden vinkelparenteser eller skråstreger', 'Navnet er ikke tilladt', 'Registrering mislykkedes', 'Registreret'],
    "nb_NO": ['Konto', 'Én konto for alle fem versjoner. Ingen telefon, ingen e-post.', 'Opprett konto', 'Generer ID', 'Dette trinnet krever nettverk. Serveren tildeler ID-en.', 'Konto-ID', 'Neste', 'Visningsnavn', 'Unikt i alle fem versjoner. Kan ikke endres senere.', 'Fullfør', 'Jeg har allerede en ID', 'Skriv inn ID og gjenopprettingskode for å bruke kontoen her', 'Gjenopprettingskode', 'Kopier', 'Kopiert', 'Lukk', 'Fjern kontoen fra denne enheten', 'Ingen nettverk. Registrering krever tilkobling.', 'Tidsavbrudd', 'Navnet er opptatt', 'Navnet må være 2–16 tegn, uten vinkelparenteser eller skråstreker', 'Navnet er ikke tillatt', 'Registreringen mislyktes', 'Registrert'],
    "fi_FI": ['Tili', 'Yksi tili kaikissa viidessä versiossa. Ei puhelinta, ei sähköpostia.', 'Luo tili', 'Luo ID', 'Tämä vaihe vaatii verkon. Palvelin antaa ID:n.', 'Tilin ID', 'Seuraava', 'Näyttönimi', 'Yksilöllinen kaikissa viidessä versiossa. Ei voi muuttaa myöhemmin.', 'Valmis', 'Minulla on jo ID', 'Anna ID ja palautuskoodi, jotta voit käyttää tiliä tällä laitteella', 'Palautuskoodi', 'Kopioi', 'Kopioitu', 'Sulje', 'Poista tili tältä laitteelta', 'Ei verkkoa. Rekisteröinti vaatii yhteyden.', 'Aikakatkaisu', 'Nimi on varattu', 'Nimen pituus 2–16 merkkiä, ei kulmasulkeita tai kauttaviivoja', 'Nimi ei ole sallittu', 'Rekisteröinti epäonnistui', 'Rekisteröity'],
    "cs_CZ": ['Účet', 'Jeden účet pro všech pět verzí. Bez telefonu a e-mailu.', 'Vytvořit účet', 'Vygenerovat ID', 'Tento krok vyžaduje síť. ID přiděluje server.', 'ID účtu', 'Další', 'Zobrazované jméno', 'Jedinečné ve všech pěti verzích. Nelze později změnit.', 'Dokončit', 'Už mám ID', 'Zadej ID a kód pro obnovení, aby se účet použil na tomto zařízení', 'Kód pro obnovení', 'Kopírovat', 'Zkopírováno', 'Zavřít', 'Odebrat účet z tohoto zařízení', 'Bez sítě. Registrace vyžaduje připojení.', 'Časový limit', 'Toto jméno je obsazené', 'Jméno 2–16 znaků, bez lomených závorek a lomítek', 'Toto jméno není povoleno', 'Registrace se nezdařila', 'Registrováno'],
    "hu_HU": ['Fiók', 'Egy fiók mind az öt változathoz. Telefon és e-mail nélkül.', 'Fiók létrehozása', 'ID létrehozása', 'Ehhez a lépéshez hálózat kell. Az ID-t a szerver adja.', 'Fiók ID', 'Tovább', 'Megjelenő név', 'Egyedi mind az öt változatban. Később nem módosítható.', 'Befejezés', 'Már van ID-m', 'Add meg az ID-t és a helyreállító kódot, hogy itt is ezt a fiókot használd', 'Helyreállító kód', 'Másolás', 'Másolva', 'Bezárás', 'Fiók eltávolítása erről az eszközről', 'Nincs hálózat. A regisztrációhoz kapcsolat kell.', 'Időtúllépés', 'Ez a név foglalt', 'A név 2–16 karakter, nem tartalmazhat csúcsos zárójelet vagy perjelet', 'Ez a név nem használható', 'Sikertelen regisztráció', 'Regisztrálva'],
    "ro_RO": ['Cont', 'Un cont pentru toate cele cinci versiuni. Fără telefon și e-mail.', 'Creează cont', 'Generează ID', 'Acest pas necesită rețea. ID-ul este atribuit de server.', 'ID cont', 'Mai departe', 'Nume afișat', 'Unic în toate cele cinci versiuni. Nu poate fi schimbat ulterior.', 'Finalizează', 'Am deja un ID', 'Introdu ID-ul și codul de recuperare pentru a folosi contul aici', 'Cod de recuperare', 'Copiază', 'Copiat', 'Închide', 'Elimină contul de pe acest dispozitiv', 'Fără rețea. Înregistrarea necesită conexiune.', 'Timp expirat', 'Numele este deja folosit', 'Numele trebuie să aibă 2–16 caractere, fără paranteze unghiulare sau bare', 'Numele nu este permis', 'Înregistrare eșuată', 'Înregistrat'],
    "bg_BG": ['Акаунт', 'Един акаунт за всичките пет версии. Без телефон и имейл.', 'Създай акаунт', 'Генерирай ID', 'Тази стъпка изисква мрежа. ID се задава от сървъра.', 'ID на акаунта', 'Напред', 'Показвано име', 'Уникално в петте версии. Не може да се промени после.', 'Завърши', 'Вече имам ID', 'Въведи ID и код за възстановяване, за да ползваш акаунта тук', 'Код за възстановяване', 'Копирай', 'Копирано', 'Затвори', 'Премахни акаунта от това устройство', 'Няма мрежа. Регистрацията изисква връзка.', 'Изтече времето', 'Това име е заето', 'Името трябва да е 2–16 знака, без ъглови скоби и наклонени черти', 'Това име не е разрешено', 'Регистрацията не успя', 'Регистриран'],
    "el_GR": ['Λογαριασμός', 'Ένας λογαριασμός σε όλες τις πέντε εκδόσεις. Χωρίς τηλέφωνο και email.', 'Δημιουργία λογαριασμού', 'Δημιουργία ID', 'Αυτό το βήμα απαιτεί δίκτυο. Το ID το δίνει ο διακομιστής.', 'ID λογαριασμού', 'Επόμενο', 'Εμφανιζόμενο όνομα', 'Μοναδικό σε όλες τις πέντε εκδόσεις. Δεν αλλάζει μετά.', 'Ολοκλήρωση', 'Έχω ήδη ID', 'Βάλε ID και κωδικό ανάκτησης για να χρησιμοποιήσεις τον λογαριασμό εδώ', 'Κωδικός ανάκτησης', 'Αντιγραφή', 'Αντιγράφηκε', 'Κλείσιμο', 'Αφαίρεση λογαριασμού από αυτή τη συσκευή', 'Χωρίς δίκτυο. Η εγγραφή απαιτεί σύνδεση.', 'Έληξε ο χρόνος', 'Το όνομα χρησιμοποιείται', 'Το όνομα θέλει 2–16 χαρακτήρες, χωρίς αγκύλες ή κάθετες', 'Το όνομα δεν επιτρέπεται', 'Η εγγραφή απέτυχε', 'Εγγεγραμμένος'],
    "uk_UA": ['Акаунт', 'Один акаунт на всі п\'ять версій. Без телефону й пошти.', 'Створити акаунт', 'Створити ID', 'Цей крок потребує мережі. ID видає сервер.', 'ID акаунта', 'Далі', 'Показуване ім\'я', 'Унікальне в усіх п\'яти версіях. Змінити не можна.', 'Завершити', 'У мене вже є ID', 'Введи ID і код відновлення, щоб використовувати акаунт тут', 'Код відновлення', 'Копіювати', 'Скопійовано', 'Закрити', 'Прибрати акаунт із цього пристрою', 'Немає мережі. Реєстрація потребує з\'єднання.', 'Час вичерпано', 'Це ім\'я вже зайняте', 'Ім\'я: 2–16 символів, без кутових дужок і скісних рисок', 'Це ім\'я недоступне', 'Реєстрація не вдалася', 'Зареєстровано'],
    "id_ID": ['Akun', 'Satu akun untuk kelima versi. Tanpa nomor telepon dan email.', 'Buat akun', 'Buat ID', 'Langkah ini butuh jaringan. ID diberikan server.', 'ID akun', 'Lanjut', 'Nama tampilan', 'Unik di kelima versi. Tidak bisa diubah nanti.', 'Selesai', 'Saya sudah punya ID', 'Masukkan ID dan kode pemulihan untuk memakai akun ini di sini', 'Kode pemulihan', 'Salin', 'Tersalin', 'Tutup', 'Hapus akun dari perangkat ini', 'Tidak ada jaringan. Pendaftaran butuh koneksi.', 'Waktu habis', 'Nama itu sudah dipakai', 'Nama 2–16 karakter, tanpa tanda kurung siku atau garis miring', 'Nama itu tidak diizinkan', 'Pendaftaran gagal', 'Terdaftar'],
    "vi_VN": ['Tài khoản', 'Một tài khoản cho cả năm bản. Không cần số điện thoại và email.', 'Tạo tài khoản', 'Tạo ID', 'Bước này cần mạng. Máy chủ cấp ID.', 'ID tài khoản', 'Tiếp', 'Tên hiển thị', 'Duy nhất trên cả năm bản. Không đổi được sau đó.', 'Hoàn tất', 'Tôi đã có ID', 'Nhập ID và mã khôi phục để dùng tài khoản này ở đây', 'Mã khôi phục', 'Sao chép', 'Đã sao chép', 'Đóng', 'Gỡ tài khoản khỏi thiết bị này', 'Không có mạng. Đăng ký cần kết nối.', 'Hết thời gian', 'Tên này đã có người dùng', 'Tên phải 2–16 ký tự, không có ngoặc nhọn hay dấu gạch chéo', 'Tên này không được phép', 'Đăng ký thất bại', 'Đã đăng ký'],
    "th_TH": ['บัญชี', 'บัญชีเดียวใช้ได้ทั้งห้าเวอร์ชัน ไม่ต้องใช้เบอร์โทรหรืออีเมล', 'สร้างบัญชี', 'สร้าง ID', 'ขั้นนี้ต้องใช้อินเทอร์เน็ต เซิร์ฟเวอร์เป็นผู้กำหนด ID', 'ID บัญชี', 'ถัดไป', 'ชื่อที่แสดง', 'ไม่ซ้ำในทั้งห้าเวอร์ชัน และเปลี่ยนภายหลังไม่ได้', 'เสร็จสิ้น', 'มี ID อยู่แล้ว', 'กรอก ID และรหัสกู้คืนเพื่อใช้บัญชีนี้บนเครื่องนี้', 'รหัสกู้คืน', 'คัดลอก', 'คัดลอกแล้ว', 'ปิด', 'นำบัญชีออกจากเครื่องนี้', 'ไม่มีการเชื่อมต่อ การสมัครต้องใช้อินเทอร์เน็ต', 'หมดเวลา', 'ชื่อนี้ถูกใช้แล้ว', 'ชื่อต้องมี 2–16 ตัวอักษร ห้ามมีวงเล็บแหลมหรือสแลช', 'ชื่อนี้ใช้ไม่ได้', 'สมัครไม่สำเร็จ', 'ลงทะเบียนแล้ว'],
    "ar_SA": ['الحساب', 'حساب واحد لكل الإصدارات الخمس. دون رقم هاتف أو بريد.', 'إنشاء حساب', 'توليد المعرّف', 'هذه الخطوة تحتاج الشبكة. الخادم يمنح المعرّف.', 'معرّف الحساب', 'التالي', 'الاسم الظاهر', 'فريد في الإصدارات الخمس، ولا يمكن تغييره لاحقًا.', 'إنهاء', 'لديّ معرّف', 'أدخل المعرّف ورمز الاستعادة لاستخدام الحساب هنا', 'رمز الاستعادة', 'نسخ', 'تم النسخ', 'إغلاق', 'إزالة الحساب من هذا الجهاز', 'لا توجد شبكة. التسجيل يحتاج اتصالًا.', 'انتهت المهلة', 'هذا الاسم مستخدم', 'الاسم من 2 إلى 16 حرفًا، دون أقواس زاوية أو شرطات مائلة', 'هذا الاسم غير مسموح', 'فشل التسجيل', 'تم التسجيل'],
    "he_IL": ['חשבון', 'חשבון אחד לכל חמש הגרסאות. בלי טלפון ובלי אימייל.', 'יצירת חשבון', 'יצירת מזהה', 'השלב הזה דורש רשת. השרת מקצה את המזהה.', 'מזהה חשבון', 'הבא', 'שם תצוגה', 'ייחודי בכל חמש הגרסאות. אי אפשר לשנות אחר כך.', 'סיום', 'יש לי מזהה', 'הזן מזהה וקוד שחזור כדי להשתמש בחשבון במכשיר הזה', 'קוד שחזור', 'העתקה', 'הועתק', 'סגירה', 'הסרת החשבון מהמכשיר הזה', 'אין רשת. ההרשמה דורשת חיבור.', 'פסק זמן', 'השם הזה תפוס', 'השם 2–16 תווים, בלי סוגריים זוויתיים או קווים נטויים', 'השם הזה אסור', 'ההרשמה נכשלה', 'נרשם'],
    "hi_IN": ['खाता', 'पाँचों बिल्ड में एक ही खाता। फ़ोन नंबर और ईमेल की ज़रूरत नहीं।', 'खाता बनाएँ', 'ID बनाएँ', 'इस चरण में नेटवर्क चाहिए। ID सर्वर देता है।', 'खाता ID', 'आगे', 'दिखने वाला नाम', 'पाँचों बिल्ड में अनूठा। बाद में बदला नहीं जा सकता।', 'पूरा करें', 'मेरे पास ID है', 'इस डिवाइस पर यही खाता इस्तेमाल करने के लिए ID और रिकवरी कोड डालें', 'रिकवरी कोड', 'कॉपी', 'कॉपी हो गया', 'बंद करें', 'इस डिवाइस से खाता हटाएँ', 'नेटवर्क नहीं है। पंजीकरण के लिए कनेक्शन चाहिए।', 'समय समाप्त', 'यह नाम पहले से लिया गया है', 'नाम 2–16 वर्ण, तीर कोष्ठक या स्लैश नहीं', 'यह नाम मान्य नहीं', 'पंजीकरण विफल', 'पंजीकृत']
  };

  var T = {};
  for (var i = 0; i < KEYS.length; i++) T[KEYS[i]] = i;

  function lang() {
    var l = (window.MCT_LANG && window.MCT_LANG.resolved && window.MCT_LANG.resolved()) || 'zh_CN';
    if (!UI[l]) l = (String(l).toLowerCase().indexOf('zh') === 0) ? 'zh_CN' : 'en_US';
    return l;
  }
  function t(k) {
    var a = UI[lang()] || UI.en_US;
    return a[T[k]] != null ? a[T[k]] : UI.en_US[T[k]];
  }

  /* ---------- 本地状态 ---------- (---------- local state ----------) */
  var ACC = null;
  try { ACC = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { ACC = null; }
  function syncRole() {
    if (!ACC || ACC.role || !navigator.onLine) return;
    api('/bind', { id: ACC.id, code: ACC.code }).then(function (r) {
      if (r && r.role) { ACC.role = r.role; save(ACC); paintBtn(); if (document.getElementById('mctAcc')) render(); }
    }).catch(function () { });
  }

  function save(a) {
    ACC = a;
    if (a && a.role == null) a.role = '';
    try { a ? localStorage.setItem(KEY, JSON.stringify(a)) : localStorage.removeItem(KEY); } catch (e) { }
    paintBtn();
  }

  function platform() {
    var u = (navigator.userAgent || '') + '|' + (navigator.platform || '');
    if (/Android/i.test(u)) return 'android';
    if (/iPhone|iPad|iPod/i.test(u)) return 'ios';
    if (/Windows/i.test(u)) return 'windows';
    if (/Mac/i.test(u)) return 'mac';
    if (/Linux/i.test(u)) return 'linux';
    return 'web';
  }

  /* ---------- 网络 ---------- (---------- network ----------) */
  function api(path, body) {
    return new Promise(function (res, rej) {
      if (navigator.onLine === false) return rej({ code: 'offline' });
      var c = ('AbortController' in window) ? new AbortController() : null;
      var timer = setTimeout(function () { if (c) c.abort(); rej({ code: 'timeout' }); }, 12000);
      var opt = { cache: 'no-store', headers: { 'content-type': 'application/json' } };
      if (c) opt.signal = c.signal;
      if (body) { opt.method = 'POST'; opt.body = JSON.stringify(body); }
      fetch(BASE + path, opt).then(function (r) {
        return r.text().then(function (txt) {
          clearTimeout(timer);
          var j = null;
          try { j = JSON.parse(txt); } catch (e) { j = null; }
          if (!r.ok) return rej({ code: j && j.error ? j.error : 'http', status: r.status });
          if (!j) return rej({ code: 'parse' });
          res(j);
        });
      }).catch(function (e) {
        clearTimeout(timer);
        var m = String(e && e.message || e);
        if (/abort/i.test(m)) return rej({ code: 'timeout' });
        rej({ code: 'net', detail: m.slice(0, 120) });
      });
    });
  }

  function errText(e) {
    var c = e && e.code;
    if (c === 'offline') return t('offline');
    if (c === 'timeout') return t('timeout');
    if (c === 'name_taken') return t('taken');
    if (c === 'name_short' || c === 'name_long' || c === 'name_invalid') return t('badName');
    if (c === 'name_reserved') return t('reserved');
    if (c === 'not_configured') return t('fail') + ' · 503 not_configured';
    if (c === 'rate_limited') return t('fail') + ' · 429 too many';
    if (c === 'no_pending' || c === 'ticket_expired' || c === 'ticket_mismatch') return t('fail') + ' · ' + c;
    if (c === 'no_account') return t('fail') + ' · no account';
    if (c === 'bad_code') return t('fail') + ' · wrong code';
    if (c === 'http') return t('fail') + ' · HTTP ' + (e.status || '?');
    if (c === 'net') return t('fail') + ' · net::ERR_CONNECTION_FAILED';
    return t('fail');
  }

  /* ---------- 样式 ---------- (---------- styles ----------) */
  var CSS = [
    '#mctAcc{position:fixed;inset:0;z-index:9994;display:none;background:rgba(4,7,12,.72);backdrop-filter:blur(3px)}',
    '#mctAcc.on{display:flex;align-items:center;justify-content:center;padding:16px}',
    '#mctAcc .box{width:min(560px,100%);max-height:88vh;overflow:auto;background:var(--modalbg,#111827);color:var(--fg,#e5e7eb);border:1px solid var(--line3,#1f2937);border-radius:16px;padding:20px 20px 16px;box-shadow:0 24px 60px rgba(0,0,0,.5)}',
    '#mctAcc h3{margin:0 0 4px;font-size:18px;color:var(--fg,#e5e7eb);font-weight:600}#mctAcc .sub{margin:0 0 14px;font-size:12.5px;color:var(--sub,#9ca3af);line-height:1.5}',
    '#mctAcc .idbox{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:21px;letter-spacing:1.5px;background:var(--bg2,#0b1220);border:1px dashed var(--line3,#334155);border-radius:10px;padding:12px;text-align:center;margin:6px 0 12px;user-select:all}',
    '#mctAcc input{width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid var(--line3,#334155);background:var(--bg2,#0b1220);color:var(--fg,#e5e7eb);font-size:15px;outline:none}',
    '#mctAcc input:focus{border-color:var(--primary,#3b82f6)}',
    '#mctAcc .hint{font-size:12px;color:var(--sub,#9ca3af);margin:6px 0 0;min-height:16px}',
    '#mctAcc .hint.bad{color:#f87171}#mctAcc .hint.good{color:#34d399}',
    '#mctAcc button{border:1px solid var(--line3,#334155);background:var(--line3,#1f2937);color:var(--fg,#e5e7eb);border-radius:10px;padding:10px 14px;font-size:14px;cursor:pointer}',
    '#mctAcc button.primary{background:#2563eb;border-color:#2563eb;color:#fff;font-weight:600}',
    '#mctAcc button:disabled{opacity:.55;cursor:default}',
    '#mctAcc .row{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}',
    '#mctAcc .row.end{justify-content:flex-end}',
    '#mctAcc .kv{display:grid;grid-template-columns:88px 1fr;gap:6px 10px;font-size:13.5px;margin:10px 0}',
    '#mctAcc .kv b{color:var(--sub,#9ca3af);font-weight:500}',
    '#mctAcc .kv span{font-family:ui-monospace,Menlo,Consolas,monospace;word-break:break-all;color:var(--fg,#e5e7eb)}',
    '#mctAcc .err{margin-top:10px;font-size:13px;color:#fca5a5;line-height:1.5}',
    '#mctAcc .note{font-size:12px;color:var(--sub,#6b7280);line-height:1.5;margin-top:12px}',
    '#btnAcc.register{border-color:#2563eb;color:#93c5fd}',
    '#mctAcc .badge{display:inline-block;margin-left:8px;padding:1px 8px;border-radius:999px;' +
      'background:linear-gradient(135deg,#fbbf24,#d97706);color:var(--line3,#1f2937);font-size:11px;font-weight:700;' +
      'vertical-align:2px;font-style:normal}',
    '#mctAcc .team{margin-top:16px;padding-top:12px;border-top:1px solid var(--line3,#1f2937)}',
    '#mctAcc .team h4{margin:0 0 8px;font-size:13px;color:var(--sub,#9ca3af);font-weight:600}',
    '#mctAcc .team .tr{display:flex;align-items:center;gap:8px;font-size:12px;padding:3px 0}',
    '#mctAcc .team .tr b{color:var(--fg,#e5e7eb);font-weight:600}',
    '#mctAcc .team .tr span{color:var(--sub,#6b7280);font-family:ui-monospace,Menlo,Consolas,monospace}'
  ].join('\n');

  function h(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  var root = null, stage = 'idle', pend = null;

  function build() {
    if (document.getElementById('mctAcc')) return;
    var st = h('style'); st.textContent = CSS; document.head.appendChild(st);
    root = h('div'); root.id = 'mctAcc';
    // 文案已按 33 语言字典自行渲染，禁止两套翻译器再改一遍： (All copy is already rendered from the 33-language dictionaries; no second translator may touch it:)
    // data-i18n-skip → 主程序 assets_app.js 的 TreeWalker（Di）跳过 (data-i18n-skip -> skipped by the TreeWalker (Di) in assets_app.js)
    // data-noi18n   → js/i18n-fallback.js 兜底翻译层跳过 (data-noi18n   -> skipped by the fallback layer in js/i18n-fallback.js)
    root.setAttribute('data-i18n-skip', '');
    root.setAttribute('data-noi18n', '1');
    root.addEventListener('click', function (e) { if (e.target === root) close(); });
    document.body.appendChild(root);
  }

  function close() { if (root) root.classList.remove('on'); }

  function head(box, title, sub) {
    box.appendChild(h('h3', null, title));
    if (sub) box.appendChild(h('p', 'sub', sub));
  }

  function render() {
    build();
    root.innerHTML = '';
    // 阿拉伯语/希伯来语等从右向左书写，弹层内部整体镜像，避免混排错位 (Right-to-left scripts such as Arabic and Hebrew: the whole overlay is mirrored so mixed lines do not misalign)
    root.dir = /^(ar|he|fa|ur)/i.test(lang()) ? 'rtl' : 'ltr';
    var box = h('div', 'box');
    root.appendChild(box);

    if (ACC) { renderAccount(box); renderTeam(box); return; }
    (stage === 'bind' ? renderBind(box) : (stage === 'id' ? renderName(box) : renderStart(box)));
    renderTeam(box);
  }

  function renderStart(box) {
    head(box, t('reg'), t('s'));
    var err = h('div', 'err');
    var b1 = h('button', 'primary', t('gen'));
    b1.onclick = function () {
      err.textContent = '';
      if (navigator.onLine === false) { err.textContent = t('offline'); return; }
      b1.disabled = true; b1.textContent = '…';
      api('/new', { platform: platform() }).then(function (r) {
        pend = { id: r.id, ticket: r.ticket, at: Date.now() };
        stage = 'id';
        render();
      }).catch(function (e) {
        err.textContent = errText(e);
        b1.disabled = false; b1.textContent = t('gen');
      });
    };
    var row = h('div', 'row'); row.appendChild(b1);
    box.appendChild(row);
    box.appendChild(h('p', 'note', t('genTip')));
    box.appendChild(err);

    var b2 = h('button', null, t('have'));
    b2.onclick = function () { stage = 'bind'; render(); };
    var r2 = h('div', 'row end'); r2.appendChild(b2); box.appendChild(r2);
  }

  function renderName(box) {
    head(box, t('nick'), t('nickTip'));
    box.appendChild(h('div', 'idbox', pend.id));
    var inp = h('input');
    inp.maxLength = 20;
    inp.placeholder = t('nick');
    inp.autocomplete = 'off';
    box.appendChild(inp);
    var hint = h('p', 'hint', '');
    box.appendChild(hint);
    var err = h('div', 'err');

    var b = h('button', 'primary', t('done'));
    b.disabled = true;
    var timer = 0, lastFree = false;

    function localCheck(v) {
      var s = String(v || '').normalize('NFKC').replace(/[\u200B-\u200F\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
      if (Array.from(s).length < 2) return 'name_short';
      if (Array.from(s).length > 16) return 'name_long';
      if (!/[\p{L}\p{N}]/u.test(s)) return 'name_invalid';
      if (/[<>\\/]/.test(s)) return 'name_invalid';
      return '';
    }

    inp.oninput = function () {
      clearTimeout(timer);
      var v = inp.value;
      var le = localCheck(v);
      if (le) {
        hint.className = 'hint bad'; hint.textContent = errText({ code: le });
        b.disabled = true; lastFree = false; return;
      }
      hint.className = 'hint'; hint.textContent = '…'; b.disabled = true;
      timer = setTimeout(function () {
        fetch(BASE + '/check?name=' + encodeURIComponent(inp.value), { cache: 'no-store' })
          .then(function (r) { return r.json(); })
          .then(function (j) {
            if (j && j.free) { hint.className = 'hint good'; hint.textContent = '✓'; b.disabled = false; lastFree = true; }
            else { hint.className = 'hint bad'; hint.textContent = errText({ code: (j && j.error) || 'name_taken' }); b.disabled = true; lastFree = false; }
          })
          .catch(function () { hint.className = 'hint bad'; hint.textContent = errText({ code: 'net' }); b.disabled = true; });
      }, 450);
    };

    b.onclick = function () {
      if (!lastFree || !pend) return;
      err.textContent = '';
      b.disabled = true; b.textContent = '…';
      api('/name', { id: pend.id, ticket: pend.ticket, name: inp.value }).then(function (r) {
        save({ id: r.id, name: r.name, code: r.code, platform: r.platform || platform(), role: r.role || '', at: Date.now() });
        stage = 'idle'; pend = null;
        render();
      }).catch(function (e) {
        err.textContent = errText(e);
        b.disabled = false; b.textContent = t('done');
      });
    };

    var row = h('div', 'row');
    var back = h('button', null, t('close'));
    back.onclick = function () { stage = 'idle'; pend = null; render(); };
    row.appendChild(b); row.appendChild(back);
    box.appendChild(row);
    box.appendChild(err);
    setTimeout(function () { try { inp.focus(); } catch (e) { } }, 30);
  }

  function renderBind(box) {
    head(box, t('have'), t('bindTip'));
    var i1 = h('input'); i1.placeholder = 'MCB-XXXX-XXXX'; i1.autocomplete = 'off';
    box.appendChild(i1);
    var sp = h('div'); sp.style.height = '8px'; box.appendChild(sp);
    var i2 = h('input'); i2.placeholder = t('code'); i2.autocomplete = 'off';
    box.appendChild(i2);
    var err = h('div', 'err');
    var b = h('button', 'primary', t('next'));
    b.onclick = function () {
      err.textContent = '';
      if (navigator.onLine === false) { err.textContent = t('offline'); return; }
      b.disabled = true; b.textContent = '…';
      api('/bind', { id: i1.value, code: i2.value }).then(function (r) {
        save({ id: r.id, name: r.name, code: i2.value.trim().toUpperCase(), platform: platform(), role: r.role || '', at: Date.now() });
        stage = 'idle'; render();
      }).catch(function (e) {
        err.textContent = errText(e);
        b.disabled = false; b.textContent = t('next');
      });
    };
    var back = h('button', null, t('close'));
    back.onclick = function () { stage = 'idle'; render(); };
    var row = h('div', 'row'); row.appendChild(b); row.appendChild(back);
    box.appendChild(row); box.appendChild(err);
  }

  function renderAccount(box) {
    head(box, t('okdone'), t('s'));
    var kv = h('div', 'kv');
    kv.appendChild(h('b', null, t('id'))); kv.appendChild(h('span', null, ACC.id));
    kv.appendChild(h('b', null, t('nick')));
    var nameCell = h('span', null, ACC.name);
    if (ACC.role) nameCell.appendChild(h('i', 'badge', t('founder')));
    kv.appendChild(nameCell);
    kv.appendChild(h('b', null, t('code'))); kv.appendChild(h('span', null, ACC.code || '—'));
    box.appendChild(kv);

    var cp = h('button', null, t('copy'));
    cp.onclick = function () {
      var txt = ACC.id + ' / ' + ACC.name + ' / ' + (ACC.code || '');
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () {
        cp.textContent = t('copied'); setTimeout(function () { cp.textContent = t('copy'); }, 1400);
      }).catch(function () { cp.textContent = '✗'; });
    };
    var cl = h('button', 'primary', t('close')); cl.onclick = close;
    var row = h('div', 'row'); row.appendChild(cp); row.appendChild(cl);
    box.appendChild(row);

    var out = h('button', null, t('out'));
    out.style.marginTop = '14px'; out.style.borderColor = '#7f1d1d'; out.style.color = '#fca5a5';
    out.onclick = function () {
      if (!confirm(t('out') + ' ?')) return;
      save(null); render();
    };
    box.appendChild(out);
    box.appendChild(h('p', 'note', t('bindTip')));
  }

  /* ---------- 官方团队名单 ---------- (---------- official team list ----------) */
  var TEAM = null, teamLoading = false;
  function renderTeam(box) {
    var wrap = h('div', 'team');
    box.appendChild(wrap);
    function paint() {
      wrap.innerHTML = '';
      wrap.appendChild(h('h4', null, t('team')));
      if (!TEAM || !TEAM.length) { wrap.appendChild(h('div', 'tr', '—')); return; }
      TEAM.forEach(function (x) {
        var row = h('div', 'tr');
        row.appendChild(h('b', null, x.name));
        if (x.role) row.appendChild(h('i', 'badge', t('founder')));
        row.appendChild(h('span', null, x.id));
        wrap.appendChild(row);
      });
    }
    if (TEAM) return paint();
    wrap.appendChild(h('h4', null, t('team')));
    wrap.appendChild(h('div', 'tr', '…'));
    if (teamLoading) return;
    teamLoading = true;
    fetch(BASE + '/team', { method: 'GET' }).then(function (r) { return r.json(); }).then(function (j) {
      TEAM = (j && j.list) || [];
    }).catch(function () { TEAM = []; }).then(function () { teamLoading = false; paint(); });
  }

  /* ---------- 顶栏按钮 ---------- (---------- top-bar buttons ----------) */
  function paintBtn() {
    var b = document.getElementById('btnAcc');
    if (!b) return;
    if (ACC) {
      b.textContent = (ACC.role ? '★ ' : '') + ACC.id.slice(-9);
      b.title = ACC.name + (ACC.role ? ' · ' + t('founder') : '') + ' · ' + ACC.id;
      b.classList.remove('register');
    }
    else { b.textContent = t('reg'); b.title = t('s'); b.classList.add('register'); }
  }

  function install() {
    setTimeout(syncRole, 1200);
    var bar = document.querySelector('header .hdrctl');
    if (!bar) return;
    if (!document.getElementById('btnAcc')) {
      var b = document.createElement('button');
      b.id = 'btnAcc';
      b.className = 'ghost';
      b.type = 'button';
      b.setAttribute('data-i18n-skip', '');
      b.setAttribute('data-noi18n', '1');
      bar.insertBefore(b, bar.firstChild);
      b.onclick = function () { build(); stage = ACC ? 'idle' : (pend ? 'id' : 'idle'); render(); root.classList.add('on'); };
    }
    paintBtn();
    window.addEventListener('storage', function (e) { if (e.key === KEY) { try { ACC = JSON.parse(e.newValue || 'null'); } catch (x) { } paintBtn(); } });
    document.addEventListener('mctlangchange', paintBtn);
  }

  window.MCTACC = {
    get: function () { return ACC; },
    platform: platform,
    open: function () { build(); render(); root.classList.add('on'); },
    base: BASE,
    t: t, lang: lang
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
})();