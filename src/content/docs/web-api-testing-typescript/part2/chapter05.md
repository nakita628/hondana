---
title: "第5章 API の探索テスト（TypeScript 版）"
---

[第5章の要約](https://github.com/takibilab/tsundoku/blob/main/web-api-testing/part2/chapter05.md)に出てくる例を、TypeScript 版の restful-booker-platform で試します。
本では Postman・Excel・Wireshark・WireMock を使って `POST /booking/` を探索します。
TypeScript 版では、探索のための小さなスクリプトを書き、`app.request()` や手作りのモックで同じことを行います。

TypeScript 版の API のルート（`src/routes/index.ts`）とアプリの雛形は、`main.tsp` から hono-takibi で生成したものです。
ハンドラの中身と、それが呼ぶユースケース・domain・services は手で書いています（[第2章 TypeScript 版](../../part1/chapter02/)の「コードの構成」）。
探索スクリプトは、アプリ（`src/index.ts`）に `app.request(path, init)` で直接リクエストを送ります。
スクリプトは `explore/` に置き、`node explore/<名前>.ts` で実行する想定です。アプリは `#/index.ts` で読み込みます。
ペイロードの値が要るときは、生成されたスキーマ（`src/routes/index.ts` の `BookingSchema`）の `parse` で作ります。
booking API が通知を送る先は、`src/services/clients.ts` の `http://localhost:3006/message/` に決まっています。
message API の応答を変えたいときは、3006 番でモックを起動するか、MSW でリクエストを横取りします。

探索テストの中心は人の判断なので、チャーター・記録作成・報告会といった節にはコードの例がありません。
この文書では、本の中でリクエストを送ったりツールを使ったりしている例だけを取り上げます。
示す実行結果は、このリポジトリのコードで実際に得たものです。

この文書で扱う例は次のとおりです。

| 本の例                                                    | TypeScript 版                                                           |
| --------------------------------------------------------- | ----------------------------------------------------------------------- |
| 「有効な」電話番号のテストサイクル                        | 英米の電話番号を `app.request(path, init)` で送る                       |
| マインドマップのテストノート（図5-4）                     | TypeSpec の `model Booking` からペイロードのフィールドを読み取る        |
| チェックイン日・チェックアウト日のテストアイデア（図5-5） | アイデアと値の表をループで送るスクリプト                                |
| プロダクトオラクル（400 のエラーメッセージの不統一）      | 壊れた JSON だけ `text/plain` になる不統一と、`app.onError` での修正    |
| 規則/標準オラクル（同じ日付で 409）                       | TypeSpec で表せない制約を domain の `isValidStay` で判断して 400 にする |
| 精通者オラクル（message API 停止時に 500 なのに保存）     | ユースケースが通知の失敗を握りつぶし、201 で保存される                  |
| Test Heuristic Cheat Sheet のアイデア                     | 空白だけの名前・アクセント記号・絵文字・2月30日を送る                   |
| BINMEN の Method                                          | `/booking/` にいろいろなメソッドを送ると 404 になる                     |
| Excel と Postman の Collection Runner                     | CSV を読み、1行ずつ値を注入して送るスクリプト                           |
| Wireshark で booking と message のやり取りを見つける      | `hono/logger` を挟む（第2章 TypeScript 版）                             |
| WireMock で message API をまねる                          | 手作りのモック（`test/mocks/message-mock.ts`）と `stub()`・`received`   |
| チャーターから逸脱した `roomid` クエリ文字列（500）       | 生成されたクエリのスキーマ（`RoomIdSchema`）により 400 になる           |

## main.tsp のモデル名

探索で読むモデル名と、生成されるスキーマの名前（`BookingConfirmationSchema` など）は、`main.tsp` の名付け方で決まります。
書き方の全体は[第2章 TypeScript 版](../../part1/chapter02/)にあります。
予約の作成結果と、予約済みの宿泊日の一覧は、次のように書いています（`main.tsp` から抜粋）。

```tsp
/** 採番された予約 ID と、作成した予約の内容 */
@example(#{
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
})
model BookingConfirmation {
  /** 採番された予約 ID */
  bookingid: BookingId;

  /** 作成した予約の内容 */
  booking: Booking;
}

/** 予約済みの宿泊日の一覧 */
model BookingSummaryItemList is Array<BookingSummaryItem>;
```

生成された一覧のスキーマは次のとおりです（`src/routes/index.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
export const BookingSummaryItemListSchema = z
  .array(BookingSummaryItemSchema)
  .readonly()
  .openapi({ description: '予約済みの宿泊日の一覧' })
  .openapi('BookingSummaryItemList')
```

ポイントは次のとおりです。

- `*Response` は `@statusCode` と `@body` を持つ封筒（`BadRequestResponse` など）だけに使い、中身のモデルは中身で名付ける。そのため、予約の作成結果は `BookingResponse` ではなく `BookingConfirmation` になっている。
- 配列は `*List` という名前のモデルにする。
  - 生成コードには `BookingSummaryItemListSchema` というスキーマができる。
  - OpenAPI ドキュメントには `BookingSummaryItemList` として載る。
  - そのため、どの配列のスキーマかが名前から読める。
- 名前がそろっていると、探索中に OpenAPI ドキュメントや生成コードで見つけたスキーマから、TypeSpec の該当箇所をすぐに引ける。
- 予約 ID は `scalar BookingId`（`@extension("x-brand", "BookingId")`）である。生成コードでは `.brand<'BookingId'>()` のブランド型になる。スカラーの名前を PascalCase にしているのは、OpenAPI ドキュメントの `$ref` を参照先のスキーマ名と一致させるためである（[第2章 TypeScript 版](../../part1/chapter02/)）。

## 5.1 探索テストが持つ意味

### 5.1.1 探索テストにおけるテストサイクル

#### 本の例：「有効な」電話番号を受け付けるフォームフィールド

本では、設計・実施・分析・学習のループを、電話番号の例で説明します。
イギリスの電話番号は有効と見なされ、アメリカの電話番号は有効と見なされませんでした。

#### TypeScript 版：app.request() で英米の番号を送る

サーバーを起動せずに、`app.request()` で booking API に直接リクエストを送ります（`explore/phone.ts`）。
イギリスとアメリカの有効な電話番号を、1つずつ送るように設計します。

```ts
import app from "#/index.ts";

const book = (phone: string) =>
  app.request("/booking/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      roomid: 1,
      firstname: "Mark",
      lastname: "Winteringham",
      depositpaid: true,
      bookingdates: { checkin: "2022-12-01", checkout: "2022-12-04" },
      email: "test@example.com",
      phone,
    }),
  });

for (const phone of ["01234567890", "2025550123", "+1 202-555-0123"]) {
  const response = await book(phone);
  console.info(phone, response.status, await response.text());
}
```

結果は次のとおりです（成功時の本文と、message API に通知できなかったときの警告は省略）。

```text
01234567890 201 ...
2025550123 400 {"errors":["phone: Too small: expected string to have >=11 characters"]}
+1 202-555-0123 201 ...
```

ポイントは次のとおりです。

- 分析：イギリスの11桁の番号は 201 になり、アメリカの10桁の番号は 400 になった。本と同じ結果である。
- 学習：エラーメッセージから、検証しているのは形式ではなく長さ（11文字以上）だとわかる。TypeSpec の `@minLength(11) @maxLength(21) phone?: string` と、生成された `z.string().min(11).max(21)` に一致する。
- 次の設計：長さだけを見ているなら、`+1 202-555-0123` のように記号を含む15文字も通るのではないかという問いが生まれる。実際に送ると 201 になった。
- 電話番号の形式（E.164 など）を求める制約は TypeSpec に書かれていない。TypeSpec を丁寧に書いても、探索で見つかる問いは残る。

## 5.3 探索テスト：ケーススタディ

### 5.3.1 セッションの開始

#### 本の例：テストノートとチェックイン日・チェックアウト日のアイデア

本では、マインドマップのテストノートに `POST /booking` のペイロード（`bookingdates`・`firstname`・`roomid`・`email`・`phone` など）を書き込みます。
続いて `checkin`・`checkout` について、次のテストのアイデアを書き加えます。

| 問い                                         | テスト                                                     |
| -------------------------------------------- | ---------------------------------------------------------- |
| うるう年の日付ならどうなるか                 | 2020 年 2 月 29 日を設定する                               |
| 日付のフォーマットが異なっていたらどうなるか | 日付のフォーマットを `01/01/2000` や `2000-30-12` に変える |
| 間違った日付データを追加したらどうなるか     | 日付を null・整数・文字列に変える                          |

#### TypeScript 版：ペイロードのフィールドを TypeSpec から読む

テストノートに書くフィールドの一覧と制約は、`main.tsp` の `model BookingDates` と `model Booking` から読み取れます（抜粋）。

```tsp
/** 宿泊日。チェックアウトはチェックインより後でなければならない */
@example(#{
  checkin: plainDate.fromISO("2021-01-01"),
  checkout: plainDate.fromISO("2021-01-03"),
})
model BookingDates {
  /** チェックイン日 */
  checkin: plainDate;

  /** チェックアウト日 */
  checkout: plainDate;
}
```

生成された `BookingDatesSchema` は次のとおりです（`src/routes/index.ts` から抜粋）。
このスキーマは export され、`postBookingRoute` などのルートの中でも使われます。

<!-- prettier-ignore -->
```ts
export const BookingDatesSchema = z
  .object({
    checkin: z.iso.date().openapi({ description: 'チェックイン日' }),
    checkout: z.iso.date().openapi({ description: 'チェックアウト日' }),
  })
  .readonly()
  .openapi({
    required: ['checkin', 'checkout'],
    description: '宿泊日。チェックアウトはチェックインより後でなければならない',
    example: { checkin: '2021-01-01', checkout: '2021-01-03' },
  })
  .openapi('BookingDates')
```

ポイントは次のとおりです。

- `plainDate` は `z.iso.date()` になる。日付のフォーマットに関するアイデアは、この検証に当たるはずだと予想できる。
- 「チェックアウトはチェックインより後」は、ドキュメントコメントと `description` にしか書かれていない。スキーマでは検証されないので、どこで検証しているかは探索の対象になる（domain の `isValidStay` が判断している）。
- `main.tsp` では、どのモデルとプロパティにもドキュメントコメントを書いている。各フィールドの意味は、テストノートにそのまま書き写せる。
- 宿泊日の例（`2021-01-01` と `2021-01-03`）は、モデル全体の `@example` に書いてある。テストノートの最初の値として使える。

#### TypeScript 版：アイデアを表にしてまとめて送る

テストのアイデアと値を表（オブジェクト）にして、まとめて送るスクリプト（`explore/ideas.ts`）を書きます。
チャーターを定数にして最初に表示しておくと、何のための探索かを見失いません。
正しいペイロードの `base` は、生成されたスキーマ `BookingSchema`（`src/routes/index.ts`）の `parse` で作ります。

```ts
import app from "#/index.ts";
import { BookingSchema } from "#/routes";

const charter =
  "部屋の予約を探索する。異なるデータセットを使って、予約が失敗したりエラー状態になったりする原因となるイシューを発見するために。";
console.info(charter);

const base = BookingSchema.parse({
  roomid: 1,
  firstname: "Mark",
  lastname: "Winteringham",
  depositpaid: true,
  bookingdates: { checkin: "2022-12-01", checkout: "2022-12-04" },
});

const ideas: Record<string, unknown> = {
  うるう年: "2020-02-29",
  "別フォーマット（01/01/2000）": "01/01/2000",
  "別フォーマット（2000-30-12）": "2000-30-12",
  "存在しない日付（2月30日）": "2021-02-30",
  null: null,
  整数: 20200101,
  文字列: "tomorrow",
  削除済み: undefined,
};

for (const [idea, checkin] of Object.entries(ideas)) {
  const response = await app.request("/booking/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...base, bookingdates: { ...base.bookingdates, checkin } }),
  });
  console.info(idea, response.status, await response.text());
}
```

`base` を `{ roomid: 1, ... } satisfies z.infer<typeof BookingSchema>` と書くと、次の型エラーになります。
`roomid` は `RoomId` のブランド型なので、ただの数値は代入できません。
`BookingSchema.parse` は、検証に通った値をブランドつきで返すので、型アサーションは要りません。

```text
error TS2322: Type 'number' is not assignable to type 'number & $brand<"RoomId">'.
  Type 'number' is not assignable to type '$brand<"RoomId">'.
```

結果は次のとおりです。

| アイデア                       | ステータス | `errors`                                                                   |
| ------------------------------ | ---------- | -------------------------------------------------------------------------- |
| うるう年                       | 201        | なし                                                                       |
| 別フォーマット（`01/01/2000`） | 400        | `bookingdates.checkin: Invalid ISO date`                                   |
| 別フォーマット（`2000-30-12`） | 400        | `bookingdates.checkin: Invalid ISO date`                                   |
| 存在しない日付（2月30日）      | 400        | `bookingdates.checkin: Invalid ISO date`                                   |
| null                           | 400        | `bookingdates.checkin: Invalid input: expected string, received null`      |
| 整数                           | 400        | `bookingdates.checkin: Invalid input: expected string, received number`    |
| 文字列（`tomorrow`）           | 400        | `bookingdates.checkin: Invalid ISO date`                                   |
| 削除済み                       | 400        | `bookingdates.checkin: Invalid input: expected string, received undefined` |

ポイントは次のとおりです。

- 結果の表は、そのままテストノートに貼れる。マインドマップのノードに結果を書き込む作業の代わりになる。
- `tomorrow` を送ると、エラーは `checkin` の1つだけである。生成されたスキーマの検証に失敗した時点で 400 が返り、日付の前後を比べる `isValidStay` まで進まないからである。
- うるう年の 2020-02-29 は受け付けられたが、チェックインが2年以上前になっている。過去の日付で予約できてよいのかは、TypeSpec にも書かれておらず、まだ誰も問うていない点である。
- 値の表を書き換えるだけで次のアイデアを試せるので、設計から実施までのループが短くなる。

### 5.3.2 異常の判断方法

#### 本の例：3つのオラクル

| オラクル           | 本のセッションでの例                                                                   |
| ------------------ | -------------------------------------------------------------------------------------- |
| プロダクトオラクル | 理由つきの 400 と、メッセージのない 400 が混在していた                                 |
| 規則/標準オラクル  | チェックイン日とチェックアウト日を同じにすると 409 が返った。RFC7231 なら 400 にすべき |
| 精通者オラクル     | message API が動作していないときに予約すると 500 が返るが、予約は保存されていた        |

#### TypeScript 版：プロダクトオラクル

TypeSpec では、すべてのエラーの本文を `ErrorBody`（`{ "errors": [...] }`）にそろえてあります。
どの op も、エラー応答には `BadRequestResponse` などの封筒を宣言し、その本文はすべて `ErrorBody` です。
生成されたスキーマの検証エラーは、`src/index.ts` の `defaultHook` がこの形にします。
しかし「400 には必ず JSON のエラーメッセージがつく」というオラクルで探索すると、例外が見つかります（`explore/broken-json.ts`）。

```ts
import app from "#/index.ts";

const response = await app.request("/booking/", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: '{"firstname":',
});
console.info(response.status, response.headers.get("content-type"), await response.text());
```

```text
400 text/plain;charset=UTF-8 Malformed JSON in request body
```

壊れた JSON は、Zod の検証より前に Hono のバリデーターが `HTTPException` を投げるので、`defaultHook` を通りません。
`Content-Type` を付けずに送った場合も、同じく `text/plain` の 415（`Unsupported Media Type`）になります。
415 は TypeSpec の `createBooking` に宣言されていないステータスコードでもあります。
修正するなら、`app.onError` で `HTTPException` も同じ形式にそろえます（`explore/on-error.ts`）。
Zod の検証より前に起きるエラー（壊れた JSON など）も、`{ errors: [...] }` にします。

```ts
import { HTTPException } from "hono/http-exception";

import app from "#/index.ts";

app.onError((error, c) => {
  if (error instanceof HTTPException) {
    return c.json({ errors: [error.message] }, error.status);
  }
  return c.json({ errors: ["Internal Server Error"] }, 500);
});

const broken = await app.request("/booking/", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: '{"firstname":',
});
console.info("壊れた JSON       →", broken.status, await broken.text());
const noType = await app.request("/booking/", { method: "POST", body: "{}" });
console.info("Content-Type なし →", noType.status, await noType.text());
```

`app.onError` は、読み込んだアプリそのものにエラーハンドラーを登録します。
探索スクリプトの中だけで試すなら、これで十分です。
本番に入れるなら、`src/index.ts` の雛形に書き足します。

修正後の結果は次のとおりです。

```text
壊れた JSON       → 400 {"errors":["Malformed JSON in request body"]}
Content-Type なし → 415 {"errors":["Unsupported Media Type"]}
```

#### TypeScript 版：規則/標準オラクル

本の 409 にあたるケースを、TypeScript 版で試します。
「チェックアウトはチェックインより後」は、TypeSpec の型や制約で表せません。
そこで、domain の純粋関数 `isValidStay` が判断しています（`src/domain/booking.ts` から抜粋）。
規則を守っていれば `true` を、反していれば `false` を、ただの値として返します。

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

ユースケース `createBooking` は、`isValidStay` が `false` なら `InvalidStay` という失敗を返します。
失敗の説明 `STAY_RULE_VIOLATION` は、`src/constants/index.ts` に `as const` で置いています。
ハンドラは、その失敗を `switch (error.type)` で 400 に変えます（`src/handlers/booking.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
/**
 * `POST /booking` ハンドラ。予約を作り、予約者に通知する。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as Client
 *   participant H as Handler
 *   participant U as UseCase
 *   C->>H: POST /booking
 *   H->>U: createBooking
 *   alt 成功
 *     U-->>H: 予約 ID と予約
 *     H-->>C: 201 BookingConfirmation
 *   else 宿泊日が正しくない
 *     U-->>H: InvalidStay
 *     H-->>C: 400 ErrorBody
 *   end
 * ```
 */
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

チェックイン日とチェックアウト日を同じにして送ると、次のとおり 400 が返ります。

```text
POST /booking/  {"bookingdates":{"checkin":"2022-12-01","checkout":"2022-12-01"}, ...}
→ 400 {"errors":["bookingdates.checkout: checkout must be after checkin"]}
```

#### TypeScript 版：精通者オラクル

TypeScript 版のユースケース `createBooking` は、宿泊日を確かめて保存したあと、message API に通知します。
次は `src/usecases/booking.ts` からの抜粋です（入力の `CreateBookingInput` は省略）。
通知の失敗は `orElse` で受け止め、警告を出すだけで予約を成立させます。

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

通知そのものは、`src/services/clients.ts` の `sendMessage` が行います（抜粋。入力の `SendMessageInput` は省略）。
接続できないときは、例外ではなく `NotifyFailed` という失敗を返します。
応答したときは、ステータスコードを返すだけです。

<!-- prettier-ignore -->
```ts
/**
 * message API の POST /message/ を呼び、応答のステータスコードを返す（第9章のコントラクトの対象）。
 * 応答をどう判断するか（201 なら届いた）は domain の isMessageAccepted が決める。
 *
 * ```mermaid
 * flowchart LR
 *   A[メッセージ] --> B[POST /message/]
 *   B -->|応答した| S[ステータスコード]
 *   B -->|つながらない| F[NotifyFailed]
 * ```
 *
 * @param input.message - 送るメッセージ
 * @returns 応答のステータスコード。つながらなければ NotifyFailed
 */
export function sendMessage(input: z.infer<typeof SendMessageInput>) {
  return ResultAsync.fromPromise(
    fetch('http://localhost:3006/message/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input.message),
    }),
    notifyFailed,
  ).map((response) => response.status)
}
```

ステータスコードの判断は、domain の `isMessageAccepted` が受け持ちます（`src/domain/message.ts` から抜粋）。
201 以外なら、ユースケースが `NotifyFailed` にします。

<!-- prettier-ignore -->
```ts
/**
 * message API がメッセージを受け取ったかを判断する。
 *
 * @param input.status - message API の POST /message/ の応答のステータスコード
 * @returns 201 なら true（届いた）
 * @example
 * isMessageAccepted({ status: 201 }) // true
 * isMessageAccepted({ status: 400 }) // false
 */
export function isMessageAccepted(input: z.infer<typeof IsMessageAcceptedInput>) {
  return input.status === 201
}
```

そのため message API が止まっていても、booking API は 201 を返して予約を保存します。
本の「500 なのに保存されている」という不整合はありません。
一方で「予約は成立したのに、貸主には通知が届かない」という別のリスクが残ります。
これは 5.3.4 項でモックを使って確かめます。

ポイントは次のとおりです。

- プロダクトオラクルの「400 は必ず同じ形のエラーを返す」は、TypeSpec と `defaultHook` だけでは守れない。生成されたスキーマより前の段階で起きるエラーがあるからである。TypeSpec に書いた契約が守られているかは、リクエストを送って確かめる。
- 規則/標準オラクルで問題になった 409 は、`isValidStay` が `false` のときの失敗をハンドラが 400 にするので起きない。ただし、この検証は domain にしかないので、TypeSpec を変えて生成し直しても自動ではついてこない。
- `isValidStay` は純粋関数なので、サーバーやリクエストなしに、値を渡すだけで確かめられる（`src/domain/booking.test.ts`）。
- 精通者オラクルの例では、TypeScript 版は 201 という一貫した応答を返す。ただし、それで通知が失われてもよいかは、オラクルではなくチームとの議論で判断する。

### 5.3.3 テストのアイデアの生み出し方

#### 本の例：Test Heuristic Cheat Sheet と頭字語

本では、Test Heuristic Cheat Sheet から次のアイデアを生み出します。

- フィールドに空白文字をいくつも入れて、空の姓名をシミュレートする。
- アクセント記号付きの文字や絵文字を試す。
- 2月30日のような間違った日付を試す。

さらに BINMEN の M（Method）から、`/booking/` で使える HTTP メソッドを調べるアイデアが生まれます。

#### TypeScript 版：チートシートのアイデアと Method を試す

5.3.1 項と同じスクリプトで値を書き換えて送ると、次の結果が得られます。

| アイデア           | 送った値                | 結果                                                               |
| ------------------ | ----------------------- | ------------------------------------------------------------------ |
| 空白だけの名前     | `firstname: '     '`    | 201（受け付けられる）                                              |
| アクセント記号付き | `firstname: 'José'`     | 201                                                                |
| 絵文字             | `firstname: '😀😀'`     | 400 `firstname: Too small: expected string to have >=3 characters` |
| 間違った日付       | `checkin: '2021-02-30'` | 400 `bookingdates.checkin: Invalid ISO date`                       |

Method のアイデアは、メソッドを変えながら同じパスに送ります（`explore/methods.ts`）。

```ts
import app from "#/index.ts";

for (const method of ["GET", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]) {
  const response = await app.request("/booking/", { method });
  console.info(method, response.status, response.headers.get("allow"));
}
```

どのメソッドも `404` になり、`Allow` ヘッダーは返りません。

ポイントは次のとおりです。

- 空白だけの名前は、TypeSpec の `@minLength(3)`（生成コードでは `.min(3)`）を満たすので受け付けられる。潜在イシューとして報告すべき発見である。TypeSpec には「空白以外の文字を含む」を書く手段が `@pattern` しかないので、どこで防ぐかも議論になる。
- 絵文字2文字は、長さの制約で 400 になる。どの単位で文字数を数えるかは、チートシートからさらに掘り下げられる問いである。
- 未定義のメソッドに 405 Method Not Allowed ではなく 404 を返すのは、Hono のルーティングの仕様である。TypeSpec には宣言した操作しか書かれないので、宣言していないメソッドへの応答は探索でしかわからない。
- POISED の Exception の観点では、5.3.2 項で見た壊れた JSON のエラーが当てはまる。

### 5.3.4 ソフトウェアツールの使い方

#### 本の例：Excel と HTTP クライアント

本では、Wikipedia の国際電話番号の情報から Excel でランダムな番号の表（表5-1）を作り、CSV に書き出します。
Postman の Collection Runner で CSV を読み込み、`{{id}}` と `{{example}}` に1行ずつ値を注入して送ります。

```json
{
  "roomid": {{id}},
  "phone": "{{example}}",
  ...
}
```

#### TypeScript 版：CSV を読んで1行ずつ送る

Collection Runner の代わりに、CSV を読んでループで送るスクリプト（`explore/csv-runner.ts`）を書きます。
`phone-numbers.csv` は、Excel で作った表を CSV で書き出したもの（`id,country,code,length,example`）です。
1行ずつ `roomid` と `phone` に値を注入して送ります。

```ts
import { readFile } from "node:fs/promises";

import app from "#/index.ts";

const csv = await readFile(new URL("./phone-numbers.csv", import.meta.url), "utf8");
const rows = csv
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => {
    const [id = "", country = "", , , example = ""] = line.split(",");
    return { id: Number(id), country, example };
  });

for (const { id, country, example } of rows) {
  const response = await app.request("/booking/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bookingdates: { checkin: "2022-12-01", checkout: "2022-12-04" },
      depositpaid: true,
      firstname: "Mark",
      lastname: "Winteringham",
      roomid: id,
      phone: example,
      email: "test@test.com",
    }),
  });
  console.info(country, example, response.status);
}
```

表5-1 の4行にアメリカの番号を1行足して実行すると、次の結果になります。

```text
Afghanistan 93212264949 201
Åland Islands 3583415884081 201
Albania 355224314764 201
Algeria 213941947247 201
United States 2025550123 400
```

ポイントは次のとおりです。

- 本と同じく、すべての国際電話番号が受け付けられるわけではないとわかる。10桁の番号が拒否されている。
- CSV ではなく、スクリプトの中で番号を生成してもよい。Excel の数式で作っていた部分も TypeScript で書ける。
- message API（3006 番）を起動していなければ、通知の失敗が `console.warn` で出る。予約の検証には影響しない。
- 「やってみよう」の `email` のデータ駆動テストも、`phone` を `email` に変えるだけで同じように書ける。

#### 本の例：プロキシとモック（WireMock）

本では、Wireshark で booking API が message API を呼ぶことを見つけます。
そこから「message API が予想外のステータスコードを返したら何が起きるか」というアイデアを思いつきます。
message API を `kill` で止め、WireMock を同じ 3006 番ポートで起動し、`mappings` に次の JSON を置きます。

```bash
java -jar wiremock-jre8-standalone-2.28.0.jar --port 3006
```

```json
{
  "request": {
    "method": "GET",
    "url": "/message"
  },
  "response": {
    "status": 400
  }
}
```

#### TypeScript 版：手作りのモックで message API をまねる

booking API と message API のやり取りは、第2章の TypeScript 版の `hono/logger` で確かめられます。
WireMock の代わりに、message API のモックを `test/mocks/message-mock.ts` に手で書きました。
生成された `postMessageRoute` に、`OpenAPIHono` でハンドラを付けて作ります。
`OpenAPIHono` のオプション（`strict: false` と `defaultHook`）は、`src/index.ts` と同じものをその場に書いています。
booking API が予約のたびに送る通知を受け取って記録し、応答はテストが `stub()` で決めます。

<!-- prettier-ignore -->
```ts
import { OpenAPIHono, type z } from '@hono/zod-openapi'
import { z as zod } from 'zod'
import { postMessageRoute } from '#/routes'

type Message = z.infer<
  (typeof postMessageRoute)['request']['body']['content']['application/json']['schema']
>

export type MessageMockStubs = {
  status: 201 | 400
}

export const createMessageMock = (initial: Partial<MessageMockStubs> = {}) => {
  let stubs: MessageMockStubs = { status: 201, ...initial }
  const received: Message[] = []

  const app = new OpenAPIHono({
    strict: false,
    defaultHook: (result, c) => {
      if (result.success) return undefined
      return c.json(
        { errors: result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) },
        400,
      )
    },
  }).openapi(postMessageRoute, (c) => {
    const message = c.req.valid('json')
    received.push(message)
    return stubs.status === 201
      ? c.json({ messageid: zod.int32().min(1).brand<'MessageId'>().parse(received.length) }, 201)
      : c.json({ errors: ['message rejected by mock'] }, 400)
  })

  return {
    app,
    received,
    stub: (next: Partial<MessageMockStubs>) => {
      stubs = { ...stubs, ...next }
    },
    reset: () => {
      stubs = { status: 201, ...initial }
      received.length = 0
    },
  }
}
```

ポイントは次のとおりです。

- 生成されたルートに付けるので、リクエストの検証は本物の message API と同じになる。不正なリクエストは、`defaultHook` が `ErrorBody` の 400 にする。
- 応答はテストが `stub()` で決める（WireMock の `stubFor`）。受け取ったリクエストは `received` に残るので、後から確かめられる（WireMock の `verify`）。
- `stub()` で選べる `status` は `201 | 400` で、TypeSpec の `createMessage` に宣言したステータスコードだけである。
- 乱数は使わない。`messageid` は、受け取った通知の件数である。
- `messageid` は `MessageId` のブランド型なので、件数（ただの数値）を zod の `parse` に通してから返す。型アサーションは使わない。`parse` を通し忘れると型エラーになる（後述）。
- 応答の形は、型チェックで TypeSpec と結び付いている。後述のとおり、本文の形やステータスコードを間違えると型エラーになる。

#### TypeScript 版：モックを起動してリクエストを送る

WireMock と同じく、モックを別のサーバーとして起動して、`curl` で試します。
実行中に応答を変えられるように、WireMock の管理 API（`/__admin`）にあたるエンドポイントを足して起動します。
そのためのスクリプトが `explore/serve-message-mock.ts` です。
`PUT /__admin/stub` で `stub()` を呼び、`GET /__admin/received` で `received` を返します。

```ts
import { PORTS, start } from "#/platform.ts";
import { createMessageMock, type MessageMockStubs } from "../test/mocks/message-mock.ts";

const messageMock = createMessageMock();

messageMock.app
  .put("/__admin/stub", async (c) => {
    messageMock.stub(await c.req.json<Partial<MessageMockStubs>>());
    return c.body(null, 204);
  })
  .get("/__admin/received", (c) => c.json(messageMock.received));

const { url } = await start(messageMock.app, PORTS.message);
console.info(`message API のモック: ${url}`);
```

起動して、`curl` でリクエストを送った実際の結果は次のとおりです（`Date` などのヘッダーは省略）。
この実行では、ほかの作業とポートが重ならないよう、3006 番の代わりに 4106 番で起動しました。
`{...}` は、booking API が送るのと同じ形の正しいメッセージです。

```text
$ node explore/serve-message-mock.ts
message API のモック: http://localhost:4106

$ curl -i -X POST http://localhost:4106/message/ -H 'Content-Type: application/json' -d '{...}'
HTTP/1.1 201 Created
Content-Type: application/json

{"messageid":1}

$ curl -i -X POST http://localhost:4106/message/ -H 'Content-Type: application/json' -H 'Prefer: code=400' -d '{...}'
HTTP/1.1 201 Created
Content-Type: application/json

{"messageid":2}

$ curl -i -X PUT http://localhost:4106/__admin/stub -H 'Content-Type: application/json' -d '{"status":400}'
HTTP/1.1 204 No Content

$ curl -i -X POST http://localhost:4106/message/ -H 'Content-Type: application/json' -d '{...}'
HTTP/1.1 400 Bad Request
Content-Type: application/json

{"errors":["message rejected by mock"]}

$ curl -i -X POST http://localhost:4106/message/ -H 'Content-Type: application/json' -d '{"name":"Mark","email":"not-an-email","phone":"0","subject":"s","description":"d"}'
HTTP/1.1 400 Bad Request
Content-Type: application/json

{"errors":["email: Invalid email address"]}

$ curl -i http://localhost:4106/message
HTTP/1.1 404 Not Found
Content-Type: text/plain; charset=UTF-8

404 Not Found

$ curl -s http://localhost:4106/__admin/received
[{"name":"Mark Winteringham",...},{"name":"Mark Winteringham",...},{"name":"Mark Winteringham",...}]
```

ポイントは次のとおりです。

- `Prefer: code=400` を付けても 201 が返る。応答を決めるのは `stub()` だけで、リクエストのヘッダーでは変わらない。
- `/__admin/stub` で `{"status":400}` にすると、次のリクエストから `ErrorBody` の形の 400 が返る。WireMock のマッピングを書き換えるのと同じ使い方である。
- メールアドレスが不正なメッセージは、ハンドラより前の `defaultHook` が 400 にする。そのため `received` には残らず、受け取った通知は正しい3件だけになる。
- 本のマッピングは `GET /message` だが、モックが応答するのは TypeSpec に宣言した `POST /message` だけで、`GET` は 404 になる。
- booking API は `/message/` と末尾スラッシュつきで呼ぶ。モックの `OpenAPIHono` は `strict: false` なので、そのまま応答できる。

#### TypeScript 版：モックに切り替えて booking API を探索する

探索スクリプトから使うときは、モックが同じプロセスにあるので、管理用のエンドポイントは要りません。
`stub()` を直接呼んで、message API の応答を変えます（`explore/book-with-mock.ts`）。
booking API が通知を送る先は `http://localhost:3006/message/` に決まっているので、[MSW](https://mswjs.io/) でそのリクエストを横取りし、モックに渡します。
届いたリクエストが見えるように、モックの前には logger を挟みます。
booking API は `/message/` と末尾スラッシュつきで呼ぶので、包む Hono も `strict: false` にします。
最後に、`network.use(...)` で横取りの仕方を接続エラー（`HttpResponse.error()`）に差し替え、message API が止まった状態を作ります。

```ts
import { Hono } from "hono";
import { logger } from "hono/logger";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";

import app from "#/index.ts";
import { BookingSummarySchema } from "#/routes";
import { createMessageMock } from "../test/mocks/message-mock.ts";

const messageMock = createMessageMock();

const mockWithLog = new Hono({ strict: false })
  .use(logger((line) => console.info(`  [message mock] ${line}`)))
  .route("/", messageMock.app);

const network = setupServer(
  http.all("http://localhost:3006/*", ({ request }) => mockWithLog.fetch(request)),
);
network.listen();

const payload = {
  roomid: 1,
  firstname: "Mark",
  lastname: "Winteringham",
  depositpaid: true,
  bookingdates: { checkin: "2022-12-01", checkout: "2022-12-04" },
  email: "test@example.com",
  phone: "01234567890",
};

const book = async (label: string) => {
  const response = await app.request("/booking/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const summary = await app.request("/booking/summary?roomid=1");
  const { bookings } = BookingSummarySchema.parse(await summary.json());
  console.info(
    `${label} → booking API: ${response.status}` +
      `（保存済みの予約: ${bookings.length} 件、モックが受け取った通知: ${messageMock.received.length} 件）`,
  );
};

await book("message API: 201");
messageMock.stub({ status: 400 });
await book("message API: 400");

network.use(http.all("http://localhost:3006/*", () => HttpResponse.error()));
await book("message API: 停止");

network.close();
```

実行結果は次のとおりです（接続エラーの警告の詳細は省略）。

```text
  [message mock] <-- POST /message/
  [message mock] --> POST /message/ 201 1ms
message API: 201 → booking API: 201（保存済みの予約: 1 件、モックが受け取った通知: 1 件）
  [message mock] <-- POST /message/
  [message mock] --> POST /message/ 400 0ms
failed to notify message API message API returned 400
message API: 400 → booking API: 201（保存済みの予約: 2 件、モックが受け取った通知: 2 件）
failed to notify message API [TypeError: fetch failed] {
  ...
}
message API: 停止 → booking API: 201（保存済みの予約: 3 件、モックが受け取った通知: 2 件）
```

ポイントは次のとおりです。

- message API が 201 を返しても、400 を返しても、止まっていても、booking API は 201 を返して予約を保存する。本の図5-8 の「接続エラーで 500」とは異なる、TypeScript 版の設計どおりの動作である。
- `received` の件数を見ると、通知が届いたかどうかがわかる。400 のときも通知はモックに届いており、停止中の通知だけが失われている。
- 400 のときは `failed to notify message API message API returned 400` という警告が出る。`isMessageAccepted` が 201 以外の応答を `false` と判断し、ユースケースがそれを `NotifyFailed` にしたうえで、警告にして握りつぶすからである。
- MSW の横取りの仕方を変えるだけで、通知先を本物・モック・止まった API に切り替えられる。booking API のコードは変えない。
- モックを `new Hono()` で包むと（`strict: false` なし）、通知はすべて 404 になる。それでも booking API は 201 を返し、保存済みの予約は増える（受け取った通知は 0 件）。包む Hono は `strict: false` が既定ではないので、末尾スラッシュつきの `/message/` に応答しないからである。応答は 201 のままなので、この状態に気づくには `received` か警告（`message API returned 404`）を見る必要がある。
- 「やってみよう」の room API と auth API の関係は、TypeScript 版では booking API と auth API に置き換えて試せる。auth API の手作りのモック（`test/mocks/auth-mock.ts`）で `stub({ validTokens: [] })` とする。すると `POST /auth/validate` が 403 を返す。テストの例は `test/ch08/booking-api-with-auth-mock.it.test.ts` にある。

#### TypeScript 版：モックの応答を型チェックする

`stub()` で選べるステータスコードは、TypeSpec の `createMessage` に宣言した 201 と 400 だけです。
試しに `messageMock.stub({ status: 500 })` と書いて型チェックすると、次のエラーになります。

```text
error TS2322: Type '500' is not assignable to type '201 | 400'.
```

モックのハンドラで、201 の本文を `{ messageid: ... }` ではなく `{ id: ... }` と書き間違えた場合も、型エラーになります（末尾を抜粋）。

```text
        Type 'JSONRespondReturn<{ id: number & $brand<"MessageId">; }, 201>' is not assignable to type 'TypedResponse<{ readonly messageid: number & $brand<"MessageId">; }, 201, "json">'.
          Types of property '_data' are incompatible.
            Property 'messageid' is missing in type '{ id: number & $brand<"MessageId">; }' but required in type '{ readonly messageid: number & $brand<"MessageId">; }'.
```

`parse` を通さずに、件数をそのまま `{ messageid: received.length }` で返した場合も、型エラーになります（末尾を抜粋）。

```text
        Type 'JSONRespondReturn<{ messageid: number; }, 201>' is not assignable to type 'TypedResponse<{ readonly messageid: number & $brand<"MessageId">; }, 201, "json">'.
          The types of '_data.messageid' are incompatible between these types.
            Type 'number' is not assignable to type 'number & $brand<"MessageId">'.
              Type 'number' is not assignable to type '$brand<"MessageId">'.
```

ポイントは次のとおりです。

- 生成されたルートの `responses` が型になるので、モックの応答の形が TypeSpec からずれると型チェックで見つかる。
- その代わり、WireMock のように任意のステータスコードを返すことはできない。宣言していない 500 を試したいなら、まず TypeSpec に書くべきかを問う。TypeSpec に書いた契約の範囲で探索する道具である。
- 型エラーの `readonly messageid` は、`readonly: true` で生成したスキーマ（`.readonly()`）から来ている。`number & $brand<"MessageId">` は、`main.tsp` の `@extension("x-brand", "MessageId")` から来ている。
- auth API のモック（`test/mocks/auth-mock.ts`）の `/auth/validate` は、本文のない 200 を含む。そのため、`@hono/zod-openapi` が戻り値を検査しない。試しに 403 の応答を `c.json({ wrong: true }, 500)` に変えても、型エラーにならなかった。本文の形や宣言していないステータスコードは型チェックで捕まらないので、テストで確かめる。

#### TypeScript 版：探索の結果を自動チェックに残す

探索で確かめた2つの動作は、`test/ch05/booking-with-message-mock.test.ts` に自動チェックとして残してあります。

<!-- prettier-ignore -->
```ts
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { PORTS, type Running, start, startApi } from '#/platform.ts'
import { createMessageMock } from '../mocks/message-mock.ts'
import { type Booking, localDate } from '../support/payloads.ts'
import { BookingApi } from '../support/requests.ts'

const messageMock = createMessageMock()

let message: Running
let booking: Running
let bookingApi: BookingApi

beforeAll(async () => {
  message = await start(messageMock.app, PORTS.message)
  booking = await startApi(PORTS.booking)
  bookingApi = new BookingApi(booking.url)
})

afterEach(() => messageMock.reset())

afterAll(async () => {
  await booking.close()
  await message.close()
})

const payload: Booking = {
  roomid: 1,
  firstname: 'Mark',
  lastname: 'Winteringham',
  depositpaid: true,
  bookingdates: { checkin: localDate(2021, 1, 1), checkout: localDate(2021, 1, 3) },
  email: 'test@example.com',
  phone: '012456789156',
}

describe('booking API → message API の通知', () => {
  test('予約すると、予約者あての通知が message API に届く', async () => {
    const response = await bookingApi.postBooking(payload)

    expect(response.status).toBe(201)
    expect(messageMock.received).toEqual([
      {
        name: 'Mark Winteringham',
        email: 'test@example.com',
        phone: '012456789156',
        subject: 'You have a new booking!',
        description:
          'You have a new booking from Mark Winteringham. They have booked a room for the following dates: 2021-01-01 to 2021-01-03',
      },
    ])
  })

  test('message API が 400 を返しても、予約は 201 で成立する', async () => {
    messageMock.stub({ status: 400 })

    const response = await bookingApi.postBooking(payload)

    expect(response.status).toBe(201)
    expect(messageMock.received).toHaveLength(1)
  })
})
```

`pnpm test:ch05` で実行できます。
実行した結果は次のとおりです（ファイル名と所要時間は省略）。
この実行では、ほかの作業とポートが重ならないよう、ポートを 3000 番・3006 番から 4100 番・4106 番に書き換えたコピーで実行しました。
booking API が呼ぶ 3006 番は、MSW で 4106 番に転送しています。

```text
 ✓ booking API → message API の通知 > 予約すると、予約者あての通知が message API に届く
 ✓ booking API → message API の通知 > message API が 400 を返しても、予約は 201 で成立する

 Test Files  1 passed (1)
      Tests  2 passed (2)
```

ポイントは次のとおりです。

- `beforeAll` で、モックを `start(messageMock.app, PORTS.message)` で 3006 番に起動する。booking API は `startApi(PORTS.booking)` で起動する。booking API の通知先は 3006 番に決まっているので、本で WireMock を同じポートで起動するのと同じ形になる。
- 1つ目のテストは、`received` で通知の中身まで確かめる。WireMock の `verify` にあたる。
- 2つ目のテストは、`stub({ status: 400 })` で message API の失敗をまね、予約が 201 で成立することを確かめる。
- `afterEach` の `reset()` で応答と `received` を初期状態に戻すので、テストどうしが影響し合わない。
- 応答に乱数を使わないので、何度実行しても同じ値で確かめられる。

#### hono-takibi の mock を使わない理由

hono-takibi には、TypeSpec から faker で応答を作るモックサーバーを生成する `mock` もあります。
このリポジトリでは、次の理由で使っていません。

- リクエスト本文によって応答を変えられない。
- 値が TypeSpec の意図に合わないことがある。チェックアウトがチェックインより前の予約、英字だけの電話番号、負の ID などが返る。型と制約は満たしているので、契約上は正しい値である。
- 400 が `ErrorBody`（`{ "errors": [...] }`）の形で返らない。
- ルーティングが strict なので、booking API が呼ぶ `/message/` には 404 を返す。

ただし、モックが返しうる「契約上は正しいが現実にはありえない値」は、TypeSpec に足りない制約を教えてくれます。
たとえば、`messageid` が `int32` のままで `@minValue(1)` がなければ、負の ID が返りえます。
今の `main.tsp` では、ID を `scalar MessageId` などのブランド型にし、`@minValue(1)` を付けて正の数に限っています。
このように、ありえない値に気づいたら、制約を足すかを設計テストに戻して問います。

### 5.3.6 探索テストをいつ終了させるか

#### 本の例：チャーターからの逸脱（図5-8）

本では、チャーターから逸脱して `roomid` のクエリ文字列を変え、文字列を渡すと 500 が返るバグを見つけています。

#### TypeScript 版：roomid のクエリ文字列を変える

`GET /booking/summary` の `roomid` を変えて送ります（`explore/roomid.ts`）。

```ts
import app from "#/index.ts";

for (const query of [
  "roomid=1",
  "roomid=abc",
  "roomid=",
  "roomid=-1",
  "roomid=1.5",
  "roomid=99999999999",
  "",
]) {
  const response = await app.request(`/booking/summary?${query}`);
  console.info(query, response.status, await response.text());
}
```

| クエリ               | ステータス | `errors`                                                     |
| -------------------- | ---------- | ------------------------------------------------------------ |
| `roomid=1`           | 200        | なし                                                         |
| `roomid=abc`         | 400        | `roomid: Invalid input: expected number, received string`    |
| `roomid=`            | 400        | `roomid: Invalid input: expected number, received string`    |
| `roomid=-1`          | 400        | `roomid: Too small: expected number to be >=1`               |
| `roomid=1.5`         | 400        | `roomid: Invalid input: expected int, received number`       |
| `roomid=99999999999` | 400        | `roomid: Too big: expected number to be <=2147483647`        |
| なし                 | 400        | `roomid: Invalid input: expected number, received undefined` |

TypeSpec では `@query @example(1) roomid: RoomId` と書いています。`scalar RoomId` は、`@minValue(1)` つきの `int32` のブランド型です。
ここから、hono-takibi は次の検証を生成しています。
`src/routes/index.ts` から抜粋します。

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
```

ポイントは次のとおりです。

- 生成コードは、数値として読める文字列だけを `Number()` で数値に変え、それ以外は文字列のまま `RoomIdSchema`（`z.int32().min(1)`）に渡す。そのため `abc` は 500 ではなく 400 になる。
- 検証に通った `roomid` は `RoomId` のブランド型になり、ハンドラからユースケース・domain の `makeBookingSummary` まで、そのまま渡る。予約 ID と取り違えて渡すと型エラーになる。
- 空の `roomid=` は、数値に変換されず「文字列を受け取った」というエラーになる。クエリがないときと別のメッセージになる点は、新しいチャーターの候補になる。
- `int32` の範囲を超える値も 400 になる。TypeSpec で `int32` を選んだことが、上限の答えになっている。
- 本と同じく、逸脱に気づいたら作業を止めて、新しいチャーターを設けるかを考える。

## 5.5 テスト戦略全体における探索テストの位置づけ

### TypeScript 版：探索スクリプトから自動チェックへ

この章の探索スクリプトは、その場で書き捨てるものです。
探索で見つかった動作のうち、今後も守り続けたいものは、第6章で Vitest の自動チェック（`test/ch06/booking-api.it.test.ts` など）に移します。

ポイントは次のとおりです。

- 探索スクリプトは学ぶための道具であり、期待値を持たない。結果を見て人が判断する。
- 期待値が決まった動作（例：`roomid=abc` は 400）は指示書に基づくテストの対象であり、自動化に向く。
- 探索で見つけた空白だけの名前や過去の日付での予約のように、期待値がまだ決まっていない動作は、チームで議論して TypeSpec に答えを書いてから自動化する。

## まとめ

- ルートとアプリの雛形は TypeSpec から hono-takibi で生成したものである。探索のループは、`app.request(path, init)` でアプリを直接呼ぶ小さなスクリプトで速く回せる。booking API の問い合わせ先は決まっているので、相手の応答は MSW やモックで変える。
- テストノートのフィールドと制約は TypeSpec の `model Booking` から読み取り、テストのアイデアは値の表にしてまとめて送れる。正しいペイロードは生成された `BookingSchema.parse` で作ると、ブランド型も型アサーションなしで付く。
- `defaultHook` があっても、壊れた JSON は `text/plain` の 400 になる。TypeSpec の契約が守られているかはプロダクトオラクルで確かめ、`app.onError` でそろえられる。
- TypeSpec で表せない「チェックアウトはチェックインより後」は domain の純粋関数 `isValidStay` が判断し、本の 409 にあたるケースは 400 になる。`roomid` の 500 にあたるケースは、生成されたクエリの検証で 400 になる。
- WireMock は、生成されたルートにハンドラを付けた手作りのモックに置き換えられる。応答は `stub()` で決め、受け取った通知は `received` で確かめる。宣言していないステータスコードは、型チェックで拒否される。
- message API が失敗しても、ユースケース `createBooking` が通知の失敗を握りつぶすので、booking API は 201 を返して予約を保存する。message API が止まっている状態は、MSW で 3006 番へのリクエストを接続エラーにするだけで作れる。通知が失われてよいかは、チームとの議論で判断する。
- hono-takibi の faker のモックは、応答をリクエストで変えられず、値も TypeSpec の意図に合わないことがあるので使わない。
