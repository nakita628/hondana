---
title: "第8章 高度な Web API オートメーション（TypeScript 版）"
---

[第8章の要約](https://github.com/takibilab/tsundoku/blob/main/web-api-testing/part3/chapter08.md)に出てくる Java（Cucumber-JVM、WireMock、Spring Boot、Maven）の例を、TypeScript に置き換えて解説します。
使うのは Cucumber.js、MSW、手作りのモック、Hono（`@hono/zod-openapi`）、Vitest です。

API 側のコード（Zod スキーマと `createRoute`）は手書きしていません。
TypeSpec（`main.tsp`）から hono-takibi で生成しています（`src/routes/index.ts`）。
アプリの入口（`src/index.ts`）とハンドラ（`src/handlers/*.ts`）は、hono-takibi が出した雛形に中身を書いたものです。
テストのコードは本と同じく手書きです。

この文書で扱う例は次のとおりです。

| 節    | 本の例（Java）                                        | TypeScript 版                                                               |
| ----- | ----------------------------------------------------- | --------------------------------------------------------------------------- |
| 8.1.1 | `pom.xml` への Cucumber の追加、`RunCukesTest`        | `@cucumber/cucumber` と `cucumber.js` の設定                                |
| 8.1.1 | `BookingReports.feature`                              | `features/booking-reports.feature`（そのまま使える）                        |
| 8.1.2 | `PendingException` を投げるステップ定義               | `'pending'` を返すステップ定義                                              |
| 8.1.2 | Given/When/Then の実装と `Booking`/`Total` の POJO    | `features/step-definitions/booking-reports.steps.ts`                        |
| 8.1.3 | チェックを合格させる本番コード（本では示されない）    | TypeSpec に op を足し、雛形のハンドラ・ユースケース・domain の関数を書く    |
| 8.2   | `AuthResponse` を使う第6章のチェック                  | 本文の `token` を使う Vitest のチェック                                     |
| 8.2.1 | スタンドアローンの booking API と WireMock の依存     | テストから `startApi` で起動、`msw` の依存                                  |
| 8.2.2 | `WireMockServer` と `stubFor`                         | `setupServer` と `http.post`                                                |
| 8.2.2 | WireMock を別サーバーとして使う形                     | 生成されたルートで手作りした auth API のモック（`test/mocks/auth-mock.ts`） |
| 8.3.1 | `spring-boot-starter-test` と `maven-failsafe-plugin` | `beforeAll` での `startApi`、`package.json` と GitHub Actions               |
| 8.3.2 | `waitForApi`                                          | `test/support/wait-for-api.ts`                                              |

## 8.1 受け入れテスト駆動開発

ATDD の流れ（失敗する自動チェック → 本番コード → リファクタリング）は、TypeScript でも変わりません。
この節では、Cucumber-JVM の代わりに Cucumber.js を使います。

### 8.1.1 自動受け入れテストフレームワークのセットアップ

本の例（Java）では、`pom.xml` に Cucumber を追加します。

```xml
<dependency>
  <groupId>io.cucumber</groupId>
  <artifactId>cucumber-java</artifactId>
  <version>6.11.0</version>
</dependency>
<dependency>
  <groupId>io.cucumber</groupId>
  <artifactId>cucumber-junit</artifactId>
  <version>6.11.0</version>
</dependency>
```

TypeScript 版では、`package.json` の `devDependencies` に Cucumber.js を追加します（`package.json` から抜粋）。

```json
{
  "scripts": {
    "test:atdd": "cucumber-js"
  },
  "devDependencies": {
    "@cucumber/cucumber": "^13.3.0"
  }
}
```

- `cucumber-java` と `cucumber-junit` の2つは、`@cucumber/cucumber` の1つにまとまる。JUnit と結びつける必要がなく、`cucumber-js` コマンドがそのままテストランナーになるからである。
- ステップ定義は TypeScript で書くが、追加の設定は要らない。Cucumber.js は `.ts` のファイルを Node でそのまま読み込み、型は Node が取り除く。

本の `RunCukesTest` は次のとおりです。

```java
@RunWith(Cucumber.class)
@CucumberOptions(
    features = {"src/test/resources"}
)
public class RunCukesTest {
}
```

TypeScript 版では、プロジェクト直下の `cucumber.js` がこのクラスにあたります。

```js
export default {
  paths: ["features/**/*.feature"],
  import: ["features/**/*.ts"],
  format: ["progress"],
};
```

| Java                               | TypeScript 版                          |
| ---------------------------------- | -------------------------------------- |
| `@CucumberOptions(features = ...)` | `paths`（`.feature` ファイルの場所）   |
| `stepdefinitions` パッケージ       | `import`（ステップ定義とフックの場所） |
| `mvn clean test`                   | `pnpm test:atdd`                       |

シナリオのファイル（`features/booking-reports.feature`）は、Gherkin なので本とまったく同じです。

```gherkin
Feature: Booking reports

  Scenario: User requests total earnings of all bookings
    Given I have multiple bookings
    When I ask for a report on my total earnings
    Then I will receive a total amount based on all my bookings
```

ステップ定義がない状態で `pnpm test:atdd` を実行すると、Cucumber.js は次のようなスニペットを表示します（一時ディレクトリでステップ定義を外して実行したもの）。

```text
.UUU.

Undefined scenarios:
  1) User requests total earnings of all bookings # features/booking-reports.feature:3
       Given I have multiple bookings
       When I ask for a report on my total earnings
       Then I will receive a total amount based on all my bookings

2 hooks (2 passed)
1 scenario (1 undefined)
3 steps (3 undefined)
0m 0.003s (0m 0.001s executing your code)

You can implement missing steps with the snippets below:

Given('I have multiple bookings', function () {
  // Write code here that turns the phrase above into concrete actions
  return 'pending';
});
```

- 本の `UndefinedStepException` にあたる出力である。セットアップが正しく、失敗する自動チェックを作れる状態になっていることがわかる。
- スニペットは When と Then の分も続けて表示される（ここでは Given の分だけを示した）。
- Cucumber-JVM がメソッド名に `i_have_multiple_bookings` のような名前を生成するのに対し、Cucumber.js は無名関数を渡す形のスニペットを出す。

### 8.1.2 失敗する自動チェックの作成

本の例（Java）では、`PendingException` を投げるステップ定義をクラスにまとめます。

```java
public class BookingReportsStepDefs {
    @Given("I have multiple bookings")
    public void i_have_multiple_bookings() {
        throw new io.cucumber.java.PendingException();
    }
    // @When、@Then も同様
}
```

TypeScript 版では、`features/step-definitions/booking-reports.steps.ts` に関数としてステップ定義を登録します。
最初の段階は次のとおりです。

```ts
import { Given, Then, When } from "@cucumber/cucumber";

Given("I have multiple bookings", function () {
  return "pending";
});

When("I ask for a report on my total earnings", function () {
  return "pending";
});

Then("I will receive a total amount based on all my bookings", function () {
  return "pending";
});
```

- `@Given("...")` アノテーションは、`Given('...', 関数)` という関数呼び出しになる。フレーズでシナリオの行と結びつける点は同じである。
- `throw new PendingException()` の代わりに、文字列 `'pending'` を返すと保留扱いになる。
- クラスは要らない。ステップ間で共有する値は、モジュールのトップレベル変数（または Cucumber.js の World の `this`）に置く。

#### Given：複数の予約情報の作成

本の例（Java）は次のとおりです。

```java
@Given("I have multiple bookings")
public void i_have_multiple_bookings() {
    BookingDates dates = new BookingDates(
            LocalDate.of(2021,01, 01),
            LocalDate.of(2021,03, 01)
    );
    Booking payloadOne = new Booking(
            "Mark", "Winteringham", 200, true, dates, "Breakfast");
    Booking payloadTwo = new Booking(
            "Mark", "Winteringham", 200, true, dates, "Breakfast");

    BookingApi.postBooking(payloadOne);
    BookingApi.postBooking(payloadTwo);
}
```

TypeScript 版は次のとおりです（`features/step-definitions/booking-reports.steps.ts` から抜粋）。

```ts
import assert from "node:assert/strict";
import { Given, Then, When } from "@cucumber/cucumber";
import { PORTS } from "#/platform.ts";
import { type Booking, localDate, type Total } from "../../test/support/payloads.ts";
import { BookingApi } from "../../test/support/requests.ts";

const bookingApi = new BookingApi(`http://localhost:${PORTS.booking}`);
let totalResponse: Response;

Given("I have multiple bookings", async () => {
  const dates = { checkin: localDate(2021, 1, 1), checkout: localDate(2021, 3, 1) };

  const payloadOne: Booking = {
    firstname: "Mark",
    lastname: "Winteringham",
    totalprice: 200,
    depositpaid: true,
    bookingdates: dates,
    additionalneeds: "Breakfast",
  };
  const payloadTwo: Booking = { ...payloadOne };

  await bookingApi.postBooking(payloadOne);
  await bookingApi.postBooking(payloadTwo);
});
```

- モジュールのトップレベルの `bookingApi` と `totalResponse` が、Java 版の `BookingReportsStepDefs` のフィールドにあたる。
- `#/platform.ts` は `package.json` の `imports` に登録した別名である。相対パスの import には `.ts` までつける。Node がそのまま解決できるようにするためである。
- 本では、第8章用に `roomid` を除いて `totalprice` を加えた `Booking` クラスを新しく作る。TypeScript 版では、第6章の `Booking` 型（`test/support/payloads.ts`）で両方のフィールドを省略可能にして共用している。
- 同じ内容の予約を2つ作るので、`payloadTwo` はスプレッド構文でコピーしている。
- `BookingApi` は第6章のクラスをそのまま使い、ベース URL に `http://localhost:3000` を渡す。本の `apiUrl = "http://localhost:3000/booking/"` にあたる。
- `postBooking` は `Promise` を返すので `await` する。`await` を忘れると、予約が作られる前に次のステップへ進んでしまう。

#### When/Then：レポートの要求と合計のアサーション

本の例（Java）は次のとおりです。

```java
private Response totalResponse;

@When("I ask for a report on my total earnings")
public void i_ask_for_a_report_on_my_total_earnings() {
    totalResponse = BookingApi.getTotal();
}

@Then("I will receive a total amount based on all my bookings")
public void i_will_receive_a_total_amount_based_on_all_my_bookings() {
    int total = totalResponse.as(Total.class).getTotal();
    assertEquals(total, 400);
}
```

TypeScript 版は次のとおりです（`features/step-definitions/booking-reports.steps.ts` から抜粋）。

```ts
When("I ask for a report on my total earnings", async () => {
  totalResponse = await bookingApi.getTotal();
});

Then("I will receive a total amount based on all my bookings", async () => {
  const { total } = (await totalResponse.json()) as Total;
  assert.equal(total, 400);
});
```

`Total` の POJO は型になり、`getTotal` は第8章で `BookingApi` に追加します。
どちらも `test/support/payloads.ts` と `test/support/requests.ts` からの抜粋です。

```ts
export type Total = {
  total: number;
};
```

```ts
getTotal() {
  return fetch(`${this.apiUrl}report`)
}
```

- `private Response totalResponse` は、モジュールのトップレベル変数 `let totalResponse: Response` になる。
- Cucumber.js にはアサーションの仕組みがないので、Node.js 組み込みの `node:assert/strict` を使う。Vitest の `expect` は、Vitest のテストランナーの中で使うものである。
- 本では `assertEquals(total, 400)` と期待値と実際の値が逆になっているが、`assert.equal(実際の値, 期待値)` の順に直している。

この時点では booking API に `/booking/report` がないので、シナリオは失敗します。

| 状況                                     | 失敗の内容                                                         |
| ---------------------------------------- | ------------------------------------------------------------------ |
| booking API が起動していない（本の状況） | `fetch failed`（`ECONNREFUSED`）。本の `ConnectException` にあたる |
| booking API は起動しているがルートがない | Hono が `404 Not Found` を返し、`totalResponse.json()` が失敗する  |

TypeScript 版では、`features/support/hooks.ts` の `BeforeAll` で booking API を 3000 番ポートに起動しています。
そのため、ルートを追加する前は2つ目の失敗になります。

```ts
import { AfterAll, BeforeAll } from "@cucumber/cucumber";
import { PORTS, type Running, startApi } from "#/platform.ts";

let booking: Running;

BeforeAll(async () => {
  booking = await startApi(PORTS.booking);
});

AfterAll(async () => {
  await booking.close();
});
```

- 本の `BookingApi` は `http://localhost:3000/booking/` に向くので、booking API を 3000 番（`PORTS.booking`）で起動しておく。

### 8.1.3 自動チェックを合格させるコードの作成

本では本番コードを示しません。
TypeScript 版では、API 側のコードを TypeSpec から生成しているので、次の段階で `GET /booking/report` を追加します。

1. TypeSpec に `readBookingReport` op と `BookingReport` モデルを足す。
2. 設計をレビューして直す。
3. `pnpm generate` で `getBookingReportRoute` を生成する。hono-takibi が、`src/handlers/booking.ts` にハンドラの雛形を、`src/index.ts` にその登録を足す。
4. 雛形のハンドラに、まず固定値を返す中身を書いてシナリオを合格させる。
5. domain に純粋関数 `makeBookingReport` を、入力 `MakeBookingReportInput` と隣の `src/domain/booking.test.ts` のテストつきで足す。
6. ユースケース `readBookingReport` で `makeBookingReport` を呼び、ハンドラをそのユースケースを呼ぶ形にリファクタリングする。シナリオは合格したままにする。

この節の出力は、一時ディレクトリにプロジェクトを写して実際にこの順にたどったものです。
ポートは 4200 番台に変えています。

#### 出発点：レポートの op がない TypeSpec

足す前の TypeSpec は `examples/ch08-before-report/main.tsp` に置いてあります。
`main.tsp` から `totalprice`・`BookingReport`・`readBookingReport` を除いたものです。

この TypeSpec から生成したコードには、レポートのルートがありません。
生成されたルートは次の7つです（生成物を `grep -n "^export const .*Route"` で抜き出したもの）。

```text
219:export const getBookingActuatorHealthRoute = createRoute({
238:export const getBookingSummaryRoute = createRoute({
279:export const postBookingRoute = createRoute({
305:export const deleteBookingIdRoute = createRoute({
358:export const postAuthLoginRoute = createRoute({
389:export const postAuthValidateRoute = createRoute({
416:export const postMessageRoute = createRoute({
```

この状態で `pnpm test:atdd` を実行すると、シナリオは失敗します。

```text
...F.

Failed scenarios:
  1) User requests total earnings of all bookings # features/booking-reports.feature:3
       Then I will receive a total amount based on all my bookings # features/step-definitions/booking-reports.steps.ts:31
           SyntaxError: Unexpected non-whitespace character after JSON at position 4 (line 1 column 5)
               at parseJSONFromBytes (node:internal/deps/undici/undici:4337:19)
               at successSteps (node:internal/deps/undici/undici:6985:27)
               at readAllBytes (node:internal/deps/undici/undici:5908:13)
               at process.processTicksAndRejections (node:internal/process/task_queues:104:5)

2 hooks (2 passed)
1 scenario (1 failed)
3 steps (2 passed, 1 failed)
0m 0.028s (0m 0.022s executing your code)
```

- Hono はルートがないパスに `404 Not Found` というテキストを返す。`totalResponse.json()` はそのテキストを JSON として読めずに失敗している。
- 生成されたコードに `getBookingReportRoute` がないので、ハンドラを先に書こうとしても型チェックで止まる。一時ファイル `src/report-before.ts` で、`getBookingReportRoute` を `#/routes` から import したときのエラーは次のとおりである。

```text
src/report-before.ts(1,10): error TS2305: Module '"#/routes"' has no exported member 'getBookingReportRoute'.
```

#### TypeSpec に op を足す

`readBookingReport` op と、その応答の `BookingReport` モデルを足します。
合計する金額として、`Booking` に `totalprice` も足します。
第6章の予約には金額がないので、省略可能にします。
出発点の TypeSpec と `main.tsp` の差分は次のとおりです（`diff -u` の出力から、出発点であることを説明するコメントの差分を除いたもの）。

```diff
@@ -95,6 +92,7 @@
   roomid: 1,
   firstname: "Mark",
   lastname: "Winteringham",
+  totalprice: 200,
   depositpaid: true,
   bookingdates: #{
     checkin: plainDate.fromISO("2021-01-01"),
@@ -118,6 +116,10 @@
   @maxLength(30)
   lastname: string;

+  /** 合計金額（第8章のレポートで集計する） */
+  @minValue(0)
+  totalprice?: int32;
+
   /** デポジットを支払い済みか */
   depositpaid: boolean;

@@ -191,6 +193,13 @@
   bookings: BookingSummaryItemList;
 }

+/** すべての予約の合計金額 */
+@example(#{ total: 400 })
+model BookingReport {
+  /** 合計金額 */
+  total: int32;
+}
+
 /** API の稼働状況の値 */
 enum HealthStatus {
   /** 稼働中 */
@@ -225,6 +234,13 @@
     @query @example(1) roomid: RoomId,
   ): BookingSummary | BadRequestResponse;

+  /** すべての予約の合計金額を返す。第8章の受け入れテスト駆動開発で追加する */
+  @useAuth(NoAuth)
+  @get
+  @route("/report")
+  @operationId("readBookingReport")
+  op readBookingReport(): BookingReport | BadRequestResponse;
+
   /** 予約を作る。宿泊客が使うので認証はいらない */
   @useAuth(NoAuth)
   @post
```

#### 設計をレビューして直す

最初から上の形で書けるとは限りません。
たとえば Java の `BookingApi.getTotal()` と `Total` クラスに引きずられて、次のような下書きを書いたとします。

```tsp
/** すべての予約の合計金額 */
model Total {
  /** 合計金額 */
  total: int32;
}
```

```tsp
  /** すべての予約の合計金額を返す。第8章の受け入れテスト駆動開発で追加する */
  @useAuth(NoAuth)
  @get
  @route("/getReport")
  op report(): Total;
```

この下書きを `main.tsp` のほかの op と見比べると、次の問題があります。

- パスの `getReport` は、小文字のケバブケースになっていない。
- パスに `get` という動詞が入っている。パスにはリソースの名前を書き、「取得する」という動作は HTTP メソッドの GET で表す。
- エラーの応答を宣言していない。ほかの op はどれも `BadRequestResponse` などを宣言している。
- `@operationId` がない。生成されるルートの `operationId` が決まらない。
- モデル `Total` に `@example` がない。OpenAPI ドキュメントと生成されたスキーマに例が載らない。
- `Total` という名前では、何の合計かがわからない。

これを次のように直したものが、上の差分です。

- パスは動詞を含まない `/report` にする。
- エラーの応答として `BadRequestResponse` を足す。本文は、ほかの op と同じ `ErrorBody` になる。
- `@operationId("readBookingReport")` をつけ、モデルにはモデル単位の `@example(#{ total: 400 })` をつける。
- モデルの名前は、何の合計かがわかる `BookingReport` にする。

#### pnpm generate でルートとハンドラの雛形を生成する

`pnpm generate` を実行すると、`src/routes/index.ts` に次のスキーマとルートが加わります（生成前と後の差分から抜粋）。

<!-- prettier-ignore -->
```ts
export const BookingReportSchema = z
  .object({ total: z.int32().openapi({ description: '合計金額' }) })
  .readonly()
  .openapi({ required: ['total'], description: 'すべての予約の合計金額', example: { total: 400 } })
  .openapi('BookingReport')
```

<!-- prettier-ignore -->
```ts
export const getBookingReportRoute = createRoute({
  method: 'get',
  path: '/booking/report',
  tags: ['Booking'],
  description: 'すべての予約の合計金額を返す。第8章の受け入れテスト駆動開発で追加する',
  operationId: 'readBookingReport',
  responses: {
    200: {
      description: 'The request has succeeded.',
      content: { 'application/json': { schema: BookingReportSchema } },
    },
    400: {
      description: '400 Bad Request：リクエストの形式や値が不正',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
  },
  security: [{}],
} as const)
```

`BookingSchema` には、`totalprice` が次のように加わります。

<!-- prettier-ignore -->
```ts
    totalprice: z
      .int32()
      .min(0)
      .exactOptional()
      .openapi({ description: '合計金額（第8章のレポートで集計する）' }),
```

- `BookingReportSchema` も export される（`exportSchemas: true`）。ハンドラは、このスキーマで応答を `parse` してから返す。

`template: { routeHandler: true }` にしているので、同じ `pnpm generate` が雛形も更新します。
`src/handlers/booking.ts` には、中身が空のハンドラが末尾に足されます（生成前と後の `diff -u` から抜粋）。

<!-- prettier-ignore -->
```diff
@@ -5,6 +5,7 @@
   BookingSummarySchema,
   deleteBookingIdRoute,
   getBookingActuatorHealthRoute,
+  getBookingReportRoute,
   getBookingSummaryRoute,
   HealthSchema,
   postBookingRoute,
@@ -127,3 +128,7 @@
     },
   )
 }
+
+export const getBookingReportRouteHandler: RouteHandler<typeof getBookingReportRoute> = async (
+  c,
+) => {}
```

`src/index.ts` には、ルートとハンドラの import と登録が足されます。

<!-- prettier-ignore -->
```diff
@@ -3,6 +3,7 @@
   ApiKeyAuthSecurityScheme,
   deleteBookingIdRoute,
   getBookingActuatorHealthRoute,
+  getBookingReportRoute,
   getBookingSummaryRoute,
   postAuthLoginRoute,
   postAuthValidateRoute,
@@ -12,6 +13,7 @@
 import {
   deleteBookingIdRouteHandler,
   getBookingActuatorHealthRouteHandler,
+  getBookingReportRouteHandler,
   getBookingSummaryRouteHandler,
   postAuthLoginRouteHandler,
   postAuthValidateRouteHandler,
@@ -33,6 +35,7 @@
 export const api = app
   .openapi(getBookingActuatorHealthRoute, getBookingActuatorHealthRouteHandler)
   .openapi(getBookingSummaryRoute, getBookingSummaryRouteHandler)
+  .openapi(getBookingReportRoute, getBookingReportRouteHandler)
   .openapi(postBookingRoute, postBookingRouteHandler)
   .openapi(deleteBookingIdRoute, deleteBookingIdRouteHandler)
   .openapi(postAuthLoginRoute, postAuthLoginRouteHandler)
```

- すでに中身を書いたハンドラ（`deleteBookingIdRouteHandler` など）と、入口に書き足した `defaultHook` などは、そのまま残る。足されるのは、新しい op のハンドラとその登録だけである。
- 雛形の中身は空（`{}`）なので、このままでは型チェックを通らない。応答を返していないからである。

```text
src/handlers/booking.ts(132,14): error TS2322: Type '(c: Context<Env, "/booking/report", {}>) => Promise<void>' is not assignable to type 'RouteHandler<{ readonly method: "get"; readonly path: "/booking/report"; readonly tags: ["Booking"]; readonly description: "すべての予約の合計金額を返す。第8章の受け入れテスト駆動開発で追加する"; readonly operationId: "readBookingReport"; readonly responses: { ...; }; readonly secur...'.
  Type 'Promise<void>' is not assignable to type 'MaybePromise<RouteConfigToTypedResponse<{ readonly method: "get"; readonly path: "/booking/report"; readonly tags: ["Booking"]; readonly description: "すべての予約の合計金額を返す。第8章の受け入れテスト駆動開発で追加する"; readonly operationId: "readBookingReport"; readonly response...'.
    Type 'Promise<void>' is not assignable to type 'Promise<RouteConfigToTypedResponse<{ readonly method: "get"; readonly path: "/booking/report"; readonly tags: ["Booking"]; readonly description: "すべての予約の合計金額を返す。第8章の受け入れテスト駆動開発で追加する"; readonly operationId: "readBookingReport"; readonly responses: { ...'.
      Type 'void' is not assignable to type 'RouteConfigToTypedResponse<{ readonly method: "get"; readonly path: "/booking/report"; readonly tags: ["Booking"]; readonly description: "すべての予約の合計金額を返す。第8章の受け入れテスト駆動開発で追加する"; readonly operationId: "readBookingReport"; readonly responses: { ...; }; ...'.
```

- `pnpm lint` も、雛形のハンドラに TSDoc と mermaid のシーケンス図がないことを指摘する。ルールは `custom/require-tsdoc` と `custom/require-sequence-diagram` である。TSDoc は、ハンドラを書き終えたところで足す。

#### 雛形のハンドラに中身を書く

TDD と同じく、最初はチェックに合格する最小限のコードでも構いません。
固定値を返すだけの、まだ本物ではない実装です。
正常系の応答は、ほかのハンドラと同じく生成された `BookingReportSchema` の `parse` を通します（import に `BookingReportSchema` も足す）。

<!-- prettier-ignore -->
```ts
export const getBookingReportRouteHandler: RouteHandler<typeof getBookingReportRoute> = async (c) =>
  c.json(BookingReportSchema.parse({ total: 400 }), 200)
```

このハンドラで同じシナリオを実行した結果は次のとおりです。

```text
.....

2 hooks (2 passed)
1 scenario (1 passed)
3 steps (3 passed)
0m 0.028s (0m 0.023s executing your code)
```

ハンドラが違う形の本文を返すと、型チェックで止まります。
`c.json({ sum: 400 }, 200)` と書いたときのエラーは次のとおりです。

```text
src/handlers/booking.ts(134,3): error TS2322: Type 'Promise<JSONRespondReturn<{ sum: number; }, 200>>' is not assignable to type 'MaybePromise<RouteConfigToTypedResponse<{ readonly method: "get"; readonly path: "/booking/report"; readonly tags: ["Booking"]; readonly description: "すべての予約の合計金額を返す。第8章の受け入れテスト駆動開発で追加する"; readonly operationId: "readBookingReport"; readonly response...'.
  Type 'Promise<JSONRespondReturn<{ sum: number; }, 200>>' is not assignable to type 'Promise<RouteConfigToTypedResponse<{ readonly method: "get"; readonly path: "/booking/report"; readonly tags: ["Booking"]; readonly description: "すべての予約の合計金額を返す。第8章の受け入れテスト駆動開発で追加する"; readonly operationId: "readBookingReport"; readonly responses: { ...'.
    Type 'JSONRespondReturn<{ sum: number; }, 200>' is not assignable to type 'RouteConfigToTypedResponse<{ readonly method: "get"; readonly path: "/booking/report"; readonly tags: ["Booking"]; readonly description: "すべての予約の合計金額を返す。第8章の受け入れテスト駆動開発で追加する"; readonly operationId: "readBookingReport"; readonly responses: { ...; }; ...'.
      Type 'JSONRespondReturn<{ sum: number; }, 200>' is not assignable to type 'TypedResponse<{ readonly total: number; }, 200, "json">'.
        Types of property '_data' are incompatible.
          Property 'total' is missing in type '{ sum: number; }' but required in type '{ readonly total: number; }'.
```

#### domain に純粋関数 makeBookingReport を足す

シナリオが合格したら、本物の集計を作ります。
合計の求め方は判断と組み立てなので、入出力を使わない純粋関数 `makeBookingReport` として `src/domain/booking.ts` に置きます。

まず、テストを先に書きます（`src/domain/booking.test.ts` から抜粋）。
テストは domain の隣に置き、入力は `MakeBookingReportInput.parse(...)` で作ります。

<!-- prettier-ignore -->
```ts
describe('makeBookingReport', () => {
  test('合計金額を足し合わせる。totalprice がない予約は 0 として数える', () => {
    const input = MakeBookingReportInput.parse({
      bookings: [{ totalprice: 200 }, { totalprice: 200 }, {}],
    })
    expect(makeBookingReport(input)).toEqual({ total: 400 })
  })

  test('予約がなければ 0', () => {
    expect(makeBookingReport(MakeBookingReportInput.parse({ bookings: [] }))).toEqual({ total: 0 })
  })
})
```

`MakeBookingReportInput` は、ファイルの冒頭にある「`meta` の `example` が入力の形に合う」テストの対象にも加えます。

<!-- prettier-ignore -->
```ts
describe('***Input の例', () => {
  test.each([
    IsValidStayInput,
    MakeBookingSummaryInput,
    MakeBookingReportInput,
    MakeGuestNameInput,
  ])('meta の example が入力の形に合う', (Input) => {
    expect(() => Input.parse(Input.meta()?.example)).not.toThrow()
  })
})
```

`makeBookingReport` がまだないので、型チェックとテストは失敗します。

```text
src/domain/booking.test.ts(6,3): error TS2305: Module '"./booking.ts"' has no exported member 'MakeBookingReportInput'.
src/domain/booking.test.ts(9,3): error TS2305: Module '"./booking.ts"' has no exported member 'makeBookingReport'.
```

```text
 ❯ src/domain/booking.test.ts (11 tests | 3 failed) 8ms
     × meta の example が入力の形に合う 3ms
     × 合計金額を足し合わせる。totalprice がない予約は 0 として数える 0ms
     × 予約がなければ 0 0ms
```

入力 `MakeBookingReportInput` を定義し、`makeBookingReport` を書きます（`src/domain/booking.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
export const MakeBookingReportInput = z
  .object({
    bookings: z
      .array(
        z
          .object({
            totalprice: z
              .int32()
              .min(0)
              .exactOptional()
              .meta({ description: '合計金額', example: 200 }),
          })
          .readonly()
          .meta({ description: '予約のうち、金額', example: { totalprice: 200 } }),
      )
      .readonly()
      .meta({ description: '保存されているすべての予約', example: [{ totalprice: 200 }] }),
  })
  .readonly()
  .meta({
    description: '合計金額を求める入力',
    example: { bookings: [{ totalprice: 200 }, { totalprice: 200 }] },
  })

/**
 * すべての予約の合計金額を求める（第8章の受け入れテスト駆動開発で追加）。
 * 金額のない予約は 0 として数える。
 *
 * @param input.bookings - 保存されているすべての予約（金額）
 * @returns 合計金額
 * @example
 * makeBookingReport({ bookings: [{ totalprice: 200 }, { totalprice: 200 }, {}] }) // { total: 400 }
 */
export function makeBookingReport(input: z.infer<typeof MakeBookingReportInput>) {
  return {
    total: input.bookings.reduce((sum, booking) => sum + (booking.totalprice ?? 0), 0),
  } as const
}
```

`vitest run src/domain/booking.test.ts` の結果は次のとおりです（`makeBookingReport` の部分を抜粋）。

```text
 ✓ src/domain/booking.test.ts > makeBookingReport > 合計金額を足し合わせる。totalprice がない予約は 0 として数える 0ms
 ✓ src/domain/booking.test.ts > makeBookingReport > 予約がなければ 0 0ms
 Test Files  1 passed (1)
      Tests  11 passed (11)
```

- `makeBookingReport` は、保存先と HTTP のどちらも知らない。予約の配列を受け取り、合計を返すだけである。そのため、サーバーを起動せずに値だけで確かめられる。
- 入力は `MakeBookingReportInput` として1つのオブジェクトで受け取る。項目は、この関数が読む `totalprice` だけにしている。予約のほかの項目を持っていても、そのまま渡せる。
- 戻り値の型は書かず、返すリテラルに `as const` をつけている。型は `{ readonly total: number }` と推論され、生成された `BookingReportSchema` の形と合う。
- TSDoc の `@param`・`@returns`・`@example` は、`pnpm lint` が domain の関数に求めるものである。

#### 本物の集計にリファクタリングする

最後に、ユースケース `readBookingReport` で `makeBookingReport` を呼び、ハンドラはそのユースケースを呼ぶようにします。
保存先から予約を読むのは services の `listBookings`、合計を求めるのは domain の `makeBookingReport` です。
ユースケースはその順番だけを決めます（`src/usecases/booking.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
export const ReadBookingReportInput = z
  .object({})
  .readonly()
  .meta({ description: 'すべての予約の合計金額を読む入力（項目はない）', example: {} })

/**
 * すべての予約の合計金額を読む（第8章の受け入れテスト駆動開発で追加）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant S as BookingService
 *   participant D as BookingDomain
 *   U->>S: listBookings
 *   S-->>U: すべての予約
 *   U->>D: makeBookingReport
 *   D-->>U: 合計金額
 * ```
 *
 * @param input.（なし） - 項目はない。{} を渡す
 * @returns すべての予約の合計金額
 */
export function readBookingReport(input: z.infer<typeof ReadBookingReportInput>) {
  void input
  return BookingDomain.makeBookingReport({ bookings: BookingService.listBookings({}) })
}
```

ハンドラは次のとおりです（`src/handlers/booking.ts` から抜粋）。
固定値の代わりにユースケースを呼び、TSDoc とシーケンス図を足しています。

<!-- prettier-ignore -->
```ts
/**
 * `GET /booking/report` ハンドラ。すべての予約の合計金額を返す（第8章の受け入れテスト駆動開発）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as Client
 *   participant H as Handler
 *   participant U as UseCase
 *   C->>H: GET /booking/report
 *   H->>U: readBookingReport
 *   U-->>H: 合計金額
 *   H-->>C: 200 BookingReport
 * ```
 */
export const getBookingReportRouteHandler: RouteHandler<typeof getBookingReportRoute> = async (c) =>
  c.json(BookingReportSchema.parse(BookingUseCase.readBookingReport({})), 200)
```

- 予約を保存するときに `totalprice` を落とさないよう、`totalprice` を足している。足した先は、ユースケースの `CreateBookingInput` と services の `AddBookingInput` である。
- この時点で `pnpm typecheck` と `pnpm lint` はどちらもエラーなしになる。一時ディレクトリの `src/` は、リポジトリの `src/` と同じ内容になった。

同じシナリオを実行した結果は次のとおりです。

```text
.....

2 hooks (2 passed)
1 scenario (1 passed)
3 steps (3 passed)
0m 0.031s (0m 0.025s executing your code)
```

- ハンドラの戻り値は、生成された `getBookingReportRoute` の 200 の応答に縛られる。`makeBookingReport` の戻り値が `{ total: number }` の形からずれれば、ハンドラが型チェックで止まる。実行時には `BookingReportSchema.parse` も形を確かめる。
- 予約は services の保存先（`src/services/stores.ts`）から読む。保存先はプロセスに1つなので、`pnpm test:atdd` を実行するたびに空の状態から始まる。ただし、シナリオを増やして同じプロセスで予約を作ると、合計に前のシナリオの予約が含まれる点に注意する。
- 同じ TypeSpec から OpenAPI ドキュメント（`/doc`）にも `/booking/report` が載る。第4章の API 設計テストで使うドキュメントが実装とずれない。
- `pnpm test:atdd` を実行すると、2件の予約（各 200）の合計 400 が返り、シナリオが合格する。
- 合格したシナリオは、`package.json` の `test:ch08` に含めてほかのチェックと一緒にパイプラインで実行する。domain のテストは `test:unit` に入る。

```json
{
  "scripts": {
    "test:unit": "vitest run src test/unit",
    "test:ch08": "vitest run test/ch08 && pnpm test:atdd",
    "test:atdd": "cucumber-js"
  }
}
```

> [!NOTE]
> **TypeSpec と生成されたスキーマは受け入れテストの代わりにならない**
>
> TypeSpec と、そこから生成された `BookingReportSchema` が保証するのは「`total` が int32 の整数である」という形だけです。
> 「すべての予約の合計である」というビジネス上の意味は、TypeSpec では表せません。
> 最小限の実装 `c.json(BookingReportSchema.parse({ total: 400 }), 200)` が型チェックを通るのはそのためです。
> 意味を確かめるのは、domain の `makeBookingReport` の単体テストと、ビジネスサイドとの対話から生まれたシナリオです。
> 単体テストは計算が正しいかを、シナリオは API として期待どおりに振る舞うかを確かめます。

### 8.1.4 注意すべき罠

この節にはコード例がありません。

- 「独断専行」と「何でも自動化」の罠は、Cucumber.js を使っても同じように起きる。
- TypeSpec で表せる入力の検証（文字数や日付の形式など）を、すべて Gherkin のシナリオにする必要はない。それらは生成された Zod スキーマが検証するので、第6章の自動チェックで確かめれば十分である。

## 8.2 Web API のモッキング

本では、第6章のチェックをもう一度取り上げます。
ここでは `AuthResponse` を使い、Cookie ではなくレスポンスボディからトークンを取り出しています。

```java
AuthResponse authResponse = AuthApi.postAuth(auth).as(AuthResponse.class);

Response deleteResponse = BookingApi.deleteBooking(
        createdBookingResponse.getBookingid(),
        authResponse.getToken());
```

TypeScript 版は次のようになります。
TypeScript 版の auth API は、トークンを本文と Cookie の両方で返すので、どちらの書き方でも動きます。

```ts
test("deleteBookingReturns202", async () => {
  const bookingResponse = await bookingApi.postBooking(payload);
  const createdBookingResponse = (await bookingResponse.json()) as BookingResponse;

  const authResponse = (await (
    await authApi.postAuth({ username: "admin", password: "password" })
  ).json()) as AuthResponse;

  const deleteResponse = await bookingApi.deleteBooking(
    createdBookingResponse.bookingid,
    authResponse.token,
  );

  expect(deleteResponse.status).toBe(202);
});
```

- このチェックは、booking API の削除が auth API の `/auth/validate` に依存している（図8-1）。
- TypeScript 版では、services の `requestTokenValidation` が auth API（3004 番）の `/auth/validate` に問い合わせる。auth API が落ちていればこの `fetch` が失敗する。その結果、booking API とは関係のない理由でチェックが失敗する。

### 8.2.1 セットアップ

#### booking API のセットアップ

本では、chapter-8 フォルダからスタンドアローン版の booking API をダウンロードし、IDE で起動します。
TypeScript 版では、テストの `beforeAll` から booking API だけを起動します。
auth API は起動しないので、3004 番ポートは空いたままです。

```ts
beforeAll(async () => {
  booking = await startApi(PORTS.booking);
  bookingApi = new BookingApi(booking.url);
});
```

#### 新しいオートメーションコードのセットアップ

本の例（Java）では、auth API の呼び出しを取り除き、トークンに `abc123` をハードコードしたチェックを追加します。

```java
Response deleteResponse = BookingApi.deleteBooking(
        createdBookingResponse.getBookingid(),
        "abc123");

assertEquals(202, deleteResponse.getStatusCode());
```

TypeScript 版の最初の段階は次のとおりです。

```ts
test("deleteBookingReturns202WithMocks", async () => {
  const bookingResponse = await bookingApi.postBooking(payload);
  const createdBookingResponse = (await bookingResponse.json()) as BookingResponse;

  const deleteResponse = await bookingApi.deleteBooking(createdBookingResponse.bookingid, "abc123");

  expect(deleteResponse.status).toBe(202);
});
```

- この段階では、booking API が 3004 番ポートに接続できず、`requestTokenValidation` の `fetch` が reject される。`requestTokenValidation` はそれを例外にせず、失敗 `AuthUnavailable` として返す。ハンドラはそれを 503 にするので、チェックは `expected 503 to be 202` で失敗する。
- この 503 の本文は `{ "errors": ["auth API is unavailable"] }`（`ErrorBody`）である。`main.tsp` の `deleteBooking` が `ServiceUnavailableResponse` を宣言しているとおりの応答になる。第6章の 6.3.3 で見た失敗の型とハンドラの `switch` による。

実際に、このチェックを一時ディレクトリに写し、ポートを 4200 番台に変えて実行した結果は次のとおりです（抜粋）。

```text
AssertionError: expected 503 to be 202 // Object.is equality

- Expected
+ Received

- 202
+ 503
```

- 仮に auth API が起動していても、`abc123` が有効なトークンでないため 403 で失敗する。

本では `pom.xml` に WireMock を追加します。

```xml
<dependency>
  <groupId>com.github.tomakehurst</groupId>
  <artifactId>wiremock-jre8</artifactId>
  <version>2.30.1</version>
  <scope>test</scope>
</dependency>
```

TypeScript 版では、代わりに MSW を `devDependencies` に追加します（`package.json` から抜粋）。

```json
{
  "devDependencies": {
    "msw": "^3.0.5"
  }
}
```

### 8.2.2 モックを使ったチェックコードの作成

#### BookingAPI の apiUrl

本では、`apiUrl` を `http://localhost:3000/booking/` に書き換えます。
TypeScript 版の `BookingApi` はベース URL をコンストラクタで受け取るので、コードの書き換えは要りません。
テストが起動した booking API の URL（`booking.url`）を渡すだけです。

#### WireMock のセットアップ

本の例（Java）は次のとおりです。

```java
private static WireMockServer authMock;

@BeforeAll
public static void setupMock(){
    authMock = new WireMockServer(options().port(3004));
    authMock.start();
}

@AfterAll
public static void killMock(){
    authMock.stop();
}
```

TypeScript 版は次のとおりです（`test/ch08/booking-api-with-mocks.it.test.ts` から抜粋）。
`WireMockServer` にあたるのが、MSW の `setupServer()` です。

```ts
const authUrl = `http://localhost:${PORTS.auth}`;

const authMock = setupServer();

let booking: Running;
let bookingApi: BookingApi;

beforeAll(async () => {
  authMock.listen({ onUnhandledFrame: "bypass" });
  booking = await startApi(PORTS.booking);
  await waitForApi(`${booking.url}/booking/actuator/health`, 20);
  bookingApi = new BookingApi(booking.url);
});

afterEach(() => authMock.resetHandlers());

afterAll(async () => {
  authMock.close();
  await booking.close();
});
```

- `authMock.start()` は `authMock.listen()`、`authMock.stop()` は `authMock.close()` にあたる。
- `onUnhandledFrame: 'bypass'` は、モックを定義していないリクエストをそのまま本物のネットワークに流す設定である。テストから booking API への `fetch` も同じプロセスで横取りの対象になるので、この設定が必要になる。
- `afterEach` の `resetHandlers()` で、チェックごとに追加したモックを片づける。チェック間でモックの設定が漏れない。
- `waitForApi` は 8.3.2 で取り上げる。

> [!NOTE]
> **WireMock と MSW の違い**
>
> WireMock は 3004 番ポートで本物の HTTP サーバーを起動します。
> MSW はポートを開かず、同じ Node.js プロセスの中で `fetch` などのリクエストを横取りします。
> TypeScript 版では booking API をテストと同じプロセスで起動しているので、booking API から auth API への `fetch` も MSW で横取りできます。
>
> 本のように booking API を別プロセス（スタンドアローン版や Docker）で動かす場合、MSW は使えません。
> そのときは、本物の HTTP サーバーとしてモックを立てます。
> TypeScript 版では、生成されたルートにハンドラを付けてモックを手作りします（8.2.2 の最後の「手作りのモックサーバー」）。

#### モックのエンドポイントの作成

本の例（Java）は次のとおりです。

```java
authMock.stubFor(post("/auth/validate")
            .withRequestBody(equalToJson("{ \"token\": \"abc123\" }"))
            .willReturn(aResponse().withStatus(200)));
```

TypeScript 版は次のとおりです。
本文が一致しないときは、WireMock と同じく 404 を返します。

```ts
authMock.use(
  http.post(`${authUrl}/auth/validate`, async ({ request }) => {
    const body = (await request.json()) as { token?: string };
    return body.token === "abc123"
      ? new HttpResponse(null, { status: 200 })
      : new HttpResponse(null, { status: 404 });
  }),
);
```

| WireMock                                  | MSW                                       | 内容                                           |
| ----------------------------------------- | ----------------------------------------- | ---------------------------------------------- |
| `authMock.stubFor`                        | `authMock.use`                            | チェックの中でモックのエンドポイントを追加する |
| `post("/auth/validate")`                  | `http.post(url, resolver)`                | POST のパスを指定する。MSW では URL 全体を書く |
| `withRequestBody(equalToJson(...))`       | `await request.json()` を比べる           | リクエストボディの条件を指定する               |
| `willReturn(aResponse().withStatus(200))` | `new HttpResponse(null, { status: 200 })` | 条件に一致したときのレスポンスを返す           |

- MSW には `equalToJson` のようなマッチャーがないので、ハンドラの中でボディを読み、自分で比べる。
- WireMock は、スタブに一致しないリクエストへ 404 を返す。その振る舞いを再現するため、トークンが違うときは 404 を返している。domain の `isTokenAccepted` は 200 以外を無効なトークンとして扱うので、削除は 403 になる。本文は `{ "errors": ["token is missing or invalid"] }` である。

完成したチェックは次のとおりです（`test/ch08/booking-api-with-mocks.it.test.ts` から抜粋）。

```ts
describe('BookingApiIT（モックを使ったチェック）', () => {
  test('deleteBookingReturns202WithMocks', async () => {
    authMock.use(
      http.post(`${authUrl}/auth/validate`, async ({ request }) => {
        const body = (await request.json()) as { token?: string }
        return body.token === 'abc123'
          ? new HttpResponse(null, { status: 200 })
          : new HttpResponse(null, { status: 404 })
      }),
    )

    const bookingResponse = await bookingApi.postBooking(payload)
    const createdBookingResponse = (await bookingResponse.json()) as BookingResponse

    const deleteResponse = await bookingApi.deleteBooking(
      createdBookingResponse.bookingid,
      'abc123',
    )

    expect(deleteResponse.status).toBe(202)
  })
```

同じ `describe` には、本にない次のチェックも入れています。
モックの応答を変えるだけで、auth API がトークンを拒否したときの振る舞いを確かめられます。

```ts
  test('deleteBookingReturns403WhenAuthRejects', async () => {
    authMock.use(
      http.post(`${authUrl}/auth/validate`, () => new HttpResponse(null, { status: 403 })),
    )

    const bookingResponse = await bookingApi.postBooking(payload)
    const createdBookingResponse = (await bookingResponse.json()) as BookingResponse

    const deleteResponse = await bookingApi.deleteBooking(
      createdBookingResponse.bookingid,
      'abc123',
    )

    expect(deleteResponse.status).toBe(403)
  })
})
```

- 本物の auth API では、「トークンを拒否する」状態を作るのに手間がかかる。モックなら1行で作れる。
- モックが返すのはステータスコードだけなので、booking API が auth API の応答をどう扱うかに焦点を絞ってチェックできる。
- auth API の 403 の本文がどんな形でも、booking API は自分の `ErrorBody` を返す。本文は `{ "errors": ["token is missing or invalid"] }` である。
- このチェックはステータスコードだけを見ている。本文まで確かめるなら次の「手作りのモックサーバー」の例のように `toEqual` で比べる。

#### 手作りのモックサーバー

本の WireMock は、3004 番ポートで本物の HTTP サーバーとして動きます。
TypeScript 版でも同じ形にしたいときは、auth API のモックを Hono で手作りし、別のサーバーとして起動します（`test/mocks/auth-mock.ts`）。
WireMock や MSW のような追加の依存は要りません。

```ts
import { OpenAPIHono, type z } from "@hono/zod-openapi";
import { z as zod } from "zod";
import { postAuthLoginRoute, postAuthValidateRoute } from "#/routes";

type Token = z.infer<
  (typeof postAuthValidateRoute)["request"]["body"]["content"]["application/json"]["schema"]
>;

export type AuthMockStubs = {
  validTokens: readonly string[];
  loginToken: string;
};

export type ReceivedRequest = {
  method: string;
  path: string;
  body: unknown;
};

const defaultStubs: AuthMockStubs = { validTokens: ["abc123"], loginToken: "abc123" };

export const createAuthMock = (initial: Partial<AuthMockStubs> = {}) => {
  let stubs: AuthMockStubs = { ...defaultStubs, ...initial };
  const received: ReceivedRequest[] = [];

  const app = new OpenAPIHono({
    strict: false,
    defaultHook: (result, c) => {
      if (result.success) return undefined;
      return c.json(
        { errors: result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) },
        400,
      );
    },
  })
    .openapi(postAuthLoginRoute, (c) => {
      received.push({ method: "POST", path: c.req.path, body: c.req.valid("json") });
      return c.json({ token: zod.string().brand<"AuthToken">().parse(stubs.loginToken) }, 200);
    })
    .openapi(postAuthValidateRoute, (c) => {
      const body: Token = c.req.valid("json");
      received.push({ method: "POST", path: c.req.path, body });
      return stubs.validTokens.includes(body.token)
        ? c.body(null, 200)
        : c.json({ errors: ["token is invalid"] }, 403);
    });

  return {
    app,
    received,
    stub: (next: Partial<AuthMockStubs>) => {
      stubs = { ...stubs, ...next };
    },
    reset: () => {
      stubs = { ...defaultStubs, ...initial };
      received.length = 0;
    },
  };
};
```

- 生成された `postAuthLoginRoute` と `postAuthValidateRoute` にハンドラを付けている。本物の auth API（`src/handlers/auth.ts`）と同じルートなので、パスとリクエスト本文の検証は本物と同じになる。
- `validTokens` は、`POST /auth/validate` が 200 を返すトークンである。それ以外のトークンには 403 を返す。`loginToken` は、`POST /auth/login` が返すトークンである。
- トークンは `main.tsp` の `x-brand` でブランド型（`AuthToken`）になっている。テストが決めたただの文字列をそのまま返すと型エラーになるので、`zod.string().brand<'AuthToken'>().parse(...)` で型を付けて返している。
- `new OpenAPIHono` のオプション（`strict: false` と `defaultHook`）は、`src/index.ts` と同じものをインラインで書いている。そのため、不正な本文への 400 も本物と同じ `ErrorBody` の形になる。末尾スラッシュつきのパス（`/auth/validate/`）も受け付ける。
- 応答の値はテストが `stub()` で決める（WireMock の `stubFor` にあたる）。faker のような乱数は使わないので、同じチェックは毎回同じ応答を受け取る。
- 受け取ったリクエストは `received` に記録する（WireMock の `verify` にあたる）。booking API がモックに何を送ったかを、チェックの中で確かめられる。`reset()` は、応答と記録を初期状態に戻す。

WireMock の書き方との対応は次のとおりです。

| WireMock                                                                      | 手作りのモック                             | 内容                                   |
| ----------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------- |
| `new WireMockServer(options().port(3004))` と `start()`                       | `start(authMock.app, PORTS.auth)`          | 3004 番ポートでモックを起動する        |
| `authMock.stop()`                                                             | `auth.close()`                             | モックを止める                         |
| `authMock.stubFor(post("/auth/validate")...)`                                 | `authMock.stub({ ... })`                   | チェックの中でモックの応答を決める     |
| `withRequestBody(equalToJson("{ \"token\": \"abc123\" }"))`                   | `validTokens: ["abc123"]`                  | どの本文に 200 を返すかを決める        |
| `willReturn(aResponse().withStatus(200))`                                     | ハンドラの `c.body(null, 200)`             | 条件に一致したときの応答               |
| `verify(postRequestedFor(urlEqualTo("/auth/validate")).withRequestBody(...))` | `expect(authMock.received).toEqual([...])` | モックが受け取ったリクエストを確かめる |
| `authMock.resetAll()`                                                         | `authMock.reset()`                         | スタブと記録をチェックごとに片づける   |

- 本は `verify` を使わないが、WireMock には受け取ったリクエストを確かめる `verify` がある。手作りのモックでは `received` の配列を `toEqual` で比べる。
- WireMock は、スタブに一致しない本文への応答として 404 を返す。手作りのモックは、TypeSpec で宣言した 403（`ErrorBody`）を返す。booking API は 200 以外を無効なトークンとして扱うので、どちらでも削除は 403 になる。

型チェックで守られる範囲は、2つのルートで違います。

- `/auth/login` は、すべての応答が本文を持つ。`{ token: ... }` 以外の形を返すと、型エラーになる。
- `/auth/validate` は、本文のない 200 を含む。そのため `@hono/zod-openapi` が戻り値を検査せず、403 の本文を違う形にしても、宣言にないステータスを返しても、型チェックを通る。第6章の `deleteBookingIdRoute`（本文のない 202）と同じである。
- そのため、403 の本文の形は実際にリクエストを送って確かめる。

このモックを起動し、`curl` でリクエストした結果は次のとおりです（日付などのヘッダーは省略）。
auth API の代わりにするなら 3004 番で起動しますが、ここではほかのプロセスとぶつからないよう 4204 番で起動して確かめました。
起動に使ったのは、一時ディレクトリに置いた次のスクリプトです（`node` で実行）。

```ts
import { start } from "#/platform.ts";
import { createAuthMock } from "../test/mocks/auth-mock.ts";

