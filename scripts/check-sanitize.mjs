/* 富文本白名单的回归闸门 —— 只守 src/lib/html.ts 的「安全不变量」。
 *
 * 为什么要有它：这个文件在 4 天里改过 5 次（其中两次动的是正则与剥标签顺序），
 * 而它一旦破，后果是存储型 XSS —— 页面上完全看不出来，类型检查与逐像素回归都抓不到。
 * 以前靠「人工手写 12 条样例跑一遍」，脚本跑完就删了，等于没有回归保护。
 *
 * 怎么跑：npm run check:sanitize（CI 在 npm run build 之前也跑，红了就不发布）
 * 红线：
 *   1. 危险标签（script/svg/iframe/...）必须消失；
 *   2. 任何属性事件（onerror/onclick/...）必须消失；
 *   3. javascript: / vbscript: / data:text/html / data:image/svg+xml 必须被中和；
 *   4. 正常富文本（段落、粗体、链接、内联图、代码块、实体文本）必须原样放行 ——
 *      「修过头」和「没修」一样是 bug，所以正例也断言。
 * 改了白名单或正则之后，先让这里绿，再更新期望值；不要为了让断言通过而放宽断言。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const here = path.dirname(fileURLToPath(import.meta.url))
const target = path.join(here, '..', 'src', 'lib', 'html.ts')
const source = fs.readFileSync(target, 'utf8')

/* 用仓库已有的 typescript 现编现跑，不引入测试框架、不留临时文件。
   前提是 html.ts 保持零依赖（下面会断言），否则 data: URL 这种方式加载不了它的 import。 */
if (/^\s*import\s/m.test(source)) {
  console.error('html.ts 现在有 import 了，本脚本的 data: URL 加载方式需要改成打包后再跑')
  process.exit(1)
}
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 }
})
const mod = await import('data:text/javascript;base64,' + Buffer.from(outputText, 'utf8').toString('base64'))
const { sanitizeRich, safeUrl, stripTags, escapeHtml } = mod

const RICH_TAGS = new Set([
  'p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'h1', 'h2', 'h3', 'h4', 'h5',
  'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'a', 'img', 'span', 'div'
])

let pass = 0
const fails = []

function eq(name, actual, expected) {
  if (actual === expected) {
    pass += 1
    return
  }
  fails.push(`${name}\n    期望: ${JSON.stringify(expected)}\n    实际: ${JSON.stringify(actual)}`)
}

/* 形态不变量：不比对整串，只要求输出里不存在任何「能被浏览器执行」的东西，
   且剩下的标签全部在白名单内（防止有人往白名单里偷偷加 svg/object）。
   危险 scheme 只看**属性值开头**：出口对属性值做过 escapeHtml，所以真漏出去的话
   一定长成 `href="javascript:`；反过来，出现在正文或转义片段里的 `data:text/html`
   只是文字，不构成执行，不能误报（否则改个文案就红）。 */
function safe(name, html) {
  const out = String(html ?? '')
  const bad = []
  if (/<\s*(script|style|iframe|object|embed|form|input|textarea|select|svg|math)\b/i.test(out)) bad.push('危险标签')
  if (/\son[a-z]+\s*=/i.test(out)) bad.push('事件属性')
  if (/(?:href|src)\s*=\s*"(?:javascript|vbscript|data\s*:\s*text\/html|data\s*:\s*image\/svg)/i.test(out)) {
    bad.push('危险 scheme 落进了属性')
  }
  for (const m of out.matchAll(/<\s*\/?\s*([a-zA-Z0-9]+)/g)) {
    if (!RICH_TAGS.has(m[1].toLowerCase())) bad.push('白名单外标签 ' + m[1])
  }
  if (bad.length) {
    fails.push(`${name}\n    残留: ${[...new Set(bad)].join(' / ')}\n    输出: ${JSON.stringify(out.slice(0, 200))}`)
    return
  }
  pass += 1
}

