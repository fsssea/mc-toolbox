#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 assets/js/nbt-labels.js —— level.dat 全部键的译名数据 + 取数逻辑。

口径（2026-12 用户拍板）：
  · 官方语言文件里有现成词条的键（createWorldScreen.* / options.* …），直接用官方词条，
    这样 27 种基岩语言 + 6 种 Java 语言自动跟着官方翻译走，不靠我们自己翻。
  · 官方没有词条的技术键（版本号、广播意图、abilities 权限…），自己写简中/繁中/英/日/韩/德/法/西/葡/俄 10 种，
    其余语言回落到英文说明（不是裸 camelCase）。
  · 完全不认识的键（新版本新增）按 camelCase 拆词，输出可读英文，永不再爆裸键名。

用法：python3 _tools/gen_nbt_labels.py
"""
import json, os, re, io

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'js', 'nbt-labels.js')

# ---------------------------------------------------------------- 官方词条映射
OFF = {
    "LevelName": "createWorldScreen.levelName",
    "RandomSeed": "createWorldScreen.levelSeed",
    "GameType": "createWorldScreen.gameMode",
    "ForceGameType": "createWorldScreen.gameMode",
    "Generator": "createWorldScreen.worldType",
    "Difficulty": "options.difficulty",
    "IsHardcore": "createWorldScreen.isHardcore",
    "FlatWorldLayers": "createWorldScreen.flatWorld",
    "daylightCycle": "createWorldScreen.daylightcycle",
    "dodaylightcycle": "createWorldScreen.daylightcycle",
    "dofiretick": "createWorldScreen.fireSpreads",
    "doimmediaterespawn": "createWorldScreen.immediaterespawn",
    "doinsomnia": "createWorldScreen.playerSleep",
    "domobloot": "createWorldScreen.mobLoot",
    "domobspawning": "createWorldScreen.mobSpawn",
    "spawnMobs": "createWorldScreen.mobSpawn",
    "doentitydrops": "createWorldScreen.entitiesdroploot",
    "dotiledrops": "createWorldScreen.tileDrops",
    "doweathercycle": "createWorldScreen.weathercycle",
    "keepinventory": "createWorldScreen.keepInventory",
    "mobgriefing": "createWorldScreen.mobgriefing",
    "naturalregeneration": "createWorldScreen.naturalregeneration",
    "pvp": "createWorldScreen.pvp.name",
    "spawnradius": "createWorldScreen.respawnRadius",
    "randomtickspeed": "createWorldScreen.randomtickspeed",
    "showcoordinates": "createWorldScreen.showCoordinates.name",
    "commandblocksenabled": "createWorldScreen.commandblocksenabled.name",
    "respawnblocksexplode": "createWorldScreen.respawnblocksexplode.name",
    "tntexplodes": "createWorldScreen.tntexplodes.name",
    "bonusChestEnabled": "createWorldScreen.bonusChest.name",
    "bonusChestSpawned": "createWorldScreen.bonusChest.name",
    "startWithMapEnabled": "createWorldScreen.startWithMap.name",
    "experiments": "createWorldScreen.experimentalgameplay",
    "MultiplayerGame": "createWorldScreen.multiplayer.settings",
    "MultiplayerGameIntent": "createWorldScreen.multiplayer.settings",
    "LANBroadcast": "createWorldScreen.multiplayer.settings",
    "LANBroadcastIntent": "createWorldScreen.multiplayer.settings",
    "recipesunlock": "createWorldScreen.recipesUnlock.name",
    "playersSleepingPercentage": "createWorldScreen.playerSleepPercentage.name",
    "serverChunkTickRange": "createWorldScreen.serverSimDistance",
    "alwaysDay": "createWorldScreen.alwaysDay.name",
    "showdaysplayed": "createWorldScreen.showDaysPlayed.name",
    "mobGriefing": "createWorldScreen.mobgriefing.name",
}

# ------------------------------------------------------- 6 种 Java 独有语言的备用词条
# 基岩版没有 ro/vi/th/ar/he/hi 的语言文件，这几种语言用官方 Java 语言文件里语义相同的词条
JAV = {
    "Difficulty": "options.difficulty",
    "GameType": "selectWorld.gameMode",
    "ForceGameType": "selectWorld.gameMode",
    "LevelName": "selectWorld.world",
    "RandomSeed": "selectWorld.seedInfo",
    "keepinventory": "gamerule.keepInventory",
    "dofiretick": "gamerule.doFireTick",
    "domobspawning": "gamerule.doMobSpawning",
    "doentitydrops": "gamerule.doEntityDrops",
    "dotiledrops": "gamerule.doTileDrops",
    "domobloot": "gamerule.doMobLoot",
    "doweathercycle": "gamerule.doWeatherCycle",
    "daylightcycle": "gamerule.doDaylightCycle",
    "dodaylightcycle": "gamerule.doDaylightCycle",
    "drowningdamage": "gamerule.drowningDamage",
    "falldamage": "gamerule.fallDamage",
    "firedamage": "gamerule.fireDamage",
    "naturalregeneration": "gamerule.naturalRegeneration",
    "randomtickspeed": "gamerule.randomTickSpeed",
    "spawnradius": "gamerule.spawnRadius",
    "maxcommandchainlength": "gamerule.maxCommandChainLength",
    "showdeathmessages": "gamerule.showDeathMessages",
    "sendcommandfeedback": "gamerule.sendCommandFeedback",
    "commandblockoutput": "gamerule.commandBlockOutput",
    "playersSleepingPercentage": "gamerule.playersSleepingPercentage",
    "pvp": "gamerule.pvp",
}

# ------------------------------------------------- 手写译名（官方没有的键）
# key | zh_CN | zh_TW | en_US | ja_JP | ko_KR | de_DE | fr_FR | es_ES | pt_BR | ru_RU
OWN_ROWS = """
baseGameVersion|基础游戏版本|基礎遊戲版本|Base game version|基本ゲームのバージョン|기본 게임 버전|Basis-Spielversion|Version de base du jeu|Versión base del juego|Versão base do jogo|Базовая версия игры
commandsEnabled|允许作弊|允許作弊|Cheats enabled|チートを許可|치트 허용|Cheats aktiviert|Triches activées|Trampas activadas|Trapaças ativadas|Читы включены
educationFeaturesEnabled|教育版功能|教育版功能|Education features|教育版の機能|교육용 기능|Bildungsfunktionen|Fonctions Éducation|Funciones de Education|Recursos Education|Функции Education
BiomeOverride|生物群系覆盖|生態域覆寫|Biome override|バイオームの上書き|생물군계 덮어쓰기|Biom-Überschreibung|Remplacement de biome|Anulación de bioma|Substituição de bioma|Переопределение биома
CenterMapsToOrigin|地图以原点为中心|地圖以原點為中心|Maps centered on origin|マップの中心を原点に|지도 원점 중심|Karten um Ursprung zentriert|Cartes centrées sur l'origine|Mapas centrados en el origen|Mapas centrados na origem|Карты с центром в начале координат
ConfirmedPlatformLockedContent|已确认平台锁定内容|已確認平台鎖定內容|Platform-locked content confirmed|プラットフォーム固定コンテンツ確認済み|플랫폼 잠금 콘텐츠 확인됨|Plattformgebundene Inhalte bestätigt|Contenu verrouillé confirmé|Contenido bloqueado confirmado|Conteúdo bloqueado confirmado|Подтверждён заблокированный контент
InventoryVersion|物品栏版本|物品欄版本|Inventory version|インベントリのバージョン|인벤토리 버전|Inventarversion|Version d'inventaire|Versión del inventario|Versão do inventário|Версия инвентаря
NetworkVersion|网络协议版本|網路協定版本|Network protocol version|ネットワークプロトコルのバージョン|네트워크 프로토콜 버전|Netzwerkprotokollversion|Version du protocole réseau|Versión del protocolo de red|Versão do protocolo de rede|Версия сетевого протокола
StorageVersion|存储格式版本|儲存格式版本|Storage format version|ストレージ形式のバージョン|저장 형식 버전|Speicherformatversion|Version du format de stockage|Versión del formato de almacenamiento|Versão do formato de armazenamento|Версия формата хранения
WorldVersion|世界版本号|世界版本號|World version|ワールドのバージョン|월드 버전|Weltversion|Version du monde|Versión del mundo|Versão do mundo|Версия мира
MinimumCompatibleClientVersion|最低兼容客户端版本|最低相容用戶端版本|Min. compatible client version|対応クライアントの最低バージョン|최소 호환 클라이언트 버전|Mindestversion des Clients|Version client minimale compatible|Versión mínima de cliente compatible|Versão mínima de cliente compatível|Минимальная совместимая версия клиента
lastOpenedWithVersion|最后打开时的游戏版本|最後開啟時的遊戲版本|Version it was last opened with|最後に開いたゲームのバージョン|마지막으로 연 게임 버전|Zuletzt geöffnete Spielversion|Version de dernière ouverture|Versión con la que se abrió|Versão com que foi aberto|Версия последнего открытия
Platform|平台标识|平台識別碼|Platform ID|プラットフォーム識別子|플랫폼 식별자|Plattform-Kennung|Identifiant de plateforme|Identificador de plataforma|Identificador da plataforma|Идентификатор платформы
prid|玩家身份标识（PRID）|玩家身分識別碼（PRID）|Player identity (PRID)|プレイヤー識別子（PRID）|플레이어 식별자(PRID)|Spieler-ID (PRID)|Identité du joueur (PRID)|Identidad del jugador (PRID)|Identidade do jogador (PRID)|Идентификатор игрока (PRID)
Time|世界时间（刻）|世界時間（刻）|World time (ticks)|ワールド時間（ティック）|월드 시간(틱)|Weltzeit (Ticks)|Temps du monde (ticks)|Tiempo del mundo (tics)|Tempo do mundo (ticks)|Время мира (тики)
currentTick|当前游戏刻|目前遊戲刻|Current game tick|現在のゲームティック|현재 게임 틱|Aktueller Spiel-Tick|Tick de jeu actuel|Tick de juego actual|Tick de jogo atual|Текущий игровой тик
LastPlayed|最后游玩时间|最後遊玩時間|Last played|最終プレイ日時|마지막 플레이 시각|Zuletzt gespielt|Dernière partie|Última partida|Último acesso|Последняя игра
showdeathmessages|显示死亡消息|顯示死亡訊息|Show death messages|死亡メッセージを表示|사망 메시지 표시|Todesmeldungen anzeigen|Afficher les messages de mort|Mostrar mensajes de muerte|Mostrar mensagens de morte|Показывать сообщения о смерти
showtags|显示名牌|顯示名牌|Show name tags|ネームタグを表示|이름표 표시|Namensschilder anzeigen|Afficher les étiquettes|Mostrar etiquetas|Mostrar etiquetas|Показывать таблички имён
sendcommandfeedback|指令执行反馈|指令執行回饋|Command feedback|コマンド実行の結果表示|명령어 실행 피드백|Befehlsrückmeldung|Retour des commandes|Comentarios de comandos|Retorno de comandos|Отклик команд
commandblockoutput|命令方块输出|命令方塊輸出|Command block output|コマンドブロックの出力|명령 블록 출력|Befehlsblock-Ausgabe|Sortie des blocs de commande|Salida de bloques de comandos|Saída de blocos de comando|Вывод командных блоков
maxcommandchainlength|命令链最大长度|命令鏈最大長度|Max command chain length|コマンドチェーンの最大長|명령 체인 최대 길이|Maximale Befehlskettenlänge|Longueur max. de chaîne|Longitud máx. de cadena|Comprimento máx. de cadeia|Макс. длина цепочки команд
functioncommandlimit|函数命令上限|函式命令上限|Function command limit|ファンクションのコマンド上限|함수 명령 한도|Befehlslimit für Funktionen|Limite de commandes par fonction|Límite de comandos de funciones|Limite de comandos de funções|Лимит команд функций
drowningdamage|溺水伤害|溺水傷害|Drowning damage|溺死ダメージ|익사 피해|Ertrinkungsschaden|Dégâts de noyade|Daño por ahogamiento|Dano por afogamento|Урон от утопления
falldamage|摔落伤害|摔落傷害|Fall damage|落下ダメージ|낙하 피해|Fallschaden|Dégâts de chute|Daño por caída|Dano de queda|Урон от падения
firedamage|火焰伤害|火焰傷害|Fire damage|火ダメージ|화염 피해|Feuerschaden|Dégâts de feu|Daño por fuego|Dano por fogo|Урон от огня
immutableWorld|世界只读（不可修改）|世界唯讀（不可修改）|Read-only world|読み取り専用ワールド|읽기 전용 월드|Schreibgeschützte Welt|Monde en lecture seule|Mundo de solo lectura|Mundo somente leitura|Мир только для чтения
texturePacksRequired|强制使用材质包|強制使用材質包|Texture packs required|テクスチャ必須|텍스처 팩 필수|Texturpakete erforderlich|Packs de textures requis|Paquetes de texturas obligatorios|Pacotes de textura obrigatórios|Обязательные наборы текстур
useMsaGamertagsOnly|仅显示 Xbox 玩家名|僅顯示 Xbox 玩家名|Only show Xbox gamertags|Xbox のゲーマータグのみ表示|Xbox 게이머태그만 표시|Nur Xbox-Gamertags anzeigen|Afficher uniquement les gamertags Xbox|Mostrar solo gamertags de Xbox|Mostrar apenas gamertags do Xbox|Только геймертеги Xbox
limitedWorldDepth|有限世界深度|有限世界深度|Limited world depth|限定ワールドの奥行き|제한 월드 깊이|Begrenzte Welttiefe|Profondeur du monde limitée|Profundidad del mundo limitada|Profundidade do mundo limitada|Ограниченная глубина мира
limitedWorldWidth|有限世界宽度|有限世界寬度|Limited world width|限定ワールドの幅|제한 월드 너비|Begrenzte Weltbreite|Largeur du monde limitée|Anchura del mundo limitada|Largura do mundo limitada|Ограниченная ширина мира
LimitedWorldOriginX|有限世界原点 X|有限世界原點 X|Limited world origin X|限定ワールド原点 X|제한 월드 원점 X|Ursprung der begrenzten Welt X|Origine du monde limité X|Origen del mundo limitado X|Origem do mundo limitado X|Начало ограниченного мира X
LimitedWorldOriginY|有限世界原点 Y|有限世界原點 Y|Limited world origin Y|限定ワールド原点 Y|제한 월드 원점 Y|Ursprung der begrenzten Welt Y|Origine du monde limité Y|Origen del mundo limitado Y|Origem do mundo limitado Y|Начало ограниченного мира Y
LimitedWorldOriginZ|有限世界原点 Z|有限世界原點 Z|Limited world origin Z|限定ワールド原点 Z|제한 월드 원점 Z|Ursprung der begrenzten Welt Z|Origine du monde limité Z|Origen del mundo limitado Z|Origem do mundo limitado Z|Начало ограниченного мира Z
SpawnX|出生点 X|出生點 X|Spawn point X|リスポーン地点 X|스폰 지점 X|Spawnpunkt X|Point d'apparition X|Punto de aparición X|Ponto de surgimento X|Точка появления X
SpawnY|出生点 Y|出生點 Y|Spawn point Y|リスポーン地点 Y|스폰 지점 Y|Spawnpunkt Y|Point d'apparition Y|Punto de aparición Y|Ponto de surgimento Y|Точка появления Y
SpawnZ|出生点 Z|出生點 Z|Spawn point Z|リスポーン地点 Z|스폰 지점 Z|Spawnpunkt Z|Point d'apparition Z|Punto de aparición Z|Ponto de surgimento Z|Точка появления Z
SpawnV1Villagers|生成旧版村民|生成舊版村民|Spawn legacy villagers|旧版村人を生成|구버전 주민 생성|Alte Dorfbewohner erzeugen|Générer les anciens villageois|Generar aldeanos antiguos|Gerar aldeões antigos|Создавать старых жителей
PlayerHasDied|玩家死亡过|玩家死亡過|Player has died|プレイヤーが死亡済み|플레이어 사망 기록|Spieler ist gestorben|Le joueur est mort|El jugador ha muerto|O jogador já morreu|Игрок погибал
NetherScale|下界坐标比例|地獄座標比例|Nether coordinate scale|ネザー座標の倍率|네더 좌표 비율|Nether-Koordinatenfaktor|Échelle du Nether|Escala del Nether|Escala do Nether|Масштаб координат Нижнего мира
XBLBroadcastIntent|Xbox Live 广播意图|Xbox Live 廣播意圖|Xbox Live broadcast intent|Xbox Live ブロードキャスト意図|Xbox Live 브로드캐스트 의도|Xbox-Live-Übertragungsabsicht|Intention de diffusion Xbox Live|Intención de difusión Xbox Live|Intenção de transmissão Xbox Live|Намерение трансляции Xbox Live
PlatformBroadcastIntent|平台广播意图|平台廣播意圖|Platform broadcast intent|プラットフォーム配信意図|플랫폼 브로드캐스트 의도|Plattform-Übertragungsabsicht|Intention de diffusion plateforme|Intención de difusión de plataforma|Intenção de transmissão da plataforma|Намерение трансляции платформы
hasBeenLoadedInCreative|曾在创造模式中加载|曾在創造模式中載入|Loaded in creative before|クリエイティブで読み込み済み|크리에이티브에서 열린 적 있음|Zuvor im Kreativmodus geladen|Déjà ouvert en créatif|Cargado en creativo antes|Já carregado no criativo|Ранее открывался в творческом режиме
hasLockedBehaviorPack|已锁定行为包|已鎖定行為包|Behavior pack locked|ビヘイビアパック固定|동작 팩 잠김|Verhaltenspaket gesperrt|Pack de comportement verrouillé|Paquete de comportamiento bloqueado|Pacote de comportamento bloqueado|Пакет поведения заблокирован
hasLockedResourcePack|已锁定资源包|已鎖定資源包|Resource pack locked|リソースパック固定|리소스 팩 잠김|Ressourcenpaket gesperrt|Pack de ressources verrouillé|Paquete de recursos bloqueado|Pacote de recursos bloqueado|Пакет ресурсов заблокирован
isFromLockedTemplate|来自锁定模板|來自鎖定模板|From a locked template|固定テンプレート由来|잠긴 템플릿에서 생성|Aus gesperrter Vorlage|Issu d'un modèle verrouillé|De una plantilla bloqueada|De um modelo bloqueado|Из заблокированного шаблона
isFromWorldTemplate|来自世界模板|來自世界模板|From a world template|ワールドテンプレート由来|월드 템플릿에서 생성|Aus Weltvorlage|Issu d'un modèle de monde|De una plantilla de mundo|De um modelo de mundo|Из шаблона мира
isSingleUseWorld|一次性世界|一次性世界|Single-use world|使い切りワールド|일회용 월드|Einmalige Welt|Monde à usage unique|Mundo de un solo uso|Mundo de uso único|Мир на одно прохождение
isWorldTemplateOptionLocked|模板选项已锁定|模板選項已鎖定|Template options locked|テンプレート設定は固定|템플릿 옵션 잠김|Vorlagenoptionen gesperrt|Options du modèle verrouillées|Opciones de plantilla bloqueadas|Opções do modelo bloqueadas|Параметры шаблона заблокированы
requiresCopiedPackRemovalCheck|需检查移除复制的包|需檢查移除複製的包|Needs copied pack removal check|コピーしたパックの削除確認|복사된 팩 제거 확인 필요|Prüfung auf entfernte Pakete|Vérification de suppression de pack|Comprobación de paquete copiado|Verificação de pacote copiado|Проверка удаления скопированного пакета
worldStartCount|进入世界次数|進入世界次數|Times world was started|ワールド起動回数|월드 시작 횟수|Anzahl der Weltstarts|Nombre de lancements|Veces que se inició|Vezes que foi iniciado|Число запусков мира
world_policies|世界策略|世界策略|World policies|ワールドポリシー|월드 정책|Weltrichtlinien|Règles du monde|Políticas del mundo|Políticas do mundo|Политики мира
allowAnonymousBlockDropsInEditorWorlds|编辑器世界允许匿名方块掉落|編輯器世界允許匿名方塊掉落|Allow anonymous block drops in editor worlds|エディターワールドで匿名ドロップを許可|편집기 월드 익명 블록 드롭 허용|Anonyme Blockdrops in Editorwelten|Drops anonymes dans les mondes éditeur|Drops anónimos en mundos de editor|Drops anônimos em mundos de editor|Анонимные выпадения блоков в редакторских мирах
eduOffer|教育版优惠|教育版優惠|Education offer|教育版オファー|교육용 혜택|Bildungsangebot|Offre Éducation|Oferta de Education|Oferta Education|Предложение Education
lightningLevel|闪电强度|閃電強度|Lightning level|雷の強さ|번개 강도|Blitzstärke|Intensité des éclairs|Intensidad del rayo|Intensidade do relâmpago|Сила молний
lightningTime|闪电剩余时间|閃電剩餘時間|Lightning time left|雷の残り時間|번개 남은 시간|Restzeit des Blitzes|Temps d'éclair restant|Tiempo de rayo restante|Tempo de relâmpago restante|Оставшееся время молний
rainLevel|降雨强度|降雨強度|Rain level|雨の強さ|비 강도|Regenstärke|Intensité de la pluie|Intensidad de la lluvia|Intensidade da chuva|Сила дождя
rainTime|降雨剩余时间|降雨剩餘時間|Rain time left|雨の残り時間|비 남은 시간|Restzeit des Regens|Temps de pluie restant|Tiempo de lluvia restante|Tempo de chuva restante|Оставшееся время дождя
MolangVersion|Molang 版本|Molang 版本|Molang version|Molang のバージョン|Molang 버전|Molang-Version|Version de Molang|Versión de Molang|Versão do Molang|Версия Molang
isEditorWorld|编辑器世界|編輯器世界|Editor world|エディターワールド|편집기 월드|Editorwelt|Monde éditeur|Mundo de editor|Mundo do editor|Редакторский мир
EditorWorldType|编辑器世界类型|編輯器世界類型|Editor world type|エディターワールドの種類|편집기 월드 유형|Typ der Editorwelt|Type de monde éditeur|Tipo de mundo de editor|Tipo de mundo do editor|Тип редакторского мира
experiments_ever_used|曾经用过实验内容|曾經用過實驗內容|Experiments were used|実験機能の使用歴あり|실험 기능 사용 기록|Experimente wurden genutzt|Fonctions expérimentales utilisées|Se usaron experimentos|Experimentos já usados|Эксперименты использовались
saved_with_toggled_experiments|保存时改过实验开关|儲存時改過實驗開關|Saved with toggled experiments|実験設定を変えて保存|실험 설정을 바꿔 저장|Mit geänderten Experimenten gespeichert|Enregistré avec expériences modifiées|Guardado con experimentos cambiados|Salvo com experimentos alterados|Сохранено с изменёнными экспериментами
gametest|GameTest 框架|GameTest 框架|GameTest framework|GameTest フレームワーク|GameTest 프레임워크|GameTest-Framework|Framework GameTest|Marco GameTest|Estrutura GameTest|Фреймворк GameTest
data_driven_items|数据驱动物品|資料驅動物品|Data-driven items|データ駆動アイテム|데이터 기반 아이템|Datengetriebene Items|Objets pilotés par données|Objetos por datos|Itens por dados|Предметы на данных
upcoming_creator_features|即将推出的创作者功能|即將推出的創作者功能|Upcoming creator features|今後のクリエイター機能|곧 추가될 크리에이터 기능|Kommende Ersteller-Funktionen|Fonctions créateur à venir|Funciones de creador próximas|Recursos de criador futuros|Будущие функции авторов
deferred_technical_preview|延迟技术预览|延遲技術預覽|Deferred technical preview|遅延テクニカルプレビュー|지연된 기술 미리보기|Verzögerte Technikvorschau|Aperçu technique différé|Vista previa técnica diferida|Prévia técnica adiada|Отложенный техпредпросмотр
voxel_shapes|体素形状|體素形狀|Voxel shapes|ボクセル形状|복셀 형상|Voxel-Formen|Formes de voxels|Formas de vóxeles|Formas de voxel|Воксельные формы
abilities|玩家权限（abilities）|玩家權限（abilities）|Player abilities|プレイヤー権限（abilities）|플레이어 권한(abilities)|Spielerrechte (abilities)|Permissions du joueur|Permisos del jugador|Permissões do jogador|Права игрока
attackmobs|允许攻击生物|允許攻擊生物|Can attack mobs|モブを攻撃できる|몹 공격 가능|Kann Mobs angreifen|Peut attaquer les créatures|Puede atacar mobs|Pode atacar mobs|Может атаковать мобов
attackplayers|允许攻击玩家|允許攻擊玩家|Can attack players|プレイヤーを攻撃できる|플레이어 공격 가능|Kann Spieler angreifen|Peut attaquer les joueurs|Puede atacar jugadores|Pode atacar jogadores|Может атаковать игроков
build|允许放置和破坏方块|允許放置和破壞方塊|Can place and break blocks|ブロックの設置と破壊ができる|블록 설치·파괴 가능|Kann bauen und abbauen|Peut poser et casser des blocs|Puede colocar y romper bloques|Pode colocar e quebrar blocos|Может ставить и ломать блоки
doorsandswitches|允许使用门和开关|允許使用門和開關|Can use doors and switches|ドアとスイッチを使える|문과 스위치 사용 가능|Kann Türen und Schalter nutzen|Peut utiliser portes et leviers|Puede usar puertas e interruptores|Pode usar portas e interruptores|Может использовать двери и рычаги
flySpeed|飞行速度|飛行速度|Fly speed|飛行速度|비행 속도|Fluggeschwindigkeit|Vitesse de vol|Velocidad de vuelo|Velocidade de voo|Скорость полёта
flying|正在飞行|正在飛行|Currently flying|飛行中|비행 중|Fliegt gerade|En vol|Volando|Voando|Летит
instabuild|瞬间建造（无限方块）|瞬間建造（無限方塊）|Instant build (unlimited blocks)|即時設置（無限ブロック）|즉시 설치(무한 블록)|Sofortbau (unbegrenzte Blöcke)|Construction instantanée|Construcción instantánea|Construção instantânea|Мгновенная постройка (бесконечные блоки)
invulnerable|无敌|無敵|Invulnerable|無敵|무적|Unverwundbar|Invulnérable|Invulnerable|Invulnerável|Неуязвим
lightning|可以召唤闪电|可以召喚閃電|Can summon lightning|雷を落とせる|번개 소환 가능|Kann Blitze rufen|Peut invoquer la foudre|Puede invocar rayos|Pode invocar raios|Может вызывать молнии
mayfly|允许飞行|允許飛行|Can fly|飛行できる|비행 가능|Kann fliegen|Peut voler|Puede volar|Pode voar|Может летать
mine|允许挖掘|允許挖掘|Can mine|採掘できる|채굴 가능|Kann abbauen|Peut miner|Puede minar|Pode minerar|Может добывать
op|管理员身份|管理員身分|Operator|オペレーター|운영자|Operator|Opérateur|Operador|Operador|Оператор
opencontainers|允许打开容器|允許開啟容器|Can open containers|コンテナを開けられる|컨테이너 열기 가능|Kann Behälter öffnen|Peut ouvrir les conteneurs|Puede abrir contenedores|Pode abrir contêineres|Может открывать контейнеры
teleport|允许传送|允許傳送|Can teleport|テレポートできる|텔레포트 가능|Kann teleportieren|Peut se téléporter|Puede teletransportarse|Pode teletransportar|Может телепортироваться
verticalFlySpeed|垂直飞行速度|垂直飛行速度|Vertical fly speed|垂直飛行速度|수직 비행 속도|Vertikale Fluggeschwindigkeit|Vitesse de vol verticale|Velocidad de vuelo vertical|Velocidade de voo vertical|Вертикальная скорость полёта
walkSpeed|行走速度|行走速度|Walk speed|歩行速度|걷기 속도|Laufgeschwindigkeit|Vitesse de marche|Velocidad al caminar|Velocidade de caminhada|Скорость ходьбы
permissionsLevel|权限等级|權限等級|Permission level|権限レベル|권한 등급|Berechtigungsstufe|Niveau d'autorisation|Nivel de permisos|Nível de permissão|Уровень прав
playerPermissionsLevel|玩家权限等级|玩家權限等級|Player permission level|プレイヤー権限レベル|플레이어 권한 등급|Spielerberechtigungsstufe|Niveau d'autorisation du joueur|Nivel de permisos del jugador|Nível de permissão do jogador|Уровень прав игрока
commandPermissions|命令权限|指令權限|Command permissions|コマンド権限|명령어 권한|Befehlsrechte|Permissions de commandes|Permisos de comandos|Permissões de comandos|Права на команды
"""


# ------------------- 官方词条的简中/繁中/英文兜底（断网首启动时用，其余语言在联网时一律用官方译文）
# 只写三列，剩下 7 种语言在联网时由官方词条覆盖；断网时回落到英文说明，仍是人话。
OFF_OWN = {
    "LevelName": ("世界名称", "世界名稱", "Level name"),
    "RandomSeed": ("世界种子", "世界種子", "World seed"),
    "GameType": ("游戏模式", "遊戲模式", "Game mode"),
    "ForceGameType": ("强制游戏模式", "強制遊戲模式", "Forced game mode"),
    "Generator": ("世界类型", "世界類型", "World type"),
    "Difficulty": ("难度", "難度", "Difficulty"),
    "IsHardcore": ("极限模式", "極限模式", "Hardcore mode"),
    "FlatWorldLayers": ("平坦世界层设置", "平坦世界層設定", "Flat world layers"),
    "daylightCycle": ("昼夜更替", "晝夜更替", "Daylight cycle"),
    "dodaylightcycle": ("昼夜更替", "晝夜更替", "Daylight cycle"),
    "dofiretick": ("火焰蔓延", "火焰蔓延", "Fire spreads"),
    "doimmediaterespawn": ("立即重生", "立即重生", "Immediate respawn"),
    "doinsomnia": ("床能跳过夜晚", "床能跳過夜晚", "Beds skip the night"),
    "domobloot": ("生物掉落战利品", "生物掉落戰利品", "Mob loot"),
    "domobspawning": ("生成生物", "生成生物", "Mob spawning"),
    "spawnMobs": ("生成生物", "生成生物", "Mob spawning"),
    "doentitydrops": ("实体掉落物品", "實體掉落物品", "Entities drop loot"),
    "dotiledrops": ("方块掉落物品", "方塊掉落物品", "Blocks drop loot"),
    "doweathercycle": ("天气更替", "天氣更替", "Weather cycle"),
    "keepinventory": ("死亡后保留物品", "死亡後保留物品", "Keep inventory"),
    "mobgriefing": ("生物破坏方块", "生物破壞方塊", "Mob griefing"),
    "mobGriefing": ("生物破坏方块", "生物破壞方塊", "Mob griefing"),
    "naturalregeneration": ("自然回血", "自然回血", "Natural regeneration"),
    "pvp": ("玩家互相伤害", "玩家互相傷害", "Friendly fire"),
    "spawnradius": ("重生半径", "重生半徑", "Respawn radius"),
    "randomtickspeed": ("随机刻速度", "隨機刻速度", "Random tick speed"),
    "showcoordinates": ("显示坐标", "顯示座標", "Show coordinates"),
    "commandblocksenabled": ("启用命令方块", "啟用命令方塊", "Command blocks enabled"),
    "respawnblocksexplode": ("重生点方块会爆炸", "重生點方塊會爆炸", "Respawn blocks explode"),
    "tntexplodes": ("TNT 会爆炸", "TNT 會爆炸", "TNT explodes"),
    "bonusChestEnabled": ("奖励箱", "獎勵箱", "Bonus chest"),
    "bonusChestSpawned": ("奖励箱已生成", "獎勵箱已生成", "Bonus chest spawned"),
    "startWithMapEnabled": ("开局给地图", "開局給地圖", "Starting map"),
    "experiments": ("实验性功能", "實驗性功能", "Experiments"),
    "MultiplayerGame": ("多人游戏", "多人遊戲", "Multiplayer game"),
    "MultiplayerGameIntent": ("多人游戏设置", "多人遊戲設定", "Multiplayer game intent"),
    "LANBroadcast": ("局域网可见", "區域網路可見", "LAN broadcast"),
    "LANBroadcastIntent": ("局域网广播", "區域網路廣播", "LAN broadcast intent"),
    "recipesunlock": ("自动解锁配方", "自動解鎖配方", "Recipe unlocking"),
    "playersSleepingPercentage": ("睡觉跳过夜晚所需玩家比例", "睡覺跳過夜晚所需玩家比例", "Players needed to skip the night"),
    "serverChunkTickRange": ("模拟距离", "模擬距離", "Simulation distance"),
    "alwaysDay": ("终为白日", "終為白日", "Always day"),
    "showdaysplayed": ("显示游戏天数", "顯示遊戲天數", "Show days played"),
}

# 别名：同一个键在不同版本/不同写法下的样子，统一到主键
ALIAS = {
    "netherscale": "NetherScale",
    "spawnmobs": "spawnMobs",
    "mobgriefing": "mobgriefing",
    "pvp": "pvp",
    "hardcore": "IsHardcore",
    "commandsEnabled": "commandsEnabled",
}

OWN_LOCALES = ["zh_CN", "zh_TW", "en_US", "ja_JP", "ko_KR", "de_DE", "fr_FR", "es_ES", "pt_BR", "ru_RU"]

LOCALES = [
    ("zh_CN", "简体中文"), ("zh_TW", "繁體中文"), ("en_US", "English (US)"), ("en_GB", "English (UK)"),
    ("ja_JP", "日本語"), ("ko_KR", "한국어"), ("fr_FR", "Français"), ("de_DE", "Deutsch"),
    ("es_ES", "Español (ES)"), ("es_MX", "Español (MX)"), ("pt_BR", "Português (BR)"), ("pt_PT", "Português (PT)"),
    ("ru_RU", "Русский"), ("it_IT", "Italiano"), ("pl_PL", "Polski"), ("tr_TR", "Türkçe"),
    ("nl_NL", "Nederlands"), ("sv_SE", "Svenska"), ("da_DK", "Dansk"), ("nb_NO", "Norsk bokmål"),
    ("fi_FI", "Suomi"), ("cs_CZ", "Čeština"), ("hu_HU", "Magyar"), ("ro_RO", "Română"),
    ("bg_BG", "Български"), ("el_GR", "Ελληνικά"), ("uk_UA", "Українська"), ("id_ID", "Bahasa Indonesia"),
    ("vi_VN", "Tiếng Việt"), ("th_TH", "ไทย"), ("ar_SA", "العربية"), ("he_IL", "עברית"), ("hi_IN", "हिन्दी"),
]


def parse_own():
    own = {}
    for line in OWN_ROWS.strip().splitlines():
        parts = [p.strip() for p in line.split('|')]
        if len(parts) != 11:
            raise SystemExit('BAD ROW (%d cols): %s' % (len(parts), line[:60]))
        k = parts[0]
        own[k] = parts[1:]
    return own


def main():
    own = parse_own()
    for k, (zh, tw, en) in OFF_OWN.items():
        if k in own:
            continue
        own[k] = [zh, tw, en, en, en, en, en, en, en, en]
    data = {
        'locales': [{'id': a, 'name': b} for a, b in LOCALES],
        'ownLocales': OWN_LOCALES,
        'off': OFF,
        'jav': JAV,
        'own': own,
        'alias': ALIAS,
    }
    js = io.StringIO()
    js.write('''/*!
 * MC工具箱 1.3.0 · level.dat 键译名（* MC Toolbox 1.3.0 · level.dat key labels）
 *
 * 「完整 NBT 编辑」里每个键下面显示一行人话译名，导出的 JSON 也带一张键译名对照表。
 * 译名不自己硬翻：官方语言文件里本来就有现成词条的键（createWorldScreen.* / options.* 这些，
 * 就是游戏里「世界设置」界面上那几个开关），直接用官方词条，27 种基岩语言 + 6 种 Java 语言跟着官方走；
 * 官方没有词条的技术键（各种版本号、广播意图、abilities 权限）才自己写，给了 10 种主要语言 + 英文兜底；
 * 完全不认识的键（新版本新增）按 camelCase 拆词变成可读英文，不会再爆裸键名。
 *
 * (Labels for every level.dat key, shown under the key in the full NBT editor and added to the exported
 *  JSON as a key->label table. Keys that already have an official string reuse it, so 27 Bedrock locales
 *  and 6 Java locales follow the official translation; technical keys get hand-written labels in 10 major
 *  languages plus English, and unknown keys are split from camelCase into readable English.)
 *
 * 本文件由 _tools/gen_nbt_labels.py 生成，别手改。（Generated by _tools/gen_nbt_labels.py.）
 */
''')
    js.write('(function () {\n')
    js.write("  'use strict';\n")
    js.write("  if (window.MCTNbtLabels && window.MCTNbtLabels.__v === '1.3.0') return;\n")
    js.write("  var V = '1.3.0';\n")
    js.write('  var D = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')
    js.write(r'''
  var mem = Object.create(null);      /* loc -> {map, src, hit, ms, keyCount} */
  var pending = Object.create(null);
  var LBL = Object.create(null);      /* loc -> {nbtKey: 译名}  最终查表 */

  function norm(loc) {
    var s = String(loc || '').trim();
    return s ? s.replace('-', '_') : 'zh_CN';
  }

  /* camelCase / snake_case 拆词：hasBeenLoadedInCreative -> "Has been loaded in creative"
     (split camelCase / snake_case so unknown keys still read like words) */
  function prettify(k) {
    var s = String(k || '');
    if (!s) return '';
    s = s.replace(/[_.]+/g, ' ');
    s = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
    s = s.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
    s = s.replace(/\s+/g, ' ').trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  /* 从官方语言文件里只挑我们用到的那几十条，不整份常驻（only keep the few keys we need） */
  function pickRows(text, flavor, wanted) {
    var out = Object.create(null), hit = 0;
    if (!text) return { map: out, hit: 0 };
    if (flavor === 'java') {
      var all;
      try { all = JSON.parse(text); } catch (e) { return { map: out, hit: 0 }; }
      for (var j = 0; j < wanted.length; j++) {
        var jk = wanted[j];
        if (jk && all[jk]) { out[jk] = String(all[jk]); hit++; }
      }
      return { map: out, hit: hit };
    }
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var want = Object.create(null);
    for (var i = 0; i < wanted.length; i++) if (wanted[i]) want[wanted[i]] = 1;
    var lines = text.split(/\r?\n/);
    for (var n = 0; n < lines.length; n++) {
      var line = lines[n];
      if (!line || line.charAt(0) === '#') continue;
      var eq = line.indexOf('=');
      if (eq <= 0) continue;
      var k = line.slice(0, eq).trim();
      if (!want[k]) continue;
      var v = line.slice(eq + 1).trim();
      if (v) { out[k] = v; hit++; }
    }
    return { map: out, hit: hit };
  }

  /* 建一张「NBT 键 -> 译名」表：官方词条优先，缺了就用手写，再缺就拆词 */
  function build(loc, offMap, ownMap) {
    var t = LBL[loc] = Object.create(null);
    var off = D.off, own = D.own, alias = D.alias, i;
    var ownIdx = D.ownLocales.indexOf(loc);
    for (var key in off) {
      var v = offMap[off[key]];
      if (v) t[key] = v;
    }
    for (var key2 in own) {
      if (t[key2]) continue;
      var row = own[key2];
      var val = ownIdx >= 0 ? row[ownIdx] : row[D.ownLocales.indexOf('en_US')];
      t[key2] = val || row[D.ownLocales.indexOf('en_US')] || '';
    }
    for (var a in alias) if (!t[a] && t[alias[a]]) t[a] = t[alias[a]];
    /* 大小写不敏感查表用（level.dat 里 netherScale / NetherScale 混用） */
    for (var k3 in t) {
      var low = k3.toLowerCase();
      if (!(low in t)) t[low] = t[k3];
    }
    t.__src = ownMap ? 'own' : '';
    return t;
  }

  function textFor(key, loc) {
    loc = norm(loc);
    var t = LBL[loc];
    var k = String(key == null ? '' : key);
    if (t) {
      var v = t[k] || t[k.toLowerCase()];
      if (v) return v;
    }
    /* 官方词条还没取到（第一次用、没网）：手写表现兜底，别空着 */
    var row = D.own[k] || D.own[Object.keys(D.own).filter(function (x) { return x.toLowerCase() === k.toLowerCase(); })[0]];
    if (row) {
      var at = D.ownLocales.indexOf(loc);
      return (at >= 0 ? row[at] : row[2]) || row[2] || '';
    }
    return '';
  }

  function ensure(loc) {
    loc = norm(loc);
    if (mem[loc] && mem[loc].map) return Promise.resolve(mem[loc]);
    if (pending[loc]) return pending[loc];
    var t0 = Date.now();
    var isJava = !!(window.MCVanillaLang && window.MCVanillaLang.javaLocales && window.MCVanillaLang.javaLocales[loc]);
    var useMap = isJava
      ? Object.keys(D.jav).map(function (k) { return D.jav[k]; })
      : Object.keys(D.off).map(function (k) { return D.off[k]; });
    var api = window.MCVanillaLang;
    if (!api || !api.raw) {
      var fallback = build(loc, Object.create(null), null);
      mem[loc] = { map: fallback, src: 'own', hit: 0, ms: 0, keyCount: Object.keys(fallback).length };
      return Promise.resolve(mem[loc]);
    }
    pending[loc] = api.raw(loc).then(function (rec) {
      var got = pickRows(rec && rec.text, isJava ? 'java' : 'bedrock', useMap);
      var t = build(loc, got.map, got.hit ? 'off' : null);
      var entry = { map: t, src: (rec && rec.src ? rec.src : 'none') + '+' + (got.hit ? 'off' : 'own'), hit: got.hit, ms: Date.now() - t0, keyCount: Object.keys(t).length - 1 };
      mem[loc] = entry;
      delete pending[loc];
      try {
        document.dispatchEvent(new CustomEvent('mctnbtlabels:ready', { detail: { locale: loc, hit: entry.hit, keyCount: entry.keyCount, src: entry.src } }));
      } catch (e) {}
      return entry;
    }, function () {
      delete pending[loc];
      var t2 = build(loc, Object.create(null), null);
      mem[loc] = { map: t2, src: 'own', hit: 0, ms: Date.now() - t0, keyCount: Object.keys(t2).length };
      return mem[loc];
    });
    return pending[loc];
  }

  /* 给导出用：把一棵 JSON 里出现过的键都配上译名（only the keys actually in this file） */
  function collect(obj, loc, out, depth) {
    out = out || {};
    if (!obj || typeof obj !== 'object' || depth > 12) return out;
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === '__labels' || k === '__labelsLocale') continue;
      var v = obj[k];
      if (/^\[\d+\]$/.test(k)) { collect(v, loc, out, (depth || 0) + 1); continue; }
      if (!out[k]) {
        var s = textFor(k, loc);
        if (s) out[k] = s;
      }
      collect(v, loc, out, (depth || 0) + 1);
    }
    return out;
  }

  window.MCTNbtLabels = {
    __v: V,
    locales: D.locales,
    ensure: ensure,
    ready: function (loc) { var e = mem[norm(loc)]; return !!(e && e.map); },
    text: textFor,
    prettify: prettify,
    collect: collect,
    status: function (loc) {
      var e = mem[norm(loc)];
      return e ? { locale: norm(loc), src: e.src, hit: e.hit, keyCount: e.keyCount, ms: e.ms } : { locale: norm(loc), src: '', hit: 0, keyCount: 0, ms: 0 };
    },
    reset: function () { mem = Object.create(null); LBL = Object.create(null); return true; }
  };
})();
''')
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(js.getvalue())
    print('wrote', OUT, os.path.getsize(OUT), 'B; off=%d jav=%d own=%d' % (len(OFF), len(JAV), len(own)))


if __name__ == '__main__':
    main()
