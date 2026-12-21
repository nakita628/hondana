---
title: "第10章 パフォーマンステスト（TypeScript 版）"
---

[第10章の要約](https://github.com/takibilab/tsundoku/blob/main/web-api-testing/part3/chapter10.md)に出てくる例を、TypeScript で書き直したものです。
本では Apache JMeter の GUI でテスト計画を組み立てますが、ここでは負荷テストツールの k6 に TypeScript のスクリプトを渡します。
テスト対象は、このリポジトリの Hono 版 restful-booker-platform（`pnpm dev` で起動する 3000 番の booking API）です。
API 側のコード（Zod のスキーマと `createRoute`）は手書きしません。
TypeSpec で定義し、[hono-takibi](https://hono-takibi.dev/) で生成した `@hono/zod-openapi` のコードを使います。
この章で足すルートの TypeSpec は [`examples/ch10-performance/main.tsp`](https://github.com/takibilab/tsundoku/blob/main/web-api-testing-typeScript/examples/ch10-performance/main.tsp) にあります。
負荷テストのスクリプト（k6）やデータ準備のスクリプトは手書きです。
リクエストやレスポンスの型には、API と同じ生成済みのスキーマ（`src/routes/index.ts` の `XxxSchema`）を使います。

この文書で扱う例は次のとおりです。

| 節     | 本の例                                                        | TypeScript 版                                                    |
| ------ | ------------------------------------------------------------- | ---------------------------------------------------------------- |
| 10.1.1 | ランプアッププロファイルの変更でテストを使い分ける            | k6 の `scenarios` をプロファイルごとに定義する                   |
| 10.1.3 | 性能目標「40人で可用性95%以上」と KPI                         | k6 の `thresholds`、TypeSpec から生成した KPI ルートとポーリング |
| 10.1.4 | ユーザーフロードキュメント                                    | ユーザーフローを TypeScript のオブジェクトで書く                 |
| 10.2.1 | JMeter のインストールと分散セットアップ                       | k6 の導入、`k6 archive` と実行セグメント                         |
| 10.2.2 | スレッドグループ、ヘッダー、サンプラー、タイマー、CSV、リスナ | `group`、`http`、`sleep`、`SharedArray`、`handleSummary`         |
| 10.2.2 | 最終リハーサル                                                | `k6 run --vus 1 --iterations 1`                                  |
| 10.3.1 | データのロードと CLI モードでの実行                           | データ準備スクリプトと `k6 run --out csv=...`                    |
| 10.3.2 | 結果と KPI の比較                                             | `hono/timing` の Server-Timing と k6 のカスタム指標              |
| 10.4   | パフォーマンステストの要件の設定                              | しきい値を CI で失敗させる要件として扱う                         |

## 10.1 パフォーマンステストの計画

### ツールの選択：k6 を使う理由

本の JMeter に代わるツールとして、この文書では [Grafana k6](https://grafana.com/docs/k6/latest/) を使います。
TypeScript で書ける負荷テストツールにはいくつかの候補があり、比較すると次のようになります。

| ツール     | スクリプト                    | 向いている用途                                    |
| ---------- | ----------------------------- | ------------------------------------------------- |
| k6         | JavaScript / TypeScript       | ユーザーフローを再現するシナリオ、CI での合否判定 |
| Artillery  | YAML（処理は JS / TS で拡張） | 設定ファイル中心のシナリオ                        |
| autocannon | Node.js の API / CLI          | 1つのエンドポイントのスループット計測             |

- k6 は v0.57 以降、`.ts` のスクリプトをそのまま実行できる（それより前は `--compatibility-mode=experimental_enhanced` が必要だった）。
- JMeter のテスト計画の要素に対応する API がそろっている。`group` はシンプルコントローラ、`sleep` は定数タイマー、`check` はアサーションにあたる。
- しきい値（`thresholds`）を満たさないと終了コード 99 で終わるので、性能目標をそのまま CI の合否にできる。
- 既定で CLI から実行するツールなので、JMeter の「GUI モードではなく CLI モードで」という注意が要らない。
- 一方、k6 のスクリプトは Node.js ではなく k6 自身（Go 製）のランタイムで動く。`node:fs` や npm のパッケージ、Hono のコードは実行時に読み込めない。

### 10.1.1 パフォーマンステストのタイプ

#### 本の例：ランプアッププロファイルによる使い分け

本では、テストのタイプの違いは「負荷の量」であり、スクリプトは「ランプアッププロファイル」を変えるだけで再利用できると説明しています。

| タイプ             | 与える負荷                                     |
| ------------------ | ---------------------------------------------- |
| ロードテスト       | 妥当な水準・予想される水準のリクエスト         |
| ストレステスト     | 限界に達するまで仮想ユーザー数をゆっくり上げる |
| ソークテスト       | 少量の負荷を何時間も与え続ける                 |
| ベースラインテスト | 単一の仮想ユーザーで指定回数だけ実行           |

#### TypeScript 版：k6 のシナリオでプロファイルを定義する

k6 では、ランプアッププロファイルを `scenarios` の `executor` と `stages` で表します。
4つのタイプをプロファイルとして `perf/profiles.ts` に定義し、環境変数 `PROFILE` で選べるようにします（スクリプト全体は 10.2.2 にあります）。
ユーザーフローのスクリプトは同じまま、このオブジェクトだけを切り替えます。

```ts
import type { Scenario } from "k6/options";

export const profiles = {
  baseline: { executor: "per-vu-iterations", vus: 1, iterations: 20, maxDuration: "30m" },
  load: {
    executor: "ramping-vus",
    startVUs: 0,
    stages: [
      { duration: "2m", target: 2 },
      { duration: "8m", target: 2 },
    ],
  },
  stress: {
    executor: "ramping-vus",
    startVUs: 0,
    stages: [
      { duration: "5m", target: 40 },
      { duration: "5m", target: 80 },
      { duration: "5m", target: 160 },
      { duration: "2m", target: 0 },
    ],
  },
  soak: { executor: "constant-vus", vus: 2, duration: "8h" },
} as const satisfies Record<string, Scenario>;

export type Profile = keyof typeof profiles;

export const isProfile = (name: string | undefined): name is Profile =>
  name !== undefined && Object.hasOwn(profiles, name);
```

| プロファイル | 負荷のかけ方                                                     |
| ------------ | ---------------------------------------------------------------- |
| `baseline`   | 単一の仮想ユーザーで 20 回だけ実行する                           |
| `load`       | ユーザーフローどおり、2分かけて2人まで増やし、合計10分続ける     |
| `stress`     | 目標の40人を超えて、エラーが出るまでゆっくり増やし、最後に下げる |
| `soak`       | 2人の少ない負荷を8時間与え続ける                                 |

```sh
k6 run -e PROFILE=baseline perf/admin-makes-a-booking.ts
k6 run -e PROFILE=stress perf/admin-makes-a-booking.ts
```

#### ポイント：プロファイル

- JMeter のスレッドグループの「スレッド数」「Ramp-Up 期間」「ループ回数」は、k6 では `executor` の種類と `stages` に分かれている。
- `ramping-vus` は `stages` の `target` に向けて仮想ユーザー数を直線的に増減させる。「1分ごとに1人追加」は `{ duration: '2m', target: 2 }` で表せる。
- 「手動で強制終了するまで無限ループ」は、k6 では `duration` で終了時刻を決めることに置き換わる。終了を忘れて環境を占有することがない。
- `as const satisfies Record<string, Scenario>` は、各プロファイルが k6 の `Scenario` の形かを確かめる。キーの名前（`'baseline' | 'load' | ...`）は型に残る。
- `isProfile` は、環境変数の文字列がプロファイルの名前のどれかであるかを確かめる型ガードである。
- ベースラインテストの結果をほかのプロファイルの結果と比べられるよう、同じスクリプトで実行するのが大切である。

### 10.1.3 パフォーマンステストの目標の明確化と KPI（重要性能指標）

#### 本の例：性能目標と KPI

本では restful-booker-platform の性能目標を次のように決めました。

```text
40人の仮想ユーザーがシステムに接続しているときの可用性が95%以上になること。
```

また、ツールの計測値だけでは原因がわからないため、低水準 KPI（CPU、RAM など）やサーバー KPI をあわせて追跡します。
本では Docker をポーリングして CPU 使用率やメモリ使用率を得る例が挙がっています。

#### TypeScript 版：目標をしきい値にする

性能目標は、k6 の `thresholds` にそのまま書けます（10.2.2 のスクリプトの抜粋）。

```ts
const profile = isProfile(__ENV.PROFILE) ? __ENV.PROFILE : "load";

export const options: Options = {
  scenarios: { admin_makes_a_booking: profiles[profile] },
  thresholds: {
    http_req_failed: ["rate<0.05"],
    checks: ["rate>0.95"],
    "http_req_duration{name:POST /booking/}": ["p(90)<2000"],
  },
};
```

| しきい値                                   | 意味                                                                        |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| `http_req_failed: ['rate<0.05']`           | 性能目標「可用性 95% 以上」。想定外のステータスコードの割合が 5% 未満       |
| `checks: ['rate>0.95']`                    | `check`（アサーション）の成功率も 95% 以上                                  |
| `'http_req_duration{name:POST /booking/}'` | ユーザーフローのシステム時間（2000ミリ秒）を目安に、上位10%を除いた応答時間 |

#### TypeScript 版：サーバー KPI のルートを TypeSpec で定義する

Spring Boot の Actuator にあたる仕組みが Hono にはないので、KPI を返すルートを booking API に足します。
Node.js の API サーバーでは、メモリと CPU に加えて「イベントループの遅延」が代表的な KPI になります。
ルートは手書きせず、TypeSpec に書いてから hono-takibi で生成します。
ルートの `main.tsp` を読み込み、`Bookings` 名前空間に op を1つ足すだけです。
モデルには `@example` を付け、op には `@operationId` を付けています。
エラーは `main.tsp` の `BadRequestResponse`、`ForbiddenResponse`、`ServiceUnavailableResponse` を使い回します。
本文はどれも `ErrorBody` です。
トークンは auth API に問い合わせて確かめるので、`DELETE /booking/{id}` と同じく、auth API が止まっているときの 503 も宣言しています。
`examples/ch10-performance/main.tsp` は次のとおりです。

```tsp
/**
 * 第10章：パフォーマンステストの間にサーバー KPI を集めるルートを、booking API に足す。
 * booking・auth・message API の定義（ルートの main.tsp）はそのまま読み込む。
 * バイト数やマイクロ秒は int32 に収まらないことがある。int64 や safeint にすると hono-takibi は
 * z.int64()（bigint）を生成し、JSON にできないので、桁の制限がない integer を使う。
 */
import "../../main.tsp";

using Http;
using OpenAPI;

namespace RestfulBookerPlatform;

/** パフォーマンステストの間に集めるサーバー KPI */
@example(#{
  residentMemoryBytes: 52428800,
  heapUsedBytes: 20971520,
  cpuUserMicroseconds: 1250000,
  cpuSystemMicroseconds: 310000,
  eventLoopDelayP99Milliseconds: 12.5,
  uptimeSeconds: 3600,
})
model ServerMetrics {
  /** プロセスの常駐メモリ（バイト） */
  @minValue(0)
  residentMemoryBytes: integer;

  /** V8 のヒープの使用量（バイト） */
  @minValue(0)
  heapUsedBytes: integer;

  /** 起動からのユーザー CPU 時間（マイクロ秒） */
  @minValue(0)
  cpuUserMicroseconds: integer;

  /** 起動からのシステム CPU 時間（マイクロ秒） */
  @minValue(0)
  cpuSystemMicroseconds: integer;

  /** 前回の取得からのイベントループの遅延の 99 パーセンタイル（ミリ秒） */
  @minValue(0)
  eventLoopDelayP99Milliseconds: float64;

  /** 起動してからの秒数 */
  @minValue(0)
  uptimeSeconds: float64;
}

namespace Bookings {
  /**
   * サーバー KPI を返す。パフォーマンステストの間にポーリングする。
   * 内部情報なので、auth API が発行したトークンがいる（第11章）。
   * auth API に問い合わせられなければ 503 を返す
   */
  @useAuth(TokenAuth)
  @get
  @route("/actuator/metrics")
  @operationId("readServerMetrics")
  op readServerMetrics():
    | ServerMetrics
    | BadRequestResponse
    | ForbiddenResponse
    | ServiceUnavailableResponse;
}
```

`hono-takibi.config.ts` の `input` をこの TypeSpec に向けて `pnpm generate` を実行します。
`src/routes/index.ts` に次のスキーマとルートが生成されます（抜粋）。
設定は `exportSchemas: true`、`exportSecuritySchemes: true`、`readonly: true` です。
ルート（`xxxRoute`）、スキーマ（`XxxSchema`）、`ApiKeyAuthSecurityScheme` が export され、型は export されません。
`readonly: true` なので、Zod スキーマには `.readonly()` が付き、`ApiKeyAuthSecurityScheme` とルートの定義は `as const` になります。

<!-- prettier-ignore -->
```ts
export const ServerMetricsSchema = z
  .object({
    residentMemoryBytes: z.int().min(0).openapi({ description: 'プロセスの常駐メモリ（バイト）' }),
    heapUsedBytes: z.int().min(0).openapi({ description: 'V8 のヒープの使用量（バイト）' }),
    cpuUserMicroseconds: z
      .int()
      .min(0)
      .openapi({ description: '起動からのユーザー CPU 時間（マイクロ秒）' }),
    cpuSystemMicroseconds: z
      .int()
      .min(0)
      .openapi({ description: '起動からのシステム CPU 時間（マイクロ秒）' }),
    eventLoopDelayP99Milliseconds: z
      .float64()
      .min(0)
      .openapi({
        description: '前回の取得からのイベントループの遅延の 99 パーセンタイル（ミリ秒）',
      }),
    uptimeSeconds: z.float64().min(0).openapi({ description: '起動してからの秒数' }),
  })
  .readonly()
  .openapi({
    required: [
      'residentMemoryBytes',
      'heapUsedBytes',
      'cpuUserMicroseconds',
      'cpuSystemMicroseconds',
      'eventLoopDelayP99Milliseconds',
      'uptimeSeconds',
    ],
    description: 'パフォーマンステストの間に集めるサーバー KPI',
    example: {
      residentMemoryBytes: 52428800,
      heapUsedBytes: 20971520,
      cpuUserMicroseconds: 1250000,
      cpuSystemMicroseconds: 310000,
      eventLoopDelayP99Milliseconds: 12.5,
      uptimeSeconds: 3600,
    },
  })
  .openapi('ServerMetrics')
```

<!-- prettier-ignore -->
```ts
export const ApiKeyAuthSecurityScheme = { type: 'apiKey', in: 'cookie', name: 'token' } as const
```

<!-- prettier-ignore -->
```ts
export const getBookingActuatorMetricsRoute = createRoute({
  method: 'get',
  path: '/booking/actuator/metrics',
  tags: ['Booking'],
  description:
    'サーバー KPI を返す。パフォーマンステストの間にポーリングする。\n内部情報なので、auth API が発行したトークンがいる（第11章）。\nauth API に問い合わせられなければ 503 を返す',
  operationId: 'readServerMetrics',
  responses: {
    200: {
      description: 'The request has succeeded.',
      content: { 'application/json': { schema: ServerMetricsSchema } },
    },
    400: {
      description: '400 Bad Request：リクエストの形式や値が不正',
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

hono-takibi.config.ts は template モード（`template: { routeHandler: true }`）なので、ルートと一緒にハンドラの雛形も生成されます。
`src/index.ts` には、このルートとハンドラを登録する `.openapi(...)` の行が足されます。
`src/handlers/booking.ts` の末尾には次の雛形が足されます。
すでに中身を書いたハンドラはそのまま残ります。

<!-- prettier-ignore -->
```ts
export const getBookingActuatorMetricsRouteHandler: RouteHandler<
  typeof getBookingActuatorMetricsRoute
> = async (c) => {}
```

ここからは、ほかの API と同じく「データと関数」で中身を書きます。

| 場所                      | 書くもの                                                                          |
| ------------------------- | --------------------------------------------------------------------------------- |
| `src/domain/metrics.ts`   | プロセスから読み取った値を KPI の形と単位にする純粋関数（`makeServerMetrics`）    |
| `src/services/process.ts` | プロセスの状態を読み取る副作用（メモリ、CPU、イベントループの遅延）               |
| `src/usecases/metrics.ts` | トークンを確かめる → 読み取る → KPI にする、の順番（`readServerMetrics`）         |
| `src/handlers/booking.ts` | 雛形に中身を書き、ユースケースの結果を 200・403・503 の応答に変える               |
| 各層の `index.ts`         | `export * from './metrics.ts'` のように、足したファイルを barrel から export する |

domain の `src/domain/metrics.ts` は次のとおりです。
入力の `MakeServerMetricsInput` は、ほかの domain と同じく、関数ごとの zod のスキーマとしてインラインで書きます。
`.readonly().meta({ description, example })` も付けます。
単位の変換（ナノ秒からミリ秒）は判断なので、ここに置きます。
プロセスの値は読むたびに変わるので、domain では読まず、入力として受け取ります。

```ts
import * as z from "zod";

export const MakeServerMetricsInput = z
  .object({
    residentMemoryBytes: z
      .int()
      .min(0)
      .meta({ description: "プロセスの常駐メモリ（バイト）", example: 52428800 }),
    heapUsedBytes: z
      .int()
      .min(0)
      .meta({ description: "V8 のヒープの使用量（バイト）", example: 20971520 }),
    cpuUserMicroseconds: z
      .int()
      .min(0)
      .meta({ description: "起動からのユーザー CPU 時間（マイクロ秒）", example: 1250000 }),
    cpuSystemMicroseconds: z
      .int()
      .min(0)
      .meta({ description: "起動からのシステム CPU 時間（マイクロ秒）", example: 310000 }),
    eventLoopDelayP99Nanoseconds: z.number().min(0).meta({
      description: "前回の取得からのイベントループの遅延の 99 パーセンタイル（ナノ秒）",
      example: 12500000,
    }),
    uptimeSeconds: z.number().min(0).meta({ description: "起動してからの秒数", example: 3600 }),
  })
  .readonly()
  .meta({
    description: "プロセスから読み取った値をサーバー KPI にする入力",
    example: {
      residentMemoryBytes: 52428800,
      heapUsedBytes: 20971520,
      cpuUserMicroseconds: 1250000,
      cpuSystemMicroseconds: 310000,
      eventLoopDelayP99Nanoseconds: 12500000,
      uptimeSeconds: 3600,
    },
  });

/**
 * プロセスから読み取った値を、TypeSpec の ServerMetrics の形と単位にする（第10章）。
 *
 * @param input.residentMemoryBytes - プロセスの常駐メモリ（バイト）
 * @param input.heapUsedBytes - V8 のヒープの使用量（バイト）
 * @param input.cpuUserMicroseconds - 起動からのユーザー CPU 時間（マイクロ秒）
 * @param input.cpuSystemMicroseconds - 起動からのシステム CPU 時間（マイクロ秒）
 * @param input.eventLoopDelayP99Nanoseconds - イベントループの遅延の 99 パーセンタイル（ナノ秒）
 * @param input.uptimeSeconds - 起動してからの秒数
 * @returns サーバー KPI。イベントループの遅延はミリ秒にする
 * @example
 * makeServerMetrics({ ..., eventLoopDelayP99Nanoseconds: 12500000, uptimeSeconds: 3600 })
 * // { ..., eventLoopDelayP99Milliseconds: 12.5, uptimeSeconds: 3600 }
 */
export function makeServerMetrics(input: z.infer<typeof MakeServerMetricsInput>) {
  return {
    residentMemoryBytes: input.residentMemoryBytes,
    heapUsedBytes: input.heapUsedBytes,
    cpuUserMicroseconds: input.cpuUserMicroseconds,
    cpuSystemMicroseconds: input.cpuSystemMicroseconds,
    eventLoopDelayP99Milliseconds: input.eventLoopDelayP99Nanoseconds / 1_000_000,
    uptimeSeconds: input.uptimeSeconds,
  } as const;
}
```

プロセスの状態は読むたびに変わるので、読み取りは services に置きます。
`src/services/process.ts` は次のとおりです。
イベントループの遅延の計測（`monitorEventLoopDelay`）は状態を持つので、モジュールに1つだけ作り、読み取るたびに `reset()` で次の区間に向けてリセットします。
`src/**` では lint（`no-restricted-globals`）がグローバルの `process` を禁じています。
そこで、`node:process` から `memoryUsage` などを import します。

````ts
import { monitorEventLoopDelay } from "node:perf_hooks";
import { cpuUsage, memoryUsage, uptime } from "node:process";
import * as z from "zod";

const loopDelay = monitorEventLoopDelay({ resolution: 20 });

loopDelay.enable();

export const ReadProcessSampleInput = z
  .object({})
  .readonly()
  .meta({ description: "プロセスの今の状態を読み取る入力（項目はない）", example: {} });

/**
 * プロセスの今の状態（メモリ、CPU、イベントループの遅延）を読み取る（第10章）。
 * イベントループの遅延は、前回読み取ってからの区間で測る。
 *
 * ```mermaid
 * flowchart LR
 *   A[memoryUsage / cpuUsage / uptime] --> C[読み取った値]
 *   B[イベントループの遅延の計測] --> C
 *   C --> D[計測をリセットする]
 * ```
 *
 * @param input.（なし） - 項目はない。{} を渡す
 * @returns 読み取った値。単位は Node.js の API が返すまま
 */
export function readProcessSample(input: z.infer<typeof ReadProcessSampleInput>) {
  void input;
  const memory = memoryUsage();
  const cpu = cpuUsage();
  const sample = {
    residentMemoryBytes: memory.rss,
    heapUsedBytes: memory.heapUsed,
    cpuUserMicroseconds: cpu.user,
    cpuSystemMicroseconds: cpu.system,
    eventLoopDelayP99Nanoseconds: loopDelay.percentile(99),
    uptimeSeconds: uptime(),
  } as const;
  loopDelay.reset();
  return sample;
}
````

ユースケースは、予約の削除（`deleteBooking`）と同じ形で書きます。
`src/usecases/metrics.ts` は次のとおりです。
Cookie の値（ただの文字列）は、まず `z.string().brand<'AuthToken'>()` で確かめます。
そのあと `requestTokenValidation`（`src/services/clients.ts`）で auth API に問い合わせます。
応答のステータスコードの判断は domain の `isTokenAccepted` に任せ、通ったときだけ KPI を読み取ります。
失敗は neverthrow の `ResultAsync` で表します。
トークンが無効なら `TokenRejected`、auth API に問い合わせられなければ `AuthUnavailable` です。

````ts
import { errAsync, okAsync } from "neverthrow";
import * as z from "zod";

import * as MetricsDomain from "#/domain";
import { tokenRejected } from "#/errors";
import * as MetricsService from "#/services";

export const ReadServerMetricsInput = z
  .object({
    token: z.string().exactOptional().meta({
      description: "Cookie で送られたトークン。まだ確かめていない文字列",
      example: "abc123",
    }),
  })
  .readonly()
  .meta({ description: "サーバー KPI を読む入力", example: { token: "abc123" } });

/**
 * auth API でトークンを確かめてから、プロセスの状態をサーバー KPI にして返す（第10章）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant U as UseCase
 *   participant S as MetricsService
 *   participant D as MetricsDomain
 *   Note over U: Cookie の値が AuthToken として読めなければ TokenRejected
 *   U->>S: requestTokenValidation（auth API に問い合わせる）
 *   alt auth API につながらない
 *     S-->>U: AuthUnavailable
 *   else 応答した
 *     S-->>U: ステータスコード
 *     U->>D: isTokenAccepted
 *     Note over U: 有効でなければ TokenRejected
 *     U->>S: readProcessSample
 *     S-->>U: 読み取った値
 *     U->>D: makeServerMetrics
 *     D-->>U: サーバー KPI
 *   end
 * ```
 *
 * @param input.token - Cookie で送られたトークン
 * @returns サーバー KPI。TokenRejected / AuthUnavailable で失敗する
 */
export function readServerMetrics(input: z.infer<typeof ReadServerMetricsInput>) {
  const token = z.string().brand<"AuthToken">().safeParse(input.token);
  if (!token.success) return errAsync(tokenRejected());
  return MetricsService.requestTokenValidation({ token: token.data }).andThen((status) => {
    if (!MetricsDomain.isTokenAccepted({ status })) return errAsync(tokenRejected());
    return okAsync(MetricsDomain.makeServerMetrics(MetricsService.readProcessSample({})));
  });
}
````

ハンドラは、雛形に中身を書きます（`src/handlers/booking.ts` に足した部分）。
生成されたルートの `security` は OpenAPI ドキュメントに載るだけなので、Cookie の `token` はハンドラで受け取り、ユースケースに渡します。
成功の値は `ServerMetricsSchema.parse(...)` で検証してから 200 で返します。
失敗は `switch (error.type)` で見分け、restful-booker-platform と同じ `{ errors: [...] }` の形で 403 か 503 を返します。
`default` は書かないので、扱い忘れた失敗があれば `noImplicitReturns` で型エラーになります。
`import` には `ServerMetricsSchema` を足します。

````ts
/**
 * `GET /booking/actuator/metrics` ハンドラ。トークンを確かめてからサーバー KPI を返す（第10章）。
 *
 * ```mermaid
 * sequenceDiagram
 *   participant C as Client
 *   participant H as Handler
 *   participant U as UseCase
 *   C->>H: GET /booking/actuator/metrics（Cookie: token）
 *   H->>U: readServerMetrics
 *   alt トークンが有効
 *     U-->>H: サーバー KPI
 *     H-->>C: 200 ServerMetrics
 *   else トークンがない・無効
 *     U-->>H: TokenRejected
 *     H-->>C: 403 ErrorBody
 *   else auth API につながらない
 *     U-->>H: AuthUnavailable
 *     H-->>C: 503 ErrorBody
 *   end
 * ```
 */
export const getBookingActuatorMetricsRouteHandler: RouteHandler<
  typeof getBookingActuatorMetricsRoute
> = async (c) => {
  const token = getCookie(c, "token");
  return BookingUseCase.readServerMetrics(token === undefined ? {} : { token }).match(
    (metrics) => c.json(ServerMetricsSchema.parse(metrics), 200),
    (error) => {
      switch (error.type) {
        case "TokenRejected":
          return c.json({ errors: ["token is missing or invalid"] }, 403);
        case "AuthUnavailable":
          return c.json({ errors: ["auth API is unavailable"] }, 503);
      }
    },
  );
};
````

トークンなし、ログインして得たトークンつき、auth API が止まっているときの順に呼ぶと、次のように返りました。
サーバーは起動せず、`app.request()` で確かめています。
auth API の `http://localhost:3004` への問い合わせは、MSW で同じプロセスのアプリ（`app.fetch`）につなぎました。
止まっている場合は、`test/unit/api.test.ts` と同じく MSW に `HttpResponse.error()` を返させています。

```text
403 application/json {"errors":["token is missing or invalid"]}
200 application/json {"residentMemoryBytes":129404928,"heapUsedBytes":23894040,"cpuUserMicroseconds":235060,"cpuSystemMicroseconds":34823,"eventLoopDelayP99Milliseconds":0.000511,"uptimeSeconds":0.217252916}
503 application/json {"errors":["auth API is unavailable"]}
```

domain の関数は、`MakeServerMetricsInput` の `example` を `parse` した値を渡すだけで確かめられます（`src/domain/metrics.test.ts`）。

```ts
import { describe, expect, test } from "vitest";

import { MakeServerMetricsInput, makeServerMetrics } from "./metrics.ts";

describe("makeServerMetrics", () => {
  test("イベントループの遅延をナノ秒からミリ秒にし、ほかの値はそのまま返す", () => {
    const input = MakeServerMetricsInput.parse(MakeServerMetricsInput.meta()?.example);
    expect(makeServerMetrics(input)).toEqual({
      residentMemoryBytes: 52428800,
      heapUsedBytes: 20971520,
      cpuUserMicroseconds: 1250000,
      cpuSystemMicroseconds: 310000,
      eventLoopDelayP99Milliseconds: 12.5,
      uptimeSeconds: 3600,
    });
  });
});
```

テスト中は、次のスクリプト（`scripts/poll-kpi.ts`）で KPI を5秒ごとに CSV へ記録します。
k6 の結果と時刻で突き合わせれば、応答が遅くなった時点のサーバーの状態がわかります。
KPI のルートはトークンがいる（TypeSpec の `@useAuth(TokenAuth)`）ので、最初にログインします。
レスポンスは型アサーションで済ませず、API と同じ生成済みのスキーマ（`TokenSchema`、`ServerMetricsSchema`）で検証します。
取得できなかったこと自体が可用性の手がかりになるので、失敗しても `error` の行を記録して続けます。
`src/` の外のスクリプトなので、`process` や `try` / `catch` を使っています。

```ts
import { appendFile, writeFile } from "node:fs/promises";

import { ServerMetricsSchema, TokenSchema } from "#/routes";

const [baseUrl = "http://localhost:3000", out = "kpi.csv"] = process.argv.slice(2);

const login = await fetch(`${baseUrl}/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username: "admin", password: process.env.ADMIN_PASSWORD ?? "password" }),
});
const { token } = TokenSchema.parse(await login.json());

