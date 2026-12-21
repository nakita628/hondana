---
title: "第2章 テストの出発点（TypeScript 版）"
---

[第2章の要約](https://github.com/takibilab/tsundoku/blob/main/web-api-testing/part1/chapter02.md)に出てくる例を、TypeScript 版の restful-booker-platform に置き換えて説明します。
この章の例は、Postman や Wireshark といったツールで API を調べる手順が中心です。
TypeScript 版では、同じ調査を `fetch` のスクリプトや Hono のミドルウェアで行います。

TypeScript 版の API は、まず `main.tsp`（TypeSpec）を書いて設計しました。
そのうえで、hono-takibi で `@hono/zod-openapi` のルート（`src/routes/index.ts`）を生成しています。
アプリの雛形（`src/index.ts`・`src/handlers/*.ts`）も、同じく生成したものです。
手で書いたのは、ハンドラの中身と、ハンドラが呼ぶ手順・判断・副作用のコードです（後述の「コードの構成」）。

この文書で扱う例は次のとおりです。

| 本の例                                     | TypeScript 版                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------- |
| restful-booker-platform のインストール     | `pnpm generate`・`pnpm dev` で1つのアプリを3つのポートで起動する                |
| Postman でリクエストを書き換えて送る       | `fetch` で少しずつ書き換えて送るスクリプト                                      |
| `OPTIONS /room/` で使えるメソッドを調べる  | Hono は `OPTIONS` に自動で応答しないので、OpenAPI ドキュメントの `paths` を読む |
| Wireshark で API 間のトラフィックを見る    | `hono/logger` をアプリの前に挟み、ポートごとに起動する                          |
| Swagger UI の対話的なドキュメント          | TypeSpec → 生成されたルート → `app.doc()` が出す `/doc`                         |
| ソースコードのモジュール名・クラス名を読む | `main.tsp` のドキュメントコメントと、`src/` の層ごとの関数名を読む              |
| room と auth の関係を描いたモデル（図2-8） | コードから読み取った booking・auth・message の関係を Mermaid で描く             |

## コードの構成

API 側のコードは、「データと関数」に分けて書いています。
ハンドラから順に、次の層を呼びます。

```mermaid
flowchart LR
    Routes["src/routes/index.ts<br/>ルートとスキーマ（生成物）"] --> Entry["src/index.ts<br/>アプリの入口（雛形）"]
    Entry --> Handlers["src/handlers/*.ts<br/>ハンドラ"]
    Handlers -- "* as BookingUseCase" --> Usecases["src/usecases/*.ts<br/>手順"]
    Usecases -- "* as BookingDomain" --> Domain["src/domain/*.ts<br/>判断と組み立て（純粋関数）"]
    Usecases -- "* as BookingService" --> Services["src/services/*.ts<br/>副作用"]
```

| 層                       | 置くもの                                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------------------- |
| `src/handlers/*.ts`      | 検証済みの入力を受け取り、ユースケースを1つ呼び、結果を HTTP の応答に変える                         |
| `src/usecases/*.ts`      | 読む → 判断する → 書くの順番                                                                        |
| `src/domain/*.ts`        | 判断（`isValidStay`・`isAuthenticated` など）と組み立て（`makeBookingSummary` など）をする純粋関数  |
| `src/services/*.ts`      | 保存先（`stores.ts`）と、ほかの API への HTTP 呼び出し（`clients.ts`）                              |
| `src/errors/index.ts`    | 失敗の型と、それを作る関数                                                                          |
| `src/constants/index.ts` | 変わらない値の表（通知のひな形 `NEW_BOOKING`、宿泊日の規則の説明、既定の管理者）。`as const` で書く |

- 層は名前空間で区切る。ハンドラは `import * as BookingUseCase from '#/usecases'`、ユースケースは `BookingDomain`・`BookingService` のように読む。
- 層をまたぐ import は、`package.json` の `imports` に登録した `#/` の別名（`#/usecases`・`#/routes` など）で書く。相対パスには `.ts` を付ける（`export * from './booking.ts'`）。
- `node src/server.ts` で、TypeScript のまま Node で動かす（`pnpm dev`）。
- 失敗は例外にせず、値として返す。
  - domain の純粋関数は、判断の結果をただの値（`boolean` など）で返す。
  - ユースケースと services は、[neverthrow](https://github.com/supermacro/neverthrow) の `Result`・`ResultAsync` に包む。
  - ハンドラは `match` と `switch` で、失敗の種類ごとに HTTP の応答を決める。
- domain・usecases・services の関数は、`(input: z.infer<typeof <関数名>Input>)` の1引数だけを取る。`***Input` は、関数ごとに zod で書く。戻り値の型は書かず、推論に任せる。
- アプリは1つだけである。どのポートでも、booking・auth・message のすべてのルートに応える。
  - booking API が問い合わせる先は、`src/services/clients.ts` に書いた URL（auth API は 3004、message API は 3006）に決まっている。
  - 保存先（`src/services/stores.ts`）はプロセスに1つで、どのポートからも同じものを使う。
- `main.tsp` で ID とトークンをブランド型にしており、`***Input` の brand の名前もそれにそろえている。ルートで検証済みの値はそのまま渡せ、予約 ID と部屋の ID を取り違えると型エラーになる。

## main.tsp の書き方

`main.tsp` は、`tspconfig.yaml` を置かずにそのまま書いています。
生成されるルートとハンドラが頼れるように、どの op も次の書き方にそろえています。

- どの op にも `/** */` のドキュメントコメントを書く。モデルとプロパティにも書く。
- 認証は `@useAuth` で明示する。公開する op にも `@useAuth(NoAuth)` と書き、書き忘れと区別する。
- どの op にもエラー応答を宣言する。エラーの本文は、すべて同じ `ErrorBody`（`{ "errors": [...] }`）にする。
- `*Response` という名前は、`@statusCode` と `@body` を持つ封筒（`BadRequestResponse`・`ForbiddenResponse` など）だけに使う。ペイロードのモデルは中身で名付ける（`Token`・`BookingConfirmation` など）。
- 配列は `ErrorMessageList is Array<string>` のように、一覧のモデルとして名前を付ける。
- `operationId` は op 名に任せず、`@operationId` で明示する。
- モデルには `@example` を付ける。
- レスポンスヘッダーは書かない。Cookie などのヘッダーはハンドラで付ける。
- ID とトークンは、`@extension("x-brand", ...)` を付けたスカラーにしてブランド型にする。スカラーの名前は PascalCase（`BookingId` など）にする。

auth API のログインを例に、TypeSpec から生成コード、ハンドラまでを見ます。
まず TypeSpec です（`main.tsp` から抜粋）。

```tsp
/** auth API が発行する認証トークンの値。ただの文字列と取り違えないようブランド型にする */
@extension("x-brand", "AuthToken")
scalar AuthToken extends string;

/** 認証トークン */
@example(#{ token: "abc123" })
model Token {
  /** トークンの値 */
  token: AuthToken;
}

/** auth API */
@tag("Auth")
@route("/auth")
namespace Auth {
  /**
   * ログインしてトークンを発行する。
   * トークンは本文と Cookie（token）の両方で返す。Cookie はハンドラで付ける。
   * 第6章は Cookie から、第8章は本文からトークンを取り出す。
   */
  @useAuth(NoAuth)
  @post
  @route("/login")
  @operationId("createToken")
  op createToken(
    /** ログインの資格情報 */
    @body credentials: Credentials,
  ): Token | BadRequestResponse | ForbiddenResponse;
}
```

`pnpm generate` を実行すると、hono-takibi が次のスキーマとルートを生成します（`src/routes/index.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
export const AuthTokenSchema = z
  .string()
  .brand<'AuthToken'>()
  .openapi({
    description:
      'auth API が発行する認証トークンの値。ただの文字列と取り違えないようブランド型にする',
  })
  .openapi('AuthToken')

export const TokenSchema = z
  .object({ token: AuthTokenSchema.openapi({ description: 'トークンの値' }) })
  .readonly()
  .openapi({ required: ['token'], description: '認証トークン', example: { token: 'abc123' } })
  .openapi('Token')
```

<!-- prettier-ignore -->
```ts
export const postAuthLoginRoute = createRoute({
  method: 'post',
  path: '/auth/login',
  tags: ['Auth'],
  description:
    'ログインしてトークンを発行する。\nトークンは本文と Cookie（token）の両方で返す。Cookie はハンドラで付ける。\n第6章は Cookie から、第8章は本文からトークンを取り出す。',
  operationId: 'createToken',
  request: {
    body: {
      description: 'ログインの資格情報',
      content: { 'application/json': { schema: CredentialsSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      description: 'The request has succeeded.',
      content: { 'application/json': { schema: TokenSchema } },
    },
    400: {
      description: '400 Bad Request：リクエストの形式や値が不正',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
    403: {
      description: '403 Forbidden：認証に失敗した、またはトークンが無効',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
  },
  security: [{}],
} as const)
```

ハンドラの雛形も生成されます。
手で書くのは、その中身です（`src/handlers/auth.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
/**
 * `POST /auth/login` ハンドラ。ログインしてトークンを発行する。
 * 第6章は Cookie から、第8章は本文からトークンを取り出すので、両方で返す。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as Client
 *   participant H as Handler
 *   participant U as UseCase
 *   C->>H: POST /auth/login
 *   H->>U: createToken
 *   alt 資格情報が正しい
 *     U-->>H: トークン
 *     Note over H: Cookie（token）を付ける
 *     H-->>C: 200 Token
 *   else 違う
 *     U-->>H: InvalidCredentials
 *     H-->>C: 403 ErrorBody
 *   end
 * ```
 */
export const postAuthLoginRouteHandler: RouteHandler<typeof postAuthLoginRoute> = async (c) => {
  const data = c.req.valid('json')
  return AuthUseCase.createToken({ credentials: data }).match(
    (token) => {
      setCookie(c, 'token', token, { path: '/', httpOnly: true, sameSite: 'Strict' })
      return c.json(TokenSchema.parse({ token }), 200)
    },
    (error) => {
      switch (error.type) {
        case 'InvalidCredentials':
          return c.json({ errors: ['invalid username or password'] }, 403)
      }
    },
  )
}
```

ハンドラが呼ぶユースケース `createToken` は、資格情報を確かめてからトークンを発行します（`src/usecases/auth.ts` から抜粋）。
ユースケースの入力も、domain と同じく `***Input`（ここでは `CreateTokenInput`）として zod で書いています。

<!-- prettier-ignore -->
```ts
export const CreateTokenInput = z
  .object({
    credentials: z
      .object({
        username: z.string().meta({ description: 'ユーザー名', example: 'admin' }),
        password: z.string().meta({ description: 'パスワード', example: 'password' }),
      })
      .readonly()
      .meta({
        description: '送られた資格情報',
        example: { username: 'admin', password: 'password' },
      }),
  })
  .readonly()
  .meta({
    description: 'ログインしてトークンを発行する入力',
    example: { credentials: { username: 'admin', password: 'password' } },
  })

/**
 * 資格情報を確かめ、正しければトークンを発行する。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant D as AuthDomain
 *   participant S as AuthService
 *   U->>D: isAuthenticated（既定の管理者と比べる）
 *   alt 一致しない
 *     Note over U: InvalidCredentials
 *   else 一致する
 *     U->>S: issueToken
 *     S-->>U: トークン
 *   end
 * ```
 *
 * @param input.credentials - 送られた資格情報
 * @returns 発行したトークン。資格情報が違えば InvalidCredentials
 */
export function createToken(input: z.infer<typeof CreateTokenInput>) {
  return AuthDomain.isAuthenticated({ registered: DEFAULT_ADMIN, given: input.credentials })
    ? ok(AuthService.issueToken({}))
    : err(invalidCredentials())
}
```

資格情報が正しいかの判断は、domain の純粋関数 `isAuthenticated` が受け持ちます（`src/domain/auth.ts` から抜粋）。
トークンの発行は乱数を使うので、`src/services/stores.ts` の `issueToken` に置いています。

<!-- prettier-ignore -->
```ts
export const IsAuthenticatedInput = z
  .object({
    registered: z
      .object({
        username: z.string().meta({ description: '登録されているユーザー名', example: 'admin' }),
        password: z.string().meta({ description: '登録されているパスワード', example: 'password' }),
      })
      .readonly()
      .meta({
        description: '登録されている資格情報',
        example: { username: 'admin', password: 'password' },
      }),
    given: z
      .object({
        username: z.string().meta({ description: '送られたユーザー名', example: 'admin' }),
        password: z.string().meta({ description: '送られたパスワード', example: 'password' }),
      })
      .readonly()
      .meta({
        description: '送られた資格情報',
        example: { username: 'admin', password: 'password' },
      }),
  })
  .readonly()
  .meta({
    description: '資格情報を確かめる入力',
    example: {
      registered: { username: 'admin', password: 'password' },
      given: { username: 'admin', password: 'password' },
    },
  })

/**
 * 送られた資格情報が、登録されている資格情報と一致するかを確かめる。
 *
 * @param input.registered - 登録されている資格情報
 * @param input.given - ログインで送られた資格情報
 * @returns ユーザー名とパスワードがどちらも一致すれば true
 * @example
 * isAuthenticated({ registered: { username: 'admin', password: 'password' }, given: { username: 'admin', password: 'password' } }) // true
 */
export function isAuthenticated(input: z.infer<typeof IsAuthenticatedInput>) {
  return (
    input.given.username === input.registered.username &&
    input.given.password === input.registered.password
  )
}
```

ポイントは次のとおりです。

- `@useAuth(NoAuth)` は `security: [{}]` になる。ログインは誰でも呼べる op だと、TypeSpec と生成コードの両方に明示される。
- エラー応答（400・403）を宣言したので、生成されたルートの `responses` に載る。本文のスキーマはどちらも `ErrorBodySchema` で、ハンドラも `{ errors: [...] }` の形で返す。
- トークンのモデルは `TokenResponse` ではなく `Token` と名付けている。封筒ではなくペイロードなので、`*Response` を付けない。予約の作成結果を `BookingConfirmation` にしたのも同じ理由である。
- `@operationId("createToken")` が、そのまま `operationId` になる。
- `Set-Cookie` は TypeSpec に書かず、ハンドラの `setCookie` で付ける。Cookie を返すことは、ドキュメントコメントに書いておく。
- `@extension("x-brand", "AuthToken")` を付けた `AuthToken` は、生成コードで `.brand<'AuthToken'>()` になる。`issueToken` が返す `token` はただの `string` ではなく `AuthToken` 型である。ハンドラは、それを `TokenSchema.parse` で生成されたスキーマに照らしてから返す。
- ハンドラは HTTP の応答を決めるだけで、判断はしない。資格情報が正しいかは `isAuthenticated` が `boolean` で答え、ユースケースがそれを `Result` に包む。ハンドラは `match` と `switch (error.type)` を使い、200 か 403 を返す。
- 異常系の応答（403）は `{ errors: [...] }` をそのまま返し、スキーマで検証しない。`switch` に `default` は書かない。扱い忘れた失敗があると、`tsconfig.json` の `noImplicitReturns` で型エラーになる。
- domain は neverthrow を使わず、判断の結果をただの値で返す。`Result`・`ResultAsync` で包み、副作用とつなぐのはユースケースと services の役目である。
- domain の関数の入力は、関数ごとに `***Input`（ここでは `IsAuthenticatedInput`）として zod で書く。関数は、`z.infer<typeof IsAuthenticatedInput>` 型の1つのオブジェクトを受け取る。domain は `zod` だけに依存し、Hono や生成コードには依存しない。
- TSDoc の `@param input.*`・`@returns` と domain の `@example` は、lint（`pnpm lint`）が求める。ハンドラとユースケースの mermaid のシーケンス図も同じである。

## 2.1 私たちのプロダクトはどのようなものか

### 2.1.1 本書のサンドボックス API について

#### 本の例：Java 版のインストール

本では、付録の手順で Java 製の restful-booker-platform をダウンロードし、ローカルで起動します。
UI には、ブラウザでローカルのアドレスを開いてアクセスします。

#### TypeScript 版：TypeSpec から生成して起動する

TypeScript 版では、`web-api-testing-typeScript/` で次のコマンドを実行します。

```sh
pnpm install
pnpm generate   # main.tsp から src/routes/index.ts を生成する（hono-takibi）
pnpm dev        # node src/server.ts
```

`src/server.ts` が、本と同じく API ごとに別ポートでサーバーを起動します。

| 役割        | ポート |
| ----------- | ------ |
| booking API | 3000   |
| auth API    | 3004   |
| message API | 3006   |

`src/server.ts` の全体は次のとおりです。

<!-- prettier-ignore -->
```ts
import { PORTS, startApi } from '#/platform.ts'

const running = await Promise.all([
  startApi(PORTS.booking),
  startApi(PORTS.auth),
  startApi(PORTS.message),
])

for (const { url } of running) console.info(`listening on ${url}`)
console.info(`OpenAPI: http://localhost:${PORTS.booking}/doc`)
```

ポイントは次のとおりです。

- TypeScript 版にあるのは booking・auth・message の3つの API だけで、room・branding・report の API と UI はない。
- 3つの API は、1つの TypeSpec（`main.tsp`）にまとめて設計してある。`@route("/booking")` などの名前空間が API ごとの区切りになる。
- アプリ（`src/index.ts`）は1つだけで、`startApi` はそれをポートを変えて起動する（`src/platform.ts`）。どのポートでも、3つの API のすべてのルートが動いている。
- booking API の問い合わせ先は、`src/services/clients.ts` の URL で決まっている。3004 番の `/auth/validate` と、3006 番の `/message/` である。
- 本の `https://automationintesting.online/` のように1つのホストですべての API を呼びたいときは、3000 番だけを使えばよい。ただし、booking API がほかの API を呼ぶので、3004 番と 3006 番も起動しておく。
- 本の room API の例は、TypeScript 版では同じ構造を持つ booking API に置き換えて試す。

## 2.2 restful-booker-platform についての知識を蓄える

### 2.2.1 プロダクトの調査

#### 本の例：HTTP クライアント（Postman）

本では、開発ツールでキャプチャした `GET /room/` を Postman にコピーし、次のように書き換えて送ります。

- URI を `/room/1` にする。
- HTTP メソッドを `OPTIONS` にし、レスポンスヘッダーの `Allow` を見る。
- リクエストヘッダーの Cookie に `token` が含まれることを確かめる。

```http
OPTIONS /room/ HTTP/1.1
Host: automationintesting.online
```

#### TypeScript 版：fetch で書き換えながら送る

Postman の代わりに、`fetch` で1行ずつ書き換えて送るスクリプト（`explore.ts`）を書きます。
`pnpm dev` を起動したまま、`node explore.ts` で実行します。
開発ツールで見つけた `GET /booking/summary?roomid=1` をそのまま送り、URI を変え、HTTP メソッドを `OPTIONS` に変えます。
最後にログインして、レスポンスの Cookie を調べます。

```ts
const base = "http://localhost:3000";

const show = async (label: string, response: Response) =>
  console.info(label, response.status, response.headers.get("allow"), await response.text());

await show("GET summary", await fetch(`${base}/booking/summary?roomid=1`));
await show("GET summary roomid=2", await fetch(`${base}/booking/summary?roomid=2`));
await show("OPTIONS /booking/", await fetch(`${base}/booking/`, { method: "OPTIONS" }));

const login = await fetch(`${base}/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username: "admin", password: "password" }),
});
console.info(login.status, login.headers.getSetCookie());
```

実行結果は次のとおりです。
この実行では、ほかの作業とポートが重ならないよう、3000 番の代わりに 4180 番で `startApi` を起動し、`base` もそれに合わせました。

```text
GET summary 200 null {"bookings":[]}
GET summary roomid=2 200 null {"bookings":[]}
OPTIONS /booking/ 404 null 404 Not Found
200 [ 'token=61cb984ca80b413f; Path=/; HttpOnly; SameSite=Strict' ]
```

ポイントは次のとおりです。

- 書き換えたリクエストをコードとして残せるので、Postman の Collections と同じく後で使い回せる。
- ログインのレスポンスの `Set-Cookie` から、本と同じく `token` という Cookie が認証に使われるとわかる。TypeSpec でも `ApiKeyAuth<ApiKeyLocation.cookie, "token">` と書いてある。
- ただし、`Set-Cookie` ヘッダーそのものは TypeSpec に書かれていない。レスポンスヘッダーは TypeSpec に書かず、Cookie はハンドラで付けているからである。TypeSpec だけを読むと、Cookie が返ることは `createToken` のドキュメントコメントからしかわからない。
- `OPTIONS /booking/` は 404 になり、`Allow` ヘッダーも返らない。TypeSpec に `OPTIONS` の操作はなく、Hono も `OPTIONS` に自動で応答しないからである。
- この「404 が返る」という観察自体が、本の Spring Boot 版との違いを示す新しい情報になる。

#### TypeScript 版：使えるメソッドを OpenAPI ドキュメントから調べる

TypeScript 版で使えるメソッドを知るには、アプリが公開している OpenAPI ドキュメント（`/doc`）の `paths` を読みます。
`paths` は、TypeSpec の `@route` と `@get`・`@post`・`@delete` から生成されたルートがもとになっています。
次のように、ドキュメントをもとに `OPTIONS` へ `Allow` を返すラッパー（`explorer.ts`）も作れます。
`allowOf` は、`/doc` の `paths` から、送られたパスに当てはまるテンプレートを探し、そのメソッドの一覧を返します。
`OPTIONS` 以外のリクエストは、そのままアプリに任せます。
ドキュメントの JSON は、型アサーションではなく zod の `parse` で読みます。

```ts
import { Hono } from "hono";
import * as z from "zod";

