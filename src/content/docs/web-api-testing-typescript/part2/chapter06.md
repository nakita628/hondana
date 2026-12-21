---
title: "第6章 Web API テストの自動化（TypeScript 版）"
---

[第6章の要約](https://github.com/takibilab/tsundoku/blob/main/web-api-testing/part2/chapter06.md)に出てくる Java（JUnit 5 + REST Assured + Jackson）の例を、TypeScript（Vitest + `fetch`）に置き換えて解説します。
テスト対象の API は、Hono と `@hono/zod-openapi` で作り直した restful-booker-platform です。

API 側のコード（Zod スキーマと `createRoute`）は手書きしていません。
TypeSpec（`main.tsp`）を書き、hono-takibi で生成しています（`src/routes/index.ts`）。
アプリの入口（`src/index.ts`）とハンドラ（`src/handlers/*.ts`）の雛形も hono-takibi が生成します。
手で書くのは、ハンドラの中身と、そこから呼ぶ手順（`src/usecases/`）・判断（`src/domain/`）・副作用（`src/services/`）です。
一方、テストのコード（`test/`）は本と同じく手書きです。

この文書で扱う例は次のとおりです。

| 節    | 本の例（Java）                                       | TypeScript 版                                                     |
| ----- | ---------------------------------------------------- | ----------------------------------------------------------------- |
| 6.2   | `https://automationintesting.online/` の API         | TypeSpec → hono-takibi で生成した API                             |
| 6.2.1 | `pom.xml` の依存関係                                 | `package.json` の `devDependencies`                               |
| 6.2.2 | `checks`/`requests`/`payloads` パッケージ            | `test/ch06`/`test/support/requests.ts`/`test/support/payloads.ts` |
| 6.3.1 | `getBookingSummaryShouldReturn200`（空 → GET → 200） | Vitest の `test` と `BookingApi.getBookingSummary`                |
| 6.3.2 | `BookingDates`/`Booking` の POJO と `postBooking`    | TypeScript の型と `fetch` の POST                                 |
| 6.3.3 | `BookingResponse`/`Auth`/`BaseApi`/`AuthApi`         | 型、`BaseApi` の継承、Cookie の取り出し                           |
| 6.3.3 | GraphQL のクエリを送る例                             | `fetch` でクエリを JSON として送る                                |
| 6.3.4 | `maven-failsafe-plugin` と `*IT`                     | `*.it.test.ts` と `package.json` のスクリプト                     |

完成形のチェックは `test/ch06/booking-api.it.test.ts` にあり、`pnpm test:ch06` で実行できます。

## 6.1 オートメーションの効果的な活用方法

この節にはコード例がありません。
「オートメーションは変化検出器である」「リスクを尺度に自動化の対象を選ぶ」という考え方は、言語やツールが変わってもそのまま当てはまります。

- 6.3 で作る3つのチェックも、ステータスコードだけを見る変化検出器である。
- 型があるからといって、TypeScript の自動チェックが人間の観察の代わりになるわけではない。

## 6.2 Web API オートメーションツールのセットアップ

本は `https://automationintesting.online/` に対してチェックを実行します。
TypeScript 版では、Hono で作ったアプリをテストから起動して使います。
起動するのは `src/platform.ts` の `startApi` です。6.3 のチェックは、booking API として 3000 番ポートを、auth API として 3004 番ポートを起動します。

### テスト対象の API の作り方

本はテスト対象の API の作り方には触れません。
TypeScript 版では、次の3段階でテスト対象の API を作っています。

1. `main.tsp` に、booking・auth・message の3つの API を TypeSpec で書く。
2. `pnpm generate`（hono-takibi）で、Zod スキーマと `createRoute` を `src/routes/index.ts` に生成する。あわせて、アプリの入口（`src/index.ts`）とハンドラの雛形（`src/handlers/*.ts`）を生成する。
3. ハンドラの中身を手で書く。ハンドラはユースケース（`src/usecases/`）を1つ呼び、その結果を HTTP の応答に変える。

hono-takibi の設定は次のとおりです（`hono-takibi.config.ts`）。

```ts
import { defineConfig } from "hono-takibi";

export default defineConfig({
  input: "main.tsp",
  output: "./src/routes/index.ts",
  pathAlias: "#/",
  exportSchemas: true,
  exportSecuritySchemes: true,
  readonly: true,
  template: { routeHandler: true },
});
```

- `output` の `src/routes/index.ts` は生成物で、手で編集しない。API を変えるときは `main.tsp` を直して `pnpm generate` する。
- 生成物からは、ルート（`xxxRoute`）を export する。
- `exportSchemas: true` で、Zod スキーマ（`BookingSchema` など）も export する。
- `exportSecuritySchemes: true` で、セキュリティスキーム（`ApiKeyAuthSecurityScheme`）も export する。
- 型（`Booking` など）は export しない。
- export したスキーマは、ハンドラが正常系の応答を `XxxSchema.parse(...)` で確かめるのに使う。異常系（4xx・5xx）の応答は確かめず、`c.json({ errors: [...] }, 403)` のようにそのまま返す。
- `readonly: true` にすると、オブジェクトと配列の Zod スキーマに `.readonly()` がつき、ルートとセキュリティスキームは `as const` になる。ハンドラが受け取る値は読み取り専用になり、ルートの `path` や `operationId` はリテラル型になる。
- `pathAlias: '#/'` にすると、雛形の import が `'#/routes'` や `'#/handlers'` になる。`#/` は `package.json` の `imports` に登録した別名で、Node がそのまま解決する。
- `template: { routeHandler: true }` にすると、アプリの入口とハンドラの雛形も生成する。op を足して生成し直すと、足した op のハンドラだけが雛形として追記される（第8章の 8.1.3）。

アプリの入口（`src/index.ts`）は次のとおりです。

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

- import とルートの登録（`.openapi(...)`）は、hono-takibi の雛形が書いたものである。
- 書き足したのは3つである。`new OpenAPIHono` のオプション（`strict: false` と `defaultHook`）、セキュリティスキームの登録、`app.doc('/doc')` である。書き足した部分は、`pnpm generate` で生成し直しても残る。
- `defaultHook` は、Zod の検証に失敗したリクエストへ `{ errors: [...] }` の 400 を返す。共通の部品にはせず、入口にインラインで書いている。
- `strict: false` にすると、末尾スラッシュつきのパス（`/booking/` や `/message/`）も、生成されたルート（`/booking`、`/message`）に一致する。
- アプリは1つだけである。booking・auth・message の3つの API のルートが、すべてこのアプリに登録されている。どのポートで起動しても、すべてのルートに応える。
- booking API が問い合わせる auth API と message API の URL は、`src/services/clients.ts` に書いてある。auth API は `http://localhost:3004/auth/validate`、message API は `http://localhost:3006/message/` である。
- 保存先（`src/services/stores.ts`）はプロセスに1つで、どのポートからも同じものを使う。
- OpenAPI ドキュメントは、どのポートでも `/doc` にある。

アプリを起動するのは `src/platform.ts` です。

<!-- prettier-ignore -->
```ts
import { serve, type ServerType } from '@hono/node-server'

import app from '#/index.ts'

export const PORTS = { booking: 3000, auth: 3004, message: 3006 } as const

export type Running = { readonly url: string; readonly close: () => Promise<void> }

type Fetchable = { fetch: (request: Request) => Response | Promise<Response> }

export function start(target: Fetchable, port: number): Promise<Running> {
  return new Promise((resolve) => {
    const server: ServerType = serve({ fetch: (request) => target.fetch(request), port }, () =>
      resolve({
        url: `http://localhost:${port}`,
        close: () =>
          new Promise<void>((done, fail) => {
            server.close((error) => (error ? fail(error) : done()))
          }),
      }),
    )
  })
}