await writeFile(out, "time,rssMB,heapUsedMB,cpuUserMs,cpuSystemMs,eventLoopDelayP99Ms\n");

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

const record = async () => {
  const time = new Date().toISOString();
  try {
    const response = await fetch(`${baseUrl}/booking/actuator/metrics`, {
      headers: { Cookie: `token=${token}` },
    });
    const kpi = ServerMetricsSchema.parse(await response.json());
    const line = [
      time,
      megabytes(kpi.residentMemoryBytes),
      megabytes(kpi.heapUsedBytes),
      (kpi.cpuUserMicroseconds / 1000).toFixed(0),
      (kpi.cpuSystemMicroseconds / 1000).toFixed(0),
      kpi.eventLoopDelayP99Milliseconds.toFixed(1),
    ].join(",");
    await appendFile(out, `${line}\n`);
  } catch (error) {
    await appendFile(out, `${time},error,,,,\n`);
    console.warn(error);
  }
};

const timer = setInterval(() => void record(), 5000);

process.on("SIGINT", () => {
  clearInterval(timer);
  process.exit(0);
});
```

```sh
ADMIN_PASSWORD=password node scripts/poll-kpi.ts http://localhost:3000 kpi.csv
```

10.3.1 のデータを入れたあとに12秒ほど動かすと、`kpi.csv` は次のようになりました。

```text
time,rssMB,heapUsedMB,cpuUserMs,cpuSystemMs,eventLoopDelayP99Ms
2026-11-12T14:26:48.528Z,193.1,50.9,654,71,26.1
2026-11-12T14:26:53.532Z,154.1,33.9,734,80,26.0
```

#### ポイント：しきい値と KPI

- 本の「品質特性と計測値の両方で同じ単語（可用性）が使われている」というヒントは、`http_req_failed` のしきい値として形になる。
- しきい値はスクリプトに書かれるので、性能目標がレビューやバージョン管理の対象になる。
- KPI の形は TypeSpec の `ServerMetrics` で設計した。ハンドラは `ServerMetricsSchema.parse(...)` を通してから返す。`makeServerMetrics` が項目を書き忘れたり負の値を返したりすると、その場で失敗する。
- ポーリングのスクリプトも同じスキーマで応答を検証するので、項目名を変えれば型チェックが失敗する。
- 単位の変換は domain の純粋関数に、プロセスの読み取りは services に分けた。domain はプロセスの値を読まないので、例の値を渡すだけでテストできる。
- トークンの確認は、予約の削除と同じ `requestTokenValidation` と `isTokenAccepted` を使い回している。auth API が止まっていれば `AuthUnavailable` になり、TypeSpec に宣言した 503 で返る。
- バイト数やマイクロ秒は `int32` に収まらないことがあるので、TypeSpec では桁の制限がない `integer` にしている。`int64` や `safeint` にすると、hono-takibi は `z.int64()`（`bigint`）を生成する。`bigint` は `JSON.stringify` できないので、レスポンスの項目には向かない。
- `cpuUsage()` の値はプロセス起動時からの累積なので、分析では前回との差分を取って使う。
- Docker で動かしている場合は、本と同じく `docker stats` でコンテナ単位の CPU やメモリも取れる。アプリの KPI とあわせて記録するとよい。
- KPI のエンドポイントを公開したままにすると、内部情報の漏洩につながる。ここでは TypeSpec の `@useAuth(TokenAuth)` で認証が要ることを設計に書いた（第11章）。生成されたルートには `security` が付くので、OpenAPI ドキュメントにも認証の要件が載る。
- KPI のルートのエラーも、ほかのルートと同じ `ErrorBody`（`{ errors: [...] }`）で返す。異常系の応答は `parse` しないが、生成されたルートの 403 と 503 の本文は `ErrorBody` のスキーマなので、別の形を返すと型エラーになる。

### 10.1.4 ユーザーフローの作成

#### 本の例：ユーザーフロードキュメント

本では、管理者が予約情報を作る作業を次のようなユーザーフロードキュメントにまとめています（抜粋）。

| ステップ | 行動                             | システム時間（ミリ秒） | ユーザーの作業時間（ミリ秒） |
| -------- | -------------------------------- | ---------------------- | ---------------------------- |
| 2        | 管理者がサイトにログイン         |                        | 5000（逸脱2500）             |
| 3        | システムが管理者をログインさせる | 2000                   |                              |
| 8        | 管理者が予約情報の作成を完了     |                        | 10000（逸脱5000）            |
| 9        | システムが予約を確認             | 2000                   |                              |

#### TypeScript 版：ユーザーフローをオブジェクトで書く

ユーザーフローを TypeScript のオブジェクトとしてスクリプトの隣（`perf/user-flow.ts`）に置くと、ドキュメントとスクリプトのずれに気づきやすくなります。
`userFlow` はユーザーフロードキュメント「管理者（オーナー）による予約情報の作成」を写したものです。
`think` 関数は「5000（逸脱2500）」を「2.5秒から7.5秒のランダムな待ち時間」に変換します。

```ts
import { sleep } from "k6";