import app from "#/index.ts";

const OpenApiPaths = z
  .object({
    paths: z
      .record(z.string(), z.record(z.string(), z.unknown()).readonly())
      .readonly()
      .meta({ description: "パスごとの操作", example: { "/booking/{id}": { delete: {} } } }),
  })
  .readonly()
  .meta({
    description: "OpenAPI ドキュメントのうち paths",
    example: { paths: { "/booking/{id}": { delete: {} } } },
  });

const allowOf = async (path: string) => {
  const doc = OpenApiPaths.parse(await (await app.request("/doc")).json());
  const template = Object.keys(doc.paths).find((p) =>
    new RegExp(`^${p.replaceAll(/\{[^}]+\}/g, "[^/]+")}/?$`).test(path),
  );
  return template ? Object.keys(doc.paths[template] ?? {}).map((m) => m.toUpperCase()) : undefined;
};

export const explorer = new Hono()
  .options("*", async (c) => {
    const allow = await allowOf(c.req.path);
    return allow ? c.body(null, 204, { Allow: allow.join(", ") }) : c.notFound();
  })
  .all("*", (c) => app.fetch(c.req.raw));
```

`explorer.request('/booking/1', { method: 'OPTIONS' })` には `204` と `Allow: DELETE` が返ります。
`/booking/` への `OPTIONS` には `204` と `Allow: POST` が、`/booking/summary` には `204` と `Allow: GET` が返ります。

ポイントは次のとおりです。

- `request()` を使うと、サーバーを起動せずに Hono アプリへリクエストを送れる。調査用のスクリプトにも向いている。
- `/booking/{id}` に `DELETE` しかないことは、本の「`/room/1` という新しいエンドポイントが見つかる」に相当する発見である。TypeSpec の `Bookings` 名前空間を読んでも、`@route("/{id}")` の操作は `@delete` の `deleteBooking` だけだとわかる。
- アプリは1つなので、読むドキュメントも `/doc` の1つで足りる。booking・auth・message のすべてのパスが載っている。
- 調査のために本番コードを変える必要はない。既存のアプリを `app.fetch(request)` で呼ぶラッパーを書けばよい。

#### 本の例：プロキシツール（Wireshark）

本では、Wireshark で loopback のトラフィックをキャプチャし、`POST /room` を送ります。
すると room API が `localhost:3004/auth/validate` を呼んでいることがわかります。

```http
POST /room HTTP/1.1
Host: 192.168.3.3:3004
Content-Type: application/json