/* ---------- 1. 危险的标签与属性必须消失 ---------- */
eq('script 标签整段删除', sanitizeRich('<script>alert(1)</script>'), '')
eq('html 注释里的脚本一起删', sanitizeRich('a<!-- <script>alert(1)</script> -->b'), 'ab')
eq('iframe 整段删除', sanitizeRich('<iframe src="x"></iframe>y'), 'y')
eq('非白名单标签剥掉、文字保留', sanitizeRich('<svg onload=alert(1)>x</svg>'), 'x')
eq('事件属性剥掉、标签保留', sanitizeRich('<p onclick="x" style="y">hi</p>'), '<p>hi</p>')
eq('img 的 onerror 剥掉', sanitizeRich('<img src=x onerror=alert(1)>'), '<img src="x" alt="描述图片">')
eq('大小写混写的 img 一样处理', sanitizeRich('<IMG SRC="javascript:alert(1)">'), '')

/* ---------- 2. 畸形标签必须吃住（F1 那次的原样回归） ---------- */
eq('斜杠分隔的 a 标签（F1）', sanitizeRich('<a/href="javascript:alert(1)">x</a>'), 'x</a>')
eq('斜杠分隔且不带引号（F1）', sanitizeRich('<a/href=javascript:alert(1)>x</a>'), 'x</a>')
eq('斜杠分隔的 img：src 保留、onerror 被剥（F1）', sanitizeRich('<img/src=x onerror=alert(1)>'), '<img src="x" alt="描述图片">')
eq('标签名后跟换行的 a（F1）', sanitizeRich('<a\nhref="javascript:alert(1)">x</a>'), 'x</a>')
eq('闭合标签不被当开标签重写', sanitizeRich('<b>x</b>'), '<b>x</b>')

/* ---------- 3. 危险 scheme 一个都不能落地 ---------- */
eq('href=javascript:', sanitizeRich('<a href="javascript:alert(1)">x</a>'), 'x</a>')
eq('href 带控制字符绕过', sanitizeRich('<a href="java\nscript:alert(1)">x</a>'), 'x</a>')
/* href 里带 `>` 会提前截断标签正则（`[^>]*` 不认引号），结果那个 href 变成
   `&quot;data:text/html,...` —— 属性值被转义、当成相对路径，点下去不会执行，
   但会留一段畸形文本。这里断言的是「没落成可执行 scheme」，不是好看不好看。 */