const authMock = createAuthMock();
const running = await start(authMock.app, 4204);
console.info(`auth mock listening on ${running.url}`);
```

<!-- prettier-ignore -->
```text
$ curl -si -X POST http://localhost:4204/auth/validate -H 'Content-Type: application/json' -d '{"token":"abc123"}'
HTTP/1.1 200 OK

$ curl -si -X POST http://localhost:4204/auth/validate -H 'Content-Type: application/json' -d '{"token":"xyz789"}'
HTTP/1.1 403 Forbidden
Content-Type: application/json

{"errors":["token is invalid"]}

$ curl -si -X POST http://localhost:4204/auth/login -H 'Content-Type: application/json' -d '{"username":"admin","password":"password"}'
HTTP/1.1 200 OK
Content-Type: application/json

{"token":"abc123"}

$ curl -si -X POST http://localhost:4204/auth/validate -H 'Content-Type: application/json' -d '{}'
HTTP/1.1 400 Bad Request
Content-Type: application/json

{"errors":["token: Invalid input: expected string, received undefined"]}

$ curl -si -X POST http://localhost:4204/auth/validate/ -H 'Content-Type: application/json' -d '{"token":"abc123"}'
HTTP/1.1 200 OK
```

- `abc123` には 200、それ以外のトークンには 403 を返す。WireMock の `equalToJson("{ \"token\": \"abc123\" }")` と同じく、本文で応答が変わる。
- 403 と 400 の本文は、どちらも TypeSpec の `ErrorBody`（`{ "errors": [...] }`）の形である。
- 末尾スラッシュつきの `/auth/validate/` にも応答する。モックの `OpenAPIHono` が `strict: false` だからである。

booking API から使うチェックは次のとおりです（`test/ch08/booking-api-with-auth-mock.it.test.ts`）。

```ts
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import { PORTS, type Running, start, startApi } from "#/platform.ts";
import { createAuthMock } from "../mocks/auth-mock.ts";
import { type Booking, type BookingResponse, localDate } from "../support/payloads.ts";
import { BookingApi } from "../support/requests.ts";
import { waitForApi } from "../support/wait-for-api.ts";