{
  "roomNumber": "100",
  "type": "Single",
  ...
}
```

#### TypeScript 版：各 API の前に logger を挟む

ネットワークを傍受する代わりに、アプリの前に `hono/logger` を挟み、ポートごとに起動します（`log-traffic.ts`）。
どのポート（役割）にどのリクエストが届いたかが、API 名つきで表示されます。
`pnpm dev` の代わりに、`node log-traffic.ts` で起動します。

```ts
import { Hono } from "hono";
import { logger } from "hono/logger";

import app from "#/index.ts";
import { PORTS, start } from "#/platform.ts";

const withLog = (name: string) =>
  new Hono()
    .use(logger((line) => console.info(`[${name}] ${line}`)))
    .all("*", (c) => app.fetch(c.req.raw));

await Promise.all([
  start(withLog("booking"), PORTS.booking),
  start(withLog("auth"), PORTS.auth),
  start(withLog("message"), PORTS.message),
]);
```

ログインしてから `DELETE /booking/1` を送り、続けて連絡先つきの `POST /booking/` を送ると、次のように表示されます。
この実行では、ほかの作業とポートが重ならないよう、3000・3004・3006 番の代わりに 4100・4104・4106 番で起動しました。
booking API が呼ぶ 3004 番と 3006 番は、MSW で 4104 番と 4106 番に転送しています。

```text
[auth] <-- POST /auth/login
[auth] --> POST /auth/login 200 2ms
[booking] <-- DELETE /booking/1
[auth] <-- POST /auth/validate
[auth] --> POST /auth/validate 200 1ms
[booking] --> DELETE /booking/1 404 11ms
[booking] <-- POST /booking/
[message] <-- POST /message/
[message] --> POST /message/ 201 1ms
[booking] --> POST /booking/ 201 8ms
```

ポイントは次のとおりです。

- `DELETE /booking/1` の処理中に `[auth] POST /auth/validate` が出ることから、booking API が auth API に依存しているとわかる。本の room API と auth API の関係と同じである。
- `POST /booking/` の処理中に `[message] POST /message/` が出ることから、booking API が message API にも依存しているとわかる。第5章と第9章で使う関係である。
- この依存は TypeSpec には書かれていない。TypeSpec が表すのは各 API の外から見た契約だからである。API の内部でほかの API を呼ぶことは、`src/services/clients.ts` の `requestTokenValidation`・`sendMessage` に現れる。問い合わせ先の URL も、そこに書いてある。
- Wireshark と違い、OS の権限やネットワークカードの対応を気にせず、API 間のやり取りを観察できる。
- ただし、この方法が使えるのは自分で起動できる API だけである。よその場所にデプロイされた API には使えない点は、本の Wireshark と同じである。

### 2.2.2 プロダクト操作以外の調査

#### 本の例：対話的な API ドキュメント（Swagger UI）

本では、room API の Swagger UI（`https://automationintesting.online/room/swagger-ui/index.html`）を使います。
エンドポイントの一覧を見て、その場でリクエストを送ります。

