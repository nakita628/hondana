---
title: "第9章 コントラクトテスト（TypeScript 版）"
---

[第9章の要約](https://github.com/takibilab/tsundoku/blob/main/web-api-testing/part3/chapter09.md)に出てくる Java（Pact JVM、JUnit 5、Spring Boot、Maven）の例を、TypeScript に置き換えて解説します。
使うのは Pact JS（`@pact-foundation/pact` の `PactV3` と `Verifier`）、Vitest、Hono（`@hono/zod-openapi`）です。

API 側のコード（Zod スキーマと `createRoute`）は手書きしていません。
TypeSpec（`main.tsp`）から hono-takibi で生成しています（`src/routes/index.ts`）。
コンシューマテストとプロバイダテストのコードは、本と同じく手書きです。
9.5 では、生成されたスキーマが守るものと Pact が守るものの違いを、生成コードを使って確かめます。

この文書で扱う例は次のとおりです。

| 節    | 本の例（Java）                                             | TypeScript 版                                                                   |
| ----- | ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 9.2   | booking API と message API のインテグレーション            | `createMessage` と `postMessageRoute`、`makeNewBookingMessage` と `sendMessage` |
| 9.3   | `pom.xml` への Pact コンシューマライブラリの追加           | `@pact-foundation/pact` の追加                                                  |
| 9.3.1 | `@ExtendWith(PactConsumerTestExt.class)` と `@PactTestFor` | `new PactV3({ consumer, provider, port })`                                      |
| 9.3.2 | `@Pact` の `createPact`、`MessagePayload`、`builder`       | `uponReceiving`/`withRequest`/`willRespondWith`                                 |
| 9.3.2 | モックを使うチェック `postBookingReturns201`               | `executeTest` の中で booking API を起動するチェック                             |
| 9.3.3 | `pact` Maven プラグインと `mvn pact:publish`               | `pact-broker publish` コマンドと `package.json` のスクリプト                    |
| 9.4.1 | `@Provider`/`@PactBroker`/`@BeforeEach`/`@TestTemplate`    | `new Verifier({ ... }).verifyProvider()`                                        |
| 9.4.2 | ステータスコードを 201 から 200 に変えたときの検証失敗     | `willRespondWith({ status: 200 })` とプロバイダテストの失敗                     |
| 9.5   | コントラクトテストの位置づけ                               | 生成された `MessageSchema`/`postMessageRoute` と Pact の比較                    |

コードは `test/ch09/` にあり、`pnpm test:ch09` でコンシューマテストとプロバイダテストを順に実行できます。

## 9.1 コントラクトテストとは何でどのように役に立つか

この節にはコード例がありません。

- コンシューマが期待するリクエストとレスポンスをコントラクトとして記録し、プロバイダがそれに従っているかを検証する、という考え方は TypeScript でも同じである。
- TypeScript 版では、本と同じく booking API がコンシューマ、message API がプロバイダになる。

## 9.2 コントラクトテストのフレームワークの構築

本の図9-2のインテグレーションは、TypeScript 版では次のコードにあたります。
booking API は予約を作ると、message API の `POST /message/` に通知を送ります。
順番を決めているのは、ユースケース `createBooking` です（`src/usecases/booking.ts` から抜粋。TSDoc と `CreateBookingInput` は省略）。

<!-- prettier-ignore -->
```ts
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

通知の本文を作るのは、domain の純粋関数 `makeNewBookingMessage` です。
message API の応答を「届いた」と判断するのも、domain の純粋関数 `isMessageAccepted` です（`src/domain/message.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
export const MakeNewBookingMessageInput = z
  .object({
    firstname: z.string().meta({ description: '予約者の名', example: 'Mark' }),
    lastname: z.string().meta({ description: '予約者の姓', example: 'Winteringham' }),
    email: z
      .email()
      .exactOptional()
      .meta({ description: '予約者のメールアドレス', example: 'test@example.com' }),
    phone: z
      .string()
      .exactOptional()
      .meta({ description: '予約者の電話番号', example: '012456789156' }),
    bookingdates: z
      .object({
        checkin: z.iso.date().meta({ description: 'チェックイン日', example: '2021-01-01' }),
        checkout: z.iso.date().meta({ description: 'チェックアウト日', example: '2021-01-03' }),
      })
      .readonly()
      .meta({ description: '宿泊日', example: { checkin: '2021-01-01', checkout: '2021-01-03' } }),
  })
  .readonly()
  .meta({
    description: '新しい予約を知らせるメッセージを作る入力',
    example: {
      firstname: 'Mark',
      lastname: 'Winteringham',
      email: 'test@example.com',
      phone: '012456789156',
      bookingdates: { checkin: '2021-01-01', checkout: '2021-01-03' },
    },
  })

/**
 * 新しい予約を予約者に知らせるメッセージを作る（第9章のコントラクトの対象）。
 * メールアドレスと電話番号がそろっていなければ、知らせない（undefined）。
 *
 * @param input.firstname - 予約者の名
 * @param input.lastname - 予約者の姓
 * @param input.email - 予約者のメールアドレス
 * @param input.phone - 予約者の電話番号
 * @param input.bookingdates - 宿泊日
 * @returns message API に送るメッセージ。連絡先がそろっていなければ undefined
 * @example
 * makeNewBookingMessage({ firstname: 'Mark', lastname: 'Winteringham', email, phone, bookingdates })
 * // { name: 'Mark Winteringham', email, phone, subject: 'You have a new booking!', description: '...' }
 */
export function makeNewBookingMessage(input: z.infer<typeof MakeNewBookingMessageInput>) {
  if (input.email === undefined || input.phone === undefined) return undefined
  const name = makeGuestName({ firstname: input.firstname, lastname: input.lastname })
  const { checkin, checkout } = input.bookingdates
  return {
    name,
    email: input.email,
    phone: input.phone,
    subject: NEW_BOOKING.subject,
    description: NEW_BOOKING.description(name, checkin, checkout),
  } as const
}

export const IsMessageAcceptedInput = z
  .object({
    status: z.int().min(100).max(599).meta({
      description: 'message API の POST /message/ の応答のステータスコード',
      example: 201,
    }),
  })
  .readonly()
  .meta({ description: 'message API の応答を判断する入力', example: { status: 201 } })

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

件名と本文のひな形は、`as const` の定数 `NEW_BOOKING`（`src/constants/index.ts`）にまとめています。

<!-- prettier-ignore -->
```ts
export const NEW_BOOKING = {
  subject: 'You have a new booking!',
  description: (name: string, checkin: string, checkout: string) =>
    `You have a new booking from ${name}. They have booked a room for the following dates: ${checkin} to ${checkout}`,
} as const
```

送るのは services の `sendMessage` です（`src/services/clients.ts` から抜粋。`SendMessageInput` は省略）。
HTTP の呼び出しは副作用なので、domain ではなく services に置いています。
送り先の URL は、インラインの文字列です。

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

- 第9章のコントラクトが対象にするのは、`makeNewBookingMessage` が作る本文と、`sendMessage` が送るリクエストである。リクエストは `POST /message/` で、`Content-Type: application/json` をつける。
- `makeNewBookingMessage` は、予約に `email` と `phone` があるときだけメッセージを作る。第9章で `Booking` に2つのフィールドが加わるのはこのためである。入出力を使わないので、本文の形はサーバーを起動せずに確かめられる（`src/domain/message.test.ts`）。
- `MakeNewBookingMessageInput` には、この関数が読む項目（名前・連絡先・宿泊日）だけを書いている。ユースケースは予約をそのまま渡す。
- `sendMessage` は、応答のステータスコードを返すだけである。201 を「届いた」とみなす判断は、domain の `isMessageAccepted` が行う。ユースケースは、`false` のときに失敗（`NotifyFailed`）にする。ただし `createBooking` は、通知に失敗しても `orElse` で予約を成立させる（9.4.2 で効いてくる）。

受け取る側の message API は、TypeSpec で次のように書いています（`main.tsp` から抜粋）。

```tsp
/** メッセージの ID */
@extension("x-brand", "MessageId")
@minValue(1)
scalar MessageId extends int32;

/** 予約者への連絡メッセージ（第9章のコントラクトの対象） */
@example(#{
  name: "Mark Winteringham",
  email: "test@example.com",
  phone: "012456789156",
  subject: "You have a new booking!",
  description: "You have a new booking from Mark Winteringham. They have booked a room for the following dates: 2021-01-01 to 2021-01-03",
})
model Message {
  /** 予約者の氏名 */
  name: string;

  /** 予約者のメールアドレス */
  @format("email")
  email: string;

  /** 予約者の電話番号 */
  phone: string;

  /** 件名 */
  subject: string;

  /** 本文 */
  description: string;
}

/** 作成したメッセージの ID */
@example(#{ messageid: 1 })
model MessageReceipt {
  /** 採番されたメッセージ ID */
  messageid: MessageId;
}

/** message API */
@tag("Message")
@route("/message")
namespace Messages {
  /** メッセージを作る。booking API が新しい予約を通知するのに使う */
  @useAuth(NoAuth)
  @post
  @operationId("createMessage")
  op createMessage(
    /** 作成するメッセージ */
    @body message: Message,
  ): {
    @statusCode statusCode: 201;
    @body body: MessageReceipt;
  } | BadRequestResponse;
}
```

hono-takibi が生成したスキーマとルートは次のとおりです（`src/routes/index.ts` から抜粋）。
スキーマとルートは、どちらも export されます。

<!-- prettier-ignore -->
```ts
export const MessageIdSchema = z
  .int32()
  .min(1)
  .brand<'MessageId'>()
  .openapi({ description: 'メッセージの ID' })
  .openapi('MessageId')

export const MessageReceiptSchema = z
  .object({ messageid: MessageIdSchema.openapi({ description: '採番されたメッセージ ID' }) })
  .readonly()
  .openapi({
    required: ['messageid'],
    description: '作成したメッセージの ID',
    example: { messageid: 1 },
  })
  .openapi('MessageReceipt')

export const MessageSchema = z
  .object({
    name: z.string().openapi({ description: '予約者の氏名' }),
    email: z.email().openapi({ description: '予約者のメールアドレス' }),
    phone: z.string().openapi({ description: '予約者の電話番号' }),
    subject: z.string().openapi({ description: '件名' }),
    description: z.string().openapi({ description: '本文' }),
  })
  .readonly()
  .openapi({
    required: ['name', 'email', 'phone', 'subject', 'description'],
    description: '予約者への連絡メッセージ（第9章のコントラクトの対象）',
    example: {
      name: 'Mark Winteringham',
      email: 'test@example.com',
      phone: '012456789156',
      subject: 'You have a new booking!',
      description:
        'You have a new booking from Mark Winteringham. They have booked a room for the following dates: 2021-01-01 to 2021-01-03',
    },
  })
  .openapi('Message')
```

<!-- prettier-ignore -->
```ts
export const postMessageRoute = createRoute({
  method: 'post',
  path: '/message',
  tags: ['Message'],
  description: 'メッセージを作る。booking API が新しい予約を通知するのに使う',
  operationId: 'createMessage',
  request: {
    body: {
      description: '作成するメッセージ',
      content: { 'application/json': { schema: MessageSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'The request has succeeded and a new resource has been created as a result.',
      content: { 'application/json': { schema: MessageReceiptSchema } },
    },
    400: {
      description: '400 Bad Request：リクエストの形式や値が不正',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
  },
  security: [{}],
} as const)
```

message API のハンドラは、雛形に中身を書いたものです（`src/handlers/message.ts` から抜粋。TSDoc は省略）。

<!-- prettier-ignore -->
```ts
export const postMessageRouteHandler: RouteHandler<typeof postMessageRoute> = async (c) => {
  const data = c.req.valid('json')
  return c.json(
    MessageReceiptSchema.parse({ messageid: MessageUseCase.createMessage({ message: data }) }),
    201,
  )
}
```

ハンドラが呼ぶユースケースは次のとおりです（`src/usecases/message.ts` から抜粋。`CreateMessageInput` は省略）。

<!-- prettier-ignore -->
```ts
/**
 * 受け取ったメッセージを保存する。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant S as MessageService
 *   U->>S: addMessage
 *   S-->>U: メッセージ ID
 * ```
 *
 * @param input.message - 受け取ったメッセージ
 * @returns 採番したメッセージ ID
 */
export function createMessage(input: z.infer<typeof CreateMessageInput>) {
  return MessageService.addMessage({ message: input.message })
}
```

- 第9章のコントラクトは `/message/` を呼ぶ。生成されたルートは `/message` だが、`src/index.ts` の `OpenAPIHono` が `strict: false` なので両方に一致する。
- ハンドラは、ルートで検証済みの `data` をそのままユースケースに渡す。ユースケースの入力 `CreateMessageInput` は、zod でインラインに書いたスキーマである。TypeSpec の `Message` と `CreateMessageInput` の形がずれれば、このハンドラが型エラーになる。
- 一時ディレクトリで、`CreateMessageInput` に必須フィールド（`roomname`）を1つ足して確かめた。`src/handlers/message.ts` が `error TS2741`（`Property 'roomname' is missing ...`）になった。
- 一方、booking API が送る本文の型は、services の `SendMessageInput` で決まる。これも zod でインラインに書いたスキーマである。`SendMessageInput` に必須フィールドを足すと、`makeNewBookingMessage` の戻り値が合わなくなる。そのため、`src/usecases/booking.ts` が `error TS2741` になる。しかし `SendMessageInput` と、生成された `MessageSchema` を結びつける型はない。通知先の URL（`/message/`）も `sendMessage` の中の文字列で、生成されたルートとは結びついていない。この違いは 9.5 で取り上げる。

### 9.2.1 Pact 入門

本で使う3つのツールは、TypeScript では次のようになります。

| 本のツール                  | TypeScript 版                                                    |
| --------------------------- | ---------------------------------------------------------------- |
| Pact コンシューマライブラリ | `@pact-foundation/pact` の `PactV3`                              |
| Pact プロバイダライブラリ   | `@pact-foundation/pact` の `Verifier`                            |
| Pact Broker                 | 本と同じ（Pactflow）。なければ `pacts/` 以下のファイルで代用する |

- Pact JVM ではコンシューマ用（`au.com.dius.pact.consumer`）とプロバイダ用（`au.com.dius.pact.provider`）で依存が分かれる。Pact JS は1つのパッケージで両方を提供する。
- 中身は Rust で書かれた共通のコア（pact_ffi）なので、Pact JVM が作るものと同じ形式の Pact ファイルができる。

## 9.3 コンシューマコントラクトテストの作成

本の例（Java）では、`pom.xml` に次のライブラリを追加します。

```xml
<dependency>
  <groupId>au.com.dius.pact.consumer</groupId>
  <artifactId>junit5</artifactId>
  <version>4.2.10</version>
</dependency>
```

TypeScript 版では、`package.json` の `devDependencies` に Pact JS を追加します（`package.json` から抜粋）。

```json
{
  "scripts": {
    "test:ch09": "pnpm test:ch09:consumer && pnpm test:ch09:provider",
    "test:ch09:consumer": "vitest run test/ch09/booking-message.consumer",
    "test:ch09:provider": "vitest run test/ch09/message-booking.provider"
  },
  "devDependencies": {
    "@pact-foundation/pact": "^17.1.4"
  }
}
```

- JUnit 5 用のサポートライブラリのような、テストランナーごとの連携パッケージは要らない。`PactV3` は Vitest でも Jest でも同じように使える。
- コンシューマテストが書き出した Pact ファイルをプロバイダテストが読むので、`test:ch09` では順番に実行している。

### 9.3.1 クラスへの Pact の追加

本の例（Java）では、Pact と Spring Boot のアノテーションをクラスにつけます。

```java
@ExtendWith(PactConsumerTestExt.class)
@PactTestFor(providerName = "Message API", port = "3006")

@ExtendWith(SpringExtension.class)
@SpringBootTest(WebEnvironment = SpringBootTest.WebEnvironment.DEFINED_PORT,
    classes = BookingApplication.class)
@ActiveProfiles("dev")
public class BookingMessageContractIT {
}
```

TypeScript 版では、`PactV3` のインスタンスを作ります（`test/ch09/booking-message.consumer.test.ts` から抜粋）。

```ts
import path from "node:path";
import { PactV3 } from "@pact-foundation/pact";
import { PORTS, startApi } from "#/platform.ts";

const provider = new PactV3({
  consumer: "Booking API",
  provider: "Message API",
  port: PORTS.message,
  dir: path.resolve(import.meta.dirname, "../../pacts"),
  logLevel: "warn",
});
```

| Java                                     | TypeScript 版                               |
| ---------------------------------------- | ------------------------------------------- |
| `@ExtendWith(PactConsumerTestExt.class)` | 要らない（`PactV3` を直接使う）             |
| `@PactTestFor(providerName = ...)`       | `provider: 'Message API'`                   |
| `@PactTestFor(port = "3006")`            | `port: PORTS.message`（3006）               |
| `@Pact(consumer = ...)`                  | `consumer: 'Booking API'`                   |
| `target/pacts`                           | `dir`（ここでは `pacts/`）                  |
| `@SpringBootTest` など                   | `executeTest` の中で `startApi(...)` を呼ぶ |

- Java ではコンシューマ名を `@Pact` に、プロバイダ名を `@PactTestFor` に書く。Pact JS では両方を `PactV3` のコンストラクタにまとめる。
- 名前は Pact Broker でコントラクトをまとめる鍵になるので、本と同じ `Booking API` と `Message API` を使う。

### 9.3.2 コンシューマチェックの作成

本の例（Java）では、`@Pact` をつけた `createPact` メソッドでコントラクトを定義します。

```java
@Pact(consumer="Booking API", provider="Message API")
public RequestResponsePact createPact(PactDslWithProvider builder) {
    MessagePayload message = new MessagePayload(
            "Mark Winteringham",
            "test@example.com",
            "012456789156",
            "You have a new booking!",
            "You have a new booking from Mark Winteringham. ...");
    return builder
            .uponReceiving("Message")
            .path("/message/")
            .method("POST")
            .body(message.toString())
            .willRespondWith()
            .status(201)
            .toPact();
}
```

#### @Pact アノテーション

`@Pact(consumer="Booking API", provider="Message API")` にあたるのは、9.3.1 の `PactV3` のコンストラクタです。
1つのファイルの中でインタラクションを増やしても、すべて同じコンシューマとプロバイダの組み合わせの Pact にまとまります。

#### MessagePayload

`MessagePayload` の POJO は、オブジェクトリテラルになります（`test/ch09/booking-message.consumer.test.ts` から抜粋）。

```ts
const message = {
  name: "Mark Winteringham",
  email: "test@example.com",
  phone: "012456789156",
  subject: "You have a new booking!",
  description:
    "You have a new booking from Mark Winteringham. They have booked a room for the following dates: 2021-01-01 to 2021-01-03",
};
```

- 本では `toString()` をオーバーライドして JSON 文字列に変換している。Pact JS ではオブジェクトをそのまま `body` に渡せるので、変換は要らない。
- 生成された `MessageSchema` も、アプリ側の `SendMessageInput` も使っていない。第6章と同じく、コンシューマが期待する形をテスト側で独立に書き下すためである。

#### builder

TypeScript 版の `builder` にあたる部分は次のとおりです（`test/ch09/booking-message.consumer.test.ts` から抜粋）。
`@Pact(consumer="Booking API", provider="Message API")` をつけた `createPact` にあたります。

```ts
provider
  .uponReceiving("Message")
  .withRequest({
    method: "POST",
    path: "/message/",
    headers: { "Content-Type": "application/json" },
    body: message,
  })
  .willRespondWith({ status: 201 });
```

| Pact JVM                        | Pact JS                                     | 設定する情報                      |
| ------------------------------- | ------------------------------------------- | --------------------------------- |
| `uponReceiving("Message")`      | `uponReceiving('Message')`                  | インタラクションの説明            |
| `path`/`method`/`body`          | `withRequest({ method, path, body })`       | コンシューマが送るリクエスト      |
| （なし）                        | `withRequest({ headers })`                  | リクエストヘッダー                |
| `willRespondWith().status(201)` | `willRespondWith({ status: 201 })`          | プロバイダが返すべきレスポンス    |
| `toPact()`                      | `executeTest(...)` の成功時に自動で書き出す | Pact ファイルの作成とモックの構成 |

- Pact JS では、リクエストの各項目を1つのオブジェクトで `withRequest` に渡す。
- TypeScript 版では `Content-Type` ヘッダーもコントラクトに含めている。booking API が `Content-Type: application/json` をつけ忘れると、コンシューマテストが失敗する。
- `toPact()` にあたる呼び出しはない。次の `executeTest` が成功すると、Pact ファイルが書き出される。

本の例ではリクエストボディが完全一致です。
Pact JS の `MatchersV3` を使うと、値ではなく型や形式で一致させることもできます。

```ts
import { MatchersV3 } from "@pact-foundation/pact";

const { like, regex } = MatchersV3;

provider
  .uponReceiving("Message")
  .withRequest({
    method: "POST",
    path: "/message/",
    headers: { "Content-Type": "application/json" },
    body: {
      name: like("Mark Winteringham"),
      email: regex(/^[^@]+@[^@]+$/, "test@example.com"),
      phone: like("012456789156"),
      subject: "You have a new booking!",
      description: like("You have a new booking from Mark Winteringham."),
    },
  })
  .willRespondWith({ status: 201 });
```

- `like` は「同じ型であればよい」、`regex` は「正規表現に一致すればよい」という意味になる。
- 名前や日付が変わるたびにコントラクトが壊れるのを防げる。ただし緩めすぎると、守りたい約束まで検証されなくなる。

#### モックを使うチェック

本の例（Java）は次のとおりです。

```java
@Test
public void postBookingReturns201(){
    BookingDates dates = new BookingDates(
            LocalDate.of( 2021 , 1 , 1 ),
            LocalDate.of( 2021 , 1 , 3 )
    );
    Booking payload = new Booking(
            1, "Mark", "Winteringham", true, dates, "Breakfast",
            "test@example.com", "012456789156");

    Response response = BookingApi.postBooking(payload);

    assertEquals(201, response.getStatusCode());
}
```

TypeScript 版は次のとおりです（`test/ch09/booking-message.consumer.test.ts` から抜粋）。

```ts
await provider.executeTest(async () => {
  const booking = await startApi(PORTS.booking);
  try {
    const payload: Booking = {
      roomid: 1,
      firstname: "Mark",
      lastname: "Winteringham",
      depositpaid: true,
      bookingdates: { checkin: localDate(2021, 1, 1), checkout: localDate(2021, 1, 3) },
      additionalneeds: "Breakfast",
      email: "test@example.com",
      phone: "012456789156",
    };

    const response = await new BookingApi(booking.url).postBooking(payload);

    expect(response.status).toBe(201);
  } finally {
    await booking.close();
  }
});
```

- `executeTest` は、Pact のモックサーバー（message API の代わり）を起動してから関数を呼ぶ。関数が終わると、モックが期待どおりのリクエストを受け取ったかを確かめる。
- モックサーバーは、`PactV3` の `port: PORTS.message`（3006）で起動する。booking API は、予約を作ると必ず `http://localhost:3006/message/` に通知する（`src/services/clients.ts`）。そのため、booking API の側を何も変えなくても、通知がモックに届く。本の `@PactTestFor(port = "3006")` と同じ形である。
- `Booking` 型に `email` と `phone` があるので、本の8引数のコンストラクタと同じ内容を名前つきで書ける。
- booking API の起動を `executeTest` の中に置き、`finally` で必ず停止している。Spring Boot がクラス単位で起動と停止を管理していた部分を、自分で書いている。

チェックが合格すると、`pacts/Booking API-Message API.json` が作られます。

```json
{
  "consumer": {
    "name": "Booking API"
  },
  "interactions": [
    {
      "description": "Message",
      "request": {
        "body": {
          "description": "You have a new booking from Mark Winteringham. They have booked a room for the following dates: 2021-01-01 to 2021-01-03",
          "email": "test@example.com",
          "name": "Mark Winteringham",
          "phone": "012456789156",
          "subject": "You have a new booking!"
        },
        "headers": {
          "Content-Type": "application/json"
        },
        "method": "POST",
        "path": "/message/"
      },
      "response": {
        "status": 201
      }
    }
  ],
  "metadata": {
    "pact-js": {
      "version": "17.1.4"
    },
    "pactRust": {
      "ffi": "0.5.8",
      "models": "1.3.16"
    },
    "pactSpecification": {
      "version": "3.0.0"
    }
  },
  "provider": {
    "name": "Message API"
  }
}
```

- 本の JSON との違いは、`headers` があることと、`metadata` が `pact-jvm` ではなく `pact-js` になっていることだけである。
- `pactSpecification` はどちらも 3.0.0 なので、Pact JVM のプロバイダでも Pact JS のプロバイダでも検証できる。

### 9.3.3 Pact Broker のセットアップと Pact Broker へのパブリッシュ

#### Pact Broker が必要な理由

コンシューマとプロバイダが別のリポジトリにあるなら、`pacts/` のファイルをコピーで渡す方法には無理があります。
この事情は TypeScript でも同じです。
TypeScript 版は1つのリポジトリにあるのでファイルで受け渡せますが、本と同じく Pact Broker（Pactflow）にも対応しています。

#### Pactflow のセットアップ

Pactflow でプロジェクトを作り、URL と API トークンを控える手順は本と同じです。
TypeScript 版では、それらをコードに書かず、環境変数で渡します。

```sh
export PACT_BROKER_BASE_URL=https://restful-booker-platform.pactflow.io
export PACT_BROKER_TOKEN=<API トークン>
```

#### booking API プロジェクトの更新

本の例（Java）では、Maven のプラグインを設定して `mvn pact:publish` を実行します。

```xml
<plugin>
  <groupId>au.com.dius.pact.provider</groupId>
  <artifactId>maven</artifactId>
  <version>4.1.11</version>
  <configuration>
    <pactBrokerUrl>https://restful-booker-platform.pactflow.io</pactBrokerUrl>
    <pactBrokerToken>TOKEN123</pactBrokerToken>
    <pactBrokerAuthenticationScheme>Bearer</pactBrokerAuthenticationScheme>
  </configuration>
</plugin>
```

TypeScript では、Pact の CLI（`pact-broker` コマンド）でパブリッシュするのが一般的です。
たとえば `@pact-foundation/pact-cli` を `devDependencies` に追加し、`package.json` にスクリプトを用意します。

```json
{
  "scripts": {
    "pact:publish": "pact-broker publish ./pacts --consumer-app-version=$(git rev-parse --short HEAD) --branch=$(git branch --show-current)"
  }
}
```

- `pact-broker` コマンドは、環境変数 `PACT_BROKER_BASE_URL` と `PACT_BROKER_TOKEN` を読む。本の `<pactBrokerUrl>` と `<pactBrokerToken>` にあたる。
- トークンを `package.json` に書くとリポジトリに残ってしまう。CI ではシークレットとして環境変数に渡す。
- 本では `1.0-SNAPSHOT` がコンシューマのバージョンになる。ここでは Git のコミットハッシュを使い、どのコードがどの Pact を作ったかを追えるようにしている。
- `pnpm pact:publish` を実行すると、Pactflow に未検証（Unverified）のインテグレーションが表示される。

## 9.4 プロバイダコントラクトテストの作成

### 9.4.1 プロバイダコントラクトテストの作り方

本の例（Java）では、message API の `pom.xml` にプロバイダ用のライブラリを追加します。

```xml
<dependency>
  <groupId>au.com.dius.pact.provider</groupId>
  <artifactId>junit5</artifactId>
  <version>4.2.10</version>
</dependency>
```

TypeScript 版では、コンシューマと同じ `@pact-foundation/pact` に含まれる `Verifier` を使います。
`groupId` を変える必要はありません。

#### MessageBookingVerifyIT クラスとアノテーション

本の例（Java）は次のとおりです。

```java
@Provider("Message API")
@PactBroker(url = "https://restful-booker-platform.pactflow.io",
    authentication = @PactBrokerAuth(token = "TOKEN"))

@ExtendWith(SpringExtension.class)
@SpringBootTest(WebEnvironment = SpringBootTest.WebEnvironment.DEFINED_PORT,
    classes = MessageApplication.class)
@ActiveProfiles("dev")
public class MessageBookingVerifyIT {
}
```

TypeScript 版では、Spring Boot のアノテーションの代わりに `beforeAll` で message API を起動します。
アプリは1つだけなので、起動するのは booking API と同じ `startApi` です。message API として呼ばれるのは `POST /message` のルートだけです。
次のコードは `test/ch09/message-booking.provider.test.ts` からの抜粋です。

```ts
let message: Running;

beforeAll(async () => {
  message = await startApi(PORTS.message);
});

afterAll(async () => {
  await message.close();
});

const brokerUrl = process.env.PACT_BROKER_BASE_URL;
const brokerToken = process.env.PACT_BROKER_TOKEN;
```

`@Provider` と `@PactBroker` は、`Verifier` のオプションになります。

| Java                           | Pact JS の `Verifier` のオプション |
| ------------------------------ | ---------------------------------- |
| `@Provider("Message API")`     | `provider: 'Message API'`          |
| `@PactBroker(url = ...)`       | `pactBrokerUrl`                    |
| `@PactBrokerAuth(token = ...)` | `pactBrokerToken`                  |
| （Broker を使わない場合）      | `pactUrls`（Pact ファイルのパス）  |

#### @BeforeEach による設定

本の例（Java）は次のとおりです。

```java
@BeforeEach
void before(PactVerificationContext context) {
    System.setProperty("pact.verifier.publishResults", "true");
    context.setTarget(new HttpTestTarget("localhost", 3006, "/"));
}
```

TypeScript 版では、これらも `Verifier` のオプションになります。

| Java                                         | Pact JS の `Verifier` のオプション |
| -------------------------------------------- | ---------------------------------- |
| `pact.verifier.publishResults = true`        | `publishVerificationResult: true`  |
| （パブリッシュ時のプロバイダのバージョン）   | `providerVersion`                  |
| `new HttpTestTarget("localhost", 3006, "/")` | `providerBaseUrl: message.url`     |

- `publishVerificationResult: true` は、本の `pact.verifier.publishResults` の設定にあたる。本と同じく、指定し忘れると検証結果が Pactflow に届かない。
- Pact JS では、結果をパブリッシュするときに `providerVersion` も必要になる。本の図9-5の `PROVIDER VERSION` に表示される値である。

#### @TestTemplate による検証

本の例（Java）は次のとおりです。

```java
@TestTemplate
@ExtendWith(PactVerificationInvocationContextProvider.class)
void pactVerificationTestTemplate(PactVerificationContext context) {
    context.verifyInteraction();
}
```

TypeScript 版は次のとおりです（`test/ch09/message-booking.provider.test.ts` から抜粋）。

```ts
describe("MessageBookingVerifyIT", () => {
  test("pactVerificationTestTemplate", async () => {
    const verification = new Verifier({
      provider: "Message API",
      providerBaseUrl: message.url,
      ...(brokerUrl && brokerToken
        ? {
            pactBrokerUrl: brokerUrl,
            pactBrokerToken: brokerToken,
            publishVerificationResult: true,
            providerVersion: process.env.PROVIDER_VERSION ?? "1.0.0",
          }
        : {
            pactUrls: [
              path.resolve(import.meta.dirname, "../../pacts/Booking API-Message API.json"),
            ],
          }),
      logLevel: "warn",
    }).verifyProvider();
    await expect(verification).resolves.not.toThrow();
  });
});
```

- `@TestTemplate` はインタラクションごとに JUnit のテストを動的に作る。`verifyProvider()` は、1回の呼び出しですべてのインタラクションを検証する。
- 1つでも検証に失敗すると `verifyProvider()` の `Promise` が reject される。`await expect(verification).resolves.not.toThrow()` で、成功（resolve）したことを確かめている。reject されれば Vitest のチェックが失敗する。
- 環境変数 `PACT_BROKER_BASE_URL` と `PACT_BROKER_TOKEN` があれば Pactflow からコントラクトを取得し、結果をパブリッシュする。なければ `pacts/` のファイルを読む。
- Verifier はコントラクトどおりに `POST /message/` を送り、message API が 201 を返すかを確かめる。Hono の `strict: false` により、`/message` で定義したルートが `/message/` にも一致する。

### 9.4.2 変更のテスト

本の例（Java）では、コンシューマテストのステータスコードを 201 から 200 に変えます。

```java
return builder
        .uponReceiving("Message")
        .path("/message/")
        .method("POST")
        .body(message.toString())
        .willRespondWith()
        .status(200)
        .toPact();
```

TypeScript 版では、`willRespondWith` の `status` を変えます。

```ts
provider
  .uponReceiving("Message")
  .withRequest({
    method: "POST",
    path: "/message/",
    headers: { "Content-Type": "application/json" },
    body: message,
  })
  .willRespondWith({ status: 200 });
```

`pnpm test:ch09:consumer` を実行すると、コンシューマテストは合格します。
domain の `isMessageAccepted` が `false`（201 以外）を返すと、ユースケース `createBooking` は通知の失敗（`NotifyFailed`）にします。しかし、通知に失敗しても予約は成立させます。
そのため、モックが 200 を返しても予約は 201 で作られ、警告が1行出るだけです。
次の出力は、一時ディレクトリに写したコンシューマテストを、ポートを 4200 番台に変えて `--silent=false` で実行したものです（抜粋）。

```text
stderr | test/ch09/booking-message.consumer.test.ts > BookingMessageContractIT > postBookingReturns201
failed to notify message API message API returned 200
 Test Files  1 passed (1)
      Tests  1 passed (1)
```

そして `pacts/Booking API-Message API.json` のレスポンスが次のように変わります。

```json
"response": {
  "status": 200
}
```

Broker を使っている場合は、`pnpm pact:publish` で変更後のコントラクトをパブリッシュします。
インテグレーションは再び Unverified になります。

続けて `pnpm test:ch09:provider` を実行すると、プロバイダテストが失敗します。
次の出力は、一時ディレクトリで、ステータスを 200 に変えた Pact ファイルに対してプロバイダテストを実行したものです（色の指定を除いて抜粋）。

```text
Verifying a pact between Booking API and Message API

  Message (2ms loading, 44ms verification)
    returns a response which
      has status code 200 (FAILED)
      has a matching body (OK)


Failures:

1) Verifying a pact between Booking API and Message API - Message
    1.1) has status code 200
           expected 200 but was 201

There were 1 pact failures
```

- 本の `expected status of 200 but was 201` と同じく、プロバイダの実装（201）とコントラクト（200）の食い違いが報告される。
- `verifyProvider()` の `Promise` が reject される。そのため Vitest のチェックも、`AssertionError: promise rejected ... instead of resolving` で失敗する。
- TypeSpec の `createMessage` は 201 を返すと宣言しており、生成された `postMessageRoute` の `responses` も 201 と 400 だけである。プロバイダの中では何も壊れていない。それでも、コンシューマとの約束が変わったことはプロバイダテストで検出できる。
- 本と同じく、ここからプロバイダチームとコンシューマチームの対話が始まる。試し終わったら、`status` を 201 に戻してコンシューマテストを実行し直す。

## 9.5 テスト戦略全体におけるコントラクトテストの位置づけ

本では、コントラクトテストがチーム間の誤解やコミュニケーション不足をあぶり出せる点を強調しています。
TypeScript 版の API は、TypeSpec から生成した Zod スキーマで入力を検証しています。
message API のハンドラは、検証済みの本文をユースケースに渡すので、TypeSpec の `Message` とユースケースの入力の形は型チェックで結び付いています。
そのため、「TypeSpec と生成コードがあればコントラクトテストを省ける」と考えたくなります。
この節では、生成コードを根拠に両者が守るものの違いを確かめます。

### 生成されたスキーマが守るもの（形）

9.2 の `postMessageRoute` からわかるとおり、生成されたコードが表しているのは次の3つです。

- リクエストの本文は `MessageSchema` の形でなければならない（5つの必須フィールド、`email` は `z.email()`）。
- message API はパス `/message` で POST を受け付ける。
- 応答は 201（`MessageReceiptSchema`）か 400（`ErrorBodySchema`）のどちらかである。

これらはプロバイダ自身の中では強く守られます。
不正な本文は Zod が 400 で拒否し、`responses` にない形やステータスコードを返すハンドラは型チェックで止まります。

生成されたルートは、Pact ファイルと機械的に突き合わせることもできます。
次のスクリプトは、Pact ファイルの各インタラクションを `postMessageRoute` と比べます（一時ディレクトリに置いて実行したもの）。

```ts
import { readFileSync } from "node:fs";
import { MessageSchema, postMessageRoute } from "#/routes";

type Interaction = {
  description: string;
  request: { method: string; path: string; body: unknown };
  response: { status: number };
};
const pact = JSON.parse(readFileSync(process.argv[2] ?? "", "utf8")) as {
  interactions: Interaction[];
};

for (const { description, request, response } of pact.interactions) {
  console.log(`interaction: ${description}`);
  console.log(`  method: ${request.method} / route: ${postMessageRoute.method.toUpperCase()}`);
  console.log(`  path:   ${request.path} / route: ${postMessageRoute.path}`);
  const parsed = MessageSchema.safeParse(request.body);
  console.log(`  body:   ${parsed.success ? "MessageSchema に合う" : parsed.error.message}`);
  const declared = Object.keys(postMessageRoute.responses);
  console.log(
    `  status: ${response.status} / route: ${declared.join(", ")} → ${declared.includes(String(response.status)) ? "宣言あり" : "宣言なし"}`,
  );
}
```

`pnpm test:ch09:consumer` が書き出した Pact ファイルと、9.4.2 のようにステータスを 200 に変えた Pact ファイルで実行した結果は次のとおりです。
プロジェクトを写した一時ディレクトリの `scratch/` にスクリプトと Pact ファイルを置き、`node` でそのまま実行しました。

```text
$ node scratch/pact-vs-schema.ts "pacts/Booking API-Message API.json"
interaction: Message
  method: POST / route: POST
  path:   /message/ / route: /message
  body:   MessageSchema に合う
  status: 201 / route: 201, 400 → 宣言あり

$ node scratch/pact-vs-schema.ts scratch/pact-200.json
interaction: Message
  method: POST / route: POST
  path:   /message/ / route: /message
  body:   MessageSchema に合う
  status: 200 / route: 201, 400 → 宣言なし
```

- 本文の形と宣言されたステータスコードは、生成コードだけで照合できる。
- 生成された `MessageSchema` は export されているので、スクリプトから直接 import できる。ルートからも `postMessageRoute.request.body.content['application/json'].schema` で取り出せる。
- 9.4.2 の 200 は「宣言なし」として見つかる。Pactflow の双方向コントラクトテスト（Bi-Directional Contract Testing）は、この照合を OpenAPI ドキュメントで行う機能である。
- 一方で、パスは `/message/` と `/message` で文字列が違う。実際には `strict: false` の Hono が両方を受け付けるが、この照合ではそれがわからない。実装が本当にどう応答するかは、リクエストを送ってみるまでわからない。

### Pact が守るもの（サービス間の約束）

TypeSpec と生成コードが変わっても、コンシューマとの約束が壊れたことに気づけない例を見てみます。
message API のチームが、パスを `/message` から `/messages` に変えたとします。
その TypeSpec を `examples/ch09-message-path-changed/main.tsp` に置きました。
`main.tsp` から message API の部分（`ErrorBody` と `BadRequestResponse` を含む）だけを取り出し、`@route` を変えたものです（抜粋）。

```tsp
/** message API */
@tag("Message")
@route("/messages")
namespace Messages {
  /** メッセージを作る。booking API が新しい予約を通知するのに使う */
  @useAuth(NoAuth)
  @post
  @operationId("createMessage")
  op createMessage(
    /** 作成するメッセージ */
    @body message: Message,
  ): {
    @statusCode statusCode: 201;
    @body body: MessageReceipt;
  } | BadRequestResponse;
}
```

パスが複数形になったので、API の設計としてはむしろ自然な変更です。

hono-takibi で生成すると、ルートは次のようになります（抜粋）。
`MessageSchema` は `main.tsp` から生成したものと1文字も変わらず、ルートも `path` 以外は `postMessageRoute` と同じです。

<!-- prettier-ignore -->
```ts
export const postMessagesRoute = createRoute({
  method: 'post',
  path: '/messages',
  tags: ['Message'],
  description: 'メッセージを作る。booking API が新しい予約を通知するのに使う',
  operationId: 'createMessage',
  request: {
    body: {
      description: '作成するメッセージ',
      content: { 'application/json': { schema: MessageSchema } },
      required: true,
    },
  },
  responses: {
    201: {
      description: 'The request has succeeded and a new resource has been created as a result.',
      content: { 'application/json': { schema: MessageReceiptSchema } },
    },
    400: {
      description: '400 Bad Request：リクエストの形式や値が不正',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
  },
  security: [{}],
} as const)
```

一時ディレクトリでこの TypeSpec から生成し、雛形のハンドラに `201` と `messageid` を返す中身を書きました。

<!-- prettier-ignore -->
```ts
import type { RouteHandler } from '@hono/zod-openapi'
import { MessageReceiptSchema, type postMessagesRoute } from '#/routes'

export const postMessagesRouteHandler: RouteHandler<typeof postMessagesRoute> = async (c) => {
  c.req.valid('json')
  return c.json(MessageReceiptSchema.parse({ messageid: 1 }), 201)
}
```

この message API は、型チェックを通ります。
booking API の `makeNewBookingMessage` と `sendMessage` も、何も変わっていないので型チェックを通ります。
しかし、この message API を 4206 番で起動し、既存の Pact ファイルで `Verifier` を実行すると、次のように失敗します（色の指定を除いて抜粋）。

```text
Verifying a pact between Booking API and Message API

  Message (0s loading, 26ms verification)
    returns a response which
      has status code 201 (FAILED)
      has a matching body (OK)


Failures:

1) Verifying a pact between Booking API and Message API - Message
    1.1) has status code 201
           expected 201 but was 404

There were 1 pact failures
```

- 生成されるルートの名前は `postMessageRoute` から `postMessagesRoute` に変わる。このリポジトリのように生成ファイルを共有していれば、`src/index.ts` と `src/handlers/message.ts` の `import` が型エラーになる。しかしそれはプロバイダ自身が `import` を直せば消え（雛形を生成し直せば、ハンドラの名前も変わる）、booking API には何も伝わらない。
- booking API の `sendMessage` は、通知先を `'http://localhost:3006/message/'` という文字列で書いている。型が表すのは本文の形だけなので、コンパイラは、パスの変更に気づけない。
- Pact は、コンシューマが実際に送ったリクエスト（`POST /message/`）をプロバイダに送り直す。そのため「コンシューマが使っているパスが消えた」ことを 404 として検出できる。

### 両者の比較

| 観点                   | TypeSpec と生成された Zod スキーマ                     | コントラクトテスト（Pact）                             |
| ---------------------- | ------------------------------------------------------ | ------------------------------------------------------ |
| 何を表すか             | プロバイダが受け付ける入力と返す出力の形               | コンシューマが実際に送るリクエストと期待するレスポンス |
| 誰が書くか             | プロバイダ                                             | コンシューマ                                           |
| いつ検出するか         | 生成時と型チェック時（形）、実行時（不正な入力に 400） | コンシューマとプロバイダそれぞれのテスト実行時         |
| パスやステータスコード | ルートに書くが、相手の期待とは照合しない               | 相手の期待と照合し、実際にリクエストを送って確かめる   |
| 誰が使っているか       | わからない                                             | Pact Broker でコンシューマごとにわかる                 |

- 生成されたスキーマは、プロバイダが「受け付ける形」を守る。しかし、コンシューマがその形で送っているか、どのフィールドに依存しているかはわからない。
- 生成されたルートやスキーマを共有できるのは、同じリポジトリで同じ言語を使う場合に限られる。TypeScript 版では booking API と message API が `src/routes/index.ts` を共有している。しかし実際のマイクロサービスでは、別のチームや別の言語で作られていることが多い。
- このリポジトリでも、booking API が送る本文の型（`SendMessageInput`）は手で書いたスキーマである。生成された `MessageSchema` とは結びついていない。
- 型を共有していても、パス・ステータスコード・ヘッダーは型で守れない。9.4.2 のステータスコードの変更と、上のパスの変更はその例である。
- TypeSpec は1つの API の中を表すだけで、コンシューマが何を送っているかは知らない。パスを `/messages` に変えても、TypeSpec の上では自然な変更として通ってしまう。
- 逆に、TypeSpec から作った OpenAPI ドキュメントはコントラクトテストにも活かせる。上のスクリプトのように Pact と突き合わせれば、宣言されていないステータスコードは実行前に見つかる。

## まとめ

- Pact JVM の依存（コンシューマ用とプロバイダ用）は、`@pact-foundation/pact` の1つにまとまる。Maven のプラグインの代わりに `pact-broker` コマンドと `package.json` のスクリプトを使う。
- `@PactTestFor` と `@Pact` の設定は `new PactV3({ consumer, provider, port, dir })` に置き換わる。`builder` は `uponReceiving`、`withRequest`、`willRespondWith` になる。
- `MessagePayload` の POJO はオブジェクトリテラルになり、`toString()` で JSON にする必要はない。
- コンシューマテストは `executeTest` の中で booking API を起動する。Pact のモックサーバーを message API と同じ 3006 番で起動するので、booking API の通知がそのままモックに届く。合格すると `pacts/` に Pact ファイルが書き出される。
- `@Provider`、`@PactBroker`、`@BeforeEach`、`@TestTemplate` は、`Verifier` のオプションと `verifyProvider()` の呼び出しにまとまる。
- 9.4.2 のようにコンシューマがステータスコードを変えると、型の上では何も壊れていなくても、プロバイダテストが `expected 200 but was 201` で失敗する。
- message API のパスを `/messages` に変えても、hono-takibi の生成と型チェックは通る。既存の Pact で検証すると `expected 201 but was 404` で失敗する。
- TypeSpec と生成された Zod スキーマは「プロバイダが受け付ける形」を守り、コントラクトテストは「サービス間の約束」を守る。両者は互いの代わりになるものではなく、補い合うものである。
