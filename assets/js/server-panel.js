/* ===================================================================
 * server-panel.js —— 服务器档案 / 权限 / 世界设置（1.3.0-beta16）
 * server-panel.js -- server profiles, permissions and world settings (1.3.0-beta16)
 * -------------------------------------------------------------------
 * 干什么：
 *   在内测版里加一个「服务器」入口。建一份服务器档案（名称、端口、模式、
 *   难度、种子……），给玩家分档位（4/3/2/1 级 OP、普通、访客）和白名单，
 *   再把世界设置（昼夜、天气、PVP、不掉落、坐标、生物、命令方块、火焰）
 *   一路带进去，最后一键导出 zip，解压丢进服务端目录就能开服。
 * What it does:
 *   Adds a "Servers" screen to the beta. You create a server profile (name,
 *   port, mode, difficulty, seed...), give players a tier (OP levels 4-1,
 *   member, visitor) and whitelist state, carry the world settings (daylight,
 *   weather, PVP, keep-inventory, coordinates, mobs, command blocks, fire),
 *   and export one zip that unpacks straight into the server folder.
 *
 * 三个必须说清的点（也是实现上的硬约束）：
 * Three things worth stating up front (and the constraints behind them):
 *   1. 服务端只认 operator / member / visitor 三档，没有「几级 OP」这个字段。
 *      所以 permissions.json 按官方写法导出，「OP 等级」另存一份
 *      mct-op-levels.json 跟着走，导入时再还原，等级不会丢。
 *      1. The dedicated server only knows operator / member / visitor; there is
 *         no "OP level" field. permissions.json is exported the official way and
 *         the levels ride along in mct-op-levels.json, so a re-import restores them.
 *   2. permissions.json 只吃 XUID。只填了玩家名的，导出时进白名单，
 *      OP 那条先放一边并在说明里列出来，等玩家第一次进服拿到 XUID 再补。
 *      2. permissions.json only accepts XUIDs. Players with a name only go into
 *         the allowlist; their OP line is listed in the readme until the XUID
 *         is known.
 *   3. 游戏内改世界设置靠一个随包导出的行为包（/scriptevent mct:settings），
 *      关掉开关就不打包，其它文件照常。
 *      3. In-game world settings come from a behaviour pack exported alongside
 *         (/scriptevent mct:settings). Turn the switch off and it is simply not
 *         packed; everything else stays the same.
 *
 * 对外接口：
 * Public API:
 *   window.MCTServer.open() / close() / list() / create(patch) / exportZip(id)
 * =================================================================== */