export const userFlow = {
  name: "Admin makes a booking",
  description: "管理者がレポートビューを開き、予約情報を作る",
  virtualUsers: 2,
  rampUp: "1分ごとに管理者1人",
  steps: [
    { action: "管理者がサイトにログイン", thinkMs: [5000, 2500] },
    { action: "システムが管理者をログインさせる", request: "POST /auth/login", systemMs: 2000 },
    { action: "管理者がレポートをクリック", thinkMs: [2000, 1000] },
    { action: "システムがレポートを表示", request: "GET /booking/report", systemMs: 2000 },
    { action: "管理者が予約フォームをロード", thinkMs: [2000, 1000] },
    { action: "システムが部屋の予約状況を返信", request: "GET /booking/summary", systemMs: 2000 },
    { action: "管理者が予約情報の作成を完了", thinkMs: [10000, 5000] },
    {
      action: "システムが予約を確認",
      request: "POST /booking/",
      systemMs: 2000,
      data: "<Bookings>",
    },
  ],
} as const;

export const think = (expectedMs: number, deviationMs: number) =>
  sleep((expectedMs - deviationMs + Math.random() * deviationMs * 2) / 1000);
```

#### ポイント：ユーザーフロー

- ステップの粒度は本と同じく「何をするか」にとどめ、URL やボディはスクリプト側に書く。
- TypeScript 版には room API と report API がない。「部屋の詳細」は `GET /booking/summary` で、「レポート」は `GET /booking/report` で代用している。
- 本番コードがまだ開発中でも、ユーザーフローのオブジェクトだけ先に書いておける。API ができたステップから順にリクエストを足していけばよい。

## 10.2 パフォーマンステストの実装

### 10.2.1 パフォーマンステストツールのセットアップ

#### 本の例：JMeter のインストールと分散セットアップ

本では JMeter のバイナリをダウンロードして `jmeter.sh` で起動します。
負荷を生み出す側のリソース不足に備えて、複数の jmeter-server に負荷を分担させる分散セットアップも紹介しています。

#### TypeScript 版：k6 の導入と分散実行

k6 は単一のバイナリなので、パッケージマネージャーで導入します（このリポジトリの依存関係には追加していません）。
エディタの補完と型チェックには、任意で `@types/k6` を入れます。

```sh
brew install k6
winget install k6 --source winget
pnpm add -D @types/k6
```

1行目が macOS、2行目が Windows での導入です。

k6 のスクリプトでは `open()` や `__ENV` といった k6 独自のグローバルを使います。
アプリと同じ `tsconfig.json` で型チェックすると衝突するので、`perf/tsconfig.json` を分けて `"types": ["k6"]` を指定します。

```json
{
  "extends": "../tsconfig.json",
  "compilerOptions": { "types": ["k6"] },
  "include": ["."]
}
```

分散セットアップは、k6 では次の2つの方法で実現できます。
まず `k6 archive` で、スクリプトと CSV などのデータを1つのアーカイブにまとめます。
次に、3台の負荷生成マシンで、それぞれ全体の 1/3 ずつを担当させます。

```sh
k6 archive -e PROFILE=load perf/admin-makes-a-booking.ts -O admin.tar

