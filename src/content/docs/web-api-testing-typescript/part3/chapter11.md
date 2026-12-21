---
title: "第11章 セキュリティテスト（TypeScript 版）"
---

[第11章の要約](https://github.com/takibilab/tsundoku/blob/main/web-api-testing/part3/chapter11.md)に出てくる例を、TypeScript で書き直したものです。
本の脅威モデリングは紙とホワイトボードの作業ですが、見つけた脅威への対策と、それを確かめる自動チェックはコードで書けます。
ここでは対策を TypeSpec と Hono のミドルウェア、それに「データと関数」の各層で示します。
確認は、設計時のレビューと Vitest のテストで行います。

API 側のコード（Zod のスキーマと `createRoute`）は手書きしません。
TypeSpec で定義し、[hono-takibi](https://hono-takibi.dev/) で生成した `@hono/zod-openapi` のコードを使います。
domain・usecases・services・ハンドラの中身、ミドルウェア、テスト、探索用スクリプトは手書きです。

この文書で扱う例は次のとおりです。

| 節     | 本の例                                 | TypeScript 版                                                               |
| ------ | -------------------------------------- | --------------------------------------------------------------------------- |
| 11.1.1 | `GET /booking` のデータフロー図        | `GET /booking` を TypeSpec に `@useAuth` 付きで書き、DFD の要素と対応させる |
| 11.1.2 | STRIDE を書き加えた DFD                | STRIDE ごとの対策を Hono のミドルウェアとして `src/index.ts` に登録する     |
| 11.1.3 | なりすましと DoS の脅威ツリー          | 葉ごとに対策と自動チェックを決め、429 を TypeSpec に足して auth API を強化  |
| 11.1.4 | DREAD による優先順位づけ               | 脅威を型つきのデータにして DREAD で並べ替える                               |
| 11.2.1 | API 設計の議論で脅威を見つける         | 設計時のセキュリティレビューと、`security` を実装で確かめるテスト           |
| 11.2.2 | Burp Suite Intruder による力任せの攻撃 | 探索用スクリプトで再現し、ファジングを自動チェックにする                    |
| 11.2.3 | SpotBugs（Find Security Bugs）         | このリポジトリの lint（`pnpm lint`）の自作ルールと、Cookie 属性のテスト     |
| 11.2.3 | OWASP Dependency-Check                 | `pnpm audit`                                                                |

TypeSpec は次のディレクトリにあります。

| TypeSpec                                                                                                                                              | 内容                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [`examples/ch11-security/main.tsp`](https://github.com/takibilab/tsundoku/blob/main/web-api-testing-typeScript/examples/ch11-security/main.tsp)       | ルートの `main.tsp` を読み込み、管理者だけが使える `GET /booking` を足す  |
| [`examples/ch11-secure-auth/main.tsp`](https://github.com/takibilab/tsundoku/blob/main/web-api-testing-typeScript/examples/ch11-secure-auth/main.tsp) | 力任せの攻撃に対処した auth API（`POST /auth/login` に 429 を足したもの） |

コードは次のファイルに置く想定です（このリポジトリには追加していません）。
`examples/ch11-security` は、このリポジトリのアプリにそのまま足すものです。

| ファイル                           | 内容                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------- |
| `src/routes/index.ts`              | `examples/ch11-security` から hono-takibi で生成したルートとスキーマ    |
| `src/handlers/booking.ts`          | 雛形の `getBookingRouteHandler` に中身を書いたもの                      |
| `src/usecases/booking.ts`          | トークンを確かめてから予約の一覧を読む `readBookingList`                |
| `src/services/stores.ts`           | 予約 ID つきで予約を読む `listBookingEntries`                           |
| `src/errors/index.ts`              | トークンがないことを表す `tokenMissing`                                 |
| `src/constants/index.ts`           | Cookie つきの応答を読ませてよいオリジン（`ALLOWED_ORIGINS`）            |
| `src/middleware/security.ts`       | 自作のレート制限と、内部情報を隠すエラーハンドラ                        |
| `src/index.ts`                     | STRIDE の対策のミドルウェアを、ルートより先に `app.use(...)` で登録する |
| `scripts/threats.ts`               | 脅威の一覧と DREAD のスコア                                             |
| `test/ch11/security.test.ts`       | 対策を確かめる自動チェック（Vitest）                                    |
| `test/ch11/brute-force.explore.ts` | Burp Suite の Intruder を再現する探索用スクリプト                       |
| `lint/cookie.js`                   | Find Security Bugs の Cookie の警告にあたる lint の自作ルール           |

`examples/ch11-secure-auth` は `main.tsp` を読み込まない別のサービスなので、同じ構成の別のプロジェクトとして生成します（11.1.3）。

テストファイル（`test/ch11/security.test.ts`）の先頭は次のとおりです。各節では、このファイルの `describe` ブロックを1つずつ示します。
auth API の `POST /auth/validate`（`http://localhost:3004`）は MSW で横取りし、トークンが `valid` のときだけ 200 を返させます。
サーバーは起動せず、`app.request()` で確かめます。

```ts
import { Hono } from "hono";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import app from "#/index.ts";
import { hideInternalErrors } from "#/middleware/security.ts";
import { BookingListSchema } from "#/routes";

const authApi = setupServer(
  http.post("http://localhost:3004/auth/validate", async ({ request }) => {
    const body = await request.json();
    return body !== null && typeof body === "object" && "token" in body && body.token === "valid"
      ? new HttpResponse(null, { status: 200 })
      : HttpResponse.json({ errors: ["token is invalid"] }, { status: 403 });
  }),
);

beforeAll(() => authApi.listen({ onUnhandledFrame: "bypass" }));
afterAll(() => authApi.close());

const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
```

## 11.1 脅威モデリング

### 11.1.1 モデルの作成

#### 本の例：GET /booking のデータフロー図

本では、管理者だけが使える `GET /booking` を題材に、次のデータフロー図（DFD）を描きます。

```mermaid
flowchart TB
    Admin["管理者"]
    Extract(("トークンを抽出して<br/>auth に送信する"))
    Check(("トークンの有効性を<br/>チェックする"))
    Format(("予約リストを表示<br/>できる形に整える"))
    Session[/"セッショントークン"/]
    Bookings[/"予約情報"/]
    Admin -- "◇トークン（信頼できないデータ）<br/>公開のインターネットとの境界を越える" --> Extract
    Extract -- "◇トークン チェック要求" --> Check
    Session --> Check
    Check -- "トークンチェックのレスポンス" --> Extract
    Extract -- "トークンは有効 予約情報を送信" --> Format
    Bookings --> Format
    Format -- "予約情報送信" --> Admin
```

#### TypeScript 版：GET /booking を TypeSpec で定義する

TypeScript 版の booking API には `GET /booking` がないので、DFD のとおりに TypeSpec へ足します。
DFD の「公開のインターネットとの境界を越える」は、`@useAuth(TokenAuth)`（Cookie の `token`）として設計に書きます。
トークンがないときの 401 と、無効なときの 403 も、レスポンスとして宣言します。
トークンは auth API に問い合わせて確かめるので、auth API が止まっているときの 503 も宣言します。
エラーの本文は、restful-booker-platform と同じ `ErrorBody`（`{ errors: [...] }`）です。
400、403、503 はルートの `main.tsp` の `BadRequestResponse`、`ForbiddenResponse`、`ServiceUnavailableResponse` を使います。
`main.tsp` にない 401 の `UnauthorizedResponse` だけをここで定義します。
配列は `BookingConfirmationList` という名前のモデルにしています。
`examples/ch11-security/main.tsp` は次のとおりです。

```tsp
/**
 * 第11章：脅威モデリングの題材の GET /booking（管理者だけがすべての予約を取得できる）を、booking API に足す。
 * booking・auth・message API の定義（ルートの main.tsp）はそのまま読み込む。
 */
import "../../main.tsp";

using Http;
using OpenAPI;

namespace RestfulBookerPlatform;

/** 401 Unauthorized：トークンが送られていない */
@error
model UnauthorizedResponse {
  @statusCode statusCode: 401;
  @body body: ErrorBody;
}

/** 管理者が見る、予約 ID つきの予約の一覧 */
model BookingConfirmationList is Array<BookingConfirmation>;

/** 管理者が見る予約の一覧 */
@example(#{
  bookings: #[
    #{
      bookingid: 1,
      booking: #{
        roomid: 1,
        firstname: "Mark",
        lastname: "Winteringham",
        depositpaid: true,
        bookingdates: #{
          checkin: plainDate.fromISO("2021-01-01"),
          checkout: plainDate.fromISO("2021-01-03"),
        },
        additionalneeds: "Breakfast",
      },
    }
  ],
})
model BookingList {
  /** 予約 ID つきの予約 */
  bookings: BookingConfirmationList;
}

namespace Bookings {
  /**
   * すべての予約を返す。管理者だけが使える。
   * DFD の「公開のインターネットとの境界」を越えるので、Cookie の token がいる。
   * auth API に問い合わせられなければ 503 を返す
   */
  @useAuth(TokenAuth)
  @get
  @operationId("listBookings")
  op listBookings():
    | BookingList
    | BadRequestResponse
    | UnauthorizedResponse
    | ForbiddenResponse
    | ServiceUnavailableResponse;
}
```

`TokenAuth`、`BookingConfirmation`、`ErrorBody`、`BadRequestResponse` などはルートの `main.tsp` の定義です。

`hono-takibi.config.ts` の `input` をこの TypeSpec に向けて `pnpm generate` を実行すると、`src/routes/index.ts` が生成されます。
`GET /booking` に関わる部分は次のとおりです（抜粋）。
`hono-takibi.config.ts` の設定は `exportSchemas: true`、`exportSecuritySchemes: true`、`readonly: true` です。
ルート（`xxxRoute`）、Zod スキーマ（`XxxSchema`）、`ApiKeyAuthSecurityScheme` が export され、型は export されません。
`readonly: true` なので、Zod スキーマには `.readonly()` が付き、`ApiKeyAuthSecurityScheme` とルートの定義は `as const` になります。

<!-- prettier-ignore -->
```ts
export const BookingConfirmationListSchema = z
  .array(BookingConfirmationSchema)
  .readonly()
  .openapi({ description: '管理者が見る、予約 ID つきの予約の一覧' })
  .openapi('BookingConfirmationList')

export const BookingListSchema = z
  .object({
    bookings: BookingConfirmationListSchema.openapi({ description: '予約 ID つきの予約' }),
  })
  .readonly()
  .openapi({
    required: ['bookings'],
    description: '管理者が見る予約の一覧',
    example: {
      bookings: [
        {
          bookingid: 1,
          booking: {
            roomid: 1,
            firstname: 'Mark',
            lastname: 'Winteringham',
            depositpaid: true,
            bookingdates: { checkin: '2021-01-01', checkout: '2021-01-03' },
            additionalneeds: 'Breakfast',
          },
        },
      ],
    },
  })
  .openapi('BookingList')
```

<!-- prettier-ignore -->
```ts
export const ApiKeyAuthSecurityScheme = { type: 'apiKey', in: 'cookie', name: 'token' } as const
```

<!-- prettier-ignore -->
```ts
export const getBookingRoute = createRoute({
  method: 'get',
  path: '/booking',
  tags: ['Booking'],
  description:
    'すべての予約を返す。管理者だけが使える。\nDFD の「公開のインターネットとの境界」を越えるので、Cookie の token がいる。\nauth API に問い合わせられなければ 503 を返す',
  operationId: 'listBookings',
  responses: {
    200: {
      description: 'The request has succeeded.',
      content: { 'application/json': { schema: BookingListSchema } },
    },
    400: {
      description: '400 Bad Request：リクエストの形式や値が不正',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
    401: {
      description: '401 Unauthorized：トークンが送られていない',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
    403: {
      description: '403 Forbidden：認証に失敗した、またはトークンが無効',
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

template モードなので、`src/handlers/booking.ts` の末尾には次の雛形が足され、`src/index.ts` にはルートの登録が足されます。

<!-- prettier-ignore -->
```ts
export const getBookingRouteHandler: RouteHandler<typeof getBookingRoute> = async (c) => {}
```

ここからは、ほかの API と同じく「データと関数」で中身を書きます。
DFD のプロセスとデータストアが、層ごとの関数に対応します。

まず、トークンがないことを表す失敗を `src/errors/index.ts` に足します。
ほかの失敗と同じく、`as const` のリテラルを返し、型は戻り値から導きます。

```ts
export function tokenMissing() {
  return { type: "TokenMissing" } as const;
}
export type TokenMissing = ReturnType<typeof tokenMissing>;
```

保存先（`src/services/stores.ts`）には、予約 ID つきで予約を読む関数を足します。

````ts
export const ListBookingEntriesInput = z
  .object({})
  .readonly()
  .meta({ description: "予約 ID つきで、すべての予約を読む入力（項目はない）", example: {} });

/**
 * 保存されているすべての予約を、予約 ID つきで返す（第11章の GET /booking）。
 *
 * ```mermaid
 * flowchart LR
 *   A[bookings] --> B[予約 ID と予約の組の一覧]
 * ```
 *
 * @param input.（なし） - 項目はない。{} を渡す
 * @returns 予約 ID と予約の組の一覧
 */
export function listBookingEntries(input: z.infer<typeof ListBookingEntriesInput>) {
  void input;
  return [...bookings].map(([bookingid, booking]) => ({ bookingid, booking }) as const);
}
````

ユースケース（`src/usecases/booking.ts` に足した部分）は、予約の削除と同じ形で書きます。
Cookie の `token` がなければ、auth API を呼ばずに `TokenMissing` で失敗させます。
あれば auth API に問い合わせ、応答の判断を domain の `isTokenAccepted` に任せます。
`import` には `tokenMissing` を足します。

````ts
export const ReadBookingListInput = z
  .object({
    token: z.string().exactOptional().meta({
      description: "Cookie で送られたトークン。まだ確かめていない文字列",
      example: "abc123",
    }),
  })
  .readonly()
  .meta({ description: "すべての予約を読む入力（管理者だけ）", example: { token: "abc123" } });

/**
 * auth API でトークンを確かめてから、すべての予約を予約 ID つきで読む（第11章）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant S as BookingService
 *   participant D as BookingDomain
 *   Note over U: Cookie の token がなければ TokenMissing
 *   U->>S: requestTokenValidation（auth API に問い合わせる）
 *   alt auth API につながらない
 *     S-->>U: AuthUnavailable
 *   else 応答した
 *     S-->>U: ステータスコード
 *     U->>D: isTokenAccepted
 *     Note over U: 有効でなければ TokenRejected
 *     U->>S: listBookingEntries
 *     S-->>U: 予約 ID つきの予約
 *   end
 * ```
 *
 * @param input.token - Cookie で送られたトークン
 * @returns 予約 ID つきの予約の一覧。TokenMissing / TokenRejected / AuthUnavailable で失敗する
 */
export function readBookingList(input: z.infer<typeof ReadBookingListInput>) {
  if (input.token === undefined) return errAsync(tokenMissing());
  const token = z.string().brand<"AuthToken">().parse(input.token);
  return BookingService.requestTokenValidation({ token }).andThen((status) =>
    BookingDomain.isTokenAccepted({ status })
      ? okAsync({ bookings: BookingService.listBookingEntries({}) } as const)
      : errAsync(tokenRejected()),
  );
}
````

ハンドラは、Cookie の `token` を受け取ってユースケースを1つ呼びます。
成功の値は `BookingListSchema.parse(...)` で検証してから返します。
失敗は `switch (error.type)` で 401・403・503 に変えます。

````ts
/**
 * `GET /booking` ハンドラ。管理者だけに、すべての予約を返す（第11章の脅威モデリングの題材）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as 管理者
 *   participant H as Handler
 *   participant U as UseCase
 *   C->>H: GET /booking（Cookie: token）
 *   H->>U: readBookingList
 *   alt トークンが有効
 *     U-->>H: 予約 ID つきの予約
 *     H-->>C: 200 BookingList
 *   else トークンがない
 *     U-->>H: TokenMissing
 *     H-->>C: 401 ErrorBody
 *   else トークンが無効
 *     U-->>H: TokenRejected
 *     H-->>C: 403 ErrorBody
 *   else auth API につながらない
 *     U-->>H: AuthUnavailable
 *     H-->>C: 503 ErrorBody
 *   end
 * ```
 */
export const getBookingRouteHandler: RouteHandler<typeof getBookingRoute> = async (c) => {
  const token = getCookie(c, "token");
  return BookingUseCase.readBookingList(token === undefined ? {} : { token }).match(
    (list) => c.json(BookingListSchema.parse(list), 200),
    (error) => {
      switch (error.type) {
        case "TokenMissing":
          return c.json({ errors: ["token is required"] }, 401);
        case "TokenRejected":
          return c.json({ errors: ["token is invalid"] }, 403);
        case "AuthUnavailable":
          return c.json({ errors: ["auth API is unavailable"] }, 503);
      }
    },
  );
};
````

| DFD の要素                         | コード                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| 外部エンティティ（管理者）         | Cookie `token` を送ってくるクライアント                                                     |
| 信頼境界を越えるデータフロー       | TypeSpec の `@useAuth(TokenAuth)`、生成ルートの `security`                                  |
| 信頼できないデータ（トークン）     | `getCookie(c, 'token')` の戻り値。`undefined` もあり得る                                    |
| トークンを抽出して auth に送信する | ハンドラ（抽出）とユースケース `readBookingList`（送信）                                    |
| トークンの有効性をチェックする     | auth API の `POST /auth/validate`（`requestTokenValidation`）と domain の `isTokenAccepted` |
| 予約情報（データストア）           | services の `listBookingEntries`                                                            |
| 予約リストを表示できる形に整える   | 生成された `BookingListSchema` の `parse(...)`                                              |
| 公開のインターネットとの境界       | Hono アプリの入口。ここより内側に来るものは、検証済みの値だけにする                         |

DFD の「アクセス権がなければ閲覧禁止のステータスコードが返される」という性質は、次のテストで確かめます。

```ts
describe("管理者だけが GET /booking を使える（権限の不正昇格・情報漏洩）", () => {
  test("トークンがなければ 401", async () => {
    const response = await app.request("/booking");
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ errors: ["token is required"] });
  });

  test("無効なトークンなら 403", async () => {
    const response = await app.request("/booking", { headers: { Cookie: "token=forged" } });
    expect(response.status).toBe(403);
  });

  test("有効なトークンなら、BookingList の形の 200", async () => {
    const response = await app.request("/booking", { headers: { Cookie: "token=valid" } });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(() => BookingListSchema.parse(body)).not.toThrow();
  });
});
```

#### ポイント：DFD とコード

- 信頼境界は TypeSpec の `@useAuth(TokenAuth)` に書かれ、生成されたルートの `security: [{ ApiKeyAuth: [] }]` になる。OpenAPI ドキュメントを読めば、どのルートで境界を越えるかがわかる。
- ただし `security` はドキュメントに載るだけで、トークンを検査しない。検査は、ハンドラが受け取った Cookie をユースケースが auth API に問い合わせて行う。
- トークンの有無（401）と有効性（403）を別の失敗にしたので、ハンドラの `switch` が DFD の分岐をそのまま表す。扱い忘れた失敗があれば `noImplicitReturns` で型エラーになる。
- `readonly: true` で生成した `ApiKeyAuthSecurityScheme` は `as const` なので、`type` は `string` に広がらず `'apiKey'` のままである。`src/index.ts` の `registerComponent` にそのまま渡せる。
- `@hono/zod-openapi` はレスポンスを実行時に検証しない。ハンドラは成功の値を `BookingListSchema.parse(...)` に通してから返すので、スキーマにない項目（例えば将来追加される内部用の項目）は応答から落ちる。
- テストでは auth API への問い合わせを MSW で差し替えている。DFD のプロセスを、サーバーを起動せずに確かめられる。

### 11.1.2 STRIDE による脅威の発見

#### 本の例：STRIDE を書き加えた DFD

本では、DFD の各要素に STRIDE の脅威を書き込み、次のような脅威を見つけています。

- 正当な管理者の地位がなりすましで奪われる。
- auth、booking API は DoS 攻撃にさらされる。特に auth が落ちると、システムの多くの部分がアクセス不能になる。
- auth API はロギングやモニタリングを備えていないので、攻撃を否認される。
- 予約情報のリストは情報漏洩のターゲットになる。

#### TypeScript 版：STRIDE ごとの対策をミドルウェアにする

STRIDE の各脅威に対して、Hono の組み込みミドルウェアで打てる対策は次のとおりです。

| 文字 | 脅威           | Hono での対策                                                          |
| ---- | -------------- | ---------------------------------------------------------------------- |
| S    | なりすまし     | `csrf`、Cookie の `HttpOnly` / `Secure` / `SameSite`、ログインのロック |
| T    | 不正改竄       | `secureHeaders` の HSTS、TypeSpec の制約から生成した Zod の入力検証    |
| R    | 否認           | `requestId` と構造化ログ（第12章）                                     |
| I    | 情報漏洩       | `onError` で内部情報を隠す、`cors` で読めるオリジンを絞る              |
| D    | サービス妨害   | `bodyLimit`、`timeout`、レート制限                                     |
| E    | 権限の不正昇格 | ルートごとの認可（11.1.1 の `readBookingList`）                        |

Hono には組み込みのレート制限がないので、固定ウィンドウ方式の簡単なものを `src/middleware/security.ts` に書きます。
想定外の例外から内部情報を隠すエラーハンドラも、同じファイルに置きます。
`src/**` では lint が `let` と、オブジェクトのプロパティへの代入を禁じているので、数え直すときは新しいオブジェクトを `Map` に入れ直します。

```ts
import type { Context, ErrorHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";

type Window = { readonly count: number; readonly resetAt: number };

export function rateLimit(options: {
  readonly windowMs: number;
  readonly limit: number;
  readonly key: (c: Context) => string;
}) {
  const windows = new Map<string, Window>();
  return createMiddleware(async (c, next) => {
    const now = Date.now();
    const key = options.key(c);
    const previous = windows.get(key);
    const current =
      previous !== undefined && previous.resetAt > now
        ? { count: previous.count + 1, resetAt: previous.resetAt }
        : { count: 1, resetAt: now + options.windowMs };
    windows.set(key, current);
    c.header("RateLimit-Limit", String(options.limit));
    c.header("RateLimit-Remaining", String(Math.max(0, options.limit - current.count)));
    if (current.count <= options.limit) return next();
    c.header("Retry-After", String(Math.ceil((current.resetAt - now) / 1000)));
    return c.json({ errors: ["too many requests"] }, 429);
  });
}

export const hideInternalErrors: ErrorHandler = (error, c) => {
  if (error instanceof HTTPException) return error.getResponse();
  console.error(
    JSON.stringify({
      event: "unhandled_error",
      requestId: c.get("requestId"),
      message: error.message,
    }),
  );
  return c.json({ errors: ["internal server error"] }, 500);
};
```

`Cookie` つきの応答を読ませてよいオリジンは、変わらない値なので `src/constants/index.ts` に足します。

```ts
export const ALLOWED_ORIGINS = ["https://automationintesting.online"] as const;
```

ミドルウェアは、アプリの入口（`src/index.ts`）でルートより先に `app.use(...)` で登録します。
`src/index.ts` は雛形ですが、書き足した部分は `pnpm generate` で生成し直しても残ります。
`src/index.ts` の先頭から、ミドルウェアの登録までの抜粋です。

```ts
import { OpenAPIHono } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { timeout } from "hono/timeout";
import { ALLOWED_ORIGINS } from "#/constants";
import { hideInternalErrors, rateLimit } from "#/middleware/security.ts";
import {
  ApiKeyAuthSecurityScheme,
  deleteBookingIdRoute,
  getBookingActuatorHealthRoute,
  getBookingReportRoute,
  getBookingRoute,
  getBookingSummaryRoute,
  postAuthLoginRoute,
  postAuthValidateRoute,
  postBookingRoute,
  postMessageRoute,
} from "#/routes";
import {
  deleteBookingIdRouteHandler,
  getBookingActuatorHealthRouteHandler,
  getBookingReportRouteHandler,
  getBookingRouteHandler,
  getBookingSummaryRouteHandler,
  postAuthLoginRouteHandler,
  postAuthValidateRouteHandler,
  postBookingRouteHandler,
  postMessageRouteHandler,
} from "#/handlers";

const app = new OpenAPIHono({
  strict: false,
  defaultHook: (result, c) => {
    if (result.success) return undefined;
    return c.json(
      { errors: result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) },
      400,
    );
  },
});

app.use(requestId());
app.use(secureHeaders());
app.use(cors({ origin: [...ALLOWED_ORIGINS], credentials: true }));
app.use(csrf({ origin: [...ALLOWED_ORIGINS] }));
app.use(
  bodyLimit({
    maxSize: 10 * 1024,
    onError: (c) => c.json({ errors: ["request body is too large"] }, 413),
  }),
);
app.use(timeout(5000));
app.use(
  "/auth/*",
  rateLimit({
    windowMs: 60_000,
    limit: 30,
    key: (c) => c.req.header("x-forwarded-for") ?? "unknown",
  }),
);
app.onError(hideInternalErrors);
```

| 登録したもの                      | STRIDE | 効果                                                   |
| --------------------------------- | ------ | ------------------------------------------------------ |
| `requestId()`                     | R      | すべてのリクエストを ID で追跡できるようにする         |
| `secureHeaders()`                 | T・I   | HSTS、`X-Content-Type-Options: nosniff` などを付ける   |
| `cors(...)`                       | I      | 許可したオリジンにだけ、Cookie つきの応答を読ませる    |
| `csrf(...)`                       | S      | 別サイトのフォームからの送信を拒否する                 |
| `bodyLimit(...)`                  | D      | 10KB を超える本文を読まず、`ErrorBody` の 413 を返す   |
| `timeout(5000)`                   | D      | 遅いリクエストで詰まらせない                           |
| `rateLimit(...)`                  | D      | `/auth/*` へのリクエストを、1分あたり30回までにする    |
| `app.onError(hideInternalErrors)` | I      | スタックトレースなどの内部情報を返さず、ログにだけ残す |

対策が効いていることは、次のテストで確かめます。
`hideInternalErrors` は、例外を投げるルートだけを持つ小さな `Hono` に付けて確かめています。

```ts
describe("共通のセキュリティミドルウェア", () => {
  test("セキュリティヘッダーが付く", async () => {
    const response = await app.request("/booking", json({}));
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Strict-Transport-Security")).toContain("max-age=");
    expect(response.headers.get("X-Request-Id")).not.toBeNull();
  });

  test("別サイトのフォームからの POST は 403（CSRF）", async () => {
    const response = await app.request("/booking", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://evil.example",
      },
      body: "firstname=Mallory",
    });
    expect(response.status).toBe(403);
  });

  test("10KB を超えるボディは ErrorBody の 413", async () => {
    const response = await app.request("/booking", json({ firstname: "A".repeat(20_000) }));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ errors: ["request body is too large"] });
  });

  test("想定外のエラーでも内部情報を返さない", async () => {
    const boom = new Hono()
      .get("/boom", () => {
        throw new Error("db password is hunter2");
      })
      .onError(hideInternalErrors);
    const response = await boom.request("/boom");
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("hunter2");
  });
});
```

#### ポイント：STRIDE とミドルウェア

- Hono のミドルウェアは登録順に適用され、登録より前に定義したルートには効かない。`src/index.ts` では、`app.use(...)` をルートの登録（`app.openapi(...)`）より前に書く。
- アプリは1つだけなので、`app.use` を1か所に書けば、booking・auth・message のどのポートにも同じ対策が効く。
- `csrf` は、フォームから送れる Content-Type（`application/x-www-form-urlencoded` など）の POST を対象に `Origin` を検査する。JSON の POST はブラウザがプリフライトを送るので、`cors` の設定で守られる。
- `cors` の `credentials: true` は、`origin` を許可リストで指定するときだけ使う。`*` との組み合わせは避ける。
- `bodyLimit` の既定の応答は本文がテキストなので、`onError` で `ErrorBody` の形にそろえた。
- レート制限のキーに `X-Forwarded-For` をそのまま使うと、攻撃者がヘッダーを変えるだけで制限をすり抜けられる。信頼できるプロキシの後ろに置くか、`@hono/node-server/conninfo` の `getConnInfo` で接続元を取る。
- インメモリのレート制限は、サーバーが複数台になると台数分だけ緩くなる。本番では Redis などの共有ストアを使うか、API ゲートウェイや WAF に任せる。

### 11.1.3 脅威ツリーの作成

#### 本の例：なりすましと DoS の脅威ツリー

本では、なりすましの脅威を「推測」「認証情報の盗取」「ソーシャルエンジニアリング」に分け、さらに具体的な攻撃方法まで掘り下げます。
DoS の脅威ツリーには、DDoS のほかに「サービスの構成ミスの悪用」も出てきます。

```text
予約情報リストをリクエストする管理者へのなりすまし
├── 推測
│   ├── トークン ── 力任せ
│   └── ログイン ── 力任せ / ありがちなパスワード
├── 認証情報の盗取
│   ├── キーロガー
│   ├── 中間者攻撃 ── 公開ネットワーク / 非公開ネットワークへの侵入
│   └── 認証情報の漏洩 ── ログファイル / サードパーティツール
└── ソーシャルエンジニアリング ── フィッシング
```

#### TypeScript 版：葉ごとに対策と自動チェックを決める

脅威ツリーの葉は具体的なので、それぞれに対策とその確認方法を決められます。

| 葉                           | 対策                                                 | 自動チェック                        |
| ---------------------------- | ---------------------------------------------------- | ----------------------------------- |
| トークンの力任せ             | `crypto.randomUUID()` の 122 ビット分をそのまま使う  | トークンの長さを確かめる            |
| ログインの力任せ             | 一定回数失敗したらロックし、TypeSpec に 429 を書く   | 6回目が 429 になるテスト            |
| ありがちなパスワード         | 起動時の設定を Zod で検証する                        | 弱いパスワードで起動できないテスト  |
| 中間者攻撃                   | Cookie に `Secure`、`secureHeaders` の HSTS          | Set-Cookie と HSTS ヘッダーのテスト |
| 認証情報の漏洩（ログ）       | パスワードやトークンをログに出さない                 | ログ出力のレビュー、lint            |
| 構成ミスの悪用（DoS ツリー） | ヘルスチェック以外の管理用エンドポイントを公開しない | 11.2.1 の設計レビューとテスト       |

既存の auth API は、ログインの失敗回数を数えず、管理者のパスワードも既定で `password` です（`src/constants/index.ts` の `DEFAULT_ADMIN`）。
これらに対処した auth API を作ります。
まず、ロック中に返す 429 を TypeSpec に書きます。
本は、ロックが解けるまでの秒数を `Retry-After` ヘッダーで知らせることを勧めています。
ただし、この文書の TypeSpec では、レスポンスヘッダーを宣言せず、レスポンスの本文の形と状態コードだけを書く方針にしています。
`@header` で宣言すると、生成されたルートの `responses` に `headers` が付きますが、それは OpenAPI ドキュメントに載るだけです。
ハンドラがヘッダーを付け忘れても、生成されたルートに対する `c.json()` の型チェックは通ります。
どのみちハンドラで付けてテストで確かめることになるので、`Retry-After` は TypeSpec には書かず、ハンドラで付けます。トークンを入れる `Set-Cookie` も同じです。
ヘッダーそのものは残し、付ける場所だけをハンドラに決めました。spec には宣言しないので、429 のレスポンスの説明（doc コメント）にヘッダーのことを書いています。
この auth API は `main.tsp` を読み込まない別のサービスなので、`ErrorBody` と 400・403 のレスポンスもこのファイルで定義しています。
ユーザー名とパスワードには、サービス妨害の入口にならないよう長さの上限も付けます。
`examples/ch11-secure-auth/main.tsp` は次のとおりです。

```tsp
import "@typespec/http";
import "@typespec/openapi";

using Http;
using OpenAPI;

/**
 * 力任せの攻撃に対処した auth API。
 * ログインに続けて失敗すると、一定時間 429 を返す。
 * 第11章の探索テストで見つかった「力任せの攻撃を防げない」に対処したもの。
 * 既存の auth API（ルートの main.tsp）と同じ POST /auth/login を定義し直すので、main.tsp は読み込まない。
 */
@service(#{ title: "secure auth API" })
@info(#{ version: "1.0.0" })
namespace SecureAuth;

/** エラーの内容の一覧。検証エラーなら「フィールド: 理由」の形式 */
model ErrorMessageList is Array<string>;

/** エラーレスポンスの本文。restful-booker-platform と同じく、すべてのエラーでこの形を使う */
@example(#{ errors: #["username: Too small: expected string to have >=1 characters"] })
model ErrorBody {
  /** エラーの内容 */
  errors: ErrorMessageList;
}

/** 400 Bad Request：リクエストの形式や値が不正 */
@error
model BadRequestResponse {
  @statusCode statusCode: 400;
  @body body: ErrorBody;
}

/** 403 Forbidden：ユーザー名かパスワードが違う */
@error
model ForbiddenResponse {
  @statusCode statusCode: 403;
  @body body: ErrorBody;
}

/**
 * 429 Too Many Requests：ログインの失敗が続いたため、一時的にロックしている。
 * ロックが解けるまでの秒数は Retry-After ヘッダで返す。この spec は本文の形とステータスコードだけを宣言するので、ヘッダはハンドラで付ける
 */
@error
model TooManyRequestsResponse {
  @statusCode statusCode: 429;
  @body body: ErrorBody;
}

/** ログインの資格情報。上限のない文字列はサービス妨害の入口になるので、長さを制限する */
@example(#{ username: "admin", password: "correct-horse-battery" })
model Credentials {
  /** ユーザー名 */
  @minLength(1)
  @maxLength(64)
  username: string;

  /** パスワード */
  @minLength(1)
  @maxLength(128)
  password: string;
}

/** 発行するトークンの値。ただの文字列と取り違えないようブランド型にする */
@extension("x-brand", "AuthToken")
scalar AuthToken extends string;

/** 認証トークン */
@example(#{ token: "0f8fad5bd9cb469fa16570867728950e" })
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
   * トークンは本文と Cookie（token）の両方で返す。Cookie はハンドラで付ける
   */
  @useAuth(NoAuth)
  @post
  @route("/login")
  @operationId("createToken")
  op createToken(
    /** ログインの資格情報 */
    @body credentials: Credentials,
  ): Token | BadRequestResponse | ForbiddenResponse | TooManyRequestsResponse;
}
```

こちらは `main.tsp` と別のサービスなので、同じ構成の別のプロジェクトとして生成します。
`hono-takibi.config.ts` の `input` を `examples/ch11-secure-auth/main.tsp` にして、`pnpm generate` を実行します。
`src/routes/index.ts` と、`src/index.ts`・`src/handlers/auth.ts` の雛形ができます。
生成されたコードのうち、資格情報のスキーマとログインのルートは次のとおりです（抜粋）。
`@minLength` と `@maxLength` は `.min()` と `.max()` になっています。レスポンスヘッダーは TypeSpec に書いていないので、ルートの `responses` に `headers` はありません。

<!-- prettier-ignore -->
```ts
export const CredentialsSchema = z
  .object({
    username: z.string().min(1).max(64).openapi({ description: 'ユーザー名' }),
    password: z.string().min(1).max(128).openapi({ description: 'パスワード' }),
  })
  .readonly()
  .openapi({
    required: ['username', 'password'],
    description:
      'ログインの資格情報。上限のない文字列はサービス妨害の入口になるので、長さを制限する',
    example: { username: 'admin', password: 'correct-horse-battery' },
  })
  .openapi('Credentials')
```

<!-- prettier-ignore -->
```ts
export const postAuthLoginRoute = createRoute({
  method: 'post',
  path: '/auth/login',
  tags: ['Auth'],
  description:
    'ログインしてトークンを発行する。\nトークンは本文と Cookie（token）の両方で返す。Cookie はハンドラで付ける',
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
      description: '403 Forbidden：ユーザー名かパスワードが違う',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
    429: {
      description:
        '429 Too Many Requests：ログインの失敗が続いたため、一時的にロックしている。\nロックが解けるまでの秒数は Retry-After ヘッダで返す。この spec は本文の形とステータスコードだけを宣言するので、ヘッダはハンドラで付ける',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
  },
  security: [{}],
} as const)
```

雛形の `src/index.ts` は `new OpenAPIHono()` なので、このリポジトリのアプリと同じく `strict: false` と `defaultHook` をインラインで書き足します。
不正なリクエストは、`defaultHook` によって `ErrorBody` の 400 になります。

```ts
import { OpenAPIHono } from "@hono/zod-openapi";
import { postAuthLoginRoute } from "#/routes";
import { postAuthLoginRouteHandler } from "#/handlers";

const app = new OpenAPIHono({
  strict: false,
  defaultHook: (result, c) => {
    if (result.success) return undefined;
    return c.json(
      { errors: result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) },
      400,
    );
  },
});

export const api = app.openapi(postAuthLoginRoute, postAuthLoginRouteHandler);

export default app;
```

中身は「データと関数」で書きます。

| 場所                       | 書くもの                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `src/constants/index.ts`   | よく使われるパスワードの一覧と、ロックの規則（5回、15分）                            |
| `src/errors/index.ts`      | `InvalidCredentials` と、ロックが解けるまでの秒数を持つ `LoginLocked`                |
| `src/domain/auth.ts`       | 資格情報の照合、ロック中かの判断、失敗の記録の更新、`Retry-After` の秒数（純粋関数） |
| `src/services/settings.ts` | 起動時に環境変数から管理者の設定を読み、Zod で検証する                               |
| `src/services/clock.ts`    | 今の時刻を読む                                                                       |
| `src/services/stores.ts`   | ユーザー名ごとの失敗の記録と、発行したトークンを保存する                             |
| `src/usecases/auth.ts`     | 時刻と失敗の記録を読む → 判断する → 書く、の順番                                     |
| `src/handlers/auth.ts`     | ユースケースの結果を 200・403・429 の応答に変え、Cookie と `Retry-After` を付ける    |

規則の値は、変わらない値の表として `src/constants/index.ts` に置きます。
本の6つのパスワードに加え、12文字以上でもありがちな例を2つ入れています。

```ts
export const COMMON_PASSWORDS = [
  "123456",
  "12345",
  "123456789",
  "password",
  "iloveyou",
  "princess",
  "password1234",
  "qwerty123456",
] as const;

export const LOGIN_LOCKOUT = { maxFailures: 5, lockoutMs: 15 * 60 * 1000 } as const;
```

失敗の型は次のとおりです（`src/errors/index.ts`）。

```ts
export function invalidCredentials() {
  return { type: "InvalidCredentials" } as const;
}
export type InvalidCredentials = ReturnType<typeof invalidCredentials>;

export function loginLocked(retryAfterSeconds: number) {
  return { type: "LoginLocked", retryAfterSeconds } as const;
}
export type LoginLocked = ReturnType<typeof loginLocked>;
```

ロックの判断は domain の純粋関数にします（`src/domain/auth.ts` の抜粋。`isAuthenticated` は既存の auth API と同じです）。
今の時刻は domain では読まず、`now` として入力で受け取ります。

```ts
export const IsLockedOutInput = z
  .object({
    failure: z
      .object({
        count: z.int().min(1).meta({ description: "続けて失敗した回数", example: 5 }),
        since: z
          .int()
          .min(0)
          .meta({ description: "最初に失敗した時刻（エポックミリ秒）", example: 1794484800000 }),
      })
      .readonly()
      .meta({
        description: "ログインの失敗の記録",
        example: { count: 5, since: 1794484800000 },
      }),
    now: z.int().min(0).meta({ description: "今の時刻（エポックミリ秒）", example: 1794484860000 }),
  })
  .readonly()
  .meta({
    description: "ログインをロックしているかを確かめる入力",
    example: { failure: { count: 5, since: 1794484800000 }, now: 1794484860000 },
  });

/**
 * 失敗が続いたユーザー名のログインを、ロックしているかを確かめる（第11章）。
 *
 * @param input.failure - ログインの失敗の記録
 * @param input.now - 今の時刻（エポックミリ秒）
 * @returns 失敗が上限に達し、最初の失敗からロックの時間が過ぎていなければ true
 * @example
 * isLockedOut({ failure: { count: 5, since: 0 }, now: 60_000 }) // true
 * isLockedOut({ failure: { count: 4, since: 0 }, now: 60_000 }) // false
 */
export function isLockedOut(input: z.infer<typeof IsLockedOutInput>) {
  return (
    input.failure.count >= LOGIN_LOCKOUT.maxFailures &&
    input.now - input.failure.since < LOGIN_LOCKOUT.lockoutMs
  );
}

export const MakeFailureInput = z
  .object({
    previous: z
      .object({
        count: z.int().min(1).meta({ description: "続けて失敗した回数", example: 1 }),
        since: z
          .int()
          .min(0)
          .meta({ description: "最初に失敗した時刻（エポックミリ秒）", example: 1794484800000 }),
      })
      .readonly()
      .exactOptional()
      .meta({
        description: "これまでの失敗の記録。初めての失敗なら省く",
        example: { count: 1, since: 1794484800000 },
      }),
    now: z.int().min(0).meta({ description: "今の時刻（エポックミリ秒）", example: 1794484860000 }),
  })
  .readonly()
  .meta({
    description: "ログインの失敗を記録に足す入力",
    example: { previous: { count: 1, since: 1794484800000 }, now: 1794484860000 },
  });

/**
 * ログインの失敗を1回足した記録を作る。ロックの時間を過ぎた古い記録は数え直す。
 *
 * @param input.previous - これまでの失敗の記録
 * @param input.now - 今の時刻（エポックミリ秒）
 * @returns 新しい失敗の記録
 * @example
 * makeFailure({ now: 0 }) // { count: 1, since: 0 }
 * makeFailure({ previous: { count: 1, since: 0 }, now: 60_000 }) // { count: 2, since: 0 }
 */
export function makeFailure(input: z.infer<typeof MakeFailureInput>) {
  const { previous, now } = input;
  if (previous === undefined || now - previous.since >= LOGIN_LOCKOUT.lockoutMs) {
    return { count: 1, since: now } as const;
  }
  return { count: previous.count + 1, since: previous.since } as const;
}

export const MakeRetryAfterSecondsInput = z
  .object({
    since: z
      .int()
      .min(0)
      .meta({ description: "最初に失敗した時刻（エポックミリ秒）", example: 1794484800000 }),
    now: z.int().min(0).meta({ description: "今の時刻（エポックミリ秒）", example: 1794484860000 }),
  })
  .readonly()
  .meta({
    description: "ロックが解けるまでの秒数を求める入力",
    example: { since: 1794484800000, now: 1794484860000 },
  });

/**
 * ロックが解けるまでの秒数（Retry-After ヘッダの値）を求める。
 *
 * @param input.since - 最初に失敗した時刻（エポックミリ秒）
 * @param input.now - 今の時刻（エポックミリ秒）
 * @returns ロックが解けるまでの秒数（切り上げ）
 * @example
 * makeRetryAfterSeconds({ since: 0, now: 60_000 }) // 840
 */
export function makeRetryAfterSeconds(input: z.infer<typeof MakeRetryAfterSecondsInput>) {
  return Math.ceil((input.since + LOGIN_LOCKOUT.lockoutMs - input.now) / 1000);
}
```

起動時の設定（管理者のパスワードなど）は API の入力ではないので、TypeSpec には書かず、`src/services/settings.ts` で Zod を直接書いて検証します。
環境変数を読むのは副作用なので services に置き、モジュールを読み込んだ時点で `parse` します。
弱いパスワードなら例外になり、アプリはそもそも起動しません。

````ts
import { env } from "node:process";
import * as z from "zod";

import { COMMON_PASSWORDS } from "#/constants";

const AdminSettingsSchema = z
  .object({
    username: z.string().min(1).meta({ description: "管理者のユーザー名", example: "admin" }),
    password: z
      .string()
      .min(12)
      .refine(
        (password) => !COMMON_PASSWORDS.some((common) => common === password.toLowerCase()),
        "password is too common",
      )
      .meta({ description: "管理者のパスワード", example: "correct-horse-battery" }),
  })
  .readonly()
  .meta({
    description: "起動時に環境変数から読む管理者の設定",
    example: { username: "admin", password: "correct-horse-battery" },
  });

const adminSettings = AdminSettingsSchema.parse({
  username: env.ADMIN_USERNAME,
  password: env.ADMIN_PASSWORD,
});

export const ReadAdminSettingsInput = z
  .object({})
  .readonly()
  .meta({ description: "管理者の設定を読む入力（項目はない）", example: {} });

/**
 * 起動時に検証した管理者の資格情報を返す。
 * 弱いパスワードなら、このモジュールを読み込んだ時点（起動時）で失敗する。
 *
 * ```mermaid
 * flowchart LR
 *   A[ADMIN_USERNAME / ADMIN_PASSWORD] --> B{AdminSettingsSchema}
 *   B -->|12文字以上で、よく使われるパスワードでない| C[管理者の資格情報]
 *   B -->|違反| D[起動できない]
 * ```
 *
 * @param input.（なし） - 項目はない。{} を渡す
 * @returns 管理者の資格情報
 */
export function readAdminSettings(input: z.infer<typeof ReadAdminSettingsInput>) {
  void input;
  return adminSettings;
}
````

時刻は呼ぶたびに変わるので、読むのは services です（`src/services/clock.ts`）。

````ts
import * as z from "zod";

export const CurrentTimeInput = z
  .object({})
  .readonly()
  .meta({ description: "今の時刻を読む入力（項目はない）", example: {} });

/**
 * 今の時刻を読む。時刻は呼ぶたびに変わるので、domain ではなくここで読む。
 *
 * ```mermaid
 * flowchart LR
 *   A[Date.now] --> B[今の時刻（エポックミリ秒）]
 * ```
 *
 * @param input.（なし） - 項目はない。{} を渡す
 * @returns 今の時刻（エポックミリ秒）
 */
export function currentTime(input: z.infer<typeof CurrentTimeInput>) {
  void input;
  return Date.now();
}
````

保存先（`src/services/stores.ts`）は、失敗の記録とトークンを持ちます。
トークンは、既存の auth API のように16文字に切り詰めず、UUID の32文字をそのまま使います。

````ts
import * as z from "zod";

type Failure = { readonly count: number; readonly since: number };

const failures = new Map<string, Failure>();

const tokens = new Set<string>();

export const ReadFailureInput = z
  .object({ username: z.string().meta({ description: "ユーザー名", example: "admin" }) })
  .readonly()
  .meta({ description: "ログインの失敗の記録を読む入力", example: { username: "admin" } });

/**
 * ユーザー名ごとのログインの失敗の記録を読む。
 *
 * ```mermaid
 * flowchart LR
 *   A[ユーザー名] --> B{failures にある}
 *   B -->|ある| C[失敗の記録]
 *   B -->|ない| D[undefined]
 * ```
 *
 * @param input.username - ユーザー名
 * @returns 失敗の記録。なければ undefined
 */
export function readFailure(input: z.infer<typeof ReadFailureInput>) {
  return failures.get(input.username);
}

export const SaveFailureInput = z
  .object({
    username: z.string().meta({ description: "ユーザー名", example: "admin" }),
    failure: z
      .object({
        count: z.int().min(1).meta({ description: "続けて失敗した回数", example: 1 }),
        since: z
          .int()
          .min(0)
          .meta({ description: "最初に失敗した時刻（エポックミリ秒）", example: 1794484800000 }),
      })
      .readonly()
      .meta({ description: "失敗の記録", example: { count: 1, since: 1794484800000 } }),
  })
  .readonly()
  .meta({
    description: "ログインの失敗の記録を保存する入力",
    example: { username: "admin", failure: { count: 1, since: 1794484800000 } },
  });

/**
 * ユーザー名ごとのログインの失敗の記録を保存する。
 *
 * ```mermaid
 * flowchart LR
 *   A[ユーザー名と失敗の記録] --> B[failures に保存] --> C[失敗の記録]
 * ```
 *
 * @param input.username - ユーザー名
 * @param input.failure - 失敗の記録
 * @returns 保存した失敗の記録
 */
export function saveFailure(input: z.infer<typeof SaveFailureInput>) {
  failures.set(input.username, input.failure);
  return input.failure;
}

export const ClearFailureInput = z
  .object({ username: z.string().meta({ description: "ユーザー名", example: "admin" }) })
  .readonly()
  .meta({ description: "ログインの失敗の記録を消す入力", example: { username: "admin" } });

/**
 * ログインに成功したユーザー名の、失敗の記録を消す。
 *
 * ```mermaid
 * flowchart LR
 *   A[ユーザー名] --> B[failures から消す]
 * ```
 *
 * @param input.username - ユーザー名
 * @returns 記録があって消せたら true
 */
export function clearFailure(input: z.infer<typeof ClearFailureInput>) {
  return failures.delete(input.username);
}

export const IssueTokenInput = z
  .object({})
  .readonly()
  .meta({ description: "新しいトークンを発行する入力（項目はない）", example: {} });

/**
 * 新しいトークンを発行して覚える。UUID の 122 ビット分を切り詰めずに使う。
 *
 * ```mermaid
 * flowchart LR
 *   A[randomUUID の32文字] --> B[tokens に覚える] --> C[トークン]
 * ```
 *
 * @param input.（なし） - 項目はない。{} を渡す
 * @returns 発行したトークン（ブランド型）
 */
export function issueToken(input: z.infer<typeof IssueTokenInput>) {
  void input;
  const token = z.string().brand<"AuthToken">().parse(crypto.randomUUID().replaceAll("-", ""));
  tokens.add(token);
  return token;
}
````

ユースケース（`src/usecases/auth.ts`）は、読む → 判断する → 書くの順番だけを書きます。
否認（Repudiation）への対策として、失敗はログに残します。パスワードはログに入れません。

````ts
/**
 * 資格情報を確かめ、正しければトークンを発行する。失敗が続いたユーザー名はロックする（第11章）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant S as AuthService
 *   participant D as AuthDomain
 *   U->>S: currentTime / readFailure
 *   U->>D: isLockedOut
 *   alt ロック中
 *     U->>D: makeRetryAfterSeconds
 *     Note over U: LoginLocked
 *   else ロックしていない
 *     U->>S: readAdminSettings
 *     U->>D: isAuthenticated
 *     alt 一致しない
 *       U->>D: makeFailure
 *       U->>S: saveFailure
 *       Note over U: ログを出して InvalidCredentials
 *     else 一致する
 *       U->>S: clearFailure / issueToken
 *       S-->>U: トークン
 *     end
 *   end
 * ```
 *
 * @param input.credentials - 送られた資格情報
 * @returns 発行したトークン。InvalidCredentials / LoginLocked で失敗する
 */
export function createToken(input: z.infer<typeof CreateTokenInput>) {
  const { username } = input.credentials;
  const now = AuthService.currentTime({});
  const failure = AuthService.readFailure({ username });
  if (failure !== undefined && AuthDomain.isLockedOut({ failure, now })) {
    return err(loginLocked(AuthDomain.makeRetryAfterSeconds({ since: failure.since, now })));
  }

  const registered = AuthService.readAdminSettings({});
  if (!AuthDomain.isAuthenticated({ registered, given: input.credentials })) {
    AuthService.saveFailure({
      username,
      failure: AuthDomain.makeFailure({
        ...(failure === undefined ? {} : { previous: failure }),
        now,
      }),
    });
    console.warn(
      JSON.stringify({ event: "login_failed", username, at: new Date(now).toISOString() }),
    );
    return err(invalidCredentials());
  }

  AuthService.clearFailure({ username });
  return ok(AuthService.issueToken({}));
}
````

ハンドラ（`src/handlers/auth.ts`）は、Cookie に `HttpOnly`・`Secure`・`SameSite=Strict` を付けます。
429 の `Retry-After` ヘッダーは、`c.json()` の第3引数で付けます。

````ts
import type { RouteHandler } from "@hono/zod-openapi";
import { setCookie } from "hono/cookie";
import { postAuthLoginRoute, TokenSchema } from "#/routes";
import * as AuthUseCase from "#/usecases";

/**
 * `POST /auth/login` ハンドラ。ログインしてトークンを発行する。失敗が続くと 429 を返す（第11章）。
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
 *     Note over H: Cookie（token）を HttpOnly・Secure・SameSite=Strict で付ける
 *     H-->>C: 200 Token
 *   else 違う
 *     U-->>H: InvalidCredentials
 *     H-->>C: 403 ErrorBody
 *   else ロック中
 *     U-->>H: LoginLocked
 *     Note over H: Retry-After を付ける
 *     H-->>C: 429 ErrorBody
 *   end
 * ```
 */
export const postAuthLoginRouteHandler: RouteHandler<typeof postAuthLoginRoute> = async (c) => {
  const data = c.req.valid("json");
  return AuthUseCase.createToken({ credentials: data }).match(
    (token) => {
      setCookie(c, "token", token, {
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "Strict",
        maxAge: 60 * 60,
      });
      return c.json(TokenSchema.parse({ token }), 200);
    },
    (error) => {
      switch (error.type) {
        case "InvalidCredentials":
          return c.json({ errors: ["invalid username or password"] }, 403);
        case "LoginLocked":
          return c.json({ errors: ["too many failed logins"] }, 429, {
            "Retry-After": String(error.retryAfterSeconds),
          });
      }
    },
  );
};
````

対策を確かめるテストは次のとおりです（`test/ch11/secure-auth.test.ts`）。
設定はモジュールを読み込んだ時点で検証されます。
そこで `vi.stubEnv` で環境変数を決め、`vi.resetModules()` のあとに `import('#/index.ts')` でアプリを読み込み直します。

```ts
import { afterEach, describe, expect, test, vi } from "vitest";

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

const startAuthApi = async (password: string) => {
  vi.resetModules();
  vi.stubEnv("ADMIN_USERNAME", "admin");
  vi.stubEnv("ADMIN_PASSWORD", password);
  const { default: app } = await import("#/index.ts");
  return app;
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("auth API（なりすまし）", () => {
  test("よく使われるパスワードでは起動できない", async () => {
    await expect(startAuthApi("password")).rejects.toThrow("Too small");
    await expect(startAuthApi("Password1234")).rejects.toThrow("password is too common");
  });

  test("5回失敗すると、正しいパスワードでも Retry-After つきの 429 になる", async () => {
    const app = await startAuthApi("correct-horse-battery");
    for (const i of [1, 2, 3, 4, 5]) {
      const response = await app.request(
        "/auth/login",
        json({ username: "admin", password: `guess${i}` }),
      );
      expect(response.status).toBe(403);
    }
    const response = await app.request(
      "/auth/login",
      json({ username: "admin", password: "correct-horse-battery" }),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("900");
    expect(await response.json()).toEqual({ errors: ["too many failed logins"] });
  });

  test("token の Cookie に HttpOnly、Secure、SameSite=Strict が付く", async () => {
    const app = await startAuthApi("correct-horse-battery");
    const response = await app.request(
      "/auth/login",
      json({ username: "admin", password: "correct-horse-battery" }),
    );
    const cookie = response.headers.get("Set-Cookie") ?? "";
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Strict/);
  });
});
```

ロックの判断は純粋関数なので、時刻を値として渡して確かめられます（`src/domain/auth.test.ts`）。

```ts
import { describe, expect, test } from "vitest";

import {
  IsLockedOutInput,
  isLockedOut,
  MakeFailureInput,
  makeFailure,
  makeRetryAfterSeconds,
} from "./auth.ts";

const minutes = (n: number) => n * 60 * 1000;

describe("isLockedOut", () => {
  test.each([
    [4, minutes(1), false],
    [5, minutes(1), true],
    [5, minutes(15), false],
  ] as const)("%i 回失敗して %i ミリ秒後なら %s", (count, now, expected) => {
    expect(isLockedOut(IsLockedOutInput.parse({ failure: { count, since: 0 }, now }))).toBe(
      expected,
    );
  });
});

describe("makeFailure", () => {
  test("ロックの時間を過ぎた古い記録は数え直す", () => {
    const input = MakeFailureInput.parse({ previous: { count: 5, since: 0 }, now: minutes(15) });
    expect(makeFailure(input)).toEqual({ count: 1, since: minutes(15) });
  });
});

describe("makeRetryAfterSeconds", () => {
  test("最初の失敗から1分後なら、あと 840 秒", () => {
    expect(makeRetryAfterSeconds({ since: 0, now: minutes(1) })).toBe(840);
  });
});
```

#### ポイント：脅威ツリーとコード

- 既存の auth API はトークンを16文字に切り詰めており、ランダムな部分は約60ビットしかない。力任せの推測への耐性を上げるため、ここでは切り詰めずに使っている。
- 429 を TypeSpec に書いたので、403 と 429 の本文は生成ルートの型によって `ErrorBody` の形にそろう。`{ message: "invalid" }` のような別の形を返すと型エラーになる。
- `Retry-After` は TypeSpec に宣言せず、ハンドラで付ける。本が勧めるヘッダーを残しつつ、spec には本文の形と状態コードだけを書くという方針である。生成ルートのヘッダーは宣言しても型で強制されない（付け忘れても型チェックは通る）ので、テストで確かめる。
- ロックの判断（`isLockedOut`・`makeFailure`・`makeRetryAfterSeconds`）は domain に、時刻と保存は services に分けた。「15分たったら数え直す」のような規則を、時計を進めずにテストできる。
- ロックをユーザー名ごとにかけると、攻撃者がわざと失敗を重ねて正規の管理者を締め出すこともできる。これは新しい DoS の葉であり、脅威ツリーは対策を入れるたびに見直す。
- 設定値を Zod で検証すると、「弱いパスワードのまま本番に出す」という構成ミスを起動時に止められる。API の入力は TypeSpec の制約から生成し、API の外の値は Zod を直接書く、という分担である。
- キーロガーやフィッシングのように、コードでは対処できない葉もある。それらは運用や教育の対策として残す。

### 11.1.4 脅威の緩和

#### 本の例：DREAD

本では、SQL インジェクションで特権情報を暴いてアプリケーションを停止させる脅威を DREAD で採点し、(7+8+3+10+8)/5 = 7.2 を得ています。

#### TypeScript 版：脅威を型つきのデータにする

脅威の一覧を TypeScript のデータにすると、スコアの範囲を型で制限でき、並べ替えも自動になります。
脅威ツリーで見つけた脅威を DREAD で採点し、対処の順番を決めるスクリプト（`scripts/threats.ts`）です。
`mitigation` には、対策と、それを確かめる自動チェックを書きます。

```ts
type Score = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

type Threat = {
  readonly name: string;
  readonly stride: "S" | "T" | "R" | "I" | "D" | "E";
  readonly dread: {
    readonly damage: Score;
    readonly reproducibility: Score;
    readonly exploitability: Score;
    readonly affectedUsers: Score;
    readonly discoverability: Score;
  };
  readonly mitigation: string;
};

const dreadScore = ({ dread }: Threat) =>
  (dread.damage +
    dread.reproducibility +
    dread.exploitability +
    dread.affectedUsers +
    dread.discoverability) /
  5;

export const threats = [
  {
    name: "SQL インジェクションで特権情報を暴き、アプリケーションを停止させる",
    stride: "D",
    dread: {
      damage: 7,
      reproducibility: 8,
      exploitability: 3,
      affectedUsers: 10,
      discoverability: 8,
    },
    mitigation:
      "TypeSpec の制約から生成した Zod で入力を検証する / fuzz テスト（test/ch11/security.test.ts）",
  },
  {
    name: "よく使われるパスワードで管理者になりすます",
    stride: "S",
    dread: {
      damage: 8,
      reproducibility: 10,
      exploitability: 9,
      affectedUsers: 10,
      discoverability: 9,
    },
    mitigation: "パスワードの強さの確認とログイン失敗のロック / 力任せテスト",
  },
  {
    name: "auth API にログがなく、トークンの改竄を否認される",
    stride: "R",
    dread: {
      damage: 4,
      reproducibility: 6,
      exploitability: 5,
      affectedUsers: 3,
      discoverability: 4,
    },
    mitigation: "requestId と構造化ログ（第12章）",
  },
] as const satisfies readonly Threat[];

for (const threat of threats.toSorted((a, b) => dreadScore(b) - dreadScore(a))) {
  console.info(
    `${dreadScore(threat).toFixed(1)} [${threat.stride}] ${threat.name} -> ${threat.mitigation}`,
  );
}
```

```sh
$ node scripts/threats.ts
9.2 [S] よく使われるパスワードで管理者になりすます -> パスワードの強さの確認とログイン失敗のロック / 力任せテスト
7.2 [D] SQL インジェクションで特権情報を暴き、アプリケーションを停止させる -> TypeSpec の制約から生成した Zod で入力を検証する / fuzz テスト（test/ch11/security.test.ts）
4.4 [R] auth API にログがなく、トークンの改竄を否認される -> requestId と構造化ログ（第12章）
```

#### ポイント：DREAD

- `Score` を `1 | 2 | ... | 10` のユニオン型にしているので、11 や 0 を書くと型エラーになる。
- 一覧は `as const satisfies readonly Threat[]` にしている。`Threat` の形を確かめつつ、書き換えられないデータにする。
- 脅威ごとに `mitigation` として対策と自動チェックを書いておくと、優先度の高い脅威に確認手段があるかを一覧で見られる。
- スコアの数字そのものより、チームで採点の理由を話し合うことに価値がある。データは議論の記録として残す。

## 11.2 セキュリティのマインドセットのテスト一般への応用

### 11.2.1 API 設計テストにおけるセキュリティテスト

#### 本の例：設計の議論で脅威を見つける

本では、API の設計段階でコラボレーティブに脅威をモデリングすると、機能の実装方法を変えるきっかけになると述べています。
例えばパスワード再設定の議論から、確認メッセージや再設定の期限が必要だとわかることがあります。

#### TypeScript 版：設計時のセキュリティレビューの観点

API を TypeSpec で設計していると、セキュリティに関わる設計の誤りの一部を、実装の前に TypeSpec と生成されたコードのレビューで見つけられます。
『Web API の設計』の表13-2 の「セキュア」「位置が有効」にあたる観点として、次の3つを確かめます。

- すべての op に認証の方針を `@useAuth` で明示する（公開するなら `@useAuth(NoAuth)` と書く）。
- API キーやトークンをクエリ文字列に置かない（`ApiKeyAuth` の場所を `query` にしない）。
- トークンやパスワードなどの機密情報をパスやクエリのパラメータにしない。

11.1.1 の `GET /booking` を、わざと3通りに誤った TypeSpec で書いてみます（一時ファイルで試したもので、リポジトリには置いていません）。

```tsp
import "../../main.tsp";

using Http;
using OpenAPI;

namespace RestfulBookerPlatform;

/** 管理者が見る、予約 ID つきの予約の一覧 */
model BookingConfirmationList is Array<BookingConfirmation>;

/** 管理者が見る予約の一覧 */
@example(#{ bookings: #[] })
model BookingList {
  /** 予約 ID つきの予約 */
  bookings: BookingConfirmationList;
}

namespace Bookings {
  /** すべての予約を返す。管理者だけが使える */
  @get
  @operationId("listBookings")
  op listBookings(): BookingList | BadRequestResponse | ForbiddenResponse;

  /** すべての予約を削除する。管理者だけが使える */
  @useAuth(NoAuth)
  @delete
  @operationId("deleteBookings")
  op deleteBookings(
    /** auth API が発行したトークン */
    @query token: string,
  ): {
    @statusCode statusCode: 202;
  } | BadRequestResponse | ForbiddenResponse;
}

/** 管理者用の API */
@useAuth(ApiKeyAuth<ApiKeyLocation.query, "token">)
@tag("Admin")
@route("/admin")
namespace Admin {
  /** すべての予約の合計金額を返す */
  @get
  @route("/report")
  @operationId("readAdminReport")
  op readAdminReport(): BookingReport | BadRequestResponse | ForbiddenResponse;
}
```

この TypeSpec からも、hono-takibi はエラーなくコードを生成します。
誤りは生成された `createRoute` に次のように現れます（抜粋）。

<!-- prettier-ignore -->
```ts
export const getBookingRoute = createRoute({
  method: 'get',
  path: '/booking',
  tags: ['Booking'],
  description: 'すべての予約を返す。管理者だけが使える',
  operationId: 'listBookings',
  responses: {
    200: {
      description: 'The request has succeeded.',
      content: { 'application/json': { schema: BookingListSchema } },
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
} as const)
```

<!-- prettier-ignore -->
```ts
export const deleteBookingRoute = createRoute({
  method: 'delete',
  path: '/booking',
  tags: ['Booking'],
  description: 'すべての予約を削除する。管理者だけが使える',
  operationId: 'deleteBookings',
  request: {
    query: z.object({
      token: z
        .string()
        .openapi({
          param: {
            name: 'token',
            in: 'query',
            required: true,
            description: 'auth API が発行したトークン',
            schema: { type: 'string' },
            explode: false,
          },
        }),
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
  },
  security: [{}],
} as const)
```

<!-- prettier-ignore -->
```ts
export const getAdminReportRoute = createRoute({
  method: 'get',
  path: '/admin/report',
  tags: ['Admin'],
  description: 'すべての予約の合計金額を返す',
  operationId: 'readAdminReport',
  responses: {
    200: {
      description: 'The request has succeeded.',
      content: { 'application/json': { schema: BookingReportSchema } },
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
  security: [{ ApiKeyAuth_: [] }],
} as const)
```

<!-- prettier-ignore -->
```ts
export const ApiKeyAuthSecurityScheme = { type: 'apiKey', in: 'query', name: 'token' } as const
```

| 観点                       | TypeSpec の誤り                                        | 生成されたコードでの現れ方                                                             | 本の脅威との対応                                      |
| -------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 認証の方針を明示する       | `listBookings` に `@useAuth` がない                    | `getBookingRoute` に `security` のキーがない                                           | 権限の不正昇格、情報漏洩（予約情報のリスト）          |
| 機密情報を URL に載せない  | `deleteBookings` の `@query token: string`             | `request.query` に `in: 'query'` の `token` がある                                     | 認証情報の漏洩（ログファイル、サードパーティツール）  |
| API キーをクエリに置かない | `Admin` の `ApiKeyAuth<ApiKeyLocation.query, "token">` | `security` が `ApiKeyAuth_` を指し、`ApiKeyAuthSecurityScheme` が `in: 'query'` になる | 認証情報の漏洩（アクセスログ、ブラウザ履歴、Referer） |

3つ目の誤りは、ほかのルートにも波及しています。
OpenAPI では、Cookie の `ApiKeyAuth` とクエリの `ApiKeyAuth_` の2つのスキームになります。
ところが、生成された `ApiKeyAuthSecurityScheme` は1つだけで、`in: 'query'` のほうです。
これを `src/index.ts` の `registerComponent` に渡すと、ドキュメントの `ApiKeyAuth` がクエリのスキームになります。
`DELETE /booking/{id}` まで「クエリでトークンを送る」と載ってしまいます。

`@useAuth(NoAuth)` から生成されたルートは `security: [{}]` になります。
`@useAuth(TokenAuth)` からは `security: [{ ApiKeyAuth: [] }]` になります（11.1.1）。
どちらも認証の方針を決めた結果なので、`security` のキーがないルートは「方針を決め忘れた op」として見分けられます。
一方で、`DELETE /booking` は `@useAuth(NoAuth)` と明示されているので、形のうえでは方針が書かれています。
「すべての予約を削除する op を公開してよいか」は書き方からは判定できず、本のとおり設計の議論で決めることになります。

11.1.1 の TypeSpec（`examples/ch11-security/main.tsp`）は、3つの観点を満たす書き方です。
`listBookings` には `@useAuth(TokenAuth)` を付けています。
トークンは、ルートの `main.tsp` の `TokenAuth`（`ApiKeyAuth<ApiKeyLocation.cookie, "token">`）のとおり Cookie で受け取ります。
op のパラメータにトークンはありません。
生成された `getBookingRoute` は `security: [{ ApiKeyAuth: [] }]` で、`ApiKeyAuthSecurityScheme` は `in: 'cookie'` です。

#### TypeScript 版：入力検証は TypeSpec の制約から生成される

STRIDE の不正改竄やサービス妨害への対策になる入力検証も、手で Zod を書かずに TypeSpec の制約から生成します。
ルートの `main.tsp` の制約と、hono-takibi が生成した `src/routes/index.ts` のコードは次のように対応します（抜粋）。

| TypeSpec（`main.tsp`）                              | 生成された Zod                                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `@minLength(3) @maxLength(18) firstname: string`    | `z.string().min(3).max(18)`                                                                          |
| `@format("email") email?: string`                   | `z.email().exactOptional()`                                                                          |
| `checkin: plainDate`                                | `z.iso.date()`                                                                                       |
| `@query roomid: RoomId`（`@minValue(1)` の scalar） | 文字列を数値に変換する `z.preprocess(...)` と `RoomIdSchema`（`z.int32().min(1).brand<'RoomId'>()`） |

<!-- prettier-ignore -->
```ts
    checkin: z.iso.date().openapi({ description: 'チェックイン日' }),
```

<!-- prettier-ignore -->
```ts
    firstname: z.string().min(3).max(18).openapi({ description: '予約者の名' }),
```

<!-- prettier-ignore -->
```ts
    email: z
      .email()
      .exactOptional()
      .openapi({
        description:
          '予約者のメールアドレス。電話番号とそろっていれば message API に通知する（第9章）',
      }),
```

<!-- prettier-ignore -->
```ts
      roomid: z.preprocess(
        (val) =>
          typeof val === 'string' &&
          /^-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(val) &&
          (!/^-?\d+$/.test(val) || Number.isSafeInteger(Number(val)))
            ? Number(val)
            : val,
        RoomIdSchema.openapi({
```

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

上限のない文字列や配列はサービス妨害の入口になります。
11.1.3 の auth API では、`Credentials` に `@maxLength` を付けて上限を設計で決めました。
制約は OpenAPI ドキュメントにも `maxLength` などとして出るので、第4章の API 設計レビューでも確かめられます。

#### TypeScript 版：実装後に security が守られているかをテストで確かめる

設計時のレビューで確かめられるのは「設計に認証が書かれているか」までです。
生成されたルートの `security` は OpenAPI ドキュメントに載るだけで、トークンの検査はハンドラとユースケースが行います。
そこで、実装の OpenAPI ドキュメントから認証が要る op を集め、トークンなしのリクエストが本当に拒否されるかをテストします。
TypeSpec の `@useAuth` で「認証が要る」とした op が、実装でも認証なしでは通らないことを確かめるテストです。

```ts
describe("OpenAPI ドキュメントの security が実装で守られている", () => {
  const doc = app.getOpenAPIDocument({
    openapi: "3.0.0",
    info: { title: "restful-booker-platform", version: "1.0.0" },
  });
  const secured = Object.entries(doc.paths ?? {}).flatMap(([path, item]) =>
    (["get", "post", "put", "delete"] as const).flatMap((method) => {
      const security = item?.[method]?.security ?? [];
      const required = security.length > 0 && security.every((req) => Object.keys(req).length > 0);
      return required ? [{ method, path }] : [];
    }),
  );

  test("認証が要る op がドキュメントに載っている", () => {
    expect(secured).toEqual([
      { method: "get", path: "/booking" },
      { method: "delete", path: "/booking/{id}" },
    ]);
  });

  test.each(secured)("$method $path はトークンなしでは 401 か 403", async ({ method, path }) => {
    const response = await app.request(path.replaceAll(/\{[^}]+\}/g, "1"), {
      method: method.toUpperCase(),
    });
    expect([401, 403]).toContain(response.status);
  });
});
```

`@useAuth(NoAuth)` から生成されたルートは `security: [{}]`（認証なしでもよい）になります。
そのため、配列が空でないかだけでなく、すべての要件にスキームが書かれているかで判定しています。
`GET /booking` はトークンなしで 401 を、`DELETE /booking/{id}` は 403 を返すので、このテストは通ります。

設計時のレビューと実装後のテストは、次のように分担します。

| 確かめること                                            | いつ       | 手段                                                          |
| ------------------------------------------------------- | ---------- | ------------------------------------------------------------- |
| すべての op に認証の方針（`@useAuth`）が書かれている    | 設計時     | TypeSpec のレビュー（生成ルートの `security` の有無）         |
| トークンやパスワードを URL に載せていない               | 設計時     | TypeSpec のレビュー（`@query`・`@path`、`ApiKeyAuth` の場所） |
| 入力に型・長さ・形式の制約がある                        | 設計時     | TypeSpec の制約（生成された Zod が実行時に検証する）          |
| `security` を書いた op が、実装でも認証なしで拒否される | 実装後     | 上の Vitest のテスト                                          |
| `NoAuth` にした op が、本当に公開してよい               | レビュー時 | 人間の議論（第4章の API 設計テスト）                          |

ルートの `main.tsp` の op の認証の方針は、次のようになっています。
どれも `@useAuth` で明示されているので、レビューでは `NoAuth` の op について「本当に公開してよいか」を議論します。

| ルート                         | `@useAuth`  | 議論すべきこと                                       |
| ------------------------------ | ----------- | ---------------------------------------------------- |
| `GET /booking/report`          | `NoAuth`    | 売上の合計を誰でも取得できてよいか（情報漏洩）       |
| `GET /booking/actuator/health` | `NoAuth`    | 公開してよい管理用エンドポイントか（構成ミスの悪用） |
| `DELETE /booking/{id}`         | `TokenAuth` | 実装が Cookie を検査しているか（上のテストで確認）   |

#### ポイント：設計テスト

- 「OpenAPI ドキュメントのすべてのルートに `security` があるか」を公開ルートの許可リストと照らす代わりに、TypeSpec の各 op の `@useAuth` をレビューする。新しい op を足して `@useAuth` を書き忘れると、生成されたルートに `security` のキーがなくなるので、`src/routes/index.ts` の差分でも見つけられる。
- 公開ルートの許可リストは、TypeSpec の各 op の `@useAuth(NoAuth)` に置き換わった。公開の判断が op の定義のすぐ隣に書かれ、差分としてレビューされる。
- 実装後のテストは「ドキュメントに書いたことを実装が守っているか」を確かめる。設計時のレビューと実装後のテストは、どちらか一方では足りない。
- 3つの観点は書き方（形式）を確かめるものである。「この op を公開してよいか」「上限の値は妥当か」という内容は、本のとおりチームで議論する。

### 11.2.2 セキュリティ探索テスト

#### 本の例：チャーターと Burp Suite の Intruder

本では、OWASP Top 10 の「本人確認と認証の失敗」から次のチャーターを作ります。

```text
auth API を探索する
Burp Suite とよく使われるパスワードのリストを使って
力任せでパスワードを破れるかどうかを明らかにするために
```

Burp Suite の Intruder で `POST /auth/login` の `password` をファジングすると、4番目の `password` で 200 が返りました。

#### TypeScript 版：Intruder を再現する探索用スクリプト

Intruder の「ペイロードを差し替えてステータスコードと長さを並べる」部分は、数行のスクリプト（`test/ch11/brute-force.explore.ts`）で再現できます。
`app.request()` を使うので、サーバーを起動する必要もありません。
0番目のリクエストは、本と同じく正しいパスワードで送ります。

```ts
import app from "#/index.ts";

const passwords = [
  "",
  "123456",
  "12345",
  "123456789",
  "password",
  "iloveyou",
  "princess",
  "michelle",
] as const;

const row = (...cells: readonly (string | number)[]) =>
  cells
    .map((cell) => String(cell).padEnd(11))
    .join("")
    .trimEnd();

console.info(row("Request", "Payload", "Status", "Length"));
for (const [i, password] of passwords.entries()) {
  const response = await app.request("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password: i === 0 ? "password" : password }),
  });
  const length = (await response.text()).length;
  console.info(row(i, password, response.status, length));
}
```

```text
$ node test/ch11/brute-force.explore.ts
Request    Payload    Status     Length
0                     200        28
1          123456     403        43
2          12345      403        43
3          123456789  403        43
4          password   200        28
5          iloveyou   403        43
6          princess   403        43
7          michelle   403        43
```

本と同じく、既定のパスワードが弱いことと、力任せの攻撃を防げないことがわかります。
対処した auth API は 11.1.3 にあります。

#### TypeScript 版：探索のアイデアを自動チェックにする

本の「やってみよう」に挙がっている `roomid` や `POST /message/` のファジングは、毎回実行できるチェックにします。
Vitest の `test.each` で書き、`test/ch11/security.test.ts` に置きます。

```ts
const FUZZ = [
  "1' OR '1'='1",
  "1; DROP TABLE bookings",
  "-1",
  "0",
  "1e309",
  "９",
  "%00",
  "A".repeat(5000),
];

describe("入力検証（不正改竄・サービス妨害）", () => {
  test.each(FUZZ)(
    "GET /booking/summary?roomid=%s は 400 を返し、500 にならない",
    async (roomid) => {
      const response = await app.request(`/booking/summary?roomid=${encodeURIComponent(roomid)}`);
      expect(response.status).toBe(400);
    },
  );

  test.each(FUZZ)("POST /message/ の本文に %s を入れても 500 にならない", async (payload) => {
    const response = await app.request(
      "/message/",
      json({
        name: payload,
        email: "test@example.com",
        phone: payload,
        subject: payload,
        description: payload,
      }),
    );
    expect(response.status).toBeLessThan(500);
  });
});
```

壊れた JSON と、上限を超える長さのパスワードは、11.1.3 の auth API のテスト（`test/ch11/secure-auth.test.ts`）で確かめます。

```ts
describe("auth API（不正改竄・サービス妨害）", () => {
  test("壊れた JSON は 400 になる", async () => {
    const app = await startAuthApi("correct-horse-battery");
    const response = await app.request("/auth/login", json('{"username": "admin",'));
    expect(response.status).toBe(400);
  });

  test("上限を超える長さのパスワードは 400 になる（TypeSpec の @maxLength(128)）", async () => {
    const app = await startAuthApi("correct-horse-battery");
    const response = await app.request(
      "/auth/login",
      json({ username: "admin", password: "A".repeat(129) }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      errors: ["password: Too big: expected string to have <=128 characters"],
    });
  });
});
```

#### ポイント：探索テスト

- 探索用スクリプトはテストではないので、`*.test.ts` にせず `node` で実行する。結果を見て判断するのは人間である。
- 探索で見つかった問題は、対処したあとで自動チェックにして再発を防ぐ。探索用スクリプトはそのまま残し、次の探索の足場にする。
- ファジングのオラクルは「500 にならない」である。TypeSpec の制約から生成した Zod の検証で 400 になれば、入力が処理の奥まで届いていないことがわかる。
- `roomid` の `1e309` や全角の `９` も 400 になる。生成された `z.preprocess` は、数値として読める文字列だけを数値に変換し、`RoomIdSchema`（`z.int32().min(1)`）がそれ以外を弾くからである。
- 最後のテストは、TypeSpec の `@maxLength(128)` が実行時の検証になっていることを確かめる。エラーの文言は、`src/index.ts` にインラインで書いた `defaultHook` が組み立てたものである。
- 実際の Burp Suite や OWASP ZAP は、プロキシでの改竄やスキャンなど、スクリプトでは再現しにくい機能を持つ。手動の探索ではそれらのツールを使い、再現できた手順だけをコードに移す。

### 11.2.3 オートメーションとセキュリティテスト

#### 本の例：SpotBugs と Find Security Bugs

本では、auth の `pom.xml` に SpotBugs と Find Security Bugs を追加し、`mvn spotbugs:check` で次の警告を得ています。

```text
[ERROR] Medium: Cookie without the HttpOnly flag could be read by a malicious
    script in the browser [com.automationintesting.api.AuthController] At
    AuthController.java:[line 30] HTTPONLY_COOKIE
[ERROR] Medium: Cookie without the secure flag could be sent in clear text if
    a HTTP URL is visited [com.automationintesting.api.AuthController] At
    AuthController.java:[line 30] INSECURE_COOKIE
```

#### TypeScript 版：lint の自作ルール

このリポジトリでの静的分析は、`pnpm lint`（vite-plus。中身は oxlint）が担います。
`eval` の禁止などの組み込みのルールに加えて、`lint/custom.js` の自作ルールが層の境界や型アサーションを検査しています。
SpotBugs の `HTTPONLY_COOKIE` と `INSECURE_COOKIE` にあたるルールはないので、同じ仕組み（oxlint の JS プラグイン）で自作します。
`setCookie` の第4引数に `httpOnly: true` と `secure: true` があるかを確かめるルール（`lint/cookie.js`）です。

```js
const REQUIRED = [
  ["httpOnly", "HTTPONLY_COOKIE"],
  ["secure", "INSECURE_COOKIE"],
];

function isTrueOption(options, name) {
  return (
    options?.type === "ObjectExpression" &&
    options.properties.some(
      (property) =>
        property.type === "Property" &&
        property.key.type === "Identifier" &&
        property.key.name === name &&
        property.value.type === "Literal" &&
        property.value.value === true,
    )
  );
}

const plugin = {
  meta: { name: "cookie" },
  rules: {
    "secure-attributes": {
      meta: { docs: { description: "setCookie must set httpOnly: true and secure: true" } },
      create(context) {
        return {
          CallExpression(node) {
            if (node.callee.type !== "Identifier" || node.callee.name !== "setCookie") return;
            const options = node.arguments[3];
            for (const [name, bug] of REQUIRED) {
              if (!isTrueOption(options, name)) {
                context.report({
                  node,
                  message: `setCookie には ${name}: true を指定する（${bug}）`,
                });
              }
            }
          },
        };
      },
    },
  },
};

export default plugin;
```

`vite.config.ts` では、プラグインを `jsPlugins` に足し、`src/**` にルールを当てます。

```diff
-  jsPlugins: ['./lint/custom.js'],
+  jsPlugins: ['./lint/custom.js', './lint/cookie.js'],
```

```diff
+    {
+      files: ['src/**'],
+      rules: { 'cookie/secure-attributes': 'error' },
+    },
```

既存の auth API（`src/handlers/auth.ts`）に実行すると、`Secure` のない Cookie が本と同じように見つかります。
`httpOnly: true` は付いているので、`HTTPONLY_COOKIE` にあたる指摘は出ません。

```text
$ pnpm lint
src/handlers/auth.ts:31:7: error cookie(secure-attributes): setCookie には secure: true を指定する（INSECURE_COOKIE）
```

11.1.3 の auth API の `src/handlers/auth.ts` は `secure: true` を付けているので、同じルールで指摘は出ません。
静的分析はコードの形しか見ません。
実際のレスポンスに属性が付いているかは、11.1.3 のテスト「token の Cookie に HttpOnly、Secure、SameSite=Strict が付く」で確かめます。

#### 本の例：OWASP Dependency-Check

本では、`dependency-check-maven` を `pom.xml` に追加し、`mvn verify` のあとに依存ライブラリの公知脆弱性を調べています。

#### TypeScript 版：pnpm audit

npm のエコシステムでは、パッケージマネージャー自体が依存関係の脆弱性を調べられます。
`package.json` の `scripts` に、次の1行を足します（抜粋）。

```jsonc
{
  "scripts": {
    "lint": "vp lint",
    "security:audit": "pnpm audit --prod --audit-level high",
  },
}
```

GitHub Actions のワークフロー（`.github/workflows/security.yml`）の抜粋は次のとおりです。

```yaml
- run: pnpm install --frozen-lockfile
- run: pnpm lint
- run: pnpm security:audit
```

#### ポイント：オートメーション

- `pnpm audit --audit-level high` は、深刻度が high 以上の脆弱性があるときだけ失敗する。low まで止めると、修正版のない警告でパイプラインが止まり続ける。
- `--prod` を付けると本番の依存だけを調べる。Vitest などの開発用ツールの脆弱性は、別のジョブで警告にとどめてもよい。
- コミット前に手元で `pnpm audit` を実行できるので、本の「GitHub に格納されてから見つかる」という問題を避けられる。Dependabot や Renovate による更新の提案と併用する。
- TypeSpec の設計レビュー、`tsc` の strict な型チェック、生成された Zod の検証も、設計の誤りや型の取り違え、未検証の入力を防ぐという意味でセキュリティのチェックの一部になる。
- lint の `custom/no-type-assertion` も同じ役割を持つ。`as` で型をごまかさず、外から来た値は Zod で検証させる。
- 本の注意と同じく、ツールがすべての脆弱性を見つけるわけではない。自動チェックがあることで安心しきらないようにする。

## 11.3 テスト戦略全体におけるセキュリティテストの位置づけ

本では、セキュリティのマインドセットを API 設計テスト、探索テスト、オートメーションに注入できると述べています。
TypeScript 版での対応は次のとおりです。

| アクティビティ   | TypeScript 版                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------- |
| 脅威モデリング   | 脅威を `scripts/threats.ts` のデータにし、DREAD で並べて対策と自動チェックを書き添える      |
| API 設計テスト   | TypeSpec に `@useAuth` と制約を書いて設計時にレビューし、実装後に `security` をテストする   |
| 探索テスト       | `app.request()` で攻撃を再現する探索用スクリプトを書き、結果を人間が判断する                |
| オートメーション | ミドルウェアの効果を Vitest で確かめ、lint の自作ルールと `pnpm audit` をパイプラインに置く |

## まとめ

- DFD のプロセスはハンドラとユースケースに、信頼境界は TypeSpec の `@useAuth` に、アセットの形は TypeSpec のモデル（生成された Zod のスキーマ）に対応する。
- STRIDE の対策の多くは、`secureHeaders`、`csrf`、`cors`、`bodyLimit`、`timeout`、`requestId` といった Hono の組み込みミドルウェアで実装できる。`src/index.ts` に `app.use(...)` で登録する。
- レート制限は自作するか、外部のパッケージやゲートウェイを使う。
- 脅威ツリーの葉は具体的なので、葉ごとに対策と自動チェックを決められる。力任せの攻撃にはログインのロック（TypeSpec に 429 を足した）、弱いパスワードには起動時の Zod の検証で対処した。ロックの判断は domain の純粋関数にし、時刻は services で読む。
- DREAD は、脅威を型つきのデータにすると採点の範囲を型で制限でき、優先順位の並べ替えも自動になる。
- 設計時のセキュリティレビューでは、すべての op に `@useAuth` が明示されているか、API キーをクエリ文字列に置いていないか、機密情報を URL に載せていないかを確かめる。誤りは生成されたルートの `security` や `request.query` にも現れる。`NoAuth` にした op を公開してよいかは、人間が議論する。
- 生成されたルートの `security` はドキュメントに載るだけなので、認証が要る op が実装でも認証なしで拒否されるかを、実装後にテストで確かめる。
- 入力検証の Zod は TypeSpec の制約（`@minLength`、`@maxLength`、`@format`、`@minValue` など）から生成される。ファジングのテストは、その制約が実行時に効いていることを確かめる。
- Burp Suite の Intruder による力任せの攻撃は、`app.request()` を使った探索用スクリプトで再現できる。ファジングは `test.each` で自動チェックにする。
- SpotBugs は、このリポジトリの lint（`pnpm lint`）の自作ルールに置き換えられる。Dependency-Check は `pnpm audit` になる。
- 静的分析で見つけた Cookie の問題は、レスポンスを確かめるテストでも押さえる。