const authMock = createAuthMock();

let auth: Running;
let booking: Running;
let bookingApi: BookingApi;

beforeAll(async () => {
  auth = await start(authMock.app, PORTS.auth);
  booking = await startApi(PORTS.booking);
  await waitForApi(`${booking.url}/booking/actuator/health`, 20);
  bookingApi = new BookingApi(booking.url);
});

afterEach(() => authMock.reset());

afterAll(async () => {
  await booking.close();
  await auth.close();
});

const payload: Booking = {
  roomid: 1,
  firstname: "Mark",
  lastname: "Winteringham",
  depositpaid: true,
  bookingdates: { checkin: localDate(2021, 2, 1), checkout: localDate(2021, 2, 3) },
  additionalneeds: "Breakfast",
};

const createBooking = async () =>
  ((await (await bookingApi.postBooking(payload)).json()) as BookingResponse).bookingid;

describe("BookingApiIT（手作りの auth API モック）", () => {
  test("deleteBookingReturns202WithMocks", async () => {
    authMock.stub({ validTokens: ["abc123"] });

    const deleteResponse = await bookingApi.deleteBooking(await createBooking(), "abc123");

    expect(deleteResponse.status).toBe(202);
    expect(authMock.received).toEqual([
      { method: "POST", path: "/auth/validate", body: { token: "abc123" } },
    ]);
  });

  test("deleteBookingReturns403WhenTokenIsNotStubbed", async () => {
    authMock.stub({ validTokens: [] });

    const deleteResponse = await bookingApi.deleteBooking(await createBooking(), "abc123");

    expect(deleteResponse.status).toBe(403);
    expect(await deleteResponse.json()).toEqual({ errors: ["token is missing or invalid"] });
  });
});
```

- このファイルは、WireMock 版にいちばん近い形である。本物の auth API の代わりに、手作りのモックを 3004 番で起動する。MSW と違い、別プロセスの booking API から呼ばれても応答できる。
- 1つ目のチェックは、本の `deleteBookingReturns202WithMocks` にあたる。`authMock.stub({ validTokens: ['abc123'] })` が WireMock の `stubFor(...equalToJson(...))` にあたる。`received` で、booking API が `/auth/validate` に `{ "token": "abc123" }` を1回だけ送ったことまで確かめている。これは WireMock の `verify` にあたる。
- 2つ目のチェックは、`validTokens` を空にして「スタブが一致しない」状態を作る。booking API が自分の `ErrorBody`（`{ "errors": ["token is missing or invalid"] }`）を返すことを確かめている。
- `afterEach` の `reset()` で、チェックごとにスタブと `received` を初期状態へ戻す。チェック間で記録が混ざらない。
- booking API の問い合わせ先は `src/services/clients.ts` で `http://localhost:3004` に決まっている。そのため、モックを `start(authMock.app, PORTS.auth)` で 3004 番に起動するだけで、booking API の問い合わせがモックに届く。booking API は `startApi` で起動する。