#### TypeScript 版：TypeSpec から /doc までの流れ

TypeScript 版の OpenAPI ドキュメント（`/doc`）は、次の流れで作られます。

```mermaid
flowchart LR
    Spec["main.tsp<br/>（手で書く）"] --> Gen["pnpm generate<br/>hono-takibi"]
    Gen --> Routes["src/routes/index.ts<br/>ルート"]
    Gen --> Entry["src/index.ts<br/>ルートとハンドラの登録、app.doc()"]
    Routes --> Entry
    Entry --> Doc["GET /doc<br/>OpenAPI（JSON）"]
```

予約の削除を例に、それぞれの段階を見ます。
まず、TypeSpec の `deleteBooking` です（`main.tsp` から抜粋）。

```tsp
/** 予約の ID。予約の削除などで、部屋の ID と取り違えないようブランド型にする */
@extension("x-brand", "BookingId")
@minValue(1)
scalar BookingId extends int32;
```

```tsp
/** 予約を削除する。auth API が発行したトークンがいる。auth API に問い合わせられなければ 503 を返す */
@useAuth(TokenAuth)
@delete
@route("/{id}")
@operationId("deleteBooking")
op deleteBooking(
  /** 削除する予約の ID */
  @path @example(1) id: BookingId,
): {
  @statusCode statusCode: 202;
} | BadRequestResponse | ForbiddenResponse | NotFoundResponse | ServiceUnavailableResponse;
```