k6 run --execution-segment "0:1/3"   --execution-segment-sequence "0,1/3,2/3,1" admin.tar
k6 run --execution-segment "1/3:2/3" --execution-segment-sequence "0,1/3,2/3,1" admin.tar
k6 run --execution-segment "2/3:1"   --execution-segment-sequence "0,1/3,2/3,1" admin.tar
```

#### ポイント：セットアップ

- 本の「jmeter-server の数で仮想ユーザー数を割る」作業は、実行セグメントが自動で行う。
- 本の「すべての jmeter-server に CSV をコピーする」作業は、`k6 archive` が `open()` したファイルを含めることで不要になる。
- Kubernetes 上では k6-operator、マネージドサービスでは Grafana Cloud k6 を使えば、結果の集約まで任せられる。
- 負荷を生み出す側の CPU やネットワークが限界に達すると、テスト対象の問題と区別できなくなる。この注意は JMeter と変わらない。

### 10.2.2 パフォーマンステストスクリプトの作成

#### 本の例：JMeter のテスト計画

本では、JMeter のテスト計画を次の構造で組み立てます。

```text
Example performance test script（変数 server, port）
├── Admin makes a booking（スレッドグループ）
│   ├── HTTP ヘッダーマネージャー
│   ├── Log into admin（シンプルコントローラ）
│   │   ├── POST /auth/validate ＋定数タイマー ${__Random(2500,7500)}
│   │   ├── POST /auth/login
│   │   ├── GET /message/count
│   │   └── GET /room/ ＋定数タイマー ${__Random(1000,3000)}
│   └── Admin makes booking（シンプルコントローラ）
│       ├── CSV Data Set Config（bookings.csv）
│       ├── GET /report/
│       ├── GET /room/ ＋定数タイマー ${__Random(2500,7500)}
│       └── POST /booking/ ＋定数タイマー ${__Random(5000,5000)}
├── 結果表示ツリー
└── サマリーレポート
```

`POST /booking/` の Body Data は、CSV の列を JMeter 変数で埋め込んだものです。

```text
{
    "depositpaid": ${depositpaid},
    "firstname": "${firstname}",
    "lastname": "${lastname}",
    "roomid": 2,
    "bookingdates": { "checkin": "${checkin}", "checkout": "${checkout}" }
}
```

#### TypeScript 版：k6 のスクリプト

JMeter の各要素を k6 の API に置き換えたスクリプト（`perf/admin-makes-a-booking.ts`）です。
`bookings.csv` は本と同じ列順（名、姓、メール、電話、デポジット、チェックイン、チェックアウト）で、10.3.1 のスクリプトで作ります。
型だけの import（`import type`）は実行時に消えるので、k6 のスクリプトでも API と同じ生成済みのスキーマから型を導けます。

```ts
import { check, group } from "k6";
import { SharedArray } from "k6/data";
import exec from "k6/execution";
import http, { type RefinedResponse, type ResponseType } from "k6/http";
import { Trend } from "k6/metrics";
import type { Options } from "k6/options";
import { textSummary } from "https://jslib.k6.io/k6-summary/0.1.0/index.js";
import type * as z from "zod";