実行結果は次のとおりです。
実際には、一時ディレクトリに `src` と `test` を写し、ポートを 4200 番台に変えて実行しました。

```text
 ✓ test/ch08/booking-api-with-auth-mock.it.test.ts > BookingApiIT（手作りの auth API モック） > deleteBookingReturns202WithMocks 12ms
 ✓ test/ch08/booking-api-with-auth-mock.it.test.ts > BookingApiIT（手作りの auth API モック） > deleteBookingReturns403WhenTokenIsNotStubbed 3ms
 Test Files  1 passed (1)
      Tests  2 passed (2)
```

| 観点                       | WireMock（本）                 | MSW                                 | 手作りのモック                                                                        |
| -------------------------- | ------------------------------ | ----------------------------------- | ------------------------------------------------------------------------------------- |
| 動き方                     | 3004 番ポートの HTTP サーバー  | 同じプロセスの `fetch` を横取りする | 3004 番ポートの HTTP サーバー（Hono）                                                 |
| 応答の定義                 | `stubFor` で1つずつ書く        | `http.post` で1つずつ書く           | 生成されたルートにハンドラを書き、`stub()` で値を変える                               |
| 本文の条件で応答を変える   | `withRequestBody(equalToJson)` | ハンドラの中で自由に書ける          | ハンドラの中で自由に書ける（`validTokens`）                                           |
| 受け取ったリクエストの確認 | `verify`                       | ハンドラの中で自分で記録する        | `received`                                                                            |
| 別プロセスの API に使う    | 使える                         | 使えない                            | 使える                                                                                |
| 契約とのずれ               | 手書きなのでずれうる           | 手書きなのでずれうる                | パスと本文の検証は生成されたルートで本物と同じ。応答は `/auth/login` だけ型で縛られる |