export function startApi(port: number): Promise<Running> {
  return start(app, port)
}
```

- `startApi(PORTS.booking)` は、アプリを 3000 番ポートで起動し、停止用の `close` を返す。
- `start` は、`fetch` を持つ値ならアプリ以外も起動できる。第8章の手作りのモックはこれで起動する。
- `pnpm dev`（`node src/server.ts`）は、3000・3004・3006 の3つのポートで同じアプリを起動する。TypeScript のファイルを `node` で直接実行し、型は Node が取り除く。

`main.tsp` には `tspconfig.yaml` を置いていません。
`main.tsp` は、次の方針で書いています。

- エラーの本文はすべて `ErrorBody`（`{ "errors": [...] }`、`application/json`）にする。本の restful-booker-platform と同じ形である。応答のエンベロープは `BadRequestResponse`・`ForbiddenResponse`・`NotFoundResponse`・`ServiceUnavailableResponse` である。名前の末尾の `Response` は、`@statusCode` と `@body` を持つエンベロープにだけつける。
- どの op にも、成功の応答に加えてエラーの応答を宣言する。
- どの op にも、認証の指定（`@useAuth(TokenAuth)` か `@useAuth(NoAuth)`）を明示する。
- どのモデルにも、モデル単位の `@example(#{...})` をつける。
- どの op にも `@operationId` をつける。
- コメントはすべて `/** */` で書く。`//` のコメントは OpenAPI ドキュメントに載らないので使わない。
- 配列は名前をつけたモデルにする。例は `model ErrorMessageList is Array<string>` である。
- ID とトークンは、`@extension("x-brand", ...)` をつけたスカラーにしてブランド型にする。対象は `RoomId`・`BookingId`・`MessageId`・`AuthToken` の4つである。スカラーの名前は、ブランドの名前とそろえて PascalCase にしている。生成されたルートのパスやクエリのパラメータは、`$ref: '#/components/schemas/RoomId'` のようにスカラーの名前で参照する。この名前を、OpenAPI ドキュメントに登録されるスキーマの名前（`RoomId`）と一致させるためである。

この3段階と本章のチェックの関係は次のとおりです。

- 本章のチェック（6.3）は、この3段階で作った API に対して実行する。
- テストのコードは生成しない。テスト側の型を本番から独立させる理由は、6.3.2 の NOTE で説明する。

### 6.2.1 依存ツール

本の例（Java）は次のとおりです。

```xml
<dependency>
  <groupId>org.junit.jupiter</groupId>
  <artifactId>junit-jupiter</artifactId>
  <version>5.7.1</version>
</dependency>
<dependency>
  <groupId>io.rest-assured</groupId>
  <artifactId>rest-assured</artifactId>
  <version>4.3.3</version>
</dependency>
<!-- jackson-databind、jackson-core、jackson-datatype-jsr310 -->
```

TypeScript 版は次のとおりです。

Maven の `pom.xml` の依存関係は、`package.json` の `devDependencies` にあたります（`package.json` から抜粋）。

```json
{
  "type": "module",
  "devDependencies": {
    "@types/node": "^26.6.6",
    "typescript": "^7.0.2",
    "vitest": "^5.1.0"
  }
}
```

| Java の依存ツール                          | TypeScript での代わり                 | 役割                                        |
| ------------------------------------------ | ------------------------------------- | ------------------------------------------- |
| JUnit 5                                    | Vitest                                | チェックを組み立てて実行し、アサートする    |
| REST Assured                               | Node.js 組み込みの `fetch`            | HTTP リクエストを送り、レスポンスを受け取る |
| Jackson（databind、core、datatype-jsr310） | `JSON.stringify` と `Response.json()` | オブジェクトと JSON を相互に変換する        |

- 依存を追加する作業は `pnpm add -D vitest` のようなコマンドで行う。
- TypeScript のファイルは `node` で直接実行する。型は Node が取り除くので、実行のための追加のツールは要らない。`typescript` は型チェック（`pnpm typecheck`）にだけ使う。
- `fetch` と `JSON` は Node.js の組み込み機能なので、REST Assured と Jackson にあたるパッケージは要らない。
- 本と同じく、HTTP クライアントは交換できる。`fetch` の代わりに `ky` や `axios` を使っても、6.2.2 の構造ならチェック本体は変わらない。

### 6.2.2 フレームワークの構造化

本の例（Java）は次のとおりです。

```text
src/test/java/com.example
├── checks
├── payloads
└── requests
```

TypeScript 版は次のとおりです。

```text
test
├── ch06
│   └── booking-api.it.test.ts   # チェック（checks）
└── support
    ├── payloads.ts              # ペイロード（payloads）
    └── requests.ts              # リクエスト（requests）
```

- チェックは `test/ch06/booking-api.it.test.ts` に置く。データ作成と HTTP 送受信はほかのファイルに任せ、アサーションだけはここで行う。
- リクエストは `test/support/requests.ts` に置き、API ごとに `BookingApi`、`AuthApi` というクラスを作る。
- ペイロードは `test/support/payloads.ts` に置き、POJO の代わりに TypeScript の型を定義する。
- Java のパッケージはディレクトリとファイルの `import` に置き換わるだけで、3つのセクションという考え方はそのまま使える。

## 6.3 自動 API チェックの作り方

### 6.3.1 自動チェック1：GET リクエスト

#### 空のチェックの作成

本の例（Java）は次のとおりです。

```java
public class BookingApiIT {
    @Test
    public void getBookingSummaryShouldReturn200(){
    }
}
```

TypeScript 版では、`describe` がクラスに、`test` が `@Test` つきのメソッドにあたります。
本では外部のサイトを使いますが、ここではテスト対象の API を `beforeAll` で起動します。

```ts
import { afterAll, beforeAll, describe, test } from "vitest";
import { PORTS, type Running, startApi } from "#/platform.ts";

let platform: Running;

beforeAll(async () => {
  platform = await startApi(PORTS.booking);
});

afterAll(async () => {
  await platform.close();
});

describe("BookingApiIT", () => {
  test("getBookingSummaryShouldReturn200", async () => {});
});
```

- `test` に渡した関数が、実行できるチェックとして Vitest に登録される。
- 中身が空でも `pnpm test:ch06` を実行すれば合格する。骨組みができたことを確かめてから中身を書く。
- `#/platform.ts` は `package.json` の `imports` に登録した別名で、`src/platform.ts` を指す。

#### GET リクエストの作成

本の例（Java）は次のとおりです。

```java
public class BookingApi {
    private static final String apiUrl =
        "https://automationintesting.online/booking/";

    public static Response getBookingSummary(){
        return given().get(apiUrl + "summary?roomid=1");
    }
}
```

TypeScript 版の最初の段階は次のようになります。
ベース URL はテストが起動したサーバーに合わせて変わるので、コンストラクタで受け取ります。

```ts
export class BookingApi {
  private readonly apiUrl: string;

  constructor(baseUrl: string) {
    this.apiUrl = `${baseUrl}/booking/`;
  }

  getBookingSummary() {
    return fetch(`${this.apiUrl}summary?roomid=1`);
  }
}
```

- `apiUrl` の宣言が本の `private static final String apiUrl` に、`getBookingSummary` が GET リクエストの送出にあたる。
- `given().get(url)` は `fetch(url)` になる。メソッドを指定しなければ GET になる。
- REST Assured の `Response` の代わりに、`fetch` は `Promise<Response>` を返す。そのため呼び出し側では `await` が必要になる。
- 本では `static` メソッドにしているが、ベース URL を引数で受け取れるよう、インスタンスメソッドとした。環境ごとに URL を変えたいときは、環境変数を読んでコンストラクタに渡せばよい。

テスト対象の `GET /booking/summary` は、TypeSpec で次のように書いています（`main.tsp` から抜粋）。

```tsp
/** 部屋の ID。予約 ID などのほかの数値と取り違えないよう、ブランド型にする */
@extension("x-brand", "RoomId")
@minValue(1)
scalar RoomId extends int32;

/** booking API */
@tag("Booking")
@route("/booking")
namespace Bookings {
  /** 部屋の予約状況（日付のみ）を返す。第6章の最初の自動チェックで使う */
  @useAuth(NoAuth)
  @get
  @route("/summary")
  @operationId("readBookingSummary")
  op readBookingSummary(
    /** 予約状況を知りたい部屋の ID */
    @query @example(1) roomid: RoomId,
  ): BookingSummary | BadRequestResponse;
}
```

hono-takibi はこの op から、次のスキーマとルートを生成します（`src/routes/index.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
export const RoomIdSchema = z
  .int32()
  .min(1)
  .brand<'RoomId'>()
  .openapi({
    description: '部屋の ID。予約 ID などのほかの数値と取り違えないよう、ブランド型にする',
  })
  .openapi('RoomId')
```

<!-- prettier-ignore -->
```ts
export const getBookingSummaryRoute = createRoute({
  method: 'get',
  path: '/booking/summary',
  tags: ['Booking'],
  description: '部屋の予約状況（日付のみ）を返す。第6章の最初の自動チェックで使う',
  operationId: 'readBookingSummary',
  request: {
    query: z.object({
      roomid: z.preprocess(
        (val) =>
          typeof val === 'string' &&
          /^-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(val) &&
          (!/^-?\d+$/.test(val) || Number.isSafeInteger(Number(val)))
            ? Number(val)
            : val,
        RoomIdSchema.openapi({
          param: {
            name: 'roomid',
            in: 'query',
            required: true,
            description: '予約状況を知りたい部屋の ID',
            schema: { $ref: '#/components/schemas/RoomId' },
            explode: false,
          },
        }),
      ),
    }),
  },
  responses: {
    200: {
      description: 'The request has succeeded.',
      content: { 'application/json': { schema: BookingSummarySchema } },
    },
    400: {
      description: '400 Bad Request：リクエストの形式や値が不正',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
  },
  security: [{}],
} as const)
```

ハンドラは、hono-takibi が生成した雛形に中身を書いたものです（`src/handlers/booking.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
/**
 * `GET /booking/summary` ハンドラ。部屋の予約状況（宿泊日だけ）を返す（第6章の最初の自動チェック）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as Client
 *   participant H as Handler
 *   participant U as UseCase
 *   C->>H: GET /booking/summary?roomid=1
 *   H->>U: readBookingSummary
 *   U-->>H: 予約状況
 *   H-->>C: 200 BookingSummary
 * ```
 */
export const getBookingSummaryRouteHandler: RouteHandler<typeof getBookingSummaryRoute> = async (
  c,
) => {
  const data = c.req.valid('query')
  return c.json(
    BookingSummarySchema.parse(BookingUseCase.readBookingSummary({ roomid: data.roomid })),
    200,
  )
}
```

ハンドラが呼ぶユースケースは次のとおりです（`src/usecases/booking.ts` から抜粋）。
ファイルの冒頭では、domain を `import * as BookingDomain from '#/domain'` として読み込んでいます。
services も同じく `import * as BookingService from '#/services'` です。

<!-- prettier-ignore -->
```ts
export const ReadBookingSummaryInput = z
  .object({
    roomid: z
      .int32()
      .min(1)
      .brand<'RoomId'>()
      .meta({ description: '予約状況を知りたい部屋の ID', example: 1 }),
  })
  .readonly()
  .meta({ description: '部屋の予約状況を読む入力', example: { roomid: 1 } })

/**
 * 部屋の予約状況（宿泊日だけ）を読む。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant S as BookingService
 *   participant D as BookingDomain
 *   U->>S: listBookings
 *   S-->>U: すべての予約
 *   U->>D: makeBookingSummary（部屋で絞り、宿泊日だけにする）
 *   D-->>U: 予約状況
 * ```
 *
 * @param input.roomid - 予約状況を知りたい部屋の ID
 * @returns その部屋の予約済みの宿泊日の一覧
 */
export function readBookingSummary(input: z.infer<typeof ReadBookingSummaryInput>) {
  return BookingDomain.makeBookingSummary({
    bookings: BookingService.listBookings({}),
    roomid: input.roomid,
  })
}
```

ユースケースの中で使う純粋関数は次のとおりです（`src/domain/booking.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
export const MakeBookingSummaryInput = z
  .object({
    bookings: z
      .array(
        z
          .object({
            roomid: z
              .int32()
              .min(1)
              .brand<'RoomId'>()
              .exactOptional()
              .meta({ description: '予約した部屋の ID', example: 1 }),
            bookingdates: z
              .object({
                checkin: z.iso
                  .date()
                  .meta({ description: 'チェックイン日', example: '2021-01-01' }),
                checkout: z.iso
                  .date()
                  .meta({ description: 'チェックアウト日', example: '2021-01-03' }),
              })
              .readonly()
              .meta({
                description: '宿泊日',
                example: { checkin: '2021-01-01', checkout: '2021-01-03' },
              }),
          })
          .readonly()
          .meta({
            description: '予約のうち、部屋と宿泊日',
            example: { roomid: 1, bookingdates: { checkin: '2021-01-01', checkout: '2021-01-03' } },
          }),
      )
      .readonly()
      .meta({
        description: '保存されているすべての予約',
        example: [{ roomid: 1, bookingdates: { checkin: '2021-01-01', checkout: '2021-01-03' } }],
      }),
    roomid: z
      .int32()
      .min(1)
      .brand<'RoomId'>()
      .meta({ description: '予約状況を知りたい部屋の ID', example: 1 }),
  })
  .readonly()
  .meta({
    description: '部屋の予約状況を作る入力',
    example: {
      bookings: [{ roomid: 1, bookingdates: { checkin: '2021-01-01', checkout: '2021-01-03' } }],
      roomid: 1,
    },
  })

/**
 * 部屋の予約状況を作る。宿泊日だけを公開し、予約者の情報は含めない。
 *
 * @param input.bookings - 保存されているすべての予約（部屋と宿泊日）
 * @param input.roomid - 予約状況を知りたい部屋の ID
 * @returns その部屋の予約済みの宿泊日の一覧
 * @example
 * makeBookingSummary({ bookings: [{ roomid: 1, bookingdates: d }, { roomid: 2, bookingdates: e }], roomid: 1 })
 * // { bookings: [{ bookingDates: d }] }
 */
export function makeBookingSummary(input: z.infer<typeof MakeBookingSummaryInput>) {
  return {
    bookings: input.bookings
      .filter((booking) => booking.roomid === input.roomid)
      .map((booking) => ({ bookingDates: booking.bookingdates }) as const),
  } as const
}
```

- クエリ文字列の `roomid=1` を数値に変える `z.preprocess` も生成される。スカラー `RoomId` の `@minValue(1)` は `.min(1)` に、`@extension("x-brand", "RoomId")` は `.brand<'RoomId'>()` になる。
- ハンドラの `data.roomid` は、最初から `number & $brand<'RoomId'>` 型である。予約 ID（`BookingId`）を渡すと型エラーになる。
- ハンドラの仕事は、検証済みの入力を `const data = c.req.valid('query')` で受け取り、ユースケースを1つ呼び、結果を HTTP の応答にすることだけである。正常系の応答は、生成された `BookingSummarySchema` の `parse` を通してから返す。
- ユースケースは「読む → 組み立てる」の順番だけを決める。予約は services の `listBookings` から読み、予約状況の組み立ては domain の純粋関数 `makeBookingSummary` に任せる。
- domain・usecases・services の関数は、入力を `***Input` として1つのオブジェクトで受け取る。ここでは `ReadBookingSummaryInput` と `MakeBookingSummaryInput` である。`***Input` は、ほかのスキーマを使わずにインラインで書く。domain の `***Input` には、その関数が読む項目（部屋と宿泊日）だけを書く。
- 戻り値の型は書かず、返すリテラルに `as const` をつけて推論に任せる。
- `***Input` の `roomid` は `z.int32().min(1).brand<'RoomId'>()` で、brand の名前を `main.tsp` の `x-brand` とそろえている。そのため、ルートで検証済みの `data.roomid` をそのまま渡せる。
- 関数の上の TSDoc は、`pnpm lint` が求めるものである。`@param input.<項目>` と `@returns` を書き、handlers と usecases には mermaid のシーケンス図、domain には `@example` も書く。
- `@useAuth(NoAuth)` は「認証なしで公開する」という宣言である。`main.tsp` では、公開する op にもこれを明示し、認証の指定を書き忘れた op がないようにしている。生成されたルートでは `security: [{}]` になる。
- `@operationId("readBookingSummary")` は生成されたルートの `operationId` になる。ルートの名前（`getBookingSummaryRoute`）はメソッドとパスから決まるので、`operationId` には左右されない。
- 400 の応答は `ErrorBodySchema` になる。説明（`description`）は `BadRequestResponse` のドキュメントコメントから取られる。
- `roomid=0` を送ると、ハンドラが呼ばれる前の検証で 400 が返る。本文は TypeSpec の `ErrorBody` の形（`{ "errors": [...] }`）である。

```text
GET /booking/summary?roomid=0
400 application/json {"errors":["roomid: Too small: expected number to be >=1"]}
```

この 400 の本文は、`src/index.ts` に書いた `defaultHook` が、Zod の検証エラーを `ErrorBody` の形に直したものです（6.2 の入口の抜粋）。
hono-takibi が生成するのはルートとスキーマ、雛形までなので、検証エラーの返し方はアプリ側で決めます。

#### チェックからの呼び出しとアサーション

本の例（Java）は次のとおりです。

```java
Response response = BookingApi.getBookingSummary();
assertEquals(200, response.getStatusCode());
```

TypeScript 版は次のとおりです。

```ts
let bookingApi: BookingApi;

beforeAll(async () => {
  platform = await startApi(PORTS.booking);
  bookingApi = new BookingApi(platform.url);
});

describe("BookingApiIT", () => {
  test("getBookingSummaryShouldReturn200", async () => {
    const response = await bookingApi.getBookingSummary();

    expect(response.status).toBe(200);
  });
});
```

- `response.getStatusCode()` は `response.status` になる。
- `assertEquals(期待値, 実際の値)` は `expect(実際の値).toBe(期待値)` になる。引数の順序が逆なので注意する。
- `toBe(201)` に書き換えれば、チェックが失敗する様子も確かめられる。

### 6.3.2 自動チェック2：POST リクエスト

#### 空のチェックの作成（POST）

```ts
test("postBookingReturns201", async () => {});
```

#### POJO の作成

本の例（Java）では、`@JsonProperty`、2つのコンストラクタ、ゲッターを持つクラスを作ります。

```java
public class BookingDates {
    @JsonProperty
    private LocalDate checkin;
    @JsonProperty
    private LocalDate checkout;

    public BookingDates() {}
    public BookingDates(LocalDate checkin, LocalDate checkout){ ... }
    public LocalDate getCheckin() { return checkin; }
    public LocalDate getCheckout() { return checkout; }
}
```

TypeScript 版では、POJO は型の定義だけで済みます（`test/support/payloads.ts` から抜粋）。

```ts
export type BookingDates = {
  checkin: string;
  checkout: string;
};

export type Booking = {
  roomid?: number;
  firstname: string;
  lastname: string;
  totalprice?: number;
  depositpaid: boolean;
  bookingdates: BookingDates;
  additionalneeds?: string;
  email?: string;
  phone?: string;
};
```

```ts
export const localDate = (year: number, month: number, day: number): string =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
```

- `@JsonProperty`、コンストラクタ、ゲッターはどれも要らない。TypeScript のオブジェクトは、`JSON.stringify` でそのまま JSON になるからである。
- `LocalDate` は `YYYY-MM-DD` 形式の文字列で表す。`localDate` が Java の `LocalDate.of(2021, 1, 1)` にあたるヘルパーである。JSON にした結果は Jackson（jackson-datatype-jsr310）が出力するものと同じになる。
- `BookingDates` を入れ子の型として使い、JSON のサブオブジェクトとの対応を表す点は本と同じである。
- `totalprice`、`email`、`phone` は第8章・第9章で使うフィールドである。省略できるように `?` をつけている。
- `@JsonIgnoreType` にあたるものは要らない。

ペイロードを作る部分は次のようになります。

```ts
test("postBookingReturns201", async () => {
  const payload: Booking = {
    roomid: 1,
    firstname: "Mark",
    lastname: "Winteringham",
    depositpaid: true,
    bookingdates: { checkin: localDate(2021, 1, 1), checkout: localDate(2021, 1, 3) },
    additionalneeds: "Breakfast",
  };
});
```

- Java の `new Booking(1, "Mark", ...)` と違い、オブジェクトリテラルではキーの名前が見えるので、引数の順序を間違えることがない。
- 型注釈 `: Booking` をつけているので、`firstname` の書き間違いや必須フィールドの書き忘れはコンパイル時に見つかる。
- Lombok や Test Data Builder パターンで解決していた冗長さは、オブジェクトリテラルとスプレッド構文（`{ ...payload, roomid: 2 }`）でかなり減らせる。

> [!NOTE]
> **生成されたスキーマを再利用できないのか**
>
> TypeScript 版の生成コードは、Zod スキーマを export しています（`exportSchemas: true`）。
> たとえば `z.infer<typeof BookingSchema>` が予約の型になります。
>
> テストからこれらのスキーマや型を使えば、型を書く手間は省けます。
> しかし本と同じトレードオフがあり、`test/support/payloads.ts` ではあえて独自の型を定義しています。
>
> - TypeSpec でフィールド名を間違えると、生成されたスキーマも型も同じ間違いを含む。その型を使うテストは、間違いを引き継いだまま合格してしまう。
> - テスト側に独自の型があれば、「必ず受け入れられるべきペイロード」を送り続けられる。
> - TypeSpec のコンパイラが検査するのは、型や構文などの形式である。`firstname` が正しい名前かどうかまでは判定しない。

#### リクエストの作成

本の例（Java）は次のとおりです。

```java
public static Response postBooking(Booking payload) {
    return given()
            .contentType(ContentType.JSON)
            .body(payload)
            .when()
            .post(apiUrl);
}
```

TypeScript 版は次のとおりです（`test/support/requests.ts` から抜粋）。

```ts
const json = (body: unknown): RequestInit => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
```

```ts
postBooking(payload: Booking) {
  return fetch(this.apiUrl, { method: 'POST', ...json(payload) })
}
```

- `postBooking` は `BookingApi` クラスのメソッドである。
- `contentType(ContentType.JSON)` は `Content-Type` ヘッダーに、`body(payload)` は `JSON.stringify(payload)` になる。
- ほかの POST リクエストでも同じ指定を使うので、`json` という小さなヘルパーにまとめている。

#### レスポンスのアサーション

```ts
test("postBookingReturns201", async () => {
  const payload: Booking = {
    roomid: 1,
    firstname: "Mark",
    lastname: "Winteringham",
    depositpaid: true,
    bookingdates: { checkin: localDate(2021, 1, 1), checkout: localDate(2021, 1, 3) },
    additionalneeds: "Breakfast",
  };

  const response = await bookingApi.postBooking(payload);

  expect(response.status).toBe(201);
});
```

受け付ける側の `POST /booking` は、TypeSpec の `Booking` モデルと `createBooking` op から生成しています（`main.tsp` から抜粋）。

```tsp
/** 予約 */
@example(#{
  roomid: 1,
  firstname: "Mark",
  lastname: "Winteringham",
  totalprice: 200,
  depositpaid: true,
  bookingdates: #{
    checkin: plainDate.fromISO("2021-01-01"),
    checkout: plainDate.fromISO("2021-01-03"),
  },
  additionalneeds: "Breakfast",
  email: "test@example.com",
  phone: "012456789156",
})
model Booking {
  /** 予約する部屋の ID（第8章の例では省略される） */
  roomid?: RoomId;

  /** 予約者の名 */
  @minLength(3)
  @maxLength(18)
  firstname: string;

  /** 予約者の姓 */
  @minLength(3)
  @maxLength(30)
  lastname: string;

  /** 合計金額（第8章のレポートで集計する） */
  @minValue(0)
  totalprice?: int32;

  /** デポジットを支払い済みか */
  depositpaid: boolean;

  /** 宿泊日 */
  bookingdates: BookingDates;

  /** 朝食などの追加の要望 */
  additionalneeds?: string;

  /** 予約者のメールアドレス。電話番号とそろっていれば message API に通知する（第9章） */
  @format("email")
  email?: string;

  /** 予約者の電話番号 */
  @minLength(11)
  @maxLength(21)
  phone?: string;
}