import type { BookingSchema } from "#/routes";
import { isProfile, profiles } from "./profiles.ts";
import { think } from "./user-flow.ts";

type Booking = z.infer<typeof BookingSchema>;

type BookingRow = Pick<
  Booking,
  "firstname" | "lastname" | "email" | "phone" | "depositpaid" | "bookingdates"
>;

type BookingBody = Omit<Booking, "roomid"> & { readonly roomid: number };

const BASE_URL = __ENV.BASE_URL ?? "http://localhost:3000";

const headers = {
  Accept: "application/json",
  "Accept-Language": "en-GB,en;q=0.5",
  "Content-Type": "application/json",
};

const bookings = new SharedArray<BookingRow>("bookings", () =>
  open("./bookings.csv")
    .trim()
    .split("\n")
    .map((line) => {
      const [
        firstname = "",
        lastname = "",
        email = "",
        phone = "",
        depositpaid,
        checkin = "",
        checkout = "",
      ] = line.split(",");
      return {
        firstname,
        lastname,
        email,
        phone,
        depositpaid: depositpaid === "true",
        bookingdates: { checkin, checkout },
      };
    }),
);

const serverTotal = new Trend("server_timing_total", true);

const recordServerTiming = (res: RefinedResponse<ResponseType>) => {
  const match = /total;dur=([\d.]+)/.exec(res.headers["Server-Timing"] ?? "");
  if (match) serverTotal.add(Number(match[1]));
};