(function () {
  'use strict';
  if (window.MCTServer && window.MCTServer.__inited) return;

  var VERSION = '1.0.0';
  var KEY = 'mct.srv.v1';
  var PACK_ICON = 'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAMAAAD04JH5AAAAwFBMVEXh8bHG3pCk2USW0TzEvWeLxzaBwjBwsSrHk1u7gUiobz2bYzZchTBHYB99Tik9SjRiOh84O0EjQF0iPlwhPlsgPFsfOlkeOlkdOVccOFYbNlQbNFIbM08ZM1BQLhhDJxUrIyMZMU0YMEoYK0YXLkoWLEcWKEIUKEMUJT4TJD0TIjsSITkSHjQSGCITGCESGCESGCATERQQIz0QIDgQHzcQHjcPHTQOHDMOGjALGjENFywMFisLFioJFikIEyQFChaeZc2VAAAYU0lEQVR42oVbB0IjSRJsjbyhJUDeI29gZpFDDvj/ry4jMqu6pWFvC9Eys0dERrrqrFPw53a98fK6eGnXn5+fnp657KneqFVrtVpdHm61Wq2mPNp4khftVtsesuTf2u1OR171eqPpbH188wCxFdy+/S3/xXpUfXLruVolD7wUbHKp1p6rdVCp1hoCiyX4TXkNzJYCy2+TL2x1Op3ey+z1Hv6OgPzz26z5FFsC96wvVAX7tG4E6gaN1VAirZaxMEE8gV6v02qNFm93IgQ3+G9jgTDIWx7PVMPeVqu16jO80WjUm341FLyp9hs8fjv4EQK9bqfd6q7ebhhEBN7e/rzWn35eanyVDOADwYdH6kJAVoPQzaZzQCuuvfdABwTAYfIKrJ8UGP+ITUEElW54qkIIgRcWDUHmb6MZEVAnNFsRMJ9E/x4l6PVeOu3FP38rILq0fsIHWu3ZfCCXKqICv7Sfq9nQKNSEMCEs/jvuyhjovQi+rNY4ckPg8Zv/Yj8Wc0EDsoo3NQuAuqALfMNHXhtEvO5egXaPDADexaUdMQgi/Oq98VYGBFZ51KokIQy0EtD6RgOYTeeBeO5JyNF2RKARIIfRy6jnGQQe//npLvrN+ZaNEB1PsB0CSDlq1Ajf0DRsmwbtWwV6HXWAPLqqATl0HAMl8NZ5ev7B/wJce/YFicFHAiQh6DXVQBzRqjcN9Qbee99FoVjvGMx+ewJvP8U/Q10Er1pBltRn+ht2gwRqPghFipaHd9iKrxx6XQUe6aM76qydCyT/f4w/AsNyi8OaYdcVF/jiCS1CDAHD7/jQ7/V6Dr5n3rcYwIvuK5wAAj8mwLOlP2qOVp6q4av0DfekvUCDsO3yz9KOvu/2XPjR9sloMhmBRHf8RgJvf2Z/g8P9eMDhUeDVtPo1m+YCvjIJWH0Mv3MjvROfDCZcI1mTcXct4IEEY1UF/7EAS9uxuu8WOiBzsBaB21PbxV0viv1ut+sjT5bC83c0mgp4oAI8x13/5PqvQ1bxTQABakgZkFBotLTyNd1ugM4nusZAV6xXAkYBL5QALy9ruqAeJ+BqblW7nzZdMx34dSZ+HamnbZi1UAthx5sNNyACBRwEokXtJ5PpVDUQCYI/61jls7YH/xunGAEKUK836w02QEaCwNsWwPc87/6Ohj5iYBQRkBgU9KnGwsurEBjFK59r/FXbfWjeK4NnR8GC3/dB131Q8nsM/l5PXgt2l5cbASYOHdfeQoKwHjUeSz4teMx+H3ma9Zb4gmttmNsgV35ii+pb5+m6xH9xwFN6YTqZjsZvwatZ/8w2ZwTYhZ+c0XR9Q1Owpo5vaPFp92TDqfL3vPi9WOWR/O/2nPNHUyUwtQfenoOFuts13WfddWj2+/QT4OeaYSPmEXfi/V6nnM4+QW9Xd1zZiwhAhZHTfhqh4yGfvQYvT7rvlWjTZk9XWPpVXQSo/VZ2dB8q1pfSv2Rly9ZtPAmWn15UAEbMeot+0LAlaiyCzlNNA1+bnXY/73vnBAs8vUohqLd69VLyl65kqdybsO73nP1djUDgkgHrj2CPJwrsKcyCJhV4to6LPQeacCMqQHXXdZvm/VZDrG+WMoAmfiaTzpICNx3a93oafYA1/dUD43EkwHQ+ncyD6P4HDYCbHqs69Zq9bN7U3Eaj3XsqCW46KStNBnJJl9oThCT6jg+AyYhlH0TU4JgDJoIvK9C2r8vSzqV9w2Ugmr3tNmXjIfCpRALWi+3ZbDqdzWYgRbrclcwmAQg/Ar6hT7zPR3g5nys4rgFSzgioy/WuJ1YAYHTLBKj3aD3gMulMqZQVBoKfTiflg0y21JxOxAMT9lz1vVd/TAI3+PI0D3Trw9R3Oe94aOgh4epsNo1mR+DTSSMAbHkW87FEDrij1J1PRy9WaF3vjQW+4iqF8XQ2FgK6z49HvuPhiq674xPr0ymBBIOkEDAqSV36WmR5nM+t4UZrfENgNgeH+RgroPnc9NdvCIjk0niaKgEo9HrljGKoArKSPhGVAVjJU1YoTEaewHQUaaDPs+l4NoME4/EsqFat+8SMVwK88VL5JfIM3kBSv7KZDNGSvxCQoCMukY/SWhim84knoOUXrtcFXBg/m4FAzfb68Q1/TXtuXXe8Aj8ReGetWp9F+Asc6QAffNLCTiISz6Wy4I2mU0dCQ97wZ8TH0wwKoMNy2xnToBkru+1Jh0UvSa+nUip/OkkxwMHghZLzjdBIpssToTCJVZ2xs56mz4gvCpjkrDxVi37xvkVfvTexks+/TdHTEvAWeUkkIeqRpKCsjGcAxpnyeDOP4fs1i62gVruPflGC8Ycw7EzqJc25pP5pmixQWdUj8SuTBRnCZ5kZ4g888JzOlkYb874F/ewO3whUdfrEcUPdtt4iPqpOikYx5RnsaQZARsLQghBYmdKDwCc1EJEcadYn/LNQmJPB7Cf7NQZ03lNruNEXmDQNXkLcxZ3LN6R/giEhDNToZDpL0/mR4JMQRYM4o81G7J+ZALM7AjVLAp23wAVNBn9Lq86vKNNvXjhke0vPUB7hJ+ajSCe1YMnHUpss5P5eSEO774PPdd/B1CslEmo+/0YmHSfjy586RQRJkoC1RysJmrksDOVFBL9YRPBzKiBNsI6bHVwaFn7tlmYc1Iam6tKIRybrEPFPSV+R5XMLGtSINAt3MvtQnnt4IbCwVyATsAU+12A8COChYxb8+V8JJ8MvqCr+5N+HyHhhCiAFJO7Sjo7uEawqShg+PMQIKIeZ0RACz/6Ow4/8cJfbaaepfSoRlT/8Wa1IIjC4/dKkI2pGS6FR4GsyyD48GIH5LGa4PJYLrKDmJr9s+9hxtGIE1JE+F1zQWR/SQkQHWC1k5pm/KNuDrvJiMbcAUOu55NUy0Lpne+6mm7LBBfA4/yjbjQUePGGRKTZmkW6WFZqEGStBbNXZB7fKc+ruYkDWcqNPgdPfD/swams5AvS2SKogqLhmZTptDZChmkx7fIYC/mNvvXPBbK7gqsNyuVQCdc/Aj7r1Vi8rcOZSCyxuBF3zBXg6qZuTDIquhUEmSeszDzdrOF/MFwtnvT4tSSNw9a8RDRiVQSaZDbMsOEohmQiCRAqhh70oSj8zLcOAk9L3EKV+MnsH/zB0brfQ4wv+BPWmTrzjBDBtkhacrYSMLpqnsZAwvQWhRLnZp5LaH3SnEne9W4PhfLGIc1iuxAPihc0qEOh6XYdcNuay+UalWAzDVAoVR5jgz4sfUi7gGGpRebRNgdTE1I34g8FQr/PIfMFdruS6EBLLtSjA2uNv8W3K1e6EYbFQTCWQBtlKJYvcV0h1Ml1vDJK2N4JWt5YPBg9DuQgBk14NB/oGAmw2Qd2Neb32OufqFYvFXCEs0P9QgMmQcRmuG6S07sdhOtpy5hb+odQX6IES8OJvNpRgBfvhAhw8taMBc6tjk4aXQl5+wjAsKQFLBiu1CauDVoxZqtKle9eDgK4hUel1/ixXwmMFCYKmm/J27Nqx+VYhly+AQFgSF5CG1wAVOkj4lqguKT0M/4q9Qd8T0MSH6JsV1lp+hcMqaDW97/2QEwReinkhkC8UQSAUBUqVEo2n9OiM6ohftuswSM06e/MuBPoVwe8/St3bQAGBX6/W69Vmvd6stvIImPbtTmzG0+tyulgU8EI+n8plQSAUAmEyHdv36h6YXSJZ8ibrpUQq4v9+JRQCYbG8YQDC6tVqu10Df7PFCtqMgM7NdNUUKIaiQipVCEthRSgIAcYcbwtZG9IpxkIpprm7DEmg369UKgNJaBCg8uJ7sX4D+DXwN0G7aUNNN+TDcKXz0p3kclIH8vlcqlABF1CA8MnkL18cUZtSpRun20Vi/2Hw+NjnqoTFR7hbpN+CgEALBbnKhQq0Db/njO/2OkIgkQOBfE4IkAwi0Upt2hHIZO6iTnNfkz8iUBlq5IGCKi/Y+GjtCHQ8gW53xBHvJJfKSRDmc7m8FIRcAXUxm30ItRlrbcZt2H3hGfjigxJgDCqPEnuyaLuEgDwJNi7rwKIPQ+UuZls9He52J3kQEAqSjXkQEAolicQKg495icL4IwFdfQShgEMCElCvb42IuAOfBRp5GOhysN17IZGXlwlQuSQbczkW5gr8IAlZSIcVbLyRDZp8pVJEoN/Xa39A/Ir8CgEHv42e11AjgPg2VcdgrftiTKYFEJBHUYJBCEgkSSRWUJQlIaU6cAdAAoN3END4o+TKol8pAhwrfFRkVWG32+4cj11A/zvdcVUiL1M4XpIwVxAChbxgh1wivhCQGokwkF8loKH3QMFNADDGu778byrDrbp8u41k2AkREoDrbbRsh5sYcQqBPAgIhUSqKEI4CpVKEf5gUmQpvTUcIQF8CwD8V2Glr0HQH+62twvg2/1uuw86NJ9Gv3Rjp6skUMiBQF6jESoU4Yci3tMdJRJ4fARi2B+CAOFDVB/FZyhUhntD3e0Mfy8/WxBg3dXiy/GqO+BTAqCQk2IgZVm45MMQ6VhkbIoEIon4fgAC8hJer2j5LQoBgScBfjI8CR4WhBdsLHLZBTF4O1tQAhMhkNc09ASEgkggLZKfFxmXWnAqJIC6O4DPlUylYhEpMXA6fBx2Bwctv4eDMgo0AaLRunuCArl8iFwo5kklRwKMhhAECiBQHFiyQXBCVgpIGo2Hfp9PJCCIgD0oh8P+gyLsqYAG/8if69IF6APQPJ9HUxQCRaGQL0p9KlYoQYEhwcyrqLnEzAVcOeaDuCOUS18J6ANOIAXgHxwBG6uPYP0EQ96pgIAAHa7hAKuLSIycj4Jisa8pj1UuA7OcUgZBSHhxTVmq8unj4wMcdh+EtiDYewIYKgtsdLwsLsgX0AaKygDKw+9hIRUxQJfsY8fRV3wSePcMKgOmbVkJHEghgtf1ESkw4XiZE26cscwLOboexhetEBdEfalPJEBNJCg08KB3uVxhGr6XjEFugKpBAr+hgF/7w+GGgDtWefHnmvIGBICCOlC0GgTZ2aHhCvkYaoQkoD3Pov69ZHEgn/W1NPw+HT+ogVzIxYXER6DRBwfYeFkPNyUGXB0QCqx/RcS+Le2S+EfknDX9SiKhBN5LCYsC1WRQGX6dj87+E+NBXfIhBJzfJzZfftEZ/zxE3AMIGsALGoZWFgqaHWiToW56wn5Bbh5ZCN9NgSIytI8iNfy6fl5PAD85CkCX52DU9Se6/oIBqxBgzVPFbXOgErBDozp4AiEK/wCwYPAe+jwY9NV7IPD5eT6SwEmv6gt1gRPfn6lOx/NQXB+q4GI2ZfC5aC/yuRiBCgkEKUmDRESARVq2ZF+fuk5umQB0gT/UmujhEk8YhIBIQHPFCzm2BOsCBccEK3Qd1wgEqULgVo59ET3JERAdTmdjQAKnYORPFsZ+uM7pPishmgAIpGiwpIAzv8jKKNL0+27fNwgTwd3KDbQkRwqQxSnS4RSY/f4wTQ8XpqMNeoH1YezNi6iLlRw9UcxbdZD/ouLwpR7+RUAYMDeFQJzBPYHRZDweOxIc6k8nYyGg7dDHoYCGTErWYykDbBQu+5F+hb8ZJDyBr8+IxPXsKQSKr7ZPx/5MhQTEyiJ2w3RCXvfHKdwqaT1mZnLXiU0HfhK3DPAuIWnY7//+4oq8cD5HBCbT+JmWG6pvinp3nOcWIK+d2NwRaj3G24I2wgE3IIPyDYOEawlSCRXeMbhKVTAVgkh6O9YFulw2dnsO92NWoXsRJmUhVK+gEOWNAPcDkoGyhZUl/GJEKgMo8BklQjwWAgYdsB28nmyM5+U8/I49APYdzAejAKfkXFy4rQAyURgMBuXy43A4dO1A68H7PzA/5gEsuSoBZ7+uqXvavFYYbMi+UCtSUSlwXygEEqk4ASv77+/vQ/kdhHENHr+/boOA8FinwLw+n/Moy53r4GRxeXqTtANuiHac192BLt43JxKSnG4jpHcgFb0pFCGibQFW6fs2CJXE+XK+KgEdJLsjlfFsLj+LxWz1OWTKk4EYDWBPQJyA8AB2PyLQt7tSUeGGQUEZXDUSrk6FixAY40Br5o4yo4MVjrX2n0OU45D3A1KccVNgnsB+oEgCWoncxpC3hIP3ewa57++vexVEg89gjFPkuQlwc6SkYzVQKOAGXQggHoqpVDFkfaAgdvPRd7dA3CByLy4y3DBI/PN3IJzO50Aw53qYeXeipfir5fLjcyh2p5CSKP65FG8ImAm8U6soppre9/dnIsH34w2DtzgDpMHn+XQO5hHq3bEW58mcrJwkFlKcU0gvKOodidbjQljRey+7J4bhSmD4/i3rlsGXJ3D9vCAQpCAG85+P03imwtHiar1bv56+HpkIsoAdKhnUYzcM6EeDCe6Nv3U5BuXHXJSNDECKIAR+PMxjBGKSucRsS+7n1uvr1xAxQAKoBNgj5IyA3gI5AqKAg/cMJAQfEy4VhAHKwEUetwQWtwQWS0dgvd7txBFXKbTIARLIY4eSAwGrA9z+8D55+B1fZFD6/i77avDl6tAFMfDvCkACzpThBD4+rxW5N8GtiuYhOkLF9gK4OeV98vv33SKDRxFAXWBlAAKcz8cfCLhTPZtsksAes5U9KJw1AwquM+VZAiT0jMDv77+XiwMrBZ8KL/ILgWPwk/UxF7jxnjhhLyqs9p9v/ZDYRqCiaW+h//3jeswZPglc4YKL4rsYWNxIv3CHWoqPAd8acbheIxwOQqGo+0X8avVjL/wXeFnDx1Lp0UqhluCLwp8vwZ3nYxwWJsCa87ztDjOm9W67e/34/B1ygGntWJvxnfO/voiHZ/8Jd2VSAi6fhn8UAjfG+2PFWBB6J5gnkJQn5KTuUEhAAuAe/n6x7uD3U73PADger4GdaMYP9HQB3VzgLlRiy7IACgxFEri1/gd07sauyuCCAiTYJHAOVkZg6c50nPVcSzPdE1hvOdlhcSQF7AH+Gx7rojsh8TutPxuB19mt4y0ADR7A6+i6Zj3gFSqgUf7t+7/gv9h4dBd2uVzRAcz+48c5eHPodqi0jLueka9h6LNht99u16rCTijchP7XX/ifWnZR9q4XzX9WoLMxeAve3EkuDfaZ7/HX0ZuVmr/jqE/yYbtfb0+n4/XLRfoP1rvtJxhcBPiqQXihD84g8OfV+m4cerl2FjsOrAQm/6uaz2mvvN9LMslW60fXm/gU/sLw03VhFIoMf4I/x9mSfS8isCaBLcG2dD8LoZRC54Qd/wXDTwwdDx8nlBSAxbV3jofkUN7gL6jCVoeP+P+Wv60k4nTvcyM+CWDGvV5p7O0oPj7csxjsbOJ3wKKiYpHAxXo+bVV0db4Fw/mq+GcQEB+QwDJechwFKX67KPj3r/D9br+3VNSBo64PJhX+8oWYio6ae8GnV5JQDhdT4Xq8/OEXHFaLmOmrtdnskHd8/brfr226aMPmnQ3aFF4eSoGArPKEu4CBOd99ctVeJFztKx6vi5uwdydKruRo3L/Sch1yK/5BB64Hm77pAOwk4CcW2qvGBZCuXnsarv4QmviqEb/kslsSF2eaeqTF0Ndw02Wqq81bnfNi2PeBUd9HxODjeMIIBkKAwFldr6XgU0NCYxJ5cHbfshEnWL7RaNgOEkTfApuv1R9u1IqZ62G3Oxzc9M+9oB+O6njLjYvbAdITZ69F9E2rP8elHimh6265BUSW4UBhzaMNktEMPCg2vC4MTPmIxBGDJ+t2jAcgfn66aqDFALpcz/Hvmr29Lndo+Gx3rHEgsFZnIwVefdBHcX8A4tHj4yrvTqLA6ajoFnwMgsunynG1PDleY981w/dsV7vdWk83xeStWq1D/fV+Z9G35ys4nqFnw9cjzGZhF2QJw6MmpMNzoY+6gGoM50gGnu+/7rfb7PQwUfwq7WZnqJL6ew2+rZvwq/qadmr1B6D9umGA/nPRu6CrFYULadx83U81WG53UapprkXp7ufrHHNHMWdhF0O2Tq8EWJ8vVpOvvh4D/++vfL5ueKq0o9X7+KkGDnpw1KIvosiHAjHL1f1H67RnSu13AtgLAhlinK9/7r/yqbmw3elJgrvi+ZWnHAdWHJ65AP+k2sMHZjqBTxp/R93vUGtrg/DEp1Pg8vbPv33x+XVr3UVJfBgo30B3l/dHF/xHL8JJ81/LsE9D2q46aE0Chf/zxec/R9NYz3b0YMFsP/CY46DIR5XfR9/ZBZ5eBRkBpwrYrdjVWuPbf3z1+yg5sP/wqX6Iv4oCT6fdFv4fGnfO+KNWINf8SECrMaz/f1/9dt/APn98uCZn5zwOHCl/UgJHK/1OAN1jmfTYb+jeQ+8ErBhd3/7jy+8xDmLX/vBXumG0eTxpz9G4Pzn3M+d8E9bkv/okuF4M/J97rP8BHPupaiPKIzoAAAAASUVORK5CYII=';

  /* ---------------- 文案（简中 / 繁中 / 英，其余语言回落英文） ---------------- */
  /* ---------------- copy (zh_CN / zh_TW / en_US, everything else falls back to English) ---------------- */
  var L = {
    zh_CN: {
      title: '服务器', close: '关闭', back: '返回', newSrv: '新建服务器',
      empty: '还没有服务器档案',
      emptyHint: '填个名字和端口就能建一份。玩家的 OP 等级、白名单、世界设置都在这儿改，改完一键导出 zip，解压丢进服务端目录就能开服。',
      simBtn: '体检',
      edit: '编辑', export: '导出 zip', dup: '复制', del: '删除',
      save: '保存', saveExport: '保存并导出', import: '导入',
      basic: '基础', players: '玩家权限', world: '世界设置',
      fHost: '服务器地址', fHostPh: '公网 IP 或域名，可留空', copyAddr: '复制地址', copied: '地址已复制：',
      needHost: '先在「基础」里填服务器地址（公网 IP 或域名）', addrNone: '地址没填', addrShort: '地址', exportShort: '导出',
      reg: '注册', regSaved: '已生成注册申请：', regOn: '公共名录已载入 %s 条，跨用户查重是开着的',
      regOff: '公共名录没连上（离线也能用，只是暂时不做跨用户查重）',
      regHit: '「%s」已被 %s 注册，换个名字',
      regNote: '公共名录要合入仓库才会生效：生成申请后把它发给维护者，或在仓库 registry/list.json 里加一条。',
      fName: '服务器名称', fPort: '端口', fMax: '最大玩家', fMode: '游戏模式', fDiff: '难度',
      fLevel: '世界名称', fSeed: '种子', fView: '视距', fTick: '模拟距离',
      fOnline: '正版验证', fCheats: '允许作弊', fWhite: '仅白名单进服', fDefPerm: '新玩家默认',
      survival: '生存', creative: '创造', adventure: '冒险',
      peaceful: '和平', easy: '简单', normal: '普通', hard: '困难',
      member: '成员', visitor: '访客',
      addPlayer: '添加玩家', pName: '玩家名', pXuid: 'XUID（可留空）', pRole: '档位',
      lv4: '4 级 OP', lv3: '3 级 OP', lv2: '2 级 OP', lv1: '1 级 OP',
      allow: '白名单', noXuid: '缺 XUID',
      roleNote: '服务端本身只认 operator / member / visitor 三档，「几级 OP」记在 mct-op-levels.json 里，跟着这份档案和导出包一起走，导入时能还原。',
      xuidNote: 'permissions.json 只吃 XUID。只填了名字的玩家先写进白名单，OP 那条会列在导出包的「安装说明」里，等他第一次进服看到 XUID 再补。',
      statOp: 'OP', statMem: '成员', statVis: '访客', noPlayers: '还没有玩家',
      dayCycle: '昼夜循环', weather: '天气变化', pvp: 'PVP', keepInv: '死亡不掉落',
      coords: '显示坐标', mobs: '生物生成', cmdBlocks: '命令方块', fire: '火焰蔓延',
      packTitle: '游戏内世界设置', packRow: '导出时附带', packNote: '导出时附一个行为包。装好后进服输入 /scriptevent mct:settings，用表单改上面这些开关，立刻生效并且记住。',
      srvVer: '服务端版本', portUnit: '端口',
      needName: '服务器名称不能空', badPort: '端口要在 1024–65535 之间',
      nameTaken: '服务器名「%s」已经存在了，换一个名字',
      portTaken: '提示：端口 %s 被「%s」占着，同一台机器两个服不能用同一个端口',
      badMax: '最大玩家要在 1–100 之间', badName: '玩家名要 2–16 个字，不能有空格',
      saved: '已保存', exported: '已导出：', deleted: '已删除', dupName: '副本',
      confirmDel: '删掉服务器档案「%s」？已经导出的文件不受影响。',
      importTitle: '导入现有服务器', importHint: '把服务端目录里的 server.properties、permissions.json、allowlist.json 内容粘进来，粘哪个都能认。',
      importGo: '解析', importCancel: '取消', importFail: '没认出来，确认是这三个文件之一的内容',
      importedOk: '已导入', pastedEmpty: '先粘点内容', zipFail: '打包失败：',
      savedTo: '已保存到 ', downloaded: '已开始下载：',
      over: '创建服务器 · 档案在本机，不上传', tabHint: '改完记得保存',
      packs: '附加包', fMinClient: '最低客户端版本', fMinClientPh: '请选择',
      minClientHint: '低于这个版本的客户端进不来：老版本遇到新方块、新实体容易崩，或者渲染不出来',
      minLocked: '已锁定（不能降级）', needMin: '先选一个最低客户端版本',
      minLower: '最低客户端版本不能从 %s 往下调，只能升级',
      minRaisable: '可以往上调；调低会被拦，防止老客户端进来崩',
      minFloor: '不能低于服务端档位 %s（随包的行为包就跑在这个版本上）',
      forcePack: '强制客户端安装资源包', forcePackNote: '打开后 server.properties 里 texturepack-required=true，玩家进服会先下载服务器资源包，不装不让进。',
      packImport: '导入 .mcpack / .mcaddon', packEmpty: '还没有往这个服务器里加包',
      packRule: '规则：UUID 和已装的包不冲突就直接加；同一个 UUID 只留版本最高的那个，装高版本会把旧包删掉覆盖；不允许装低版本（退级）。',
      packOnly: '只吃 .mcpack（单包）和 .mcaddon（合集），一次可以选多个',
      packNew: '已加入：%s', packUp: '已升级：%s %s → %s（旧包已替换）',
      packDown: '「%s」已经装了 %s，不允许退级到 %s', packSame: '「%s」%s 已经装过了',
      packBad: '这个文件不像附加包，找不到 manifest.json', packBadFile: '读不出来：%s',
      packDel: '删除', packDelOk: '已从服务器删除：%s',
      packConfirmDel: '从服务器里彻底删掉「%s」？导出包里也不会再有它。',
      packTooBig: '包太大了（合计超过 6MB），本机存不下，换个小点的包',
      packKindRes: '资源', packKindBeh: '行为', packKindMix: '资源+行为',
      packCount: '个包', packVerShort: '版本', noPacksInExport: '这次没有附加包',
      packNote2: '这些包会一起压进导出 zip 的 behavior_packs / resource_packs，并在世界中默认启用，跟着服务端跑。'
    },
    zh_TW: {
      title: '伺服器', close: '關閉', back: '返回', newSrv: '新建伺服器',
      empty: '還沒有伺服器檔案',
      emptyHint: '填個名字和連接埠就能建一份。玩家的 OP 等級、白名單、世界設定都在這裡改，改完一鍵匯出 zip，解壓丟進伺服端目錄就能開服。',
      simBtn: '健檢',
      edit: '編輯', export: '匯出 zip', dup: '複製', del: '刪除',
      save: '儲存', saveExport: '儲存並匯出', import: '匯入',
      basic: '基礎', players: '玩家權限', world: '世界設定',
      fHost: '伺服器位址', fHostPh: '公網 IP 或網域，可留空', copyAddr: '複製位址', copied: '位址已複製：',
      needHost: '先在「基礎」裡填伺服器位址（公網 IP 或網域）', addrNone: '位址沒填', addrShort: '位址', exportShort: '匯出',
      reg: '註冊', regSaved: '已產生註冊申請：', regOn: '公共名錄已載入 %s 筆，跨使用者查重是開著的',
      regOff: '公共名錄沒連上（離線也能用，只是暫時不做跨使用者查重）',
      regHit: '「%s」已被 %s 註冊，換個名字',
      regNote: '公共名錄要合入倉庫才會生效：產生申請後把它發給維護者，或在倉庫 registry/list.json 裡加一筆。',
      fName: '伺服器名稱', fPort: '連接埠', fMax: '最大玩家', fMode: '遊戲模式', fDiff: '難度',
      fLevel: '世界名稱', fSeed: '種子', fView: '視距', fTick: '模擬距離',
      fOnline: '正版驗證', fCheats: '允許作弊', fWhite: '僅白名單進服', fDefPerm: '新玩家預設',
      survival: '生存', creative: '創造', adventure: '冒險',
      peaceful: '和平', easy: '簡單', normal: '普通', hard: '困難',
      member: '成員', visitor: '訪客',
      addPlayer: '新增玩家', pName: '玩家名', pXuid: 'XUID（可留空）', pRole: '等級',
      lv4: '4 級 OP', lv3: '3 級 OP', lv2: '2 級 OP', lv1: '1 級 OP',
      allow: '白名單', noXuid: '缺 XUID',
      roleNote: '伺服端本身只認 operator / member / visitor 三檔，「幾級 OP」記在 mct-op-levels.json 裡，跟著這份檔案和匯出包一起走，匯入時能還原。',
      xuidNote: 'permissions.json 只吃 XUID。只填了名字的玩家先寫進白名單，OP 那條會列在匯出包的「安裝說明」裡，等他第一次進服看到 XUID 再補。',
      statOp: 'OP', statMem: '成員', statVis: '訪客', noPlayers: '還沒有玩家',
      dayCycle: '晝夜循環', weather: '天氣變化', pvp: 'PVP', keepInv: '死亡不掉落',
      coords: '顯示座標', mobs: '生物生成', cmdBlocks: '指令方塊', fire: '火焰蔓延',
      packTitle: '遊戲內世界設定', packRow: '匯出時附帶', packNote: '匯出時附一個行為包。裝好後進服輸入 /scriptevent mct:settings，用表單改上面這些開關，立刻生效並且記住。',
      srvVer: '伺服端版本',
      portUnit: '連接埠',
      needName: '伺服器名稱不能空', badPort: '連接埠要在 1024–65535 之間',
      nameTaken: '伺服器名稱「%s」已經存在，換一個名字',
      portTaken: '提示：連接埠 %s 被「%s」佔用，同一台機器兩個服不能用同一個連接埠',
      badMax: '最大玩家要在 1–100 之間', badName: '玩家名要 2–16 個字，不能有空格',
      saved: '已儲存', exported: '已匯出：', deleted: '已刪除', dupName: '副本',
      confirmDel: '刪掉伺服器檔案「%s」？已經匯出的檔案不受影響。',
      importTitle: '匯入現有伺服器', importHint: '把伺服端目錄裡的 server.properties、permissions.json、allowlist.json 內容貼進來，貼哪個都能認。',
      importGo: '解析', importCancel: '取消', importFail: '沒認出來，確認是這三個檔案之一的內容',
      importedOk: '已匯入', pastedEmpty: '先貼點內容', zipFail: '打包失敗：',
      savedTo: '已儲存到 ', downloaded: '已開始下載：',
      over: '建立伺服器 · 檔案在本機，不上傳', tabHint: '改完記得儲存',
      packs: '附加包', fMinClient: '最低用戶端版本', fMinClientPh: '請選擇',
      minClientHint: '低於這個版本的用戶端進不來：舊版遇到新方塊、新實體容易崩，或畫面出不來',
      minLocked: '已鎖定（不能降級）', needMin: '先選一個最低用戶端版本',
      minLower: '最低用戶端版本不能從 %s 往下調，只能升級',
      minRaisable: '可以往上調；調低會被攔，避免舊用戶端進來崩',
      minFloor: '不能低於伺服端檔位 %s（隨包的行為包就跑在這個版本上）',
      forcePack: '強制用戶端安裝資源包', forcePackNote: '打開後 server.properties 裡 texturepack-required=true，玩家進服會先下載伺服器資源包，不裝不讓進。',
      packImport: '匯入 .mcpack / .mcaddon', packEmpty: '還沒有往這個伺服器加包',
      packRule: '規則：UUID 和已裝的包不衝突就直接加；同一個 UUID 只留版本最高的，裝高版本會把舊包刪掉覆蓋；不允許裝低版本（退級）。',
      packOnly: '只吃 .mcpack（單包）和 .mcaddon（合集），一次可以選多個',
      packNew: '已加入：%s', packUp: '已升級：%s %s → %s（舊包已替換）',
      packDown: '「%s」已經裝了 %s，不允許退級到 %s', packSame: '「%s」%s 已經裝過了',
      packBad: '這個檔案不像附加包，找不到 manifest.json', packBadFile: '讀不出來：%s',
      packDel: '刪除', packDelOk: '已從伺服器刪除：%s',
      packConfirmDel: '從伺服器徹底刪掉「%s」？匯出包裡也不會再有它。',
      packTooBig: '包太大了（合計超過 6MB），本機存不下，換個小一點的包',
      packKindRes: '資源', packKindBeh: '行為', packKindMix: '資源+行為',
      packCount: '個包', packVerShort: '版本', noPacksInExport: '這次沒有附加包',
      packNote2: '這些包會一起壓進匯出 zip 的 behavior_packs / resource_packs，並在世界中預設啟用，跟著伺服端跑。'
    },
    en_US: {
      title: 'Servers', close: 'Close', back: 'Back', newSrv: 'New server',
      empty: 'No server profiles yet',
      emptyHint: 'A name and a port are enough. OP tiers, the allowlist and world settings all live here; export a zip and unpack it into the server folder.',
      simBtn: 'Check',
      edit: 'Edit', export: 'Export zip', dup: 'Duplicate', del: 'Delete',
      save: 'Save', saveExport: 'Save & export', import: 'Import',
      basic: 'Basics', players: 'Players', world: 'World',
      fHost: 'Server address', fHostPh: 'Public IP or domain, can be empty', copyAddr: 'Copy address', copied: 'Address copied: ',
      needHost: 'Fill the server address (public IP or domain) on the Basic tab first', addrNone: 'No address yet', addrShort: 'Address', exportShort: 'Export',
      reg: 'Register', regSaved: 'Registration request saved: ', regOn: 'Public registry loaded (%s entries), cross-user name check is on',
      regOff: 'Public registry unreachable (still works offline, cross-user check skipped)',
      regHit: '"%s" is taken by %s, pick another name',
      regNote: 'The public registry only takes effect once merged into the repo: send the request to the maintainer, or add an entry to registry/list.json.',
      fName: 'Server name', fPort: 'Port', fMax: 'Max players', fMode: 'Game mode', fDiff: 'Difficulty',
      fLevel: 'Level name', fSeed: 'Seed', fView: 'View distance', fTick: 'Tick distance',
      fOnline: 'Xbox Live auth', fCheats: 'Allow cheats', fWhite: 'Whitelist only', fDefPerm: 'New player default',
      survival: 'Survival', creative: 'Creative', adventure: 'Adventure',
      peaceful: 'Peaceful', easy: 'Easy', normal: 'Normal', hard: 'Hard',
      member: 'Member', visitor: 'Visitor',
      addPlayer: 'Add player', pName: 'Player name', pXuid: 'XUID (optional)', pRole: 'Tier',
      lv4: 'OP 4', lv3: 'OP 3', lv2: 'OP 2', lv1: 'OP 1',
      allow: 'Whitelist', noXuid: 'no XUID',
      roleNote: 'The server only knows operator / member / visitor. The OP tier is kept in mct-op-levels.json next to the profile and the export, so importing restores it.',
      xuidNote: 'permissions.json only takes XUIDs. Players with a name only go into the allowlist; their OP line is listed in the exported readme until the XUID is known.',
      statOp: 'OP', statMem: 'Member', statVis: 'Visitor', noPlayers: 'No players yet',
      dayCycle: 'Daylight cycle', weather: 'Weather cycle', pvp: 'PVP', keepInv: 'Keep inventory',
      coords: 'Show coordinates', mobs: 'Mob spawning', cmdBlocks: 'Command blocks', fire: 'Fire spread',
      packTitle: 'In-game world settings', packRow: 'Include in export', packNote: 'Ships a behaviour pack. In game run /scriptevent mct:settings to toggle these with a form; it applies at once and is remembered.',
      srvVer: 'Server version',
      portUnit: 'port',
      needName: 'Server name cannot be empty', badPort: 'Port must be 1024–65535',
      nameTaken: 'Server name "%s" is already taken, pick another one',
      portTaken: 'Note: port %s is used by "%s"; two servers on one machine cannot share a port',
      badMax: 'Max players must be 1–100', badName: 'Player name must be 2–16 chars, no spaces',
      saved: 'Saved', exported: 'Exported: ', deleted: 'Deleted', dupName: 'copy',
      confirmDel: 'Delete the profile "%s"? Files you already exported are untouched.',
      importTitle: 'Import an existing server', importHint: 'Paste the contents of server.properties, permissions.json or allowlist.json — any of the three works.',
      importGo: 'Parse', importCancel: 'Cancel', importFail: 'Not recognised; paste one of those three files',
      importedOk: 'Imported', pastedEmpty: 'Paste something first', zipFail: 'Could not build zip: ',
      savedTo: 'Saved to ', downloaded: 'Downloading: ',
      over: 'Create server · profiles stay on this device', tabHint: 'Remember to save'
      ,
      packs: 'Packs', fMinClient: 'Min client version', fMinClientPh: 'Pick one',
      minClientHint: 'Clients older than this cannot join: they tend to crash on newer blocks and entities, or fail to render them',
      minLocked: 'locked (no downgrade)', needMin: 'Pick a minimum client version first',
      minLower: 'The minimum client version cannot go below %s; it can only be raised',
      minRaisable: 'You can raise it; lowering is blocked so old clients cannot join and crash',
      minFloor: 'Cannot go below the server tier %s (the bundled behaviour pack runs on it)',
      forcePack: 'Force clients to install the resource pack', forcePackNote: 'Writes texturepack-required=true, so joining players download the server resource pack and cannot skip it.',
      packImport: 'Import .mcpack / .mcaddon', packEmpty: 'No packs added to this server yet',
      packRule: 'Rules: a UUID that does not clash is added; for the same UUID only the highest version is kept and the old pack is replaced; downgrades are refused.',
      packOnly: '.mcpack (single) and .mcaddon (bundle) only; you can pick several at once',
      packNew: 'Added: %s', packUp: 'Upgraded: %s %s -> %s (old pack replaced)',
      packDown: '%s is already at %s; downgrading to %s is not allowed', packSame: '%s %s is already installed',
      packBad: 'Not a pack: no manifest.json inside', packBadFile: 'Cannot read: %s',
      packDel: 'Delete', packDelOk: 'Removed from the server: %s',
      packConfirmDel: 'Delete %s from this server for good? It will not be in the export either.',
      packTooBig: 'Too big (over 6MB in total); this device cannot store it, use a smaller pack',
      packKindRes: 'Resource', packKindBeh: 'Behaviour', packKindMix: 'Resource + behaviour',
      packCount: 'packs', packVerShort: 'version', noPacksInExport: 'no packs this time',
      packNote2: 'These packs are packed into behavior_packs / resource_packs in the export zip and enabled in the world by default.'
    }
  };
  function lang() {
    try { if (window.MCT_LANG && window.MCT_LANG.resolved) return window.MCT_LANG.resolved(); } catch (e) { }
    try { return localStorage.getItem('mcbeLang') || 'zh_CN'; } catch (e) { return 'zh_CN'; }
  }
  function t(k) {
    var l = lang(), row = L[l] || (l === 'zh_TW' ? L.zh_TW : null) || L.en_US;
    return (row && row[k]) || L.en_US[k] || k;
  }

  /* ---------------- 数据 ---------------- */
  /* ---------------- data ---------------- */
  var DB = { v: 1, list: [] };
  function loadDB() {
    var raw = null;
    try {
      raw = localStorage.getItem(KEY);
      var o = JSON.parse(raw || '{}');
      if (o && o.v === 1 && Array.isArray(o.list)) { DB = o; return; }
      if (raw && raw !== '{}') throw new Error('shape');
    } catch (e) {
      /* 数据坏了：先原样备份一份，再提示，绝不静默清空后覆盖 */
      if (raw) {
        try { localStorage.setItem(KEY + '.broken.' + Date.now(), raw); } catch (e3) { }
        try { if (window.MCTErr) window.MCTErr.show('E05', { detail: 'server-db 解析失败，已备份原始内容' }); } catch (e2) { }
      }
    }
    DB = { v: 1, list: [] };
  }
  function normName(n) {
    return String(n == null ? '' : n).replace(/\u3000/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function nameTaken(n, exceptId) {
    var k = normName(n);
    if (!k) return null;
    for (var i = 0; i < DB.list.length; i++) {
      var s = DB.list[i];
      if (s.id === exceptId) continue;
      if (normName(s.name) === k) return s;
    }
    return null;
  }
  function portTaken(port, exceptId) {
    for (var i = 0; i < DB.list.length; i++) {
      var s = DB.list[i];
      if (s.id === exceptId) continue;
      if (parseInt(s.port, 10) === parseInt(port, 10)) return s;
    }
    return null;
  }
  function freeName(base) {
    var n = base, i = 2;
    while (nameTaken(n)) { n = base + ' ' + i; i++; }
    return n;
  }

  function saveDB() {
    try { localStorage.setItem(KEY, JSON.stringify(DB)); }
    catch (e) {
      /* 配额满了以前是静默丢包，现在明确告诉人：存不进去了、怎么办 */
      try { if (window.MCTErr) window.MCTErr.storage(e); } catch (e2) { }
    }
  }
  function uid() { return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function defWorld() {
    return { dayCycle: true, weather: true, pvp: true, keepInv: false, coords: false, mobs: true, cmdBlocks: false, fire: true };
  }
  function defSrv() {
    return {
      id: uid(), name: '我的服务器', host: '', port: 19132, maxPlayers: 10,
      gamemode: 'survival', difficulty: 'easy', online: true, cheats: false,
      whitelist: false, defaultPerm: 'member', level: 'Bedrock level', seed: '',
      viewDistance: 16, tickDistance: 4, players: [], world: defWorld(),
      pack: true, srvVer: '126', minClient: '', forcePacks: true, packs: [],
      at: Date.now(), up: Date.now()
    };
  }
  var REG = { loaded: false, list: [], src: '', tried: false };
  var REG_URLS = [
    'https://raw.githubusercontent.com/fsssea/mc-toolbox/main/registry/list.json',
    'https://cdn.jsdelivr.net/gh/fsssea/mc-toolbox@main/registry/list.json',
    'https://mctoolbox.pages.dev/registry/list.json',
    'https://fsssea.github.io/mc-toolbox/registry/list.json'
  ];
  function owner() {
    try {
      var k = localStorage.getItem('mct.owner.v1');
      if (!k) { k = 'u' + Math.random().toString(36).slice(2, 10); localStorage.setItem('mct.owner.v1', k); }
      return k;
    } catch (e) { return 'u_local'; }
  }
  function regStatusText() {
    if (REG.loaded) return t('regOn').replace('%s', REG.list.length);
    return t('regOff');
  }
  function paintRegStat() {
    var el = $r('regstat');
    if (el) el.textContent = regStatusText();
  }
  function regFind(name, own) {
    var k = normName(name);
    if (!k || !REG.loaded) return null;
    for (var i = 0; i < REG.list.length; i++) {
      var e = REG.list[i];
      if (normName(e.name) !== k) continue;
      if (own && e.owner && e.owner === owner()) continue;
      return e;
    }
    return null;
  }
  function loadReg() {
    if (REG.loaded || REG.tried) return;
    REG.tried = true;
    var i = 0;
    function next() {
      if (i >= REG_URLS.length) { paintRegStat(); return; }
      var url = REG_URLS[i++];
      var done = false;
      var to = setTimeout(function () { if (!done) { done = true; next(); } }, 4000);
      try {
        fetch(url, { cache: 'no-store' }).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        }).then(function (o) {
          if (done) return;
          done = true; clearTimeout(to);
          var arr = (o && (o.servers || o.items)) || [];
          if (!Array.isArray(arr)) arr = [];
          REG.list = arr; REG.loaded = true; REG.src = url;
          paintRegStat();
          if (view === 'list') renderList();
        }).catch(function () { if (!done) { done = true; clearTimeout(to); next(); } });
      } catch (e) { done = true; clearTimeout(to); next(); }
    }
    next();
  }

  function addrOf(s) {
    if (!s) return '';
    if (s.host) return String(s.host).replace(/^https?:\/\//, '').replace(/\/$/, '') + ':' + s.port;
    return '';
  }
  function copyText(txt) {
    if (!txt) return Promise.reject(new Error('empty'));
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt);
    return new Promise(function (res, rej) {
      try {
        var ta = document.createElement('textarea');
        ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        ok ? res() : rej(new Error('copy'));
      } catch (e) { rej(e); }
    });
  }

  function byId(id) { for (var i = 0; i < DB.list.length; i++) if (DB.list[i].id === id) return DB.list[i]; return null; }

  /* 服务端版本 → 行为包依赖的模块版本。加载报「找不到模块版本」就换一档。 */
  /* Server version -> behaviour pack module versions. If loading complains about a module version, switch tiers. */
  var VER = {
    '126': { min: [1, 26, 20], srv: '2.7.0', ui: '2.0.0', label: '1.26+' },
    '1211': { min: [1, 21, 100], srv: '2.3.0', ui: '2.0.0', label: '1.21.100' },
    '1217': { min: [1, 21, 70], srv: '1.18.0', ui: '1.3.0', label: '1.21.70' },
    '1210': { min: [1, 21, 0], srv: '1.11.0', ui: '1.2.0', label: '1.21.0' }
  };

  /* 实际发布过的客户端版本（只列真版本，不给随便填的余地） */
  /* Client versions that really shipped; nothing invented is on this list */
  var CLIENT_VERS = ['1.21.0', '1.21.20', '1.21.30', '1.21.40', '1.21.50', '1.21.60', '1.21.70',
    '1.21.80', '1.21.90', '1.21.100', '1.26.0', '1.26.20', '1.26.40', '1.26.71'];

  function vnum(v) {
    var a = String(v == null ? '' : v).trim().split('.');
    var r = [0, 0, 0];
    for (var i = 0; i < 3; i++) r[i] = parseInt(a[i], 10) || 0;
    return r;
  }
  function vcmp(a, b) {
    var x = (Array.isArray(a) ? a : vnum(a)), y = (Array.isArray(b) ? b : vnum(b));
    for (var i = 0; i < 3; i++) {
      var d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }
  function vstr(v) { return (Array.isArray(v) ? v : vnum(v)).slice(0, 3).join('.'); }

  /* 表里没有、但比最高的还新，按最高算；比最低的还老，按最低算 */
  function knownMin(v) {
    for (var i = 0; i < CLIENT_VERS.length; i++) if (vcmp(CLIENT_VERS[i], v) >= 0) return CLIENT_VERS[i];
    return CLIENT_VERS[CLIENT_VERS.length - 1];
  }

  /* ---------------- 生成文件 ---------------- */
  /* ---------------- generated files ---------------- */
  function srvPacks(srv) { return (srv && Array.isArray(srv.packs)) ? srv.packs : []; }
  function hasResPack(srv) {
    return srvPacks(srv).some(function (p) { return p.kind === 'res' || p.kind === 'mix'; });
  }
  function hasBehPack(srv) {
    return srvPacks(srv).some(function (p) { return p.kind === 'beh' || p.kind === 'mix'; });
  }
  /* 强制客户端装资源包：开关开着、且确实有资源包，才写 true */
  /* Only force it when the switch is on and a resource pack is actually there */
  function forceTexture(srv) {
    return srv.forcePacks !== false && hasResPack(srv);
  }
  /* 世界行为包 manifest 的 min_engine_version：服务端档位与最低客户端版本取大 */
  /* The world behaviour pack's min_engine_version: the larger of the server tier and the min client version */
  function minEngine(srv) {
    var base = (VER[srv.srvVer] || VER['126']).min;
    var m = srv.minClient ? vnum(srv.minClient) : base;
    return vcmp(m, base) > 0 ? m : base;
  }
  function props(srv) {
    var w = srv.world || defWorld();
    return [
      'server-name=' + (srv.name || 'Bedrock Server'),
      'gamemode=' + (srv.gamemode || 'survival'),
      'force-gamemode=false',
      'difficulty=' + (srv.difficulty || 'easy'),
      'allow-cheats=' + (srv.cheats ? 'true' : 'false'),
      'max-players=' + (srv.maxPlayers || 10),
      'online-mode=' + (srv.online ? 'true' : 'false'),
      'allow-list=' + (srv.whitelist ? 'true' : 'false'),
      'server-port=' + (srv.port || 19132),
      'server-portv6=' + ((srv.port || 19132) + 1),
      'enable-lan-visibility=true',
      'view-distance=' + (srv.viewDistance || 16),
      'tick-distance=' + (srv.tickDistance || 4),
      'player-idle-timeout=30',
      'max-threads=8',
      'level-name=' + (srv.level || 'Bedrock level'),
      'level-seed=' + (srv.seed || ''),
      'default-player-permission-level=' + (srv.defaultPerm || 'member'),
      'texturepack-required=' + (forceTexture(srv) ? 'true' : 'false'),
      'content-log-file-enabled=false',
      'compression-threshold=1',
      'compression-algorithm=zlib',
      'server-authoritative-movement=server-auth',
      'player-position-acceptance-threshold=0.5',
      'player-movement-action-direction-threshold=0.85',
      'server-authoritative-block-breaking=false',
      'chat-restriction=None',
      'disable-player-interaction=false',
      'client-side-chunk-generation-enabled=true',
      'block-network-ids-are-hashes=true',
      'disable-persona=false',
      'disable-custom-skins=false',
      'server-build-radius-ratio=Disabled',
      'emit-server-telemetry=true',
      '# 世界设置（昼夜/天气/PVP/不掉落/坐标/生物/命令方块/火焰）不在这里，靠随包的行为包生效',
      '# world settings live in the bundled behaviour pack, not in this file'
    ].join('\n') + '\n';
  }

  /* permissions.json 里只有 operator；member / visitor 是默认档，不写 */
  /* permissions.json only lists operators; member / visitor are defaults */
  function perms(srv) {
    var arr = [];
    (srv.players || []).forEach(function (p) {
      if (p.role !== 'op' || !p.xuid) return;
      arr.push({ permission: 'operator', xuid: String(p.xuid) });
    });
    return JSON.stringify(arr, null, 2) + '\n';
  }
  function allowlist(srv) {
    var arr = [];
    (srv.players || []).forEach(function (p) {
      if (!p.allow) return;
      if (p.xuid) arr.push({ name: p.name, xuid: String(p.xuid) });
      else arr.push({ name: p.name });
    });
    return JSON.stringify(arr, null, 2) + '\n';
  }
  function opLevels(srv) {
    var arr = (srv.players || []).filter(function (p) { return p.role === 'op'; }).map(function (p) {
      return { name: p.name, xuid: p.xuid || '', level: p.lvl || 4 };
    });
    return JSON.stringify({ note: 'OP 等级表，服务端不读这个文件；工具箱导入时用它还原「几级 OP」', ops: arr }, null, 2) + '\n';
  }

  /* 行为包：进游戏 /scriptevent mct:settings 打开表单改世界设置 */
  /* Behaviour pack: /scriptevent mct:settings opens the world-settings form in game */
  function packScript(srv) {
    var w = srv.world || defWorld();
    var ops = (srv.players || []).filter(function (p) { return p.role === 'op'; }).map(function (p) {
      return { n: p.name, l: p.lvl || 4 };
    });
    var init = {
      dayCycle: !!w.dayCycle, weather: !!w.weather, pvp: !!w.pvp, keepInv: !!w.keepInv,
      coords: !!w.coords, mobs: !!w.mobs, cmdBlocks: !!w.cmdBlocks, fire: !!w.fire
    };
    /* 每一行都写死成字符串，生成出来就是能直接跑的文件；订阅全部套 try，某个事件改名字也不至于整包起不来 */
    /* Every line is a plain string so the output is a ready-to-run file; all subscriptions sit inside try so a renamed event cannot break the whole pack */
    return [
      '/* MC工具箱 · 世界设置（导出时自动生成，改它不如回工具箱改完再导出） */',
      'import { world, system } from "@minecraft/server";',
      'import { ModalFormData } from "@minecraft/server-ui";',
      '',
      'const PKEY = "mct.world.v1";',
      'const INIT = ' + JSON.stringify(init) + ';',
      'const OPS = ' + JSON.stringify(ops) + ';',
      '',
      'function readG() {',
      '  try {',
      '    const raw = world.getDynamicProperty(PKEY);',
      '    if (typeof raw === "string") return Object.assign({}, INIT, JSON.parse(raw));',
      '  } catch (e) { }',
      '  return Object.assign({}, INIT);',
      '}',
      'const G = readG();',
      '',
      'function cmd(c) { try { world.getDimension("overworld").runCommand(c); } catch (e) { } }',
      'function apply() {',
      '  cmd("gamerule dodaylightcycle " + !!G.dayCycle);',
      '  cmd("gamerule doweathercycle " + !!G.weather);',
      '  cmd("gamerule pvp " + !!G.pvp);',
      '  cmd("gamerule keepinventory " + !!G.keepInv);',
      '  cmd("gamerule showcoordinates " + !!G.coords);',
      '  cmd("gamerule domobspawning " + !!G.mobs);',
      '  cmd("gamerule commandblocksenabled " + !!G.cmdBlocks);',
      '  cmd("gamerule dofiretick " + !!G.fire);',
      '}',
      'function save() { try { world.setDynamicProperty(PKEY, JSON.stringify(G)); } catch (e) { } }',
      '',
      'function openForm(player) {',
      '  const f = new ModalFormData();',
      '  f.title("世界设置");',
      '  f.label(OPS.length ? "当前 OP：" + OPS.map((o) => o.n + "（" + o.l + " 级）").join("、") : "当前没有登记 OP");',
      '  f.toggle("昼夜循环", { defaultValue: !!G.dayCycle });',
      '  f.toggle("天气变化", { defaultValue: !!G.weather });',
      '  f.toggle("PVP", { defaultValue: !!G.pvp });',
      '  f.toggle("死亡不掉落", { defaultValue: !!G.keepInv });',
      '  f.toggle("显示坐标", { defaultValue: !!G.coords });',
      '  f.toggle("生物生成", { defaultValue: !!G.mobs });',
      '  f.toggle("命令方块", { defaultValue: !!G.cmdBlocks });',
      '  f.toggle("火焰蔓延", { defaultValue: !!G.fire });',
      '  f.submitButton("应用");',
      '  f.show(player).then((r) => {',
      '    if (!r || r.canceled || !r.formValues) return;',
      '    const v = r.formValues;',
      '    G.dayCycle = !!v[0]; G.weather = !!v[1]; G.pvp = !!v[2]; G.keepInv = !!v[3];',
      '    G.coords = !!v[4]; G.mobs = !!v[5]; G.cmdBlocks = !!v[6]; G.fire = !!v[7];',
      '    apply(); save();',
      '    try { player.sendMessage("§a世界设置已更新并记住"); } catch (e) { }',
      '  }).catch(() => { });',
      '}',
      '',
      '/* 世界加载完再对齐一次初始值 */',
      'try { system.runTimeout(() => apply(), 40); } catch (e) { try { system.run(() => apply()); } catch (e2) { } }',
      '',
      '/* 进服提示一句 */',
      'try {',
      '  world.afterEvents.playerSpawn.subscribe((ev) => {',
      '    if (!ev.initialSpawn) return;',
      '    try { ev.player.sendMessage("§7[世界设置] §f/scriptevent mct:settings §7打开设置面板（需要 OP）"); } catch (e) { }',
      '  });',
      '} catch (e) { }',
      '',
      '/* /scriptevent mct:settings */',
      'try {',
      '  system.afterEvents.scriptEventReceive.subscribe((ev) => {',
      '    if (ev.id !== "mct:settings") return;',
      '    const p = ev.sourceEntity;',
      '    if (!p || p.typeId !== "minecraft:player") return;',
      '    openForm(p);',
      '  }, { namespaces: ["mct"] });',
      '} catch (e) { }',
      ''
    ].join('\n');
  }

  function packManifest(srv) {
    var v = VER[srv.srvVer] || VER['126'];
    return JSON.stringify({
      format_version: 2,
      header: {
        name: 'MC工具箱 · 世界设置',
        description: '游戏内用 /scriptevent mct:settings 改世界设置（昼夜/天气/PVP/不掉落/坐标/生物/命令方块/火焰）',
        uuid: uuid4(), version: [1, 0, 0], min_engine_version: minEngine(srv)
      },
      modules: [{ type: 'script', language: 'javascript', uuid: uuid4(), version: [1, 0, 0], entry: 'scripts/main.js' }],
      dependencies: [
        { module_name: '@minecraft/server', version: v.srv },
        { module_name: '@minecraft/server-ui', version: v.ui }
      ]
    }, null, 2) + '\n';
  }
  function uuid4() {
    var s = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 3 | 8);
      return v.toString(16);
    });
    return s;
  }

  function readme(srv) {
    var v = VER[srv.srvVer] || VER['126'];
    var noX = (srv.players || []).filter(function (p) { return p.role === 'op' && !p.xuid; });
    var lines = [
      'MC工具箱 1.3.0-beta16 · 服务器配置包',
      '服务器：' + srv.name + '　端口：' + srv.port + '　世界：' + (srv.level || 'Bedrock level'),
      '',
      '一、怎么用',
      '1. 把压缩包里的所有文件和文件夹解压到服务端目录（bedrock_server 那个目录，和 bedrock_server 可执行文件放在一起）。',
      '2. 如果本地已经有一份 server.properties，先备份，再让本包里的覆盖它。',
      '3. 第一次开服会在 worlds/' + (srv.level || 'Bedrock level') + ' 下生成世界；world_behavior_packs.json 已经写好，世界设置包默认是启用的。',
      '4. 开服后进游戏，OP 输入 /scriptevent mct:settings 打开世界设置表单。',
      '',
      '二、文件说明',
      'server.properties      端口、模式、难度、视距、白名单开关等',
      'permissions.json       OP 名单（只写有 XUID 的玩家）',
      'allowlist.json         白名单（勾了「白名单」的玩家）',
      'mct-op-levels.json     「几级 OP」的记录，服务端不读，工具箱导入时用它还原',
      'behavior_packs/mct_world_settings/   游戏内世界设置行为包',
      'worlds/' + (srv.level || 'Bedrock level') + '/world_behavior_packs.json   让上面那个包在世界里默认启用',
      'mct-server-meta.json   这次导出的最低客户端版本、附加包清单（服务端不读，存档用）',
      '',
      '三、OP 名单',
      '服务端只认 operator / member / visitor 三档，「几级 OP」是工具箱里的记录，靠 mct-op-levels.json 和上面那个行为包体现（表单里能看到谁几级）。',
      'permissions.json 只接受 XUID。下面这些玩家只填了名字，等他第一次进服后，从服务端日志里找到 XUID，再加进 permissions.json：'
    ];
    if (!noX.length) lines.push('（这次没有缺 XUID 的 OP）');
    noX.forEach(function (p) {
      lines.push('  - ' + p.name + '（' + (p.lvl || 4) + ' 级 OP）→ { "permission": "operator", "xuid": "在这里填 XUID" }');
    });
    lines.push('', '四、行为包版本', '按服务端 ' + v.label + ' 生成：@minecraft/server ' + v.srv + '，@minecraft/server-ui ' + v.ui + '，min_engine_version ' + JSON.stringify(v.min) + '。');
    lines.push('开服日志如果报「找不到模块版本 / module version」，回工具箱把「服务端版本」换一档重新导出就行。');
    lines.push('', '五、最低客户端版本');
    lines.push('这次填的是 ' + (srv.minClient || '未填') + '。低于这个版本的客户端进不来：老版本碰到新方块、新实体容易崩，或者画面根本渲染不出来。');
    lines.push('落地方式：世界行为包的 manifest 里 min_engine_version 已经写成 ' + JSON.stringify(minEngine(srv)) + '，引擎版本不够的客户端加载不了这个包，等于被挡在门外。');
    lines.push('规则：只能往上调，不能往下调（防降级），可选值只有游戏真出过的版本。');
    lines.push('', '六、在游戏里加入');
    var ad = addrOf(srv);
    if (ad) {
      lines.push('地址：' + ad);
      lines.push('1. 游戏 → 游戏 → 服务器 → 添加服务器，地址填 ' + ad + '（端口就是这里写的 ' + srv.port + '）。');
      lines.push('2. 想省事就把 external_servers.txt 放到设备的 Minecraft 目录（external_servers.txt 在游戏目录根下），列表里会直接出现「' + srv.name + '」。');
      lines.push('3. 同一 WiFi 下也可以不等地址：server.properties 里 enable-lan-visibility=true，局域网里能在「好友」页直接看到。');
      lines.push('4. 公网要让别人进：路由器把 UDP ' + srv.port + ' 转发到开服这台机器，或挂内网穿透。');
    } else {
      lines.push('这次没填服务器地址，所以没生成 external_servers.txt。回工具箱「基础」里填上公网 IP 或域名再导出，就会带上地址和一键加入用的列表文件。');
    }
    lines.push('', '七、改设置', '世界设置也可以直接在游戏里改：/scriptevent mct:settings（需要 OP）。改完立刻生效，并且存在世界数据里，重启不掉。');
    var pk = srvPacks(srv);
    if (pk.length) {
      lines.push('', '八、附加包');
      lines.push('这次带了 ' + pk.length + ' 个包，已经铺进 behavior_packs / resource_packs，并在世界的启用清单里登记，开服就生效：');
      pk.forEach(function (x) {
        lines.push('  - ' + x.name + '（' + (x.kind === 'res' ? '资源' : (x.kind === 'mix' ? '资源+行为' : '行为')) + ' v' + vstr(x.version) + '，UUID ' + x.uuid + '）');
      });
      if (hasResPack(srv)) {
        lines.push('强制客户端安装资源包：' + (forceTexture(srv) ? '开着' : '关着') +
          (forceTexture(srv) ? '（server.properties 里 texturepack-required=true，玩家进服先下资源包，不装进不来）' : '（玩家可以不下）'));
      }
      lines.push('规则：同一个 UUID 只留版本最高的那个，装高版本会把旧包删掉覆盖；不允许装低版本。');
    }
    return lines.join('\n') + '\n';
  }

  /* ---------------- 附加包：读文件 / 查 UUID / 升级 ---------------- */
  /* ---------------- packs: read a file, match UUIDs, upgrade ---------------- */
  var PACK_TOTAL = 6 * 1024 * 1024;   /* base64 合计上限，超了本机存不下 */

  function packFolder(p) { return slug(p.name || 'pack').replace(/\s+/g, '_') + '-' + String(p.uuid || '').slice(0, 8); }
  function packDir(p) { return (p.kind === 'res') ? 'resource_packs/' : 'behavior_packs/'; }
  function packB64(p) {
    return (p.files || []).reduce(function (n, f) { return n + String(f.b || '').length; }, 0);
  }
  function packTotal(srv) { return srvPacks(srv).reduce(function (n, p) { return n + packB64(p); }, 0); }
  function kindLabel(k) { return t(k === 'res' ? 'packKindRes' : (k === 'mix' ? 'packKindMix' : 'packKindBeh')); }
  function pickKind(mods) {
    var res = false, beh = false;
    (mods || []).forEach(function (m) {
      var ty = String((m && m.type) || '').toLowerCase();
      if (ty === 'resources') res = true;
      else if (ty === 'data' || ty === 'script') beh = true;
    });
    return (res && beh) ? 'mix' : (res ? 'res' : 'beh');
  }

  /* 一个 .mcpack / .mcaddon 里可能有好几个包，全部读出来 */
  /* One .mcpack / .mcaddon can hold several packs; read them all */
  function readPackZip(buf) {
    return new Promise(function (res, rej) {
      if (!window.JSZip) { rej(new Error('zip engine missing')); return; }
      window.JSZip.loadAsync(buf).then(function (z) {
        var names = Object.keys(z.files);
        var roots = [];
        names.forEach(function (n) {
          if (z.files[n].dir) return;
          if (!/(^|\/)manifest\.json$/i.test(n)) return;
          roots.push(n.slice(0, n.length - 'manifest.json'.length));
        });
        /* 只留最外层：subpacks 里的 manifest 不算独立包 */
        roots = roots.filter(function (r) {
          return !roots.some(function (o) { return o !== r && o.indexOf(r) === 0; });
        });
        if (!roots.length) { rej(new Error('no-manifest')); return; }
        var jobs = roots.map(function (root) {
          return z.file(root + 'manifest.json').async('string').then(function (txt) {
            var man = JSON.parse(txt);
            var head = man.header || {};
            var uuid = String(head.uuid || '').toLowerCase();
            if (!uuid) throw new Error('no-uuid');
            var ver = Array.isArray(head.version) ? head.version.slice(0, 3).map(function (x) { return parseInt(x, 10) || 0; }) : [1, 0, 0];
            var list = names.filter(function (n) {
              if (z.files[n].dir) return false;
              if (n.indexOf(root) !== 0) return false;
              if (/(^|\/)subpacks\//i.test(n.slice(root.length))) return false;
              return true;
            });
            var files = [];
            return list.reduce(function (chain, n) {
              return chain.then(function () {
                return z.files[n].async('uint8array').then(function (u8) {
                  files.push({ p: n.slice(root.length), b: bytesToB64(u8) });
                });
              });
            }, Promise.resolve()).then(function () {
              return {
                uuid: uuid, version: ver,
                name: String(head.name || 'pack'), desc: String(head.description || ''),
                kind: pickKind(man.modules), files: files
              };
            });
          });
        });
        Promise.all(jobs).then(res, rej);
      }, rej);
    });
  }

  /* 加一个包：UUID 不冲突直接加；同 UUID 高版本替换低的；低版本一律拒绝 */
  /* Add one pack: new UUID is added, a higher version replaces the old one, downgrades are refused */
  function applyPack(srv, pack) {
    srv.packs = srv.packs || [];
    var at = -1;
    srv.packs.forEach(function (x, i) { if (String(x.uuid).toLowerCase() === pack.uuid) at = i; });
    if (at < 0) { srv.packs.push(pack); return { ok: true, why: 'new' }; }
    var old = srv.packs[at];
    var c = vcmp(pack.version, old.version);
    if (c < 0) return { ok: false, why: 'down', old: old };
    if (c === 0) return { ok: false, why: 'same', old: old };
    srv.packs[at] = pack;
    return { ok: true, why: 'up', old: old };
  }

  function importPackFiles(fileList) {
    if (!draft) return;
    var arr = Array.prototype.slice.call(fileList || []);
    if (!arr.length) return;
    var i = 0, msgs = [], bad = false;
    function flush() {
      paintTab();
      if (msgs.length) toast(msgs.join('；'), bad);
    }
    function step() {
      if (i >= arr.length) { flush(); return; }
      var f = arr[i++];
      var reader = new FileReader();
      reader.onload = function () {
        readPackZip(reader.result).then(function (packs) {
          packs.forEach(function (pk) {
            if (packTotal(draft) + packB64(pk) > PACK_TOTAL) {
              toast(t('packTooBig'), true);
              try { if (window.MCTErr) window.MCTErr.show('E06', { name: pk.name, cap: '6MB' }); } catch (e6) { }
              return;
            }
            var r = applyPack(draft, pk);
            if (r.ok && r.why === 'new') msgs.push(t('packNew').replace('%s', pk.name + ' v' + vstr(pk.version)));
            else if (r.ok && r.why === 'up') msgs.push(t('packUp').replace('%s', pk.name).replace('%s', 'v' + vstr(r.old.version)).replace('%s', 'v' + vstr(pk.version)));
            else if (r.why === 'down') { bad = true; msgs.push(t('packDown').replace('%s', r.old.name).replace('%s', 'v' + vstr(r.old.version)).replace('%s', 'v' + vstr(pk.version))); }
            else if (r.why === 'same') { bad = true; msgs.push(t('packSame').replace('%s', pk.name).replace('%s', 'v' + vstr(pk.version))); }
          });
          step();
        }).catch(function (e) {
          var m = String((e && e.message) || e);
          bad = true;
          msgs.push(m === 'no-manifest' ? t('packBad') : t('packBadFile').replace('%s', m));
          try { if (window.MCTErr) window.MCTErr.show('E07', { detail: m === 'no-manifest' ? '包内没有 manifest.json' : m }); } catch (e7) { }
          step();
        });
      };
      reader.onerror = function () { bad = true; msgs.push(t('packBadFile').replace('%s', f.name)); step(); };
      reader.readAsArrayBuffer(f);
    }
    step();
  }

  function bundle(srv) {
    var files = [];
    files.push({ path: 'server.properties', data: props(srv) });
    files.push({ path: 'permissions.json', data: perms(srv) });
    files.push({ path: 'allowlist.json', data: allowlist(srv) });
    files.push({ path: 'mct-op-levels.json', data: opLevels(srv) });
    files.push({ path: '安装说明.txt', data: readme(srv) });
    var ad = addrOf(srv);
    if (ad) files.push({ path: 'external_servers.txt', data: srv.name + '|' + ad + '\n' });
    var wdir = 'worlds/' + (srv.level || 'Bedrock level') + '/';
    var beh = [], res = [];
    if (srv.pack) {
      var man = packManifest(srv);
      var id = JSON.parse(man).header.uuid;
      files.push({ path: 'behavior_packs/mct_world_settings/manifest.json', data: man });
      files.push({ path: 'behavior_packs/mct_world_settings/scripts/main.js', data: packScript(srv) });
      files.push({ path: 'behavior_packs/mct_world_settings/pack_icon.png', data: b64ToBytes(PACK_ICON) });
      beh.push({ pack_id: id, version: [1, 0, 0] });
    }
    /* 自己导入的包：原样铺进 behavior_packs / resource_packs，并在世界里默认启用 */
    /* Imported packs go into behavior_packs / resource_packs untouched and are enabled in the world */
    srvPacks(srv).forEach(function (p) {
      var folder = packDir(p) + packFolder(p) + '/';
      (p.files || []).forEach(function (f) {
        files.push({ path: folder + String(f.p).replace(/^\/+/, ''), data: b64ToBytes(f.b) });
      });
      var ent = { pack_id: p.uuid, version: p.version };
      if (p.kind === 'beh' || p.kind === 'mix') beh.push(ent);
      if (p.kind === 'res' || p.kind === 'mix') res.push(ent);
    });
    if (beh.length) files.push({ path: wdir + 'world_behavior_packs.json', data: JSON.stringify(beh, null, 2) + '\n' });
    if (res.length) files.push({ path: wdir + 'world_resource_packs.json', data: JSON.stringify(res, null, 2) + '\n' });
    files.push({
      path: 'mct-server-meta.json', data: JSON.stringify({
        schemaVersion: 1, name: srv.name, minClient: srv.minClient || '', forcePacks: forceTexture(srv),
        packs: srvPacks(srv).map(function (p) {
          return { uuid: p.uuid, version: p.version, kind: p.kind, name: p.name };
        })
      }, null, 2) + '\n'
    });
    return files;
  }

  /* ---------------- zip / 保存 ---------------- */
  /* ---------------- zip / save ---------------- */
  function b64ToBytes(b64) {
    var bin = atob(b64), n = bin.length, u8 = new Uint8Array(n);
    for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }
  function bytesToB64(u8) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }
  function buildZip(files) {
    return new Promise(function (res, rej) {
      try {
        if (window.JSZip) {
          var z = new window.JSZip();
          files.forEach(function (f) { z.file(f.path, f.data); });
          z.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 9 } }).then(res, rej);
          return;
        }
        if (window.fflate && window.fflate.zipSync) {
          var obj = {};
          files.forEach(function (f) {
            obj[f.path] = typeof f.data === 'string' ? new TextEncoder().encode(f.data) : f.data;
          });
          res(new Blob([window.fflate.zipSync(obj, { level: 9 })], { type: 'application/zip' }));
          return;
        }
        rej(new Error('zip engine missing'));
      } catch (e) { rej(e); }
    });
  }
  /* 文件名：中文留着，只去掉路径里不能用的字符（zip 与安卓保存都认 UTF-8） */
  /* File name: keep Chinese, drop only characters a path cannot hold (both zip and Android saving take UTF-8) */
  function slug(s) {
    var a = String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^[.\-\s]+|[.\-\s]+$/g, '');
    if (!a) a = 'server';
    return a.slice(0, 40);
  }
  function saveBlob(name, blob, done) {
    function fallback() {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name; a.rel = 'noopener'; a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(function () {
        try { document.body.removeChild(a); } catch (e) { }
        URL.revokeObjectURL(url);
      }, 4000);
      toast(t('downloaded') + name);
      if (done) done(name);
    }
    if (window.AndroidBridge && window.AndroidBridge.saveBinary) {
      blob.arrayBuffer().then(function (buf) {
        var p = window.AndroidBridge.saveBinary(name, bytesToB64(new Uint8Array(buf)));
        if (String(p).indexOf('ERR') === 0) {
          toast('保存失败：' + p, true);
          try { if (window.MCTErr) window.MCTErr.save(p); } catch (e8) { }
        }
        else { toast(t('savedTo') + p); if (done) done(p); }
      }).catch(function () { fallback(); });
      return;
    }
    fallback();
  }

  /* ---------------- 面板 ---------------- */
  /* ---------------- the panel ---------------- */
  var CSS = '' +
    '*{box-sizing:border-box}' +
    '.sfab{display:flex;align-items:center;gap:6px;padding:10px 14px;border-radius:999px;' +
    'border:1px solid var(--line,#2c3340);background:var(--panel,#151a22);color:var(--fg,#e8edf5);' +
    'font:13px/1 system-ui,-apple-system,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.28);cursor:pointer}' +
    '.sfab b{font:600 13px/1 ui-monospace,Menlo,Consolas,monospace;color:#7fd0a8;letter-spacing:.5px}' +
    '.smask{position:fixed;inset:0;z-index:2147483060;background:var(--bg,#0b0f15);display:none;' +
    'flex-direction:column;color:var(--fg,#e8edf5);font:13px/1.55 system-ui,-apple-system,sans-serif}' +
    '.smask.on{display:flex}' +
    '.shead{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:11px 12px;' +
    'border-bottom:1px solid var(--line2,#2c3340);background:var(--panel3,#161d27);' +
    'padding-top:calc(11px + env(safe-area-inset-top,0px))}' +
    '.shead b{font-size:14px}' +
    '.shead .tag{font:11px/1 ui-monospace,Menlo,Consolas,monospace;padding:3px 7px;border-radius:6px;' +
    'background:rgba(31,194,172,.16);color:var(--dir,#9dc0ff);border:1px solid rgba(31,194,172,.32)}' +
    '.shead .sp{flex:1 1 auto}' +
    '.shead button{border:1px solid var(--line2,#2c3340);background:transparent;color:var(--fg2,#c7d0dd);' +
    'border-radius:8px;padding:7px 12px;font:12px/1 system-ui,sans-serif;cursor:pointer}' +
    '.sbody{flex:1 1 auto;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 12px 90px}' +
    '.sbody.wide{max-width:860px;margin:0 auto;width:100%}' +
    '.card{border:1px solid var(--line2,#2c3340);border-radius:12px;background:var(--panel,#121821);padding:12px;margin:0 0 10px}' +
    '.card h3{margin:0 0 4px;font-size:15px}' +
    '.card .meta{color:var(--sub,#93a0b4);font-size:12px;margin:0 0 10px;word-break:break-all}' +
    '.card .row{display:flex;gap:8px;flex-wrap:wrap}' +
    '.btn{border:1px solid var(--line2,#2c3340);background:var(--panel3,#161d27);color:var(--fg2,#c7d0dd);' +
    'border-radius:9px;padding:8px 12px;font:12.5px/1 system-ui,sans-serif;cursor:pointer}' +
    '.btn.pri{border-color:var(--primary,#2f7df6);background:var(--primary,#2f7df6);color:#fff;font-weight:600}' +
    '.btn.ok{border-color:#2f8f6a;background:rgba(47,143,106,.18);color:#8fe0bb}' +
    '.btn.dan{border-color:#8a3b3b;background:rgba(138,59,59,.16);color:#ff9a9a}' +
    '.btn:active{transform:scale(.98)}' +
    '.empty{border:1px dashed var(--line2,#3a4353);border-radius:12px;padding:18px 14px;text-align:center;color:var(--sub,#93a0b4)}' +
    '.empty b{display:block;color:var(--fg,#e8edf5);font-size:14px;margin-bottom:6px}' +
    '.empty p{margin:0 0 12px;font-size:12.5px;line-height:1.6}' +
    '.tabs{display:flex;gap:6px;margin:0 0 12px}' +
    '.tabs button{flex:1 1 0;border:1px solid var(--line2,#2c3340);background:var(--panel,#121821);color:var(--sub,#93a0b4);' +
    'border-radius:9px;padding:9px 4px;font:12.5px/1 system-ui,sans-serif;cursor:pointer}' +
    '.tabs button.on{color:#fff;border-color:var(--primary,#2f7df6);background:rgba(31,194,172,.18)}' +
    '.fld{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.05)}' +
    '.fld:last-child{border-bottom:0}' +
    '.fld.col{flex-direction:column;align-items:stretch;gap:5px}' +
    '.fld.col label{flex:0 0 auto}' +
    '.fld label{flex:0 0 110px;color:var(--fg2,#c7d0dd);font-size:12.5px}' +
    '.fld .hint{flex:0 0 auto;color:var(--muted,#6f7b8c);font-size:11.5px}' +
    '.fld input[type=text],.fld input[type=number],.fld select{flex:1 1 auto;min-width:0;' +
    'border:1px solid var(--line2,#2c3340);background:var(--panel3,#161d27);color:inherit;' +
    'border-radius:8px;padding:7px 10px;font:12.5px/1.3 system-ui,sans-serif;outline:0}' +
    '.fld input:focus,.fld select:focus{border-color:var(--primary,#2f7df6)}' +
    '.sw{position:relative;flex:0 0 auto;margin-left:auto;width:46px;height:26px;border-radius:999px;background:#2a3242;' +
    'border:1px solid var(--line2,#2c3340);cursor:pointer;transition:background .15s}' +
    '.sw::after{content:"";position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;' +
    'background:var(--sub,#8b97a8);transition:left .15s,background .15s}' +
    '.sw.on{background:rgba(31,194,172,.32);border-color:var(--primary,#2f7df6)}' +
    '.sw.on::after{left:22px;background:#5b9cff}' +
    '.prow{display:flex;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.05);flex-wrap:wrap}' +
    '.prow:last-child{border-bottom:0}' +
    '.prow .who{flex:1 1 120px;min-width:110px}' +
    '.prow .who i{display:block;font-style:normal;color:var(--muted,#6f7b8c);font-size:11px;word-break:break-all}' +
    '.prow select{border:1px solid var(--line2,#2c3340);background:var(--panel3,#161d27);color:inherit;' +
    'border-radius:8px;padding:7px 8px;font:12px/1 system-ui,sans-serif}' +
    '.prow .wl{display:flex;align-items:center;gap:5px;font-size:11.5px;color:var(--sub,#93a0b4)}' +
    '.prow .x{flex:0 0 auto;border:1px solid #8a3b3b;background:transparent;color:#ff9a9a;border-radius:8px;' +
    'width:30px;height:30px;font-size:14px;line-height:1;cursor:pointer}' +
    '.note{color:var(--sub,#93a0b4);font-size:12px;line-height:1.65;margin:8px 0 0}' +
    '.stat{display:flex;gap:10px;margin:0 0 10px;flex-wrap:wrap}' +
    '.stat span{border:1px solid var(--line2,#2c3340);border-radius:8px;padding:5px 9px;font-size:12px;color:var(--fg2,#c7d0dd)}' +
    '.stat b{color:#7fd0a8}' +
    '.acts{position:fixed;left:0;right:0;bottom:0;display:flex;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px));' +
    'background:var(--panel3,#161d27);border-top:1px solid var(--line2,#2c3340);z-index:2}' +
    '.acts .btn{flex:1 1 0;padding:11px 6px;text-align:center}' +
    '.toast{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);background:var(--primary,#2f7df6);color:#fff;' +
    'padding:9px 14px;border-radius:10px;font:12.5px/1.4 system-ui,sans-serif;opacity:0;pointer-events:none;' +
    'transition:opacity .18s;max-width:82vw;text-align:center;z-index:5}' +
    '.toast.on{opacity:1}' +
    '.toast.bad{background:#c0392b}' +
    '@media(max-width:600px){.fld label{flex:0 0 92px}.sfab{padding:9px 12px;font-size:12px}}';

  var host = document.createElement('div');
  host.id = 'mctSrvHost';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  root.innerHTML = '<style>' + CSS + '</style>' +
    '<button class="sfab" id="sfab" type="button"><b>&#9635;</b><span></span></button>' +
    '<div class="smask" id="smask">' +
    '<div class="shead"><button id="sback" type="button" style="display:none"></button><b id="stitle"></b>' +
    '<span class="tag" id="stag">srv</span><span class="sp"></span>' +
    '<button id="sx" type="button"></button></div>' +
    '<div class="sbody wide" id="sbody"></div>' +
    '<div class="acts" id="sacts" style="display:none"></div>' +
    '<div class="toast" id="stoast"></div>' +
    '<input type="file" id="packFile" accept=".mcpack,.mcaddon,application/zip" multiple style="display:none">' +
    '</div>';

  var $r = function (id) { return root.getElementById(id); };
  var fab = $r('sfab'), mask = $r('smask'), body = $r('sbody'), acts = $r('sacts'), toastEl = $r('stoast');
  var view = 'list', cur = null, tab = 'basic', openFlag = false, draft = null;

  function toast(msg, bad) {
    toastEl.textContent = msg;
    toastEl.className = 'toast on' + (bad ? ' bad' : '');
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(function () { toastEl.className = 'toast' + (bad ? ' bad' : ''); }, 2600);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------- 列表 ---------------- */
  /* ---------------- list view ---------------- */
  function renderList() {
    view = 'list'; cur = null; draft = null;
    $r('stitle').textContent = t('title');
    $r('stag').textContent = DB.list.length + ' srv';
    $r('sback').style.display = 'none';
    acts.style.display = 'none';
    var html = '<button class="btn pri" id="snew" type="button" style="width:100%;margin:0 0 12px">+ ' + esc(t('newSrv')) + '</button>';
    if (!DB.list.length) {
      html += '<div class="empty"><b>' + esc(t('empty')) + '</b><p>' + esc(t('emptyHint')) + '</p></div>';
    } else {
      DB.list.forEach(function (s) {
        var opN = (s.players || []).filter(function (p) { return p.role === 'op'; }).length;
        html += '<div class="card" data-id="' + esc(s.id) + '">' +
          '<h3>' + esc(s.name) + '</h3>' +
          '<div class="meta">' + (s.host ? esc(addrOf(s)) : esc(s.port) + ' ' + esc(t('portUnit'))) + ' · ' + esc(t(s.gamemode)) + ' · ' + esc(t(s.difficulty)) +
          ' · ' + (s.players || []).length + ' 玩家 / ' + opN + '\u00a0' + esc(t('statOp')) +
          (s.pack ? ' · 世界设置包' : '') +
          (s.minClient ? ' · 最低 ' + esc(s.minClient) + '+' : '') +
          (srvPacks(s).length ? ' · ' + srvPacks(s).length + ' ' + esc(t('packCount')) : '') + '</div>' +
          '<div class="row">' +
          '<button class="btn" data-act="edit" type="button">' + esc(t('edit')) + '</button>' +
          '<button class="btn ok" data-act="export" type="button">' + esc(t('exportShort')) + '</button>' +
          '<button class="btn" data-act="addr" type="button"' + (s.host ? '' : ' disabled') + '>' + esc(t('addrShort')) + '</button>' +
          '<button class="btn" data-act="sim" type="button">' + esc(t('simBtn')) + '</button>' +
          '<button class="btn" data-act="reg" type="button">' + esc(t('reg')) + '</button>' +
          '<button class="btn" data-act="dup" type="button">' + esc(t('dup')) + '</button>' +
          '<button class="btn dan" data-act="del" type="button">' + esc(t('del')) + '</button>' +
          '</div></div>';
      });
    }
    body.innerHTML = html;
    body.scrollTop = 0;
  }

  /* ---------------- 编辑 ---------------- */
  /* ---------------- edit view ---------------- */
  function renderEdit(id, goTab) {
    var s = byId(id);
    if (!s) { renderList(); return; }
    view = 'edit'; cur = id;
    draft = JSON.parse(JSON.stringify(s));
    tab = goTab || tab || 'basic';
    $r('stitle').textContent = s.name;
    $r('stag').textContent = s.port + ' ' + t('portUnit');
    $r('sback').style.display = '';
    $r('sback').textContent = '\u2190 ' + t('back');
    acts.style.display = '';
    acts.innerHTML =
      '<button class="btn" data-act="save" type="button">' + esc(t('save')) + '</button>' +
      '<button class="btn pri" data-act="saveExport" type="button">' + esc(t('saveExport')) + '</button>' +
      '<button class="btn" data-act="import" type="button">' + esc(t('import')) + '</button>';
    paintTab();
  }
  function paintTab() {
    if (!draft) return;
    var s = draft;
    var tabs = '<div class="tabs">' +
      ['basic', 'players', 'world', 'packs'].map(function (k) {
        return '<button data-tab="' + k + '" type="button" class="' + (tab === k ? 'on' : '') + '">' + esc(t(k)) + '</button>';
      }).join('') + '</div>';
    var h = tabs;
    if (tab === 'basic') h += panelBasic(s);
    else if (tab === 'players') h += panelPlayers(s);
    else if (tab === 'packs') h += panelPacks(s);
    else h += panelWorld(s);
    body.innerHTML = h;
    body.scrollTop = 0;
  }

  function row(label, inner, hint) {
    return '<div class="fld"><label>' + esc(label) + '</label>' + inner +
      (hint ? '<span class="hint">' + esc(hint) + '</span>' : '') + '</div>';
  }
  function input(f, val, type) {
    return '<input type="' + (type || 'text') + '" data-f="' + f + '" value="' + esc(val) + '">';
  }
  function rowCol(label, inner, hint) {
    return '<div class="fld col"><label>' + esc(label) + '</label>' + inner +
      (hint ? '<span class="hint" style="flex:0 0 auto">' + esc(hint) + '</span>' : '') + '</div>';
  }
  function select(f, val, opts) {
    return '<select data-f="' + f + '">' + opts.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(val) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select>';
  }
  function sw(f, on) { return '<div class="sw' + (on ? ' on' : '') + '" data-sw="' + f + '" role="switch"></div>'; }

  /* 最低版本的下限：已保存的值与服务端档位取大，两个都不能破 */
  /* Floor for the min client version: the larger of the saved value and the server tier */
  function minClientFloor(s) {
    var floor = (byId(s.id) || {}).minClient || '';
    var tier = vstr((VER[s.srvVer] || VER['126']).min);
    if (vcmp(tier, floor) > 0) floor = tier;
    return floor;
  }

  function minClientSelect(s) {
    var locked = minClientFloor(s);
    var html = '';
    if (!s.minClient) html += '<option value="" selected>' + esc(t('fMinClientPh')) + '</option>';
    CLIENT_VERS.forEach(function (v) {
      var dis = locked && vcmp(v, locked) < 0;
      html += '<option value="' + esc(v) + '"' + (String(s.minClient) === v ? ' selected' : '') + (dis ? ' disabled' : '') + '>' +
        esc(v + (dis ? ' · ' + t('minLocked') : '')) + '</option>';
    });
    return '<select data-f="minClient">' + html + '</select>';
  }

  function panelBasic(s) {
    return '<div class="card">' +
      row(t('fName'), input('name', s.name)) +
      rowCol(t('fHost'), input('host', s.host || ''), t('fHostPh')) +
      row(t('fPort'), input('port', s.port, 'number'), '1024–65535') +
      rowCol(t('fMinClient'), minClientSelect(s), t('minClientHint') + (minClientFloor(s) ? '；' + t('minFloor').replace('%s', minClientFloor(s)) : '')) +
      row(t('fMax'), input('maxPlayers', s.maxPlayers, 'number'), '1–100') +
      row(t('fMode'), select('gamemode', s.gamemode, [['survival', t('survival')], ['creative', t('creative')], ['adventure', t('adventure')]])) +
      row(t('fDiff'), select('difficulty', s.difficulty, [['peaceful', t('peaceful')], ['easy', t('easy')], ['normal', t('normal')], ['hard', t('hard')]])) +
      row(t('fDefPerm'), select('defaultPerm', s.defaultPerm, [['member', t('member')], ['visitor', t('visitor')]])) +
      row(t('fLevel'), input('level', s.level)) +
      row(t('fSeed'), input('seed', s.seed)) +
      row(t('fView'), input('viewDistance', s.viewDistance, 'number'), '4–32') +
      row(t('fTick'), input('tickDistance', s.tickDistance, 'number'), '4–12') +
      row(t('fOnline'), sw('online', s.online)) +
      row(t('fCheats'), sw('cheats', s.cheats)) +
      row(t('fWhite'), sw('whitelist', s.whitelist)) +
      '</div>' +
      '<p class="note">' + esc(t('over')) + '</p>' +
      '<p class="note" id="regstat" style="margin-top:6px">' + esc(regStatusText()) + '</p>';
  }

  var ROLES = [['op4', 'lv4'], ['op3', 'lv3'], ['op2', 'lv2'], ['op1', 'lv1'], ['member', 'member'], ['visitor', 'visitor']];
  function roleVal(p) {
    if (p.role === 'op') return 'op' + (p.lvl || 4);
    return p.role || 'member';
  }
  function setRole(p, v) {
    if (v.indexOf('op') === 0) { p.role = 'op'; p.lvl = parseInt(v.slice(2), 10) || 4; }
    else { p.role = v; p.lvl = 0; }
  }

  function panelPlayers(s) {
    var ps = s.players || [];
    var nOp = ps.filter(function (p) { return p.role === 'op'; }).length;
    var nMem = ps.filter(function (p) { return p.role === 'member'; }).length;
    var nVis = ps.filter(function (p) { return p.role === 'visitor'; }).length;
    var h = '<div class="stat"><span>' + esc(t('statOp')) + ' <b>' + nOp + '</b></span>' +
      '<span>' + esc(t('statMem')) + ' <b>' + nMem + '</b></span>' +
      '<span>' + esc(t('statVis')) + ' <b>' + nVis + '</b></span></div>';
    h += '<div class="card"><h3 style="font-size:13px">' + esc(t('addPlayer')) + '</h3>' +
      '<div class="fld"><label>' + esc(t('pName')) + '</label><input type="text" id="newName" placeholder="Steve"></div>' +
      '<div class="fld"><label>' + esc(t('pXuid')) + '</label><input type="text" id="newXuid" placeholder="2535400000000000"></div>' +
      '<div class="fld"><label>' + esc(t('pRole')) + '</label>' +
      '<select id="newRole">' + ROLES.map(function (r) {
        return '<option value="' + r[0] + '"' + (r[0] === 'member' ? ' selected' : '') + '>' + esc(t(r[1])) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="row" style="margin-top:10px"><button class="btn pri" data-act="addP" type="button" style="width:100%">+ ' + esc(t('addPlayer')) + '</button></div>' +
      '</div>';
    h += '<div class="card">';
    if (!ps.length) h += '<p class="note">' + esc(t('noPlayers')) + '</p>';
    ps.forEach(function (p, i) {
      h += '<div class="prow" data-i="' + i + '">' +
        '<div class="who">' + esc(p.name) + '<i>' + (p.xuid ? 'XUID ' + esc(p.xuid) : esc(t('noXuid'))) + '</i></div>' +
        '<select data-prole="' + i + '">' + ROLES.map(function (r) {
          return '<option value="' + r[0] + '"' + (roleVal(p) === r[0] ? ' selected' : '') + '>' + esc(t(r[1])) + '</option>';
        }).join('') + '</select>' +
        '<label class="wl"><input type="checkbox" data-pallow="' + i + '"' + (p.allow ? ' checked' : '') + '>' + esc(t('allow')) + '</label>' +
        '<button class="x" data-pdel="' + i + '" type="button">\u00d7</button>' +
        '</div>';
    });
    h += '</div><p class="note">' + esc(t('roleNote')) + '<br>' + esc(t('xuidNote')) + '</p>';
    return h;
  }

  function panelWorld(s) {
    var w = s.world || defWorld();
    var keys = [['dayCycle', 'dayCycle'], ['weather', 'weather'], ['pvp', 'pvp'], ['keepInv', 'keepInv'],
      ['coords', 'coords'], ['mobs', 'mobs'], ['cmdBlocks', 'cmdBlocks'], ['fire', 'fire']];
    var h = '<div class="card">' + keys.map(function (k) {
      return row(t(k[1]), sw('w.' + k[0], w[k[0]]));
    }).join('') + '</div>';
    h += '<div class="card"><h3 style="font-size:13px">' + esc(t('packTitle')) + '</h3>' +
      row(t('packRow'), sw('pack', s.pack)) +
      row(t('srvVer'), select('srvVer', s.srvVer, Object.keys(VER).map(function (k) { return [k, VER[k].label]; }))) +
      '<p class="note">' + esc(t('packNote')) + '</p></div>';
    return h;
  }

  function panelPacks(s) {
    var ps = srvPacks(s);
    var h = '<div class="card">' +
      row(t('forcePack'), sw('forcePacks', s.forcePacks !== false)) +
      '<p class="note">' + esc(t('forcePackNote')) + '</p></div>';
    h += '<div class="card">' +
      '<div class="row"><button class="btn pri" data-act="packPick" type="button" style="width:100%">+ ' + esc(t('packImport')) + '</button></div>' +
      '<p class="note" style="margin-top:8px">' + esc(t('packOnly')) + '</p>';
    if (!ps.length) h += '<p class="note">' + esc(t('packEmpty')) + '</p>';
    ps.forEach(function (p, i) {
      h += '<div class="prow" data-pk="' + i + '">' +
        '<div class="who">' + esc(p.name) +
        '<i>' + esc(kindLabel(p.kind)) + ' · v' + esc(vstr(p.version)) + ' · ' + Math.max(1, Math.round(packB64(p) / 1024)) + ' KB</i></div>' +
        '<button class="x" data-packdel="' + i + '" type="button">\u00d7</button></div>';
    });
    h += '</div><p class="note">' + esc(t('packRule')) + '<br>' + esc(t('packNote2')) + '</p>';
    return h;
  }

  /* ---------------- 事件 ---------------- */
  /* ---------------- wiring ---------------- */
  function bindCommon() {
    body.addEventListener('click', function (e) {
      var el = e.target;
      var sw2 = el.closest ? el.closest('[data-sw]') : null;
      if (sw2) {
        var f = sw2.getAttribute('data-sw');
        if (!draft) return;
        var on = sw2.classList.toggle('on');
        setField(draft, f, on);
        return;
      }
      var tabBtn = el.closest ? el.closest('[data-tab]') : null;
      if (tabBtn) { tab = tabBtn.getAttribute('data-tab'); paintTab(); return; }
      var act = el.closest ? el.closest('[data-act]') : null;
      if (act) { doAct(act.getAttribute('data-act'), act); return; }
      var pdel = el.closest ? el.closest('[data-packdel]') : null;
      if (pdel) {
        if (!draft) return;
        var pi = parseInt(pdel.getAttribute('data-packdel'), 10);
        var pk = (draft.packs || [])[pi];
        if (!pk) return;
        if (!confirm(t('packConfirmDel').replace('%s', pk.name))) return;
        draft.packs.splice(pi, 1);
        paintTab();
        toast(t('packDelOk').replace('%s', pk.name));
        return;
      }
      var del = el.closest ? el.closest('[data-pdel]') : null;
      if (del) {
        if (!draft) return;
        draft.players.splice(parseInt(del.getAttribute('data-pdel'), 10), 1);
        paintTab(); return;
      }
    });
    body.addEventListener('input', function (e) {
      var el = e.target;
      if (!draft) return;
      if (el.getAttribute && el.getAttribute('data-f')) {
        var f = el.getAttribute('data-f');
        var v = el.value;
        if (/^(port|maxPlayers|viewDistance|tickDistance)$/.test(f)) v = parseInt(v, 10);
        setField(draft, f, v);
        if (f === 'name') { $r('stitle').textContent = String(v || '').trim() || t('newSrv'); }
        if (f === 'port') { $r('stag').textContent = (parseInt(v, 10) || 19132) + ' ' + t('portUnit'); }
      }
    });
    body.addEventListener('change', function (e) {
      var el = e.target;
      if (!draft) return;
      if (el.getAttribute && el.getAttribute('data-prole') != null) {
        var i = parseInt(el.getAttribute('data-prole'), 10);
        setRole(draft.players[i], el.value);
        paintTab(); return;
      }
      if (el.getAttribute && el.getAttribute('data-pallow') != null) {
        var j = parseInt(el.getAttribute('data-pallow'), 10);
        draft.players[j].allow = !!el.checked; return;
      }
      if (el.getAttribute && el.getAttribute('data-f')) {
        var f = el.getAttribute('data-f');
        /* 下拉框和「输完才触发」的输入都走这里（textarea / select） */
        /* Dropdowns and late-firing inputs land here (select) */
        var v = el.value;
        if (/^(port|maxPlayers|viewDistance|tickDistance)$/.test(f)) v = parseInt(v, 10);
        setField(draft, f, v);
      }
    });
    acts.addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('[data-act]') : null;
      if (a) doAct(a.getAttribute('data-act'), a);
    });
  }
  function setField(obj, f, v) {
    if (f.indexOf('w.') === 0) { obj.world = obj.world || defWorld(); obj.world[f.slice(2)] = v; }
    else obj[f] = v;
  }

  function doAct(act, el) {
    var card = el.closest ? el.closest('[data-id]') : null;
    if (act === 'edit' && card) { renderEdit(card.getAttribute('data-id'), 'basic'); return; }
    if (act === 'export' && card) { exportIt(card.getAttribute('data-id')); return; }
    if (act === 'dup' && card) {
      var src = byId(card.getAttribute('data-id'));
      if (!src) return;
      var c = JSON.parse(JSON.stringify(src));
      c.id = uid(); c.name = freeName(src.name + ' · ' + t('dupName')); c.at = Date.now(); c.up = Date.now();
      DB.list.push(c); saveDB(); renderList(); toast(t('saved')); return;
    }
    if (act === 'del' && card) {
      var s = byId(card.getAttribute('data-id'));
      if (!s) return;
      if (!confirm(t('confirmDel').replace('%s', s.name))) return;
      DB.list = DB.list.filter(function (x) { return x.id !== s.id; });
      saveDB(); renderList(); toast(t('deleted')); return;
    }
    if (act === 'addr' && card) {
      var s1 = byId(card.getAttribute('data-id'));
      var a1 = addrOf(s1);
      if (!a1) { toast(t('needHost'), true); return; }
      copyText(a1).then(function () { toast(t('copied') + a1); }, function () { toast(a1); });
      return;
    }
    if (act === 'sim' && card) {
      if (window.MCTBdsSim && window.MCTBdsSim.open) window.MCTBdsSim.open(card.getAttribute('data-id'));
      else toast('BDS 模拟器没加载', true);
      return;
    }
    if (act === 'reg' && card) { regRequest(card.getAttribute('data-id')); return; }
    if (act === 'save') { saveDraft(false); return; }
    if (act === 'saveExport') { saveDraft(true); return; }
    if (act === 'import') { importDialog(); return; }
    if (act === 'addP') { addPlayer(); return; }
    if (act === 'packPick') { var inp = $r('packFile'); if (inp) inp.click(); return; }
    if (act === 'newSrv' || act === 'new') { createNew(); return; }
  }

  function createNew() {
    var s = defSrv();
    s.name = freeName('我的服务器 ' + (DB.list.length + 1));
    DB.list.push(s); saveDB();
    renderEdit(s.id, 'basic');
  }

  function addPlayer() {
    if (!draft) return;
    var n = ($r('newName') || {}).value;
    n = String(n || '').trim();
    if (!/^[^\s]{2,16}$/.test(n)) { toast(t('badName'), true); return; }
    var x = String((($r('newXuid') || {}).value) || '').trim();
    var roleSel = $r('newRole');
    var p = { name: n, xuid: x, role: 'member', lvl: 0, allow: true, note: '' };
    setRole(p, roleSel ? roleSel.value : 'member');
    draft.players = draft.players || [];
    draft.players.push(p);
    paintTab();
  }

  function saveDraft(thenExport) {
    if (!draft) return;
    if (!String(draft.name || '').trim()) { toast(t('needName'), true); return; }
    var port = parseInt(draft.port, 10);
    if (!(port >= 1024 && port <= 65535)) { toast(t('badPort'), true); return; }
    var mx = parseInt(draft.maxPlayers, 10);
    if (!(mx >= 1 && mx <= 100)) { toast(t('badMax'), true); return; }
    if (!draft.minClient) { toast(t('needMin'), true); return; }
    var floor = minClientFloor(draft);
    if (floor && vcmp(draft.minClient, floor) < 0) { toast(t('minLower').replace('%s', floor), true); return; }
    var who = nameTaken(draft.name, draft.id);
    if (who) { toast(t('nameTaken').replace('%s', String(draft.name).trim()), true); return; }
    var reg = regFind(draft.name, true);
    if (reg) { toast(t('regHit').replace('%s', String(draft.name).trim()).replace('%s', reg.owner || '?'), true); return; }
    draft.port = port; draft.maxPlayers = mx;
    var pbusy = portTaken(port, draft.id);
    draft.up = Date.now();
    var real = byId(draft.id);
    if (real) { Object.keys(draft).forEach(function (k) { real[k] = draft[k]; }); }
    saveDB();
    $r('stitle').textContent = draft.name;
    $r('stag').textContent = draft.port + ' ' + t('portUnit');
    toast(t('saved'));
    if (pbusy) toast(t('portTaken').replace('%s', port).replace('%s', pbusy.name));
    if (thenExport) exportIt(draft.id);
  }

  function regRequest(id) {
    var s = byId(id);
    if (!s) return;
    if (!s.host) { toast(t('needHost'), true); return; }
    var hit = regFind(s.name, true);
    if (hit) { toast(t('regHit').replace('%s', s.name).replace('%s', hit.owner || '?'), true); return; }
    var body = {
      schemaVersion: 1, name: s.name, host: s.host, port: parseInt(s.port, 10),
      gamemode: s.gamemode, owner: owner(), at: new Date().toISOString().slice(0, 10),
      note: 'add this object to registry/list.json -> servers[]'
    };
    var txt = JSON.stringify(body, null, 2) + '\n';
    var fname = slug(s.name) + '-注册申请.json';
    var blob = new Blob([txt], { type: 'application/json' });
    saveBlob(fname, blob, function () { toast(t('regSaved') + fname); });
    toast(t('regNote'));
  }

  function exportIt(id) {
    var s = byId(id);
    if (!s) return;
    var files = bundle(s);
    var folder = slug(s.name) + '-server/';
    files.forEach(function (f) { f.path = folder + f.path; });
    var name = folder.replace(/\/$/, '') + '.zip';
    buildZip(files).then(function (blob) {
      saveBlob(name, blob);
      toast(t('exported') + name);
    }).catch(function (e) {
      toast(t('zipFail') + (e && e.message ? e.message : e), true);
      try { if (window.MCTErr) window.MCTErr.save(e); } catch (e2) { }
    });
  }

  /* 导入：粘 server.properties / permissions.json / allowlist.json 任一 */
  /* Import: paste any of server.properties, permissions.json, allowlist.json */
  function importDialog() {
    body.innerHTML = '<div class="card"><h3 style="font-size:14px">' + esc(t('importTitle')) + '</h3>' +
      '<p class="note" style="margin-top:0">' + esc(t('importHint')) + '</p>' +
      '<textarea id="impText" style="width:100%;min-height:180px;border:1px solid var(--line2,#2c3340);' +
      'background:var(--panel3,#161d27);color:inherit;border-radius:8px;padding:10px;font:12px/1.5 ui-monospace,Menlo,monospace"></textarea>' +
      '<div class="row" style="margin-top:10px"><button class="btn pri" data-act="impGo" type="button" style="flex:1 1 0">' + esc(t('importGo')) + '</button>' +
      '<button class="btn" data-act="impCancel" type="button">' + esc(t('importCancel')) + '</button></div></div>';
    body.addEventListener('click', function once(e) {
      var a = e.target.closest ? e.target.closest('[data-act]') : null;
      if (!a) return;
      var act = a.getAttribute('data-act');
      if (act === 'impCancel') { body.removeEventListener('click', once); paintTab(); return; }
      if (act === 'impGo') {
        body.removeEventListener('click', once);
        var txt = ($r('impText') || {}).value || '';
        if (!txt.trim()) { toast(t('pastedEmpty'), true); return; }
        var ok = applyImport(txt);
        if (ok) { toast(t('importedOk')); paintTab(); } else { toast(t('importFail'), true); paintTab(); }
      }
    });
  }

  function applyImport(txt) {
    if (!draft) return false;
    var s = txt.trim(), done = false;
    if (s.charAt(0) === '[') {
      try {
        var arr = JSON.parse(s);
        if (!Array.isArray(arr)) return false;
        var opX = {}, allowX = {}, allowN = {};
        arr.forEach(function (o) {
          if (!o || typeof o !== 'object') return;
          if (o.permission === 'operator' && o.xuid) opX[o.xuid] = 1;
          if (o.name) allowN[o.name] = 1;
          if (o.xuid) allowX[o.xuid] = 1;
        });
        draft.players = draft.players || [];
        var have = {};
        draft.players.forEach(function (p) { have[p.name] = p; });
        Object.keys(allowN).forEach(function (n) {
          if (!have[n]) draft.players.push({ name: n, xuid: '', role: 'member', lvl: 0, allow: true, note: '' });
          have[n] = have[n] || {};
        });
        /* 有 XUID 的 OP 按 XUID 找同名玩家，找不到就先用 XUID 当名字占位 */
        Object.keys(opX).forEach(function (x) {
          var hit = null;
          draft.players.forEach(function (p) { if (p.xuid === x) hit = p; });
          if (!hit) { hit = { name: 'XUID ' + x, xuid: x, role: 'op', lvl: 4, allow: false, note: '' }; draft.players.push(hit); }
          hit.role = 'op'; hit.lvl = hit.lvl || 4;
        });
        return true;
      } catch (e) { return false; }
    }
    /* properties */
    var lines = s.split(/\r?\n/), map = {};
    lines.forEach(function (ln) {
      if (!ln || ln.charAt(0) === '#') return;
      var i = ln.indexOf('=');
      if (i < 0) return;
      map[ln.slice(0, i).trim()] = ln.slice(i + 1).trim();
    });
    if (!map['server-port'] && !map['server-name'] && !map['level-name']) return false;
    if (map['server-port']) draft.port = parseInt(map['server-port'], 10) || draft.port;
    if (map['server-name']) draft.name = map['server-name'];
    if (map['gamemode'] && ['survival', 'creative', 'adventure'].indexOf(map['gamemode']) >= 0) draft.gamemode = map['gamemode'];
    if (map['difficulty'] && ['peaceful', 'easy', 'normal', 'hard'].indexOf(map['difficulty']) >= 0) draft.difficulty = map['difficulty'];
    if (map['max-players']) draft.maxPlayers = parseInt(map['max-players'], 10) || draft.maxPlayers;
    if (map['level-name']) draft.level = map['level-name'];
    if (map['level-seed']) draft.seed = map['level-seed'];
    if (map['view-distance']) draft.viewDistance = parseInt(map['view-distance'], 10) || draft.viewDistance;
    if (map['tick-distance']) draft.tickDistance = parseInt(map['tick-distance'], 10) || draft.tickDistance;
    if (map['online-mode']) draft.online = map['online-mode'] === 'true';
    if (map['allow-cheats']) draft.cheats = map['allow-cheats'] === 'true';
    if (map['allow-list']) draft.whitelist = map['allow-list'] === 'true';
    if (map['default-player-permission-level']) {
      draft.defaultPerm = map['default-player-permission-level'] === 'visitor' ? 'visitor' : 'member';
    }
    $r('stitle').textContent = draft.name;
    return true;
  }

  /* ---------------- 开关 ---------------- */
  /* ---------------- open / close ---------------- */
  function open() {
    loadDB();
    openFlag = true;
    try { document.body.classList.add('mct-srv'); } catch (e) { }
    mask.classList.add('on');
    fab.querySelector('span').textContent = t('title');
    $r('sx').textContent = t('close');
    renderList();
    loadReg();
  }
  function close() {
    openFlag = false;
    try { document.body.classList.remove('mct-srv'); } catch (e) { }
    mask.classList.remove('on');
    draft = null;
  }

  $r('sx').addEventListener('click', close);
  $r('sback').addEventListener('click', function () { renderList(); });
  fab.addEventListener('click', open);
  body.addEventListener('click', function (e) {
    var n = e.target.closest ? e.target.closest('#snew') : null;
    if (n) createNew();
  });
  (function bindPackInput() {
    var inp = $r('packFile');
    if (!inp) return;
    inp.addEventListener('change', function () {
      var fs = inp.files;
      importPackFiles(fs);
      inp.value = '';
    });
  })();
  bindCommon();
  window.addEventListener('keydown', function (e) {
    if (openFlag && e.key === 'Escape') { e.preventDefault(); close(); }
  }, true);

  /* 主题 / 语言变了重画一次 */
  /* Repaint on theme or language change */
  try {
    window.addEventListener('mctlangchange', function () {
      fab.querySelector('span').textContent = t('title');
      $r('sx').textContent = t('close');
      if (openFlag) { if (view === 'list') renderList(); else paintTab(); }
    });
  } catch (e) { }

  fab.querySelector('span').textContent = t('title');
  $r('sx').textContent = t('close');

  /* 挂到浮球栈 */
  /* Mount into the floating stack */
  (function mount() {
    var stack = document.getElementById('mctFabStack');
    if (!stack) { stack = document.createElement('div'); stack.id = 'mctFabStack'; document.body.appendChild(stack); }
    stack.appendChild(host);
  })();

  /* 控制台开着时让开左下角 DEV 浮球（这条必须写在主文档里才选得中外面的元素） */
  /* While a panel is open step aside for the DEV bubble; the rule must live in the main document */
  (function docCss() {
    if (document.getElementById('mctSrvCss')) return;
    var st = document.createElement('style');
    st.id = 'mctSrvCss';
    st.textContent = 'body.mct-srv #mcdFab,body.mct-srv #devBtn{visibility:hidden !important}';
    (document.head || document.documentElement).appendChild(st);
  })();

  /* ---------------- 对外 ---------------- */
  /* ---------------- public API ---------------- */
  window.MCTServer = {
    nameTaken: nameTaken, portTaken: portTaken, addrOf: addrOf, regFind: regFind, loadReg: loadReg, regLoaded: function () { return REG.loaded; }, owner: owner,
    __inited: true,
    version: VERSION,
    open: open,
    close: close,
    list: function () {
      loadDB();
      return DB.list.map(function (s) {
        return {
          id: s.id, name: s.name, port: s.port, players: (s.players || []).length,
          minClient: s.minClient || '', packs: srvPacks(s).length
        };
      });
    },
    detail: function (id) {
      var s = byId(id);
      if (!s) return null;
      var c = JSON.parse(JSON.stringify(s));
      c.players = (s.players || []).map(function (p) {
        return { name: p.name, xuid: p.xuid, role: p.role, allow: p.allow };
      });
      c.packs = srvPacks(s).map(function (p) {
        return {
          uuid: p.uuid, version: p.version, kind: p.kind, name: p.name,
          files: (p.files || []).map(function (f) { return { p: f.p, size: String(f.b || '').length }; })
        };
      });
      return c;
    },
    packs: function (id) {
      var s = byId(id) || DB.list[0];
      return s ? srvPacks(s).map(function (p) { return { uuid: p.uuid, version: p.version, kind: p.kind, name: p.name }; }) : [];
    },
    addPack: function (id, file) {
      var s = byId(id) || DB.list[0];
      if (!s) return Promise.reject(new Error('no server'));
      return new Promise(function (res, rej) {
        var rd = new FileReader();
        rd.onload = function () {
          readPackZip(rd.result).then(function (packs) {
            var out = packs.map(function (pk) { return applyPack(s, pk); });
            saveDB();
            res(out);
          }, function (e) {
            try { if (window.MCTErr) window.MCTErr.zip(e); } catch (e1) { }
            rej(e);
          });
        };
        rd.onerror = function (e) {
          try { if (window.MCTErr) window.MCTErr.zip(e); } catch (e1) { }
          rej(e);
        };
        rd.readAsArrayBuffer(file);
      });
    },
    forceTexture: function (id) { var s = byId(id) || DB.list[0]; return s ? forceTexture(s) : false; },
    minEngine: function (id) { var s = byId(id) || DB.list[0]; return s ? minEngine(s) : null; },
    create: function (patch) {
      loadDB();
      var s = defSrv();
      if (patch && typeof patch === 'object') Object.keys(patch).forEach(function (k) { s[k] = patch[k]; });
      DB.list.push(s); saveDB(); return s.id;
    },
    exportZip: function (id) { exportIt(id || (DB.list[0] && DB.list[0].id)); }
  };

  /* 顺手登记进指令控制台：/jump server */
  /* Also register with the command console so /jump server works */
  try {
    if (window.MCTConsole && window.MCTConsole.register) {
      window.MCTConsole.register('server', {
        name: ['服务器', '伺服器', 'Servers'],
        group: 'tools',
        open: function () { open(); return null; },
        probe: function () { return mask.classList.contains('on'); }
      });
    }
  } catch (e) { }

  loadDB();
})();
