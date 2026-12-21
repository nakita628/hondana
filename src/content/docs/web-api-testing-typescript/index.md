---
title: 'Web API テスト技法（TypeScript 版）'
sidebar:
  label: 目次
  order: 0
---

[『Web API テスト技法』](https://github.com/takibilab/tsundoku/blob/main/web-api-testing/README.md)の Java のサンプルコードを、TypeScript で書き直したものです。

- テスト対象の API（restful-booker-platform）は [TypeSpec](https://typespec.io/) で設計した（`main.tsp`）。
- `main.tsp` には `tspconfig.yaml` を置かず、そのまま書いている。
- [hono-takibi](https://hono-takibi.dev/) で TypeSpec から [Zod OpenAPI](https://hono.dev/examples/zod-openapi) のルートと、アプリの雛形（template モード）を生成した。
- API は「データと関数」で実装した。データは readonly の型、判断は純粋関数、失敗はふつうの値で表す。副作用を扱う usecases・services では、[neverthrow](https://github.com/supermacro/neverthrow) の `Result` を使う。
- 自動チェックは、本の章ごとに `test/` と `features/` に置いた。

## 目次

要約に出てくる例を TypeScript に置き換えた文書です。API 側のコード例は、TypeSpec から hono-takibi で生成したものです。
第1章・第3章・第7章はコードの例がないため、対応する文書はありません。

### 第1部 テスト戦略の確立

- [第2章 テストの出発点](part1/chapter02/)

### 第2部 テスト戦略立案のための基礎知識

- [第4章 API 設計テスト](part2/chapter04/)
- [第5章 API の探索テスト](part2/chapter05/)
- [第6章 Web API テストの自動化](part2/chapter06/)

### 第3部 テスト戦略の拡充

- [第8章 高度な Web API オートメーション](part3/chapter08/)
- [第9章 コントラクトテスト](part3/chapter09/)
- [第10章 パフォーマンステスト](part3/chapter10/)
- [第11章 セキュリティテスト](part3/chapter11/)
- [第12章 本番環境でのテスト](part3/chapter12/)

## 使い方

```sh
pnpm install
pnpm generate   # main.tsp から src/routes/index.ts と雛形を生成する（hono-takibi）
pnpm check:tsp  # main.tsp と examples/*/main.tsp が tsp compile を通るか確かめる
pnpm dev        # API を起動する（node src/server.ts）
pnpm test       # すべての自動チェックを実行する
pnpm typecheck  # 型チェック
pnpm lint       # lint（vite-plus。設定は vite.config.ts、自作ルールは lint/custom.js）
pnpm fmt        # 整形（oxfmt。設定は .oxfmtrc.json）
```

## コードの構成

```mermaid
flowchart TB
    Spec["main.tsp<br/>TypeSpec"] -- pnpm generate --> Routes["src/routes/index.ts<br/>ルートとスキーマ（生成物）"]
    Spec -- pnpm generate --> Entry["src/index.ts<br/>アプリの入口（雛形）"]
    Spec -- pnpm generate --> Handlers["src/handlers/*.ts<br/>ハンドラ（雛形）"]
    Entry --> Handlers
    Handlers -- "* as BookingUseCase" --> Usecases["src/usecases/*.ts<br/>手順"]
    Usecases -- "* as BookingDomain" --> Domain["src/domain/*.ts<br/>判断と組み立て（純粋関数）"]
    Usecases -- "* as BookingService" --> Services["src/services/*.ts<br/>保存先とほかの API"]
```

| 場所                     | 置くもの                                                                   | 性質                                     |
| ------------------------ | -------------------------------------------------------------------------- | ---------------------------------------- |
| `main.tsp`               | API の設計                                                                 | 手で書く                                 |
| `src/routes/index.ts`    | ルートとスキーマ                                                           | 生成物。手で編集しない                   |
| `src/index.ts`           | ルートとハンドラを登録するアプリの入口                                     | 雛形。書き足した部分は生成し直しても残る |
| `src/handlers/*.ts`      | 入力を受け取り、ユースケースを1つ呼び、結果を HTTP の応答に変える          | 雛形。中身は手で書き、生成し直しても残る |
| `src/usecases/*.ts`      | 読む → 判断する → 書くの順番                                               | neverthrow で失敗をつなぐ                |
| `src/domain/*.ts`        | 判断（`is***`）と組み立て（`make***`）の純粋関数。テストは隣の `*.test.ts` | 入出力・乱数・時刻を使わない             |
| `src/services/*.ts`      | 保存先（`stores.ts`）と、ほかの API への HTTP 呼び出し（`clients.ts`）     | 副作用はここにだけ置く                   |
| `src/errors/index.ts`    | 失敗の型と、それを作る関数                                                 | `as const` で返し、型は戻り値から導く    |
| `src/constants/index.ts` | 変わらない値の表（通知のひな形、宿泊日の規則の説明、既定の管理者）         | `as const` で書く                        |

- 層は名前空間で区切る。
  - handlers は `import * as BookingUseCase from '#/usecases'` のように読む。
  - usecases は `BookingDomain`・`BookingService` のように読む。
- `node` で直接動かす（TypeScript の型は Node が取り除く。tsx などは使わない）。
  - 層をまたぐ import は、`package.json` の `imports` に登録した `#/` の別名で書く（例: `#/usecases`、`#/routes`）。Node が標準で解決する。
  - 同じ層の中と barrel は、`.ts` まで書いた相対パスで書く（例: `export * from './auth.ts'`）。Node の ESM は拡張子を省けないためで、tsconfig の `module: "nodenext"` と `allowImportingTsExtensions` もこの書き方を前提にする。
  - Node が取り除けない書き方（enum、引数プロパティなど）は `erasableSyntaxOnly` で型エラーにする。
  - エディタで `#/` の別名を解決するには TypeScript 7 が必要なので、リポジトリ直下の `.vscode` で拡張機能「TypeScript (Native Preview)」を勧めている。
  - Node が取り除けない書き方（`enum`、引数プロパティなど）は使わない（`tsconfig.json` の `erasableSyntaxOnly`）。
- 生成物は手で編集しない。API を変えるときは `main.tsp` を直して `pnpm generate` する。
- 生成するのはルート・スキーマ・セキュリティスキームで、型は export しない（`hono-takibi.config.ts`）。スキーマは、ハンドラが正常系の応答を `XxxSchema.parse(...)` で検証するのに使う。異常系（4xx・5xx）の応答は検証せず、`c.json({ errors: [...] }, 403)` のようにそのまま返す。
- `readonly: true` で生成しているので、スキーマに `.readonly()` が付き、ルートは `as const` になる。
- ID とトークンは、`main.tsp` の `@extension("x-brand", ...)` でブランド型にしている。
  - 対象は `BookingId`・`RoomId`・`MessageId`・`AuthToken` の4つ。
  - スカラー名は PascalCase にする。hono-takibi はスキーマを PascalCase で登録し、パラメータの `$ref` はスカラー名のまま書くので、camelCase だと `/doc` の参照が切れる。
- domain・usecases・services の関数は、`(input: z.infer<typeof <関数名>Input>)` の1引数だけを取る。
  - `***Input` は zod で関数ごとに書き、ほかのスキーマや例を使わずインラインで書く。domain の `***Input` には、その関数が読む項目だけを書く。
  - 戻り値の型は書かず、返すリテラルに `as const` を付けて推論に任せる。
  - TSDoc に `@param input.<項目>` と `@returns` を書く。
  - domain は `@example`、handlers と usecases は mermaid のシーケンス図、services は mermaid の図も書く。
- domain は失敗も値で返す（例: `isValidStay` は `boolean`）。`Result` / `ResultAsync`（neverthrow）で失敗をつなぐのは usecases と services の役目。
- 型アサーション（`as`）は使わない。ブランド型の値は `z.int32().min(1).brand<'BookingId'>().parse(...)` のように zod で作る。
- ハンドラは、検証済みの入力を `const data = c.req.valid(...)` で受け取ってから使う。
- ハンドラは、ユースケースの失敗を `switch (error.type)` で種類ごとに HTTP の応答に変える。`default` は書かない。
  - 扱い忘れた失敗があると、値を返さない道ができるので、`tsconfig.json` の `noImplicitReturns` で型エラーになる。
  - lint の `typescript/switch-exhaustiveness-check` も、扱い忘れた失敗の名前を挙げて指摘する。
- アプリ（`src/index.ts`）は1つだけ。共通の部品は作らず、`defaultHook` なども入口にインラインで書く。
  - どのポートでも、booking・auth・message のすべてのルートに応える。
  - booking API が問い合わせる先は、`src/services/clients.ts` に書いた URL（auth API は 3004、message API は 3006）に決まっている。
  - 保存先（`src/services/stores.ts`）はプロセスに1つで、どのポートからも同じものを使う。
  - テストでは、`app.request(path, init)` でサーバーを起動せずに確かめられる（`test/unit/api.test.ts`）。
- services は副作用（保存先の読み書きと HTTP の呼び出し）だけを置く。ほかの API の応答の判断（200 なら有効、など）は domain の `is***` で行う。
- 章ごとの追加の API は `examples/<章>/main.tsp` に置いている。文書で例として使う TypeSpec で、`pnpm check:tsp` でコンパイルできることを確かめる。

`pnpm dev` で起動する API は次のとおりです。

| 役割        | ポート |
| ----------- | ------ |
| booking API | 3000   |
| auth API    | 3004   |
| message API | 3006   |

どのポートでも同じアプリが動いているので、OpenAPI ドキュメントは `/doc` にあります（例: <http://localhost:3000/doc>）。

第6章でアクセスしていた `https://automationintesting.online/` の代わりには、3000 番を使います（3004 番も起動しておく）。

## Java 版との対応

| 本（Java）                        | TypeScript 版                          | 説明                                   |
| --------------------------------- | -------------------------------------- | -------------------------------------- |
| Spring Boot の各 API              | `src/index.ts` と `src/handlers/` など | ルートと雛形は TypeSpec から生成する   |
| JUnit 5                           | Vitest                                 | `test/**/*.test.ts`                    |
| REST Assured                      | `fetch`                                | `test/support/requests.ts`             |
| POJO（Jackson）                   | TypeScript の型                        | `test/support/payloads.ts`             |
| `LocalDate.of(2021, 1, 1)`        | `localDate(2021, 1, 1)`                | `YYYY-MM-DD` の文字列を返す            |
| maven-failsafe-plugin（`*IT`）    | `pnpm test:ch06` などのスクリプト      | ファイル名を `*.it.test.ts` にしている |
| Cucumber-JVM                      | Cucumber.js（`@cucumber/cucumber`）    | `features/`                            |
| WireMock                          | 手作りのモック（`test/mocks/`）と MSW  | 生成されたルートにハンドラを付けて作る |
| `@SpringBootTest`（DEFINED_PORT） | `startApi(3000)`                       | テストから API を起動する              |
| Pact JVM                          | Pact JS（`@pact-foundation/pact`）     | `test/ch09/`                           |

## 章ごとのファイル

### モック

本の WireMock にあたるモックは、`test/mocks/` に手で書いています。

| ファイル                     | 置き換える API | 使う章               |
| ---------------------------- | -------------- | -------------------- |
| `test/mocks/auth-mock.ts`    | auth API       | 第8章                |
| `test/mocks/message-mock.ts` | message API    | 第5章（`test/ch05`） |

- 生成されたルートにハンドラを付けて作るので、リクエストの検証は本物の API と同じになる。
- 応答の値はテストが `stub()` で決める（WireMock の `stubFor`）。受け取ったリクエストは `received` で確かめる（WireMock の `verify`）。
- hono-takibi の `mock`（faker で応答を作るモック）は使っていない。リクエスト本文で応答を変えられず、値も spec の意図に合わないことがあるため。

### lint

`pnpm lint`（`vp lint`）は、hakadate-developer-conference の lint 設定を持ってきたものです。

- `vite.config.ts`：oxlint の組み込みのルールと、どのファイルにどのルールを当てるか。ルールごとに目的・NG・OK をコメントで書いている。
- `lint/custom.js`：自作ルール。hakadate の `custom.js` を持ってきて、層のパスの前提を `src/api/**` から `src/**` に、別名を `@/` から `#/` に変えた。domain からは `#/constants` も読めるようにし、異常系の応答は `handler-response-parse` の対象から外した。
- バックエンドだけなので、React・jsx-a11y・フロントの import 制限は外している。

| 種類                       | 主なルール                                                                                                                    |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| バグを防ぐ                 | `eqeqeq`、`no-explicit-any`、`switch-exhaustiveness-check`、`import/no-cycle` など                                            |
| 書き換えない               | `no-param-reassign`、`custom/no-let`、`custom/no-array-mutation`、`custom/no-property-assignment`、`custom/require-as-const`  |
| 層を守る                   | handlers は usecases だけ、`custom/no-usecase-to-usecase`、`custom/no-service-to-service`、`custom/domain-only-from-usecases` |
| domain を純粋に保つ        | `custom/domain-import-allowlist`、`custom/domain-no-nondeterminism`、`custom/domain-no-side-effects`                          |
| 形をそろえる               | `custom/layer-function-shape`、`custom/handler-request-valid`、`custom/handler-response-parse`、`custom/handler-one-usecase`  |
| スキーマを読めるようにする | `custom/schema-meta`、`custom/schema-readonly`、`custom/schema-property-meta`、`custom/schema-example` など                   |
| 説明と図を書く             | `custom/require-tsdoc`、`custom/require-sequence-diagram`、`custom/require-er-diagram`                                        |
| 型をごまかさない           | `custom/no-type-assertion`（`as const` は可。テストは例外）                                                                   |

ハンドラだけは `typescript/consistent-type-imports` を外しています。hono-takibi が生成し直すたびにハンドラの import をまとめ直し、型だけのルートの import から `type` を外すためです。

### 単体テスト

`pnpm test:unit` は、サーバーを起動しません。

- `src/domain/*.test.ts`：domain の純粋関数を、`***Input.parse(...)` で作った値を渡して確かめる。domain の隣に置いている。
- `test/unit/api.test.ts`：`app.request()` でハンドラの振る舞いを確かめる。たとえば auth API が止まっているときの 503 を確かめている。

### 第6章 Web API テストの自動化

`test/ch06/booking-api.it.test.ts`（`pnpm test:ch06`）に、次の3つの自動チェックがあります。

| チェック                           | 内容                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------- |
| `getBookingSummaryShouldReturn200` | `GET /booking/summary?roomid=1` が 200 を返す                          |
| `postBookingReturns201`            | `POST /booking/` が 201 を返す                                         |
| `deleteBookingReturns202`          | 予約の作成、ログイン（Cookie の token）、削除を結合して 202 を確かめる |

テスト側のペイロードは、本と同じく本番コードの型（`src/routes/index.ts`）を使わずに独自に定義しています。

### 第8章 高度な Web API オートメーション

- **8.1 受け入れテスト駆動開発**（`pnpm test:atdd`）
  - シナリオは `features/booking-reports.feature` にある。
  - ステップ定義は `features/step-definitions/booking-reports.steps.ts` にある。
  - 2件の予約（各 200）を作り、`GET /booking/report` の合計が 400 になることを確かめる。
- **8.2 Web API のモッキング**
  - `test/ch08/booking-api-with-auth-mock.it.test.ts`
    - 手作りの auth API のモック（`test/mocks/auth-mock.ts`）を 3004 番で起動する。
    - WireMock と同じく、別のサーバーとして応答する。
  - `test/ch08/booking-api-with-mocks.it.test.ts`
    - auth API へのリクエストを MSW で横取りする。
- **8.3 パイプラインの一部としての実行**
  - テストの `beforeAll` で booking API を起動する（コードベース統合型）。
  - 起動を待つ `waitForApi` は `test/support/wait-for-api.ts` にある（コードベース分割型）。

### 第9章 コントラクトテスト

`pnpm test:ch09` で、コンシューマテストのあとにプロバイダテストを実行します。

| ファイル                                     | 役割                                                                             |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| `test/ch09/booking-message.consumer.test.ts` | booking API が message API に送る `POST /message/` を記録し、`pacts/` に書き出す |
| `test/ch09/message-booking.provider.test.ts` | message API を起動し、`pacts/` のコントラクトどおりに 201 を返すかを検証する     |

本では Pactflow（Pact Broker）を使います。
環境変数 `PACT_BROKER_BASE_URL` と `PACT_BROKER_TOKEN` を設定すると、プロバイダテストは Broker からコントラクトを取得し、検証結果をパブリッシュします。

9.4.2「変更のテスト」を試すには、コンシューマテストの `willRespondWith({ status: 201 })` を 200 に変えてから `pnpm test:ch09` を実行します。
プロバイダテストが `expected 200 but was 201` で失敗します。

## TypeSpec から生成する利点

- 設計（TypeSpec）、リクエストの検証（Zod）、TypeScript の型、OpenAPI ドキュメントが1つの定義から作られ、ずれない。
- 第4章の API 設計テストで立てる問い（認証の有無、エラーレスポンス、値の制約など）の答えが、実装の前に TypeSpec の上で決まる。
- エラーは restful-booker-platform と同じく、すべて `{ "errors": [...] }`（`ErrorBody`）で返す。不正なリクエストは `defaultHook` で 400 になる（`src/hook.ts`）。