const profile = isProfile(__ENV.PROFILE) ? __ENV.PROFILE : "load";

export const options: Options = {
  scenarios: { admin_makes_a_booking: profiles[profile] },
  thresholds: {
    http_req_failed: ["rate<0.05"],
    checks: ["rate>0.95"],
    "http_req_duration{name:POST /booking/}": ["p(90)<2000"],
  },
};

export default function () {
  group("Log into admin", () => {
    think(5000, 2500);
    const validate = http.post(`${BASE_URL}/auth/validate`, "{}", {
      headers,
      tags: { name: "POST /auth/validate" },
      responseCallback: http.expectedStatuses(400),
    });
    check(validate, { "validate: 未ログインなら 400": (r) => r.status === 400 });

    const login = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify({ username: "admin", password: __ENV.ADMIN_PASSWORD ?? "password" }),
      { headers, tags: { name: "POST /auth/login" } },
    );
    check(login, { "login: 200": (r) => r.status === 200 });
  });

  group("Admin makes booking", () => {
    think(2000, 1000);
    const report = http.get(`${BASE_URL}/booking/report`, {
      headers,
      tags: { name: "GET /booking/report" },
    });
    check(report, { "report: 200": (r) => r.status === 200 });
    recordServerTiming(report);

    think(5000, 2500);
    const summary = http.get(`${BASE_URL}/booking/summary?roomid=2`, {
      headers,
      tags: { name: "GET /booking/summary" },
    });
    check(summary, { "summary: 200": (r) => r.status === 200 });

    think(5000, 0);
    const row = bookings[exec.scenario.iterationInTest % bookings.length];
    if (row === undefined) return;
    const body: BookingBody = { roomid: 2, ...row };
    const booking = http.post(`${BASE_URL}/booking/`, JSON.stringify(body), {
      headers,
      tags: { name: "POST /booking/" },
    });
    check(booking, { "booking: 201": (r) => r.status === 201 });
    recordServerTiming(booking);
  });
}