エラーの封筒（`*Response`）は、本と同じく `{ "errors": [...] }` 形式の `ErrorBody` を本文にしています（`main.tsp` から抜粋）。

```tsp
/** エラーの内容の一覧。検証エラーなら「フィールド: 理由」の形式 */
model ErrorMessageList is Array<string>;

/**
 * エラーレスポンスの本文。restful-booker-platform と同じく、すべてのエラーでこの形を使う
 */
@example(#{ errors: #["firstname: Too small: expected string to have >=3 characters"] })
model ErrorBody {
  /** エラーの内容 */
  errors: ErrorMessageList;
}

/** 403 Forbidden：認証に失敗した、またはトークンが無効 */
@error
model ForbiddenResponse {
  @statusCode statusCode: 403;
  @body body: ErrorBody;
}

/** 503 Service Unavailable：依存先の API（auth API など）に問い合わせられない */
@error
model ServiceUnavailableResponse {
  @statusCode statusCode: 503;
  @body body: ErrorBody;
}
```

`pnpm generate` を実行すると、hono-takibi が次のスキーマとルートを生成します（`src/routes/index.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
export const BookingIdSchema = z
  .int32()
  .min(1)
  .brand<'BookingId'>()
  .openapi({
    description: '予約の ID。予約の削除などで、部屋の ID と取り違えないようブランド型にする',
  })
  .openapi('BookingId')
```

<!-- prettier-ignore -->
```ts
export const deleteBookingIdRoute = createRoute({
  method: 'delete',
  path: '/booking/{id}',
  tags: ['Booking'],
  description:
    '予約を削除する。auth API が発行したトークンがいる。auth API に問い合わせられなければ 503 を返す',
  operationId: 'deleteBooking',
  request: {
    params: z.object({
      id: z.preprocess(
        (val) =>
          typeof val === 'string' &&
          /^-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(val) &&
          (!/^-?\d+$/.test(val) || Number.isSafeInteger(Number(val)))
            ? Number(val)
            : val,
        BookingIdSchema.openapi({
          param: {
            name: 'id',
            in: 'path',
            required: true,
            description: '削除する予約の ID',
            schema: { $ref: '#/components/schemas/BookingId' },
          },
        }),
      ),
    }),
  },
  responses: {
    202: {
      description:
        'The request has been accepted for processing, but processing has not yet completed.',
    },
    400: {
      description: '400 Bad Request：リクエストの形式や値が不正',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
    403: {
      description: '403 Forbidden：認証に失敗した、またはトークンが無効',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
    404: {
      description: '404 Not Found：対象のリソースが存在しない',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
    503: {
      description: '503 Service Unavailable：依存先の API（auth API など）に問い合わせられない',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
  },
  security: [{ ApiKeyAuth: [] }],
} as const)
```

アプリの入口（`src/index.ts`）も、hono-takibi の雛形です。
ルートとハンドラの登録は生成されたものです。
`OpenAPIHono` のオプション（`strict: false` と `defaultHook`）、セキュリティスキームの登録、ドキュメントを公開する `app.doc()` を書き足しています。
書き足した部分は、`pnpm generate` で生成し直しても残ります。
`src/index.ts` の全体は次のとおりです。