namespace Bookings {
  /** 予約を作る。宿泊客が使うので認証はいらない */
  @useAuth(NoAuth)
  @post
  @operationId("createBooking")
  op createBooking(
    /** 作成する予約 */
    @body booking: Booking,
  ): {
    @statusCode statusCode: 201;
    @body body: BookingConfirmation;
  } | BadRequestResponse;
}
```

- モデル単位の `@example` は、生成されたスキーマの `example` と OpenAPI ドキュメントに載る。

生成されたスキーマとルートは次のとおりです（`src/routes/index.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
export const BookingSchema = z
  .object({
    roomid: RoomIdSchema.exactOptional().openapi({
      description: '予約する部屋の ID（第8章の例では省略される）',
    }),
    firstname: z.string().min(3).max(18).openapi({ description: '予約者の名' }),
    lastname: z.string().min(3).max(30).openapi({ description: '予約者の姓' }),
    totalprice: z
      .int32()
      .min(0)
      .exactOptional()
      .openapi({ description: '合計金額（第8章のレポートで集計する）' }),
    depositpaid: z.boolean().openapi({ description: 'デポジットを支払い済みか' }),
    bookingdates: BookingDatesSchema.openapi({ description: '宿泊日' }),
    additionalneeds: z.string().exactOptional().openapi({ description: '朝食などの追加の要望' }),
    email: z
      .email()
      .exactOptional()
      .openapi({
        description:
          '予約者のメールアドレス。電話番号とそろっていれば message API に通知する（第9章）',
      }),
    phone: z.string().min(11).max(21).exactOptional().openapi({ description: '予約者の電話番号' }),
  })
  .readonly()
  .openapi({
    required: ['firstname', 'lastname', 'depositpaid', 'bookingdates'],
    description: '予約',
    example: {
      roomid: 1,
      firstname: 'Mark',
      lastname: 'Winteringham',
      totalprice: 200,
      depositpaid: true,
      bookingdates: { checkin: '2021-01-01', checkout: '2021-01-03' },
      additionalneeds: 'Breakfast',
      email: 'test@example.com',
      phone: '012456789156',
    },
  })
  .openapi('Booking')