export function handleSummary(data: object) {
  return {
    stdout: textSummary(data, { indent: " ", enableColors: true }),
    "summary.json": JSON.stringify(data, null, 2),
  };
}
```

`profiles` と `isProfile` は 10.1.1 の `perf/profiles.ts` に、`think` は 10.1.4 の `perf/user-flow.ts` にあります。
jslib の URL から import する `textSummary` には型がないので、`perf/jslib.d.ts` に宣言を置きます。

```ts
declare module "https://jslib.k6.io/k6-summary/0.1.0/index.js" {
  export function textSummary(data: object, options?: object): string;
}
```

スクリプトの流れは次のとおりです。

- `Log into admin` では、まだログインしていないので、トークンなしの `POST /auth/validate` は 400 になるのが正しい。`responseCallback` でそれを伝え、`check` でも確かめる。
- 本の `GET /message/count` と `GET /room/` は、TypeScript 版の API にないので省いている。
- `Admin makes booking` では、反復ごとに CSV の次の行を使い、同じ予約を送らないようにする。
- `serverTotal` は、10.3.2 で使うサーバー側の処理時間（Server-Timing の `total`）を記録するカスタム指標である。

JMeter の要素と k6 の対応は次のとおりです。

| JMeter                          | k6                                                 |
| ------------------------------- | -------------------------------------------------- |
| テスト計画のユーザー定義変数    | `__ENV`（`k6 run -e BASE_URL=...`）                |
| スレッドグループ                | `options.scenarios` と `export default function`   |
| HTTP ヘッダーマネージャー       | 共通の `headers` オブジェクト                      |
| Cookie マネージャー             | 仮想ユーザーごとの Cookie jar（自動）              |
| シンプルコントローラ            | `group()`                                          |
| HTTP リクエストサンプラー       | `http.get()` / `http.post()`                       |
| 定数タイマー `${__Random(a,b)}` | `sleep()`（ここでは `think()`）                    |
| CSV Data Set Config             | `open()` と `SharedArray`                          |
| アサーション                    | `check()`                                          |
| サマリーレポート                | 終了時のサマリー、`handleSummary`、`--out csv=...` |
| 結果表示ツリー                  | `k6 run --http-debug=full`（デバッグ時だけ使う）   |

#### TypeScript 版：最終リハーサル

本では、正式な実行の前に仮想ユーザーを1人に抑えた最終リハーサルを行います。
k6 では、コマンドラインの指定でスクリプトの `scenarios` を上書きできます。

```sh
k6 run --vus 1 --iterations 1 --http-debug=full perf/admin-makes-a-booking.ts
```

#### ポイント：スクリプト

- `tags: { name: ... }` は、サマリーレポートで同名のサンプラーをまとめる JMeter の挙動にあたる。URL にクエリや ID が入っても1つの名前で集計できる。
- `responseCallback` で「400 が正しい」リクエストを指定しておくと、`http_req_failed`（可用性）の計算から外れる。
- `exec.scenario.iterationInTest` はシナリオ全体で一意な反復番号なので、仮想ユーザーが複数いても同じ行を同時に使わない。
- 予約の型は `z.infer<typeof BookingSchema>` で、生成されたスキーマから導いている。予約の形が変わると、k6 のスクリプトの型チェックが失敗する。
- `roomid` は `RoomId` のブランド型で、ブランド型の値は zod の `.brand<'RoomId'>().parse(...)` でしか作れない。k6 のスクリプトは実行時に zod を読み込めないので、型アサーション（`as`）でごまかす代わりに、`BookingBody` で `roomid` だけを `number` に緩めている。ほかの項目は `Booking` のままなので、必須項目が欠ければ型エラーになる。
- k6 の Cookie jar は仮想ユーザーごとに独立している。ログインで受け取った `token` の Cookie は、同じ仮想ユーザーの以降のリクエストに自動で付く。
- `--http-debug=full` は結果表示ツリーと同じくリソースを多く使うので、本番の負荷をかけるときには付けない。

## 10.3 パフォーマンステストの実施

### 10.3.1 パフォーマンステストの準備と実行

#### 本の例：環境の準備と CLI モードでの実行

本では、データベースへのデータのロードやキャッシュのウォームアップなどで環境を本番に近づけ、関係者に通知してから CLI モードで実行します。

```bash
jmeter -n -t ./example-performance-test.jmx -l ./perfstats.csv
```

#### TypeScript 版：データの準備

Mockaroo と Excel で作っていた CSV と、事前にロードしておくデータを1つのスクリプト（`scripts/prepare-perf-data.ts`）で用意します。
重複しない予約データを作って `bookings.csv` に書き出し、あわせて、テスト対象のデータが空にならないよう平均的な量の予約を登録しておきます。
1行ごとに日付をずらしてダブルブッキングを避け、既存データは CSV と重ならないうしろの日付で登録します。
予約は生成済みの `BookingSchema` で検証して作るので、予約の形が変わればデータ作成の時点で失敗します。
部屋の ID のブランド型も、`BookingSchema.parse(...)` を通すことで付きます。

```ts
import { writeFile } from "node:fs/promises";

import { BookingSchema } from "#/routes";

const [baseUrl = "http://localhost:3000", rows = "1000", seed = "200"] = process.argv.slice(2);

const firstnames = ["Silvie", "Ambros", "Hiroko", "Mateo", "Aisha", "Lukas"] as const;
const lastnames = ["Alyonov", "Eary", "Tanaka", "Garcia", "Okafor", "Novak"] as const;

const day = (offset: number) => new Date(Date.UTC(2030, 0, 1 + offset)).toISOString().slice(0, 10);

const makeBooking = (i: number) => {
  const firstname = firstnames[i % firstnames.length] ?? "Silvie";
  const lastname = lastnames[Math.floor(i / firstnames.length) % lastnames.length] ?? "Alyonov";
  return BookingSchema.parse({
    roomid: 1,
    firstname,
    lastname,
    email: `${firstname.toLowerCase()}${i}@example.com`,
    phone: String(10_000_000_000 + i),
    depositpaid: i % 2 === 0,
    bookingdates: { checkin: day(i * 2), checkout: day(i * 2 + 1) },
  });
};

const csv = Array.from({ length: Number(rows) }, (_, i) => {
  const booking = makeBooking(i);
  return [
    booking.firstname,
    booking.lastname,
    booking.email,
    booking.phone,
    booking.depositpaid,
    booking.bookingdates.checkin,
    booking.bookingdates.checkout,
  ].join(",");
}).join("\n");
await writeFile("bookings.csv", `${csv}\n`);

