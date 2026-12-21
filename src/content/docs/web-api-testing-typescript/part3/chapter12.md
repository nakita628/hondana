---
title: "第12章 本番環境でのテスト（TypeScript 版）"
---

[第12章の要約](https://github.com/takibilab/tsundoku/blob/main/web-api-testing/part3/chapter12.md)に出てくる例を、TypeScript で書き直したものです。
本では Spring Boot の API に Honeycomb の beeline ライブラリを組み込み、Honeycomb の画面でクエリとトリガを作ります。
ここでは Hono のミドルウェアでイベントを出力し、OpenTelemetry で Honeycomb などの可観測性ツールに送ります。
SLO の計算やアラート、合成ユーザーは TypeScript のスクリプトにします。

この章のコードの大半はミドルウェアとスクリプトで、手書きです。
SLO や SLI の計算は判断なので、ほかの API と同じく domain の純粋関数にします。
A/B テストの題材の `GET /room` だけは API のルートなので、Zod のスキーマと `createRoute` を手書きしません。
TypeSpec（[`examples/ch12-production/main.tsp`](https://github.com/takibilab/tsundoku/blob/main/web-api-testing-typeScript/examples/ch12-production/main.tsp)）で定義し、[hono-takibi](https://hono-takibi.dev/) でルートとハンドラの雛形を生成します。
合成ユーザーのリクエストやレスポンスは、API と同じ生成済みのスキーマ（`src/routes/index.ts` の `XxxSchema`）で検証します。

この文書で扱う例は次のとおりです。

| 節     | 本の例                                            | TypeScript 版                                                |
| ------ | ------------------------------------------------- | ------------------------------------------------------------ |
| 12.1.2 | SLO「24時間で可用性99%」                          | SLO を型つきの定数にする                                     |
| 12.1.3 | SLA「1か月で95%、下回ったら1,000ドル」            | SLA を SLO と並べて定義する                                  |
| 12.1.4 | SLI「ユーザーのリクエストのステータスコード」     | イベントから SLI とエラーバジェットを求める domain の関数    |
| 12.1.5 | ログではなくイベントで指標を構造化する            | `hono/logger` と、1リクエスト1イベントを出力するミドルウェア |
| 12.2.1 | Honeycomb のアカウントと API キー                 | OpenTelemetry の送り先を環境変数で設定する                   |
| 12.2.2 | beeline の依存関係と `application.properties`     | OpenTelemetry の SDK と Hono のトレース用ミドルウェア        |
| 12.2.3 | 派生列 `IF(GTE($response.statuscode, 500), 1, 0)` | イベントに `http_error` 属性を持たせる                       |
| 12.2.4 | トリガ「Error Rate >= 1%」                        | SLO を判定して Slack に通知するスクリプト                    |
| 12.3.1 | 合成ユーザーを使ったテスト                        | 予約を作って片付ける合成ユーザーのスクリプト                 |
| 12.3.2 | A/B テストで仮説を検証する                        | TypeSpec から生成した `GET /room` と、グループの振り分け     |

コードは次のファイルに置く想定です（このリポジトリには追加していません）。

| ファイル                        | 内容                                                          |
| ------------------------------- | ------------------------------------------------------------- |
| `src/constants/index.ts`        | SLO・SLA の値、A/B テストのグループ、ページの大きさ           |
| `src/domain/observability.ts`   | SLI の「良いリクエスト」と、SLI・エラーバジェットを求める関数 |
| `src/domain/room.ts`            | A/B テストのグループの決め方と、ページ分割の純粋関数          |
| `src/services/clock.ts`         | 今の時刻と乱数                                                |
| `src/services/rooms.ts`         | 部屋の一覧（固定のデータ）                                    |
| `src/usecases/observability.ts` | 今の時刻を読んで SLI を求めるユースケース                     |
| `src/usecases/room.ts`          | グループを決めて部屋の一覧を読むユースケース                  |
| `src/handlers/room.ts`          | `GET /room` のハンドラ（雛形に中身を書いたもの）              |
| `src/middleware/wide-event.ts`  | 1リクエスト1イベントを出力するミドルウェア                    |
| `src/middleware/otel.ts`        | OpenTelemetry のスパンを作るミドルウェア                      |
| `src/index.ts`                  | ミドルウェアをルートより先に登録する（雛形に書き足す）        |
| `src/routes/index.ts`           | TypeSpec から hono-takibi で生成したルート                    |
| `src/instrumentation.ts`        | OpenTelemetry の SDK の初期化                                 |
| `scripts/slo-alert.ts`          | SLO を判定して通知するスクリプト                              |
| `scripts/synthetic-user.ts`     | 合成ユーザー                                                  |

時刻や乱数、Cookie、ログの出力といった副作用は、domain には置きません。
判断（例: どのグループに振り分けるか、どのリクエストが「良い」か）だけを domain の純粋関数にします。
時刻と乱数は services で作り、ユースケースが domain に渡します。
ミドルウェアは HTTP の層なので、domain を直接呼びません（lint の `custom/domain-only-from-usecases`）。

## 12.1 本番環境でのテストの計画立案

### 12.1.2 SLO（サービスレベル目標）と 12.1.3 SLA（サービスレベル契約）

#### 本の例：SLO と SLA の文言

本では、チームが決める SLO と、顧客との契約である SLA を次のように書いています。

```text
restful-booker-platform の可用性は 24 時間で 99% とする。
```

```text
restful-booker-platform の可用性は 1 か月にわたって 95% とし、
95% を下回った場合には、罰則金として顧客に 1,000 ドルを支払う。
```

#### TypeScript 版：SLO と SLA を定数にする

SLO と SLA を TypeScript の定数（`as const`）にしておくと、アラートのしきい値やダッシュボードの計算が同じ値を参照できます。
ほかの定数と同じく、`src/constants/index.ts` に足します。

```ts
export const AVAILABILITY_SLO = {
  name: "availability",
  objective: 0.99,
  windowMs: 24 * 60 * 60 * 1000,
} as const;

export const AVAILABILITY_SLA = {
  objective: 0.95,
  windowMs: 30 * 24 * 60 * 60 * 1000,
  penaltyUsd: 1000,
} as const;

export const GOOD_LATENCY_MS = 5000 as const;

export const VARIANTS = ["A", "B"] as const;

export const PAGE_SIZE = 10 as const;

export const ROOM_COUNT = 25 as const;
```

| 定数               | 意味                                                                         |
| ------------------ | ---------------------------------------------------------------------------- |
| `AVAILABILITY_SLO` | チームが決める目標。SLA より高くしておき、罰則金の前に気づけるようにする     |
| `AVAILABILITY_SLA` | 顧客との契約。下回ると罰則金が発生する                                       |
| `GOOD_LATENCY_MS`  | SLI で「良いリクエスト」とみなす応答時間の上限（ミリ秒）                     |
| `VARIANTS`         | A/B テストのグループ（12.3.2）。A はページ分割した一覧、B は従来の全件の一覧 |
| `PAGE_SIZE`        | 部屋の一覧の1ページに載せる部屋の数                                          |
| `ROOM_COUNT`       | 部屋の数（101 号室から）                                                     |

#### ポイント：SLO と SLA

- `as const` にしているので、`objective` は `number` ではなく `0.99` という型になる。誤って書き換えるとコンパイルエラーになる。
- SLO（99%）を SLA（95%）より高くしておくのは本と同じ考え方で、罰則金が発生する前に対処する時間を稼ぐためである。
- SLO の値はチームの合意で変わる。変更がプルリクエストとして残るので、いつ誰がなぜ変えたかを追える。

### 12.1.4 SLI（サービスレベル指標）

#### 本の例：ユーザーのリクエストのステータスコード

本では、定期的な ping ではなく、ユーザーが送った個々のリクエストのステータスコードを SLI にします。
あわせて、20秒かかる応答は落ちているのと大差ないので、レスポンスタイムも追跡すべきだと述べています。

#### TypeScript 版：イベントから SLI を求める

「良いリクエスト」の定義を `isGoodRequest` という関数にし、期間内のイベントから SLI とエラーバジェットを求めます（`src/domain/observability.ts`）。
ほかの domain の関数と同じく、入力は `***Input` の zod スキーマとしてインラインで書き、`z.infer` で受け取ります。
`***Input` には、その関数が読む項目だけを書きます（`makeSliReport` が読むのは `timestamp`、`status_code`、`duration_ms`、`synthetic` の4つ）。
今の時刻も `now` として入力で受け取るので、`makeSliReport` は純粋関数のままです。

```ts
import * as z from "zod";

import { AVAILABILITY_SLA, AVAILABILITY_SLO, GOOD_LATENCY_MS } from "#/constants";

export const IsGoodRequestInput = z
  .object({
    status_code: z.int().min(100).max(599).meta({ description: "ステータスコード", example: 200 }),
    duration_ms: z.number().min(0).meta({ description: "処理時間（ミリ秒）", example: 1.7 }),
  })
  .readonly()
  .meta({
    description: "良いリクエストかを判定する入力",
    example: { status_code: 200, duration_ms: 1.7 },
  });

/**
 * SLI の「良いリクエスト」かを判定する（第12章）。5秒を超えた応答も失敗と数える。
 *
 * @param input.status_code - ステータスコード
 * @param input.duration_ms - 処理時間（ミリ秒）
 * @returns 500 番台でなく、GOOD_LATENCY_MS 以内に返していれば true
 * @example
 * isGoodRequest({ status_code: 400, duration_ms: 1.7 }) // true
 * isGoodRequest({ status_code: 200, duration_ms: 20000 }) // false
 */
export function isGoodRequest(input: z.infer<typeof IsGoodRequestInput>) {
  return input.status_code < 500 && input.duration_ms <= GOOD_LATENCY_MS;
}

export const MakeSliReportInput = z
  .object({
    events: z
      .array(
        z
          .object({
            timestamp: z.iso.datetime().meta({
              description: "リクエストを処理し終えた時刻",
              example: "2026-11-12T12:00:00.000Z",
            }),
            status_code: z
              .int()
              .min(100)
              .max(599)
              .meta({ description: "ステータスコード", example: 200 }),
            duration_ms: z
              .number()
              .min(0)
              .meta({ description: "処理時間（ミリ秒）", example: 1.7 }),
            synthetic: z
              .boolean()
              .meta({ description: "合成ユーザーのリクエストか", example: false }),
          })
          .readonly()
          .meta({
            description: "イベントのうち、SLI の計算に使う項目",
            example: {
              timestamp: "2026-11-12T12:00:00.000Z",
              status_code: 200,
              duration_ms: 1.7,
              synthetic: false,
            },
          }),
      )
      .readonly()
      .meta({
        description: "イベントの一覧",
        example: [
          {
            timestamp: "2026-11-12T12:00:00.000Z",
            status_code: 200,
            duration_ms: 1.7,
            synthetic: false,
          },
        ],
      }),
    now: z.int().min(0).meta({ description: "今の時刻（エポックミリ秒）", example: 1794484800000 }),
  })
  .readonly()
  .meta({
    description: "SLI とエラーバジェットを求める入力",
    example: {
      events: [
        {
          timestamp: "2026-11-12T12:00:00.000Z",
          status_code: 200,
          duration_ms: 1.7,
          synthetic: false,
        },
      ],
      now: 1794484800000,
    },
  });

/**
 * SLO の期間（直近24時間）の実ユーザーのイベントから、SLI とエラーバジェットを求める（第12章）。
 *
 * @param input.events - イベントの一覧
 * @param input.now - 今の時刻（エポックミリ秒）
 * @returns リクエスト数、SLI、エラー率、SLO・SLA を満たしているか、エラーバジェットの残り
 * @example
 * makeSliReport({ events: [99件の 200 と1件の 500], now })
 * // { total: 100, sli: 0.99, errorRate: 0.01, meetsSlo: true, meetsSla: true, errorBudgetRemaining: 0 }
 */
export function makeSliReport(input: z.infer<typeof MakeSliReportInput>) {
  const inWindow = input.events.filter(
    (event) =>
      !event.synthetic && input.now - Date.parse(event.timestamp) <= AVAILABILITY_SLO.windowMs,
  );
  const good = inWindow.filter((event) => isGoodRequest(event)).length;
  const sli = inWindow.length === 0 ? 1 : good / inWindow.length;
  const allowedBad = inWindow.length * (1 - AVAILABILITY_SLO.objective);
  return {
    total: inWindow.length,
    sli,
    errorRate: 1 - sli,
    meetsSlo: sli >= AVAILABILITY_SLO.objective,
    meetsSla: sli >= AVAILABILITY_SLA.objective,
    errorBudgetRemaining: allowedBad === 0 ? 1 : 1 - (inWindow.length - good) / allowedBad,
  } as const;
}
```

今の時刻は services で読みます（`src/services/clock.ts` の `currentTime`。12.3.2 で使う乱数の `drawRandom` も同じファイルに置きます）。
ユースケース（`src/usecases/observability.ts`）は、時刻を読んで domain に渡すだけです。

````ts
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

````ts
import * as z from "zod";

import * as ObservabilityDomain from "#/domain";
import * as ObservabilityService from "#/services";

export const ReadSliReportInput = z
  .object({
    events: z
      .array(
        z
          .object({
            timestamp: z.iso.datetime().meta({
              description: "リクエストを処理し終えた時刻",
              example: "2026-11-12T12:00:00.000Z",
            }),
            status_code: z
              .int()
              .min(100)
              .max(599)
              .meta({ description: "ステータスコード", example: 200 }),
            duration_ms: z
              .number()
              .min(0)
              .meta({ description: "処理時間（ミリ秒）", example: 1.7 }),
            synthetic: z
              .boolean()
              .meta({ description: "合成ユーザーのリクエストか", example: false }),
          })
          .readonly()
          .meta({
            description: "イベントのうち、SLI の計算に使う項目",
            example: {
              timestamp: "2026-11-12T12:00:00.000Z",
              status_code: 200,
              duration_ms: 1.7,
              synthetic: false,
            },
          }),
      )
      .readonly()
      .meta({
        description: "ログ基盤などから集めたイベントの一覧",
        example: [
          {
            timestamp: "2026-11-12T12:00:00.000Z",
            status_code: 200,
            duration_ms: 1.7,
            synthetic: false,
          },
        ],
      }),
  })
  .readonly()
  .meta({
    description: "今の時点の SLI とエラーバジェットを読む入力",
    example: {
      events: [
        {
          timestamp: "2026-11-12T12:00:00.000Z",
          status_code: 200,
          duration_ms: 1.7,
          synthetic: false,
        },
      ],
    },
  });

/**
 * 今の時点の SLI とエラーバジェットを、イベントから求める（第12章）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant S as ObservabilityService
 *   participant D as ObservabilityDomain
 *   U->>S: currentTime
 *   S-->>U: 今の時刻
 *   U->>D: makeSliReport（イベントと今の時刻）
 *   D-->>U: SLI とエラーバジェット
 * ```
 *
 * @param input.events - ログ基盤などから集めたイベントの一覧
 * @returns リクエスト数、SLI、エラー率、SLO・SLA を満たしているか、エラーバジェットの残り
 */
export function readSliReport(input: z.infer<typeof ReadSliReportInput>) {
  return ObservabilityDomain.makeSliReport({
    events: input.events,
    now: ObservabilityService.currentTime({}),
  });
}
````

domain の関数は、`MakeSliReportInput.parse(...)` で作った値を渡すだけで確かめられます（`src/domain/observability.test.ts`）。

```ts
import { describe, expect, test } from "vitest";

import { MakeSliReportInput, makeSliReport } from "./observability.ts";

const now = Date.parse("2026-11-12T12:00:00.000Z");

const event = (status_code: number, overrides: Record<string, unknown> = {}) => ({
  timestamp: "2026-11-12T11:00:00.000Z",
  status_code,
  duration_ms: 1.7,
  synthetic: false,
  ...overrides,
});

describe("makeSliReport", () => {
  test("100件中1件が 500 なら、SLI は 0.99 でエラーバジェットを使い切る", () => {
    const events = [...Array.from({ length: 99 }, () => event(200)), event(500)];
    const report = makeSliReport(MakeSliReportInput.parse({ events, now }));
    expect(report.total).toBe(100);
    expect(report.sli).toBe(0.99);
    expect(report.meetsSlo).toBe(true);
    expect(report.errorBudgetRemaining).toBeCloseTo(0);
  });

  test("合成ユーザー、24時間より前、400 番台の扱い", () => {
    const events = [
      event(500, { synthetic: true }),
      event(500, { timestamp: "2026-11-11T11:00:00.000Z" }),
      event(404),
      event(200, { duration_ms: 20_000 }),
    ];
    const report = makeSliReport(MakeSliReportInput.parse({ events, now }));
    expect(report).toMatchObject({ total: 2, sli: 0.5, meetsSlo: false, meetsSla: false });
  });
});
```

#### ポイント：SLI

- 「5秒以内に返らなければ失敗」という SLA の定義を、`isGoodRequest` と `GOOD_LATENCY_MS` の1か所で表している。定義を変えるときはここだけを直せばよい。
- 純粋関数なので、時計を止めなくても `now` を決めてテストできる。「100件中1件が 500 なら SLI は 0.99 で、エラーバジェットを使い切る」こともテストにしている。
- 合成ユーザーのイベント（`synthetic: true`）は SLI から除いている。実ユーザーの体験を測るためである。
- 400 番台は「良いリクエスト」に数えている。ユーザーの入力の誤りは可用性の問題ではないからである。404 の急増などは別の指標で見る。
- エラーバジェットは「SLO を守ったまま、あとどれだけ失敗できるか」を表す。残りが少なければ新機能のリリースより安定化を優先する、という判断に使える。

### 12.1.5 保存すべき情報は何か

#### 本の例：ログではなくイベントで構造化する

本では、伝統的なログはシステムの動作を知らせるものであり、ユーザーとシステムのやり取りの追跡には向かないと述べています。
リクエストごとにヘッダー、ステータスコード、一意な ID などをイベントとしてキャッチし、イベント同士を結びつけるべきだとしています。

#### TypeScript 版：hono/logger と比べる

Hono の組み込みミドルウェア `hono/logger` は、伝統的なログの例です。

```ts
import { logger } from "hono/logger";

app.use(logger());
```

```text
<-- GET /booking/summary
--> GET /booking/summary 200 1ms
```

人間が読むには十分ですが、ルートごとのエラー率を集計したり、ほかの API のログと結びつけたりするのは困難です。

#### TypeScript 版：1リクエスト1イベントのミドルウェア

そこで、1リクエストにつき1つ、必要な属性をすべて持った JSON のイベントを出力するミドルウェアを書きます（`src/middleware/wide-event.ts`）。
`hono/request-id` の `requestId` で一意な ID を付け、`hono/route` の `routePath` でルートのパターンを記録します。
ハンドラやほかのミドルウェアが属性を足せるよう、`c.set('event', ...)` の入れ物を用意します。
その型は、Hono の `ContextVariableMap` を拡張して決めます。
`http_error` は、Honeycomb の派生列 `IF(GTE($response.statuscode, 500), 1, 0)` にあたる値です。

```ts
import { createMiddleware } from "hono/factory";
import { routePath } from "hono/route";

declare module "hono" {
  interface ContextVariableMap {
    event: Readonly<Record<string, unknown>>;
  }
}

export function wideEvent(service: string) {
  return createMiddleware(async (c, next) => {
    const start = performance.now();
    c.set("event", {});
    await next();
    const status = c.res.status;
    console.info(
      JSON.stringify({
        ...c.get("event"),
        timestamp: new Date().toISOString(),
        service,
        request_id: c.get("requestId"),
        method: c.req.method,
        route: routePath(c, -1),
        status_code: status,
        duration_ms: Math.round((performance.now() - start) * 10) / 10,
        http_error: status >= 500 ? 1 : 0,
        user_agent: c.req.header("User-Agent"),
        synthetic: c.req.header("X-Synthetic-User") === "true",
      }),
    );
  });
}
```

ミドルウェアは、アプリの入口（`src/index.ts`）でルートより先に `app.use(...)` で登録します。
`src/index.ts` は hono-takibi の template が出した雛形ですが、書き足した部分は `pnpm generate` で生成し直しても残ります。
次は、12.2.2 の `otel()` も登録したあとの抜粋です。

```ts
import { OpenAPIHono } from "@hono/zod-openapi";
import { requestId } from "hono/request-id";
import { otel } from "#/middleware/otel.ts";
import { wideEvent } from "#/middleware/wide-event.ts";
```

```ts
app.use(requestId());
app.use(wideEvent("rbp"));
app.use(otel());
```

`GET /booking/summary?roomid=x` を送ると、次のイベントが1行で出力されました（見やすく改行しています）。

```json
{
  "timestamp": "2026-11-12T14:42:51.704Z",
  "service": "rbp",
  "request_id": "1b68dbbf-557a-475e-8ef2-2c1fa2b6f36c",
  "method": "GET",
  "route": "/booking/summary",
  "status_code": 400,
  "duration_ms": 0.6,
  "http_error": 0,
  "user_agent": "node",
  "synthetic": false
}
```

#### ポイント：イベントの構造と保存

- `route` に入るのは実際のパスではなく、`/booking/:id` のようなパターンである。ID が違っても1つにまとまるので、ルート単位で集計できる。
- `requestId` ミドルウェアは、受け取った `X-Request-Id` ヘッダーがあればそれを使い、レスポンスにも同じヘッダーを付ける。ユーザーからの問い合わせとイベントを結びつけられる。
- ハンドラは `c.get('event')` に属性を足せる。12.3.2 では、A/B テストのグループをここに残す。
- `next()` の中で起きた例外は Hono が `onError` で応答に変えるので、ミドルウェアは `try` / `catch` を書かずに `await next()` のあとでイベントを出せる。
- アプリは1つだけなので、`app.use` を1か所に書けば、booking・auth・message のどの役割で動いているポートでもイベントが出る。
- 本の「保存期間とプライバシー」の配慮として、メールアドレスや電話番号はイベントに入れない。どうしても必要な場合は、ソルトつきのハッシュ（`node:crypto` の `createHash('sha256')`）で仮名化してから入れる。

## 12.2 本番環境でのテストのセットアップ

### 12.2.1 Honeycomb アカウントのセットアップ

#### 本の例：アカウントと API キー

本では Honeycomb のアカウントとチームを作り、イベントの認証に使う API キーを控えておきます。

#### TypeScript 版：OpenTelemetry の送り先を環境変数で決める

beeline は Honeycomb 専用のライブラリで、現在は OpenTelemetry への移行が推奨されています。
OpenTelemetry はベンダー中立の仕様なので、送り先を環境変数で切り替えられます。

```sh
export OTEL_SERVICE_NAME=rbp-booking
export OTEL_EXPORTER_OTLP_ENDPOINT=https://api.honeycomb.io
export OTEL_EXPORTER_OTLP_HEADERS="x-honeycomb-team=${HONEYCOMB_API_KEY}"
```

#### ポイント：送り先の設定

- `OTEL_SERVICE_NAME` は beeline の `service-name` にあたる。Honeycomb では、サービス名ごとにデータセットが作られる。
- API キーは本の注意と同じく、リポジトリに保存せず環境変数で渡す。
- 送り先を Grafana Tempo や Jaeger などに変えても、アプリのコードは変わらない。ツール選択の「時間的金銭的コスト」の議論をあとからやり直せる。

### 12.2.2 API への Honeycomb の追加

#### 本の例：beeline の依存関係と設定

本では、room API の `pom.xml` に beeline を追加し、`application.properties` に設定を書きます。

```properties
honeycomb.beeline.enabled=true
honeycomb.beeline.service-name=rbp-room
honeycomb.beeline.dataset=rbp-room-dataset
honeycomb.beeline.write-key=<APIKEY>
```

#### TypeScript 版：OpenTelemetry の SDK と Hono のミドルウェア

OpenTelemetry のパッケージを追加します（このリポジトリには追加していません）。

```sh
pnpm add @opentelemetry/api @opentelemetry/sdk-node @opentelemetry/exporter-trace-otlp-proto @opentelemetry/instrumentation-undici
```

SDK はアプリより先に初期化する必要があるので、別ファイル（`src/instrumentation.ts`）にして `--import` で読み込みます。
送り先とヘッダーは、`OTLPTraceExporter` が環境変数から読みます。
`UndiciInstrumentation` は、booking API から auth API への `fetch`（undici）を子スパンとして記録し、トレースの文脈を伝えます。
`src/**` ではグローバルの `process` を使わない決まりなので、環境変数は `node:process` の `env` から読みます。

```ts
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { env } from "node:process";

const sdk = new NodeSDK({
  serviceName: env.OTEL_SERVICE_NAME ?? "rbp-booking",
  traceExporter: new OTLPTraceExporter(),
  instrumentations: [new UndiciInstrumentation()],
});

sdk.start();
```

受け取ったリクエストのスパンは、Hono のミドルウェアで作ります（`src/middleware/otel.ts`）。
呼び出し元（ほかの API）から `traceparent` ヘッダーで渡されたトレースを引き継ぎ、12.1.5 のイベントと同じ属性をスパンの属性として記録します。

```ts
import { context, propagation, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { createMiddleware } from "hono/factory";
import { routePath } from "hono/route";

const tracer = trace.getTracer("restful-booker-platform");

export function otel() {
  return createMiddleware(async (c, next) => {
    const parent = propagation.extract(context.active(), Object.fromEntries(c.req.raw.headers));
    await tracer.startActiveSpan(
      `${c.req.method} ${c.req.path}`,
      { kind: SpanKind.SERVER },
      parent,
      async (span) => {
        await next();
        const route = routePath(c, -1);
        const status = c.res.status;
        span.updateName(`${c.req.method} ${route}`);
        span.setAttributes({
          "http.request.method": c.req.method,
          "http.route": route,
          "http.response.status_code": status,
          "user_agent.original": c.req.header("User-Agent") ?? "",
          "app.synthetic": c.req.header("X-Synthetic-User") === "true",
          "app.http_error": status >= 500 ? 1 : 0,
        });
        if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
        span.end();
      },
    );
  });
}
```

登録は、12.1.5 のミドルウェアと同じく `src/index.ts` でルートより先に行います（12.1.5 の抜粋の `app.use(otel())`）。

```sh
node --import ./src/instrumentation.ts src/server.ts
curl http://localhost:3000/booking/summary?roomid=1
```

#### ポイント：計装

- 属性名の `http.route` や `http.response.status_code` は、OpenTelemetry のセマンティック規約に合わせている。どのツールでも同じ名前で検索できる。
- アプリ固有の属性には `app.` の接頭辞を付けて、規約の属性と区別している。
- Hono のサードパーティミドルウェア集には `@hono/otel` もある。自分で書くと、どの属性を記録しているかがコードで明確になる。
- 本の GraphQL の注記と同じく、HTTP リクエストをスパンとして記録するので、API の形式によらず同じように使える。
- 実際の運用では、終了時に `sdk.shutdown()` を呼んで、送り切れていないスパンを送る。

### 12.2.3 高度なクエリ

#### 本の例：派生列でエラー率を計算する

本では、ステータスコードを数えるだけでは可用性の計算に必要な比率が得られないため、Honeycomb に次の派生列 `http_error_rate` を作ります。

```text
IF( GTE( $response.statuscode, 500), 1, 0)
```

そのうえで `AVG(http_error_rate)` を可視化すると、0から1までのエラー率が得られます。

#### TypeScript 版：イベントに http_error を持たせる

TypeScript 版では、派生列にあたる値をアプリの側で計算し、イベントの `http_error`（スパンでは `app.http_error`）として送っています。
Honeycomb のクエリは次のようになります。

```text
VISUALIZE: AVG(app.http_error)
GROUP BY: http.route
```

イベントを JSON Lines のファイルに保存している場合は、12.1.4 のユースケース `readSliReport` で同じ値を計算できます。
12.2.4 のスクリプトがその例です。

#### ポイント：クエリ

- 派生列をツールの画面で作ると、その定義はツールの中にしか残らない。アプリ側で計算すれば、定義がコードとしてレビューされる。
- `GROUP BY: http.route` を加えると、どのルートがエラー率を押し上げているかがわかる。`routePath` でパターンを記録しているから可能な集計である。
- 本の注意と同じく、エラーの「件数」でアラートを出すと偽陽性になる。必ず全体に対する割合で判断する。

### 12.2.4 SLO トリガの構築

#### 本の例：トリガの設定

本では、Honeycomb のトリガを次のように設定します。

| 項目       | 設定内容                 |
| ---------- | ------------------------ |
| Name       | `Error Rate >= 1%`       |
| Query      | `AVG(http_error_rate)`   |
| Threshold  | `>= 0.01`                |
| Recipients | 自分たちのメールアドレス |

#### TypeScript 版：SLO を判定して通知するスクリプト

Honeycomb のトリガ「Error Rate >= 1%」と同じ判定を、cron などで定期的に実行するスクリプト（`scripts/slo-alert.ts`）にします。
しきい値は SLO の定数から計算するので、SLO を変えればトリガも追随します。
ファイルの中身は外から来たデータなので、`JSON.parse` の結果をそのまま使わず、ユースケースの `ReadSliReportInput` で検証してから渡します。
`JSON.parse` の結果は `any` ですが、`parse` を通すことで型が付きます。

```ts
import { readFile } from "node:fs/promises";

import { AVAILABILITY_SLO } from "#/constants";
import * as ObservabilityUseCase from "#/usecases";

const [file = "events.jsonl"] = process.argv.slice(2);

const lines = (await readFile(file, "utf8")).split("\n").filter((line) => line.startsWith("{"));
const report = ObservabilityUseCase.readSliReport(
  ObservabilityUseCase.ReadSliReportInput.parse({ events: lines.map((line) => JSON.parse(line)) }),
);
const threshold = 1 - AVAILABILITY_SLO.objective;

console.info(JSON.stringify(report));

if (report.errorRate >= threshold) {
  const text =
    `Error Rate >= 1%: 直近24時間のエラー率が ${(report.errorRate * 100).toFixed(2)}% です` +
    `（${report.total} リクエスト、エラーバジェット残り ${(report.errorBudgetRemaining * 100).toFixed(0)}%）`;
  const webhook = process.env.SLACK_WEBHOOK_URL;
  if (webhook) {
    await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
  }
  console.error(text);
  process.exitCode = 1;
}
```

12.3 の合成ユーザーと手動のリクエストを流したあと、API が出力したイベントを `events.jsonl` に保存して実行すると、次のようになりました。
合成ユーザーのイベントは数えないので、`total` は実ユーザーのリクエスト（`synthetic: false`）の7件です。
エラー率が 1% 未満なので通知はせず、終了コードは 0 です。

```text
$ node scripts/slo-alert.ts events.jsonl
{"total":7,"sli":1,"errorRate":0,"meetsSlo":true,"meetsSla":true,"errorBudgetRemaining":1}
```

GitHub Actions で15分ごとに実行するワークフロー（`.github/workflows/slo-alert.yml`）の抜粋は次のとおりです。
`scripts/fetch-events.sh` は、ログ基盤から直近24時間のイベントを取得するスクリプトの想定です。

```yaml
on:
  schedule:
    - cron: "*/15 * * * *"
jobs:
  slo:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: pnpm install --frozen-lockfile
      - run: ./scripts/fetch-events.sh > events.jsonl
      - run: node scripts/slo-alert.ts events.jsonl
        env:
          SLACK_WEBHOOK_URL: ${{ secrets.SLACK_WEBHOOK_URL }}
```

#### ポイント：トリガ

- Honeycomb などのツールを使う場合は、そのツールのトリガや SLO 機能を使えばよい。スクリプトは、ツールに頼らず判定の仕組みを理解するための例である。
- しきい値の `1 - AVAILABILITY_SLO.objective` は 0.01、つまり 1% である。本文の「0.01% を超えたら」という表記は、値としては 1% を指す。
- スクリプトはユースケースを呼ぶだけである。時刻の読み取りや SLI の計算には、API と同じ services・domain の関数を使う。
- 終了コードを 1 にしているので、CI の画面でも失敗として目立つ。
- 通知先はメールや Slack から始め、運用が固まったらオンコールの仕組みにつなぐ。

## 12.3 本番環境でのテストでできること

### 12.3.1 合成ユーザーを使ったテスト

#### 本の例：本番環境でユーザーフローを模倣する

本では、一連の API を呼び出すオートメーションで本物のユーザーのようにふるまう合成ユーザーを作り、アラートがトリガされるかを観察します。
そのための検討事項として、次の3つを挙げています。

- テストを実ユーザーから隠しておけるか。
- テストデータがセキュリティに影響を与えないことを保証できるか。
- テストによるイベントと実ユーザーによるイベントを区別できるか。

#### TypeScript 版：予約を作って片付ける合成ユーザー

本番環境で「管理者がログインして予約を作り、予約状況を確かめてから取り消す」ユーザーフローを模倣する合成ユーザーです（`scripts/synthetic-user.ts`）。
3つの検討事項には、次のように答えています。

- 実ユーザーが予約しないテスト専用の部屋（`SYNTHETIC_ROOM_ID`）と、遠い未来の日付を使う。
- 管理者のパスワードは環境変数で渡し、作ったデータは `finally` で必ず片付ける。
- すべてのリクエストに `User-Agent` と `X-Synthetic-User` の目印を付ける。

```ts
import { BookingConfirmationSchema, BookingSchema, CredentialsSchema, TokenSchema } from "#/routes";

const baseUrl = process.env.BASE_URL ?? "http://localhost:3000";
const roomid = Number(process.env.SYNTHETIC_ROOM_ID ?? 99);

const headers = {
  "Content-Type": "application/json",
  "User-Agent": "rbp-synthetic-user/1.0",
  "X-Synthetic-User": "true",
};

const step = async (name: string, expected: number, run: () => Promise<Response>) => {
  const start = performance.now();
  const response = await run();
  const ms = Math.round(performance.now() - start);
  console.info(JSON.stringify({ step: name, status: response.status, ms }));
  if (response.status !== expected) {
    throw new Error(`${name}: expected ${expected} but was ${response.status}`);
  }
  return response;
};

const credentials = CredentialsSchema.parse({
  username: "admin",
  password: process.env.ADMIN_PASSWORD ?? "password",
});
const login = await step("login", 200, () =>
  fetch(`${baseUrl}/auth/login`, { method: "POST", headers, body: JSON.stringify(credentials) }),
);
const { token } = TokenSchema.parse(await login.json());

const booking = BookingSchema.parse({
  roomid,
  firstname: "Synthetic",
  lastname: "User",
  depositpaid: false,
  bookingdates: { checkin: "2099-01-01", checkout: "2099-01-02" },
});
const created = await step("create booking", 201, () =>
  fetch(`${baseUrl}/booking/`, { method: "POST", headers, body: JSON.stringify(booking) }),
);
const { bookingid } = BookingConfirmationSchema.parse(await created.json());

try {
  await step("summary", 200, () =>
    fetch(`${baseUrl}/booking/summary?roomid=${roomid}`, { headers }),
  );
} finally {
  await step("delete booking", 202, () =>
    fetch(`${baseUrl}/booking/${bookingid}`, {
      method: "DELETE",
      headers: { ...headers, Cookie: `token=${token}` },
    }),
  );
}
```

```text
$ BASE_URL=http://localhost:3000 node scripts/synthetic-user.ts
{"step":"login","status":200,"ms":30}
{"step":"create booking","status":201,"ms":3}
{"step":"summary","status":200,"ms":2}
{"step":"delete booking","status":202,"ms":22}
```

このとき、API 側では 12.1.5 のミドルウェアが次のようなイベントを出力しました（抜粋）。

```text
{"method":"POST","route":"/auth/login","status_code":200,"user_agent":"rbp-synthetic-user/1.0","synthetic":true}
{"method":"POST","route":"/booking","status_code":201,"user_agent":"rbp-synthetic-user/1.0","synthetic":true}
{"method":"GET","route":"/booking/summary","status_code":200,"user_agent":"rbp-synthetic-user/1.0","synthetic":true}
{"method":"POST","route":"/auth/validate","status_code":200,"user_agent":"node","synthetic":false}
{"method":"DELETE","route":"/booking/:id","status_code":202,"user_agent":"rbp-synthetic-user/1.0","synthetic":true}
```

#### ポイント：合成ユーザー

- 実ユーザーから隠すため、テスト専用の部屋と遠い未来の日付を使い、`finally` で必ず予約を削除している。
- リクエストとレスポンスは、API と同じ生成済みのスキーマで検証している。使うのは `CredentialsSchema`、`BookingSchema`、`BookingConfirmationSchema`、`TokenSchema` である。
- 型アサーション（`as`）を使わないので、応答の形が変わればその場で失敗する。
- 部屋の ID は `RoomId` のブランド型なので、`BookingSchema.parse` を通した値だけが部屋の ID になる。環境変数に 0 や小数を渡すと、リクエストを送る前に失敗する。
- セキュリティのため、管理者のパスワードは環境変数で渡す。本番では合成ユーザー専用の権限の小さいアカウントを用意するのが望ましい。
- 区別のため、`User-Agent` と `X-Synthetic-User` ヘッダーを付けている。12.1.4 の `makeSliReport` はこの印で合成ユーザーを SLI から除く。
- 上のイベントでは、booking API が内部で呼んだ `POST /auth/validate` が `synthetic: false` になっている。印をサービス間で引き継ぐには、OpenTelemetry のトレースやバゲッジで伝える必要がある。
- 本の注記にあるとおり、合成ユーザーはスモークテストとは目的が違う。合成ユーザーの目的は、イベントを生み出して SLO を満たしているかを確かめることである。

### 12.3.2 仮説のテスト

#### 本の例：GET /room/ のページ分割の A/B テスト

本では、`GET /room/` で部屋をページ分割する新機能にユーザーがどう反応するかを、A/B テストで調べる例を挙げています。
50% のユーザーにはページ分割を、残りの 50% には従来のリストを見せ、各グループのイベントを比べます。

#### TypeScript 版：GET /room を TypeSpec で定義する

TypeScript 版には room API がないので、部屋の一覧を返す `GET /room` を TypeSpec に足します。
グループ A（ページ分割）だけが `page` を使うので、レスポンスの `page` は省略可能にしています。
部屋の ID は、ルートの `main.tsp` のブランド型のスカラー `RoomId` を使います。
部屋の配列は `RoomList`（`Array<Room>`）という名前のモデルにしています。
`page` と合わせたレスポンスは `RoomPage` です。
エラーはルートの `main.tsp` の `BadRequestResponse`（本文は `ErrorBody`）を使い回します。
`examples/ch12-production/main.tsp` は次のとおりです。

```tsp
/**
 * 第12章：A/B テストの題材の GET /room（部屋の一覧）を足す。
 * booking・auth・message API の定義（ルートの main.tsp）はそのまま読み込み、エラーの形をそろえる。
 */
import "../../main.tsp";

using Http;
using OpenAPI;

namespace RestfulBookerPlatform;

/** 部屋 */
@example(#{ roomid: 1, roomName: "101" })
model Room {
  /** 部屋の ID（ルートの main.tsp のブランド型 RoomId） */
  roomid: RoomId;

  /** 部屋の名前 */
  roomName: string;
}

/** 部屋の配列 */
model RoomList is Array<Room>;

/** 部屋の一覧のページ */
@example(#{ rooms: #[#{ roomid: 1, roomName: "101" }], page: 1 })
model RoomPage {
  /** 部屋 */
  rooms: RoomList;

  /** 表示しているページ。ページ分割しないグループ（B）では省略する */
  @minValue(1)
  page?: int32;
}

/** room API */
@tag("Room")
@route("/room")
namespace Rooms {
  /**
   * 部屋の一覧を返す。宿泊客が使うので認証はいらない。
   * A/B テストのグループ A にはページ分割した一覧を、グループ B には全件を返す
   */
  @useAuth(NoAuth)
  @get
  @operationId("listRooms")
  op listRooms(
    /** ページ番号（1 から）。グループ B では無視する */
    @query @minValue(1) @example(1) page?: int32 = 1,
  ): RoomPage | BadRequestResponse;
}
```

`hono-takibi.config.ts` の `input` をこの TypeSpec に向けて、`src/routes/index.ts` を生成します。
`GET /room` に関わる部分は次のとおりです（抜粋）。
設定は `exportSchemas: true`、`exportSecuritySchemes: true`、`readonly: true` です。
テンプレートは `template: { routeHandler: true }` です。
ルート、スキーマ、`ApiKeyAuthSecurityScheme` が export され、型は export されません。
Zod スキーマには `.readonly()` が付き、ルートの定義は `as const` になります。
`roomid` は `main.tsp` の `RoomIdSchema`（`.brand<'RoomId'>()`）を参照しています。
`page` の `@minValue(1)` と既定値 `= 1` は、`z.int32().min(1)` と `.default(1)` になっています。

<!-- prettier-ignore -->
```ts
export const RoomSchema = z
  .object({
    roomid: RoomIdSchema.openapi({
      description: '部屋の ID（ルートの main.tsp のブランド型 RoomId）',
    }),
    roomName: z.string().openapi({ description: '部屋の名前' }),
  })
  .readonly()
  .openapi({
    required: ['roomid', 'roomName'],
    description: '部屋',
    example: { roomid: 1, roomName: '101' },
  })
  .openapi('Room')

export const RoomListSchema = z
  .array(RoomSchema)
  .readonly()
  .openapi({ description: '部屋の配列' })
  .openapi('RoomList')

export const RoomPageSchema = z
  .object({
    rooms: RoomListSchema.openapi({ description: '部屋' }),
    page: z
      .int32()
      .min(1)
      .exactOptional()
      .openapi({ description: '表示しているページ。ページ分割しないグループ（B）では省略する' }),
  })
  .readonly()
  .openapi({
    required: ['rooms'],
    description: '部屋の一覧のページ',
    example: { rooms: [{ roomid: 1, roomName: '101' }], page: 1 },
  })
  .openapi('RoomPage')
```

<!-- prettier-ignore -->
```ts
export const getRoomRoute = createRoute({
  method: 'get',
  path: '/room',
  tags: ['Room'],
  description:
    '部屋の一覧を返す。宿泊客が使うので認証はいらない。\nA/B テストのグループ A にはページ分割した一覧を、グループ B には全件を返す',
  operationId: 'listRooms',
  request: {
    query: z.object({
      page: z
        .preprocess(
          (val) =>
            typeof val === 'string' &&
            /^-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(val) &&
            (!/^-?\d+$/.test(val) || Number.isSafeInteger(Number(val)))
              ? Number(val)
              : val,
          z.int32().min(1),
        )
        .default(1)
        .exactOptional()
        .openapi({
          param: {
            name: 'page',
            in: 'query',
            required: false,
            description: 'ページ番号（1 から）。グループ B では無視する',
            schema: { type: 'integer', format: 'int32', minimum: 1, default: 1 },
            explode: false,
          },
        }),
    }),
  },
  responses: {
    200: {
      description: 'The request has succeeded.',
      content: { 'application/json': { schema: RoomPageSchema } },
    },
    400: {
      description: '400 Bad Request：リクエストの形式や値が不正',
      content: { 'application/json': { schema: ErrorBodySchema } },
    },
  },
  security: [{}],
} as const)
```

#### TypeScript 版：振り分けとイベントへの記録

template モードなので、`Room` タグのハンドラの雛形 `src/handlers/room.ts` も生成されます。
`src/index.ts` には `.openapi(getRoomRoute, getRoomRouteHandler)` が足されます。
`src/handlers/index.ts` に足される `export * from './room'` は、ほかの行と同じく `'./room.ts'` に直します。
Node は、拡張子のない相対パスを解決しないためです。

<!-- prettier-ignore -->
```ts
import type { RouteHandler } from '@hono/zod-openapi'
import type { getRoomRoute } from '#/routes'

export const getRoomRouteHandler: RouteHandler<typeof getRoomRoute> = async (c) => {}
```

ここからは、ほかの API と同じく「データと関数」で中身を書きます。
グループの決め方とページ分割は判断なので、domain の純粋関数にします（`src/domain/room.ts`）。
乱数は domain では作らず、`roll` として入力で受け取ります。

```ts
import * as z from "zod";

import { PAGE_SIZE, VARIANTS } from "#/constants";

export const MakeVariantInput = z
  .object({
    saved: z.string().exactOptional().meta({
      description: "Cookie に保存されていたグループ。まだ確かめていない文字列",
      example: "B",
    }),
    roll: z.number().min(0).lt(1).meta({ description: "0 以上 1 未満の乱数", example: 0.2 }),
  })
  .readonly()
  .meta({ description: "A/B テストのグループを決める入力", example: { saved: "B", roll: 0.2 } });

/**
 * A/B テストのグループを決める（第12章）。保存されたグループがあればそれを使い、なければ乱数で半分ずつに分ける。
 *
 * @param input.saved - Cookie に保存されていたグループ
 * @param input.roll - 0 以上 1 未満の乱数
 * @returns グループ（'A' はページ分割した一覧、'B' は従来の全件の一覧）
 * @example
 * makeVariant({ saved: 'B', roll: 0.2 }) // 'B'
 * makeVariant({ saved: 'C', roll: 0.49 }) // 'A'
 */
export function makeVariant(input: z.infer<typeof MakeVariantInput>) {
  return VARIANTS.find((variant) => variant === input.saved) ?? (input.roll < 0.5 ? "A" : "B");
}

export const MakeRoomPageInput = z
  .object({
    rooms: z
      .array(
        z
          .object({
            roomid: z
              .int32()
              .min(1)
              .brand<"RoomId">()
              .meta({ description: "部屋の ID", example: 1 }),
            roomName: z.string().meta({ description: "部屋の名前", example: "101" }),
          })
          .readonly()
          .meta({ description: "部屋", example: { roomid: 1, roomName: "101" } }),
      )
      .readonly()
      .meta({ description: "部屋の一覧", example: [{ roomid: 1, roomName: "101" }] }),
    variant: z.enum(VARIANTS).meta({ description: "A/B テストのグループ", example: "A" }),
    page: z.int32().min(1).meta({ description: "ページ番号（1 から）", example: 1 }),
  })
  .readonly()
  .meta({
    description: "グループに合わせて部屋の一覧のページを作る入力",
    example: { rooms: [{ roomid: 1, roomName: "101" }], variant: "A", page: 1 },
  });

/**
 * グループに合わせて、部屋の一覧のページを作る。グループ B はページ分割せずに全件を返す。
 *
 * @param input.rooms - 部屋の一覧
 * @param input.variant - A/B テストのグループ
 * @param input.page - ページ番号（1 から）
 * @returns 部屋の一覧のページ。グループ A だけが page を持つ
 * @example
 * makeRoomPage({ rooms, variant: 'A', page: 2 }) // { rooms: 11〜20 番目の部屋, page: 2 }
 * makeRoomPage({ rooms, variant: 'B', page: 2 }) // { rooms }
 */
export function makeRoomPage(input: z.infer<typeof MakeRoomPageInput>) {
  const { rooms, variant, page } = input;
  if (variant === "B") return { rooms } as const;
  return { rooms: rooms.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), page } as const;
}
```

乱数は services の `drawRandom` で引きます（`src/services/clock.ts`）。
部屋は固定のデータなので、`src/services/rooms.ts` の中に持ちます。

````ts
export const DrawRandomInput = z
  .object({})
  .readonly()
  .meta({ description: "乱数を引く入力（項目はない）", example: {} });

/**
 * 0 以上 1 未満の乱数を引く。乱数は呼ぶたびに変わるので、domain ではなくここで引く。
 *
 * ```mermaid
 * flowchart LR
 *   A[Math.random] --> B[0 以上 1 未満の乱数]
 * ```
 *
 * @param input.（なし） - 項目はない。{} を渡す
 * @returns 0 以上 1 未満の乱数
 */
export function drawRandom(input: z.infer<typeof DrawRandomInput>) {
  void input;
  return Math.random();
}
````

````ts
import * as z from "zod";

import { ROOM_COUNT } from "#/constants";

const rooms = Array.from(
  { length: ROOM_COUNT },
  (_, i) =>
    ({
      roomid: z
        .int32()
        .min(1)
        .brand<"RoomId">()
        .parse(i + 1),
      roomName: `${101 + i}`,
    }) as const,
);

export const ListRoomsInput = z
  .object({})
  .readonly()
  .meta({ description: "すべての部屋を読む入力（項目はない）", example: {} });

/**
 * すべての部屋を返す（101 号室から ROOM_COUNT 室の固定のデータ）。
 *
 * ```mermaid
 * flowchart LR
 *   A[rooms] --> B[部屋の一覧]
 * ```
 *
 * @param input.（なし） - 項目はない。{} を渡す
 * @returns すべての部屋
 */
export function listRooms(input: z.infer<typeof ListRoomsInput>) {
  void input;
  return rooms;
}
````

ユースケース（`src/usecases/room.ts`）は、乱数を引いてグループを決め、グループに合わせて部屋の一覧を作ります。

````ts
import * as z from "zod";

import * as RoomDomain from "#/domain";
import * as RoomService from "#/services";

export const ReadRoomPageInput = z
  .object({
    savedVariant: z.string().exactOptional().meta({
      description: "Cookie に保存されていた A/B テストのグループ。まだ確かめていない文字列",
      example: "A",
    }),
    page: z.int32().min(1).meta({ description: "ページ番号（1 から）", example: 1 }),
  })
  .readonly()
  .meta({ description: "部屋の一覧を読む入力", example: { savedVariant: "A", page: 1 } });

/**
 * A/B テストのグループを決め、グループに合わせて部屋の一覧を読む（第12章）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant S as RoomService
 *   participant D as RoomDomain
 *   U->>S: drawRandom
 *   S-->>U: 乱数
 *   U->>D: makeVariant（保存されたグループと乱数）
 *   D-->>U: グループ
 *   U->>S: listRooms
 *   S-->>U: すべての部屋
 *   U->>D: makeRoomPage
 *   D-->>U: 部屋の一覧のページ
 * ```
 *
 * @param input.savedVariant - Cookie に保存されていたグループ
 * @param input.page - ページ番号（1 から）
 * @returns 決めたグループと、部屋の一覧のページ
 */
export function readRoomPage(input: z.infer<typeof ReadRoomPageInput>) {
  const variant = RoomDomain.makeVariant({
    ...(input.savedVariant === undefined ? {} : { saved: input.savedVariant }),
    roll: RoomService.drawRandom({}),
  });
  const roomPage = RoomDomain.makeRoomPage({
    rooms: RoomService.listRooms({}),
    variant,
    page: input.page,
  });
  return { variant, roomPage } as const;
}
````

ハンドラは、検証済みの `page` と Cookie に保存されたグループを受け取って、ユースケースを1つ呼びます。
グループの Cookie（`Set-Cookie`）はハンドラで付け、イベントの属性 `ab.room_pagination` にも記録します。

````ts
import type { RouteHandler } from "@hono/zod-openapi";
import { getCookie, setCookie } from "hono/cookie";
import { getRoomRoute, RoomPageSchema } from "#/routes";
import * as RoomUseCase from "#/usecases";

/**
 * `GET /room` ハンドラ。A/B テストのグループに合わせて部屋の一覧を返す（第12章）。
 * グループは Cookie に保存し、イベントの属性 ab.room_pagination にも残す。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as Client
 *   participant H as Handler
 *   participant U as UseCase
 *   C->>H: GET /room?page=1（Cookie: ab_room_pagination）
 *   H->>U: readRoomPage
 *   U-->>H: グループと部屋の一覧のページ
 *   Note over H: グループが変わったら Cookie を付け、イベントに記録する
 *   H-->>C: 200 RoomPage
 * ```
 */
export const getRoomRouteHandler: RouteHandler<typeof getRoomRoute> = async (c) => {
  const data = c.req.valid("query");
  const saved = getCookie(c, "ab_room_pagination");
  const result = RoomUseCase.readRoomPage({
    ...(saved === undefined ? {} : { savedVariant: saved }),
    page: data.page ?? 1,
  });
  if (saved !== result.variant) {
    setCookie(c, "ab_room_pagination", result.variant, {
      path: "/",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      maxAge: 14 * 24 * 60 * 60,
    });
  }
  c.set("event", { ...c.get("event"), "ab.room_pagination": result.variant });
  return c.json(RoomPageSchema.parse(result.roomPage), 200);
};
````

12.1.5 のミドルウェアと組み合わせてリクエストを送ると、グループごとに次のレスポンスになりました。
レスポンスの1列目は部屋の数とページ、400 のときは `errors` の中身を表示しています。

```text
GET /room (ab_room_pagination=A) -> 200 {"rooms":10,"page":1}
GET /room?page=2 (ab_room_pagination=A) -> 200 {"rooms":10,"page":2}
GET /room (ab_room_pagination=B) -> 200 {"rooms":25}
GET /room?page=0 (ab_room_pagination=A) -> 400 ["page: Too small: expected number to be >=1"]
```

API を起動して、グループ A、グループ B、グループ A の2ページ目、`page=0` の順に送ったときのイベントは次のとおりです（抜粋）。

```text
{"ab.room_pagination":"A","route":"/room","status_code":200,"duration_ms":0.8,"http_error":0,"synthetic":false}
{"ab.room_pagination":"B","route":"/room","status_code":200,"duration_ms":0.2,"http_error":0,"synthetic":false}
{"ab.room_pagination":"A","route":"/room","status_code":200,"duration_ms":0.2,"http_error":0,"synthetic":false}
{"route":"/room","status_code":400,"duration_ms":0.2,"http_error":0,"synthetic":false}
```

Cookie を持たずに送ると、決めたグループが次の `Set-Cookie` で返りました。

```http
Set-Cookie: ab_room_pagination=B; Max-Age=1209600; Path=/; HttpOnly; Secure; SameSite=Lax
```

グループごとの比較は、可観測性ツールで次のようなクエリにします。

```text
VISUALIZE: COUNT, AVG(http_error), P95(duration_ms)
WHERE: route = /room
GROUP BY: ab.room_pagination
```

グループの決め方とページ分割は、乱数の値を決めて確かめられます（`src/domain/room.test.ts`）。

```ts
import { describe, expect, test } from "vitest";

import { MakeRoomPageInput, MakeVariantInput, makeRoomPage, makeVariant } from "./room.ts";

describe("makeVariant", () => {
  test.each([
    [{ saved: "B", roll: 0.2 }, "B"],
    [{ saved: "C", roll: 0.49 }, "A"],
    [{ roll: 0.5 }, "B"],
  ] as const)("%o なら %s", (input, expected) => {
    expect(makeVariant(MakeVariantInput.parse(input))).toBe(expected);
  });
});

describe("makeRoomPage", () => {
  const rooms = Array.from({ length: 25 }, (_, i) => ({ roomid: i + 1, roomName: `${101 + i}` }));

  test("グループ A は10室ずつに分ける", () => {
    const page = makeRoomPage(MakeRoomPageInput.parse({ rooms, variant: "A", page: 3 }));
    expect(page.rooms.map((room) => room.roomName)).toEqual(["121", "122", "123", "124", "125"]);
    expect(page).toHaveProperty("page", 3);
  });

  test("グループ B は全件を返し、page を持たない", () => {
    const page = makeRoomPage(MakeRoomPageInput.parse({ rooms, variant: "B", page: 3 }));
    expect(page.rooms).toHaveLength(25);
    expect(page).not.toHaveProperty("page");
  });
});
```

#### ポイント：A/B テスト

- `GET /room` のルート、`page` の検証、レスポンスの形、ハンドラの雛形は TypeSpec から生成した。手書きしたのは、domain の純粋関数、services、ユースケース、ハンドラの中身である。
- グループの決め方（`makeVariant`）とページ分割（`makeRoomPage`）は純粋関数である。乱数の値は `MakeVariantInput.parse({ saved: 'C', roll: 0.49 })` のように決めて確かめられる。
- 乱数は services の `drawRandom` が引き、Cookie の読み書きはハンドラが行う。振り分けをミドルウェアにしなかったので、「domain を呼ぶのはユースケースだけ」という層の決まりを守れる。
- `/room` も同じアプリ（`src/index.ts`）に登録する。検証エラーは、入口にインラインで書いた `defaultHook` が、TypeSpec の宣言どおり `ErrorBody` の 400 にする。
- 検証エラーの 400 はハンドラまで届かないので、イベントに `ab.room_pagination` が付かない。入力の誤りもグループごとのエラー率で見たいなら、グループの決定を検証より前に移す必要がある。
- グループを Cookie に保存しているので、同じユーザーにはいつも同じ表示が返る。実験の途中で表示が変わると結果が歪む。
- イベントにグループを記録しておけば、エラー率や応答時間を SLO と同じ仕組みで比べられる。
- 本の「計画立案」にあたる、何をもって成功とするか（例: ページ分割でエラー率が上がらず、2ページ目以降も閲覧される）は、実験を始める前に決めておく。
- 本格的な実験では、振り分けの比率や対象を変えられるフィーチャーフラグのサービスを使うと、デプロイせずに実験を止められる。

## 12.4 本番環境でのテストによるテスト戦略の対象の拡大

本では、本番環境でのテストはイマジネーション（ユーザーがどう操作するか）とインプリメンテーション（実際のシナリオでどう動作するか）の両方を学べると述べています。
この文書の例を、その2つに分けると次のようになります。

| 深まる理解                 | TypeScript 版の例                                                            |
| -------------------------- | ---------------------------------------------------------------------------- |
| イマジネーションの側       | A/B テストのグループごとのイベント、ルートごとのリクエスト数                 |
| インプリメンテーションの側 | ルートごとのエラー率と応答時間、サービス間のトレース、SLO とエラーバジェット |

## まとめ

- SLO と SLA は `as const` の定数に、SLI は「良いリクエスト」を判定する純粋関数にして domain に置くと、アラートや集計が同じ定義を参照でき、テストもできる。
- 時刻と乱数は services で作り、ユースケースが domain に渡す。domain は同じ入力に同じ答えを返すので、時計や乱数を止めずにテストできる。
- `hono/logger` は人間が読むためのログである。本番環境でのテストには、`requestId` と `routePath` を使って1リクエスト1イベントを出力するミドルウェアが向いている。
- Honeycomb の beeline は、OpenTelemetry の SDK と Hono のミドルウェアに置き換えられる。送り先は環境変数で切り替えられるので、ツールの選択をあとから見直せる。
- Honeycomb の派生列 `IF(GTE($response.statuscode, 500), 1, 0)` は、イベントの `http_error` 属性で置き換えられる。定義もコードとしてレビューできる。
- トリガ「Error Rate >= 1%」は、SLO の定数からしきい値を計算するスクリプトとして書ける。
- 合成ユーザーには目印のヘッダーを付け、テスト専用のデータを使い、必ず後片付けをする。イベントで実ユーザーと区別できれば、SLI を汚さずに本番を確かめられる。
- A/B テストは、振り分けたグループをイベントに記録すれば、SLO と同じ仕組みでグループを比較できる。
- 題材の `GET /room` は TypeSpec で定義して hono-takibi でルートとハンドラの雛形を生成した。振り分けの判断は domain の純粋関数に、乱数は services に、Cookie はハンドラに分けて書いた。
