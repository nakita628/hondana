// サイトの Markdown から、サイト内のページへ張ったリンクの先があるかを確かめる。対象は、相対
// リンク（`part1/chapter01/`、`../chapter02/`）と、`/hondana` から始まるリンク。章のファイル名を
// 変えたり、章を別の部へ移したりすると、こうしたリンクが取り残される。アンカーとクエリは見ない。
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const DOCS = 'src/content/docs'
const BASE = '/hondana/'
// `[text](target)` と `[text](target "title")`。
const INLINE_LINK = /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/gu
const FENCE = /^\s*(```|~~~)/u

type Line = { readonly line: string; readonly number: number }

const files = readdirSync(DOCS, { recursive: true, encoding: 'utf8' })
  .map((name) => name.split(path.sep).join('/'))
  .filter((name) => name.endsWith('.md'))
  .toSorted()

// コードブロックの外の行。コードとして見せているリンクは例であって、リンクではない。
function proseLines(text: string): readonly Line[] {
  const lines = text.split('\n')
  const keep = lines.reduce<{ readonly inside: boolean; readonly keep: readonly boolean[] }>(
    (state, line) => {
      const toggles = FENCE.test(line)
      return {
        inside: toggles ? !state.inside : state.inside,
        keep: [...state.keep, !state.inside && !toggles],
      }
    },
    { inside: false, keep: [] },
  ).keep
  return lines
    .map((line, index) => ({ line, number: index + 1 }))
    .filter((_, index) => keep[index] === true)
}

// ページの URL。`a/index.md` は `a/`、`a/b.md` は `a/b/`。
function routeOf(file: string): string {
  const bare = file.replace(/(?:^|\/)index\.md$/u, '').replace(/\.md$/u, '')
  return bare === '' ? '' : `${bare}/`
}

// サイトのページは `<path>.md` か `<path>/index.md`。それ以外は public/ にある。
function routeExists(route: string): boolean {
  const bare = decodeURIComponent(route).replace(/\/$/u, '')
  if (bare === '') return true
  return [
    path.join(DOCS, `${bare}.md`),
    path.join(DOCS, bare, 'index.md'),
    path.join('public', bare),
  ].some((candidate) => existsSync(candidate))
}

// リンクの先があるか。サイトの外へ出るリンクと、ページ内のリンクは追わない。
function resolves(file: string, link: string): boolean {
  const bare = link.replace(/[#?].*$/u, '')
  if (/^[a-z][a-z0-9+.-]*:/iu.test(bare) || bare === '' || bare.startsWith('//')) return true
  if (bare.startsWith(BASE)) return routeExists(bare.slice(BASE.length))
  // `/hondana` を付けない絶対パスは、公開先では別のサイトを指す。
  if (bare.startsWith('/')) return false
  const route = path.posix.normalize(path.posix.join(routeOf(file), bare))
  return !route.startsWith('..') && routeExists(route === '.' ? '' : route)
}

function linksOf(text: string): readonly string[] {
  return [
    ...new Set(
      [...text.matchAll(INLINE_LINK)].flatMap((match) =>
        match[1] === undefined ? [] : [match[1]],
      ),
    ),
  ]
}

const broken = files.flatMap((file) =>
  proseLines(readFileSync(path.join(DOCS, file), 'utf8')).flatMap(({ line, number }) =>
    // インラインコードは見せるためのもので、たどらない。ただし `[`code`](target)` の target は残す。
    linksOf(line.replaceAll(/`[^`]*`/gu, '')).flatMap((link) =>
      resolves(file, link) ? [] : [`${path.join(DOCS, file)}:${number}: ${link}`],
    ),
  ),
)

if (broken.length > 0) {
  process.stderr.write(`${broken.join('\n')}\n`)
  process.stderr.write(`links: ${broken.length} link(s) to a page of the site that is not there\n`)
  process.exit(1)
}
process.stdout.write(`links: every link to the site in ${files.length} Markdown files resolves\n`)