for (let i = 0; i < Number(seed); i++) {
  const response = await fetch(`${baseUrl}/booking/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(makeBooking(Number(rows) + i)),
  });
  if (response.status !== 201) throw new Error(`seed failed: ${response.status}`);
}
console.info(`bookings.csv: ${rows} rows, seeded: ${seed} bookings`);
```

```text
$ node scripts/prepare-perf-data.ts http://localhost:3000 1000 200
bookings.csv: 1000 rows, seeded: 200 bookings
$ head -3 bookings.csv
Silvie,Alyonov,silvie0@example.com,10000000000,true,2030-01-01,2030-01-02
Ambros,Alyonov,ambros1@example.com,10000000001,false,2030-01-03,2030-01-04
Hiroko,Alyonov,hiroko2@example.com,10000000002,true,2030-01-05,2030-01-06
```

#### TypeScript 版：実行

本の「最終的なセットアップと実行」の手順を、コマンドの並びに置き換えると次のようになります。

1. テスト対象を起動し、データを準備する（10.1.3 の KPI ルートを組み込んだもの）。
2. キャッシュのウォームアップを兼ねて、ベースラインを1回流す。
3. KPI のポーリングを始める。
4. 本番の負荷をかけ、リクエストごとの指標を CSV に書き出す。

```sh
pnpm dev &
node scripts/prepare-perf-data.ts http://localhost:3000 1000 200
k6 run -e PROFILE=baseline perf/admin-makes-a-booking.ts
node scripts/poll-kpi.ts http://localhost:3000 kpi.csv &
k6 run -e PROFILE=load -e BASE_URL=http://localhost:3000 --out csv=perfstats.csv perf/admin-makes-a-booking.ts
```

#### ポイント：準備と実行

- 本の「環境の更新（server と port の確認）」は、`-e BASE_URL=...` の1か所を確かめるだけで済む。
- データ準備とポーリングのスクリプトは Node.js で動くので、`node scripts/...` でそのまま実行できる（Node が TypeScript の型を取り除く）。`#/routes` の別名も `package.json` の `imports` で解決される。
- k6 は CLI で実行するのが前提なので、JMeter の GUI モードによる計測の歪みは起きない。
- `--out csv=perfstats.csv` は JMeter の `-l ./perfstats.csv` にあたり、リクエストごとの指標を時刻つきで書き出す。
- このリポジトリの API はインメモリで動くため、データベース KPI はない。実際の API では、DB のスロークエリログやコネクションプールの使用率も同じ時間帯で集める。
- 関係者への通知は技術では置き換えられない。実行時間を k6 の `duration` から計算して事前に伝えておく。

### 10.3.2 結果の分析

#### 本の例：結果と KPI の比較

本では、レスポンスタイム、スループット、エラーの回数などのツールの計測値を、サーバーやネットワークの KPI と比較して調べるべき箇所を見つけます。

#### TypeScript 版：Server-Timing で内訳を測る

k6 が測るレスポンスタイムには、ネットワークや負荷生成側の時間も含まれます。
サーバー内で何に時間がかかったかを知るには、Hono の `hono/timing` ミドルウェアで Server-Timing ヘッダーを返します。
ミドルウェアは、アプリの入口（`src/index.ts`）でルートより先に `app.use(...)` で登録します。
`src/index.ts` は雛形ですが、書き足した部分は `pnpm generate` で生成し直しても残ります。
`src/index.ts` に足したのは、`timing` の import と、`app.use(timing(...))` の1行です（抜粋）。

```ts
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

app.use(timing({ totalDescription: "booking API total" }));
```

内訳も知りたいときは、ハンドラの中で `wrapTime` を使います。
予約の削除のハンドラで、auth API への問い合わせを含むユースケースの時間を測る例です。
ルート（パス、`id` の検証、レスポンスの形）とユースケースは変えずに、ハンドラの中で呼び出しを囲むだけです。
`wrapTime` は `hono/timing` から import します。

```ts
export const deleteBookingIdRouteHandler: RouteHandler<typeof deleteBookingIdRoute> = async (c) => {
  const data = c.req.valid("param");
  const token = getCookie(c, "token");
  const result = await wrapTime(
    c,
    "delete",
    Promise.resolve(
      BookingUseCase.deleteBooking({ id: data.id, ...(token === undefined ? {} : { token }) }),
    ),
    "token validation by auth API and delete",
  );
  return result.match(
    () => c.body(null, 202),
    (error) => {
      switch (error.type) {
        case "TokenRejected":
          return c.json({ errors: ["token is missing or invalid"] }, 403);
        case "BookingNotFound":
          return c.json({ errors: [`booking ${error.id} not found`] }, 404);
        case "AuthUnavailable":
          return c.json({ errors: ["auth API is unavailable"] }, 503);
      }
    },
  );
};
```

予約を作ってから、トークンを付けた場合と付けない場合で削除すると、レスポンスに次のヘッダーが付きました。

```http
Server-Timing: delete;dur=3.8;desc="token validation by auth API and delete",total;dur=4.5;desc="booking API total"
Server-Timing: delete;dur=0.0;desc="token validation by auth API and delete",total;dur=0.2;desc="booking API total"
```

ここでは auth API への問い合わせを同じプロセスのアプリにつないでいるので、`delete` の時間はごく短くなります。
トークンがない2つ目では auth API を呼ばないので、`delete` はほぼ0です。
auth API を別のマシンで動かすと、ネットワーク越しの呼び出しの時間が `delete` に表れます。

k6 のスクリプトでは、このヘッダーの `total` をカスタム指標 `server_timing_total` に記録しています（10.2.2）。
終了時のサマリーで `http_req_duration` と並べると、遅さの原因がどこにあるかを切り分けられます。

| `http_req_duration` | `server_timing_total` | 読み取れること                                           |
| ------------------- | --------------------- | -------------------------------------------------------- |
| 長い                | 長い                  | API の処理自体が遅い。`delete` などの内訳と KPI を調べる |
| 長い                | 短い                  | ネットワーク、ロードバランサ、負荷生成側の問題を疑う     |
| 短い                | 短い                  | 目標を満たしている                                       |

#### ポイント：Server-Timing

- `timing()` はルートより前に登録する。Hono のミドルウェアは登録順に適用されるためである。
- `wrapTime` で auth API の呼び出しを含むユースケースを囲むと、マイクロサービス間の呼び出しがボトルネックかどうかがわかる。DFD でいう外部プロセスとの境界を測ることになる。
- `wrapTime` は `Promise` を受け取る。neverthrow の `ResultAsync` は `Promise` でなく `PromiseLike` なので、そのまま渡すと型エラーになる。`Promise.resolve(...)` で包めば、`await` の結果が `Result` になり、`match` で応答に変えられる。
- ハンドラが呼ぶユースケースは1つのままで、計測はハンドラ（HTTP の層）に置いた。ユースケースと domain には Server-Timing の知識を持ち込まない。
- `desc` に日本語などの非 ASCII 文字を入れると、ヘッダーへの設定に失敗して 500 になる。説明は英語で書く。
- Server-Timing はブラウザの開発者ツールでも表示されるので、手動の探索テストでも同じ内訳を見られる。
- 処理時間の内訳を外部に公開すると攻撃の手がかりになることがある。本番では `timing({ enabled: ... })` で、テスト環境や内部からのリクエストに限るとよい。

## 10.4 パフォーマンステストの要件の設定

### 本の例：早い時期から性能を学ぶ

本では、パフォーマンスも品質特性の1つであり、できるだけ早い時期からプロダクトのパフォーマンスについて積極的に学ぶべきだと述べています。
ユーザーフローとスクリプトを反復的に開発すれば、アプリケーションと並行してパフォーマンステストを育てられます。

### TypeScript 版：しきい値を CI の合否にする

k6 のしきい値を満たさないと終了コードが 99 になるので、ベースラインテストを CI に組み込めます。
本格的なロードテストは専用の環境で行い、プルリクエストごとには小さな負荷で劣化を検知するという使い分けです。
GitHub Actions のワークフロー（`.github/workflows/perf.yml`）の抜粋は次のとおりです。

```yaml
- run: pnpm dev &
- run: node scripts/prepare-perf-data.ts http://localhost:3000 100 20
- uses: grafana/setup-k6-action@v1
- run: k6 run -e PROFILE=baseline perf/admin-makes-a-booking.ts
```

明らかに目標を外れたときにテストを早く打ち切りたい場合は、しきい値に `abortOnFail` を付けます。

```ts
thresholds: {
  http_req_failed: [{ threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '1m' }],
},
```

### ポイント：要件としてのしきい値

- CI の共有ランナーは性能がばらつくので、CI のしきい値はロードテストの目標より緩めにし、大きな劣化だけを捕まえる。
- ユーザーフローを TypeScript で書いておくと、新しい API（例: 第12章の `GET /room`）ができたときにステップを足すだけでスクリプトを育てられる。
- 性能目標は `thresholds` に、ユーザーの待ち時間は `think()` に、負荷の量は `profiles` に分かれている。どれを変えたのかが差分で追える。

## まとめ

- JMeter のテスト計画は、k6 の TypeScript スクリプトにほぼ1対1で置き換えられる。スレッドグループは `scenarios`、シンプルコントローラは `group`、定数タイマーは `sleep`、CSV Data Set Config は `SharedArray` になる。
- テストのタイプはランプアッププロファイルの違いなので、`scenarios` をプロファイルとして定義し、同じユーザーフローで使い回す。
- 性能目標「40人で可用性95%以上」は `thresholds` の `http_req_failed: ['rate<0.05']` として書け、満たさなければ終了コード 99 になる。
- KPI を返すルートは TypeSpec に足し、hono-takibi でルートとハンドラの雛形を生成する。中身は domain（単位の変換）・services（プロセスの読み取り）・ユースケース・ハンドラの順に書き、テスト中にポーリングする。
- Node.js ではイベントループの遅延が重要な KPI になる。
- `hono/timing` の Server-Timing ヘッダーを k6 で記録すると、クライアント側とサーバー側の時間を比べて遅さの原因を切り分けられる。
- API と同じ生成済みのスキーマ（`BookingSchema`、`ServerMetricsSchema` など）を、負荷テストやデータ準備のスクリプトに持ち込む。予約の形の変更にスクリプトが追随しているかを、型チェックや実行時の `parse` で確かめられる。
- k6 のスクリプトは k6 自身のランタイムで動くため、Node.js の API や Hono のコード、zod は実行時に使えない。k6 では `import type` で型だけを使い、データ準備や KPI のポーリングは `node` で動かす別スクリプトに分ける。
