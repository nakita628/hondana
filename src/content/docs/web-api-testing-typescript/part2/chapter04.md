---
title: "第4章 API 設計テスト（TypeScript 版）"
---

[第4章の要約](https://github.com/takibilab/tsundoku/blob/main/web-api-testing/part2/chapter04.md)に出てくる例を、TypeSpec・hono-takibi で書き直して説明します。
本では、`POST /room/` の設計を HTTP リクエストと OpenAPI の YAML で書き、5W1H などで問いを立てます。
TypeScript 版では、同じ設計を TypeSpec で書き、hono-takibi で `@hono/zod-openapi` のコードを生成します。
そのうえで、設計テストで立てた問いが TypeSpec のどこに現れ、生成コードにどう反映されるかを示します。

この章の API 側のコードのうち、Zod スキーマと `createRoute` は、すべて TypeSpec から hono-takibi で生成したものです。
アプリの入口とハンドラも、hono-takibi の template モードで雛形を生成します。
手で書くのは、ハンドラの中身と、それが呼ぶユースケース・domain・services、それにテストです。

このリポジトリには room API がありません。
この章の room API の TypeSpec は `examples/ch04-room/main.tsp` に置いてあります。
`tspconfig.yaml` は置かず、`main.tsp` と同じ書き方（[第2章 TypeScript 版](../../part1/chapter02/)）で書いています。
生成コード・ハンドラ・テストはリポジトリに置いていません。
`examples/ch04-room/main.tsp` を `main.tsp` として置いた、このリポジトリと同じ構成の別のプロジェクトを作る想定で示します。
`package.json` の `imports`（`#/` の別名）と `tsconfig.json` も、このリポジトリと同じものを使います。

| ファイル                  | 置くもの                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| `src/routes/index.ts`     | ルートとスキーマ（生成物）                                                                    |
| `src/index.ts`            | アプリの入口（雛形に書き足す）                                                                |
| `src/handlers/room.ts`    | ハンドラ（雛形に中身を書く）                                                                  |
| `src/usecases/room.ts`    | 手順（トークンを確かめてから保存する）                                                        |
| `src/domain/room.ts`      | 登録した部屋を作る純粋関数 `makeRoom`                                                         |
| `src/services/stores.ts`  | 部屋の保存先 `addRoom`                                                                        |
| `test/room-api.test.ts`   | `app.request(path, init)` で確かめるテスト                                                    |
| `src/domain/auth.ts`      | `isTokenAccepted`。restful-booker-platform の `src/domain/auth.ts` から写す                   |
| `src/services/clients.ts` | `requestTokenValidation`。restful-booker-platform の `src/services/clients.ts` から写す       |
| `src/errors/index.ts`     | `tokenRejected`・`authUnavailable`。restful-booker-platform の `src/errors/index.ts` から写す |

auth API への問い合わせ先は、restful-booker-platform と同じく `http://localhost:3004/auth/validate` に決まっています。
生成コードは、次の設定ファイルで実際に生成した出力をそのまま載せています。
中身は `hono-takibi.config.ts` と同じです。スキーマ・ルート・セキュリティスキームを export し、型は export しません。
`readonly: true` も同じく指定しているので、Zod スキーマには `.readonly()` が付き、ルートとセキュリティスキームは `as const` になります。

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

この文書で扱う例は次のとおりです。

| 本の例                                                 | TypeScript 版                                                                                |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `roomNumber` に整数を送ると `500 Server Error` になる  | TypeSpec の `roomName: string` → 生成された `z.string()` → `defaultHook` の 400              |
| 提案された `POST /room/` のリクエストとレスポンス      | 設計案をそのまま TypeSpec にして、コンパイルと生成で欠けているものを見る                     |
| 5W1H で立てた問い                                      | 問いの答えが TypeSpec と生成コードのどこに現れるかの対応表                                   |
| `roomPrice` のデータ型分析                             | `@minValueExclusive(0)`・`@maxValue(999)` → `.positive().max(999)` を `test.each` で確かめる |
| room API と auth API のビジュアライゼーション（図4-3） | TypeSpec に 503 を足すと、生成ルートの型がハンドラに 503 を許す                              |
| OpenAPI の `info`・`paths`・`components`（YAML）       | TypeSpec の `@service`・`op`・`model` と、生成コード・`app.doc()` の対応                     |
| 「やってみよう」の `/booking` の設計ドキュメント       | 既存の `main.tsp` の `Booking` と `Bookings`                                                 |
| Swagger Codegen と Swagger UI                          | hono-takibi による生成と、生成コードを信頼するリスク                                         |

## 導入：正しく動いているのに取引先を失う API

### 本の例：整数の roomNumber で 500 になる

利用者が、ドキュメントを見て `roomNumber` を整数で送ります。

```http
POST /room/ HTTP/1.1
Host: automationintesting.online
Cookie: token=r76BXGVy8rlASuZB

{
  "roomNumber":100,
  "type":"Single",
  ...
}
```

チームは「部屋の識別子は String でなければならない」と決めていましたが、整数が来たときの扱いを考えていませんでした。
そのため `500 Server Error` が返り、利用者は API が壊れていると判断します。

### TypeScript 版：TypeSpec で型を決めると、型の違いは 400 になる

TypeSpec では、プロパティの型を必ず1つに決めます（`examples/ch04-room/main.tsp` から抜粋）。

```tsp
  /** 部屋の名前。部屋番号であっても数値ではなく文字列で送る */
  @minLength(1)
  @maxLength(10)
  roomName: string;
```

hono-takibi は、これを次の Zod スキーマにします（生成コードから抜粋）。

<!-- prettier-ignore -->
```ts
    roomName: z
      .string()
      .min(1)
      .max(10)
      .openapi({ description: '部屋の名前。部屋番号であっても数値ではなく文字列で送る' }),
```

リクエストボディは生成されたスキーマで検証されます。検証エラーは、`src/index.ts` に書いた `defaultHook` が `{ "errors": [...] }` 形式の 400 にします。
`"roomName": 100` を送った実際の結果は次のとおりです。

```text
400 {"errors":["roomName: Invalid input: expected string, received number"]}
```

ポイントは次のとおりです。

- 「整数を送ってきたらどうするか」という問いの答えは、TypeSpec の `string` と、`defaultHook` の2か所に書かれる。生成コードを使う限り、型の違いで 500 になることはない。
- `defaultHook` は生成されない。どんな形のエラーを返すかは、TypeSpec の `ErrorBody` に書き、それに合う `defaultHook` を手で書く設計判断である。
- 名前を `roomNumber` から `roomName` に変えるべきという議論の結果は、TypeSpec のプロパティ名に書けば、生成コードと OpenAPI ドキュメントにそのまま現れる。
- ドキュメントコメント（「数値ではなく文字列で送る」）は、生成コードの `description` を経て OpenAPI ドキュメントに載る。利用者に伝えたい決まりごとは、プロパティごとに書いておく。

## 4.1 API 設計をどのようにテストするか

### 4.1.1 問いを立てるためのツール

#### 本の例：提案された POST /room/ の設計

チームは次のリクエストとレスポンスを提案しています。

```http
POST /room/ HTTP/1.1
Cookie: token=abc123

{
  "roomName": "102",
  "type": "Double",
  "accessible": "true",
  "description": "This is a description for the room",
  "image": "/img/room1.jpg",
  "roomPrice": 200,
  "features": ["TV", "Safe"]
}
```

```http
HTTP/1.1 201 OK

{
  "roomid": 3,
  "roomName": 102,
  "type": "Double",
  "accessible": true,
  ...
}
```

#### TypeScript 版：設計案をそのまま TypeSpec にする

まず、設計案と本の YAML を、問いに答えないまま TypeSpec へ書き起こします。
次のファイル（`room-draft/main.tsp`）は問題を確かめるための一時ファイルで、リポジトリには置いていません。

```tsp
import "@typespec/http";

using Http;

@service(#{ title: "SandBox Room service" })
namespace SandboxRoomService;

model Room {
  roomid?: int32;
  roomName: string;
  type: string;
  accessible: string;
  description: string;
  image: string;
  roomPrice: int32;
  @pattern("Single|Double|Twin|Family|Suite")
  features: string[];
}

@route("/room")
@post
op createRoom(@cookie token: string, @body room: Room): {
  @statusCode statusCode: 201;
  @body body: Room;
};
```

`tsp compile` にかけると、コンパイラがエラーを出します。

```text
$ npx tsp compile room-draft/main.tsp --no-emit
room-draft/main.tsp:16:3 - error decorator-wrong-target: Cannot apply @pattern decorator to type it is not a string
> 16 |   @pattern("Single|Double|Twin|Family|Suite")
     |   ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^

Found 1 error.
```

本の YAML では、部屋タイプの `pattern` が `features` の `items` に書かれていました。
TypeSpec では、文字列の配列に `@pattern` を付けられないので、この取り違えはコンパイルの段階で見つかります。

`@pattern` の行を消すと、コンパイルは通ります。
このとき hono-takibi が生成するルートは次のとおりです（生成コードから抜粋）。

<!-- prettier-ignore -->
```ts
export const postRoomRoute = createRoute({
  method: 'post',
  path: '/room',
  operationId: 'createRoom',
  request: {
    cookies: z.object({
      token: z
        .string()
        .openapi({
          param: {
            name: 'token',
            in: 'cookie',
            required: true,
            schema: { type: 'string' },
            explode: false,
          },
        }),
    }),
    body: { content: { 'application/json': { schema: RoomSchema } }, required: true },
  },
  responses: {
    201: {
      description: 'The request has succeeded and a new resource has been created as a result.',
      content: { 'application/json': { schema: RoomSchema } },
    },
  },
} as const)
```

生成されたルートを読むと、本の設計案に欠けているものが見えてきます。

- `description` と `tags` がない。この op が何をするのか、どの API に属するのかが、ドキュメントからわからない。
- `responses` が `201` だけである。不正なリクエストやトークンの誤りで何が返るのかが、どこにも書かれていない。ハンドラが 400 や 403 を返そうとしても、宣言されていないステータスコードになる。
- `security` がない。`token` はただの Cookie パラメーターで、認証の仕組みとしては書かれていない。公開する op なのか、書き忘れなのかも区別できない。
- `example` がない。利用者に送ってほしいペイロードの実例が、ドキュメントに載らない。

そこで、`main.tsp` と同じ書き方で、次のものを足します。

- モデル・プロパティ・op に `/** */` のドキュメントコメントを書く。
- `@tag("Room")` で分類する。
- 認証を `@useAuth` で書く。
- エラー応答の 400 と 403 を宣言する。
- `@operationId("createRoom")` と `@example` を付ける。

エラー応答は、本の YAML に合わせると 403 に本文がありません。

```tsp
/** トークンが無効（本の YAML と同じく本文なし） */
@error
model Forbidden {
  @statusCode statusCode: 403;
}
```

これでは、400 は `{ "errors": [...] }` を返し、403 は何も返さないことになります。
利用者は、エラーの種類ごとに読み方を変えなければなりません。
`main.tsp` と同じく、すべてのエラーで同じ `ErrorBody` を返すように、403 にも `@body body: ErrorBody;` を足します。

ここまで足すと、生成されるスキーマは次のとおりです（生成コードから抜粋）。

<!-- prettier-ignore -->
```ts
export const RoomSchema = z
  .object({
    roomid: z.int32().exactOptional().openapi({ description: '部屋の ID' }),
    roomName: z.string().openapi({ description: '部屋の名前' }),
    type: z.string().openapi({ description: '部屋のタイプ' }),
    accessible: z
      .string()
      .openapi({ description: 'バリアフリーに対応しているか（設計案のリクエストは "true"）' }),
    description: z.string().openapi({ description: '部屋の説明' }),
    image: z.string().openapi({ description: '部屋の画像' }),
    roomPrice: z.int32().openapi({ description: '料金' }),
    features: z.array(z.string()).readonly().openapi({ description: 'アメニティ・設備' }),
  })
  .readonly()
  .openapi({
    required: ['roomName', 'type', 'accessible', 'description', 'image', 'roomPrice', 'features'],
    description: '部屋（本の設計案のまま、リクエストとレスポンスで同じモデルを使う）',
    example: {
      roomName: '102',
      type: 'Double',
      accessible: 'true',
      description: 'This is a description for the room',
      image: '/img/room1.jpg',
      roomPrice: 200,
      features: ['TV', 'Safe'],
    },
  })
  .openapi('Room')
```

ポイントは次のとおりです。

- 本の YAML にあった説明・分類・エラー応答・認証・例の欠落は、TypeSpec に書き起こして生成したルートに、そのまま空白として現れる。
- 403 の本文がないという不統一は、エラーをすべて同じ `ErrorBody` で返すと決めておくと、TypeSpec を書く段階で気づける。
- それでも、`accessible` を文字列と真偽値のどちらにするかという食い違いは残っている。`roomName` の文字列と数値の食い違いも同じである。TypeSpec ではリクエストとレスポンスに同じ `Room` を使うと型が1つに決まってしまうので、「どちらにするか」を書く人が決めなければならない。問いは、TypeSpec を書く手が止まる場所として見つかる。
- `roomPrice` に上限・下限がないことも、書き起こしただけでは見つからない。データ型分析の問いは、人が立てなければならない。
- `201 OK` の食い違いは、TypeSpec ではそもそも書けない。ステータスコードは数値で書く。
- 理由句にあたる説明は、生成コードの `description` が埋める。
  - 201 の場合は `The request has succeeded and a new resource has been created as a result.` である。

#### TypeScript 版：問いに答えた TypeSpec

問いに答えた結果を書き込んだ TypeSpec が、`examples/ch04-room/main.tsp` です。

```tsp
import "@typespec/http";
import "@typespec/openapi";

using Http;
using OpenAPI;

/**
 * 第4章で設計をテストする room API。
 * 本で提案された POST /room/ の設計に、設計テストで立てた問いの答えを書き込んだもの。
 */
@service(#{ title: "SandBox Room service" })
@info(#{ version: "1.0.0", contact: #{ name: "Mark Winteringham" } })
@server("https://example.com/", "room API のサーバー")
namespace SandboxRoomService;

/** auth API が発行し、Cookie の token で送られるトークン */
alias TokenAuth = ApiKeyAuth<ApiKeyLocation.cookie, "token">;

/** エラーの内容の一覧。検証エラーなら「フィールド: 理由」の形式 */
model ErrorMessageList is Array<string>;

/** エラーレスポンスの本文。すべてのエラーで同じ形を使う */
@example(#{ errors: #["roomName: Invalid input: expected string, received number"] })
model ErrorBody {
  /** エラーの内容 */
  errors: ErrorMessageList;
}

/** 400 Bad Request。What：誤った詳細情報を送ると何が起きるか */
@error
model BadRequestResponse {
  @statusCode statusCode: 400;
  @body body: ErrorBody;
}

/** 403 Forbidden。Who：誰にアクセスを認めるか */
@error
model ForbiddenResponse {
  @statusCode statusCode: 403;
  @body body: ErrorBody;
}

/** 503 Service Unavailable。図4-3 の「auth API との接続に失敗したらどうなるか」への答え */
@error
model ServiceUnavailableResponse {
  @statusCode statusCode: 503;
  @body body: ErrorBody;
}

/** 部屋の ID。ほかの数値と取り違えないよう、ブランド型にする */
@extension("x-brand", "RoomId")
@minValue(1)
scalar RoomId extends int32;

/** 部屋のタイプ */
enum RoomType {
  /** シングル */
  single: "Single",

  /** ダブル */
  double: "Double",

  /** ツイン */
  twin: "Twin",

  /** ファミリー */
  family: "Family",

  /** スイート */
  suite: "Suite",
}

/** 部屋のアメニティ・設備 */
enum RoomFeature {
  /** Wi-Fi */
  wifi: "WiFi",

  /** テレビ */
  tv: "TV",

  /** 金庫 */
  safe: "Safe",

  /** ラジオ */
  radio: "Radio",

  /** 軽食・飲み物 */
  refreshments: "Refreshments",

  /** 眺望 */
  views: "Views",
}

/** アメニティ・設備の一覧 */
model RoomFeatureList is Array<RoomFeature>;

/** 部屋を作るときに送る内容。roomid はサーバーが採番するので含めない */
@example(#{
  roomName: "101",
  type: RoomType.single,
  accessible: false,
  description: "This is a description for the room",
  image: "/img/room1.jpg",
  roomPrice: 200,
  features: #[RoomFeature.tv, RoomFeature.safe],
})
model RoomInput {
  /** 部屋の名前。部屋番号であっても数値ではなく文字列で送る */
  @minLength(1)
  @maxLength(10)
  roomName: string;

  /** 部屋のタイプ */
  type: RoomType;

  /** バリアフリーに対応しているか */
  accessible: boolean;

  /** 部屋の説明 */
  @maxLength(500)
  description: string;

  /** 部屋の画像のパス */
  @maxLength(200)
  image: string;

  /** 1泊の料金。0 より大きく 999 以下 */
  @minValueExclusive(0)
  @maxValue(999)
  roomPrice: int32;

  /** アメニティ・設備の一覧 */
  features: RoomFeatureList;
}

/** 部屋 */
@example(#{
  roomid: 1,
  roomName: "101",
  type: RoomType.single,
  accessible: false,
  description: "This is a description for the room",
  image: "/img/room1.jpg",
  roomPrice: 200,
  features: #[RoomFeature.tv, RoomFeature.safe],
})
model Room {
  /** 採番された部屋の ID */
  roomid: RoomId;

  ...RoomInput;
}

/** room API */
@tag("Room")
@route("/room")
namespace Rooms {
  /** 部屋を作る。管理者だけが使うので、auth API が発行したトークンがいる */
  @useAuth(TokenAuth)
  @post
  @operationId("createRoom")
  op createRoom(
    /** 作成する部屋 */
    @body room: RoomInput,
  ): {
    @statusCode statusCode: 201;
    @body body: Room;
  } | BadRequestResponse | ForbiddenResponse | ServiceUnavailableResponse;
}
```

設計案から変えた点のうち、問いの答えではなく書き方をそろえたものは次のとおりです。

- エラーの封筒を `BadRequestResponse`・`ForbiddenResponse`・`ServiceUnavailableResponse` と名付けた。`*Response` は `@statusCode` と `@body` を持つ封筒だけに使う。
- エラーの本文は、すべて同じ `ErrorBody` にした。
- 配列は `ErrorMessageList`・`RoomFeatureList` のように、一覧のモデルとして名前を付けた。
- `enum` のメンバー名を camelCase にし、送る値は文字列で `"Single"` と書いた。生成コードの値は `'Single'` のままである。
- `RoomInput` と `Room` に、モデル全体の `@example` を付けた。
- `createRoom` に `@operationId("createRoom")` を付けた。
- 部屋の ID を `scalar RoomId` にし、`@extension("x-brand", "RoomId")` でブランド型にした。`main.tsp` と同じく、スカラーの名前は PascalCase にしている。hono-takibi は、スキーマを PascalCase の名前で登録する。パラメーターの `$ref` にはスカラーの名前をそのまま書くので、名前をそろえないと参照先がなくなる（[第2章 TypeScript 版](../../part1/chapter02/)）。

#### TypeScript 版：5W1H の問いと TypeSpec・生成コードの対応

5W1H で立てた問いの答えは、次のように現れます。

| 問い                                                | TypeSpec に現れる場所                              | 生成コード                                                         |
| --------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------ |
| Who：誰にアクセスを認めるか                         | `@useAuth(TokenAuth)` と `ForbiddenResponse`       | `security: [{ ApiKeyAuth: [] }]`（検証は手で書くコード）           |
| What：誤った詳細情報を送ると何が起きるか            | 型・`@minLength` などの制約と `BadRequestResponse` | Zod の制約と、`responses` の `400`                                 |
| What：ペイロードはどのようなフォーマットで、なぜか  | `@body`（既定で `application/json`）と `@example`  | `content: { 'application/json': ... }` と `example`                |
| Where：部屋情報はどこに保存されるか                 | 現れない                                           | なし（ハンドラの実装やアーキテクチャの議論で答える）               |
| When：契約を変えるときに URI のバージョンを変えるか | `@info(#{ version })` と `@route("/room")`         | `path: '/room'`。`info.version` は `app.doc()` に手で書く          |
| Why：なぜアメニティ・設備を配列型にしたのか         | `features: RoomFeatureList` と `enum RoomFeature`  | `RoomFeatureListSchema`（`z.array(RoomFeatureSchema).readonly()`） |
| How：これをどのようにテストするのか                 | 現れない                                           | `app.request(path, init)` で、サーバーなしで Vitest から呼ぶ       |

ポイントは次のとおりです。

- TypeSpec は、問いの答えを書き込む場所である。答えが決まっていない問いは、TypeSpec を書く手が止まる場所として見つかる。
- どの op にも説明・認証・エラー応答・例を書くと決めておくと、答えを書き忘れた場所が空白として目立つ。ただし、書いた答えの中身が正しいかは、TypeSpec を書いただけではわからない。
- Where や How のように、TypeSpec と生成コードのどちらにも現れない問いもある。TypeSpec が書けたからといって、設計テストが終わったわけではない。

### 4.1.2 API 設計テストのテクニックとツール

#### 本の例：データ型分析

本では、整数型の `roomPrice` に注目し、次の問いを立てます。

| 観点                         | 問いの例                                                                 |
| ---------------------------- | ------------------------------------------------------------------------ |
| データ型の一般的なルール     | 浮動小数点数を送ったらどうなるか。オーバーフローする数値ならどうなるか。 |
| データ型の先のビジネスルール | `roomPrice` が 0 以下ならどうなるか。送られなかったらどうなるか。        |

#### TypeScript 版：答えを TypeSpec の制約に書き、生成コードを test.each で確かめる

問いへの答えは、TypeSpec の型と制約に書きます。

```tsp
  /** 1泊の料金。0 より大きく 999 以下 */
  @minValueExclusive(0)
  @maxValue(999)
  roomPrice: int32;
```

生成されるスキーマは次のとおりです（生成コードから抜粋）。

<!-- prettier-ignore -->
```ts
    roomPrice: z
      .int32()
      .positive()
      .max(999)
      .openapi({ description: '1泊の料金。0 より大きく 999 以下' }),
```

立てた問いは、合意した答えとあわせて Vitest のテストに書けます（`test/room-api.test.ts` に置く想定）。
`app.request(path, init)` でアプリに直接リクエストを送るので、サーバーを起動する必要はありません。
auth API の `POST /auth/validate` は、[MSW](https://mswjs.io/) で横取りして決まった答えを返します（`test/unit/api.test.ts` と同じやり方）。
`abc123` だけを有効なトークンとして 200 を返し、それ以外には 403 を返します。
最後のケースだけは、`auth.use(...)` で接続エラー（`HttpResponse.error()`）に差し替えます。

<!-- prettier-ignore -->
```ts
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import * as z from 'zod'

import app from '#/index.ts'
import { ErrorBodySchema } from '#/routes'

const auth = setupServer(
  http.post('http://localhost:3004/auth/validate', async ({ request }) => {
    const { token } = z.object({ token: z.string() }).parse(await request.json())
    return token === 'abc123'
      ? new HttpResponse(null, { status: 200 })
      : HttpResponse.json({ errors: ['token is invalid'] }, { status: 403 })
  }),
)

beforeAll(() => auth.listen())
afterEach(() => auth.resetHandlers())
afterAll(() => auth.close())

const room = {
  roomName: '102',
  type: 'Double',
  accessible: true,
  description: 'This is a description for the room',
  image: '/img/room1.jpg',
  roomPrice: 200,
  features: ['TV', 'Safe'],
} as const

const postRoom = (body: unknown, token = 'abc123') =>
  app.request('/room/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: `token=${token}` },
    body: JSON.stringify(body),
  })

describe('POST /room/ のデータ型分析', () => {
  test.each([
    ['浮動小数点数', 200.5],
    ['オーバーフローする数値', 2 ** 31],
    ['0', 0],
    ['負の数', -1],
    ['上限を超える', 1000],
    ['文字列', '200'],
    ['送らない', undefined],
  ])('roomPrice が %s なら 400 を返す', async (_, roomPrice) => {
    const response = await postRoom({ ...room, roomPrice })

    expect(response.status).toBe(400)
    const { errors } = ErrorBodySchema.parse(await response.json())
    expect(errors).not.toHaveLength(0)
    for (const error of errors) expect(error).toMatch(/^roomPrice: /)
  })

  test.each([1, 999])('roomPrice が %d なら 201 を返す', async (roomPrice) => {
    const response = await postRoom({ ...room, roomPrice })

    expect(response.status).toBe(201)
  })

  test('roomName に整数を送ると、理由つきの 400 を返す', async () => {
    const response = await postRoom({ ...room, roomName: 100 })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      errors: ['roomName: Invalid input: expected string, received number'],
    })
  })

  test('トークンが無効なら 403 を返す', async () => {
    const response = await postRoom(room, 'invalid')

    expect(response.status).toBe(403)
  })

  test('auth API に接続できなければ 503 を返す', async () => {
    auth.use(http.post('http://localhost:3004/auth/validate', () => HttpResponse.error()))

    const response = await postRoom(room)

    expect(response.status).toBe(503)
  })
})
```

実行すると、12件のテストがすべて通ります。

```text
 Test Files  1 passed (1)
      Tests  12 passed (12)
```

各ケースで実際に返るエラーメッセージは次のとおりです。

| 送った `roomPrice` | レスポンスの `errors`                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `200.5`            | `roomPrice: Invalid input: expected int, received number`                                                     |
| `2 ** 31`          | `roomPrice: Too big: expected number to be <=2147483647` と `roomPrice: Too big: expected number to be <=999` |
| `0`                | `roomPrice: Too small: expected number to be >0`                                                              |
| `-1`               | `roomPrice: Too small: expected number to be >0`                                                              |
| `1000`             | `roomPrice: Too big: expected number to be <=999`                                                             |
| `"200"`            | `roomPrice: Invalid input: expected number, received string`                                                  |
| 送らない           | `roomPrice: Invalid input: expected number, received undefined`                                               |

ポイントは次のとおりです。

- 「0 以下ならどうなるか」の答えは `@minValueExclusive(0)` に書かれ、生成コードでは `.positive()` になる。上限の答えは `@maxValue(999)` → `.max(999)` である。
- `int32` は、生成コードでは `z.int32()` になり、浮動小数点数を拒否する。整数型の一般的なルールの問いへの答えである。
- オーバーフローする `2 ** 31` には、エラーが2つ返る。`int32` の範囲（2147483647 以下）と、上限 999 の両方に違反するからである。利用者に2つとも見せるべきかは、新しい問いになる。
- そのため、テストでは「エラーが1つだけ」ではなく「すべてのエラーが `roomPrice:` で始まる」と書いた。生成コードの検証の振る舞いは、テストで確かめてはじめてわかる。

#### 本の例：ビジュアライゼーション（図4-3）

本では、room API が Cookie の値を auth API に送って検証してもらう流れを図にします。
図から、次の問いが生まれます。

- auth API との接続に失敗したらどうなるか。
- auth API がエラーコードを返したらどうなるか。

#### TypeScript 版：503 を TypeSpec に書き、ハンドラで返す

「auth API との接続に失敗したら 503 を返す」と答えた場合は、TypeSpec にエラーのモデルを足し、操作の戻り値に加えます。

```tsp
/** 503 Service Unavailable。図4-3 の「auth API との接続に失敗したらどうなるか」への答え */
@error
model ServiceUnavailableResponse {
  @statusCode statusCode: 503;
  @body body: ErrorBody;
}
```

生成されたルートの `responses` には `503` が加わります（生成コードから抜粋）。

<!-- prettier-ignore -->
```ts
    503: {
      description:
        '503 Service Unavailable。図4-3 の「auth API との接続に失敗したらどうなるか」への答え',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
```

auth API に問い合わせられないとき、`src/services/clients.ts` の `requestTokenValidation` は例外を投げません。`AuthUnavailable` という失敗を返します。
ハンドラは、失敗の `type` を `switch` で見分けて 503 を返します（後掲の `src/handlers/room.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
      switch (error.type) {
        case 'TokenRejected':
          return c.json({ errors: ['token is missing or invalid'] }, 403)
        case 'AuthUnavailable':
          return c.json({ errors: ['auth API is unavailable'] }, 503)
      }
```

試しに、ハンドラの `503` を TypeSpec に書いていない `502` に変えて型チェックすると、次のエラーになります（末尾を抜粋）。

```text
          Type 'JSONRespondReturn<{ errors: string[]; }, 502>' is not assignable to type 'TypedResponse<{ readonly errors: readonly string[]; }, 503, "json">'.
            Types of property '_status' are incompatible.
              Type '502' is not assignable to type '503'.
```

`case 'AuthUnavailable'` を書き忘れた場合も、型チェックで見つかります。
`switch` に `default` を書いていないので、値を返さない道ができ、`tsconfig.json` の `noImplicitReturns` がエラーにします（末尾を抜粋）。

```text
src/handlers/room.ts(36,5): error TS7030: Not all code paths return a value.
```

lint（`pnpm lint`）の `typescript/switch-exhaustiveness-check` も、扱い忘れた失敗の名前を挙げて指摘します。

```text
src/handlers/room.ts:37:15: error typescript(switch-exhaustiveness-check): Switch is not exhaustive. Cases not matched: "AuthUnavailable"
```

ポイントは次のとおりです。

- 生成されたルートの `responses` が型になるので、TypeSpec に書いていないステータスコードをハンドラから返すと型エラーになる。ビジュアライゼーションで生まれた問いの答えは、TypeSpec に書かない限り実装できない。
- TypeSpec に書いたステータスコードは、そのまま OpenAPI ドキュメントにも出る。答えが利用者にも見える形で残る。
- auth API への問い合わせ（`requestTokenValidation`）は、services に置いた副作用である。問い合わせ先の URL は決まっているので、テストでは MSW で `AuthUnavailable` になる状態を作り、接続できない場合を確かめる（前掲のテストの最後のケース）。
- MSW を使わずに、auth API（3004 番）を起動しないまま送っても、実際に `503 {"errors":["auth API is unavailable"]}` が返る。
- 失敗が `TokenRejected | AuthUnavailable` の共用体なので、`switch` で片方を書き忘れると、型チェックと lint の両方で見つかる。図4-3 から生まれた2つの問いが、失敗の型として残る。

## 4.2 API ドキュメンテーションツールを使った設計のテスト

### 4.2.1 Swagger/OpenAPI 3 による API のドキュメンテーション

#### 本の例：ドキュメントの冒頭

```yaml
openapi: 3.0.0
info:
  description: An example API design
  version: 1.0.0
  title: SandBox Room service
  contact:
    name: Mark Winteringham
```

#### TypeScript 版：@service・@info・@server

`info` と `servers` にあたるものは、TypeSpec の名前空間に付けるデコレーターで書きます。

```tsp
@service(#{ title: "SandBox Room service" })
@info(#{ version: "1.0.0", contact: #{ name: "Mark Winteringham" } })
@server("https://example.com/", "room API のサーバー")
namespace SandboxRoomService;
```

ポイントは次のとおりです。

- `description` は、名前空間のドキュメントコメントになる。`tsp compile` で OpenAPI を直接出すと、`info.description` に入る。
- ただし、hono-takibi の生成コードには `info` と `servers` が含まれない。実行中のアプリが出す `/doc` に載せるには、後掲のとおり `app.doc()` の第2引数に手で書き写す必要がある。TypeSpec と食い違わないかは、レビューで確かめる。
- 本の完成版の YAML には `servers` が2回出てくるが、TypeSpec では `@server` を並べて書くので重複に気づきやすい。

#### 本の例：リクエストとレスポンスの記述

```yaml
paths:
  /room/:
    post:
      tags:
        - room
      parameters:
        - in: cookie
          name: token
          required: true
          schema:
            type: string
      requestBody:
        content:
          application/json:
            schema:
              $ref: "#/components/schemas/Room"
        description: roomPayload
        required: true
      responses:
        "201":
          description: Created
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Room"
        "403":
          description: Forbidden
```

#### TypeScript 版：op から生成された createRoute

`paths` の1エントリは、TypeSpec の `op` 1つに対応します。

```tsp
/** room API */
@tag("Room")
@route("/room")
namespace Rooms {
  /** 部屋を作る。管理者だけが使うので、auth API が発行したトークンがいる */
  @useAuth(TokenAuth)
  @post
  @operationId("createRoom")
  op createRoom(
    /** 作成する部屋 */
    @body room: RoomInput,
  ): {
    @statusCode statusCode: 201;
    @body body: Room;
  } | BadRequestResponse | ForbiddenResponse | ServiceUnavailableResponse;
}
```

hono-takibi が生成した `createRoute` は次のとおりです（生成コードから抜粋）。

<!-- prettier-ignore -->
```ts
export const postRoomRoute = createRoute({
  method: 'post',
  path: '/room',
  tags: ['Room'],
  description: '部屋を作る。管理者だけが使うので、auth API が発行したトークンがいる',
  operationId: 'createRoom',
  request: {
    body: {
      description: '作成する部屋',
      content: { 'application/json': { schema: RoomInputSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'The request has succeeded and a new resource has been created as a result.',
      content: { 'application/json': { schema: RoomSchema } },
    },
    400: {
      description: '400 Bad Request。What：誤った詳細情報を送ると何が起きるか',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
    403: {
      description: '403 Forbidden。Who：誰にアクセスを認めるか',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
    503: {
      description:
        '503 Service Unavailable。図4-3 の「auth API との接続に失敗したらどうなるか」への答え',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
  },
  security: [{ ApiKeyAuth: [] }],
} as const)
```

YAML のセクションとの対応は次のとおりです。

| YAML                         | TypeSpec                                        | 生成コード                            |
| ---------------------------- | ----------------------------------------------- | ------------------------------------- |
| `paths` のキー `/room/`      | `@route("/room")`                               | `path: '/room'`                       |
| `post`                       | `@post`                                         | `method: 'post'`                      |
| `tags`                       | `@tag("Room")`                                  | `tags: ['Room']`                      |
| `parameters`（`in: cookie`） | `@useAuth(TokenAuth)`（`ApiKeyAuth` の Cookie） | `security: [{ ApiKeyAuth: [] }]`      |
| `requestBody`                | `@body room: RoomInput`                         | `request.body`                        |
| `responses`                  | 戻り値の型（`@statusCode` と `@error` の封筒）  | `responses`（キーはステータスコード） |

ポイントは次のとおりです。

- 本の YAML は Cookie の `token` を `parameters` に書く。TypeSpec で `@cookie token: string` と書いても同じになる。
- ただし、そう書くと生成コードの `token` はただの Cookie パラメーターになり、`security` が付かない（前掲の設計案の生成コード）。認証の仕組みであることを示すには、`@useAuth` で書く。
- `@operationId("createRoom")` は、そのまま `operationId` になる。ルートの名前 `postRoomRoute` は、メソッドとパスから決まる。
- `@useAuth` から生成されるのは `security` だけで、Cookie は検証されない。Cookie がないリクエストに何を返すかは、手で書くコードが決める。後掲のコードでは、Cookie がなければ、ユースケース `createRoom` は auth API へ問い合わせずに `TokenRejected` を返し、ハンドラが 403 にする。実際の結果は `403 {"errors":["token is missing or invalid"]}` である。本の「Cookie がないときは 400 と 403 のどちらにするか」という問いの答えが、ここに書かれる。
- 本の YAML にない `400` と `503` は、5W1H と図4-3 の問いへの答えである。
- `readonly: true` で生成したので、`ApiKeyAuthSecurityScheme` には `as const` が付いている。`type` が `'apiKey'` のリテラル型のままなので、`registerComponent` にそのまま渡せる。後掲の入口（`src/index.ts`）も、restful-booker-platform の `src/index.ts` と同じくそのまま渡している。

#### 本の例：スキーマの定義

```yaml
components:
  schemas:
    Room:
      title: Room
      type: object
      properties:
        accessible:
          type: boolean
        features:
          type: array
          items:
            type: string
            pattern: Single|Double|Twin|Family|Suite
        roomPrice:
          type: integer
          format: int32
          minimum: 0
          maximum: 999
          exclusiveMinimum: true
          exclusiveMaximum: false
        ...
      required:
        - accessible
        ...
```

#### TypeScript 版：model から生成された Zod スキーマ

`components.schemas` は、TypeSpec の `model` と `enum` から生成されます。
リクエスト用の `RoomInput` は次のとおりです（生成コードから抜粋）。

<!-- prettier-ignore -->
```ts
export const RoomInputSchema = z
  .object({
    roomName: z
      .string()
      .min(1)
      .max(10)
      .openapi({ description: '部屋の名前。部屋番号であっても数値ではなく文字列で送る' }),
    type: RoomTypeSchema.openapi({ description: '部屋のタイプ' }),
    accessible: z.boolean().openapi({ description: 'バリアフリーに対応しているか' }),
    description: z.string().max(500).openapi({ description: '部屋の説明' }),
    image: z.string().max(200).openapi({ description: '部屋の画像のパス' }),
    roomPrice: z
      .int32()
      .positive()
      .max(999)
      .openapi({ description: '1泊の料金。0 より大きく 999 以下' }),
    features: RoomFeatureListSchema.openapi({ description: 'アメニティ・設備の一覧' }),
  })
  .readonly()
  .openapi({
    required: ['roomName', 'type', 'accessible', 'description', 'image', 'roomPrice', 'features'],
    description: '部屋を作るときに送る内容。roomid はサーバーが採番するので含めない',
    example: {
      roomName: '101',
      type: 'Single',
      accessible: false,
      description: 'This is a description for the room',
      image: '/img/room1.jpg',
      roomPrice: 200,
      features: ['TV', 'Safe'],
    },
  })
  .openapi('RoomInput')
```

`enum RoomType` は次のスキーマになります（生成コードから抜粋）。

<!-- prettier-ignore -->
```ts
export const RoomTypeSchema = z
  .enum(['Single', 'Double', 'Twin', 'Family', 'Suite'])
  .openapi({ description: '部屋のタイプ' })
  .openapi('RoomType')
```

部屋の ID の `scalar RoomId` は、ブランド型のスキーマになります（生成コードから抜粋）。
`Room` の `roomid` は、このスキーマを参照します。

<!-- prettier-ignore -->
```ts
export const RoomIdSchema = z
  .int32()
  .min(1)
  .brand<'RoomId'>()
  .openapi({ description: '部屋の ID。ほかの数値と取り違えないよう、ブランド型にする' })
  .openapi('RoomId')
```

<!-- prettier-ignore -->
```ts
    roomid: RoomIdSchema.openapi({ description: '採番された部屋の ID' }),
```

これを `app.doc()` で出力した `/doc` のうち、`RoomInput` の `roomPrice` は次のとおりです（実際の出力を抜粋）。

```json
{
  "type": "number",
  "minimum": 0,
  "exclusiveMinimum": true,
  "maximum": 999,
  "description": "1泊の料金。0 より大きく 999 以下"
}
```

TypeSpec・生成コード・`/doc` の対応は次のとおりです。

| TypeSpec                 | 生成コード（Zod）                   | `/doc`（OpenAPI 3.0.0）                                     |
| ------------------------ | ----------------------------------- | ----------------------------------------------------------- |
| `int32`                  | `z.int32()`                         | `"type": "number"`（`tsp compile` では `integer`・`int32`） |
| `@minValueExclusive(0)`  | `.positive()`                       | `"minimum": 0` と `"exclusiveMinimum": true`                |
| `@maxValue(999)`         | `.max(999)`                         | `"maximum": 999`                                            |
| `enum RoomType`          | `z.enum([...]).openapi('RoomType')` | `"$ref": "#/components/schemas/RoomType"`                   |
| `?` をつけないプロパティ | `.openapi({ required: [...] })`     | `required` に並ぶ                                           |
| モデルの `@example`      | `.openapi({ example: { ... } })`    | スキーマの `"example"`                                      |
| ドキュメントコメント     | `.openapi({ description })`         | `"description"`                                             |
| `@extension("x-brand")`  | `.brand<'RoomId'>()`                | `"$ref": "#/components/schemas/RoomId"`（`x-brand` はない） |

ポイントは次のとおりです。

- 本のスキーマでは、`features` の `items` に部屋タイプの `pattern` が書かれていた。TypeSpec では `type` は `enum RoomType`、`features` は `enum RoomFeature` の配列と別々に書くので取り違えにくい。
- そのうえ、文字列の配列に `@pattern` を付けるとコンパイルエラーになる（前掲）。
- `enum RoomType` のメンバー名は `single` などの camelCase だが、生成された `z.enum` の値は `'Single'` である。TypeSpec の名前と送る値を分けたので、メンバー名を camelCase にそろえても、本の設計案の値は変わらない。
- リクエスト用の `RoomInput` と、`roomid` を足した `Room`（`...RoomInput` で展開）を分けた。本の YAML はリクエストとレスポンスで同じ `Room` を使うので、「リクエストで `roomid` を送ったらどうなるか」という問いが生まれる。生成された `RoomInputSchema` は知らないキーを捨てるので、`"roomid": 5` を送っても 201 が返り、採番された `roomid` は 1 だった。
- `int32` は、`/doc` では `"type": "number"` になり、`format: int32` も消える。`tsp compile` で TypeSpec から直接出した OpenAPI では `type: integer`・`format: int32` である。実行中のアプリのドキュメントは、TypeSpec より情報が少ない。
- ブランド型は、生成コードの `.brand<'RoomId'>()` と TypeScript の型にだけ現れる。`/doc` の `RoomId` は `{"type":"number","minimum":1,...}` で、`x-brand` は残らない。説明も `Room.roomid` の `採番された部屋の ID` に上書きされている。

#### 本の例：完成した設計ドキュメント

本では、ここまでの `info`・`paths`・`components` を1つの YAML ファイルにまとめます。

#### TypeScript 版：層ごとのコード

TypeScript 版の設計ドキュメントは `examples/ch04-room/main.tsp` そのものです。
実装は、restful-booker-platform の `src/` と同じ層に分けて書きます。
ルート・アプリの入口・ハンドラの雛形は生成されるので、手で書くのはハンドラの中身と、ユースケース・domain・services です。

domain には、登録した部屋を作る純粋関数 `makeRoom` を置きます（`src/domain/room.ts`）。
入力の `MakeRoomInput` は、ほかのスキーマを使わず、zod でその場に書きます。
部屋の ID は `z.int32().min(1).brand<'RoomId'>()` で、brand の名前は `main.tsp` の `x-brand` と同じ `RoomId` にします。
そのため、生成されたルートで検証済みの値を、そのまま渡せます。
domain は `zod` だけに依存し、Hono や生成コードには依存しません。

<!-- prettier-ignore -->
```ts
import * as z from 'zod'

export const MakeRoomInput = z
  .object({
    roomid: z
      .int32()
      .min(1)
      .brand<'RoomId'>()
      .meta({ description: '採番された部屋の ID', example: 1 }),
    room: z
      .object({
        roomName: z.string().min(1).max(10).meta({ description: '部屋の名前', example: '101' }),
        type: z
          .enum(['Single', 'Double', 'Twin', 'Family', 'Suite'])
          .meta({ description: '部屋のタイプ', example: 'Single' }),
        accessible: z
          .boolean()
          .meta({ description: 'バリアフリーに対応しているか', example: false }),
        description: z
          .string()
          .max(500)
          .meta({ description: '部屋の説明', example: 'This is a description for the room' }),
        image: z
          .string()
          .max(200)
          .meta({ description: '部屋の画像のパス', example: '/img/room1.jpg' }),
        roomPrice: z.int32().positive().max(999).meta({ description: '1泊の料金', example: 200 }),
        features: z
          .array(z.enum(['WiFi', 'TV', 'Safe', 'Radio', 'Refreshments', 'Views']))
          .readonly()
          .meta({ description: 'アメニティ・設備の一覧', example: ['TV', 'Safe'] }),
      })
      .readonly()
      .meta({
        description: '送られた部屋の内容',
        example: {
          roomName: '101',
          type: 'Single',
          accessible: false,
          description: 'This is a description for the room',
          image: '/img/room1.jpg',
          roomPrice: 200,
          features: ['TV', 'Safe'],
        },
      }),
  })
  .readonly()
  .meta({
    description: '登録した部屋を作る入力',
    example: {
      roomid: 1,
      room: {
        roomName: '101',
        type: 'Single',
        accessible: false,
        description: 'This is a description for the room',
        image: '/img/room1.jpg',
        roomPrice: 200,
        features: ['TV', 'Safe'],
      },
    },
  })

/**
 * 採番された部屋の ID と送られた内容から、登録した部屋を作る。
 *
 * @param input.roomid - 採番された部屋の ID
 * @param input.room - 送られた部屋の内容
 * @returns 部屋の ID を先頭に足した部屋
 * @example
 * makeRoom({ roomid: 1, room: { roomName: '101', type: 'Single', ... } })
 * // { roomid: 1, roomName: '101', type: 'Single', ... }
 */
export function makeRoom(input: z.infer<typeof MakeRoomInput>) {
  return { roomid: input.roomid, ...input.room } as const
}
```

部屋の保存先は、services の `addRoom` です（`src/services/stores.ts`）。
保存先はモジュールに1つだけ置き、採番した ID には `parse` でブランドを付けます。

<!-- prettier-ignore -->
```ts
import * as z from 'zod'

export const AddRoomInput = z
  .object({
    room: z
      .object({
        roomName: z.string().min(1).max(10).meta({ description: '部屋の名前', example: '101' }),
        type: z
          .enum(['Single', 'Double', 'Twin', 'Family', 'Suite'])
          .meta({ description: '部屋のタイプ', example: 'Single' }),
        accessible: z
          .boolean()
          .meta({ description: 'バリアフリーに対応しているか', example: false }),
        description: z
          .string()
          .max(500)
          .meta({ description: '部屋の説明', example: 'This is a description for the room' }),
        image: z
          .string()
          .max(200)
          .meta({ description: '部屋の画像のパス', example: '/img/room1.jpg' }),
        roomPrice: z.int32().positive().max(999).meta({ description: '1泊の料金', example: 200 }),
        features: z
          .array(z.enum(['WiFi', 'TV', 'Safe', 'Radio', 'Refreshments', 'Views']))
          .readonly()
          .meta({ description: 'アメニティ・設備の一覧', example: ['TV', 'Safe'] }),
      })
      .readonly()
      .meta({
        description: '保存する部屋',
        example: {
          roomName: '101',
          type: 'Single',
          accessible: false,
          description: 'This is a description for the room',
          image: '/img/room1.jpg',
          roomPrice: 200,
          features: ['TV', 'Safe'],
        },
      }),
  })
  .readonly()
  .meta({
    description: '部屋を保存する入力',
    example: {
      room: {
        roomName: '101',
        type: 'Single',
        accessible: false,
        description: 'This is a description for the room',
        image: '/img/room1.jpg',
        roomPrice: 200,
        features: ['TV', 'Safe'],
      },
    },
  })

type StoredRoom = z.infer<typeof AddRoomInput>['room']

const rooms = new Map<number, StoredRoom>()

/**
 * 部屋を保存し、採番した部屋の ID を返す。
 *
 * ```mermaid
 * flowchart LR
 *   A[部屋] --> B[件数 + 1 で採番] --> C[rooms に保存] --> D[部屋の ID]
 * ```
 *
 * @param input.room - 保存する部屋
 * @returns 採番した部屋の ID（ブランド型）
 */
export function addRoom(input: z.infer<typeof AddRoomInput>) {
  const id = z
    .int32()
    .min(1)
    .brand<'RoomId'>()
    .parse(rooms.size + 1)
  rooms.set(id, input.room)
  return id
}
```

ユースケースは、auth API でトークンを確かめてから部屋を保存します（`src/usecases/room.ts`）。
入力は `CreateRoomInput` として zod で書きます。
Cookie の値はただの文字列なので、`z.string().brand<'AuthToken'>().safeParse` で読めるかを確かめてから使います。
auth API の応答をどう判断するか（200 なら有効）は、domain の `isTokenAccepted` が決めます。

<!-- prettier-ignore -->
```ts
import { errAsync, okAsync } from 'neverthrow'
import * as z from 'zod'

import * as RoomDomain from '#/domain'
import { tokenRejected } from '#/errors'
import * as RoomService from '#/services'

export const CreateRoomInput = z
  .object({
    room: z
      .object({
        roomName: z.string().min(1).max(10).meta({ description: '部屋の名前', example: '101' }),
        type: z
          .enum(['Single', 'Double', 'Twin', 'Family', 'Suite'])
          .meta({ description: '部屋のタイプ', example: 'Single' }),
        accessible: z
          .boolean()
          .meta({ description: 'バリアフリーに対応しているか', example: false }),
        description: z
          .string()
          .max(500)
          .meta({ description: '部屋の説明', example: 'This is a description for the room' }),
        image: z
          .string()
          .max(200)
          .meta({ description: '部屋の画像のパス', example: '/img/room1.jpg' }),
        roomPrice: z.int32().positive().max(999).meta({ description: '1泊の料金', example: 200 }),
        features: z
          .array(z.enum(['WiFi', 'TV', 'Safe', 'Radio', 'Refreshments', 'Views']))
          .readonly()
          .meta({ description: 'アメニティ・設備の一覧', example: ['TV', 'Safe'] }),
      })
      .readonly()
      .meta({
        description: '作る部屋',
        example: {
          roomName: '101',
          type: 'Single',
          accessible: false,
          description: 'This is a description for the room',
          image: '/img/room1.jpg',
          roomPrice: 200,
          features: ['TV', 'Safe'],
        },
      }),
    token: z.string().exactOptional().meta({
      description: 'Cookie で送られたトークン。まだ確かめていない文字列',
      example: 'abc123',
    }),
  })
  .readonly()
  .meta({
    description: '部屋を作る入力',
    example: {
      room: {
        roomName: '101',
        type: 'Single',
        accessible: false,
        description: 'This is a description for the room',
        image: '/img/room1.jpg',
        roomPrice: 200,
        features: ['TV', 'Safe'],
      },
      token: 'abc123',
    },
  })

/**
 * 部屋を作る。先に auth API でトークンを確かめてから保存する。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant S as RoomService
 *   participant D as RoomDomain
 *   Note over U: Cookie の値が AuthToken として読めなければ TokenRejected
 *   U->>S: requestTokenValidation（auth API に問い合わせる）
 *   alt auth API につながらない
 *     S-->>U: AuthUnavailable
 *   else 応答した
 *     S-->>U: ステータスコード
 *     U->>D: isTokenAccepted
 *     Note over U: 有効でなければ TokenRejected
 *     U->>S: addRoom
 *     S-->>U: 部屋の ID
 *     U->>D: makeRoom
 *     D-->>U: 部屋
 *   end
 * ```
 *
 * @param input.room - 作る部屋
 * @param input.token - Cookie で送られたトークン
 * @returns 登録した部屋。TokenRejected / AuthUnavailable で失敗する
 */
export function createRoom(input: z.infer<typeof CreateRoomInput>) {
  const token = z.string().brand<'AuthToken'>().safeParse(input.token)
  if (!token.success) return errAsync(tokenRejected())
  return RoomService.requestTokenValidation({ token: token.data }).andThen((status) => {
    if (!RoomDomain.isTokenAccepted({ status })) return errAsync(tokenRejected())
    const roomid = RoomService.addRoom({ room: input.room })
    return okAsync(RoomDomain.makeRoom({ roomid, room: input.room }))
  })
}
```

ハンドラは、雛形の中身として書きます（`src/handlers/room.ts`）。
検証済みの入力を `const data = c.req.valid('json')` で受け取り、ユースケースを1つ呼び、結果を HTTP の応答に変えます。
正常系の応答は、生成された `RoomSchema` の `parse` を通してから返します。異常系の応答は検証せず、`{ errors: [...] }` をそのまま返します。

<!-- prettier-ignore -->
```ts
import type { RouteHandler } from '@hono/zod-openapi'
import { getCookie } from 'hono/cookie'
import { postRoomRoute, RoomSchema } from '#/routes'
import * as RoomUseCase from '#/usecases'

/**
 * `POST /room` ハンドラ。auth API でトークンを確かめてから部屋を作る。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as Client
 *   participant H as Handler
 *   participant U as UseCase
 *   C->>H: POST /room（Cookie: token）
 *   H->>U: createRoom
 *   alt 作れた
 *     U-->>H: 部屋
 *     H-->>C: 201 Room
 *   else トークンがない・無効
 *     U-->>H: TokenRejected
 *     H-->>C: 403 ErrorBody
 *   else auth API につながらない
 *     U-->>H: AuthUnavailable
 *     H-->>C: 503 ErrorBody
 *   end
 * ```
 */
export const postRoomRouteHandler: RouteHandler<typeof postRoomRoute> = async (c) => {
  const data = c.req.valid('json')
  const token = getCookie(c, 'token')
  return RoomUseCase.createRoom({
    room: data,
    ...(token === undefined ? {} : { token }),
  }).match(
    (room) => c.json(RoomSchema.parse(room), 201),
    (error) => {
      switch (error.type) {
        case 'TokenRejected':
          return c.json({ errors: ['token is missing or invalid'] }, 403)
        case 'AuthUnavailable':
          return c.json({ errors: ['auth API is unavailable'] }, 503)
      }
    },
  )
}
```

アプリの入口は、雛形に、オプション（`strict: false` と `defaultHook`）とドキュメントの公開を書き足します（`src/index.ts`）。
`defaultHook` も、restful-booker-platform と同じく入口にインラインで書きます。

<!-- prettier-ignore -->
```ts
import { OpenAPIHono } from '@hono/zod-openapi'
import { ApiKeyAuthSecurityScheme, postRoomRoute } from '#/routes'
import { postRoomRouteHandler } from '#/handlers'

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

export const api = app.openapi(postRoomRoute, postRoomRouteHandler)

app.openAPIRegistry.registerComponent('securitySchemes', 'ApiKeyAuth', ApiKeyAuthSecurityScheme)

app.doc('/doc', {
  openapi: '3.0.0',
  info: {
    description: 'An example API design',
    version: '1.0.0',
    title: 'SandBox Room service',
    contact: { name: 'Mark Winteringham' },
  },
  servers: [{ url: 'https://example.com/' }],
})

export default app
```

ポイントは次のとおりです。

- `c.req.valid('json')` の型は生成された `RoomInputSchema` から推論される。ユースケースの `CreateRoomInput` の `room` と形が同じなので、`data` をそのまま渡せる。
- `makeRoom` は採番済みの ID を受け取り、部屋を作るだけの純粋関数である。ID の採番は状態を書き換えるので、services の `addRoom` が受け持つ。
- `roomid` はブランド型なので、`makeRoom({ roomid: 1, room })` のようにただの数値を渡すと型エラーになる。採番する `addRoom` が、`z.int32().min(1).brand<'RoomId'>().parse(...)` でブランドを付ける（型アサーションは使わない）。
- ハンドラが返す部屋は、`RoomSchema.parse` で生成されたスキーマに照らして検証され、ルートの 201 の型とも型チェックされる。TypeSpec を変えて生成し直すと、手で書いた型とのずれが型エラーとして見つかる。
- これらのファイルは、このリポジトリと同じ型チェック（`tsc --noEmit`）と lint（`pnpm lint` と同じルール）、前掲のテスト（12件）を通している。
- `GET /doc` で、本の YAML と同じ構造の JSON が返る。`info` と `servers` は、`app.doc()` に書き写した値のまま出る。ただし前述のとおり、`int32` は `number` になる。

#### 本の例：「やってみよう」の /booking の設計ドキュメント

本では、`POST /booking/` のリクエストとレスポンスから、自分で API 設計ドキュメントを作る課題が出ます。

#### TypeScript 版：既存の main.tsp

この課題の答えにあたる TypeSpec は、すでにリポジトリにあります。

| 設計ドキュメントの要素         | ファイル                                                                  |
| ------------------------------ | ------------------------------------------------------------------------- |
| `Booking`・`BookingDates` など | `main.tsp` の `model Booking`・`model BookingDates`                       |
| `paths` の `/booking`          | `main.tsp` の `namespace Bookings` の `createBooking`                     |
| 生成されたルート               | `src/routes/index.ts` の `postBookingRoute`（スキーマはルートの中にある） |
| ハンドラ                       | `src/handlers/booking.ts` の `postBookingRouteHandler`                    |
| 予約の判断                     | `src/domain/booking.ts` の `isValidStay`                                  |
| ドキュメントの公開             | `src/index.ts` の `app.doc('/doc', ...)`                                  |

ポイントは次のとおりです。

- 本のレスポンス例は `200 OK` だが、TypeSpec の `createBooking` は `201` を返す。作成のレスポンスとしてどちらがふさわしいかは、設計テストで問うべき点である。
- 「チェックアウトがチェックインより前ならどうなるか」という問いの答えは、TypeSpec では型や制約で表せない。`BookingDates` のドキュメントコメントに書き、検証は domain の純粋関数 `isValidStay`（`src/domain/booking.ts`）で行っている。
- しかも第2章の TypeScript 版で見たとおり、このコメントは `/doc` では別の説明に上書きされて消える。型で表せない答えは、ドキュメントにも残りにくい。
- 第9章で追加される `email`・`phone` は `?` で省略可能になっている。必須にするかどうかは、message API との関係から問いを立てる。

### 4.2.2 ドキュメンテーションからその先へ

#### 本の例

本では、OpenAPI の設計ドキュメントから Swagger Codegen でコードを生成し、Swagger UI で対話的なドキュメントを作ります。

#### TypeScript 版：hono-takibi による生成と Swagger UI

TypeScript 版の進め方は、本の Swagger Codegen と同じく、設計ドキュメント（TypeSpec）からコードを生成する方式です。
対話的なドキュメントは、`@hono/swagger-ui` を追加して用意します（このリポジトリには入っていないので、`pnpm add @hono/swagger-ui` が必要です）。

```ts
import { swaggerUI } from "@hono/swagger-ui";

app.get("/swagger-ui", swaggerUI({ url: "/doc" }));
```

ポイントは次のとおりです。

- 本は、生成されたコードを信頼するリスクを指摘する。この章で実際に見つかったものは次のとおりである。
  - `@useAuth` から生成されるのは `security` だけで、Cookie の検証はされない。
  - `int32` が `/doc` では `number` になる。
  - `x-brand` のブランド型は生成コードと TypeScript の型にだけ現れ、`/doc` には残らない。
  - 登録済みのスキーマに説明を足すと、`components` 側の説明が上書きされる（第2章 TypeScript 版）。
  - `@info`・`@server` が生成コードに含まれず、`app.doc()` に書き写す必要がある。
  - 型は export されないので、domain・usecases・services の入力（`***Input`）は zod で書き、brand の名前を `x-brand` にそろえる。生成されたルートとのずれは、ハンドラの型チェックと `XxxSchema.parse` で見つける。
- リスクへの対策は次の3つである。
  - TypeSpec を `tsp compile` が通る形で丁寧に書く。
  - ハンドラを生成物に対して型チェックする。
  - `app.request()` のテストで振る舞いを確かめる。
- 生成物は手で編集せず、TypeSpec を直して生成し直す。
- 設計の議論の段階では、ハンドラを書かずに TypeSpec だけを書けばよい。`tsp compile` の出力や Swagger UI を見せれば、本の SwaggerHub と同じ使い方ができる。

## まとめ

- ルートとアプリの雛形は、TypeSpec を書き、hono-takibi で生成したものである。手で書くのはハンドラの中身と、ユースケース・domain・services、それにテストである。
- 本の `500 Server Error` の例は、TypeSpec で型を1つに決めると、生成された Zod スキーマと `defaultHook` により理由つきの 400 になる。
- 設計案をそのまま TypeSpec に書き起こすと、`features` の `pattern` の取り違えはコンパイラが見つける。
- 説明・分類・エラー・認証・例の欠落は、書き起こした TypeSpec から生成したルートに空白として現れる。どの op にもそれらを書き、エラーの本文をすべて `ErrorBody` にそろえると、エラー本文の不統一にも気づける。
- `accessible` や `roomName` の型の食い違い、`roomPrice` の範囲は、書き起こしただけでは見つからない。TypeSpec を書く手が止まる場所として、人が問いを立てる。
- データ型分析の答えは `@minValueExclusive(0)`・`@maxValue(999)` に書く。生成された `.positive().max(999)` は、`test.each` と `app.request()` で確かめる。
- 図4-3 から生まれた 503 は、TypeSpec に書くと生成ルートの型がハンドラに許す。TypeSpec にないステータスコードを返すと型エラーになる。
- hono-takibi はデザインファーストの Codegen である。生成コードには、認証を検証しない、`int32` がドキュメントで `number` になるといった限界があるので、型チェックとテストで補う。
