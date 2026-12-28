// Live local fixture, to be translated manually with the installed extension.
// Only fixture verdicts and rendered strings are saved. No key or extension access.
import { createServer } from 'node:http'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
const folder = fileURLToPath(new URL('.', import.meta.url))
const nonce = randomUUID()
const port = Number(process.env.PORT || 8765)
const host = '127.0.0.1:' + port
const output = 'test-results/quality'
await mkdir(output, { recursive: true })
const pages = { main: 'index.html', rl: 'actor-critic.html', fresh: 'unseen.html', mixed: 'mixed.html' }
const fixtures = {}
for (const [id, f] of Object.entries(pages)) fixtures[id] = await readFile(folder + f, 'utf8')
if (process.argv.includes('--alignment')) {
  const { alignmentSample } = await import('./alignment-sample.mjs')
  fixtures.article = await alignmentSample()
  fixtures.tech = await readFile(folder + 'technical.html', 'utf8')
}
if (process.argv.includes('--samples')) {
  const github = await readFile('test-results/samples/github.html', 'utf8')
  const md = github.match(/<article class="markdown-body[^>]*>([\s\S]*?)<\/article>/)[1]
  const ps = [...md.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/g)].map((m) => m[1])
  const body = [3, 10, 12, 15, 19, 27]
    .map(
      (i, j) =>
        '<p id="T' + (j + 1) + '">' + ps[i].replace(/<a\s[^>]*>/g, '<a href="#readme">') + '</p>',
    )
    .join('')
  if (/<(?!p id="T\d+"|\/p>|a href="#readme">|\/a>|\/?code>)/.test(body))
    throw Error('Unexpected sample markup')
  fixtures.trl =
    '<title>TRL | Transformers Reinforcement Learning · README</title><article id="readme" class="markdown-body entry-content">' +
    body +
    '</article>'
  const paper = await readFile('test-results/samples/abstract.html', 'utf8')
  const title = paper
    .match(/<h1 class="title mathjax">([\s\S]*?)<\/h1>/)[1]
    .replace(/<span[^>]*>.*?<\/span>/g, '')
    .trim()
  const text = paper
    .match(/<blockquote class="abstract mathjax">([\s\S]*?)<\/blockquote>/)[1]
    .replace(/<span[^>]*>.*?<\/span>/g, '')
    .trim()
  if ((title + text).includes('<')) throw Error('Unexpected paper markup')
  fixtures.paper =
    '<title>' +
    title +
    '</title><h1 class="title mathjax">' +
    title +
    '</h1><blockquote class="abstract mathjax" id="P1">' +
    text +
    '</blockquote>'
}
function view(id, round) {
  const html = fixtures[id]
  const title = html.match(/<title>(.*?)<\/title>/)[1]
  const body = html.includes('<body>')
    ? html.split('<body>')[1].split('</body>')[0]
    : html.replace(/<title>.*?<\/title>/, '')
  const links = Object.keys(fixtures)
    .map((k) => '<a href="/' + round + '/' + k + '">' + k + '</a>')
    .join(' ')
  return `<!doctype html><html lang="en"><meta charset="utf-8">
  <title>${title} · ${round}</title>
  <style>
  body{font:14px/1.48 system-ui;margin:18px auto;max-width:1460px;color:#18382e;padding:0 16px}
  nav{display:flex;gap:18px;align-items:center;padding:8px 0;background:white;border-bottom:1px solid #c8ded7}
  nav+nav{display:none}a{color:#096456}output{margin-left:auto}
  section{padding:4px 18px;border:1px solid #dce8e3;border-radius:12px}
  main{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  h2,h1{font-size:16px}p{margin:9px 0}code,pre{background:#eef6f2}
  p:before{content:attr(id);color:#0a735c;margin-right:9px;font-weight:bold}
  article{font:13px/1.4 system-ui;columns:2;column-gap:2.2em}
  article p{break-inside:avoid;margin:0 0 .8em}
  </style><body><nav translate="no"><strong>澄译 · ${round} / ${id}</strong>${links}<output id="progress"></output></nav>
  ${body}
  <script nonce="${nonce}">
  const samples=[...document.querySelectorAll('h1,h2,p[id]:not(#ZH),blockquote')];
  const output=document.getElementById('progress');
  let last=0;
  function update(){
    const rows=samples.flatMap((p,i)=>{
      const result=p.querySelector(':scope > [data-chengyi-result]');
      if(!result)return [];
      const marks=[...result.querySelectorAll('a,em,strong,code')].map(el=>[el.localName,el.textContent]);
      return [{id:p.id||'title'+i,text:result.textContent,marks}];
    })
    if(last===rows.length && output.textContent)return;
    last=rows.length;
    output.textContent='已翻译 '+last+' / '+samples.length;
    if(last===samples.length)fetch('/save/${round}/${id}',{method:'POST',headers:{'Content-Type':'application/json','X-Run':'${nonce}'},body:JSON.stringify(rows)}).then(r=>{output.textContent+=r.ok?' · 结果已存至本机':' · 保存失败'})
  }
  const observer=new MutationObserver(update);
  samples.forEach(el=>observer.observe(el,{childList:true}));update()
  </script></body></html>`
}
const server = createServer(async (req, res) => {
  function end(code, data = '') {
    res.writeHead(code, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; connect-src 'self'; script-src 'nonce-" +
        nonce +
        "'; frame-ancestors 'none'",
    })
    res.end(data)
  }
  if (req.headers.host !== host) return end(403)
  const match = req.url.match(/^\/(save\/)?([a-z0-9-]{1,24})\/([a-z]+)$/)
  if (!match || !Object.hasOwn(fixtures, match[3])) return end(404)
  const [, save, round, id] = match
  if (!save && req.method === 'GET') return end(200, view(id, round))
  if (
    !save ||
    req.method !== 'POST' ||
    req.headers.origin !== 'http://' + host ||
    req.headers['x-run'] !== nonce
  )
    return end(403)
  try {
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 60000) return end(413)
    }
    const rows = JSON.parse(raw)
    if (
      !Array.isArray(rows) ||
      !rows.every(
        (r) => typeof r.text === 'string' && typeof r.id === 'string' && Array.isArray(r.marks),
      )
    )
      return end(400)
    const path = output + '/' + round + '-' + id + '.json'
    await writeFile(path, JSON.stringify(rows, null, 2) + '\n')
    console.log(path, rows.length)
    end(200)
  } catch {
    end(400)
  }
})
server.listen(port, '127.0.0.1', () => console.log('http://' + host + '/r1/main'))