<!-- prettier-ignore -->
```ts
import { OpenAPIHono } from '@hono/zod-openapi'
import {
  ApiKeyAuthSecurityScheme,
  deleteBookingIdRoute,
  getBookingActuatorHealthRoute,
  getBookingReportRoute,
  getBookingSummaryRoute,
  postAuthLoginRoute,
  postAuthValidateRoute,
  postBookingRoute,
  postMessageRoute,
} from '#/routes'
import {
  deleteBookingIdRouteHandler,
  getBookingActuatorHealthRouteHandler,
  getBookingReportRouteHandler,
  getBookingSummaryRouteHandler,
  postAuthLoginRouteHandler,
  postAuthValidateRouteHandler,
  postBookingRouteHandler,
  postMessageRouteHandler,
} from '#/handlers'

const app = new OpenAPIHono({
  strict: false,
  defaultHook: (result, c) => {
    if (result.success) return undefined
    return c.json(
      { errors: result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) },
      400,
    )
  },
})

export const api = app
  .openapi(getBookingActuatorHealthRoute, getBookingActuatorHealthRouteHandler)
  .openapi(getBookingSummaryRoute, getBookingSummaryRouteHandler)
  .openapi(getBookingReportRoute, getBookingReportRouteHandler)
  .openapi(postBookingRoute, postBookingRouteHandler)
  .openapi(deleteBookingIdRoute, deleteBookingIdRouteHandler)
  .openapi(postAuthLoginRoute, postAuthLoginRouteHandler)
  .openapi(postAuthValidateRoute, postAuthValidateRouteHandler)
  .openapi(postMessageRoute, postMessageRouteHandler)

app.openAPIRegistry.registerComponent('securitySchemes', 'ApiKeyAuth', ApiKeyAuthSecurityScheme)

app.doc('/doc', {
  openapi: '3.0.0',
  info: { version: '1.0.0', title: 'restful-booker-platform' },
})

export default app
```

`defaultHook` は、生成されたスキーマの検証エラーを `{ "errors": [...] }` 形式の 400 にします。
`registerComponent` は、`ApiKeyAuth`（Cookie の `token`）を OpenAPI ドキュメントに登録します。
`deleteBookingIdRoute` の `security` が指しているのが、このセキュリティスキームです。

手で書くのは、ハンドラの中身です（`src/handlers/booking.ts` から抜粋）。
Cookie の `token` は、TypeSpec の `security`（`@useAuth`）で宣言しているだけで、生成されたルートは検証しません。
ハンドラは `getCookie` で受け取るだけで、`AuthToken` として読めるかと、有効かどうかはユースケースが確かめます。

<!-- prettier-ignore -->
```ts
/**
 * `DELETE /booking/{id}` ハンドラ。auth API でトークンを確かめてから予約を削除する。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as Client
 *   participant H as Handler
 *   participant U as UseCase
 *   C->>H: DELETE /booking/1（Cookie: token）
 *   H->>U: deleteBooking
 *   alt 消せた
 *     U-->>H: 予約 ID
 *     H-->>C: 202
 *   else トークンがない・無効
 *     U-->>H: TokenRejected
 *     H-->>C: 403 ErrorBody
 *   else 予約がない
 *     U-->>H: BookingNotFound
 *     H-->>C: 404 ErrorBody
 *   else auth API につながらない
 *     U-->>H: AuthUnavailable
 *     H-->>C: 503 ErrorBody
 *   end
 * ```
 */
export const deleteBookingIdRouteHandler: RouteHandler<typeof deleteBookingIdRoute> = async (c) => {
  const data = c.req.valid('param')
  const token = getCookie(c, 'token')
  return BookingUseCase.deleteBooking({
    id: data.id,
    ...(token === undefined ? {} : { token }),
  }).match(
    () => c.body(null, 202),
    (error) => {
      switch (error.type) {
        case 'TokenRejected':
          return c.json({ errors: ['token is missing or invalid'] }, 403)
        case 'BookingNotFound':
          return c.json({ errors: [`booking ${error.id} not found`] }, 404)
        case 'AuthUnavailable':
          return c.json({ errors: ['auth API is unavailable'] }, 503)
      }
    },
  )
}
```

ユースケース `deleteBooking` は、まず Cookie の値が `AuthToken` として読めるかを確かめます。
そのうえで auth API に問い合わせ、応答のステータスコードを domain の `isTokenAccepted` で判断します。
有効なら予約を消します（`src/usecases/booking.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
export const DeleteBookingInput = z
  .object({
    id: z
      .int32()
      .min(1)
      .brand<'BookingId'>()
      .meta({ description: '削除する予約の ID', example: 1 }),
    token: z.string().exactOptional().meta({
      description: 'Cookie で送られたトークン。まだ確かめていない文字列',
      example: 'abc123',
    }),
  })
  .readonly()
  .meta({
    description: '予約を削除する入力',
    example: { id: 1, token: 'abc123' },
  })

/**
 * 予約を削除する。先に auth API でトークンを確かめる。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant S as BookingService
 *   participant D as BookingDomain
 *   Note over U: Cookie の値が AuthToken として読めなければ TokenRejected
 *   U->>S: requestTokenValidation（auth API に問い合わせる）
 *   alt auth API につながらない
 *     S-->>U: AuthUnavailable
 *   else 応答した
 *     S-->>U: ステータスコード
 *     U->>D: isTokenAccepted
 *     Note over U: 有効でなければ TokenRejected
 *     U->>S: removeBooking
 *     alt 予約がない
 *       Note over U: BookingNotFound
 *     else 消せた
 *       Note over U: 予約 ID
 *     end
 *   end
 * ```
 *
 * @param input.id - 削除する予約の ID
 * @param input.token - Cookie で送られたトークン
 * @returns 削除した予約 ID。TokenRejected / AuthUnavailable / BookingNotFound で失敗する
 */
export function deleteBooking(input: z.infer<typeof DeleteBookingInput>) {
  const token = z.string().brand<'AuthToken'>().safeParse(input.token)
  if (!token.success) return errAsync(tokenRejected())
  return BookingService.requestTokenValidation({ token: token.data }).andThen((status) => {
    if (!BookingDomain.isTokenAccepted({ status })) return errAsync(tokenRejected())
    return BookingService.removeBooking({ id: input.id })
      ? okAsync(input.id)
      : errAsync(bookingNotFound(input.id))
  })
}
```

`pnpm dev` を起動して `http://localhost:3000/doc` を開くと、OpenAPI ドキュメント（JSON）が返ります。
`/booking/{id}` の部分は次のとおりです（実際の出力を抜粋）。
この実行では、3000 番の代わりに 4180 番で `startApi` を起動しました。
どのポートでも同じアプリなので、ドキュメントは同じです。