```

<!-- prettier-ignore -->
```ts
export const postBookingRoute = createRoute({
  method: 'post',
  path: '/booking',
  tags: ['Booking'],
  description: '予約を作る。宿泊客が使うので認証はいらない',
  operationId: 'createBooking',
  request: {
    body: {
      description: '作成する予約',
      content: { 'application/json': { schema: BookingSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'The request has succeeded and a new resource has been created as a result.',
      content: { 'application/json': { schema: BookingConfirmationSchema } },
    },
    400: {
      description: '400 Bad Request：リクエストの形式や値が不正',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
  },
  security: [{}],
} as const)
```

ハンドラは次のとおりです（`src/handlers/booking.ts` から抜粋。TSDoc は省略）。

<!-- prettier-ignore -->
```ts
export const postBookingRouteHandler: RouteHandler<typeof postBookingRoute> = async (c) => {
  const data = c.req.valid('json')
  return BookingUseCase.createBooking({ booking: data }).match(
    (confirmation) => c.json(BookingConfirmationSchema.parse(confirmation), 201),
    (error) => {
      switch (error.type) {
        case 'InvalidStay':
          return c.json({ errors: [error.detail] }, 400)
      }
    },
  )
}
```

ハンドラが呼ぶユースケース `createBooking` は、宿泊日を確かめ、保存し、予約者に通知するという順番だけを決めます。
次のコードは `src/usecases/booking.ts` からの抜粋です（`CreateBookingInput` は省略）。

<!-- prettier-ignore -->
```ts
/**
 * 予約を作る。宿泊日を確かめてから保存し、予約者に通知する。
 * 通知に失敗しても予約は成立させる（第5章の探索テストで確かめる振る舞い）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant D as BookingDomain
 *   participant S as BookingService
 *   U->>D: isValidStay
 *   alt チェックアウトがチェックイン以前
 *     D-->>U: false
 *     Note over U: InvalidStay
 *   else 正しい宿泊日
 *     U->>S: addBooking
 *     S-->>U: 予約 ID
 *     U->>D: makeNewBookingMessage
 *     opt メールアドレスと電話番号がある
 *       U->>S: sendMessage
 *       S-->>U: ステータスコード
 *       U->>D: isMessageAccepted
 *       Note over U: 届かなくてもログを出して続ける
 *     end
 *     Note over U: 予約 ID と予約
 *   end
 * ```
 *
 * @param input.booking - 作る予約
 * @returns 採番された予約 ID と予約。宿泊日が正しくなければ InvalidStay
 */
export function createBooking(input: z.infer<typeof CreateBookingInput>) {
  const { booking } = input
  if (!BookingDomain.isValidStay(booking.bookingdates)) {
    return errAsync(invalidStay(STAY_RULE_VIOLATION))
  }

  const confirmation = { bookingid: BookingService.addBooking({ booking }), booking } as const
  const message = BookingDomain.makeNewBookingMessage(booking)
  if (message === undefined) return okAsync(confirmation)

  return BookingService.sendMessage({ message })
    .andThen((status) =>
      BookingDomain.isMessageAccepted({ status })
        ? okAsync(confirmation)
        : errAsync(notifyFailed(`message API returned ${status}`)),
    )
    .orElse((failure) => {
      console.warn('failed to notify message API', failure.cause)
      return okAsync(confirmation)
    })
}
```

宿泊日の判断は、domain の純粋関数 `isValidStay` が行います（`src/domain/booking.ts` から抜粋）。
規則を守っていれば `true`、反していれば `false` を返します。例外は投げません。

<!-- prettier-ignore -->
```ts
export const IsValidStayInput = z
  .object({
    checkin: z.iso.date().meta({ description: 'チェックイン日', example: '2021-01-01' }),
    checkout: z.iso.date().meta({ description: 'チェックアウト日', example: '2021-01-03' }),
  })
  .readonly()
  .meta({
    description: '宿泊日を確かめる入力',
    example: { checkin: '2021-01-01', checkout: '2021-01-03' },
  })

/**
 * チェックアウトがチェックインより後かを確かめる。
 * main.tsp（TypeSpec）では2つのフィールドの関係を表せないので、ここで確かめる。
 *
 * @param input.checkin - チェックイン日（YYYY-MM-DD）
 * @param input.checkout - チェックアウト日（YYYY-MM-DD）
 * @returns 規則を守っていれば true
 * @example
 * isValidStay({ checkin: '2021-01-01', checkout: '2021-01-03' }) // true
 * isValidStay({ checkin: '2021-01-03', checkout: '2021-01-01' }) // false
 */
export function isValidStay(input: z.infer<typeof IsValidStayInput>) {
  return input.checkin < input.checkout
}
```

`false` のときに返す説明は、`src/constants/index.ts` の定数です。

```ts
export const STAY_RULE_VIOLATION = "bookingdates.checkout: checkout must be after checkin" as const;
```

- `@minLength(3)` と `@maxLength(18)` は `.min(3).max(18)` に、省略可能なプロパティ（`roomid?`）は `.exactOptional()` になる。`roomid` は、スカラー `RoomId` から生成された `RoomIdSchema` を使う。
- `plainDate` 型の `checkin`/`checkout` は `z.iso.date()` になる。`YYYY-MM-DD` 以外の文字列は 400 になる。
- 「チェックアウトはチェックインより後」という2つのフィールドにまたがる条件は、TypeSpec では表せない。TypeSpec にはドキュメントコメントで書き、判断は domain の `isValidStay` で行う。入出力を使わないので、サーバーを起動せずに値を渡すだけで確かめられる（`src/domain/booking.test.ts`）。テストは入力を `IsValidStayInput.parse(...)` で作る。
- domain は失敗も値（ここでは `boolean`）で返す。`false` を neverthrow の `errAsync` で失敗にし、通知などの副作用とつなぐのは、ユースケースの仕事である。
- 失敗を作る関数 `invalidStay` と、その型 `InvalidStay` は `src/errors/index.ts` で定義している。ユースケースは失敗を `ResultAsync` で返し、ハンドラは `match` で成功と失敗を分ける。失敗は `switch (error.type)` で 400 の `ErrorBody` にする。
- 通知では、services の `sendMessage` が message API の応答のステータスコードを返し、domain の `isMessageAccepted` が「届いたか」を判断する。通知に失敗しても、`orElse` で予約は成立させる。
- ハンドラの戻り値は `responses` に縛られる。201 の本文が `BookingConfirmationSchema` と違う形なら、型エラーになる。
- 400 の本文も同じく縛られる。`c.json({ error: '...' }, 400)` のように `ErrorBody` と違う形を返すと、型エラーになる。

検証に通らないペイロードを送ったときの応答は次のとおりです。

```text
POST /booking/（firstname が2文字）
400 application/json {"errors":["firstname: Too small: expected string to have >=3 characters"]}

POST /booking/（checkout が checkin より前）
400 application/json {"errors":["bookingdates.checkout: checkout must be after checkin"]}
```

- 1つ目は生成された `BookingSchema` の検証（`defaultHook`）が、2つ目は `isValidStay` の判断を受けたユースケースとハンドラが返している。どちらも本文は `ErrorBody` の形にそろえている。
- `firstname` を2文字にすると、ステータスコードが 201 ではなく 400 になるので、6.3.2 のチェックは失敗する。

### 6.3.3 自動チェック3：リクエストの結合

#### 最初のチェックの作成

```ts
test("deleteBookingReturns202", async () => {
  const payload: Booking = {
    roomid: 1,
    firstname: "Mark",
    lastname: "Winteringham",
    depositpaid: true,
    bookingdates: { checkin: localDate(2021, 2, 1), checkout: localDate(2021, 2, 3) },
    additionalneeds: "Breakfast",
  };
});
```

#### レスポンスをパースするための POJO の作成

本の例（Java）は次のとおりです。

```java
public class BookingResponse {
    @JsonProperty
    private int bookingid;
    @JsonProperty
    private Booking booking;
    // ゲッター
}

BookingResponse createdBookingResponse =
    bookingResponse.as(BookingResponse.class);
```

TypeScript 版は次のとおりです。
型は `test/support/payloads.ts` に置きます。

```ts
export type BookingResponse = {
  bookingid: number;
  booking: Booking;
};
```

```ts
const bookingResponse = await bookingApi.postBooking(payload);
const createdBookingResponse = (await bookingResponse.json()) as BookingResponse;
```

- `response.as(BookingResponse.class)` は `(await response.json()) as BookingResponse` になる。
- `Booking` 型を再利用して `booking` フィールドの型にしている点は本と同じである。
- `as` は型アサーションであり、実行時には何も検証しない。JSON の形が型とずれていても、その場ではエラーにならず、値を使う時点で初めて `undefined` に気づく。

> [!NOTE]
> **空のコンストラクタが要らないわけ**
>
> Jackson は、空のオブジェクトを作ってから `@JsonProperty` を手がかりに値を詰めるので、空のコンストラクタが必要でした。
> `Response.json()` は JSON をただのオブジェクトに変換するだけなので、TypeScript 版ではこの問題は起きません。
> その代わり、型と JSON のずれは実行時に検出されません。
> レスポンスの形もチェックしたいときは、テスト側で Zod のスキーマを定義して `schema.parse(await response.json())` のように検証する方法があります。
> 生成されたスキーマも export しているので、`BookingConfirmationSchema.parse(...)` のように使えます。
> ただし、6.3.2 の NOTE と同じく、TypeSpec の間違いを引き継ぐ点に注意します。

#### Auth に対する同様の準備

本の例（Java）は次のとおりです。

```java
public class Auth {
    @JsonProperty
    private String username;
    @JsonProperty
    private String password;
    // ゲッターとコンストラクタ
}
```

TypeScript 版は次のとおりです（`test/support/payloads.ts` から抜粋）。

```ts
export type Auth = {
  username: string;
  password: string;
};

export type AuthResponse = {
  token: string;
};
```

- `AuthResponse` は、本ではコードが示されないもう1つの POJO である。第8章で使う。

#### リクエストの作成（Auth）

本の例（Java）では、ベース URL を `BaseApi` に移し、`BookingApi` と `AuthApi` がそれを継承します。

```java
public class BaseApi {
    protected static final String baseUrl = "https://automationintesting.online/";
}

public class AuthApi extends BaseApi {
    private static final String apiUrl = baseUrl + "auth/";
    public static Response postAuth(Auth payload){ ... }
}
```

TypeScript 版は次のとおりです（`test/support/requests.ts` から抜粋）。

```ts
export class BaseApi {
  protected readonly baseUrl: string

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl
  }
}

export class BookingApi extends BaseApi {
  private get apiUrl() {
    return `${this.baseUrl}/booking/`
  }

  getBookingSummary(roomid = 1) {
    return fetch(`${this.apiUrl}summary?roomid=${roomid}`)
  }

  postBooking(payload: Booking) {
    return fetch(this.apiUrl, { method: 'POST', ...json(payload) })
  }
```

```ts
export class AuthApi extends BaseApi {
  private get apiUrl() {
    return `${this.baseUrl}/auth/`;
  }

  postAuth(payload: Auth) {
    return fetch(`${this.apiUrl}login`, { method: "POST", ...json(payload) });
  }
}
```

- `BaseApi` はコンストラクタで受け取った `baseUrl` を `protected` なプロパティとして持つ。図6-3のクラス図の `#String baseUrl` にあたる。
- コンストラクタの引数に `protected readonly` をつけて宣言する書き方（引数プロパティ）は使わない。Node は型を取り除くだけで、引数プロパティのように JavaScript のコードを生む書き方は実行できないからである（`tsconfig.json` の `erasableSyntaxOnly`）。
- 6.3.1 の段階で `BookingApi` が持っていたコンストラクタは `BaseApi` に移り、`apiUrl` は `getter` で組み立てるようにした。
- `getBookingSummary` は部屋番号を引数で受け取れるようにしてある。省略すれば本と同じ `roomid=1` になる。

#### 全体をつなぎ合わせた上でのアサーション

本の例（Java）は次のとおりです。

```java
Response authResponse = AuthApi.postAuth(auth);
String authToken = authResponse.getCookie("token");

Response deleteResponse = BookingApi.deleteBooking(
        createdBookingResponse.getBookingid(), authToken);

assertEquals(202, deleteResponse.getStatusCode());
```

`fetch` には REST Assured の `getCookie` にあたるものがありません。
そこで、`Set-Cookie` ヘッダーから値を取り出すヘルパー `getCookie` を作ります（`test/support/requests.ts` から抜粋）。

```ts
export const getCookie = (response: Response, name: string): string | undefined =>
  response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0]?.split("=") ?? [])
    .find(([key]) => key === name)?.[1];
```

削除のリクエストは `BookingApi` に追加します。

```ts
deleteBooking(id: number, tokenValue: string) {
  return fetch(`${this.apiUrl}${id}`, {
    method: 'DELETE',
    headers: { Cookie: `token=${tokenValue}` },
  })
}
```

完成したチェックは次のとおりです（`test/ch06/booking-api.it.test.ts` から抜粋）。

```ts
test("deleteBookingReturns202", async () => {
  const payload: Booking = {
    roomid: 1,
    firstname: "Mark",
    lastname: "Winteringham",
    depositpaid: true,
    bookingdates: { checkin: localDate(2021, 2, 1), checkout: localDate(2021, 2, 3) },
    additionalneeds: "Breakfast",
  };

  const bookingResponse = await bookingApi.postBooking(payload);
  const createdBookingResponse = (await bookingResponse.json()) as BookingResponse;

  const authResponse = await authApi.postAuth({ username: "admin", password: "password" });
  const authToken = getCookie(authResponse, "token");
  expect(authToken).toBeDefined();

  const deleteResponse = await bookingApi.deleteBooking(
    createdBookingResponse.bookingid,
    authToken ?? "",
  );

  expect(deleteResponse.status).toBe(202);
});
```

このチェックでは、booking API が削除の前に auth API（3004 番）へトークンを問い合わせます。
そのため、ファイルの冒頭で auth API も起動しています（`test/ch06/booking-api.it.test.ts` から抜粋）。

```ts
beforeAll(async () => {
  platform = await startApi(PORTS.booking);
  auth = await startApi(PORTS.auth);
  bookingApi = new BookingApi(platform.url);
  authApi = new AuthApi(platform.url);
});

afterAll(async () => {
  await platform.close();
  await auth.close();
});
```

- `AuthApi` も 3000 番（`platform.url`）に向けている。アプリは1つで、どのポートでも auth API のルートに応えるからである。3004 番は、booking API が `src/services/clients.ts` の URL で問い合わせるために起動している。
- 本では途中の段階で `password123` を使い、完成形では `password` に直している。TypeScript 版の auth API も `admin`/`password` を受け付ける。登録されている資格情報は `src/constants/index.ts` の `DEFAULT_ADMIN`（`as const`）である。照合は `src/domain/auth.ts` の純粋関数 `isAuthenticated` が行う。
- `getCookie` は値がないときに `undefined` を返すので、`expect(authToken).toBeDefined()` で先に確かめている。こうすると、ログインで失敗したときに原因がすぐわかる。

このチェックがつなぐ2つの op は、TypeSpec で次のように書いています（`main.tsp` から抜粋）。

```tsp
/** auth API のログインで発行され、Cookie の token で送られるトークン */
alias TokenAuth = ApiKeyAuth<ApiKeyLocation.cookie, "token">;

/** 503 Service Unavailable：依存先の API（auth API など）に問い合わせられない */
@error
model ServiceUnavailableResponse {
  @statusCode statusCode: 503;
  @body body: ErrorBody;
}

/** 予約の ID。予約の削除などで、部屋の ID と取り違えないようブランド型にする */
@extension("x-brand", "BookingId")
@minValue(1)
scalar BookingId extends int32;

/** auth API が発行する認証トークンの値。ただの文字列と取り違えないようブランド型にする */
@extension("x-brand", "AuthToken")
scalar AuthToken extends string;

namespace Bookings {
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
}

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

- `createToken` は `Set-Cookie` ヘッダーを宣言していない。Cookie はハンドラで付ける。
- `deleteBooking` は、auth API に問い合わせられないときの 503（`ServiceUnavailableResponse`）も宣言している。booking API は auth API に依存しているので、その失敗も応答として設計に書いておく。

`main.tsp` では、どの op にも認証の指定を明示しています。
認証がいる op には `@useAuth(TokenAuth)`、認証なしで公開する op には `@useAuth(NoAuth)` をつけます。
`deleteBooking` は `@useAuth(TokenAuth)` なので、生成されたルートの `security` に `ApiKeyAuth` が入ります。

生成されたスキーマ・セキュリティスキーム・削除のルートは次のとおりです（`src/routes/index.ts` から抜粋）。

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
export const ApiKeyAuthSecurityScheme = { type: 'apiKey', in: 'cookie', name: 'token' } as const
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

- 生成された `ApiKeyAuthSecurityScheme` は `as const` つきなので、`type` が `'apiKey'` というリテラル型になる。`src/index.ts` で、そのまま `registerComponent` に渡している（6.2 の入口の抜粋）。
- `security: [{ ApiKeyAuth: [] }]` は OpenAPI ドキュメントに載るだけで、Cookie を検証するコードは生成されない。

#### 失敗の型とハンドラの switch

削除がどう失敗しうるかは、まず失敗の型として書きます（`src/errors/index.ts` から抜粋）。
失敗を作る関数が `as const` で返すので、`type` はリテラル型になります。型はその戻り値から導きます。

<!-- prettier-ignore -->
```ts
export function tokenRejected() {
  return { type: 'TokenRejected' } as const
}
export type TokenRejected = ReturnType<typeof tokenRejected>

export function bookingNotFound<Id>(id: Id) {
  return { type: 'BookingNotFound', id } as const
}
export type BookingNotFound<Id = unknown> = ReturnType<typeof bookingNotFound<Id>>

export function authUnavailable(cause: unknown) {
  return { type: 'AuthUnavailable', cause } as const
}
export type AuthUnavailable = ReturnType<typeof authUnavailable>
```

auth API への問い合わせは副作用なので、`src/services/clients.ts` に置いています。
問い合わせ先の URL はインラインで書いています。
ネットワークの失敗は例外にせず、`ResultAsync` の失敗（`AuthUnavailable`）として返します。

<!-- prettier-ignore -->
```ts
export const RequestTokenValidationInput = z
  .object({
    token: z
      .string()
      .brand<'AuthToken'>()
      .meta({ description: '問い合わせるトークン', example: 'abc123' }),
  })
  .readonly()
  .meta({
    description: 'auth API にトークンを問い合わせる入力',
    example: { token: 'abc123' },
  })

/**
 * auth API の POST /auth/validate を呼び、応答のステータスコードを返す（第8章ではこの相手をモックに差し替える）。
 * 応答をどう判断するか（200 なら有効）は domain の isTokenAccepted が決める。
 *
 * ```mermaid
 * flowchart LR
 *   A[トークン] --> B[POST /auth/validate]
 *   B -->|応答した| S[ステータスコード]
 *   B -->|つながらない| U[AuthUnavailable]
 * ```
 *
 * @param input.token - 問い合わせるトークン
 * @returns 応答のステータスコード。つながらなければ AuthUnavailable
 */
export function requestTokenValidation(input: z.infer<typeof RequestTokenValidationInput>) {
  return ResultAsync.fromPromise(
    fetch('http://localhost:3004/auth/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: input.token }),
    }),
    authUnavailable,
  ).map((response) => response.status)
}
```

応答のステータスコードをどう判断するかは、domain の純粋関数 `isTokenAccepted` が決めます（`src/domain/auth.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
export const IsTokenAcceptedInput = z
  .object({
    status: z.int().min(100).max(599).meta({
      description: 'auth API の POST /auth/validate の応答のステータスコード',
      example: 200,
    }),
  })
  .readonly()
  .meta({ description: 'auth API の応答を判断する入力', example: { status: 200 } })

/**
 * auth API がトークンを有効と認めたかを判断する。
 *
 * @param input.status - auth API の POST /auth/validate の応答のステータスコード
 * @returns 200 なら true（有効なトークン）
 * @example
 * isTokenAccepted({ status: 200 }) // true
 * isTokenAccepted({ status: 403 }) // false
 */
export function isTokenAccepted(input: z.infer<typeof IsTokenAcceptedInput>) {
  return input.status === 200
}
```

ユースケースは、トークンを確かめてから予約を消すという順番を決めます（`src/usecases/booking.ts` から抜粋）。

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

ハンドラは、失敗の `type` ごとに `switch` で HTTP の応答を決めます（`src/handlers/booking.ts` から抜粋。TSDoc は省略）。

<!-- prettier-ignore -->
```ts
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

| 失敗の型（`src/errors/index.ts`） | どこで起きるか                                                                     | 応答 |
| --------------------------------- | ---------------------------------------------------------------------------------- | ---- |
| `TokenRejected`                   | Cookie がない、または auth API が 200 以外を返した（`isTokenAccepted` が `false`） | 403  |
| `BookingNotFound`                 | 保存先にその ID の予約がない                                                       | 404  |
| `AuthUnavailable`                 | auth API に接続できない（`requestTokenValidation` の `fetch` が reject された）    | 503  |

- ハンドラは `getCookie(c, 'token')` で Cookie を読むだけである。Cookie の token は、TypeSpec の security（`@useAuth`）で宣言しているだけで、検証はされない。
- ユースケースは、その文字列を `z.string().brand<'AuthToken'>().safeParse(...)` で `AuthToken` として読む。次に services の `requestTokenValidation` で auth API に問い合わせる。返ってきたステータスコードを domain の `isTokenAccepted` で判断してから削除する。
- services は副作用（HTTP の呼び出し）だけを持ち、「200 なら有効」という判断は domain に置く。services と domain の手順は、ユースケースが neverthrow の `andThen` でつなぐ。
- auth API はログインに成功すると `setCookie(c, 'token', token, ...)` で Cookie を返す（`src/handlers/auth.ts`）。TypeSpec には `Set-Cookie` を書いていない。そのため、Cookie は生成されたルートと OpenAPI ドキュメントのどちらにも載らない。
- 403・404・503 の本文はどれも `ErrorBody` の形にそろえている。異常系の本文は `ErrorBodySchema.parse` を通さず、そのまま `c.json({ errors: [...] }, 403)` のように返す。
- `switch` には `default` を書かない。扱い忘れた失敗があると、値を返さない道ができて型エラーになる（次の表）。
- `data.id` は `BookingId` 型である。`deleteBooking` に部屋の ID（`RoomId`）や、ブランドのないただの数値を渡すと型エラーになる。`id: 1` と書いたときのエラーは `Type 'number' is not assignable to type 'number & $brand<"BookingId">'` である。

#### 型チェックと lint で守られるもの、守られないもの

一時ディレクトリでハンドラを書き換え、`tsc --noEmit`（`pnpm typecheck` と同じ）と `vp lint`（`pnpm lint` と同じ）で確かめました。
結果は次のとおりです。

| 書き換え                                                     | 型チェック                       | lint                                      |
| ------------------------------------------------------------ | -------------------------------- | ----------------------------------------- |
| `switch` から `case 'AuthUnavailable'` を消す                | エラー（TS2322 と TS7030）       | エラー（`switch-exhaustiveness-check`）   |
| `case 'AuthUnavailable'` を `case 'AuthDown'` にする         | エラー（TS2322・TS7030・TS2678） | エラー（`switch-exhaustiveness-check`）   |
| 403 の本文を `{ error: '...' }` にする                       | 通る                             | 通る                                      |
| 503 を宣言していない 500 にする                              | 通る                             | 通る                                      |
| 成功の 202 を 200 にする                                     | 通る                             | 通る                                      |
| （比べるため）`POST /booking` の 201 を 200 にする           | エラー（TS2322）                 | 通る                                      |
| （比べるため）`POST /booking` の 201 の本文を `parse` しない | 通る                             | エラー（`custom/handler-response-parse`） |

`case 'AuthUnavailable'` を消したときのエラーは次のとおりです（1つ目のエラーの1行目は長いので省略）。

```text
  Type 'Promise<JSONRespondReturn<...> | JSONRespondReturn<...> | (Response & TypedResponse<null, 202, "body">) | undefined>' is not assignable to type 'MaybePromise<...> | MaybePromise<...>'.
    Type 'Promise<JSONRespondReturn<...> | JSONRespondReturn<...> | (Response & TypedResponse<null, 202, "body">) | undefined>' is not assignable to type 'Promise<Response>'.
      Type 'JSONRespondReturn<...> | JSONRespondReturn<...> | (Response & TypedResponse<null, 202, "body">) | undefined' is not assignable to type 'Response'.
        Type 'undefined' is not assignable to type 'Response'.
src/handlers/booking.ts(137,5): error TS7030: Not all code paths return a value.
```

lint は、扱い忘れた失敗の名前を挙げて指摘します。

```text
src/handlers/booking.ts:138:15: error typescript(switch-exhaustiveness-check): Switch is not exhaustive. Cases not matched: "AuthUnavailable"
```

- 失敗の型の共用体と `switch` の組み合わせは、型チェックと lint の両方で守られる。`case` が1つ欠けると、その失敗のときに値を返さない道ができる。`tsconfig.json` の `noImplicitReturns` により、それが TS7030 になる。ユースケースに新しい失敗を足したときも、ハンドラに `case` を書くまで型チェックを通らない。
- 一方、このルートでは応答のステータスコードと本文の形が型で縛られない。TS2322 の最後の行の `Promise<Response>` のとおり、`deleteBookingIdRoute` のハンドラはただの `Response` を返しても型が合ってしまう。202 のように本文のない応答を含むルートでは、`@hono/zod-openapi` がハンドラの戻り値を照合しきれないようである。`/auth/validate`（200 に本文がない）も同じである。
- そのため、403・404・503 のステータスコードと本文の形は、次のように実際に送って確かめる。

失敗する場合の応答は次のとおりです。
本のチェックはステータスコードしか見ませんが、本文の形も確かめておくと原因を調べやすくなります。
一時ディレクトリでポートを 4200 番台に変えて booking API を起動し、送ったものです。
503 は auth API を起動していないとき、404 は auth API も起動してログインしたトークンを使ったときの応答です。

```text
DELETE /booking/1（Cookie なし）
403 application/json {"errors":["token is missing or invalid"]}

DELETE /booking/999（有効なトークン）
404 application/json {"errors":["booking 999 not found"]}

DELETE /booking/1（auth API に問い合わせられない）
503 application/json {"errors":["auth API is unavailable"]}
```

- 503 の応答は、サーバーを起動しない単体テストでも確かめている（`test/unit/api.test.ts`）。MSW で `http://localhost:3004/*` への問い合わせをネットワークエラーにし、`app.request()` でハンドラを呼んでいる。

> [!NOTE]
> **GraphQL による自動化**
>
> GraphQL のクエリも、`fetch` で JSON として送れます。
> POJO を作る代わりに、オブジェクトリテラルをそのまま `JSON.stringify` に渡します。
>
> ```ts
> export const postCharacterQuery = (url: string) =>
>   fetch(url, {
>     method: "POST",
>     headers: { "Content-Type": "application/json" },
>     body: JSON.stringify({
>       query: "query Character { character(id: 1) { name created } }",
>     }),
>   });
> ```

### 6.3.4 インテグレーションテストとしての自動チェックの実行

本の例（Java）は次のとおりです。

```xml
<plugin>
  <groupId>org.apache.maven.plugins</groupId>
  <artifactId>maven-failsafe-plugin</artifactId>
  <executions>
    <execution>
      <goals>
        <goal>integration-test</goal>
        <goal>verify</goal>
      </goals>
      <configuration>
        <includes>
          <include>**/*IT</include>
        </includes>
      </configuration>
    </execution>
  </executions>
</plugin>
```

TypeScript 版は次のとおりです。

Vitest には Maven のようなフェーズがないので、ファイル名の規約と `package.json` のスクリプトで区別します。
TypeScript 版では、末尾の `IT` の代わりにファイル名を `*.it.test.ts` にしています。

```json
{
  "scripts": {
    "test:ch06": "vitest run test/ch06"
  }
}
```

ユニットチェックと同じプロジェクトに置く場合は、次のようにスクリプトを分けられます。

```json
{
  "scripts": {
    "test": "vitest run --exclude '**/*.it.test.ts'",
    "test:it": "vitest run .it.test"
  }
}
```

| Maven                                        | TypeScript 版                                               |
| -------------------------------------------- | ----------------------------------------------------------- |
| クラス名の末尾 `Test` と `mvn clean install` | `*.test.ts` と `pnpm test`                                  |
| クラス名の末尾 `IT` と `mvn clean verify`    | `*.it.test.ts` と `pnpm test:it`（または `pnpm test:ch06`） |

- `vitest run` の引数はファイルパスの絞り込みである。`.it.test` を含むファイルだけが実行される。
- このリポジトリでは、サーバーを起動しない単体テストを `pnpm test:unit`（`vitest run src test/unit`）で分けて実行している。domain の純粋関数のテストは、関数の隣（`src/domain/booking.test.ts` など）に置いている。
- `vitest.config.ts` では `fileParallelism: false` を指定している。どのチェックも固定ポートで API を起動するため、ファイルを並列に実行するとポートがぶつかるからである。
- パイプラインでは `pnpm install` と `pnpm test:it` を実行すればよい。GitHub Actions の例は第8章の 8.3 で示す。

## 6.4 テスト戦略におけるオートメーションの活用

この節にはコード例がありません。

- 本章のチェックが確かめているのは、「イマジネーション」と「インプリメンテーション」が重なる部分、つまり既知の事実である。
- TypeSpec から生成した Zod スキーマによる入力の検証も、既知の事実の確認にあたる。スキーマがあっても、探索テストなどで新しい情報を学ぶ活動は別に必要である。
- `main.tsp` を丁寧に書くことも同じである。形が正しく宣言されていることはわかるが、API が利用者の役に立つかはわからない。

## まとめ

- テスト対象の API は、TypeSpec（`main.tsp`）を書いて作る。hono-takibi で `@hono/zod-openapi` のルートと、アプリの入口・ハンドラの雛形を生成する。手で書くのは、ハンドラの中身と、ユースケース・domain・services である。
- アプリは1つだけで、どのポートで起動してもすべてのルートに応える。テストは `startApi(PORTS.booking)` のように `src/platform.ts` の `startApi` で起動する。booking API が問い合わせる auth API と message API の URL は、`src/services/clients.ts` に書いてある。
- 2つのフィールドにまたがる条件（checkin と checkout）は、domain の純粋関数 `isValidStay` で判断する。Cookie のトークンは、services の `requestTokenValidation` で auth API に問い合わせ、domain の `isTokenAccepted` で判断する。どちらも TypeSpec からは生成されない。
- 失敗は `src/errors/index.ts` の型で表し、ハンドラが `default` のない `switch` で 403・404・503 の応答に変える。`case` の書き忘れは型チェック（TS7030）と lint（`switch-exhaustiveness-check`）で見つかる。ただし、本文のない 202 を含むルートでは応答の本文の形とステータスコードが型で縛られないので、実際に送って確かめる。エラーの本文はすべて本の API と同じ `ErrorBody`（`{ "errors": [...] }`）にそろえる。
- `pom.xml` の依存関係は `package.json` の `devDependencies` に置き換わる。REST Assured と Jackson の役割は、組み込みの `fetch` と `JSON` が担う。
- チェック・リクエスト・ペイロードの3つに分ける構造は、`test/ch06`、`test/support/requests.ts`、`test/support/payloads.ts` としてそのまま使える。
- POJO は TypeScript の型になり、`@JsonProperty`、コンストラクタ、ゲッターは要らなくなる。`LocalDate` は `YYYY-MM-DD` の文字列で表す。
- `response.as(...)` にあたる `as` は実行時に検証しないので、レスポンスの形を確かめたいときは Zod などで明示的に検証する。
- テストの型は、hono-takibi が生成したスキーマを使わずに独自に定義する。本と同じく、本番側（TypeSpec）の間違いをテストが引き継がないようにするためである。
- `maven-failsafe-plugin` の `*IT` は、`*.it.test.ts` というファイル名と `package.json` のスクリプトで表す。