- 手作りのモックは、WireMock と同じく別のサーバーとして動き、MSW と同じくハンドラを自由に書ける。
- パスとリクエストの検証は生成されたルートから来るので、TypeSpec を変えて生成し直せば、モックも本物と同じように変わる。
- ただし、本文のない応答を含むルートでは、応答の形が型で縛られない。モックの応答が TypeSpec とずれていないかは、`curl` やチェックで確かめる。

> [!NOTE]
> **hono-takibi の `mock` を使わない理由**
>
> hono-takibi には、TypeSpec から faker（`@faker-js/faker`）で応答するモックサーバーを生成する `mock` もあります。
> TypeScript 版では次の理由で使わず、`@faker-js/faker` も依存から外しています。
>
> - リクエストの本文で応答を変えられない。`/auth/validate` は、トークンが何であっても 200 を返す。WireMock の `equalToJson` にあたる条件を書けない。
> - 値は faker の乱数なので、spec の意図に合わないことがある。たとえば 403 の `errors` は意味のない文字列の配列になる。
> - 不正な本文への 400 が `ErrorBody` の形で返らない。生成されたモックには、`src/index.ts` に書いた `defaultHook` がないからである。
> - 末尾スラッシュを区別するので、本のコードが呼ぶ `/message/` には 404 を返す。

