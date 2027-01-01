/**
 * views/cs-range/i18n.js — DUST RANGE language layer
 *
 * The site engine owns locale selection (?lang / localStorage / browser). This
 * file only supplies game strings. Static nodes are translated by exact source
 * text; JS-driven text goes through CSRangeI18n.t() so a language switch does
 * not need a remount. Missing keys deliberately fall back to English.
 */
(function (global) {
	'use strict';

	var LOCALES = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko'];
	var MESSAGES = {
		'zh-CN': {
			'LOCAL / OFFLINE': '本地 / 离线',
			'TRAINING OPERATION': '训练行动',
			'A de_dust-inspired killing floor. Randomised robot squads, real weapon handling, one life per round. Clear every hostile before the clock runs out.': '一个受 de_dust 启发的击杀场。随机机器人小队、真实武器手感、每回合一条命。在倒计时结束前清除所有敌人。',
			'MAP': '地图', 'MODE': '模式', 'ELIMINATION': '歼灭', 'FIRST TO': '先到', '8 ROUNDS': '8 回合', 'HOSTILES': '敌人',
			'DEPLOY': '部署', 'PRACTICE RANGE': '练习靶场', 'CONTROLS': '操作', 'SETTINGS': '设置',
			'Mouse + keyboard recommended. All assets are generated in the browser — no downloads, no external services.': '推荐使用鼠标 + 键盘。所有资源均在浏览器内生成——无需下载，也不依赖外部服务。',
			'Click DEPLOY, then the field to lock the mouse.': '点击“部署”，然后点击战场以锁定鼠标。',
			'MISSION BRIEF': '任务简报',
			'Robots have overrun the training site. Eliminate the whole squad to take the round. Die and the round is lost. First side to eight rounds wins the operation.': '机器人占领了训练场。清除整支小队即可拿下回合；阵亡则回合失败。先赢下八回合的一方获胜。',
			'Every round spawns a random robot squad — scouts, troopers, heavies and snipers.': '每回合都会生成一支随机机器人小队——侦察兵、突击兵、重装兵和狙击手。',
			'Earn cash for kills and rounds. Press': '击杀和赢下回合可获得资金。按',
			'during buy time to shop.': '在购买时间打开商店。',
			'Headshots do four times damage. Robot heads pop. Use cover.': '爆头造成四倍伤害。机器人会被爆头。利用掩体。',
			'Defeated robots drop their weapon. Press': '被击败的机器人会掉落武器。按',
			'on the field to pick it up.': '在场上拾取。',
			'OPERATION SETUP': '行动设置', 'SET': '设置', 'BOT DIFFICULTY': '机器人难度', 'RECRUIT': '新兵', 'REGULAR': '普通', 'VETERAN': '老兵', 'ELITE': '精英', 'ACE': '王牌',
			'SQUAD SIZE': '小队规模', 'AUTO': '自动', 'GRAPHICS': '画面', 'LOW': '低', 'BALANCED': '均衡', 'HIGH': '高',
			'MOUSE SENSITIVITY': '鼠标灵敏度', 'VOLUME': '音量', 'SERVICE RECORD': '服役记录', 'LOCAL': '本地', 'BEST MATCH': '最佳对局', 'ROUNDS WON': '获胜回合', 'MOST KILLS': '最多击杀',
			'RENDERER READY': '渲染器就绪', 'THREE.JS / PROCEDURAL ASSETS': 'THREE.JS / 程序化资源',
			'A fan-made tribute — not affiliated with Valve.': '粉丝自制作品——与 Valve 无关。',
			'SCORE': '得分', 'HITS': '命中', 'ACCURACY': '准确率', 'TARGETS': '靶数',
			'ROUND': '回合', 'BUY TIME': '购买时间', 'LIVE': '进行中', 'PRACTICE': '练习',
			'COUNTER-TERRORISTS': '反恐精英', 'ROBOT SQUAD': '机器人小队', 'FIRST TO 8': '先赢 8 回合',
			'HEADSHOT': '爆头', '4× DAMAGE': '4× 伤害', 'ELIMINATED BY': '击杀者', 'SPECTATING · ROUND ENDS IN': '观战中 · 回合结束倒计时', 'OPTIC // SCOPED': '瞄准镜 // 开镜',
			'MOVE': '移动', 'WALK': '慢走', 'CROUCH': '蹲下', 'JUMP': '跳跃', 'RELOAD': '换弹', 'BUY': '购买', 'PICK UP': '拾取', 'TAB': 'Tab',
			'BUY PHASE': '购买阶段', 'OPEN BUY MENU': '打开购买菜单', 'WEAPON DROP': '武器掉落', 'PRESS': '按', 'TO PICK UP': '拾取', 'FIRE': '开火',
			'ARMORY // BUY PHASE': '军械库 // 购买阶段', 'BUY MENU': '购买菜单', 'AVAILABLE': '可用',
			'NUMBER KEYS 1–9 · CLICK FOR SIDEARMS / GEAR': '数字键 1–9 · 点击购买副武器 / 装备',
			'PURCHASES ARE FINAL FOR THIS ROUND': '本回合购买不可撤销',
			'CLOSE': '关闭', 'OPERATION SUSPENDED': '行动暂停', 'PAUSED': '已暂停',
			'Mouse control is released. Your round is frozen — nothing moves until you resume.': '鼠标控制已释放。回合已冻结——恢复前不会移动。',
			'RESUME': '继续', 'SOUND: ON': '音效：开', 'EXIT TO GAMES': '退出到游戏页', 'KILLS': '击杀',
			'COUNTER-TERRORISTS WIN': '反恐精英胜利', 'All hostiles eliminated.': '所有敌人已被清除。', 'HEADSHOTS': '爆头', 'REWARD': '奖励',
			'NEXT ROUND IN 5': '下一回合 5 秒后', 'NEXT ROUND': '下一回合',
			'SCOREBOARD': '记分板', 'RELEASE TAB TO CLOSE': '松开 Tab 关闭', 'K / D / HS / PING': '击杀 / 死亡 / 爆头 / 延迟',
			'OPERATOR MANUAL': '操作手册', 'Move': '移动', 'Aim': '瞄准', 'Fire': '开火', 'Scope (scoped rifles)': '开镜（带镜步枪）',
			'Reload': '换弹', 'Pistol / primary / knife': '手枪 / 主武器 / 刀', 'Walk (quieter, steadier)': '慢走（更安静、更稳）',
			'Crouch': '蹲下', 'Jump': '跳跃', 'Buy menu': '购买菜单', 'Pick up dropped weapon': '拾取掉落武器', 'Scoreboard': '记分板',
			'Mute audio': '静音', 'Pause / release mouse': '暂停 / 释放鼠标', 'Toggle this manual': '打开/关闭本手册',
			'Robots use line-of-sight, flanking paths and randomised accuracy. Cover works both ways. Aim for the head — it does four times damage. Chickens wander the range; the Practice Range has a free armory and target boards.': '机器人会利用视线、侧翼路线和随机精度。掩体对双方都有效。瞄准头部——四倍伤害。鸡在靶场里游荡；练习靶场提供免费军械库和靶板。',
			'CLICK THE FIELD TO LOCK THE MOUSE': '点击战场以锁定鼠标', 'BACK': '返回',
			'OPERATION COMPLETE': '行动完成', 'VICTORY': '胜利', 'The training site is clear.': '训练场已清空。', 'ROUNDS': '回合', 'PLAY AGAIN': '再玩一次',
			'TURN THE DEVICE': '旋转设备', 'LANDSCAPE RECOMMENDED': '建议横屏', 'LOADING 3D ENGINE': '加载 3D 引擎',
			'Language': '语言',
			'ROUND {n}': '第 {n} 回合', 'BUY TIME — PRESS B TO OPEN THE ARMORY': '购买时间——按 B 打开军械库',
			'ROUND START': '回合开始', 'ELIMINATE THE ROBOT SQUAD': '清除机器人小队',
			'SHOOT THE TARGETS — B OPENS THE FREE ARMORY': '射击靶子——按 B 打开免费军械库',
			'NEXT ROUND IN {n}': '下一回合 {n} 秒后', 'ROBOT SQUAD WINS': '机器人小队胜利',
			'Time expired before the squad was eliminated.': '时间耗尽，小队未被清除。',
			'Eliminated by {name} ({weapon}).': '被 {name} 击杀（{weapon}）。',
			'Headshot by {name} ({weapon}).': '被 {name} 爆头（{weapon}）。',
			'HEADSHOT · ELIMINATED BY': '爆头 · 击杀者', 'TRY ANY WEAPON': '试用任意武器',
			'FREE ARMORY': '免费军械库', 'ARMORY // PRACTICE RANGE': '军械库 // 练习靶场', 'FREE SWAP · INFINITE RESERVE': '免费更换 · 无限备弹',
			'PLAYER': '玩家', 'YOU': '你', 'SIDEARM': '副武器', 'PRIMARY': '主武器', 'SECONDARY': '副武器', 'MELEE': '近战',
			'SOUND: OFF': '音效：关', 'ROUND OVER': '回合结束', 'MATCH OVER': '比赛结束',
			'FREE': '免费', 'OWNED': '已拥有', 'EQUIPPED': '已装备', 'NOT ENOUGH CASH': '资金不足',
			'DMG': '伤害', 'RPM': '射速', 'MAG': '弹匣', 'ARMOR': '护甲', 'HEAD': '头部', 'PROTECTED': '已保护',
			'RIFLE': '步枪', 'SNIPER': '狙击枪', 'SMG': '冲锋枪', 'SHOTGUN': '霰弹枪', 'PROTECTION': '防护',
			'KEVLAR + HELMET': '防弹衣 + 头盔',
			'Not enough cash.': '资金不足。', 'Armour is already full.': '护甲已满。', 'Armour refilled.': '护甲已补满。',
			'Kevlar + helmet equipped.': '防弹衣 + 头盔已装备。', 'Already equipped.': '已装备。',
			'{name} acquired.': '已获得 {name}。', '{name} loaded.': '{name} 已装填。', 'Picked up {name}.': '已拾取 {name}。', 'Picked up {name} ammo.': '已拾取 {name} 弹药。',
			'Buy time is over — the armory is locked.': '购买时间结束——军械库已锁定。',
			'Practice session — no scoreboard.': '练习模式——没有记分板。',
			'Mouse lock unavailable — free look is active. Click to fire.': '鼠标锁定不可用——已启用自由视角。点击开火。',
			'Audio muted.': '音频已静音。', 'Audio on.': '音频已开启。',
			'INITIALISING RENDERER': '初始化渲染器', 'DEFEAT': '失败', 'LANG': '语言', 'TAP TO PICK UP': '点击拾取', 'BUY [{n}]': '购买 [{n}]', 'B · FREE ARMORY': 'B · 免费军械库',
			'The training site is clear. Operation complete.': '训练场已清空。行动完成。',
			'The robot squad held the site. Regroup and try again.': '机器人小队守住了训练场。重整旗鼓再试一次。',
			'You were eliminated by the robot squad.': '你被机器人小队击杀了。', 'Dust Range main menu': '尘埃靶场主菜单', 'Back to games': '返回游戏页', 'Game HUD': '游戏 HUD', 'Tactical radar': '战术雷达', 'Match score': '比分', 'Open buy menu': '打开购买菜单', 'Close buy menu': '关闭购买菜单', 'Pause menu': '暂停菜单', 'Round result': '回合结果', 'Close scoreboard': '关闭记分板', 'Close controls': '关闭操作', 'Match result': '比赛结果', 'Bot difficulty': '机器人难度', 'Squad size': '小队规模', 'Graphics quality': '画面质量',
		},
		'zh-TW': {
			'LOCAL / OFFLINE': '本機 / 離線', 'TRAINING OPERATION': '訓練行動',
			'A de_dust-inspired killing floor. Randomised robot squads, real weapon handling, one life per round. Clear every hostile before the clock runs out.': '一個受 de_dust 啟發的擊殺場。隨機機器人小隊、真實武器手感、每回合一條命。在倒數結束前清除所有敵人。',
			'MAP': '地圖', 'MODE': '模式', 'ELIMINATION': '殲滅', 'FIRST TO': '先到', '8 ROUNDS': '8 回合', 'HOSTILES': '敵人',
			'DEPLOY': '部署', 'PRACTICE RANGE': '練習靶場', 'CONTROLS': '操作', 'SETTINGS': '設定',
			'Mouse + keyboard recommended. All assets are generated in the browser — no downloads, no external services.': '推薦使用滑鼠 + 鍵盤。所有資源皆在瀏覽器內生成——無需下載，也不依賴外部服務。',
			'Click DEPLOY, then the field to lock the mouse.': '點擊「部署」，然後點擊戰場以鎖定滑鼠。',
			'MISSION BRIEF': '任務簡報',
			'Robots have overrun the training site. Eliminate the whole squad to take the round. Die and the round is lost. First side to eight rounds wins the operation.': '機器人佔領了訓練場。清除整支小隊即可拿下回合；陣亡則回合失敗。先贏下八回合的一方獲勝。',
			'Every round spawns a random robot squad — scouts, troopers, heavies and snipers.': '每回合都會生成一支隨機機器人小隊——偵察兵、突擊兵、重裝兵和狙擊手。',
			'Earn cash for kills and rounds. Press': '擊殺和贏下回合可獲得資金。按',
			'during buy time to shop.': '在購買時間打開商店。',
			'Headshots do four times damage. Robot heads pop. Use cover.': '爆頭造成四倍傷害。機器人會被爆頭。利用掩體。',
			'Defeated robots drop their weapon. Press': '被擊敗的機器人會掉落武器。按',
			'on the field to pick it up.': '在場上拾取。',
			'OPERATION SETUP': '行動設定', 'SET': '設定', 'BOT DIFFICULTY': '機器人難度', 'RECRUIT': '新兵', 'REGULAR': '普通', 'VETERAN': '老兵', 'ELITE': '菁英', 'ACE': '王牌',
			'SQUAD SIZE': '小隊規模', 'AUTO': '自動', 'GRAPHICS': '畫面', 'LOW': '低', 'BALANCED': '均衡', 'HIGH': '高',
			'MOUSE SENSITIVITY': '滑鼠靈敏度', 'VOLUME': '音量', 'SERVICE RECORD': '服役記錄', 'LOCAL': '本機', 'BEST MATCH': '最佳對局', 'ROUNDS WON': '獲勝回合', 'MOST KILLS': '最多擊殺',
			'RENDERER READY': '渲染器就緒', 'THREE.JS / PROCEDURAL ASSETS': 'THREE.JS / 程序化資源',
			'A fan-made tribute — not affiliated with Valve.': '粉絲自製作品——與 Valve 無關。',
			'SCORE': '得分', 'HITS': '命中', 'ACCURACY': '準確率', 'TARGETS': '靶數',
			'ROUND': '回合', 'BUY TIME': '購買時間', 'LIVE': '進行中', 'PRACTICE': '練習',
			'COUNTER-TERRORISTS': '反恐精英', 'ROBOT SQUAD': '機器人小隊', 'FIRST TO 8': '先贏 8 回合',
			'HEADSHOT': '爆頭', '4× DAMAGE': '4× 傷害', 'ELIMINATED BY': '擊殺者', 'SPECTATING · ROUND ENDS IN': '觀戰中 · 回合結束倒數', 'OPTIC // SCOPED': '瞄準鏡 // 開鏡',
			'MOVE': '移動', 'WALK': '慢走', 'CROUCH': '蹲下', 'JUMP': '跳躍', 'RELOAD': '換彈', 'BUY': '購買', 'PICK UP': '拾取', 'TAB': 'Tab',
			'BUY PHASE': '購買階段', 'OPEN BUY MENU': '開啟購買選單', 'WEAPON DROP': '武器掉落', 'PRESS': '按', 'TO PICK UP': '拾取', 'FIRE': '開火',
			'ARMORY // BUY PHASE': '軍械庫 // 購買階段', 'BUY MENU': '購買選單', 'AVAILABLE': '可用',
			'NUMBER KEYS 1–9 · CLICK FOR SIDEARMS / GEAR': '數字鍵 1–9 · 點擊購買副武器 / 裝備',
			'PURCHASES ARE FINAL FOR THIS ROUND': '本回合購買不可撤銷', 'CLOSE': '關閉',
			'OPERATION SUSPENDED': '行動暫停', 'PAUSED': '已暫停',
			'Mouse control is released. Your round is frozen — nothing moves until you resume.': '滑鼠控制已釋放。回合已凍結——恢復前不會移動。',
			'RESUME': '繼續', 'SOUND: ON': '音效：開', 'EXIT TO GAMES': '退出到遊戲頁', 'KILLS': '擊殺',
			'COUNTER-TERRORISTS WIN': '反恐精英勝利', 'All hostiles eliminated.': '所有敵人已被清除。', 'HEADSHOTS': '爆頭', 'REWARD': '獎勵',
			'NEXT ROUND IN 5': '下一回合 5 秒後', 'NEXT ROUND': '下一回合',
			'SCOREBOARD': '記分板', 'RELEASE TAB TO CLOSE': '鬆開 Tab 關閉', 'K / D / HS / PING': '擊殺 / 死亡 / 爆頭 / 延遲',
			'OPERATOR MANUAL': '操作手冊', 'Move': '移動', 'Aim': '瞄準', 'Fire': '開火', 'Scope (scoped rifles)': '開鏡（帶鏡步槍）',
			'Reload': '換彈', 'Pistol / primary / knife': '手槍 / 主武器 / 刀', 'Walk (quieter, steadier)': '慢走（更安靜、更穩）',
			'Crouch': '蹲下', 'Jump': '跳躍', 'Buy menu': '購買選單', 'Pick up dropped weapon': '拾取掉落武器', 'Scoreboard': '記分板',
			'Mute audio': '靜音', 'Pause / release mouse': '暫停 / 釋放滑鼠', 'Toggle this manual': '開啟/關閉本手冊',
			'Robots use line-of-sight, flanking paths and randomised accuracy. Cover works both ways. Aim for the head — it does four times damage. Chickens wander the range; the Practice Range has a free armory and target boards.': '機器人會利用視線、側翼路線和隨機精度。掩體對雙方都有效。瞄準頭部——四倍傷害。雞在靶場裡遊蕩；練習靶場提供免費軍械庫和靶板。',
			'CLICK THE FIELD TO LOCK THE MOUSE': '點擊戰場以鎖定滑鼠', 'BACK': '返回',
			'OPERATION COMPLETE': '行動完成', 'VICTORY': '勝利', 'The training site is clear.': '訓練場已清空。', 'ROUNDS': '回合', 'PLAY AGAIN': '再玩一次',
			'TURN THE DEVICE': '旋轉裝置', 'LANDSCAPE RECOMMENDED': '建議橫屏', 'LOADING 3D ENGINE': '載入 3D 引擎',
			'Language': '語言',
			'ROUND {n}': '第 {n} 回合', 'BUY TIME — PRESS B TO OPEN THE ARMORY': '購買時間——按 B 開啟軍械庫',
			'ROUND START': '回合開始', 'ELIMINATE THE ROBOT SQUAD': '清除機器人小隊',
			'SHOOT THE TARGETS — B OPENS THE FREE ARMORY': '射擊靶子——按 B 開啟免費軍械庫',
			'NEXT ROUND IN {n}': '下一回合 {n} 秒後', 'ROBOT SQUAD WINS': '機器人小隊勝利',
			'Time expired before the squad was eliminated.': '時間耗盡，小隊未被清除。',
			'Eliminated by {name} ({weapon}).': '被 {name} 擊殺（{weapon}）。',
			'Headshot by {name} ({weapon}).': '被 {name} 爆頭（{weapon}）。',
			'HEADSHOT · ELIMINATED BY': '爆頭 · 擊殺者', 'TRY ANY WEAPON': '試用任意武器',
			'FREE ARMORY': '免費軍械庫', 'ARMORY // PRACTICE RANGE': '軍械庫 // 練習靶場', 'FREE SWAP · INFINITE RESERVE': '免費更換 · 無限備彈',
			'PLAYER': '玩家', 'YOU': '你', 'SIDEARM': '副武器', 'PRIMARY': '主武器', 'SECONDARY': '副武器', 'MELEE': '近戰',
			'SOUND: OFF': '音效：關', 'ROUND OVER': '回合結束', 'MATCH OVER': '比賽結束',
			'FREE': '免費', 'OWNED': '已擁有', 'EQUIPPED': '已裝備', 'NOT ENOUGH CASH': '資金不足',
			'DMG': '傷害', 'RPM': '射速', 'MAG': '彈匣', 'ARMOR': '護甲', 'HEAD': '頭部', 'PROTECTED': '已保護',
			'RIFLE': '步槍', 'SNIPER': '狙擊槍', 'SMG': '衝鋒槍', 'SHOTGUN': '霰彈槍', 'PROTECTION': '防護',
			'KEVLAR + HELMET': '防彈衣 + 頭盔',
			'Not enough cash.': '資金不足。', 'Armour is already full.': '護甲已滿。', 'Armour refilled.': '護甲已補滿。',
			'Kevlar + helmet equipped.': '防彈衣 + 頭盔已裝備。', 'Already equipped.': '已裝備。',
			'{name} acquired.': '已獲得 {name}。', '{name} loaded.': '{name} 已裝填。', 'Picked up {name}.': '已拾取 {name}。', 'Picked up {name} ammo.': '已拾取 {name} 彈藥。',
			'Buy time is over — the armory is locked.': '購買時間結束——軍械庫已鎖定。',
			'Practice session — no scoreboard.': '練習模式——沒有記分板。',
			'Mouse lock unavailable — free look is active. Click to fire.': '滑鼠鎖定不可用——已啟用自由視角。點擊開火。',
			'Audio muted.': '音訊已靜音。', 'Audio on.': '音訊已開啟。',
			'INITIALISING RENDERER': '初始化渲染器', 'DEFEAT': '失敗', 'LANG': '語言', 'TAP TO PICK UP': '點擊拾取', 'BUY [{n}]': '購買 [{n}]', 'B · FREE ARMORY': 'B · 免費軍械庫',
			'The training site is clear. Operation complete.': '訓練場已清空。行動完成。',
			'The robot squad held the site. Regroup and try again.': '機器人小隊守住了訓練場。重整旗鼓再試一次。',
			'You were eliminated by the robot squad.': '你被機器人小隊擊殺了。', 'Dust Range main menu': '塵埃靶場主選單', 'Back to games': '返回遊戲頁', 'Game HUD': '遊戲 HUD', 'Tactical radar': '戰術雷達', 'Match score': '比分', 'Open buy menu': '開啟購買選單', 'Close buy menu': '關閉購買選單', 'Pause menu': '暫停選單', 'Round result': '回合結果', 'Close scoreboard': '關閉記分板', 'Close controls': '關閉操作', 'Match result': '比賽結果', 'Bot difficulty': '機器人難度', 'Squad size': '小隊規模', 'Graphics quality': '畫面品質',
		},
		'ja': {
			'LOCAL / OFFLINE': 'ローカル / オフライン', 'TRAINING OPERATION': '訓練作戦',
			'A de_dust-inspired killing floor. Randomised robot squads, real weapon handling, one life per round. Clear every hostile before the clock runs out.': 'de_dust に着想を得たキルフロア。ランダムなロボット分隊、リアルな武器操作、1ラウンド1ライフ。時間切れまでに敵を全滅させろ。',
			'MAP': 'マップ', 'MODE': 'モード', 'ELIMINATION': '殲滅', 'FIRST TO': '先取', '8 ROUNDS': '8ラウンド', 'HOSTILES': '敵',
			'DEPLOY': '展開', 'PRACTICE RANGE': '練習レンジ', 'CONTROLS': '操作', 'SETTINGS': '設定',
			'Mouse + keyboard recommended. All assets are generated in the browser — no downloads, no external services.': 'マウス + キーボード推奨。アセットはすべてブラウザ内生成。外部サービス不要。',
			'Click DEPLOY, then the field to lock the mouse.': '「展開」をクリックし、フィールドをクリックしてマウスをロック。',
			'MISSION BRIEF': 'ミッション概要',
			'Robots have overrun the training site. Eliminate the whole squad to take the round. Die and the round is lost. First side to eight rounds wins the operation.': 'ロボットが訓練場を占拠した。分隊を全滅させればラウンド獲得。死亡するとラウンド敗北。先に8ラウンド取った側の勝利。',
			'Every round spawns a random robot squad — scouts, troopers, heavies and snipers.': '毎ラウンド、ランダムなロボット分隊——スカウト、トルーパー、ヘビー、スナイパーが出現。',
			'Earn cash for kills and rounds. Press': 'キルとラウンドで資金を獲得。購入時間に',
			'during buy time to shop.': 'ショップを開く。',
			'Headshots do four times damage. Robot heads pop. Use cover.': 'ヘッドショットは4倍ダメージ。ロボットの頭は吹き飛ぶ。掩体を使え。',
			'Defeated robots drop their weapon. Press': '倒したロボットは武器を落とす。フィールドで',
			'on the field to pick it up.': '拾う。',
			'OPERATION SETUP': '作戦設定', 'SET': '設定', 'BOT DIFFICULTY': 'ボット難易度', 'RECRUIT': '新兵', 'REGULAR': '一般', 'VETERAN': 'ベテラン', 'ELITE': 'エリート', 'ACE': 'エース',
			'SQUAD SIZE': '分隊規模', 'AUTO': '自動', 'GRAPHICS': 'グラフィック', 'LOW': '低', 'BALANCED': 'バランス', 'HIGH': '高',
			'MOUSE SENSITIVITY': 'マウス感度', 'VOLUME': '音量', 'SERVICE RECORD': '戦績', 'LOCAL': 'ローカル', 'BEST MATCH': 'ベストマッチ', 'ROUNDS WON': '勝利ラウンド', 'MOST KILLS': '最多キル',
			'RENDERER READY': 'レンダラー準備完了', 'THREE.JS / PROCEDURAL ASSETS': 'THREE.JS / プロシージャル素材',
			'A fan-made tribute — not affiliated with Valve.': 'ファンメイド作品——Valve とは無関係。',
			'SCORE': 'スコア', 'HITS': 'ヒット', 'ACCURACY': '命中率', 'TARGETS': 'ターゲット',
			'ROUND': 'ラウンド', 'BUY TIME': '購入時間', 'LIVE': '進行中', 'PRACTICE': '練習',
			'COUNTER-TERRORISTS': 'カウンター・テロリスト', 'ROBOT SQUAD': 'ロボット部隊', 'FIRST TO 8': '8ラウンド先取',
			'HEADSHOT': 'ヘッドショット', '4× DAMAGE': '4× ダメージ', 'ELIMINATED BY': '撃破者', 'SPECTATING · ROUND ENDS IN': '観戦中 · ラウンド終了まで', 'OPTIC // SCOPED': 'スコープ // スコープ中',
			'MOVE': '移動', 'WALK': '歩く', 'CROUCH': 'しゃがむ', 'JUMP': 'ジャンプ', 'RELOAD': 'リロード', 'BUY': '購入', 'PICK UP': '拾う', 'TAB': 'Tab',
			'BUY PHASE': '購入時間', 'OPEN BUY MENU': '購入メニューを開く', 'WEAPON DROP': '武器ドロップ', 'PRESS': '押す', 'TO PICK UP': '拾う', 'FIRE': '射撃',
			'ARMORY // BUY PHASE': 'アーマリー // 購入時間', 'BUY MENU': '購入メニュー', 'AVAILABLE': '購入可能',
			'NUMBER KEYS 1–9 · CLICK FOR SIDEARMS / GEAR': '数字キー 1–9 · サイドアーム / 装備をクリック',
			'PURCHASES ARE FINAL FOR THIS ROUND': 'このラウンドの購入は確定', 'CLOSE': '閉じる',
			'OPERATION SUSPENDED': '作戦停止', 'PAUSED': '一時停止',
			'Mouse control is released. Your round is frozen — nothing moves until you resume.': 'マウス操作は解除されました。ラウンドは停止中——再開するまで動きません。',
			'RESUME': '再開', 'SOUND: ON': 'サウンド：オン', 'EXIT TO GAMES': 'ゲームへ戻る', 'KILLS': 'キル',
			'COUNTER-TERRORISTS WIN': 'カウンター・テロリスト勝利', 'All hostiles eliminated.': '敵をすべて排除。', 'HEADSHOTS': 'ヘッドショット', 'REWARD': '報酬',
			'NEXT ROUND IN 5': '次のラウンドまで 5', 'NEXT ROUND': '次のラウンド',
			'SCOREBOARD': 'スコアボード', 'RELEASE TAB TO CLOSE': 'Tab を離して閉じる', 'K / D / HS / PING': 'キル / デス / HS / ピング',
			'OPERATOR MANUAL': '操作マニュアル', 'Move': '移動', 'Aim': '照準', 'Fire': '射撃', 'Scope (scoped rifles)': 'スコープ（スコープ付きライフル）',
			'Reload': 'リロード', 'Pistol / primary / knife': 'ピストル / メイン / ナイフ', 'Walk (quieter, steadier)': '歩く（静かで安定）',
			'Crouch': 'しゃがむ', 'Jump': 'ジャンプ', 'Buy menu': '購入メニュー', 'Pick up dropped weapon': '落ちた武器を拾う', 'Scoreboard': 'スコアボード',
			'Mute audio': 'ミュート', 'Pause / release mouse': '一時停止 / マウス解放', 'Toggle this manual': 'このマニュアルを切替',
			'Robots use line-of-sight, flanking paths and randomised accuracy. Cover works both ways. Aim for the head — it does four times damage. Chickens wander the range; the Practice Range has a free armory and target boards.': 'ロボットは視線、側面経路、ランダムな精度を使う。掩体は双方に有効。頭を狙え——4倍ダメージ。鶏がレンジを歩く。練習レンジは無料アーマリーとターゲット完備。',
			'CLICK THE FIELD TO LOCK THE MOUSE': 'フィールドをクリックしてマウスをロック', 'BACK': '戻る',
			'OPERATION COMPLETE': '作戦完了', 'VICTORY': '勝利', 'The training site is clear.': '訓練場は制圧された。', 'ROUNDS': 'ラウンド', 'PLAY AGAIN': 'もう一度',
			'TURN THE DEVICE': 'デバイスを回転', 'LANDSCAPE RECOMMENDED': '横向き推奨', 'LOADING 3D ENGINE': '3D エンジンを読み込み中',
			'Language': '言語',
			'ROUND {n}': 'ラウンド {n}', 'BUY TIME — PRESS B TO OPEN THE ARMORY': '購入時間——B でアーマリーを開く',
			'ROUND START': 'ラウンド開始', 'ELIMINATE THE ROBOT SQUAD': 'ロボット部隊を排除',
			'SHOOT THE TARGETS — B OPENS THE FREE ARMORY': 'ターゲットを撃て——B で無料アーマリー',
			'NEXT ROUND IN {n}': '次のラウンドまで {n}', 'ROBOT SQUAD WINS': 'ロボット部隊勝利',
			'Time expired before the squad was eliminated.': '時間切れ。分隊は排除されなかった。',
			'Eliminated by {name} ({weapon}).': '{name} に撃破された（{weapon}）。',
			'Headshot by {name} ({weapon}).': '{name} にヘッドショットされた（{weapon}）。',
			'HEADSHOT · ELIMINATED BY': 'ヘッドショット · 撃破者', 'TRY ANY WEAPON': '任意の武器を試す',
			'FREE ARMORY': '無料アーマリー', 'ARMORY // PRACTICE RANGE': 'アーマリー // 練習レンジ', 'FREE SWAP · INFINITE RESERVE': '無料交換 · 無限予備',
			'PLAYER': 'プレイヤー', 'YOU': 'あなた', 'SIDEARM': 'サイドアーム', 'PRIMARY': 'メイン', 'SECONDARY': 'サブ', 'MELEE': '近接',
			'SOUND: OFF': 'サウンド：オフ', 'ROUND OVER': 'ラウンド終了', 'MATCH OVER': '試合終了',
			'FREE': '無料', 'OWNED': '所持済み', 'EQUIPPED': '装備中', 'NOT ENOUGH CASH': '資金不足',
			'DMG': 'ダメージ', 'RPM': '連射速度', 'MAG': 'マガジン', 'ARMOR': 'アーマー', 'HEAD': '頭部', 'PROTECTED': '保護済み',
			'RIFLE': 'ライフル', 'SNIPER': 'スナイパー', 'SMG': 'SMG', 'SHOTGUN': 'ショットガン', 'PROTECTION': '防護',
			'KEVLAR + HELMET': 'ケブラー + ヘルメット',
			'Not enough cash.': '資金不足。', 'Armour is already full.': 'アーマーは満タン。', 'Armour refilled.': 'アーマーを補充。',
			'Kevlar + helmet equipped.': 'ケブラー + ヘルメットを装備。', 'Already equipped.': '装備済み。',
			'{name} acquired.': '{name} を入手。', '{name} loaded.': '{name} を装填。', 'Picked up {name}.': '{name} を拾った。', 'Picked up {name} ammo.': '{name} の弾薬を拾った。',
			'Buy time is over — the armory is locked.': '購入時間終了——アーマリーはロック。',
			'Practice session — no scoreboard.': '練習セッション——スコアボードなし。',
			'Mouse lock unavailable — free look is active. Click to fire.': 'マウスロック不可——フリールック有効。クリックで射撃。',
			'Audio muted.': '音声をミュート。', 'Audio on.': '音声オン。',
			'INITIALISING RENDERER': 'レンダラー初期化中', 'DEFEAT': '敗北', 'LANG': '言語', 'TAP TO PICK UP': 'タップして拾う', 'BUY [{n}]': '購入 [{n}]', 'B · FREE ARMORY': 'B · 無料アーマリー',
			'The training site is clear. Operation complete.': '訓練場は制圧された。作戦完了。',
			'The robot squad held the site. Regroup and try again.': 'ロボット部隊が訓練場を守り切った。立て直して再挑戦。',
			'You were eliminated by the robot squad.': 'ロボット部隊に撃破された。', 'Dust Range main menu': 'ダストレンジ メインメニュー', 'Back to games': 'ゲームへ戻る', 'Game HUD': 'ゲーム HUD', 'Tactical radar': 'タクティカルレーダー', 'Match score': 'マッチスコア', 'Open buy menu': '購入メニューを開く', 'Close buy menu': '購入メニューを閉じる', 'Pause menu': 'ポーズメニュー', 'Round result': 'ラウンド結果', 'Close scoreboard': 'スコアボードを閉じる', 'Close controls': '操作を閉じる', 'Match result': '試合結果', 'Bot difficulty': 'ボット難易度', 'Squad size': '分隊規模', 'Graphics quality': 'グラフィック品質',
		},
		'ko': {
			'LOCAL / OFFLINE': '로컬 / 오프라인', 'TRAINING OPERATION': '훈련 작전',
			'A de_dust-inspired killing floor. Randomised robot squads, real weapon handling, one life per round. Clear every hostile before the clock runs out.': 'de_dust에서 영감을 받은 킬 플로어. 무작위 로봇 분대, 실제 같은 무기 조작, 라운드당 한 번의 목숨. 제한 시간 전에 모든 적을 제거하세요.',
			'MAP': '맵', 'MODE': '모드', 'ELIMINATION': '섬멸', 'FIRST TO': '먼저', '8 ROUNDS': '8 라운드', 'HOSTILES': '적',
			'DEPLOY': '배치', 'PRACTICE RANGE': '연습 사격장', 'CONTROLS': '조작', 'SETTINGS': '설정',
			'Mouse + keyboard recommended. All assets are generated in the browser — no downloads, no external services.': '마우스 + 키보드 권장. 모든 에셋은 브라우저에서 생성—다운로드나 외부 서비스 없음.',
			'Click DEPLOY, then the field to lock the mouse.': '「배치」를 누른 뒤 필드를 클릭해 마우스를 잠그세요.',
			'MISSION BRIEF': '임무 브리핑',
			'Robots have overrun the training site. Eliminate the whole squad to take the round. Die and the round is lost. First side to eight rounds wins the operation.': '로봇이 훈련장을 점령했습니다. 분대를 모두 제거하면 라운드 승리. 사망하면 라운드 패배. 먼저 8라운드를 가져간 쪽이 승리.',
			'Every round spawns a random robot squad — scouts, troopers, heavies and snipers.': '라운드마다 무작위 로봇 분대—정찰병, 돌격병, 중장갑병, 저격수가 등장.',
			'Earn cash for kills and rounds. Press': '킬과 라운드로 자금을 획득. 구매 시간에',
			'during buy time to shop.': '상점을 여세요.',
			'Headshots do four times damage. Robot heads pop. Use cover.': '헤드샷은 4배 피해. 로봇 머리가 터진다. 엄폐물을 활용하세요.',
			'Defeated robots drop their weapon. Press': '쓰러진 로봇은 무기를 떨어뜨립니다. 필드에서',
			'on the field to pick it up.': '주우세요.',
			'OPERATION SETUP': '작전 설정', 'SET': '설정', 'BOT DIFFICULTY': '봇 난이도', 'RECRUIT': '신병', 'REGULAR': '일반', 'VETERAN': '베테랑', 'ELITE': '엘리트', 'ACE': '에이스',
			'SQUAD SIZE': '분대 규모', 'AUTO': '자동', 'GRAPHICS': '그래픽', 'LOW': '낮음', 'BALANCED': '균형', 'HIGH': '높음',
			'MOUSE SENSITIVITY': '마우스 감도', 'VOLUME': '음량', 'SERVICE RECORD': '전적', 'LOCAL': '로컬', 'BEST MATCH': '최고 경기', 'ROUNDS WON': '승리 라운드', 'MOST KILLS': '최다 킬',
			'RENDERER READY': '렌더러 준비 완료', 'THREE.JS / PROCEDURAL ASSETS': 'THREE.JS / 절차적 에셋',
			'A fan-made tribute — not affiliated with Valve.': '팬 제작물—Valve와 무관.',
			'SCORE': '점수', 'HITS': '적중', 'ACCURACY': '정확도', 'TARGETS': '타깃',
			'ROUND': '라운드', 'BUY TIME': '구매 시간', 'LIVE': '진행 중', 'PRACTICE': '연습',
			'COUNTER-TERRORISTS': '카운터 테러리스트', 'ROBOT SQUAD': '로봇 부대', 'FIRST TO 8': '8라운드 선취',
			'HEADSHOT': '헤드샷', '4× DAMAGE': '4× 피해', 'ELIMINATED BY': '처치자', 'SPECTATING · ROUND ENDS IN': '관전 중 · 라운드 종료까지', 'OPTIC // SCOPED': '스코프 // 조준 중',
			'MOVE': '이동', 'WALK': '걷기', 'CROUCH': '앉기', 'JUMP': '점프', 'RELOAD': '재장전', 'BUY': '구매', 'PICK UP': '줍기', 'TAB': 'Tab',
			'BUY PHASE': '구매 시간', 'OPEN BUY MENU': '구매 메뉴 열기', 'WEAPON DROP': '무기 드롭', 'PRESS': '누르기', 'TO PICK UP': '줍기', 'FIRE': '발사',
			'ARMORY // BUY PHASE': '무기고 // 구매 시간', 'BUY MENU': '구매 메뉴', 'AVAILABLE': '구매 가능',
			'NUMBER KEYS 1–9 · CLICK FOR SIDEARMS / GEAR': '숫자 키 1–9 · 보조무기 / 장비 클릭',
			'PURCHASES ARE FINAL FOR THIS ROUND': '이번 라운드 구매는 확정', 'CLOSE': '닫기',
			'OPERATION SUSPENDED': '작전 중단', 'PAUSED': '일시정지',
			'Mouse control is released. Your round is frozen — nothing moves until you resume.': '마우스 조작이 해제되었습니다. 라운드가 정지—재개할 때까지 움직이지 않습니다.',
			'RESUME': '재개', 'SOUND: ON': '사운드: 켜짐', 'EXIT TO GAMES': '게임으로 나가기', 'KILLS': '킬',
			'COUNTER-TERRORISTS WIN': '카운터 테러리스트 승리', 'All hostiles eliminated.': '모든 적 제거.', 'HEADSHOTS': '헤드샷', 'REWARD': '보상',
			'NEXT ROUND IN 5': '다음 라운드까지 5', 'NEXT ROUND': '다음 라운드',
			'SCOREBOARD': '스코어보드', 'RELEASE TAB TO CLOSE': 'Tab을 놓아 닫기', 'K / D / HS / PING': '킬 / 데스 / HS / 핑',
			'OPERATOR MANUAL': '조작 설명서', 'Move': '이동', 'Aim': '조준', 'Fire': '발사', 'Scope (scoped rifles)': '스코프 (스코프 소총)',
			'Reload': '재장전', 'Pistol / primary / knife': '권총 / 주무기 / 나이프', 'Walk (quieter, steadier)': '걷기 (조용하고 안정)',
			'Crouch': '앉기', 'Jump': '점프', 'Buy menu': '구매 메뉴', 'Pick up dropped weapon': '떨어진 무기 줍기', 'Scoreboard': '스코어보드',
			'Mute audio': '음소거', 'Pause / release mouse': '일시정지 / 마우스 해제', 'Toggle this manual': '이 설명서 전환',
			'Robots use line-of-sight, flanking paths and randomised accuracy. Cover works both ways. Aim for the head — it does four times damage. Chickens wander the range; the Practice Range has a free armory and target boards.': '로봇은 시야, 측면 경로, 무작위 정확도를 사용합니다. 엄폐물은 양쪽 모두 유효. 머리를 노리세요—4배 피해. 닭이 사격장을 돌아다닙니다. 연습 사격장은 무료 무기고와 타깃을 제공.',
			'CLICK THE FIELD TO LOCK THE MOUSE': '필드를 클릭해 마우스 잠금', 'BACK': '뒤로',
			'OPERATION COMPLETE': '작전 완료', 'VICTORY': '승리', 'The training site is clear.': '훈련장이 정리되었습니다.', 'ROUNDS': '라운드', 'PLAY AGAIN': '다시 플레이',
			'TURN THE DEVICE': '기기 회전', 'LANDSCAPE RECOMMENDED': '가로 모드 권장', 'LOADING 3D ENGINE': '3D 엔진 로딩',
			'Language': '언어',
			'ROUND {n}': '라운드 {n}', 'BUY TIME — PRESS B TO OPEN THE ARMORY': '구매 시간—B로 무기고 열기',
			'ROUND START': '라운드 시작', 'ELIMINATE THE ROBOT SQUAD': '로봇 부대 제거',
			'SHOOT THE TARGETS — B OPENS THE FREE ARMORY': '타깃을 쏘세요—B로 무료 무기고',
			'NEXT ROUND IN {n}': '다음 라운드까지 {n}', 'ROBOT SQUAD WINS': '로봇 부대 승리',
			'Time expired before the squad was eliminated.': '시간 초과. 분대가 제거되지 않았습니다.',
			'Eliminated by {name} ({weapon}).': '{name}에게 처치됨 ({weapon}).',
			'Headshot by {name} ({weapon}).': '{name}에게 헤드샷 ({weapon}).',
			'HEADSHOT · ELIMINATED BY': '헤드샷 · 처치자', 'TRY ANY WEAPON': '아무 무기나 사용',
			'FREE ARMORY': '무료 무기고', 'ARMORY // PRACTICE RANGE': '무기고 // 연습 사격장', 'FREE SWAP · INFINITE RESERVE': '무료 교체 · 무한 예비',
			'PLAYER': '플레이어', 'YOU': '당신', 'SIDEARM': '보조무기', 'PRIMARY': '주무기', 'SECONDARY': '보조', 'MELEE': '근접',
			'SOUND: OFF': '사운드: 꺼짐', 'ROUND OVER': '라운드 종료', 'MATCH OVER': '경기 종료',
			'FREE': '무료', 'OWNED': '보유 중', 'EQUIPPED': '장착됨', 'NOT ENOUGH CASH': '자금 부족',
			'DMG': '피해', 'RPM': '연사', 'MAG': '탄창', 'ARMOR': '방어구', 'HEAD': '머리', 'PROTECTED': '보호됨',
			'RIFLE': '소총', 'SNIPER': '저격총', 'SMG': '기관단총', 'SHOTGUN': '산탄총', 'PROTECTION': '방어',
			'KEVLAR + HELMET': '케블라 + 헬멧',
			'Not enough cash.': '자금이 부족합니다.', 'Armour is already full.': '방어구가 가득 찼습니다.', 'Armour refilled.': '방어구 보충.',
			'Kevlar + helmet equipped.': '케블라 + 헬멧 장착.', 'Already equipped.': '이미 장착됨.',
			'{name} acquired.': '{name} 획득.', '{name} loaded.': '{name} 장전.', 'Picked up {name}.': '{name} 획득.', 'Picked up {name} ammo.': '{name} 탄약 획득.',
			'Buy time is over — the armory is locked.': '구매 시간 종료—무기고 잠김.',
			'Practice session — no scoreboard.': '연습 세션—스코어보드 없음.',
			'Mouse lock unavailable — free look is active. Click to fire.': '마우스 잠금 불가—자유 시점 활성. 클릭해 발사.',
			'Audio muted.': '오디오 음소거.', 'Audio on.': '오디오 켜짐.',
			'INITIALISING RENDERER': '렌더러 초기화 중', 'DEFEAT': '패배', 'LANG': '언어', 'TAP TO PICK UP': '탭하여 줍기', 'BUY [{n}]': '구매 [{n}]', 'B · FREE ARMORY': 'B · 무료 무기고',
			'The training site is clear. Operation complete.': '훈련장이 정리되었습니다. 작전 완료.',
			'The robot squad held the site. Regroup and try again.': '로봇 부대가 훈련장을 지켰습니다. 재정비 후 다시 시도하세요.',
			'You were eliminated by the robot squad.': '로봇 부대에게 제거되었습니다.', 'Dust Range main menu': '더스트 레인지 메인 메뉴', 'Back to games': '게임으로 돌아가기', 'Game HUD': '게임 HUD', 'Tactical radar': '전술 레이더', 'Match score': '경기 점수', 'Open buy menu': '구매 메뉴 열기', 'Close buy menu': '구매 메뉴 닫기', 'Pause menu': '일시정지 메뉴', 'Round result': '라운드 결과', 'Close scoreboard': '스코어보드 닫기', 'Close controls': '조작 닫기', 'Match result': '경기 결과', 'Bot difficulty': '봇 난이도', 'Squad size': '분대 규모', 'Graphics quality': '그래픽 품질',
		}
	};

	/* ---- bomb-defusal update: menu, HUD, objective and AI callouts ---- */
	Object.assign(MESSAGES['zh-CN'], {
		'The real de_dust2, rebuilt for 5v5 bomb defusal. You are the fifth counter-terrorist: hold A and B with four CT bots, break the terrorist push and defuse their C4.': '真实的 de_dust2，为 5v5 拆弹模式重建。你是第五名反恐精英：与四名 CT 机器人一起守住 A、B 两点，阻止恐怖分子推进并拆除 C4。',
		'Five counter-terrorists hold Dust 2 against a five-man terrorist bot squad. You are the human anchor: the C4 decides the round. First side to thirteen wins.': '五名反恐精英在 Dust 2 防守五名恐怖分子机器人。你是唯一的人类：C4 决定回合胜负。先赢 13 回合者获胜。',
		'You + 4 CT bots defend A and B. The T squad pushes one site with C4.': '你 + 4 名 CT 机器人防守 A、B。T 小队携带 C4 进攻其中一个包点。',
		'Hold angles, trade with your bots, rotate on the plant. Hold': '卡住枪线，与机器人队友互相补枪，炸弹安放后及时转点。按住',
		'to defuse.': '拆弹。',
		'Headshots do four times damage. Buy time is the only chance to shop with': '爆头造成四倍伤害。只有购买时间可以按',
		'Win the round, keep your gun. Die and the loadout, armour and kit are gone.': '赢下回合就能保留武器。阵亡会失去装备、护甲和拆弹器。',
		'Single-player 5v5 bomb defusal. All assets are generated in the browser — no downloads, no external services.': '单人 5v5 拆弹模式。所有资源均在浏览器内生成——无需下载，也不依赖外部服务。',
		'DEFUSAL': '拆弹', '13 ROUNDS': '13 回合', 'SQUADS': '小队', 'TERRORISTS': '恐怖分子', 'CT ALIVE': 'CT 存活',
		'C4': 'C4', 'SPECTATING': '观战', 'CT STILL ALIVE': 'CT 仍存活', 'HOLD E TO DEFUSE': '按住 E 拆弹',
		'DEFUSING': '拆弹中', 'KIT': '拆弹器', 'NO KIT': '无拆弹器', 'HOLD USE TO DEFUSE': '按住使用键拆弹',
		'PICK UP / DEFUSE': '拾取 / 拆弹', 'Pick up dropped weapon / hold to defuse': '拾取掉落武器 / 按住拆弹',
		'Four CT bots and five T bots play the C4 objective: CT anchors hold A and B, rotate on the plant and cover the defuser; T bots push a site, cover the carrier and hold post-plant angles. Cover works both ways. Aim for the head — it does four times damage. The Practice Range has a free armory and target boards.': '4 名 CT 机器人与 5 名 T 机器人围绕 C4 目标作战：CT 锚点守住 A、B，在炸弹安放后转点并掩护拆弹；T 机器人会推进包点、掩护携带者并在安放后卡点。掩体对双方都有效。瞄准头部——四倍伤害。练习靶场提供免费军械库和靶板。',
		'SPECTATING IN': '观战倒计时', 'DEFEND THE SITES — STOP THE C4': '守住包点——阻止 C4 安放',
		'BOMB PLANTED': '炸弹已安放', 'BOMB DROPPED': '炸弹已掉落', 'BOMB DEFUSED': '炸弹已拆除', 'BOMB DETONATED': '炸弹已引爆',
		'C4 BEING PLANTED': 'C4 正在安放', 'COVER THE CARRIER': '掩护安放者', 'DEFUSE IT': '拆除炸弹',
		'TERRORISTS WIN': '恐怖分子胜利', 'All terrorists eliminated.': '所有恐怖分子已被消灭。',
		'All counter-terrorists eliminated.': '所有反恐精英已被消灭。',
		'Time expired before the bomb was planted.': '炸弹安放前时间耗尽。',
		'The bomb was defused.': '炸弹已被拆除。', 'The bomb detonated.': '炸弹已引爆。',
		'Defuse kit acquired.': '已获得拆弹器。', 'Defuse kit already equipped.': '已装备拆弹器。',
		'DEFUSE KIT': '拆弹器', 'Halves the time needed to defuse the bomb.': '将拆弹所需时间减半。',
		'FIRST TO 13': '先到 13', 'The sites held. Operation complete.': '包点守住了。行动完成。',
		'The terrorist squad took the sites. Regroup and try again.': '恐怖分子小队拿下了包点。重整旗鼓再试一次。'
	});
	Object.assign(MESSAGES['zh-TW'], {
		'The real de_dust2, rebuilt for 5v5 bomb defusal. You are the fifth counter-terrorist: hold A and B with four CT bots, break the terrorist push and defuse their C4.': '真實的 de_dust2，為 5v5 拆彈模式重建。你是第五名反恐精英：與四名 CT 機器人一起守住 A、B 兩點，阻止恐怖分子推進並拆除 C4。',
		'Five counter-terrorists hold Dust 2 against a five-man terrorist bot squad. You are the human anchor: the C4 decides the round. First side to thirteen wins.': '五名反恐精英在 Dust 2 防守五名恐怖分子機器人。你是唯一的人類：C4 決定回合勝負。先贏 13 回合者獲勝。',
		'You + 4 CT bots defend A and B. The T squad pushes one site with C4.': '你 + 4 名 CT 機器人防守 A、B。T 小隊攜帶 C4 進攻其中一個包點。',
		'Hold angles, trade with your bots, rotate on the plant. Hold': '卡住槍線，與機器人隊友互相補槍，炸彈安放後及時轉點。按住',
		'to defuse.': '拆彈。',
		'Headshots do four times damage. Buy time is the only chance to shop with': '爆頭造成四倍傷害。只有購買時間可以按',
		'Win the round, keep your gun. Die and the loadout, armour and kit are gone.': '贏下回合就能保留武器。陣亡會失去裝備、護甲和拆彈器。',
		'Single-player 5v5 bomb defusal. All assets are generated in the browser — no downloads, no external services.': '單人 5v5 拆彈模式。所有資源皆在瀏覽器內生成——無需下載，也不依賴外部服務。',
		'DEFUSAL': '拆彈', '13 ROUNDS': '13 回合', 'SQUADS': '小隊', 'TERRORISTS': '恐怖分子', 'CT ALIVE': 'CT 存活',
		'C4': 'C4', 'SPECTATING': '觀戰', 'CT STILL ALIVE': 'CT 仍存活', 'HOLD E TO DEFUSE': '按住 E 拆彈',
		'DEFUSING': '拆彈中', 'KIT': '拆彈器', 'NO KIT': '無拆彈器', 'HOLD USE TO DEFUSE': '按住使用鍵拆彈',
		'PICK UP / DEFUSE': '拾取 / 拆彈', 'Pick up dropped weapon / hold to defuse': '拾取掉落武器 / 按住拆彈',
		'Four CT bots and five T bots play the C4 objective: CT anchors hold A and B, rotate on the plant and cover the defuser; T bots push a site, cover the carrier and hold post-plant angles. Cover works both ways. Aim for the head — it does four times damage. The Practice Range has a free armory and target boards.': '4 名 CT 機器人與 5 名 T 機器人圍繞 C4 目標作戰：CT 錨點守住 A、B，在炸彈安放後轉點並掩護拆彈；T 機器人會推進包點、掩護攜帶者並在安放後卡點。掩體對雙方都有效。瞄準頭部——四倍傷害。練習靶場提供免費軍械庫和靶板。',
		'SPECTATING IN': '觀戰倒數', 'DEFEND THE SITES — STOP THE C4': '守住包點——阻止 C4 安放',
		'BOMB PLANTED': '炸彈已安放', 'BOMB DROPPED': '炸彈已掉落', 'BOMB DEFUSED': '炸彈已拆除', 'BOMB DETONATED': '炸彈已引爆',
		'C4 BEING PLANTED': 'C4 正在安放', 'COVER THE CARRIER': '掩護安放者', 'DEFUSE IT': '拆除炸彈',
		'TERRORISTS WIN': '恐怖分子勝利', 'All terrorists eliminated.': '所有恐怖分子已被消滅。',
		'All counter-terrorists eliminated.': '所有反恐精英已被消滅。',
		'Time expired before the bomb was planted.': '炸彈安放前時間耗盡。',
		'The bomb was defused.': '炸彈已被拆除。', 'The bomb detonated.': '炸彈已引爆。',
		'Defuse kit acquired.': '已獲得拆彈器。', 'Defuse kit already equipped.': '已裝備拆彈器。',
		'DEFUSE KIT': '拆彈器', 'Halves the time needed to defuse the bomb.': '將拆彈所需時間減半。',
		'FIRST TO 13': '先到 13', 'The sites held. Operation complete.': '包點守住了。行動完成。',
		'The terrorist squad took the sites. Regroup and try again.': '恐怖分子小隊拿下了包點。重整旗鼓再試一次。'
	});
	Object.assign(MESSAGES['ja'], {
		'The real de_dust2, rebuilt for 5v5 bomb defusal. You are the fifth counter-terrorist: hold A and B with four CT bots, break the terrorist push and defuse their C4.': '本物の de_dust2 を 5v5 爆弾解除向けに再構築。あなたは 5 人目の CT：4 体の CT ボットと A/B を守り、T の突入を止めて C4 を解除する。',
		'Five counter-terrorists hold Dust 2 against a five-man terrorist bot squad. You are the human anchor: the C4 decides the round. First side to thirteen wins.': 'CT 5 人が T ボット 5 人から Dust 2 を守る。人間はあなただけ。C4 がラウンドを決める。13 先取で勝利。',
		'You + 4 CT bots defend A and B. The T squad pushes one site with C4.': 'あなた + CT ボット 4 体で A/B を防衛。T 部隊は C4 で片方のサイトへ突入する。',
		'Hold angles, trade with your bots, rotate on the plant. Hold': '角を押さえ、ボットとトレードし、設置後はローテート。',
		'to defuse.': 'で解除。',
		'Headshots do four times damage. Buy time is the only chance to shop with': 'ヘッドショットは 4 倍ダメージ。購入はバイタイムに',
		'Win the round, keep your gun. Die and the loadout, armour and kit are gone.': 'ラウンドを取れば武器を保持。死亡すると装備・アーマー・キットを失う。',
		'Single-player 5v5 bomb defusal. All assets are generated in the browser — no downloads, no external services.': 'シングルプレイ 5v5 爆弾解除。全アセットはブラウザ内で生成——ダウンロードも外部サービスも不要。',
		'DEFUSAL': '爆弾解除', '13 ROUNDS': '13 ラウンド', 'SQUADS': '部隊', 'TERRORISTS': 'テロリスト', 'CT ALIVE': 'CT 生存',
		'C4': 'C4', 'SPECTATING': '観戦中', 'CT STILL ALIVE': 'CT 生存', 'HOLD E TO DEFUSE': 'E 長押しで解除',
		'DEFUSING': '解除中', 'KIT': 'キット', 'NO KIT': 'キットなし', 'HOLD USE TO DEFUSE': '使用キー長押しで解除',
		'PICK UP / DEFUSE': '拾う / 解除', 'Pick up dropped weapon / hold to defuse': '落ちた武器を拾う / 長押しで解除',
		'Four CT bots and five T bots play the C4 objective: CT anchors hold A and B, rotate on the plant and cover the defuser; T bots push a site, cover the carrier and hold post-plant angles. Cover works both ways. Aim for the head — it does four times damage. The Practice Range has a free armory and target boards.': 'CT ボット 4 体と T ボット 5 体が C4 を巡って戦う。CT は A/B を保持し、設置後にローテートして解除を援護。T はサイトへ突入し、キャリアを援護して設置後に角を押さえる。掩体は双方に有効。ヘッドショットは 4 倍ダメージ。練習場では自由に武器を試せる。',
		'SPECTATING IN': '観戦まで', 'DEFEND THE SITES — STOP THE C4': 'サイトを守れ — C4 を止めろ',
		'BOMB PLANTED': '爆弾設置', 'BOMB DROPPED': '爆弾ドロップ', 'BOMB DEFUSED': '爆弾解除', 'BOMB DETONATED': '爆弾爆発',
		'C4 BEING PLANTED': 'C4 設置中', 'COVER THE CARRIER': 'キャリアを援護', 'DEFUSE IT': '解除せよ',
		'TERRORISTS WIN': 'テロリスト勝利', 'All terrorists eliminated.': 'テロリストを全滅させた。',
		'All counter-terrorists eliminated.': 'CT が全滅した。',
		'Time expired before the bomb was planted.': '設置前に時間切れ。',
		'The bomb was defused.': '爆弾を解除した。', 'The bomb detonated.': '爆弾が爆発した。',
		'Defuse kit acquired.': '解除キットを入手。', 'Defuse kit already equipped.': '解除キットは装備済み。',
		'DEFUSE KIT': '解除キット', 'Halves the time needed to defuse the bomb.': '解除時間を半減する。',
		'FIRST TO 13': '13 先取', 'The sites held. Operation complete.': 'サイトを守り切った。作戦完了。',
		'The terrorist squad took the sites. Regroup and try again.': 'テロリストにサイトを取られた。立て直して再挑戦。'
	});
	Object.assign(MESSAGES['ko'], {
		'The real de_dust2, rebuilt for 5v5 bomb defusal. You are the fifth counter-terrorist: hold A and B with four CT bots, break the terrorist push and defuse their C4.': '실제 de_dust2를 5v5 폭탄 해체 모드로 재구성. 당신은 5번째 CT로, 4명의 CT 봇과 A/B를 지키고 T의 진입을 막아 C4를 해체하세요.',
		'Five counter-terrorists hold Dust 2 against a five-man terrorist bot squad. You are the human anchor: the C4 decides the round. First side to thirteen wins.': 'CT 5명이 T 봇 5명으로부터 Dust 2를 지킵니다. 유일한 인간인 당신이 중심입니다. C4가 라운드를 결정하며 13선승제입니다.',
		'You + 4 CT bots defend A and B. The T squad pushes one site with C4.': '당신 + CT 봇 4명이 A/B를 방어합니다. T 팀은 C4를 들고 한 사이트로 진입합니다.',
		'Hold angles, trade with your bots, rotate on the plant. Hold': '각을 잡고 봇과 트레이드하며 설치 후 로테이션. ',
		'to defuse.': '를 눌러 해체.',
		'Headshots do four times damage. Buy time is the only chance to shop with': '헤드샷은 4배 피해. 구매는 바이 타임에 ',
		'Win the round, keep your gun. Die and the loadout, armour and kit are gone.': '라운드를 이기면 무기를 유지합니다. 사망하면 장비, 방어구, 해체 키트를 잃습니다.',
		'Single-player 5v5 bomb defusal. All assets are generated in the browser — no downloads, no external services.': '싱글 플레이 5v5 폭탄 해체. 모든 리소스는 브라우저에서 생성되며 다운로드나 외부 서비스가 필요 없습니다.',
		'DEFUSAL': '폭탄 해체', '13 ROUNDS': '13 라운드', 'SQUADS': '팀', 'TERRORISTS': '테러리스트', 'CT ALIVE': 'CT 생존',
		'C4': 'C4', 'SPECTATING': '관전', 'CT STILL ALIVE': 'CT 생존', 'HOLD E TO DEFUSE': 'E를 눌러 해체',
		'DEFUSING': '해체 중', 'KIT': '해체 키트', 'NO KIT': '키트 없음', 'HOLD USE TO DEFUSE': '사용 키를 눌러 해체',
		'PICK UP / DEFUSE': '줍기 / 해체', 'Pick up dropped weapon / hold to defuse': '떨어진 무기 줍기 / 길게 눌러 해체',
		'Four CT bots and five T bots play the C4 objective: CT anchors hold A and B, rotate on the plant and cover the defuser; T bots push a site, cover the carrier and hold post-plant angles. Cover works both ways. Aim for the head — it does four times damage. The Practice Range has a free armory and target boards.': 'CT 봇 4명과 T 봇 5명이 C4 목표를 두고 싸웁니다. CT는 A/B를 사수하고 설치 후 로테이션해 해체를 엄호하며, T는 사이트를 밀고 캐리어를 엄호한 뒤 설치 후 각을 잡습니다. 엄폐물은 양쪽 모두 유효합니다. 헤드샷은 4배 피해. 연습장에서는 모든 무기를 무료로 사용할 수 있습니다.',
		'SPECTATING IN': '관전까지', 'DEFEND THE SITES — STOP THE C4': '사이트를 지켜라 — C4를 막아라',
		'BOMB PLANTED': '폭탄 설치됨', 'BOMB DROPPED': '폭탄 드롭', 'BOMB DEFUSED': '폭탄 해체됨', 'BOMB DETONATED': '폭탄 폭발',
		'C4 BEING PLANTED': 'C4 설치 중', 'COVER THE CARRIER': '설치자 엄호', 'DEFUSE IT': '해체하라',
		'TERRORISTS WIN': '테러리스트 승리', 'All terrorists eliminated.': '모든 테러리스트를 제거했습니다.',
		'All counter-terrorists eliminated.': '모든 CT가 제거되었습니다.',
		'Time expired before the bomb was planted.': '폭탄 설치 전에 시간이 끝났습니다.',
		'The bomb was defused.': '폭탄이 해체되었습니다.', 'The bomb detonated.': '폭탄이 폭발했습니다.',
		'Defuse kit acquired.': '해체 키트 획득.', 'Defuse kit already equipped.': '해체 키트가 이미 장착되어 있습니다.',
		'DEFUSE KIT': '해체 키트', 'Halves the time needed to defuse the bomb.': '폭탄 해체 시간을 절반으로 줄입니다.',
		'FIRST TO 13': '13선승', 'The sites held. Operation complete.': '사이트를 지켰습니다. 작전 완료.',
		'The terrorist squad took the sites. Regroup and try again.': '테러리스트 팀이 사이트를 차지했습니다. 재정비 후 다시 시도하세요.'
	});

	Object.assign(MESSAGES['zh-CN'], { 'CONTACT': '预警', 'CT ROTATING': 'CT 转点支援', 'ENEMY SPOTTED': '发现敌人' });
	Object.assign(MESSAGES['zh-TW'], { 'CONTACT': '預警', 'CT ROTATING': 'CT 轉點支援', 'ENEMY SPOTTED': '發現敵人' });
	Object.assign(MESSAGES['ja'], { 'CONTACT': 'コンタクト', 'CT ROTATING': 'CT ローテート', 'ENEMY SPOTTED': '敵を発見' });
	Object.assign(MESSAGES['ko'], { 'CONTACT': '접촉', 'CT ROTATING': 'CT 로테이션', 'ENEMY SPOTTED': '적 발견' });

	Object.assign(MESSAGES['zh-CN'], {
		'CHOOSE YOUR SIDE': '选择你的阵营', 'OPERATION DEPLOYMENT': '行动部署', 'SIDE SELECT': '阵营选择',
		'HOLD A / B · DEFUSE THE C4': '守住 A / B · 拆除 C4', 'TAKE A / B · PLANT THE C4': '进攻 A / B · 安放 C4',
		'You spawn at CT spawn with four CT robots.': '你与四名 CT 机器人一起在 CT 出生点出生。',
		'The C4 is randomly given to you or one of the four T robots each round. Hold E at a site to plant when you have it.': 'C4 每回合随机分配给你或四名 T 机器人之一。拿到后到包点按住 E 安放。',
		'Dust 2, 5v5 bomb defusal. You join one side with four robot teammates. Pick CT to hold the sites and defuse, or T to take a site and plant the C4.': 'Dust 2，5v5 拆弹模式。你与四名机器人队友加入同一阵营。选择 CT 守点拆弹，或选择 T 进攻安放 C4。',
		'BACK TO MENU': '返回主菜单', 'FIRST-PERSON SPECTATING': '第一人称观战', 'NEXT ROBOT': '切换机器人',
		'ALLIES ALIVE': '队友存活', 'C4 CARRIER': 'C4 携带者', 'HOLD E TO PLANT': '按住 E 安放', 'HOLD USE TO PLANT': '按住使用键安放',
		'PLANTING C4': '正在安放 C4', 'PRESS E TO RECOVER THE C4': '按 E 拾取 C4', 'HOLD E — STAY STILL': '按住 E — 保持静止',
		'TAKE A SITE — PRESS B TO OPEN THE ARMORY': '进攻包点——按 B 打开军械库',
		'PLANT THE C4 — CLEAR THE SITE': '安放 C4——清除包点',
		'C4 RECOVERED': '已拾取 C4', 'HOLD E AT A SITE TO PLANT': '在包点按住 E 安放',
		'The sites fell. Operation complete.': '包点已攻陷。行动完成。',
		'The defence held. Regroup and try again.': '防守成功。重整旗鼓再试一次。',
		'Terrorists cannot buy a defuse kit.': '恐怖分子无法购买拆弹器。',
		'While dead: switch spectated robot': '阵亡后：切换观战机器人',
		'As T: hold at a site to plant the C4': '作为 T：在包点按住以安放 C4',
		'Pick up dropped weapon / hold to defuse (CT) or plant (T)': '拾取掉落武器 / 按住拆弹（CT）或安放（T）',
		'T ALIVE': 'T 存活', 'ALLY ROTATING': '队友转点支援', 'PLANT C4': '安放 C4', 'PICK UP C4': '拾取 C4', 'SUPPORT C4': '支援 C4',
		'ALLY ROBOT SKILL': '队友机器人能力', 'ENEMY ROBOT SKILL': '敌人机器人能力'
	});
	Object.assign(MESSAGES['zh-TW'], {
		'CHOOSE YOUR SIDE': '選擇你的陣營', 'OPERATION DEPLOYMENT': '行動部署', 'SIDE SELECT': '陣營選擇',
		'HOLD A / B · DEFUSE THE C4': '守住 A / B · 拆除 C4', 'TAKE A / B · PLANT THE C4': '進攻 A / B · 安放 C4',
		'You spawn at CT spawn with four CT robots.': '你與四名 CT 機器人一起在 CT 出生點出生。',
		'The C4 is randomly given to you or one of the four T robots each round. Hold E at a site to plant when you have it.': 'C4 每回合隨機分配給你或四名 T 機器人之一。拿到後到包點按住 E 安放。',
		'Dust 2, 5v5 bomb defusal. You join one side with four robot teammates. Pick CT to hold the sites and defuse, or T to take a site and plant the C4.': 'Dust 2，5v5 拆彈模式。你與四名機器人隊友加入同一陣營。選擇 CT 守點拆彈，或選擇 T 進攻安放 C4。',
		'BACK TO MENU': '返回主選單', 'FIRST-PERSON SPECTATING': '第一人稱觀戰', 'NEXT ROBOT': '切換機器人',
		'ALLIES ALIVE': '隊友存活', 'C4 CARRIER': 'C4 攜帶者', 'HOLD E TO PLANT': '按住 E 安放', 'HOLD USE TO PLANT': '按住使用鍵安放',
		'PLANTING C4': '正在安放 C4', 'PRESS E TO RECOVER THE C4': '按 E 拾取 C4', 'HOLD E — STAY STILL': '按住 E — 保持靜止',
		'TAKE A SITE — PRESS B TO OPEN THE ARMORY': '進攻包點——按 B 開啟軍械庫',
		'PLANT THE C4 — CLEAR THE SITE': '安放 C4——清除包點',
		'C4 RECOVERED': '已拾取 C4', 'HOLD E AT A SITE TO PLANT': '在包點按住 E 安放',
		'The sites fell. Operation complete.': '包點已攻陷。行動完成。',
		'The defence held. Regroup and try again.': '防守成功。重整旗鼓再試一次。',
		'Terrorists cannot buy a defuse kit.': '恐怖分子無法購買拆彈器。',
		'While dead: switch spectated robot': '陣亡後：切換觀戰機器人',
		'As T: hold at a site to plant the C4': '作為 T：在包點按住以安放 C4',
		'Pick up dropped weapon / hold to defuse (CT) or plant (T)': '拾取掉落武器 / 按住拆彈（CT）或安放（T）',
		'T ALIVE': 'T 存活', 'ALLY ROTATING': '隊友轉點支援', 'PLANT C4': '安放 C4', 'PICK UP C4': '拾取 C4', 'SUPPORT C4': '支援 C4',
		'ALLY ROBOT SKILL': '隊友機器人能力', 'ENEMY ROBOT SKILL': '敵人機器人能力'
	});
	Object.assign(MESSAGES['ja'], {
		'CHOOSE YOUR SIDE': '陣営を選択', 'OPERATION DEPLOYMENT': '作戦展開', 'SIDE SELECT': '陣営選択',
		'HOLD A / B · DEFUSE THE C4': 'A / B を防衛 · C4 を解除', 'TAKE A / B · PLANT THE C4': 'A / B を攻撃 · C4 を設置',
		'You spawn at CT spawn with four CT robots.': 'CT スポーンで CT ロボット4体と共に出撃します。',
		'The C4 is randomly given to you or one of the four T robots each round. Hold E at a site to plant when you have it.': 'C4 は毎ラウンド、あなたか T ロボット4体のいずれかにランダムで渡されます。持っている時にサイトで E 長押しで設置。',
		'Dust 2, 5v5 bomb defusal. You join one side with four robot teammates. Pick CT to hold the sites and defuse, or T to take a site and plant the C4.': 'Dust 2、5v5 のボム解除。ロボット4体と共にどちらかの陣営へ。CT はサイトを守って解除、T はサイトを攻めて C4 を設置します。',
		'BACK TO MENU': 'メニューへ戻る', 'FIRST-PERSON SPECTATING': '一人称観戦', 'NEXT ROBOT': 'ロボット切替',
		'ALLIES ALIVE': '味方生存', 'C4 CARRIER': 'C4 所持者', 'HOLD E TO PLANT': 'E を長押しで設置', 'HOLD USE TO PLANT': '使用キー長押しで設置',
		'PLANTING C4': 'C4 設置中', 'PRESS E TO RECOVER THE C4': 'E で C4 を回収', 'HOLD E — STAY STILL': 'E を長押し — 静止',
		'TAKE A SITE — PRESS B TO OPEN THE ARMORY': 'サイトを攻めろ——B でアーマリー',
		'PLANT THE C4 — CLEAR THE SITE': 'C4 を設置——サイトを制圧',
		'C4 RECOVERED': 'C4 回収', 'HOLD E AT A SITE TO PLANT': 'サイトで E を長押しして設置',
		'The sites fell. Operation complete.': 'サイトを制圧。作戦完了。',
		'The defence held. Regroup and try again.': '防衛成功。立て直して再挑戦。',
		'Terrorists cannot buy a defuse kit.': 'テロリストは解除キットを購入できません。',
		'While dead: switch spectated robot': '死亡時：観戦ロボットを切替',
		'As T: hold at a site to plant the C4': 'T 側：サイトで長押しして C4 を設置',
		'Pick up dropped weapon / hold to defuse (CT) or plant (T)': '武器を拾う / 長押しで解除（CT）または設置（T）',
		'T ALIVE': 'T 生存', 'ALLY ROTATING': '味方ローテート', 'PLANT C4': 'C4 設置', 'PICK UP C4': 'C4 拾う', 'SUPPORT C4': 'C4 支援',
		'ALLY ROBOT SKILL': '味方ロボット能力', 'ENEMY ROBOT SKILL': '敵ロボット能力'
	});
	Object.assign(MESSAGES['ko'], {
		'CHOOSE YOUR SIDE': '진영 선택', 'OPERATION DEPLOYMENT': '작전 전개', 'SIDE SELECT': '진영 선택',
		'HOLD A / B · DEFUSE THE C4': 'A / B 사수 · C4 해체', 'TAKE A / B · PLANT THE C4': 'A / B 공격 · C4 설치',
		'You spawn at CT spawn with four CT robots.': 'CT 스폰에서 CT 로봇 4명과 함께 시작합니다.',
		'The C4 is randomly given to you or one of the four T robots each round. Hold E at a site to plant when you have it.': 'C4는 매 라운드 당신 또는 T 로봇 4명 중 한 명에게 무작위로 주어집니다. 가지고 있을 때 사이트에서 E를 길게 눌러 설치하세요.',
		'Dust 2, 5v5 bomb defusal. You join one side with four robot teammates. Pick CT to hold the sites and defuse, or T to take a site and plant the C4.': 'Dust 2, 5v5 폭탄 해체. 로봇 4명과 한 진영에 합류합니다. CT는 사이트를 지키고 해체하며, T는 사이트를 공격해 C4를 설치합니다.',
		'BACK TO MENU': '메뉴로', 'FIRST-PERSON SPECTATING': '1인칭 관전', 'NEXT ROBOT': '로봇 전환',
		'ALLIES ALIVE': '아군 생존', 'C4 CARRIER': 'C4 소지자', 'HOLD E TO PLANT': 'E를 길게 눌러 설치', 'HOLD USE TO PLANT': '사용 키를 길게 눌러 설치',
		'PLANTING C4': 'C4 설치 중', 'PRESS E TO RECOVER THE C4': 'E로 C4 회수', 'HOLD E — STAY STILL': 'E를 길게 — 정지',
		'TAKE A SITE — PRESS B TO OPEN THE ARMORY': '사이트 공격——B로 무기고',
		'PLANT THE C4 — CLEAR THE SITE': 'C4 설치——사이트 확보',
		'C4 RECOVERED': 'C4 회수', 'HOLD E AT A SITE TO PLANT': '사이트에서 E를 길게 눌러 설치',
		'The sites fell. Operation complete.': '사이트를 확보했습니다. 작전 완료.',
		'The defence held. Regroup and try again.': '수비 성공. 재정비 후 다시 시도하세요.',
		'Terrorists cannot buy a defuse kit.': '테러리스트는 해체 키트를 구매할 수 없습니다.',
		'While dead: switch spectated robot': '사망 시: 관전 로봇 전환',
		'As T: hold at a site to plant the C4': 'T 진영: 사이트에서 길게 눌러 C4 설치',
		'Pick up dropped weapon / hold to defuse (CT) or plant (T)': '무기 줍기 / 길게 눌러 해체(CT) 또는 설치(T)',
		'T ALIVE': 'T 생존', 'ALLY ROTATING': '아군 로테이션', 'PLANT C4': 'C4 설치', 'PICK UP C4': 'C4 줍기', 'SUPPORT C4': 'C4 지원',
		'ALLY ROBOT SKILL': '아군 로봇 능력', 'ENEMY ROBOT SKILL': '적 로봇 능력'
	});


	Object.assign(MESSAGES['zh-CN'], {
		'The real de_dust2, rebuilt for 5v5 bomb defusal. Pick a side: hold A and B as CT, or take a site and plant the C4 as T. First to thirteen wins.': '真实的 de_dust2，为 5v5 拆弹模式重建。选择阵营：作为 CT 守住 A、B 两点，或作为 T 进攻包点并安放 C4。先赢 13 回合者获胜。',
		'Choose CT or T and deploy with four robot teammates. You are the human anchor: the C4 decides the round. First side to thirteen wins.': '选择 CT 或 T，与四名机器人队友一起出击。你是唯一的人类：C4 决定回合胜负。先赢 13 回合者获胜。',
		'Pick CT or T at deployment. CT defends A and B; T attacks with the C4.': '部署时选择 CT 或 T。CT 防守 A、B 两点；T 携带 C4 进攻。',
		'Hold angles, trade with your bots, rotate on the plant. Hold <kbd>E</kbd> to defuse as CT, or to plant as T.': '卡住枪线，与机器人队友互相补枪，炸弹安放后及时转点。作为 CT 按住 <kbd>E</kbd> 拆弹，作为 T 按住 <kbd>E</kbd> 安放。',
		'to defuse as CT, or to plant as T.': '拆弹（CT）或安放（T）。'
	});
	Object.assign(MESSAGES['zh-TW'], {
		'The real de_dust2, rebuilt for 5v5 bomb defusal. Pick a side: hold A and B as CT, or take a site and plant the C4 as T. First to thirteen wins.': '真實的 de_dust2，為 5v5 拆彈模式重建。選擇陣營：作為 CT 守住 A、B 兩點，或作為 T 進攻包點並安放 C4。先贏 13 回合者獲勝。',
		'Choose CT or T and deploy with four robot teammates. You are the human anchor: the C4 decides the round. First side to thirteen wins.': '選擇 CT 或 T，與四名機器人隊友一起出擊。你是唯一的人類：C4 決定回合勝負。先贏 13 回合者獲勝。',
		'Pick CT or T at deployment. CT defends A and B; T attacks with the C4.': '部署時選擇 CT 或 T。CT 防守 A、B 兩點；T 攜帶 C4 進攻。',
		'Hold angles, trade with your bots, rotate on the plant. Hold <kbd>E</kbd> to defuse as CT, or to plant as T.': '卡住槍線，與機器人隊友互相補槍，炸彈安放後及時轉點。作為 CT 按住 <kbd>E</kbd> 拆彈，作為 T 按住 <kbd>E</kbd> 安放。',
		'to defuse as CT, or to plant as T.': '拆彈（CT）或安放（T）。'
	});
	Object.assign(MESSAGES['ja'], {
		'The real de_dust2, rebuilt for 5v5 bomb defusal. Pick a side: hold A and B as CT, or take a site and plant the C4 as T. First to thirteen wins.': '本物の de_dust2 を 5v5 ボム解除用に再構築。陣営を選択：CT は A / B を守り、T はサイトを攻めて C4 を設置します。13 ラウンド先取で勝利。',
		'Choose CT or T and deploy with four robot teammates. You are the human anchor: the C4 decides the round. First side to thirteen wins.': 'CT か T を選び、ロボット4体と出撃。人間はあなただけ。C4 がラウンドを決めます。13 ラウンド先取で勝利。',
		'Pick CT or T at deployment. CT defends A and B; T attacks with the C4.': '展開時に CT か T を選択。CT は A / B を防衛し、T は C4 で攻撃します。',
		'Hold angles, trade with your bots, rotate on the plant. Hold <kbd>E</kbd> to defuse as CT, or to plant as T.': '角を固め、ロボットとトレードし、設置後にローテート。CT は <kbd>E</kbd> 長押しで解除、T は <kbd>E</kbd> 長押しで設置。',
		'to defuse as CT, or to plant as T.': '解除（CT）または設置（T）。'
	});
	Object.assign(MESSAGES['ko'], {
		'The real de_dust2, rebuilt for 5v5 bomb defusal. Pick a side: hold A and B as CT, or take a site and plant the C4 as T. First to thirteen wins.': '실제 de_dust2를 5v5 폭탄 해체용으로 재구성. 진영 선택: CT는 A / B를 지키고, T는 사이트를 공격해 C4를 설치합니다. 13라운드 선취 승리.',
		'Choose CT or T and deploy with four robot teammates. You are the human anchor: the C4 decides the round. First side to thirteen wins.': 'CT 또는 T를 선택해 로봇 4명과 출격하세요. 인간은 당신뿐입니다. C4가 라운드를 결정합니다. 13라운드 선취 승리.',
		'Pick CT or T at deployment. CT defends A and B; T attacks with the C4.': '전개 시 CT 또는 T를 선택. CT는 A / B를 수비하고 T는 C4로 공격합니다.',
		'Hold angles, trade with your bots, rotate on the plant. Hold <kbd>E</kbd> to defuse as CT, or to plant as T.': '각을 잡고 로봇과 교전하며 설치 후 로테이션. CT는 <kbd>E</kbd>를 길게 눌러 해체, T는 <kbd>E</kbd>를 길게 눌러 설치.',
		'to defuse as CT, or to plant as T.': '해체(CT) 또는 설치(T).'
	});

	/* ---- CS2 de_dust2 refactor: 6-tier human-like Bot AI, Dust 2 callouts, roles & spectator telemetry ---- */
	Object.assign(MESSAGES['zh-CN'], {
		/* Menu / Setup / Controls updates */
		'CS2 DE_DUST2': 'CS2 炙热沙城 II',
		'DE_DUST2': '炙热沙城 II',
		'Authentic multi-level CS2 de_dust2 rebuilt for 5v5 bomb defusal, powered by a 6-tier human-like Bot AI — from Silver to Pro — with counter-strafing, pre-aiming, utility lineups and team strats.': '真实多层级 CS2 炙热沙城 II 5v5 爆破地图重建，搭载 6 阶拟人 Bot AI（从银牌到职业顶尖），具备急停、爆头线预瞄、道具投掷点位与团队战术执行。',
		'Bots follow the same CS2 weapon physics as humans across six skill tiers (Silver to Pro): higher tiers pre-aim head height, counter-strafe before shooting, throw Dust 2 utility lineups, trade kills and coordinate executes or retakes. Use Xbox to self-boost onto Catwalk, hold Pit or A Ramp elevation, and aim for the head (4× damage). Practice Range offers a free armory and targets.': '六阶机器人（银牌至职业顶尖）与人类共用相同的 CS2 枪械弹道与移动惩罚：高段位会保持爆头线预瞄、开枪前急停、投掷沙二道具、补枪并协同进攻/回防。可利用 Xbox 自行跳上小道，借助 A 坑或 A 斜坡高低差架枪，瞄准头部（4 倍伤害）。练习靶场提供免费军械库与靶板。',
		'Ally robot skill': '队友机器人段位',
		'Enemy robot skill': '敌人机器人段位',
		'TIER · ROLE · $ · K / D / HS': '段位 · 定位 · 经济 · 击杀 / 死亡 / 爆头',
		'SPECTATOR': '观战模式',
		'FREE CAMERA': '自由视角',
		'WATCH 5 CT ROBOTS vs 5 T ROBOTS': '观战 5 名 CT 机器人 vs 5 名 T 机器人',
		'Free-fly camera. Enter any robot\'s first-person view with E or a click, cycle robots with LMB, and keep moving freely after a side is wiped.': '自由飞行镜头。按 E 或点击进入任意机器人第一人称视角，左键切换机器人，一方团灭后仍可自由移动。',
		'Dust 2, 5v5 bomb defusal. Pick CT to hold the sites and defuse, T to take a site and plant the C4, or Spectate to watch five CT robots against five T robots with a free-fly camera.': 'Dust 2，5v5 爆破拆弹模式。选择 CT 守点拆弹，选择 T 进攻安放 C4，或选择观战以自由视角观看 5 CT 机器人对战 5 T 机器人。',
		'DEPLOY ▸': '部署 ▸',
		'WATCH ▸': '观战 ▸',
		'WASD FLY · SPACE UP · CTRL DOWN · SHIFT FAST · E ENTER ROBOT · TAB SCORE': 'WASD 飞行 · 空格上升 · Ctrl 下降 · Shift 加速 · E 进入机器人 · Tab 记分板',
		'SPECTATING — FREE CAMERA': '观战中 — 自由视角',
		'Spectator: enter a robot\'s view / return to free camera': '观战：进入机器人视角 / 返回自由镜头',
		'Spectator: select a robot, or cycle while watching one': '观战：选中机器人，或观战时切换下一个',
		'Spectator: leave robot view for the free-fly camera': '观战：退出机器人视角回到自由飞行',
		'Spectator: fly / rise / descend (Shift to boost)': '观战：飞行 / 上升 / 下降（Shift 加速）',
		'Cycle grenades (HE / flash / smoke / fire / decoy)': '切换投掷物（高爆 / 闪光 / 烟雾 / 燃烧 / 诱饵）',
		'Zeus x27 (one-shot)': '电击枪 Zeus x27（一击必杀）',
		'Quick-throw the selected grenade': '快速投掷当前选中的投掷物',
		'UTILITY': '道具',

		/* 6 Bot AI Skill Tiers */
		'SILVER': '银牌',
		'GOLD NOVA': '黄金新星',
		'MASTER GUARDIAN': '大师守护',
		'LEGENDARY EAGLE': '传奇之鹰',
		'GLOBAL ELITE': '全球精英',
		'PRO': '职业顶尖',
		'Silver — Slow reactions (~550ms), low crosshair placement, moving sprays, minimal utility.': '银牌 — 反应较慢（约 550ms）、准星偏低、跑打泼水、几乎不用道具。',
		'Gold Nova — Basic angle holding, short bursts, simple buys and occasional flashes.': '黄金新星 — 基础架点、偶尔点射/下蹲、简单起枪与零星闪光。',
		'Master Guardian — Head-level pre-aim, intermittent counter-strafing, standard Dust 2 defaults.': '大师守护 — 爆头线预瞄、间歇急停、标准沙二默认控图与补枪。',
		'Legendary Eagle — Disciplined counter-strafing, jiggle peeks, smokes/mollies and coordinated trades.': '传奇之鹰 — 规范急停、晃身搜信息、关键烟火道具与协同补枪。',
		'Global Elite — Crisp ~200ms reactions, tight angle clearing, anti-flash turns and fake defuses.': '全球精英 — 约 200ms 敏锐反应、细致清点、背闪转身与假拆博弈。',
		'Pro — Elite ~150ms human reactions, surgical pre-aim, Dust 2 executes, pop-flashes and clutch IQ.': '职业顶尖 — 约 150ms 顶尖人类反应、手术刀式预瞄、沙二套路配合、瞬爆闪与残局意识。',
		'Slow reactions (~550ms), low crosshair placement, moving sprays, minimal utility.': '反应较慢（约 550ms）、准星偏低、跑打泼水、几乎不用道具。',
		'Basic angle holding, short bursts, simple buys & occasional flashes.': '基础架点、短点射、简单起枪与偶尔投闪。',
		'Head-level pre-aim, intermittent counter-strafing, standard Dust 2 defaults & trades.': '爆头线预瞄、间歇急停、标准沙二默认控图与补枪。',
		'Disciplined counter-strafing, jiggle peeks, smokes/mollies & coordinated trades.': '规范急停、晃身探点、关键烟火道具与协同补枪。',
		'Crisp ~200ms reactions, tight angle clearing, anti-flash turns & fake defuses.': '约 200ms 敏锐反应、精细清点、背闪转身与假拆博弈。',
		'Elite ~150ms human reactions, surgical pre-aim, Dust 2 executes, pop-flashes & clutch IQ.': '约 150ms 顶尖人类反应、精准预瞄、沙二爆弹执行、瞬爆闪与残局意识。',
		'480–650ms reaction · lazy crosshair · moves while shooting · minimal utility': '480–650ms 反应 · 准星偏低 · 移动开枪 · 极少使用道具',
		'340–470ms reaction · basic angle holds · occasional crouch bursts · simple buys': '340–470ms 反应 · 基础架点 · 偶尔下蹲点射 · 简单起枪',
		'255–345ms reaction · head-level pre-aim · intermittent counter-strafe · basic execs': '255–345ms 反应 · 爆头线预瞄 · 间歇急停 · 基础战术执行',
		'210–275ms reaction · crisp counter-strafing · shoulder peeks · purposeful Dust 2 utility': '210–275ms 反应 · 利落急停 · 晃身探信息 · 精准沙二道具',
		'175–230ms reaction · tight pre-aim & spray control · anti-flash turns · coordinated retakes': '175–230ms 反应 · 严密预瞄压枪 · 背闪转身 · 协同回防',
		'135–180ms elite human reaction · surgical pre-aim & counter-strafing · full Dust 2 stratbook & clutch IQ': '135–180ms 顶尖人类反应 · 手术刀预瞄与急停 · 完整沙二战术库与残局意识',

		/* Exact bot-ai.js canonical roles, strats, buyTypes & actions */
		'REFRAG': '补枪手', 'A ANCHOR': 'A 点主防', 'A SHORT': 'A 小防守', 'A SUPPORT': 'A 点辅助',
		'MID ROTATOR': '中路协防', 'MID AWPER': '中路狙击', 'B ANCHOR': 'B 点主防', 'B SUPPORT': 'B 点辅助', 'B ROTATOR': 'B 点协防',
		'DEFAULT MID': '默认控中', 'A LONG EXEC': 'A 大爆弹执行', 'FAST B RUSH': '极速快攻 B',
		'2-1-2 STANDARD': '2-1-2 标准防守', '3A LONG CONTROL': '3A 控 A 大', 'MID AGGRO': '中路前压', 'B HEAVY': '重防 B 点',
		'PISTOL': '手枪局',
		'BUYING': '购买装备', 'ADVANCING': '推进中', 'SLICING CORNER': '切片清角',
		'HOLDING AWP ANGLE': '大狙架枪', 'HOLDING AUDIO ANGLE': '听声预瞄架点', 'HOLDING AMBUSH': '伏击埋伏',
		'SPOTTING ENEMY': '发现目标', 'TAPPING': '精准单点', 'BURSTING': '短连发点射',
		'STRAFE-BURSTING': '左右急停连射', 'SPRAYING': '压枪扫射', 'CROUCH-SPRAYING': '下蹲压枪扫射',
		'AWP QUICK-PEEK': '瞬狙闪身', 'AWP REPOSITION': '大狙拉扯换位', 'TRIGGER DISCIPLINE': '静待扳机纪律',
		'FLASHED': '被闪光致盲', 'RELOADING': '换弹中', 'SWITCHING TO PISTOL': '切出手枪',
		'MOVING TO PLANT': '前往安放 C4', 'TAKING POST-PLANT': '占据守包位', 'PLAYING BOMB TIME': '拖延 C4 时间',
		'DENYING DEFUSE': '阻止拆弹', 'STAGING RETAKE': '集结准备回防', 'COVERING DEFUSE': '掩护队友拆弹',
		'SAVING WEAPON': '保枪撤离', 'POP-FLASHING': '投掷瞬爆闪', 'THROWING MOLOTOV': '投掷燃烧瓶',
		'THROWING POST-PLANT MOLLY': '投掷守包火',

		/* Canonical CS2 Dust 2 Callouts */
		'T SPAWN': 'T 出生点', 'T RAMP': 'T 斜坡', 'SUICIDE': '自杀道',
		'OUTSIDE LONG': 'A 门外', 'LONG DOORS': 'A 大门', 'BLUE': '蓝箱',
		'LONG CORNER': 'A 大拐角', 'PIT': 'A 坑', 'LONG A': 'A 大道',
		'A CAR': 'A 大汽车', 'A CROSS': 'A 大过点', 'A RAMP': 'A 斜坡',
		'A SITE': 'A 包点', 'GOOSE': '鹅位', 'BARRELS': '油桶',
		'NINJA': '忍者位', 'ELEVATOR': '电梯位', 'CT SPAWN': 'CT 出生点',
		'CT MID': '警中', 'TOP MID': '中路上段', 'PALM': '棕榈树',
		'MID': '中路', 'XBOX': 'X 箱', 'MID DOORS': '中门',
		'CATWALK': 'A 小斜道', 'SHORT': 'A 小道', 'SHORT STAIRS': 'A 小楼梯',
		'OUTSIDE TUNNELS': 'B 洞外', 'UPPER TUNNELS': 'B 上洞', 'TUNNEL STAIRS': 'B 洞楼梯',
		'LOWER TUNNELS': '暗道', 'B TUNNELS': 'B 洞', 'B SITE': 'B 包点',
		'B PLAT': 'B 平台', 'BACK PLAT': 'B 后平台', 'B CAR': 'B 汽车',
		'B CLOSET': 'B 狗洞', 'B FENCE': 'B 栅栏', 'B DOORS': 'B 门',
		'B WINDOW': 'B 窗', 'B DEFAULT': 'B 默认包点',
		'A DEFAULT': 'A 默认包点', 'SITE A': 'A 点', 'SITE B': 'B 点',
		'B DOG': 'B 狗洞', 'SHORT BOOST': 'A 小双架', 'CT BOOST': '警家双架',
		'B BOOST': 'B 点双架', 'LOWER MID': '中路下段', 'TRUCK': '卡车', 'TAXI': '出租车',

		/* Tactical Roles */
		'ENTRY': '突破手', 'LURKER': '自由人', 'AWPER': '狙击手',
		'ANCHOR': '主防锚点', 'SUPPORT': '辅助道具', 'IGL': '指挥',
		'CARRIER': '雷包手', 'RIFLER': '步枪手', 'ROTATOR': '协防游走', 'CLUTCHER': '残局大师',

		/* Tactical Actions / States / Strats / Economy */
		'COUNTER-STRAFING': '急停对枪', 'SLICING ANGLE': '切片清角', 'HOLDING ANGLE': '架枪防守',
		'HOLDING CROSSFIRE': '交叉火力架点', 'JIGGLE PEEKING': '晃身探信息', 'WIDE SWINGING': '大拉出枪',
		'TIGHT PEEKING': '小身位试探', 'EXECUTING A SPLIT': '执行 A 夹攻', 'EXECUTING A LONG': '执行 A 大推进',
		'EXECUTING B SPLIT': '执行 B 夹攻', 'RUSHING B': '快攻 B 点', 'RETAKING A': '回防 A 点',
		'RETAKING B': '回防 B 点', 'FAKE DEFUSING': '假拆骗人', 'STICKING DEFUSE': '强拆 C4',
		'DEFUSING C4': '正在拆弹', 'POST-PLANT HOLD': '守包架点', 'ROTATING': '转点支援',
		'FLANKING': '绕后偷袭', 'LURKING': '潜伏断后', 'THROWING SMOKE': '投掷烟雾弹',
		'THROWING FLASH': '投掷闪光弹', 'THROWING MOLLY': '投掷燃烧弹', 'THROWING HE': '投掷手雷',
		'THROWING XBOX SMOKE': '投掷 X 箱烟', 'THROWING CT CROSS SMOKE': '投掷警家过点烟',
		'ANTI-FLASH TURN': '背闪躲避', 'REFRAGGING': '补枪反杀', 'TRADING': '协同补枪',
		'CLUTCHING': '残局处理', 'SAVING': '保枪撤退', 'RELOADING IN COVER': '掩体后换弹',
		'RECOVERING C4': '拾取掉落 C4', 'CLEARING SITE': '清点搜查', 'FALLING BACK': '战术撤退',
		'PUSHING': '前压推进', 'SHIFT-WALKING': '静步摸点', 'HOLDING SITE': '坚守包点',
		'TAKING MID CONTROL': '争夺中路控制', 'ENGAGING': '交火中', 'REPOSITIONING': '拉扯换位',
		'A LONG TAKE': 'A 大强攻', 'A SPLIT': 'A 点夹攻', 'B SPLIT': 'B 点夹攻',
		'B RUSH': 'B 点快攻', 'FAST B': '极速打 B', 'MID TO B': '中路转 B',
		'DEFAULT MID CONTROL': '默认控中', 'FAKE A -> B': '假打 A 转 B', 'FAKE B -> A': '假打 B 转 A',
		'DEFAULT': '默认控图', '2A-1MID-2B': '2A-1中-2B', '3A-1MID-1B': '3A-1中-1B',
		'LONG AGGRESSION': 'A 大前压', 'MID INFO': '中路搜集信息', 'RETAKE A': '回防 A 点', 'RETAKE B': '回防 B 点',
		'ECO': 'ECO 局', 'FORCE BUY': '强起局', 'HALF BUY': '半起局', 'FULL BUY': '全起局', 'SAVE': '保枪',
		'SMOKE': '烟雾', 'FLASH': '闪光', 'HE': '高爆', 'MOLLY': '燃烧', 'DECOY': '诱饵',

		/* Dynamic compound patterns */
		'Slicing {loc}': '切片清理 {loc}',
		'Holding {loc}': '架守 {loc}',
		'Pushing {loc}': '推进 {loc}',
		'Rotating to {loc}': '转点至 {loc}',
		'Retaking {loc}': '回防 {loc}',
		'Clearing {loc}': '清理 {loc}',
		'Flanking {loc}': '绕后 {loc}',
		'Lurking {loc}': '潜伏 {loc}',
		'Executing {strat}': '执行 {strat}',
		'Throwing {util}': '投掷 {util}'
	});

	Object.assign(MESSAGES['zh-TW'], {
		'CS2 DE_DUST2': 'CS2 炙熱沙城 II',
		'DE_DUST2': '炙熱沙城 II',
		'Authentic multi-level CS2 de_dust2 rebuilt for 5v5 bomb defusal, powered by a 6-tier human-like Bot AI — from Silver to Pro — with counter-strafing, pre-aiming, utility lineups and team strats.': '真實多層級 CS2 炙熱沙城 II 5v5 爆破地圖重建，搭載 6 階擬人 Bot AI（從銀牌到職業頂尖），具備急停、爆頭線預瞄、道具投擲點位與團隊戰術執行。',
		'Bots follow the same CS2 weapon physics as humans across six skill tiers (Silver to Pro): higher tiers pre-aim head height, counter-strafe before shooting, throw Dust 2 utility lineups, trade kills and coordinate executes or retakes. Use Xbox to self-boost onto Catwalk, hold Pit or A Ramp elevation, and aim for the head (4× damage). Practice Range offers a free armory and targets.': '六階機器人（銀牌至職業頂尖）與人類共用相同的 CS2 槍械彈道與移動懲罰：高段位會保持爆頭線預瞄、開槍前急停、投擲沙二道具、補槍並協同進攻/回防。可利用 Xbox 自行跳上小道，借助 A 坑或 A 斜坡高低差架槍，瞄準頭部（4 倍傷害）。練習靶場提供免費軍械庫與靶板。',
		'Ally robot skill': '隊友機器人段位',
		'Enemy robot skill': '敵人機器人段位',
		'TIER · ROLE · $ · K / D / HS': '段位 · 定位 · 經濟 · 擊殺 / 死亡 / 爆頭',
		'SPECTATOR': '觀戰模式',
		'FREE CAMERA': '自由視角',
		'WATCH 5 CT ROBOTS vs 5 T ROBOTS': '觀戰 5 名 CT 機器人 vs 5 名 T 機器人',
		'Free-fly camera. Enter any robot\'s first-person view with E or a click, cycle robots with LMB, and keep moving freely after a side is wiped.': '自由飛行鏡頭。按 E 或點擊進入任意機器人第一人稱視角，左鍵切換機器人，一方團滅後仍可自由移動。',
		'Dust 2, 5v5 bomb defusal. Pick CT to hold the sites and defuse, T to take a site and plant the C4, or Spectate to watch five CT robots against five T robots with a free-fly camera.': 'Dust 2，5v5 爆破拆彈模式。選擇 CT 守點拆彈，選擇 T 進攻安放 C4，或選擇觀戰以自由視角觀看 5 CT 機器人對戰 5 T 機器人。',
		'DEPLOY ▸': '部署 ▸',
		'WATCH ▸': '觀戰 ▸',
		'WASD FLY · SPACE UP · CTRL DOWN · SHIFT FAST · E ENTER ROBOT · TAB SCORE': 'WASD 飛行 · 空白鍵上升 · Ctrl 下降 · Shift 加速 · E 進入機器人 · Tab 記分板',
		'SPECTATING — FREE CAMERA': '觀戰中 — 自由視角',
		'Spectator: enter a robot\'s view / return to free camera': '觀戰：進入機器人視角 / 返回自由鏡頭',
		'Spectator: select a robot, or cycle while watching one': '觀戰：選中機器人，或觀戰時切換下一個',
		'Spectator: leave robot view for the free-fly camera': '觀戰：退出機器人視角回到自由飛行',
		'Spectator: fly / rise / descend (Shift to boost)': '觀戰：飛行 / 上升 / 下降（Shift 加速）',
		'Cycle grenades (HE / flash / smoke / fire / decoy)': '切換投擲物（高爆 / 閃光 / 煙霧 / 燃燒 / 誘餌）',
		'Zeus x27 (one-shot)': '電擊槍 Zeus x27（一擊必殺）',
		'Quick-throw the selected grenade': '快速投擲當前選中的投擲物',
		'UTILITY': '道具',

		'SILVER': '銀牌',
		'GOLD NOVA': '黃金新星',
		'MASTER GUARDIAN': '大師守護',
		'LEGENDARY EAGLE': '傳奇之鷹',
		'GLOBAL ELITE': '全球菁英',
		'PRO': '職業頂尖',
		'Silver — Slow reactions (~550ms), low crosshair placement, moving sprays, minimal utility.': '銀牌 — 反應較慢（約 550ms）、準星偏低、跑打掃射、幾乎不用道具。',
		'Gold Nova — Basic angle holding, short bursts, simple buys and occasional flashes.': '黃金新星 — 基礎架點、偶爾點射/下蹲、簡單起槍與零星閃光。',
		'Master Guardian — Head-level pre-aim, intermittent counter-strafing, standard Dust 2 defaults.': '大師守護 — 爆頭線預瞄、間歇急停、標準沙二預設控圖與補槍。',
		'Legendary Eagle — Disciplined counter-strafing, jiggle peeks, smokes/mollies and coordinated trades.': '傳奇之鷹 — 規範急停、晃身探資訊、關鍵煙火道具與協同補槍。',
		'Global Elite — Crisp ~200ms reactions, tight angle clearing, anti-flash turns and fake defuses.': '全球菁英 — 約 200ms 敏銳反應、細緻清點、背閃轉身與假拆博弈。',
		'Pro — Elite ~150ms human reactions, surgical pre-aim, Dust 2 executes, pop-flashes and clutch IQ.': '職業頂尖 — 約 150ms 頂尖人類反應、手術刀式預瞄、沙二套路配合、瞬爆閃與殘局意識。',
		'Slow reactions (~550ms), low crosshair placement, moving sprays, minimal utility.': '反應較慢（約 550ms）、準星偏低、跑打掃射、幾乎不用道具。',
		'Basic angle holding, short bursts, simple buys & occasional flashes.': '基礎架點、短點射、簡單起槍與偶爾投閃。',
		'Head-level pre-aim, intermittent counter-strafing, standard Dust 2 defaults & trades.': '爆頭線預瞄、間歇急停、標準沙二預設控圖與補槍。',
		'Disciplined counter-strafing, jiggle peeks, smokes/mollies & coordinated trades.': '規範急停、晃身探點、關鍵煙火道具與協同補槍。',
		'Crisp ~200ms reactions, tight angle clearing, anti-flash turns & fake defuses.': '約 200ms 敏銳反應、精細清點、背閃轉身與假拆博弈。',
		'Elite ~150ms human reactions, surgical pre-aim, Dust 2 executes, pop-flashes & clutch IQ.': '約 150ms 頂尖人類反應、精準預瞄、沙二爆彈執行、瞬爆閃與殘局意識。',
		'480–650ms reaction · lazy crosshair · moves while shooting · minimal utility': '480–650ms 反應 · 準星偏低 · 移動開槍 · 極少使用道具',
		'340–470ms reaction · basic angle holds · occasional crouch bursts · simple buys': '340–470ms 反應 · 基礎架點 · 偶爾下蹲點射 · 簡單起槍',
		'255–345ms reaction · head-level pre-aim · intermittent counter-strafe · basic execs': '255–345ms 反應 · 爆頭線預瞄 · 間歇急停 · 基礎戰術執行',
		'210–275ms reaction · crisp counter-strafing · shoulder peeks · purposeful Dust 2 utility': '210–275ms 反應 · 俐落急停 · 晃身探資訊 · 精準沙二道具',
		'175–230ms reaction · tight pre-aim & spray control · anti-flash turns · coordinated retakes': '175–230ms 反應 · 嚴密預瞄壓槍 · 背閃轉身 · 協同回防',
		'135–180ms elite human reaction · surgical pre-aim & counter-strafing · full Dust 2 stratbook & clutch IQ': '135–180ms 頂尖人類反應 · 手術刀預瞄與急停 · 完整沙二戰術庫與殘局意識',

		'REFRAG': '補槍手', 'A ANCHOR': 'A 點主防', 'A SHORT': 'A 小防守', 'A SUPPORT': 'A 點輔助',
		'MID ROTATOR': '中路協防', 'MID AWPER': '中路狙擊', 'B ANCHOR': 'B 點主防', 'B SUPPORT': 'B 點輔助', 'B ROTATOR': 'B 點協防',
		'DEFAULT MID': '預設控中', 'A LONG EXEC': 'A 大爆彈執行', 'FAST B RUSH': '極速快攻 B',
		'2-1-2 STANDARD': '2-1-2 標準防守', '3A LONG CONTROL': '3A 控 A 大', 'MID AGGRO': '中路前壓', 'B HEAVY': '重防 B 點',
		'PISTOL': '手槍局',
		'BUYING': '購買裝備', 'ADVANCING': '推進中', 'SLICING CORNER': '切片清角',
		'HOLDING AWP ANGLE': '大狙架槍', 'HOLDING AUDIO ANGLE': '聽聲預瞄架點', 'HOLDING AMBUSH': '伏擊埋伏',
		'SPOTTING ENEMY': '發現目標', 'TAPPING': '精準單點', 'BURSTING': '短連發點射',
		'STRAFE-BURSTING': '左右急停連射', 'SPRAYING': '壓槍掃射', 'CROUCH-SPRAYING': '下蹲壓槍掃射',
		'AWP QUICK-PEEK': '瞬狙閃身', 'AWP REPOSITION': '大狙拉扯換位', 'TRIGGER DISCIPLINE': '靜待扳機紀律',
		'FLASHED': '被閃光致盲', 'RELOADING': '換彈中', 'SWITCHING TO PISTOL': '切出手槍',
		'MOVING TO PLANT': '前往安放 C4', 'TAKING POST-PLANT': '佔據守包位', 'PLAYING BOMB TIME': '拖延 C4 時間',
		'DENYING DEFUSE': '阻止拆彈', 'STAGING RETAKE': '集結準備回防', 'COVERING DEFUSE': '掩護隊友拆彈',
		'SAVING WEAPON': '保槍撤離', 'POP-FLASHING': '投擲瞬爆閃', 'THROWING MOLOTOV': '投擲燃燒瓶',
		'THROWING POST-PLANT MOLLY': '投擲守包火',

		'T SPAWN': 'T 出生點', 'T RAMP': 'T 斜坡', 'SUICIDE': '自殺道',
		'OUTSIDE LONG': 'A 門外', 'LONG DOORS': 'A 大門', 'BLUE': '藍箱',
		'LONG CORNER': 'A 大拐角', 'PIT': 'A 坑', 'LONG A': 'A 大道',
		'A CAR': 'A 大汽車', 'A CROSS': 'A 大過點', 'A RAMP': 'A 斜坡',
		'A SITE': 'A 包點', 'GOOSE': '鵝位', 'BARRELS': '油桶',
		'NINJA': '忍者位', 'ELEVATOR': '電梯位', 'CT SPAWN': 'CT 出生點',
		'CT MID': '警中', 'TOP MID': '中路上段', 'PALM': '棕櫚樹',
		'MID': '中路', 'XBOX': 'X 箱', 'MID DOORS': '中門',
		'CATWALK': 'A 小斜道', 'SHORT': 'A 小道', 'SHORT STAIRS': 'A 小樓梯',
		'OUTSIDE TUNNELS': 'B 洞外', 'UPPER TUNNELS': 'B 上洞', 'TUNNEL STAIRS': 'B 洞樓梯',
		'LOWER TUNNELS': '暗道', 'B TUNNELS': 'B 洞', 'B SITE': 'B 包點',
		'B PLAT': 'B 平台', 'BACK PLAT': 'B 後平台', 'B CAR': 'B 汽車',
		'B CLOSET': 'B 狗洞', 'B FENCE': 'B 柵欄', 'B DOORS': 'B 門',
		'B WINDOW': 'B 窗', 'B DEFAULT': 'B 預設包點',
		'A DEFAULT': 'A 預設包點', 'SITE A': 'A 點', 'SITE B': 'B 點',
		'B DOG': 'B 狗洞', 'SHORT BOOST': 'A 小雙架', 'CT BOOST': '警家雙架',
		'B BOOST': 'B 點雙架', 'LOWER MID': '中路下段', 'TRUCK': '卡車', 'TAXI': '計程車',

		'ENTRY': '突破手', 'LURKER': '自由人', 'AWPER': '狙擊手',
		'ANCHOR': '主防錨點', 'SUPPORT': '輔助道具', 'IGL': '指揮',
		'CARRIER': '雷包手', 'RIFLER': '步槍手', 'ROTATOR': '協防遊走', 'CLUTCHER': '殘局大師',

		'COUNTER-STRAFING': '急停對槍', 'SLICING ANGLE': '切片清角', 'HOLDING ANGLE': '架槍防守',
		'HOLDING CROSSFIRE': '交叉火力架點', 'JIGGLE PEEKING': '晃身探資訊', 'WIDE SWINGING': '大拉出槍',
		'TIGHT PEEKING': '小身位試探', 'EXECUTING A SPLIT': '執行 A 夾攻', 'EXECUTING A LONG': '執行 A 大推進',
		'EXECUTING B SPLIT': '執行 B 夾攻', 'RUSHING B': '快攻 B 點', 'RETAKING A': '回防 A 點',
		'RETAKING B': '回防 B 點', 'FAKE DEFUSING': '假拆騙人', 'STICKING DEFUSE': '強拆 C4',
		'DEFUSING C4': '正在拆彈', 'POST-PLANT HOLD': '守包架點', 'ROTATING': '轉點支援',
		'FLANKING': '繞後偷襲', 'LURKING': '潛伏斷後', 'THROWING SMOKE': '投擲煙霧彈',
		'THROWING FLASH': '投擲閃光彈', 'THROWING MOLLY': '投擲燃燒彈', 'THROWING HE': '投擲手雷',
		'THROWING XBOX SMOKE': '投擲 X 箱煙', 'THROWING CT CROSS SMOKE': '投擲警家過點煙',
		'ANTI-FLASH TURN': '背閃躲避', 'REFRAGGING': '補槍反殺', 'TRADING': '協同補槍',
		'CLUTCHING': '殘局處理', 'SAVING': '保槍撤退', 'RELOADING IN COVER': '掩體後換彈',
		'RECOVERING C4': '拾取掉落 C4', 'CLEARING SITE': '清點搜查', 'FALLING BACK': '戰術撤退',
		'PUSHING': '前壓推進', 'SHIFT-WALKING': '靜步摸點', 'HOLDING SITE': '堅守包點',
		'TAKING MID CONTROL': '爭奪中路控制', 'ENGAGING': '交火中', 'REPOSITIONING': '拉扯換位',
		'A LONG TAKE': 'A 大強攻', 'A SPLIT': 'A 點夾攻', 'B SPLIT': 'B 點夾攻',
		'B RUSH': 'B 點快攻', 'FAST B': '極速打 B', 'MID TO B': '中路轉 B',
		'DEFAULT MID CONTROL': '預設控中', 'FAKE A -> B': '假打 A 轉 B', 'FAKE B -> A': '假打 B 轉 A',
		'DEFAULT': '預設控圖', '2A-1MID-2B': '2A-1中-2B', '3A-1MID-1B': '3A-1中-1B',
		'LONG AGGRESSION': 'A 大前壓', 'MID INFO': '中路蒐集資訊', 'RETAKE A': '回防 A 點', 'RETAKE B': '回防 B 點',
		'ECO': 'ECO 局', 'FORCE BUY': '強起局', 'HALF BUY': '半起局', 'FULL BUY': '全起局', 'SAVE': '保槍',
		'SMOKE': '煙霧', 'FLASH': '閃光', 'HE': '高爆', 'MOLLY': '燃燒', 'DECOY': '誘餌',

		'Slicing {loc}': '切片清理 {loc}',
		'Holding {loc}': '架守 {loc}',
		'Pushing {loc}': '推進 {loc}',
		'Rotating to {loc}': '轉點至 {loc}',
		'Retaking {loc}': '回防 {loc}',
		'Clearing {loc}': '清理 {loc}',
		'Flanking {loc}': '繞後 {loc}',
		'Lurking {loc}': '潛伏 {loc}',
		'Executing {strat}': '執行 {strat}',
		'Throwing {util}': '投擲 {util}'
	});

	Object.assign(MESSAGES['ja'], {
		'CS2 DE_DUST2': 'CS2 DE_DUST2',
		'DE_DUST2': 'DE_DUST2',
		'Authentic multi-level CS2 de_dust2 rebuilt for 5v5 bomb defusal, powered by a 6-tier human-like Bot AI — from Silver to Pro — with counter-strafing, pre-aiming, utility lineups and team strats.': '高低差まで忠実に再現した CS2 de_dust2 での 5v5 爆弾解除。シルバーからプロ級まで 6 段階の人間らしい Bot AI が、ストッピング・プリエイム・定点ユーティリティ・チーム戦術で戦う。',
		'Bots follow the same CS2 weapon physics as humans across six skill tiers (Silver to Pro): higher tiers pre-aim head height, counter-strafe before shooting, throw Dust 2 utility lineups, trade kills and coordinate executes or retakes. Use Xbox to self-boost onto Catwalk, hold Pit or A Ramp elevation, and aim for the head (4× damage). Practice Range offers a free armory and targets.': '6 段階（シルバー〜プロ）のボットも人間と同じ CS2 の武器物理を使用。高ランクはヘッドラインのプリエイム、ストッピング、Dust 2 の定点投げ物、カバーキル、連携エグゼキュート／リテイクを行う。Xbox からキャットへ自力ジャンプでき、ピットや A ランプの高低差を活用可能。ヘッドショットは 4 倍ダメージ。',
		'Ally robot skill': '味方ロボットランク',
		'Enemy robot skill': '敵ロボットランク',
		'TIER · ROLE · $ · K / D / HS': 'ランク · ロール · 所持金 · K / D / HS',
		'SPECTATOR': '観戦モード',
		'FREE CAMERA': 'フリーカメラ',
		'WATCH 5 CT ROBOTS vs 5 T ROBOTS': 'CT ロボット 5 体 vs T ロボット 5 体を観戦',
		'Free-fly camera. Enter any robot\'s first-person view with E or a click, cycle robots with LMB, and keep moving freely after a side is wiped.': 'フリーフライカメラ。E またはクリックで任意のロボットの一人称視点に入り、左クリックで切替。全滅後も自由に移動可能。',
		'Dust 2, 5v5 bomb defusal. Pick CT to hold the sites and defuse, T to take a site and plant the C4, or Spectate to watch five CT robots against five T robots with a free-fly camera.': 'Dust 2、5v5 爆弾解除。CT でサイトを防衛・解除、T でサイト制圧・C4 設置、または観戦で CT5 対 T5 のロボット戦をフリーカメラで見守れます。',
		'DEPLOY ▸': '出撃 ▸',
		'WATCH ▸': '観戦 ▸',
		'WASD FLY · SPACE UP · CTRL DOWN · SHIFT FAST · E ENTER ROBOT · TAB SCORE': 'WASD 移動 · SPACE 上昇 · CTRL 下降 · SHIFT 加速 · E ロボット視点 · TAB スコア',
		'SPECTATING — FREE CAMERA': '観戦中 — フリーカメラ',
		'Spectator: enter a robot\'s view / return to free camera': '観戦：ロボット視点へ切替 / フリーカメラに戻る',
		'Spectator: select a robot, or cycle while watching one': '観戦：ロボット選択 / 観戦中に次のロボットへ',
		'Spectator: leave robot view for the free-fly camera': '観戦：ロボット視点を離れてフリーフライへ',
		'Spectator: fly / rise / descend (Shift to boost)': '観戦：飛行 / 上昇 / 下降（Shift で加速）',
		'Cycle grenades (HE / flash / smoke / fire / decoy)': 'グレネード切替（HE / フラッシュ / スモーク / 火炎 / デコイ）',
		'Zeus x27 (one-shot)': 'Zeus x27（一撃必殺）',
		'Quick-throw the selected grenade': '選択中のグレネードをクイック投擲',
		'UTILITY': 'ユーティリティ',

		'SILVER': 'シルバー',
		'GOLD NOVA': 'ゴールドノヴァ',
		'MASTER GUARDIAN': 'マスターガーディアン',
		'LEGENDARY EAGLE': 'レジェンダリーイーグル',
		'GLOBAL ELITE': 'グローバルエリート',
		'PRO': 'プロ級',
		'Silver — Slow reactions (~550ms), low crosshair placement, moving sprays, minimal utility.': 'シルバー — 反応遅め（約 550ms）、クロスヘア低め、移動撃ちスプレー、投げ物ほぼなし。',
		'Gold Nova — Basic angle holding, short bursts, simple buys and occasional flashes.': 'ゴールドノヴァ — 基本的な角待ち、バースト撃ち、単純なバイと時折のフラッシュ。',
		'Master Guardian — Head-level pre-aim, intermittent counter-strafing, standard Dust 2 defaults.': 'マスターガーディアン — ヘッドラインのプリエイム、断続的ストッピング、標準的な Dust 2 デフォルト。',
		'Legendary Eagle — Disciplined counter-strafing, jiggle peeks, smokes/mollies and coordinated trades.': 'レジェンダリーイーグル — 正確なストッピング、ジグルピーク、スモーク／モロトフと連携トレード。',
		'Global Elite — Crisp ~200ms reactions, tight angle clearing, anti-flash turns and fake defuses.': 'グローバルエリート — 約 200ms の鋭い反応、丁寧なクリアリング、フラッシュ避けとフェイク解除。',
		'Pro — Elite ~150ms human reactions, surgical pre-aim, Dust 2 executes, pop-flashes and clutch IQ.': 'プロ級 — 約 150ms のトップ人間反応、精密プリエイム、Dust 2 セット戦術、ポップフラッシュとクラッチ判断。',
		'Slow reactions (~550ms), low crosshair placement, moving sprays, minimal utility.': '反応遅め（約 550ms）、クロスヘア低め、移動撃ちスプレー、投げ物ほぼなし。',
		'Basic angle holding, short bursts, simple buys & occasional flashes.': '基本的な角待ち、バースト撃ち、単純なバイと時折のフラッシュ。',
		'Head-level pre-aim, intermittent counter-strafing, standard Dust 2 defaults & trades.': 'ヘッドラインのプリエイム、断続的ストッピング、標準的な Dust 2 デフォルトとトレード。',
		'Disciplined counter-strafing, jiggle peeks, smokes/mollies & coordinated trades.': '正確なストッピング、ジグルピーク、スモーク／モロトフと連携トレード。',
		'Crisp ~200ms reactions, tight angle clearing, anti-flash turns & fake defuses.': '約 200ms の鋭い反応、丁寧なクリアリング、フラッシュ避けとフェイク解除。',
		'Elite ~150ms human reactions, surgical pre-aim, Dust 2 executes, pop-flashes & clutch IQ.': '約 150ms のトップ人間反応、精密プリエイム、Dust 2 セット戦術、ポップフラッシュとクラッチ判断。',
		'480–650ms reaction · lazy crosshair · moves while shooting · minimal utility': '480–650ms 反応 · 低いクロスヘア · 移動撃ち · 投げ物ほぼなし',
		'340–470ms reaction · basic angle holds · occasional crouch bursts · simple buys': '340–470ms 反応 · 基本的な角待ち · 時折しゃがみバースト · 単純バイ',
		'255–345ms reaction · head-level pre-aim · intermittent counter-strafe · basic execs': '255–345ms 反応 · ヘッドライン予照準 · 断続ストッピング · 基本セット',
		'210–275ms reaction · crisp counter-strafing · shoulder peeks · purposeful Dust 2 utility': '210–275ms 反応 · 正確なストッピング · ショルダーピーク · 意図的な Dust 2 投げ物',
		'175–230ms reaction · tight pre-aim & spray control · anti-flash turns · coordinated retakes': '175–230ms 反応 · 精密プリエイム＆リコイル制御 · フラッシュ避け · 連携リテイク',
		'135–180ms elite human reaction · surgical pre-aim & counter-strafing · full Dust 2 stratbook & clutch IQ': '135–180ms トップ人間反応 · 精密プリエイム＆ストッピング · 完全 Dust 2 戦術＆クラッチ判断',

		'REFRAG': 'カバー要員', 'A ANCHOR': 'A アンカー', 'A SHORT': 'A ショート守り', 'A SUPPORT': 'A サポート',
		'MID ROTATOR': 'ミッド遊撃', 'MID AWPER': 'ミッド AWP', 'B ANCHOR': 'B アンカー', 'B SUPPORT': 'B サポート', 'B ROTATOR': 'B 遊撃',
		'DEFAULT MID': 'デフォルト・ミッド', 'A LONG EXEC': 'A ロングセット', 'FAST B RUSH': 'ファスト B ラッシュ',
		'2-1-2 STANDARD': '2-1-2 標準布陣', '3A LONG CONTROL': '3A ロング確保', 'MID AGGRO': 'ミッド前詰め', 'B HEAVY': 'B 厚め布陣',
		'PISTOL': 'ピストル',
		'BUYING': '購入中', 'ADVANCING': '前進中', 'SLICING CORNER': '角クリアリング',
		'HOLDING AWP ANGLE': 'AWP 置きエイム', 'HOLDING AUDIO ANGLE': '音で置きエイム', 'HOLDING AMBUSH': '待ち伏せ中',
		'SPOTTING ENEMY': '敵を視認', 'TAPPING': 'タップ撃ち', 'BURSTING': 'バースト撃ち',
		'STRAFE-BURSTING': '切り返しバースト', 'SPRAYING': 'スプレー中', 'CROUCH-SPRAYING': 'しゃがみスプレー',
		'AWP QUICK-PEEK': 'AWP クイックピーク', 'AWP REPOSITION': 'AWP ポジ変更', 'TRIGGER DISCIPLINE': 'トリガーディシプリン',
		'FLASHED': 'フラッシュ被弾', 'RELOADING': 'リロード中', 'SWITCHING TO PISTOL': 'ピストルへ切替',
		'MOVING TO PLANT': '設置地点へ移動', 'TAKING POST-PLANT': '設置後ポジ確保', 'PLAYING BOMB TIME': '時間稼ぎ中',
		'DENYING DEFUSE': '解除阻止中', 'STAGING RETAKE': 'リテイク集合中', 'COVERING DEFUSE': '解除援護中',
		'SAVING WEAPON': '武器キープ中', 'POP-FLASHING': 'ポップフラッシュ', 'THROWING MOLOTOV': 'モロトフ投擲',
		'THROWING POST-PLANT MOLLY': '遅延モロトフ投擲',

		'T SPAWN': 'T スポーン', 'T RAMP': 'T ランプ', 'SUICIDE': 'スーサイド',
		'OUTSIDE LONG': 'ロング外', 'LONG DOORS': 'ロングドア', 'BLUE': 'ブルー箱',
		'LONG CORNER': 'ロングコーナー', 'PIT': 'ピット', 'LONG A': 'A ロング',
		'A CAR': 'A カー', 'A CROSS': 'A クロス', 'A RAMP': 'A ランプ',
		'A SITE': 'A サイト', 'GOOSE': 'グース', 'BARRELS': 'バレル',
		'NINJA': 'ニンジャ', 'ELEVATOR': 'エレベーター', 'CT SPAWN': 'CT スポーン',
		'CT MID': 'CT ミッド', 'TOP MID': 'トップミッド', 'PALM': 'パーム',
		'MID': 'ミッド', 'XBOX': 'XBOX', 'MID DOORS': 'ミッドドア',
		'CATWALK': 'キャット', 'SHORT': 'A ショート', 'SHORT STAIRS': 'ショート階段',
		'OUTSIDE TUNNELS': 'トンネル外', 'UPPER TUNNELS': 'アッパートンネル', 'TUNNEL STAIRS': 'トンネル階段',
		'LOWER TUNNELS': 'ロワートンネル', 'B TUNNELS': 'B トンネル', 'B SITE': 'B サイト',
		'B PLAT': 'B プラット', 'BACK PLAT': 'バックプラット', 'B CAR': 'B カー',
		'B CLOSET': 'B クローゼット', 'B FENCE': 'B フェンス', 'B DOORS': 'B ドア',
		'B WINDOW': 'B ウィンドウ', 'B DEFAULT': 'B デフォルト',
		'A DEFAULT': 'A デフォルト', 'SITE A': 'A サイト', 'SITE B': 'B サイト',
		'B DOG': 'B ドッグ', 'SHORT BOOST': 'ショートブースト', 'CT BOOST': 'CT ブースト',
		'B BOOST': 'B ブースト', 'LOWER MID': 'ロワーミッド', 'TRUCK': 'トラック', 'TAXI': 'タクシー',

		'ENTRY': 'エントリー', 'LURKER': 'ラーカー', 'AWPER': 'AWPer',
		'ANCHOR': 'アンカー', 'SUPPORT': 'サポート', 'IGL': 'IGL',
		'CARRIER': 'C4 キャリア', 'RIFLER': 'ライフラー', 'ROTATOR': 'ローテーター', 'CLUTCHER': 'クラッチャー',

		'COUNTER-STRAFING': 'ストッピング', 'SLICING ANGLE': 'クリアリング中', 'HOLDING ANGLE': '角待ち中',
		'HOLDING CROSSFIRE': 'クロスファイア待機', 'JIGGLE PEEKING': 'ジグルピーク', 'WIDE SWINGING': 'ワイドピーク',
		'TIGHT PEEKING': 'タイトピーク', 'EXECUTING A SPLIT': 'A スプリット実行', 'EXECUTING A LONG': 'A ロング展開',
		'EXECUTING B SPLIT': 'B スプリット実行', 'RUSHING B': 'B ラッシュ', 'RETAKING A': 'A リテイク中',
		'RETAKING B': 'B リテイク中', 'FAKE DEFUSING': 'フェイク解除', 'STICKING DEFUSE': '解除続行',
		'DEFUSING C4': 'C4 解除中', 'POST-PLANT HOLD': '設置後ロック', 'ROTATING': 'ローテート中',
		'FLANKING': '裏取り中', 'LURKING': 'ラーク中', 'THROWING SMOKE': 'スモーク投擲',
		'THROWING FLASH': 'フラッシュ投擲', 'THROWING MOLLY': 'モロトフ投擲', 'THROWING HE': 'HE 投擲',
		'THROWING XBOX SMOKE': 'XBOX スモーク投擲', 'THROWING CT CROSS SMOKE': 'CT クロススモーク投擲',
		'ANTI-FLASH TURN': 'フラッシュ回避', 'REFRAGGING': 'カバーキル', 'TRADING': 'トレード中',
		'CLUTCHING': 'クラッチ中', 'SAVING': 'キープ撤退', 'RELOADING IN COVER': '遮蔽でリロード',
		'RECOVERING C4': 'C4 回収中', 'CLEARING SITE': 'サイトクリア中', 'FALLING BACK': '後退中',
		'PUSHING': 'プッシュ中', 'SHIFT-WALKING': '静音移動', 'HOLDING SITE': 'サイト防衛',
		'TAKING MID CONTROL': 'ミッド制圧中', 'ENGAGING': '交戦中', 'REPOSITIONING': 'ポジション変更',
		'A LONG TAKE': 'A ロング制圧', 'A SPLIT': 'A スプリット', 'B SPLIT': 'B スプリット',
		'B RUSH': 'B ラッシュ', 'FAST B': 'ファスト B', 'MID TO B': 'ミッドから B',
		'DEFAULT MID CONTROL': 'デフォルト・ミッド制御', 'FAKE A -> B': 'A フェイク → B', 'FAKE B -> A': 'B フェイク → A',
		'DEFAULT': 'デフォルト', '2A-1MID-2B': '2A-1ミッド-2B', '3A-1MID-1B': '3A-1ミッド-1B',
		'LONG AGGRESSION': 'ロング前詰め', 'MID INFO': 'ミッド索敵', 'RETAKE A': 'A リテイク', 'RETAKE B': 'B リテイク',
		'ECO': 'エコ', 'FORCE BUY': 'フォースバイ', 'HALF BUY': 'ハーフバイ', 'FULL BUY': 'フルバイ', 'SAVE': 'セーブ',
		'SMOKE': 'スモーク', 'FLASH': 'フラッシュ', 'HE': 'HE', 'MOLLY': '火炎', 'DECOY': 'デコイ',

		'Slicing {loc}': '{loc} をクリアリング',
		'Holding {loc}': '{loc} をロック中',
		'Pushing {loc}': '{loc} をプッシュ',
		'Rotating to {loc}': '{loc} へローテート',
		'Retaking {loc}': '{loc} をリテイク',
		'Clearing {loc}': '{loc} を制圧中',
		'Flanking {loc}': '{loc} へ裏取り',
		'Lurking {loc}': '{loc} でラーク',
		'Executing {strat}': '{strat} 実行中',
		'Throwing {util}': '{util} を投擲'
	});

	Object.assign(MESSAGES['ko'], {
		'CS2 DE_DUST2': 'CS2 DE_DUST2',
		'DE_DUST2': 'DE_DUST2',
		'Authentic multi-level CS2 de_dust2 rebuilt for 5v5 bomb defusal, powered by a 6-tier human-like Bot AI — from Silver to Pro — with counter-strafing, pre-aiming, utility lineups and team strats.': '고저차까지 충실히 재현한 CS2 de_dust2 5v5 폭탄 해체. 실버부터 프로급까지 6단계 인간형 봇 AI가 브레이킹, 프리에임, 정점 유틸리티와 팀 전술로 맞섭니다.',
		'Bots follow the same CS2 weapon physics as humans across six skill tiers (Silver to Pro): higher tiers pre-aim head height, counter-strafe before shooting, throw Dust 2 utility lineups, trade kills and coordinate executes or retakes. Use Xbox to self-boost onto Catwalk, hold Pit or A Ramp elevation, and aim for the head (4× damage). Practice Range offers a free armory and targets.': '6단계(실버~프로) 봇 모두 인간과 동일한 CS2 무기 물리를 따릅니다. 상위 티어는 헤드라인 프리에임, 브레이킹, Dust 2 정점 투척물, 트레이드 킬, 조직적 진입/리테이크를 수행합니다. Xbox에서 캣워크로 셀프 점프가 가능하며 피트·A 램프 고저차를 활용하세요. 헤드샷은 4배 피해입니다.',
		'Ally robot skill': '아군 로봇 티어',
		'Enemy robot skill': '적군 로봇 티어',
		'TIER · ROLE · $ · K / D / HS': '티어 · 역할 · 자금 · K / D / HS',
		'SPECTATOR': '관전 모드',
		'FREE CAMERA': '자유 카메라',
		'WATCH 5 CT ROBOTS vs 5 T ROBOTS': 'CT 로봇 5명 vs T 로봇 5명 관전',
		'Free-fly camera. Enter any robot\'s first-person view with E or a click, cycle robots with LMB, and keep moving freely after a side is wiped.': '자유 비행 카메라. E 또는 클릭으로 로봇 1인칭 시점에 진입하고 좌클릭으로 전환하며, 한쪽이 전멸한 뒤에도 자유롭게 이동합니다.',
		'Dust 2, 5v5 bomb defusal. Pick CT to hold the sites and defuse, T to take a site and plant the C4, or Spectate to watch five CT robots against five T robots with a free-fly camera.': 'Dust 2, 5v5 폭탄 해체. CT로 사이트를 사수·해체하거나 T로 사이트를 점령·C4를 설치하고, 관전으로 5 CT 대 5 T 로봇 대결을 자유 카메라로 지켜보세요.',
		'DEPLOY ▸': '배치 ▸',
		'WATCH ▸': '관전 ▸',
		'WASD FLY · SPACE UP · CTRL DOWN · SHIFT FAST · E ENTER ROBOT · TAB SCORE': 'WASD 비행 · SPACE 상승 · CTRL 하강 · SHIFT 가속 · E 로봇 시점 · TAB 스코어',
		'SPECTATING — FREE CAMERA': '관전 중 — 자유 카메라',
		'Spectator: enter a robot\'s view / return to free camera': '관전: 로봇 시점 진입 / 자유 카메라 복귀',
		'Spectator: select a robot, or cycle while watching one': '관전: 로봇 선택 또는 관전 중 다음 로봇 전환',
		'Spectator: leave robot view for the free-fly camera': '관전: 로봇 시점에서 자유 비행으로 복귀',
		'Spectator: fly / rise / descend (Shift to boost)': '관전: 비행 / 상승 / 하강 (Shift 가속)',
		'Cycle grenades (HE / flash / smoke / fire / decoy)': '투척물 전환 (HE / 섬광 / 연막 / 화염 / 미끼)',
		'Zeus x27 (one-shot)': 'Zeus x27 (일격 필살)',
		'Quick-throw the selected grenade': '선택한 투척물 즉시 투척',
		'UTILITY': '유틸리티',

		'SILVER': '실버',
		'GOLD NOVA': '골드 노바',
		'MASTER GUARDIAN': '마스터 가디언',
		'LEGENDARY EAGLE': '레전더리 이글',
		'GLOBAL ELITE': '글로벌 엘리트',
		'PRO': '프로급',
		'Silver — Slow reactions (~550ms), low crosshair placement, moving sprays, minimal utility.': '실버 — 느린 반응(~550ms), 낮은 조준선, 무빙 스프레이, 최소한의 유틸리티.',
		'Gold Nova — Basic angle holding, short bursts, simple buys and occasional flashes.': '골드 노바 — 기본 각 잡기, 짧은 점사, 단순 구매 및 간헐적 섬광탄.',
		'Master Guardian — Head-level pre-aim, intermittent counter-strafing, standard Dust 2 defaults.': '마스터 가디언 — 헤드라인 프리에임, 간헐적 브레이킹, 표준 Dust 2 기본 전개.',
		'Legendary Eagle — Disciplined counter-strafing, jiggle peeks, smokes/mollies and coordinated trades.': '레전더리 이글 — 정확한 브레이킹, 지글 피킹, 연막/화염병과 조직적 트레이드.',
		'Global Elite — Crisp ~200ms reactions, tight angle clearing, anti-flash turns and fake defuses.': '글로벌 엘리트 — ~200ms 민첩한 반응, 촘촘한 클리어링, 안티플래시 회전과 페이크 해체.',
		'Pro — Elite ~150ms human reactions, surgical pre-aim, Dust 2 executes, pop-flashes and clutch IQ.': '프로급 — ~150ms 최정상 인간 반응, 정밀 프리에임, Dust 2 세트 전술, 팝플래시와 클러치 판단.',
		'Slow reactions (~550ms), low crosshair placement, moving sprays, minimal utility.': '느린 반응(~550ms), 낮은 조준선, 무빙 스프레이, 최소한의 유틸리티.',
		'Basic angle holding, short bursts, simple buys & occasional flashes.': '기본 각 잡기, 짧은 점사, 단순 구매 및 간헐적 섬광탄.',
		'Head-level pre-aim, intermittent counter-strafing, standard Dust 2 defaults & trades.': '헤드라인 프리에임, 간헐적 브레이킹, 표준 Dust 2 기본 전개 및 트레이드.',
		'Disciplined counter-strafing, jiggle peeks, smokes/mollies & coordinated trades.': '정확한 브레이킹, 지글 피킹, 연막/화염병과 조직적 트레이드.',
		'Crisp ~200ms reactions, tight angle clearing, anti-flash turns & fake defuses.': '~200ms 민첩한 반응, 촘촘한 클리어링, 안티플래시 회전과 페이크 해체.',
		'Elite ~150ms human reactions, surgical pre-aim, Dust 2 executes, pop-flashes & clutch IQ.': '~150ms 최정상 인간 반응, 정밀 프리에임, Dust 2 세트 전술, 팝플래시와 클러치 판단.',
		'480–650ms reaction · lazy crosshair · moves while shooting · minimal utility': '480–650ms 반응 · 낮은 조준선 · 무빙 사격 · 최소 유틸리티',
		'340–470ms reaction · basic angle holds · occasional crouch bursts · simple buys': '340–470ms 반응 · 기본 각 잡기 · 간헐적 앉아 점사 · 단순 구매',
		'255–345ms reaction · head-level pre-aim · intermittent counter-strafe · basic execs': '255–345ms 반응 · 헤드라인 프리에임 · 간헐적 브레이킹 · 기본 전개',
		'210–275ms reaction · crisp counter-strafing · shoulder peeks · purposeful Dust 2 utility': '210–275ms 반응 · 정확한 브레이킹 · 숄더 피킹 · 목적성 Dust 2 투척물',
		'175–230ms reaction · tight pre-aim & spray control · anti-flash turns · coordinated retakes': '175–230ms 반응 · 촘촘한 프리에임·반동 제어 · 안티플래시 · 조직적 리테이크',
		'135–180ms elite human reaction · surgical pre-aim & counter-strafing · full Dust 2 stratbook & clutch IQ': '135–180ms 최정상 인간 반응 · 정밀 프리에임·브레이킹 · 풀 Dust 2 전술·클러치 판단',

		'REFRAG': '리프래거', 'A ANCHOR': 'A 앵커', 'A SHORT': 'A 숏 수비', 'A SUPPORT': 'A 서포트',
		'MID ROTATOR': '미드 로테이터', 'MID AWPER': '미드 AWP', 'B ANCHOR': 'B 앵커', 'B SUPPORT': 'B 서포트', 'B ROTATOR': 'B 로테이터',
		'DEFAULT MID': '기본 미드 장악', 'A LONG EXEC': 'A 롱 세트 전개', 'FAST B RUSH': '패스트 B 러시',
		'2-1-2 STANDARD': '2-1-2 표준 수비', '3A LONG CONTROL': '3A 롱 장악', 'MID AGGRO': '미드 압박', 'B HEAVY': 'B 집중 수비',
		'PISTOL': '권총 라운드',
		'BUYING': '장비 구매 중', 'ADVANCING': '전진 중', 'SLICING CORNER': '코너 클리어링',
		'HOLDING AWP ANGLE': 'AWP 각 사수', 'HOLDING AUDIO ANGLE': '사운드 각 사수', 'HOLDING AMBUSH': '매복 대기',
		'SPOTTING ENEMY': '적 포착', 'TAPPING': '단발 사격', 'BURSTING': '점사 사격',
		'STRAFE-BURSTING': '무빙 브레이킹 점사', 'SPRAYING': '연사 제어', 'CROUCH-SPRAYING': '앉아 연사',
		'AWP QUICK-PEEK': 'AWP 퀵 피킹', 'AWP REPOSITION': 'AWP 위치 변경', 'TRIGGER DISCIPLINE': '트리거 디시플린',
		'FLASHED': '섬광 실명', 'RELOADING': '재장전 중', 'SWITCHING TO PISTOL': '권총 전환',
		'MOVING TO PLANT': '설치 지점 이동', 'TAKING POST-PLANT': '설치 후 자리 잡기', 'PLAYING BOMB TIME': '폭탄 시간 끌기',
		'DENYING DEFUSE': '해체 저지 중', 'STAGING RETAKE': '리테이크 집결', 'COVERING DEFUSE': '해체 엄호 중',
		'SAVING WEAPON': '무기 세이브', 'POP-FLASHING': '팝플래시 투척', 'THROWING MOLOTOV': '화염병 투척',
		'THROWING POST-PLANT MOLLY': '지연 화염병 투척',

		'T SPAWN': 'T 스폰', 'T RAMP': 'T 램프', 'SUICIDE': '수어사이드',
		'OUTSIDE LONG': '롱 외곽', 'LONG DOORS': '롱 도어', 'BLUE': '블루 박스',
		'LONG CORNER': '롱 코너', 'PIT': '피트', 'LONG A': 'A 롱',
		'A CAR': 'A 카', 'A CROSS': 'A 크로스', 'A RAMP': 'A 램프',
		'A SITE': 'A 사이트', 'GOOSE': '구스', 'BARRELS': '배럴',
		'NINJA': '닌자', 'ELEVATOR': '엘리베이터', 'CT SPAWN': 'CT 스폰',
		'CT MID': 'CT 미드', 'TOP MID': '탑 미드', 'PALM': '팜',
		'MID': '미드', 'XBOX': 'XBOX', 'MID DOORS': '미드 도어',
		'CATWALK': '캣워크', 'SHORT': 'A 숏', 'SHORT STAIRS': '숏 계단',
		'OUTSIDE TUNNELS': '터널 외곽', 'UPPER TUNNELS': '어퍼 터널', 'TUNNEL STAIRS': '터널 계단',
		'LOWER TUNNELS': '로워 터널', 'B TUNNELS': 'B 터널', 'B SITE': 'B 사이트',
		'B PLAT': 'B 플랫', 'BACK PLAT': '백 플랫', 'B CAR': 'B 카',
		'B CLOSET': 'B 클로젯', 'B FENCE': 'B 펜스', 'B DOORS': 'B 도어',
		'B WINDOW': 'B 윈도우', 'B DEFAULT': 'B 디폴트',
		'A DEFAULT': 'A 디폴트', 'SITE A': 'A 사이트', 'SITE B': 'B 사이트',
		'B DOG': 'B 도그', 'SHORT BOOST': '숏 부스트', 'CT BOOST': 'CT 부스트',
		'B BOOST': 'B 부스트', 'LOWER MID': '로워 미드', 'TRUCK': '트럭', 'TAXI': '택시',

		'ENTRY': '엔트리', 'LURKER': '러커', 'AWPER': 'AWPer',
		'ANCHOR': '앵커', 'SUPPORT': '서포트', 'IGL': 'IGL',
		'CARRIER': 'C4 캐리어', 'RIFLER': '라이플러', 'ROTATOR': '로테이터', 'CLUTCHER': '클러처',

		'COUNTER-STRAFING': '브레이킹', 'SLICING ANGLE': '각 클리어링', 'HOLDING ANGLE': '각 사수 중',
		'HOLDING CROSSFIRE': '크로스파이어 대기', 'JIGGLE PEEKING': '지글 피킹', 'WIDE SWINGING': '와이드 스윙',
		'TIGHT PEEKING': '타이트 피킹', 'EXECUTING A SPLIT': 'A 스플릿 실행', 'EXECUTING A LONG': 'A 롱 전개',
		'EXECUTING B SPLIT': 'B 스플릿 실행', 'RUSHING B': 'B 러시', 'RETAKING A': 'A 리테이크',
		'RETAKING B': 'B 리테이크', 'FAKE DEFUSING': '페이크 해체', 'STICKING DEFUSE': '강행 해체',
		'DEFUSING C4': 'C4 해체 중', 'POST-PLANT HOLD': '설치 후 수비', 'ROTATING': '로테이션',
		'FLANKING': '측면 우회', 'LURKING': '러킹 중', 'THROWING SMOKE': '연막 투척',
		'THROWING FLASH': '섬광 투척', 'THROWING MOLLY': '화염 투척', 'THROWING HE': '수류탄 투척',
		'THROWING XBOX SMOKE': 'XBOX 연막 투척', 'THROWING CT CROSS SMOKE': 'CT 크로스 연막 투척',
		'ANTI-FLASH TURN': '섬광 회피', 'REFRAGGING': '리프래그', 'TRADING': '트레이드 중',
		'CLUTCHING': '클러치 중', 'SAVING': '세이브', 'RELOADING IN COVER': '엄폐 재장전',
		'RECOVERING C4': 'C4 회수 중', 'CLEARING SITE': '사이트 정리', 'FALLING BACK': '후퇴 중',
		'PUSHING': '전진 중', 'SHIFT-WALKING': '정숙 이동', 'HOLDING SITE': '사이트 수비',
		'TAKING MID CONTROL': '미드 장악 중', 'ENGAGING': '교전 중', 'REPOSITIONING': '재배치 중',
		'A LONG TAKE': 'A 롱 장악', 'A SPLIT': 'A 스플릿', 'B SPLIT': 'B 스플릿',
		'B RUSH': 'B 러시', 'FAST B': '패스트 B', 'MID TO B': '미드 투 B',
		'DEFAULT MID CONTROL': '기본 미드 장악', 'FAKE A -> B': 'A 페이크 → B', 'FAKE B -> A': 'B 페이크 → A',
		'DEFAULT': '기본 전개', '2A-1MID-2B': '2A-1미드-2B', '3A-1MID-1B': '3A-1미드-1B',
		'LONG AGGRESSION': '롱 전진 압박', 'MID INFO': '미드 정찰', 'RETAKE A': 'A 리테이크', 'RETAKE B': 'B 리테이크',
		'ECO': '에코', 'FORCE BUY': '포스 바이', 'HALF BUY': '하프 바이', 'FULL BUY': '풀 바이', 'SAVE': '세이브',
		'SMOKE': '연막', 'FLASH': '섬광', 'HE': '수류탄', 'MOLLY': '화염', 'DECOY': '미끼',

		'Slicing {loc}': '{loc} 클리어링',
		'Holding {loc}': '{loc} 사수 중',
		'Pushing {loc}': '{loc} 진입 중',
		'Rotating to {loc}': '{loc} 로테이션',
		'Retaking {loc}': '{loc} 리테이크',
		'Clearing {loc}': '{loc} 정리 중',
		'Flanking {loc}': '{loc} 우회 중',
		'Lurking {loc}': '{loc} 러킹 중',
		'Executing {strat}': '{strat} 실행 중',
		'Throwing {util}': '{util} 투척'
	});

	var SOURCE = {};
	var REVERSE = {};
	LOCALES.forEach(function (loc) {
		REVERSE[loc] = {};
		var dict = MESSAGES[loc] || {};
		Object.keys(dict).forEach(function (key) {
			SOURCE[key] = true;
			var value = dict[key];
			if (value && !REVERSE[loc][value]) REVERSE[loc][value] = key;
		});
	});
	/* the same English source strings are keys in every dictionary */
	Object.keys(MESSAGES['zh-CN']).forEach(function (key) { SOURCE[key] = true; });

	var textSources = new WeakMap();
	var attrSources = new WeakMap();

	function normalizeLocale(tag) {
		var v = String(tag == null ? '' : tag).trim().replace(/_/g, '-').toLowerCase();
		if (v.indexOf('zh-hant') === 0 || v.indexOf('zh-tw') === 0 || v.indexOf('zh-hk') === 0) return 'zh-TW';
		if (v.indexOf('zh') === 0) return 'zh-CN';
		if (v.indexOf('ja') === 0) return 'ja';
		if (v.indexOf('ko') === 0) return 'ko';
		if (v.indexOf('en') === 0) return 'en';
		return 'en';
	}

	function currentLocale() {
		var raw = null;
		if (global.i18n && typeof global.i18n.getLocale === 'function') {
			try { raw = global.i18n.getLocale(); } catch (e) { raw = null; }
		}
		if (!raw) raw = global.localRangeLocale || docLang();
		return normalizeLocale(raw);
	}

	function docLang() {
		return global.document && global.document.documentElement ? global.document.documentElement.lang : 'en';
	}

	function dictionary() {
		return MESSAGES[currentLocale()] || {};
	}

	function interpolate(value, params) {
		if (!params) return value;
		return String(value).replace(/\{(\w+)\}/g, function (whole, name) {
			return params[name] == null ? whole : String(params[name]);
		});
	}

	function lookup(template, params) {
		var dict = dictionary();
		var value = dict[template];
		if (value == null) value = template;
		return interpolate(value, params);
	}

	function translate(value, params) {
		var source = String(value == null ? '' : value);
		var dict = dictionary();
		if (dict[source] != null) return interpolate(dict[source], params);
		var upper = source.toUpperCase();
		if (upper !== source && dict[upper] != null) return interpolate(dict[upper], params);
		var m;
		if ((m = source.match(/^ROUND (\d+)$/))) return lookup('ROUND {n}', { n: m[1] });
		if ((m = source.match(/^NEXT ROUND IN (\d+)$/))) return lookup('NEXT ROUND IN {n}', { n: m[1] });
		if ((m = source.match(/^BUY\s+\[\s*(\d+)\s*\]$/))) return lookup('BUY [{n}]', { n: m[1] });
		if ((m = source.match(/^(\d+) FPS · (\d+) BOTS$/))) return source;
		if ((m = source.match(/^(.+) acquired\.$/))) return lookup('{name} acquired.', { name: m[1] });
		if ((m = source.match(/^(.+) loaded\.$/))) return lookup('{name} loaded.', { name: m[1] });
		if ((m = source.match(/^Picked up (.+) ammo\.$/))) return lookup('Picked up {name} ammo.', { name: m[1] });
		if ((m = source.match(/^Picked up (.+)\.$/))) return lookup('Picked up {name}.', { name: m[1] });
		if ((m = source.match(/^Eliminated by (.+) \((.+)\)\.$/))) return lookup('Eliminated by {name} ({weapon}).', { name: m[1], weapon: m[2] });
		if ((m = source.match(/^Headshot by (.+) \((.+)\)\.$/))) return lookup('Headshot by {name} ({weapon}).', { name: m[1], weapon: m[2] });
		if ((m = source.match(/^(Slicing|Holding|Pushing|Retaking|Clearing|Flanking|Lurking)\s+(.+)$/i))) {
			var verb = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
			return lookup(verb + ' {loc}', { loc: translate(m[2]) });
		}
		if ((m = source.match(/^Rotating to\s+(.+)$/i))) return lookup('Rotating to {loc}', { loc: translate(m[1]) });
		if ((m = source.match(/^Executing\s+(.+)$/i))) return lookup('Executing {strat}', { strat: translate(m[1]) });
		if ((m = source.match(/^Throwing\s+(.+)$/i))) return lookup('Throwing {util}', { util: translate(m[1]) });
		if ((m = source.match(/^(.+?)\s+—\s+(.+)$/))) {
			var leftT = translate(m[1]);
			var rightT = translate(m[2]);
			if (leftT !== m[1] || rightT !== m[2]) return leftT + ' — ' + rightT;
		}
		return source;
	}

	function sourceFor(text) {
		if (SOURCE[text]) return text;
		var rev = REVERSE[currentLocale()] || {};
		if (rev[text]) return rev[text];
		for (var i = 0; i < LOCALES.length; i++) {
			if (REVERSE[LOCALES[i]] && REVERSE[LOCALES[i]][text]) return REVERSE[LOCALES[i]][text];
		}
		return null;
	}

	function apply(root) {
		if (!root || !root.nodeType) return;
		var walker = global.document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
			acceptNode: function (node) {
				if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
				var p = node.parentNode;
				if (!p) return NodeFilter.FILTER_REJECT;
				var tag = p.nodeName;
				if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return NodeFilter.FILTER_REJECT;
				if (p.closest && p.closest('[data-csr-i18n-skip]')) return NodeFilter.FILTER_REJECT;
				return NodeFilter.FILTER_ACCEPT;
			}
		});
		var node;
		while ((node = walker.nextNode())) {
			var raw = node.nodeValue;
			var core = raw.replace(/\s+/g, ' ').trim();
			var source = textSources.get(node);
			if (!source) {
				source = sourceFor(core);
				if (!source) {
					var probe = translate(core);
					if (probe === core) continue;
					source = core;
				}
				textSources.set(node, source);
			}
			var lead = (raw.match(/^\s*/) || [''])[0];
			var trail = (raw.match(/\s*$/) || [''])[0];
			var nextValue = lead + translate(source) + trail;
			if (node.nodeValue !== nextValue) node.nodeValue = nextValue;
		}
		var attrs = ['aria-label', 'placeholder', 'title', 'alt'];
		var els = root.querySelectorAll ? root.querySelectorAll('[aria-label],[placeholder],[title],[alt]') : [];
		for (var i = 0; i < els.length; i++) {
			var el = els[i];
			var stored = attrSources.get(el);
			if (!stored) { stored = {}; attrSources.set(el, stored); }
			for (var a = 0; a < attrs.length; a++) {
				var attr = attrs[a];
				if (!el.hasAttribute(attr)) continue;
				var original = stored[attr];
				if (!original) {
					original = el.getAttribute(attr);
					var attrSource = sourceFor(original);
					if (!attrSource) {
						var p = translate(original);
						if (p === original) continue;
						attrSource = original;
					}
					stored[attr] = attrSource;
				}
				var out = translate(stored[attr]);
				if (el.getAttribute(attr) !== out) el.setAttribute(attr, out);
			}
		}
	}

	function remember(node, source) {
		if (node && source != null && node.nodeType === 3) textSources.set(node, String(source));
	}

	function setLocale(loc) {
		global.localRangeLocale = normalizeLocale(loc);
		return global.localRangeLocale;
	}

	global.CSRangeI18n = {
		locales: LOCALES,
		getLocale: currentLocale,
		setLocale: setLocale,
		t: translate,
		apply: apply,
		remember: remember,
		translate: translate
	};
})(window);
