# MC TTS

**纯 JavaScript 写的离线语音合成引擎。没有一条录音采样，声音是现场算出来的。**

22050 Hz / 16 bit 单声道，全端 552 KB，零运行时依赖，断网可用。33 种语言（含普通话、粤语和方言纠音）。

它是 [MC工具箱](https://github.com/fsssea/mc-toolbox) 的朗读模块，现在单独开源出来，可以直接抽走用在自己的项目里。

---

## 特性

| | |
|---|---|
| **零采样** | 仓库里没有一个音频文件，音节、音色、语气全是数学 |
| **零依赖** | 原生 ES5，不依赖框架、Web Audio 也不强制，`<audio>` 能播就行 |
| **离线** | 不联网、不上传文本、不调用系统语音，断网照读 |
| **小** | 6 个文件共 552 KB（其中两份是语言表），gzip 后约 190 KB |
| **快** | 生成速度约 130–230 倍实时（Chromium 桌面端实测，49 字 → 13.6 s 音频用 87 ms） |
| **可换嗓** | 音色是一个种子数，`seed → 基频 / 声道长度 / 气声 / 抖动 / 语速`，同一 ID 永远是同一副嗓子 |
| **可调** | 语速 0.7–2.2 倍自由调；共振峰、带宽、噪声全部是常量，能改 |

## 快速开始

**在线试听**：https://mctoolbox.pages.dev/tts/demo/

或者直接打开 [demo/index.html](demo/index.html)，不需要起服务器、不需要装东西。

在自己的页面里用：

```html
<script src="src/tts-core.js"></script>
<script src="src/tts-langs-a.js"></script>
<script src="src/tts-langs-b.js"></script>
<script src="src/tts-dialects.js"></script>
<script src="src/tts-data.js"></script>
<script src="src/tts.js"></script>

<script>
  MCTTS.ensureVoice();            // 首次调用会生成一个音色 ID，存在 localStorage
  MCTTS.speak('你好，这是一段现场合成的声音。', 'zh_CN');
</script>
```

只想要音频数据、自己控制播放：

```js
var r = MCTTS.synthesize('要读的文字', 'zh_CN');
// r.samples  Float32Array，取值 -1..1
// r.sr       22050
// r.seconds  时长（秒）
// r.chars / r.phonemes / r.syllables  统计
// r.ms       合成耗时

var blob = MCTTS.wavBlob(r.samples, r.sr);   // 拿到 WAV Blob
```

> 加载顺序不能变：`tts-core` 提供合成内核，`tts-langs-*` 提供文本转音素，`tts-data` 提供音素表，`tts.js` 是最外层门面。

## API

| 方法 | 说明 |
|---|---|
| `ensureVoice()` | 取当前音色，没有就生成一个 |
| `setVoice(idOrSeed)` | 换成指定音色；传数字当种子，传 `MK-XXXX-XXXXXX` 当 ID |
| `voiceInfo()` | 返回 `{id, seed, f0, vt, rate}` |
| `speak(text, code)` | 合成并播放，会复用缓存 |
| `stop()` | 停止播放 |
| `synthesize(text, code)` | 只合成不播放，返回 `{samples, sr, seconds, chars, phonemes, syllables, ms}` |
| `wavBlob(samples, sr)` | 打包成 WAV Blob |
| `setSpeed(x)` / `speed()` | 语速，数值越大越慢，范围 0.7–2.2，默认 1.28，存 localStorage |
| `onState = fn(state)` | 播放状态回调：`play` / `end` / `stop` / `progress` |
| `languages` | 支持的语言代码数组 |

## 支持的语言

普通话、粤语、英语（美/英）、日语、韩语、法语、德语、西班牙语（西/墨）、葡萄牙语（巴/葡）、俄语、意大利语、波兰语、土耳其语、荷兰语、瑞典语、丹麦语、挪威语、芬兰语、捷克语、匈牙利语、罗马尼亚语、保加利亚语、希腊语、乌克兰语、印尼语、越南语、泰语、阿拉伯语、希伯来语、印地语，共 33 种；汉语另有方言纠音层（川渝、东北、河南、山东、粤语等，默认关闭）。

## 工作原理

六步一条链，从文本到 WAV：

**文本 → 音素 → 韵律 → 声门激励 → 三路并联共振峰 → 后处理 → 编码**

核心是**声源-滤波器模型**：先用 Rosenberg 声门波造一个"声带振动"，再用三个二阶谐振器把它的频谱塑造成元音的形状。

关键三点，决定了它能不能"像人"：

1. **激励用声门波的导数，不是波形本身。** 声带闭合那一下流量骤降，才带得动 2 kHz 以上的谐波；直接拿平滑波形当激励，后面怎么加滤波器都只有嗡嗡声。
2. **三路谐振器并联，不是串联。** 并联时每个峰的增益能单独加权，串联会被前一级吃掉。
3. **能量压在 1–3 kHz。** 人耳辨字靠这一段，权重目前是 `0.50 / 30 / 38`（F1/F2/F3）。

完整推导、公式和参数含义见：

- [docs/PRINCIPLES.md](docs/PRINCIPLES.md) —— 原理与数学
- [docs/PARAMS.md](docs/PARAMS.md) —— 全部常量、默认值、调大调小会怎样
- [CHANGELOG.md](CHANGELOG.md) —— 噪声是怎么一步步修掉的（很有参考价值）

![合成管线](docs/pipeline.png)

## 已知局限

不藏着，这些是目前真做不到的：

- **没有协同发音。** 每个音节独立渲染再拼接，上一个音的舌位不会影响下一个，所以连读是断的，长句听起来像"一个字一个字蹦"。
- **噪声模型粗糙。** 真人齿音是湍流，这里只有带通白噪，所以 s / sh / x 听起来仍有电子感。
- **没有韵律预测。** 重音、语气、停顿位置按标点和固定时长分配，不理解句子意思。
- **不是真人音质。** 目标一直是"听得清、听得懂、能听懂是什么语言"，不是"听不出是合成的"。

## 目录

```
src/tts-core.js        合成内核：激励、共振峰、后处理、WAV 编码
src/tts.js             门面：音色、韵律、切句、播放、缓存
src/tts-data.js        音素表（33 种语言的共振峰与时长）
src/tts-langs-a.js     文本 → 音素，前半
src/tts-langs-b.js     文本 → 音素，后半
src/tts-dialects.js    方言纠音词表
demo/index.html        独立可跑的示例页
docs/                  原理、参数、管线图
```

## 许可

MIT，见 [LICENSE](LICENSE)。