## 8.3 パイプラインの一部としての実行

Web API オートメーションは、チェックの前に Web API を起動しておく必要があります。
本と同じく、コードベース統合型と分割型の2つのシナリオで考えます。

### 8.3.1 コードベース統合型

#### プログラムで制御された起動

本の例（Java）では、`spring-boot-starter-test` を追加してアノテーションをつけます。

```java
@ExtendWith(SpringExtension.class)
@SpringBootTest(WebEnvironment = SpringBootTest.WebEnvironment.DEFINED_PORT,
    classes = BookingApplication.class)
@ActiveProfiles("dev")
public class BookingApiIT {
```

TypeScript 版では、追加の依存は要りません。
Hono のアプリ（`src/index.ts`）は `fetch` を持つただの値なので、`src/platform.ts` の `start` でポートを開くだけです（`src/platform.ts` から抜粋）。

<!-- prettier-ignore -->
```ts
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

チェックの側では、`beforeAll` で起動して `afterAll` で停止します（`test/ch08/booking-api-with-mocks.it.test.ts` から抜粋）。
テストから booking API だけを起動し、auth API は起動しません。

```ts
beforeAll(async () => {
  authMock.listen({ onUnhandledFrame: "bypass" });
  booking = await startApi(PORTS.booking);
  await waitForApi(`${booking.url}/booking/actuator/health`, 20);
  bookingApi = new BookingApi(booking.url);
});
```

| Spring Boot のアノテーション         | TypeScript 版                                                            |
| ------------------------------------ | ------------------------------------------------------------------------ |
| `@ExtendWith(SpringExtension.class)` | 要らない（テストから関数を呼ぶだけ）                                     |
| `@SpringBootTest(classes = ...)`     | `startApi` で `src/index.ts` のアプリを起動する                          |
| `WebEnvironment.DEFINED_PORT`        | `startApi(PORTS.booking)` で 3000 番を指定する                           |
| `@ActiveProfiles("dev")`             | 要らない（問い合わせ先の URL は `src/services/clients.ts` に書いてある） |

- アプリは1つだけで、どのポートで起動してもすべてのルートに応える。ポートごとの設定はない。
- `.properties` ファイルで切り替えていた問い合わせ先の URL は、`src/services/clients.ts` にインラインで書いている。auth API は 3004 番、message API は 3006 番である。テストでは、その番号のポートにモックを起動するか、MSW でその URL への `fetch` を横取りして差し替える。
- 保存先（`src/services/stores.ts`）はモジュールに1つで、同じプロセスの中では `startApi` を何度呼んでも同じものを使う。`vitest.config.ts` の `fileParallelism: false` でテストファイルを1つずつ実行しているが、同じファイルのチェックどうしでは予約が残る。そのため、チェックは自分で作った予約の ID を使う。
- Hono のアプリはポートを開かずに `app.request(path, init)` で呼ぶこともできる。サーバーを起動しない単体テスト（`test/unit/api.test.ts`）はこの形である。ただし本書のチェックは HTTP 越しの振る舞いを確かめるものなので、TypeScript 版でも実際にポートを開いている。

#### パイプラインへの組み込み

本では `maven-failsafe-plugin` があれば、`mvn clean install` で booking API の起動とチェックが実行されます。
TypeScript 版では、`package.json` のスクリプトがその役割を担います（`package.json` から抜粋）。

```json
{
  "scripts": {
    "dev": "node src/server.ts",
    "generate": "hono-takibi",
    "check:tsp": "for spec in main.tsp examples/*/main.tsp; do tsp compile \"$spec\" --no-emit || exit 1; done",
    "typecheck": "tsc --noEmit",
    "lint": "vp lint",
    "fmt": "oxfmt",
    "fmt:check": "oxfmt --check",
    "test": "pnpm test:unit && pnpm test:ch05 && pnpm test:ch06 && pnpm test:ch08 && pnpm test:ch09",
    "test:unit": "vitest run src test/unit",
    "test:ch05": "vitest run test/ch05",
    "test:ch06": "vitest run test/ch06",
    "test:ch08": "vitest run test/ch08 && pnpm test:atdd",
    "test:atdd": "cucumber-js",
    "test:ch09": "pnpm test:ch09:consumer && pnpm test:ch09:provider",
    "test:ch09:consumer": "vitest run test/ch09/booking-message.consumer",
    "test:ch09:provider": "vitest run test/ch09/message-booking.provider"
  }
}
```

- `pnpm test` は、サーバーを起動しない単体テスト（`test:unit`）を先に実行し、そのあとで章ごとのチェックを実行する。速く終わる単体テストで失敗すれば、API を起動するチェックまで進まない。

CI ツールでは `pnpm test` を実行するだけです。
GitHub Actions なら、たとえば次のようなワークフローになります（`.github/workflows/api-checks.yml` に置く想定の例です）。

```yaml
name: api-checks

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: web-api-testing-typeScript
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 10
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: pnpm
          cache-dependency-path: web-api-testing-typeScript/pnpm-lock.yaml
      - run: pnpm install --frozen-lockfile
      - run: pnpm generate
      - run: git diff --exit-code src/routes
      - run: pnpm typecheck
      - run: pnpm lint
      - run: pnpm test