const dth = sanitizeRich('<a href="data:text/html,<b>x</b>">x</a>')
eq('data:text/html 不落进 href', /href="data:text\/html/i.test(dth), false)
eq('data:text/html 被转义成文本', dth.includes('&quot;data:text/html,&lt;b'), true)
eq('data:image/svg+xml（可执行 svg）', sanitizeRich('<img src="data:image/svg+xml;base64,AA">'), '')
eq('实体编码的 scheme 只当普通文本', sanitizeRich('<a href="&#106;avascript:alert(1)">x</a>'), '<a href="&amp;#106;avascript:alert(1)" target="_blank" rel="noopener">x</a>')

/* ---------- 4. 正常富文本必须原样放行（防「修过头」） ---------- */
eq('段落与粗体', sanitizeRich('<p>hello <b>world</b></p>'), '<p>hello <b>world</b></p>')
eq('https 链接', sanitizeRich('<a href="HTTPS://ok.com/P">l</a>'), '<a href="HTTPS://ok.com/P" target="_blank" rel="noopener">l</a>')
eq('链接里的 & 转义一次', sanitizeRich('<a href="https://ok.com/?a=1&b=2">l</a>'), '<a href="https://ok.com/?a=1&amp;b=2" target="_blank" rel="noopener">l</a>')
eq('mailto', sanitizeRich('<a href="mailto:a@b.com">m</a>'), '<a href="mailto:a@b.com" target="_blank" rel="noopener">m</a>')
eq('内联位图放行', sanitizeRich('<img src="data:image/png;base64,AA">'), '<img src="data:image/png;base64,AA" alt="描述图片">')
eq('代码块放行', sanitizeRich('<pre><code>{"a":1}</code></pre>'), '<pre><code>{"a":1}</code></pre>')
eq('行内代码放行', sanitizeRich('<p><code>x &lt; y</code></p>'), '<p><code>x &lt; y</code></p>')
eq('已经在文本里的标签实体不解开', sanitizeRich('&lt;script&gt;alert(1)&lt;/script&gt;'), '&lt;script&gt;alert(1)&lt;/script&gt;')

/* ---------- 5. safeUrl 单独把关 ---------- */
eq('safeUrl 拒 javascript', safeUrl('javascript:alert(1)'), '')
eq('safeUrl 拒带前导空格的 javascript', safeUrl('  JavaScript:alert(1)'), '')
eq('safeUrl 拒控制字符绕过', safeUrl('java\u0000script:alert(1)'), '')
eq('safeUrl 拒 data:text/html', safeUrl('data:text/html,<b>'), '')
eq('safeUrl 拒 svg', safeUrl('data:image/svg+xml;base64,AA'), '')
eq('safeUrl 放行 https', safeUrl('https://x.com/a'), 'https://x.com/a')
eq('safeUrl 放行相对路径', safeUrl('/zl-cms-h5/x'), '/zl-cms-h5/x')
eq('safeUrl 放行内联 png', safeUrl('data:image/png;base64,AA'), 'data:image/png;base64,AA')

/* ---------- 6. 纯文本渲染：先剥标签、再解实体（顺序不能反） ---------- */
eq('实体里的标签当文字', stripTags('&lt;b&gt;x&lt;/b&gt;'), '<b>x</b>')
eq('nbsp 还原成空格并折叠', stripTags('<b>a</b> &nbsp; b'), 'a b')
eq('数字实体', stripTags('a&#39;b'), "a'b")
eq('escapeHtml 转义尖引号', escapeHtml('<a href="x">'), '&lt;a href=&quot;x&quot;&gt;')

/* ---------- 7. 形态扫描：一批混杂输入，逐条只判「有没有残留」 ---------- */
const hostile = [
  '<scr<script>ipt>alert(1)</scr</script>ipt>',
  '<img src=1 onerror=alert(1)//>',
  '<a href="javas&#99;ript:alert(1)">x</a>',
  '<a href="  javascript:alert(1)">x</a>',
  '<a href=\'vbscript:msgbox(1)\'>x</a>',
  '<div style="background:url(javascript:alert(1))">x</div>',
  '<p>ok</p><object data="x"></object>',
  '<math><mtext></mtext></math>',
  '<a href="//evil.com/x">x</a>',
  '<img/src="data:image/svg+xml,<svg onload=alert(1)>">',
  '<a/href="\u0001javascript:alert(1)">x</a>',
  '<pre/><script>alert(1)</script>'
]
hostile.forEach((h, i) => safe('形态扫描 #' + (i + 1), sanitizeRich(h)))

/* 正常内容扫一遍也不能被误报 */
;[['正常富文本', '<h3>标题</h3><p>正文 <strong>粗</strong> <a href="https://a.b">链</a></p><ul><li>项</li></ul>'],
  ['图片块', '<p><img src="https://a.b/c.png"></p>'],
  ['代码块', '<pre><code>const a = 1</code></pre>']
].forEach(([n, h]) => safe(n, sanitizeRich(h)))

if (fails.length) {
  console.error(`\n✗ 富文本白名单不变量被破坏：${fails.length} 项失败（通过 ${pass} 项）\n`)
  fails.forEach((f, i) => console.error(`  ${i + 1}. ${f}`))
  console.error('\n改白名单/正则时：先确认这是预期变化，再更新 scripts/check-sanitize.mjs 的期望值；')
  console.error('如果残留了危险内容，那是真漏洞，不要改断言。')
  process.exit(1)
}
console.log(`✓ 富文本白名单不变量：${pass} 项全部通过`)
