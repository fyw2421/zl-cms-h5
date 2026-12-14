/* 富文本与 URL 的安全边界：这两件事一旦写错就是 XSS，所以集中在一个文件里，
   别在业务组件里各写一份正则。规则照旧实现逐条搬过来，没有放宽。 */

export function escapeHtml(s: unknown): string {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function stripTags(s: unknown): string {
  return decodeEntities(String(s || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

/* 实体还原：富文本存的是 HTML，剥完标签还剩 &nbsp; / &amp; / &#39; 这些，
   不还原就会把「&nbsp;」原样显示给用户（PC 端存进来的空格几乎全是它）。
   先剥标签后解实体，顺序不能反：&lt;b&gt; 是用户真想看到的文字，不是标签。
   只解一遍，与浏览器解析一次的口径一致；非法码点（代理区、超范围）原样保留。 */
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  ensp: '\u00a0', emsp: '\u00a0', thinsp: '\u2009',
  middot: '·', hellip: '…', mdash: '—', ndash: '–', bull: '•',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', laquo: '«', raquo: '»',
  times: '×', divide: '÷', deg: '°', plusmn: '±', micro: 'µ',
  copy: '©', reg: '®', trade: '™', yen: '¥', euro: '€', pound: '£', cent: '¢'
}

export function decodeEntities(s: unknown): string {
  return String(s == null ? '' : s).replace(
    /&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/g,
    (whole: string, body: string) => {
      if (body.charAt(0) === '#') {
        const hex = body.charAt(1) === 'x' || body.charAt(1) === 'X'
        const code = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
        if (!isFinite(code) || code <= 0 || code > 0x10ffff) return whole
        if (code >= 0xd800 && code <= 0xdfff) return whole // 半个代理项不是合法字符
        return String.fromCodePoint(code)
      }
      const hit = NAMED_ENTITIES[body.toLowerCase()]
      return hit === undefined ? whole : hit
    }
  )
}

/* 放行 http/https/mailto、站内相对路径，以及常见位图的 data:image（后端可能存 base64 内联图）；
   拒绝 javascript:/data:text/html/data:image/svg+xml/vbscript: 等一切可执行协议。
   probe 去掉控制字符再判 scheme，防止 java\nscript: 之类绕过；返回原串不改 URL 内容。 */
export function safeUrl(u: unknown): string {
  const s = String(u == null ? '' : u).trim()
  if (!s) return ''
  const probe = s.replace(/[\u0000-\u0020\u007f]/g, '')
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(probe)
  if (!m) return s // 无 scheme：站内相对路径 / 锚点，放行
  const scheme = m[1].toLowerCase()
  if (scheme === 'http' || scheme === 'https' || scheme === 'mailto') return s
  if (scheme === 'data' && /^data:image\/(png|jpe?g|gif|webp);/i.test(probe)) return s
  return ''
}

/* 富文本白名单：只留实测出现过的标签，属性只放 href/src，其余一律剥掉 */
const RICH_TAGS = [
  'p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'h1', 'h2', 'h3', 'h4', 'h5',
  'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'a', 'img', 'span', 'div'
]

export function sanitizeRich(html: unknown): string {
  let t = String(html || '')
  t = t.replace(/<!--[\s\S]*?-->/g, '')
  t = t
    .replace(/<(script|style|iframe|object|embed|form|input|textarea|select)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|form|input|textarea|select)[^>]*>/gi, '')
  /* 标签名之后允许空白**或** `/`：HTML 解析器把 `<a/href=…>` 当普通标签处理（`/` 只是被忽略的分隔符），
     而只认空白会让这类畸形写法整个正则匹配不上、原串直出 —— 等于白洗一遍。
     isClosing 用 m.charAt(1) 判，`</a>` 的第二个字符是 `/`，`<a/…>` 不是，两者不会混。 */
  t = t.replace(/<\/?([a-zA-Z0-9]+)((?:[\s/][^>]*)?)>/g, (m, rawTag: string, attrs: string) => {
    const tag = rawTag.toLowerCase()
    if (RICH_TAGS.indexOf(tag) < 0) return ''
    if (m.charAt(1) === '/') return '</' + tag + '>'
    let keep = ''
    if (tag === 'a') {
      const h = /[\s/]href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs || '')
      const u = safeUrl(h ? h[2] || h[3] || h[4] || '' : '')
      if (!u) return ''
      keep = ' href="' + escapeHtml(u) + '" target="_blank" rel="noopener"'
    }
    if (tag === 'img') {
      const s = /[\s/]src\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs || '')
      const src = safeUrl(s ? s[2] || s[3] || s[4] || '' : '')
      if (!src) return ''
      keep = ' src="' + escapeHtml(src) + '" alt="描述图片"'
    }
    return '<' + tag + keep + '>'
  })
  /* 不做「残角尖括号统一转义」那种兜底：出口里本来就有本函数自己写的合法标签，
     分不出来。真正需要挡的是「能被浏览器解析成标签」的串，而解析需要完整的 `>`，
     上面这轮已按 `[\s/]` 覆盖了全部能闭合的写法；剩下 `<scr` 这类型残缺片段是纯文本，不执行。 */
  return t
}

/* 详情正文：白名单洗一遍，截图单独成块并链到原图
   （长截图被限高后只有几十像素宽，必须能点开看全图） */
export function richText(html: unknown): string {
  let s = sanitizeRich(html)
  if (!stripTags(s) && !/<img\b/i.test(s)) return ''
  s = s.replace(/<img\b[^>]*>/gi, (m) => {
    const src = /\bsrc\s*=\s*"([^"]*)"/i.exec(m) || /\bsrc\s*=\s*'([^']*)'/i.exec(m)
    const u = src ? src[1] : ''
    if (!u) return ''
    return (
      '<div class="md-img"><a href="' + u + '" target="_blank" rel="noopener" title="点开查看原图">' +
      '<img src="' + u + '" alt="描述图片" loading="lazy"></a></div>'
    )
  })
  return s
}