```

- チェックが自分で API を起動するので、ワークフローに API を起動する手順は要らない。`mvn clean install` だけで済む本の状況と同じである。
- Node 24 は TypeScript の型を取り除いて実行できるので、`pnpm test` の中の `node` や `cucumber-js` に追加の設定は要らない。
- `pnpm generate` の後の `git diff --exit-code src/routes` は、TypeSpec を変えたのに生成し直していない状態を見つける。生成物の `src/routes/index.ts` が、コミットされたものと違えば失敗する。
- `pnpm typecheck` で、生成されたルートとハンドラの型のずれを見つける。雛形を足したまま中身を書いていないハンドラも、ここで止まる（8.1.3）。`switch` で扱い忘れた失敗も、ここで止まる（第6章の 6.3.3）。
- `pnpm lint`（vite-plus の `vp lint`）で、コードの構成の決まりを守っているかを確かめる。ルールは hakadate-developer-conference の lint 設定を持ってきたものである。組み込みのルールは `vite.config.ts` に、自作ルールは `lint/custom.js` にある。決まりの例は次のとおりである。ハンドラはユースケースだけを呼ぶ。domain は副作用を持たない。型アサーション（`as`）は使わない。層の関数には TSDoc と mermaid の図を書く。

### 8.3.2 コードベース分割型

本番コードとオートメーションが別のリポジトリにある場合は、API を別プロセスで起動し、準備が整うまで待つ必要があります。

本の例（Java）は次のとおりです。

```java
private static void waitForApi(String url, int timeoutLimit) throws
     InterruptedException {
    while(true){
        if(timeoutLimit == 0){
            fail("Unable to connect to Web API");
        }
        try{
            Response response = given().get(url);
            if(response.statusCode() != 200){
                timeoutLimit--;
                Thread.sleep(1000);
            } else {
                break;
            }
        } catch(Exception exception){
            timeoutLimit--;
            Thread.sleep(1000);
        }
    }
}
```

TypeScript 版は次のとおりです（`test/support/wait-for-api.ts`）。

```ts
export const waitForApi = async (url: string, timeoutLimit: number): Promise<void> => {
  for (let remaining = timeoutLimit; remaining > 0; remaining--) {
    try {
      const response = await fetch(url);
      if (response.status === 200) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("Unable to connect to Web API");
};
```

- テスト対象の API が起動して 200 を返すまで、1秒おきに最大 `timeoutLimit` 回待つ。
- `while(true)` と `timeoutLimit--` は、回数を数える `for` ループになる。
- 接続できないうちは `fetch` が例外を投げるので、空の `catch {}` で受け流し、待って再試行する。
- `Thread.sleep(1000)` は、`setTimeout` を `Promise` で包んで `await` する。
- `fail(...)` は `throw new Error(...)` になる。`beforeAll` の中で例外が投げられると、Vitest はそのファイルのチェックをすべて失敗として報告する。
- 待つ先の `/booking/actuator/health` は、TypeScript 版の booking API にも用意してある。`{ "status": "UP" }` を返すヘルスチェック用のルートである。

`test/ch08/booking-api-with-mocks.it.test.ts` では、本と同じく `beforeAll` から呼び出しています（8.3.1 の抜粋）。

```ts
await waitForApi(`${booking.url}/booking/actuator/health`, 20);
```

本当に分割型にする場合は、チェック側で API を起動せず、URL を環境変数で受け取ります。

```ts
const bookingUrl = process.env.BOOKING_URL ?? `http://localhost:${PORTS.booking}`;

beforeAll(async () => {
  await waitForApi(`${bookingUrl}/booking/actuator/health`, 20);
});
```

パイプラインでは、API を先にバックグラウンドで起動してからチェックを実行します。
`test:it` は、第6章の 6.3.4 で示した分け方のスクリプトです。このリポジトリの `package.json` にはなく、分割したオートメーション側のリポジトリに用意する想定です。

```yaml
- run: pnpm dev &
- run: pnpm test:it
  env:
    BOOKING_URL: http://localhost:3000
```

- `pnpm dev &` で起動した直後は、まだリクエストを受け付けられない。`waitForApi` がなければ、偽陽性の失敗になる。
- 本と同じく、この方法はメンテナンスが必要なコードを増やす。できるなら、統合型にまとめられないかを先に検討する。

## まとめ

- Cucumber-JVM の `RunCukesTest` と `pom.xml` の依存は、`@cucumber/cucumber` と `cucumber.js` の設定に置き換わる。Gherkin のシナリオはそのまま使える。TypeScript のステップ定義は、Node が型を取り除いてそのまま読み込む。
- ステップ定義は `Given('...', 関数)` で登録し、保留中のステップは `'pending'` を返す。アサーションには `node:assert/strict` を使う。
- 8.1.3 では、TypeSpec に `readBookingReport` op と `BookingReport` モデルを足し、設計をレビューして直す。`pnpm generate` で `getBookingReportRoute` と、`src/handlers/booking.ts` の空のハンドラの雛形ができる。雛形に中身を書き、合計の計算は domain の純粋関数 `makeBookingReport` に、入力 `MakeBookingReportInput` と隣のテストつきで置く。ユースケース `readBookingReport` がそれを呼び、ハンドラはそのユースケースを1つ呼ぶ。OpenAPI ドキュメントも同じ TypeSpec から作られる。
- TypeSpec と生成された Zod スキーマは形を守るが、「合計である」というビジネス上の意味は守らない。それを確かめるのが `makeBookingReport` の単体テストと受け入れテストである。
- WireMock の代わりに MSW を使うと、同じプロセス内の `fetch` を横取りして auth API をモックできる。
- WireMock と同じく別サーバーとして動くモックは、生成されたルートにハンドラを付けて手で書く（`test/mocks/auth-mock.ts`）。`stub()` が `stubFor`、`validTokens` が `equalToJson`、`received` が `verify` にあたる。リクエストの検証は本物と同じになる。booking API の問い合わせ先は 3004 番に決まっているので、モックをそのポートで起動する。
- hono-takibi の `mock`（faker で応答するモック）は、本文の条件で応答を変えられず、値も spec の意図に合わないことがあるので使わない。
- `spring-boot-starter-test` の役割は、`startApi(PORTS.booking)` を `beforeAll` で呼ぶだけで果たせる。パイプラインには `package.json` のスクリプトと GitHub Actions を使う。生成・`git diff --exit-code src/routes`・型チェック・lint・テストを順に実行する。
- コードベース分割型では、`waitForApi` で API の準備を待ってからチェックを始める。