```json
{
  "delete": {
    "tags": ["Booking"],
    "description": "予約を削除する。auth API が発行したトークンがいる。auth API に問い合わせられなければ 503 を返す",
    "operationId": "deleteBooking",
    "security": [{ "ApiKeyAuth": [] }],
    "parameters": [
      {
        "schema": { "$ref": "#/components/schemas/BookingId" },
        "required": true,
        "description": "削除する予約の ID",
        "name": "id",
        "in": "path"
      }
    ],
    "responses": {
      "202": {
        "description": "The request has been accepted for processing, but processing has not yet completed."
      },
      "400": {
        "description": "400 Bad Request：リクエストの形式や値が不正",
        "content": {
          "application/json": { "schema": { "$ref": "#/components/schemas/ErrorBody" } }
        }
      },
      "403": {
        "description": "403 Forbidden：認証に失敗した、またはトークンが無効",
        "content": {
          "application/json": { "schema": { "$ref": "#/components/schemas/ErrorBody" } }
        }
      },
      "404": {
        "description": "404 Not Found：対象のリソースが存在しない",
        "content": {
          "application/json": { "schema": { "$ref": "#/components/schemas/ErrorBody" } }
        }
      },
      "503": {
        "description": "503 Service Unavailable：依存先の API（auth API など）に問い合わせられない",
        "content": {
          "application/json": { "schema": { "$ref": "#/components/schemas/ErrorBody" } }
        }
      }
    }
  }
}
```

Swagger UI で見たい場合は、`@hono/swagger-ui` を追加します（このリポジトリには入っていないので、`pnpm add @hono/swagger-ui` が必要です）。

```ts
import { swaggerUI } from "@hono/swagger-ui";

app.get("/swagger-ui", swaggerUI({ url: "/doc" }));
```

ポイントは次のとおりです。

- TypeSpec のドキュメントコメント（`/** 予約を削除する。… */`）が、生成されたルートの `description` を経て、`/doc` の `description` になる。調査で読む説明文の出どころは TypeSpec である。
- `@operationId("deleteBooking")` が、そのまま `operationId` になる。一方、ルートの名前 `deleteBookingIdRoute` はメソッドとパスから決まるので、`@operationId` を付けても変わらない。
- 400・403・404・503 の `description` は、封筒（`ForbiddenResponse` など）のドキュメントコメントから来る。本文のスキーマはどれも `ErrorBody` である。
- 存在しない予約に `DELETE /booking/1` を送ると、実際に `404 {"errors":["booking 1 not found"]}` が返る。auth API に問い合わせられないときは `503 {"errors":["auth API is unavailable"]}` が返る。この 503 は `test/unit/api.test.ts` で確かめている。
- ハンドラの `switch` は、ユースケースが返しうる失敗（`TokenRejected`・`BookingNotFound`・`AuthUnavailable`）を1つずつ HTTP の応答に変える。どれも、TypeSpec に宣言したステータスコード（403・404・503）である。
- `id` は `BookingId` スカラーなので、ハンドラが受け取る `data.id` は `BookingId` 型になる。部屋の ID（`RoomId`）を `deleteBooking` に渡すと型エラーになる。
- `hono-takibi.config.ts` で `readonly: true` を指定しているので、ルートは `as const` つきで生成される。セキュリティスキームも `as const` つきで生成される（`{ type: 'apiKey', in: 'cookie', name: 'token' } as const`）。そのため `registerComponent` にそのまま渡せる。
- `@useAuth(TokenAuth)` は `security: [{ ApiKeyAuth: [] }]` になる。ただし、生成されたルートは Cookie の `token` を検証しない。検証は、ユースケース `deleteBooking` が `src/services/clients.ts` の `requestTokenValidation` で auth API に問い合わせて行う。ドキュメントに書かれた認証が実際に効いているかは、リクエストを送って確かめる必要がある。
- `info`（タイトルやバージョン）は生成されず、`app.doc()` の第2引数に手で書く。TypeSpec の `@service(#{ title: "restful-booker-platform" })` と食い違わないかは、レビューで確かめる。
- ドキュメントに書かれていない動作（`OPTIONS` が 404 になるなど）は、実際にリクエストを送らないとわからない。

#### TypeScript 版：TypeSpec から直接出した OpenAPI との違い

`tsp compile main.tsp --emit @typespec/openapi3` を使うと、TypeSpec から OpenAPI を直接出力できます。
この出力と `/doc` を比べると、同じ TypeSpec から作ったのに食い違う箇所が見つかります。

| 箇所                            | `tsp compile` の出力                                                  | `/doc`                                            |
| ------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------- |
| `Booking.totalprice` の型       | `type: integer`、`format: int32`                                      | `"type": "number"`（`format` なし）               |
| `BookingDates` の `description` | `宿泊日。チェックアウトはチェックインより後でなければならない`        | `"予約済みの宿泊日"`                              |
| 予約 ID のスキーマ              | `BookingId`（`type: integer`・`format: int32`・`x-brand: BookingId`） | `BookingId`（`"type": "number"`、`x-brand` なし） |

ポイントは次のとおりです。

- `totalprice` は、生成コードでは `z.int32()` である。しかし `@hono/zod-openapi` が OpenAPI へ変換すると `number` になる。調査の段階では「整数しか受け付けない」ことがドキュメントから読み取れない。
- `BookingDates` の説明は、`BookingSummaryItem.bookingDates` に付けた説明（`予約済みの宿泊日`）で上書きされている。生成コードが `BookingDatesSchema.openapi({ description: '予約済みの宿泊日' })` のように、登録済みのスキーマに説明を足しているためである。予約 ID の `BookingId` の説明も、同じ理由で `採番された予約 ID` に上書きされている。
- その結果、「チェックアウトはチェックインより後」という制約の説明が `/doc` から消えている。ドキュメントは実装から作られるが、それでも元の設計と一致するとは限らない。
- 予約 ID のスキーマは、どちらでも `BookingId` という名前で登録される。`DELETE /booking/{id}` の `id` も、どちらでも `#/components/schemas/BookingId` を参照し、参照先は存在する。
- スカラーの名前を PascalCase にしているのは、このためである。hono-takibi は、スキーマを PascalCase の名前で登録する。一方、パスやクエリのパラメーターの `$ref` には、スカラーの名前をそのまま書く。スカラーを `bookingId` と camelCase で名付けると、`/doc` の `$ref` が存在しない `bookingId` を指してしまう。名前を PascalCase にそろえておけば、2つが一致する。
- ブランド型は Zod と TypeScript の型にだけ現れ、`/doc` には `x-brand` として残らない。予約 ID と部屋の ID を取り違えないという約束は、ドキュメントの読み手には見えない。
- 調査では、TypeSpec と `/doc` の両方を読むとよい。

#### 本の例：ソースコードを読む

本では、モジュール名・パッケージ名・クラス名・`pom.xml` などに注目してコードベースを読みます。
たとえば room API の `AuthRequests` クラスは、auth API との通信を示唆します。

#### TypeScript 版：TypeSpec と層ごとのコードを読む

TypeScript 版で同じ観点を当てはめると、次のことがわかります。

| 注目点                 | TypeScript 版での場所                                                              | わかること                                                               |
| ---------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 設計                   | `main.tsp` の `Bookings`・`Auth`・`Messages` 名前空間                              | API が3つあり、それぞれのエンドポイントと制約がわかる                    |
| ドキュメントコメント   | `createTokenValidation` の「booking API が予約の削除前に呼ぶ」                     | booking API が auth API に依存する                                       |
| ドキュメントコメント   | `createMessage` の「booking API が新しい予約を通知するのに使う」                   | booking API が message API に依存する                                    |
| 生成物                 | `src/routes/index.ts`                                                              | 生成物なので手で編集しない。設計を知るには TypeSpec を読む               |
| ディレクトリの名前     | `src/handlers`・`src/usecases`・`src/domain`・`src/services`                       | HTTP、手順、判断、副作用が分かれている。外部との通信は `services` にある |
| 関数の名前             | `src/services/clients.ts` の `requestTokenValidation`・`sendMessage`               | auth API の `/auth/validate` と message API の `/message/` を呼ぶ        |
| 問い合わせ先の URL     | `src/services/clients.ts` の `fetch` の引数                                        | booking API は 3004 番の auth API と 3006 番の message API を呼ぶ        |
| 失敗の型               | `src/errors/index.ts` の `authUnavailable`・`notifyFailed`                         | auth API や message API に届かない場合が、失敗の種類として決められている |
| 依存コード記述ファイル | `package.json`                                                                     | `@typespec/*`・`hono-takibi` で設計から生成し、`neverthrow` で失敗を表す |
| コードのコメント       | `createBooking`（`src/usecases/booking.ts`）の「通知に失敗しても予約は成立させる」 | message API が落ちていても予約は保存される                               |

ポイントは次のとおりです。

- `main.tsp` では、どの op・モデル・プロパティにもドキュメントコメントを書いている。そのため、本の Java のコードベースよりも説明文から多くのことを読み取れる。
- ただし、API 間の依存は TypeSpec のコメントに書いてあるだけで、契約としては表されていない。実際の呼び出しと問い合わせ先の URL は、`src/services/clients.ts` で確かめる。
- 本の `AuthRequests` クラスにあたるのが `src/services/clients.ts` である。副作用を `services` にだけ置いているので、ほかの API との通信を探すときに読む場所が限られる。
- `src/errors/index.ts` の失敗の一覧は、テストのアイデアの一覧にもなる。`AuthUnavailable` は「auth API に届かないと 503」、`NotifyFailed` は「通知に失敗しても予約は成立する」につながる。
- コメントから読み取った「通知に失敗しても予約は成立する」という動作は、第5章の探索テストで確かめる対象になる。

## 2.3 理解の定着

### 2.3.2 モデルの作り方

#### 本の例：段階的に広げたモデル（図2-8）

本では、UI → API → room・auth と段階的にモデルを広げ、最後に room から auth への依存を点線で描きます（図2-8）。

#### TypeScript 版：コードから読み取ったモデル

ここまでの調査（logger の出力、TypeSpec、層ごとのコード）から、TypeScript 版のモデルは次のように描けます。

```mermaid
flowchart TD
    Client["テスト・HTTP クライアント"]
    subgraph App["src/index.ts（1つのアプリを、ポートを変えて起動する）"]
        Booking["booking API（:3000）"]
        Auth["auth API（:3004）"]
        Message["message API（:3006）"]
    end
    Spec["main.tsp"] -. "hono-takibi で生成" .-> App
    Client --> Booking
    Client --> Auth
    Booking -. "POST /auth/validate<br/>（requestTokenValidation）" .-> Auth
    Booking -. "POST /message/<br/>（sendMessage）" .-> Message
```

ポイントは次のとおりです。

- booking は auth と message の両方に依存しているので、テストではまず auth と message のふるまいを押さえる必要がある。
- 点線の矢印1本ごとに、「相手が落ちていたらどうなるか」というテストのアイデアが生まれる。第5章と第8章では、この矢印の先をモックに差し替える。
- 3つの API のルートは同じ TypeSpec から生成されている。TypeSpec を変えると3つの API がまとめて変わるので、モデルにも生成元として描いておく。
- 3つの API は同じアプリで、点線の矢印の行き先は `src/services/clients.ts` の URL（3004 番と 3006 番）に決まっている。矢印の先をモックに差し替えるときは、同じポートでモックを起動するか、MSW でリクエストを横取りする。
- 本の Mermaid 図と同じく、モデルはテキストなのでリポジトリに置いてレビューできる。

## まとめ

- restful-booker-platform のインストールは、TypeScript 版では `pnpm generate`・`pnpm dev` に置き換わる。ルートとアプリの雛形は TypeSpec から hono-takibi で生成し、ハンドラの中身と、ユースケース・domain・services は手で書く。
- `main.tsp` は、ドキュメントコメント・`@useAuth`・エラー応答・`@operationId`・`@example` をどの op にもそろえて書く。エラーの本文はすべて `ErrorBody` にし、`Set-Cookie` のようなレスポンスヘッダーはハンドラで付ける。
- Postman でのリクエストの書き換えは、`fetch` や `app.request()` のスクリプトで再現でき、そのままコードとして残せる。
- Hono は `OPTIONS` に自動で応答しない。使えるメソッドは OpenAPI ドキュメントの `paths` か、TypeSpec の `@route` と HTTP メソッドのデコレーターから調べられる。
- アプリは1つで、どのポートでも3つの API のすべてのルートに応える。booking API の問い合わせ先は、`src/services/clients.ts` の URL に決まっている。
- Wireshark による API 間トラフィックの観察は、`hono/logger` をアプリの前に挟んでポートごとに起動することで代用できる。API 間の依存は TypeSpec には現れない。
- `/doc` は、TypeSpec のドキュメントコメントと制約が生成ルートを経て出力されたものである。ただし、TypeSpec との食い違いがあるので、あわせて読む。`int32` が `number` になる、`BookingDates` の説明が上書きされる、ブランド型が残らない、といったものである。
- API 間の依存関係は、TypeSpec のドキュメントコメントと `src/services/clients.ts` の関数名から読み取り、モデルに描ける。
