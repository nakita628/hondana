---
title: "第12章 API を文書化する"
---

この章で扱うテーマは次の4つです。

- リファレンスマニュアル
- ユーザーガイド
- 実装仕様書
- 変更ログ

## 導入：最良の設計にも文書化が必要

- API の設計は、目的を果たせるユーザブルな API を設計することにとどまらず、API を取り巻くコンテキスト全体に配慮する必要がある。
- しかし、このコンテキストは、API そのもののコンテキスト（インターフェイスコントラクト、実装、誰がどう使うか）を超える。設計者は API プロジェクトのさまざまな面に関与する必要があり、中でも非常に重要なのが文書化である。
- どれほど単純でも、最良の設計には文書化が必要である。日常的に使うものには、使い方を理解するためのドキュメントや、作る人が実際に作るためのドキュメントなど、さまざまな種類が付いている（図12-1）。

### アラーム時計のドキュメント（図12-1）

| 種類                   | アラーム時計での例                                                                                                                                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| リファレンスマニュアル | 取扱説明書の1ページ目。注釈付きのアラーム時計の図（Alarm time、LCD screen、Time、Set Time button、Set Alarm button、Minus button、Plus button）。見ればわかるほどユーザーフレンドリでも、図を見ればユーザーインターフェイスの構成要素と役割がわかる |
| 操作マニュアル         | 取扱説明書の2ページ目。Set Alarm と＋・−ボタンでアラームを設定する方法など、さまざまな機能の説明（How to set alarm、How to set alarm sound）                                                                                                        |
| 変更ログ               | 取扱説明書の表紙。古いモデルになかった新機能を示す「New: Now shows time in 24h mode（時刻を 24 時間形式で表示）」というキャッチコピー                                                                                                               |
| 実装仕様書             | 「Set Time ボタンを5秒間押し続けると時刻が点滅する」のような、取扱説明書には書かれていない振る舞いの説明                                                                                                                                            |

- 1ページ目だけでは操作に十分でないので、2ページ目で機能を説明する。
- 表紙のキャッチコピーは、初めて買う人の興味は引かないだろうが、古いモデルを持つ人は興味を示す。古いモデルの持ち主は特に、取扱説明書がなくてもほとんど使えるが、まったくの初心者など手こずる人もいる。
- これらはユーザーの視点に立った3種類のドキュメントだが、もう1種類ある。取扱説明書は使うための情報をすべて提供するが、実際に組み立てるには不十分である。
- たとえば、Set Time ボタンを5秒間押し続けると時刻が点滅することは取扱説明書に書かれていないが、実際にはそうなる。製作担当者は、そうした振る舞いを説明する**実装仕様書**を設計者から受け取っている。
- これがなければ、想定どおりに実装される見込みはほとんどなく、適切なドキュメントがないばかりに、設計の努力がすべて無駄になりうる。

### API のドキュメント

- API の設計者は、こうしたドキュメントを自分で作るか、少なくとも作成に参加する必要がある。

| 種類                             | 内容                                                                                                                                                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| リファレンスマニュアル           | もっともよく知られた API ドキュメントで、インターフェイスコントラクトを説明する。利用可能なゴールをすべて列挙し、それぞれの入力と出力を記述する。設計時に記述すべき情報と同じである                                                                                 |
| 操作マニュアル（ユーザーガイド） | API がごく基本的で、各ユースケースを1つのゴールで達成できるなら、リファレンスマニュアルで十分な場合もある。そうでなければ、材料だけで調理法がないレシピのようなもので、食べられるものを作るのはかなり難しい。さまざまなユースケースと、それを実現する方法を説明する |
| 変更ログ                         | どのソフトウェアにも言えるが、破壊的変更でなくても、変更・追加された機能を明らかにする変更ログを提供するのが得策である。変更をリストアップするのは、変更内容を知っている設計者本人である                                                                            |
| 実装仕様書                       | API の説明だけでは、誰かが実装するには不十分な場合がある。期待どおりの結果を得るため、実装担当者に別の仕様書を提供する必要がある場合もある                                                                                                                          |

- 設計者がドキュメントの作成に参加するかは、ドキュメントの種類、企業やチームの規模、API の種類（プライベート・パートナー・パブリック）による。
- 規模が大きければ、質の高いドキュメントを作るテクニカルライターがいることもある。その場合、設計者はテクニカルライターに協力して生の情報を提供すればよい。
- パブリック API のコンシューマ向けドキュメントでは、テクニカルライターへの依頼が特に重要である。開発者エクスペリエンスを最善にするには、ユーザブルでユーザーフレンドリなドキュメントが必要で、専門家の力が要る。
- プライベート API では期待値はそれほど高くなく、目を見張るドキュメントでなくてもよいが、開発者エクスペリエンスを重視すべきことは変わらない。社内開発者向けのドキュメントは、少なくとも読みやすく包括的にする。
- API を徹底的に文書化すると、設計がテストされるというプラスの副作用もある。使い方や実装方法を文書化できないのは、設計が不適切である兆候の可能性がある。
- 本章では、リファレンスマニュアル・操作マニュアル・実装仕様書・変更ログに何が含まれ、設計時の作業を活かしてどう貢献できるかを扱う。これだけでプライベート API を十分に文書化できる場合もある。パートナー API やパブリック API なら、経験豊富なテクニカルライターにとって有益な情報になる。

## 12.1 リファレンスマニュアルを作成する

- API リファレンスマニュアル（図12-2）は、図12-1 のアラーム時計の注釈付きの図のようなもので、API の利用可能なコンポーネントを列挙し、それぞれを解説する（第4章 4.1.2 項）。

### ReDoc で生成したリファレンスマニュアル（図12-2）

- 左のメニューには、Authentication、Transfers、Beneficiaries、Accounts が並ぶ。

| Transfers のメニュー                | ゴール                                 |
| ----------------------------------- | -------------------------------------- |
| List transfer sources               | 依頼人のリストを取得する               |
| List transfer source's destinations | 依頼人の有効な受取人のリストを取得する |
| Transfer money                      | 振替                                   |
| List money transfers                | 振替リストを取得する                   |
| Get a money transfer                | 振替を取得する                         |
| Cancel a money transfer             | 振替をキャンセルする                   |

- 右には「Transfer money（振替）」の説明が表示される。amount の金額を source 口座から destination 口座に送金する操作で、振替は3種類ある。

| 振替の種類 | 説明                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------- |
| Immediate  | リクエストを受け取るとすぐに実行される                                                         |
| Delayed    | 指定した将来の date に実行される                                                               |
| Recurring  | 指定した frequency で occurrences 回実行される。初回はすぐに、または指定した date に実行される |

- AUTHORIZATIONS には BankingAPIScopes（transfer:create、transfer:admin）が表示される。
- REQUEST BODY SCHEMA には、メディアタイプ `application/json` と各プロパティが表示される。

### リファレンスマニュアルの内容

- API のコンポーネントは、最低でも、利用可能なゴール・その入力・成功時とエラー時の出力で構成される（アラーム時計では、ボタンや LCD 画面に相当する）。
- API の簡単な説明と、セキュリティに関する情報も提供すべきである。
- これらの情報は、単純なテキストファイルから wiki ページまで、どんなフォーマットで書いてもよい。大胆にもスプレッドシートを使う人までいる（お願いだからやめて）。
- カスタムフォーマットも使えるが、設計で標準に従うほうがよいように（第6章 6.1.4 項）、ドキュメントも標準に従うべきである。
- 第4章のとおり、OAS をはじめとする API 記述フォーマットは、リファレンスマニュアルの作成にうってつけである。必要なものを記述するために作られており、格納・バージョニング・（もっとも重要な）ヒューマンフレンドリな表現の作成を簡単に行える（第4章 4.1.2 項）。
- OAS ファイルに基づいてリファレンスマニュアルを作るには、ReDoc を使える。

> [!TIP]
> **ReDoc CLI の実行**
>
> 本章の API ドキュメントのスクリーンショットは、redoc-cli コマンドラインユーティリティで作成しています。
>
> - `redoc-cli serve <OAS ファイルへのパス> --options.showExtensions`
> - `redoc-cli bundle <OAS ファイルへのパス> --options.showExtensions`（スタンドアロンの HTML ドキュメントを生成）
>
> これらは一例にすぎません。ReDoc を使ったり、既存の Web アプリに統合したりするための情報は、ReDoc のドキュメント（<https://github.com/Redocly/redoc>）と ReDoc CLI（<https://github.com/Redocly/redoc/tree/master/cli>）にあります。

- ReDoc は数あるツールの1つである。多くの API ツール（特に API 開発者ポータル）は OAS などのフォーマットの解釈を組み込みでサポートしているので、レンダリングにコードを書く必要はいっさいない。
- ただし、フォーマットだけでは不十分である。API を説明するのに必要な情報がすべて含まれていなければ、ツールがいくつかの要素を推測できても、不完全なドキュメントになる。
- 以下では OAS と ReDoc を使うが、他の記述フォーマットやレンダリングツールでもかまわない。肝心なのは、リファレンスマニュアルにどんな情報が必要で、記述フォーマットとレンダリングツールに何を期待すべきかである。
- データモデルの文書化から始め、ゴール（パスと HTTP メソッド、入力、出力）、セキュリティと進み、最後に API そのものの有益な情報の追加を確認する。

### 12.1.1 データモデルを文書化する

「Transfer money（振替）」リクエストのデータモデルは次のとおりです（図12-3）。

| プロパティ  | 必須     | 型と制約                                         | 説明                                                                              |
| ----------- | -------- | ------------------------------------------------ | --------------------------------------------------------------------------------- |
| source      | required | string、15 characters、`^\d{15}$`                | Source account number                                                             |
| destination | required | string、15 characters、`^\d{15}$`                | Destination account number                                                        |
| amount      | required | number、> 0                                      | -                                                                                 |
| date        | -        | string `<date>`                                  | Execution date for a delayed transfer or first execution date for a recurring one |
| occurrences | -        | integer、[ 2 .. 100 ]                            | Number of times a recurring transfer will be executed                             |
| frequency   | -        | string、Enum：WEEKLY・MONTHLY・QUARTERLY・YEARLY | Frequency of recurring transfer's execution                                       |

ボディパラメータの例は次のとおりです（図12-4）。画面では Request samples の Payload に、Example「Recurring transfer（自動振替）」として表示されます。

```json
{
  "source": "000534115776675",
  "destination": "000567689879878",
  "amount": 456.2,
  "date": "2019-03-19",
  "occurrences": 1,
  "frequency": "MONTHLY"
}
```

- このデータモデルは6つのプロパティで構成され、amount（number 型）と occurrences（integer 型）以外はすべて string 型である。source・destination・amount の3つは必須（required）である。設計時の記述と同じく（第4章 4.3.2 項）、これはリファレンスマニュアルのもっとも基本的な情報である。
- このマニュアルは最低限の情報だけでなく、機能的・技術的に有益な説明と例も提供し、各プロパティのフォーマットと値の詳細も示す。
- source と destination は、正規表現 `/^\d{15}$/` に従い、15 文字の数字だけで構成される。amount は正の数、occurrences は2〜100 の範囲の整数で、frequency の有効な値は WEEKLY・MONTHLY・QUARTERLY・YEARLY のいずれかである。図12-4 の例は、値のイメージに役立つ。
- date・occurrences・frequency の説明は、期日指定振替や自動振替の方法について有益な情報を提供する。amount に説明がないのは、名前とコンテキストから、source から destination に送金する金額であることが明らかだからである。

#### OAS での記述（リスト12-1、12-2）

この情報はすべて OAS ファイルの JSON スキーマに基づいています。プロパティの名前・型・説明の定義、必須の指定、例の提供は、第4章 4.3.2 項のとおりです。

```yaml
components:
  schemas:
    TransferRequest:
      description: A money transfer request
      required:
        - source
        - destination
        - amount
      properties:
        source:
          type: string
          description: Source account number
          minLength: 15 # source の最小の長さ
          maxLength: 15 # source の最大の長さ
          pattern: ^\d{15}$ # source のフォーマット（正規表現）
          example: "000534115776675" # サンプル値
```

- source の長さが 15 文字なのは、minLength と maxLength が 15 だからである。正確なフォーマット（15 桁の数字からなる文字列）は pattern で定義し、`^\d{15}$` という正規表現（たとえば 000534115776675）を指定している。
- ReDoc は正規表現からプロパティの長さを推測できるが、すべてのツールがこの情報を使うわけではない。
- 図12-4 の source の値はリスト12-1 の example に基づくが、文書化ツールは記述をもとにサンプル値を推測もできる。

```yaml
date:
  type: string
  # date は日付フォーマット（YYYY-MM-DD）の文字列
  # （ドキュメントでは今日の日付が使われる）
  format: date
  description: |
    Execution date for a delayed transfer
    or first execution date for a recurring one
frequency:
  type: string
  description: Frequency of recurring transfer's execution
  # frequency の有効な値（ドキュメントではランダムな値が使われる）
  enum:
    - WEEKLY
    - MONTHLY
    - QUARTERLY
    - YEARLY
```

- date は date フォーマットを使うので、値は 2019-03-19 のような ISO 8601 の YYYY-MM-DD 形式になる。frequency の有効な値（WEEKLY・MONTHLY・QUARTERLY・YEARLY）は enum リストで定義する。
- date と frequency には example がないが、リファレンスマニュアルでは JSON スキーマから生成した例が提供される。
- ReDoc は、date では単に今日の日付を使い（図12-4 では 2019-03-19）、frequency では enum リストの値をランダムに使う（図12-4 では MONTHLY）。他のプロパティの記述もぜひ調べてみるとよい。

> [!TIP]
> **OpenAPI Specification について**
>
> 第4章 4.4.1 項のとおり、OpenAPI Map を使って仕様を読めば、OAS フォーマット全体を簡単に調べられます。JSON Schema には他にも、基本型や配列（追加できる要素の数など）を細かく記述できる特別なプロパティがあります。
>
> - OpenAPI Map：<https://openapi-map.apihandyman.io/>
> - OAS：<https://github.com/OAI/OpenAPI-Specification/tree/master/versions>

- 設計時の作業を再利用すれば、データモデルに関する基本的ながら有益なリファレンスマニュアルを作れる。単純なデータモデルなら、例や詳細な説明を加えなくても、プロパティ・型・必須かどうかを列挙するだけで十分な場合もある。
- そうした基本的なマニュアルで感謝されることはなくても、何も提供しなければ確実に恨まれる。
- 例と、（さらに重要な）ヒューマンリーダブル／マシンリーダブルな詳細かつ適切な説明を加えれば、コンシューマ側やプロバイダ側の誰かの助けになる。マシンリーダブルな説明には、フォーマットや有効な値が含まれる。
- 「amount：the transfer's amount」や「amount：the amount」のような、わかりきったことをわざわざ説明する必要はない。

> [!NOTE]
> ヒューマンリーダブルな説明とは、プロパティの性質を説明するものです。プロパティの役割、他のプロパティとの関係、プロパティが使われる状況などが含まれます。

- 名前・型・コンテキストから意味を十分に理解できるなら、説明を加える必要はない。記述フォーマットとレンダリングツールが（Markdown などで）体裁の整ったヒューマンリーダブルな記述をサポートしているなら、長い説明を読みやすくするために遠慮なく使う。

### 12.1.2 ゴールを文書化する

ゴールのリファレンスマニュアルは、次の要素を記述します。

- ゴールの目的
- ゴールを使うために何が必要か
- 成功・失敗時に返されるフィードバックの種類
- ゴールがグループの一部かどうか

#### ゴールの概要（図12-5）

- 「Transfer money（振替）」ゴールは `POST /transfers` で表される。
- 説明によると、ユーザーは当日振替（Immediate）・期日指定振替（Delayed）・自動振替（Recurring）を行える。それぞれ機能的な観点で説明されており、すべての振替で共有するプロパティと、特定の振替固有のプロパティの情報も提供している。
- どの振替でも、金額（amount）・依頼人口座（source）・受取人口座（destination）が必要である。期日指定振替は、指定された将来の期日（date）に実行される。自動振替では、期日に加えて回数（occurrences）と周期（frequency）も指定する。
- この情報は、図12-3 のボディのデータモデルを分析すれば推測できる。しかし、単に「Transfer money」と書くより、人にわかりやすい説明を提供するほうがよい。「Create an immediate, delayed, or recurring money transfer」程度の記述でも不十分である。
- そうした説明でドキュメントは非常にユーザーフレンドリになり、さらに改善もできる。

#### 複数の入力例（図12-6）

- Request samples の Example には、振替の種類を選ぶドロップダウンリストがあり、Recurring transfer が選ばれている。
- 選択肢は、Immediate transfer（当日振替）・Delayed transfer（期日指定振替）・Recurring transfer（自動振替）である。
- 振替の種類ごとにリクエストの例を提供しており、これはマストアイテムである。ユーザーは何も考えずにほぼそのまま使い、値を調整するだけでよい。
- これはリクエストの例だが、リファレンスマニュアルでは、レスポンスとして返されうるものの情報も提供する（図12-7）。

#### ゴールの出力（図12-7）

| レスポンス | 説明                                                                                                                                                                          |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 201        | Immediate or recurring transfer executed                                                                                                                                      |
| 202        | Delayed or recurring delayed transfer accepted                                                                                                                                |
| 400        | 振替は、リクエストのプロパティのエラーか残高不足で拒否された。各エラーは、エラーのプロパティ（source）、ヒューマンリーダブルなメッセージ（message）、タイプ（type）を提供する |

400 のエラータイプは次のとおりです。

| type                 | 意味                                          |
| -------------------- | --------------------------------------------- |
| MANDATORY_PROPERTY   | source で示したプロパティがない               |
| INVALID_FORMAT       | source で示したプロパティのフォーマットが無効 |
| INVALID_VALUE        | source で示したプロパティの値が無効           |
| INSUFFICIENT_BALANCE | amount が source の口座残高を超えている       |

- RESPONSE SCHEMA は `application/json` である。errors は required・Array of objects・non-empty で、問題の詳細を示すエラーのリストである。
- レスポンスごとに、ヒューマンリーダブルな説明と、（リクエストのボディと同じフォーマットの）レスポンスボディの記述がある。
- 成功すれば 201 か 202 が返る。201 Created は、振替が受理され、date が指定されていない場合（当日振替か、最初の振替がすぐに実行される自動振替）である。202 Accepted は、date が指定されている場合（期日指定振替か、最初の振替が指定日に実行される自動振替）である。
- これらのスキーマが表示されていないのは、スクリーンショットを小さく保つためである。
- エラーなら 400 Bad Request が返り、ボディは部分的に表示されている。注目すべきは、起こりうるエラーの詳細と表現方法を提供している記述である。

#### 複数の出力例（図12-8）

リクエストと同じく、レスポンスごとに複数の例を提供できます。Response samples で 202 と Recurring transfer（自動振替）を選ぶと、次の例が表示されます。

```json
{
  "source": "000534115776675",
  "destination": "000567689879878",
  "amount": 456.2,
  "date": "2019-03-19",
  "occurrences": 1,
  "frequency": "MONTHLY"
}
```

#### ゴールの構造（図12-9）

- 第7章 7.1.3 項のとおり、API が複数のゴールを提供するなら、その構造が重要になる。
- リファレンスマニュアルでは、メニューで Transfers の下に関連するゴールをまとめ、Authentication・Beneficiaries・Accounts と並べて表示している。Transfers の下のゴールは、12.1 節の冒頭の表と同じである。
- 図12-9 は、リファレンスマニュアルのメニュー（図12-2 の左のパネル）である。ゴールはカテゴリごとに分類されている。
- Transfers カテゴリは、「Transfer money（振替）」や「Cancel a money transfer（振替をキャンセルする）」など、振替関連のすべてのゴールで構成される。
- データモデルと同じく、表示内容はすべて OAS ファイルに基づく。

#### OAS での記述

第4章 4.2.3 項の内容でゴールを記述すると、次のようになります（リスト12-3）。

```yaml
paths:
  /transfers: # リソースパス
    post: # このリソースで使う HTTP メソッド
      summary: Transfer money # （リソース, メソッド）ペアの短い説明
      requestBody: # このゴールの入力
        content:
          "application/json":
            schema:
              $ref: "#/components/schemas/TransferRequest"
      responses: # このゴールの出力
        "201":
          description: Immediate or recurring transfer executed
          content:
            "application/json":
              schema:
                $ref: "#/components/schemas/TransferResponse"
        # 省略
        "400":
          description: Transfer rejected # フィードバックの簡単な説明
          content:
            "application/json":
              schema:
                # フィードバックのデータモデルを参照
                $ref: "#/components/schemas/ConsumerError"
```

- ゴールの概要と、返されうるすべてのレスポンスとデータモデルが列挙されているが、詳しい説明はない。これまでのスクリーンショットでもっと多くの情報が提供されていたのは、もとの OAS ファイルにもっと多くの情報が含まれているからである。

詳細な説明は次のとおりです（リスト12-4）。

```yaml
paths:
  /transfers:
    post:
      summary: Transfers money
      # Markdown で書いた複数行の説明
      description: |
        This operation allows one to transfer an `amount` of money from a
        `source` account to a `destination` account.
        There are three different types of money transfer:
          - Immediate -- they are executed as soon as the request is received
          - Delayed -- they are executed upon a given future `date`
          - Recurring -- they are executed a given `occurrences` number of
            times at a given `frequency` -- the first occurrence being executed
            immediately or at a given `date`
```

- 短い説明に続いて、Markdown を使った複数行の完全な説明を定義している。

リクエストボディの例を複数提供する方法は、次のとおりです（リスト12-5）。

```yaml
paths:
  /transfers:
    post:
      # 省略
      requestBody:
        content:
          "application/json":
            schema:
              $ref: "#/components/schemas/TransferRequest"
            examples: # リクエストボディの複数の例
              immediate:
                # 省略
              delayed:
                # 省略
              recurring: # 例は summary・description・value で構成される
                summary: Recurring transfer
                description: |
                  The money transfer is executed at a given date recurringly
                value:
                  source: "000534115776675"
                  destination: "000567689879878"
                  amount: 456.2
                  date: "2019-03-19"
                  occurrences: 1
                  frequency: "MONTHLY"
```

- 図12-6 の Request samples の3つのアイテムを選んだときの内容は、schema に続く examples の内容に基づく。各例には、summary（ドロップダウンアイテムの名前）・description（説明）・value（各プロパティの値）が含まれる。

> [!NOTE]
> すべてのツールが、API 記述フォーマットのすべての機能をサポートしているわけではないことに注意しましょう。

- レスポンスのボディはもちろん、他の種類の入力パラメータ（クエリパラメータ、ヘッダーパラメータなど）でも複数の例を提供できる。
- 第5章 5.2.2 項のとおり、考えられるエラーをすべて洗い出す必要がある。返されうる 4XX や 5XX のコードを列挙するだけでは不十分である。

複数行の完全な説明でエラーを記述する方法は、次のとおりです（リスト12-6）。

```yaml
paths:
  /transfers:
    post:
      # 省略
      responses:
        # 省略
        "400":
          description: |
            The transfer is rejected due to an error in the request
            properties or an insufficient balance. Each error provides the
            property `source` of the error along with a human-readable
            `message` and its `type`:

            - MANDATORY_PROPERTY: The property indicated in `source` is missing
            - INVALID_FORMAT: The format of the property indicated in `source`
              is invalid
            - INVALID_VALUE: The value of the property indicated in `source`
              is invalid
            - INSUFFICIENT_BALANCE: The `amount` property is higher than the
              `source` account balance
```

ゴールグループに目新しい点はなく、定義方法は第7章 7.1.3 項のとおりです（リスト12-7）。

```yaml
tags: # オプションのタグ定義と説明
  - name: Transfers
    description: Everything you need to transfer money ...

paths:
  /transfers:
    post:
      summary: Transfer money
      tags: # このゴールが属するタグ
        - Transfers
```

- データモデルと同じく、ゴールのきちんとしたリファレンスマニュアルには、ヒューマンリーダブルな説明と適切な例が求められ、多いほどよい。考えられるエラーをきちんと説明することは特に重要である。
- 複数の例の提供以外は、基本的に設計時に説明すべきことと同じなので、API を設計してしまえば、この種のリファレンスマニュアルは簡単に作れる。

### 12.1.3 セキュリティを文書化する

リファレンスマニュアルには、セキュリティの情報も含める必要があります（図12-10、図12-11）。

Authentication の BankingAPIScopes は、次のように表示されます。

| 項目                 | 内容                                                           |
| -------------------- | -------------------------------------------------------------- |
| Security Scheme Type | OAuth2                                                         |
| implicit OAuth Flow  | Authorization URL：`https://auth.bankingcompany.com/authorize` |

スコープは次のとおりです。

| スコープ           | 説明                               |
| ------------------ | ---------------------------------- |
| transfer:create    | Create transfers                   |
| transfer:read      | Read transfers                     |
| transfer:delete    | Delete transfers                   |
| transfer:admin     | Create, read, and delete transfers |
| beneficiary:create | Create beneficiaries               |
| beneficiary:read   | List beneficiaries                 |

- 図12-10 の Authentication セクションのとおり、Banking API は OAuth 2.0 の暗黙的なフローで保護される。
- 利用可能なスコープは 10 個ある（図12-10 では6つが見えている）。transfer と beneficiary にはそれぞれ create・read・delete・admin の4つ、account には read・admin の2つがある。
- 「Transfer money（振替）」画面の AUTHORIZATIONS（図12-11）は、このゴールに必要なスコープを示している。transfer:create か transfer:admin が必要である。
- 特に目新しい点はなく、OAS でのセキュリティの記述方法は第8章 8.2.4 項のとおりである（リスト12-8）。

```yaml
components:
  securitySchemes: # セキュリティとスコープの定義
    BankingAPIScopes:
      type: oauth2
      flows:
        implicit:
          authorizationUrl: "https://auth.bankingcompany.com/authorize"
          scopes:
            "transfer:create": Create transfers
            "transfer:read": Read transfers
            "transfer:delete": Delete transfers
            "transfer:admin": Create, read, and delete transfers
            # 省略
paths:
  /transfers:
    post:
      summary: Transfer money
      security: # このゴールを使うために必要なスコープ
        - BankingAPIScopes:
            - "transfer:create"
            - "transfer:admin"
```

- ReDoc は Authentication メニューを自動で加え、`components.securitySchemes` で定義したものをすべて表示する。ゴールに security が定義されていれば、AUTHORIZATIONS エントリも表示する。
- セキュリティも設計時に定義するものなので、基本的なリファレンスマニュアルの提供はそれほど大変でない。リファレンスマニュアルは、API のセキュリティ・利用可能なスコープ・各ゴールに必要なスコープを説明するものになる。

### 12.1.4 API の概要を提供する

最後に、API レベルのリファレンスマニュアルも重要です。ReDoc は OAS ファイルの info セクションを使って、API の簡単な説明とコンタクト情報を表示します（図12-12）。

| 表示                                 | 内容                                                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| タイトル                             | Banking API (1.0.0)                                                                                                                                    |
| OpenAPI Specification のダウンロード | Download ボタン                                                                                                                                        |
| コンタクト                           | The Banking API team：`api@bankingcompany.com`、URL：developer.bankingcompany.com                                                                      |
| 説明                                 | The Banking API provides access to the Banking Company services, which include bank account information, beneficiaries, and money transfer management. |

info セクションは次のとおりです（リスト12-9）。

```yaml
info:
  title: Banking API
  version: "1.0.0"
  description: |
    The Banking API provides access to the
    [Banking Company](http://www.bankingcompany.com) services, which
    include bank account information, beneficiaries, and money transfer
    management.
  contact:
    name: The Banking API team
    email: api@bankingcompany.com
    url: developer.bankingcompany.com
```

- 名前（title）とバージョン（version）の定義方法は第4章 4.2.1 項のとおりで、ここでは description と contact を加えている。
- description は、API の概要に加え、Markdown で Banking Company の Web サイトへのリンクを表示する。contact は、API を管理する開発チームの名前（name）・メールアドレス（email）・Web サイトの URL（url）で構成される。
- API レベルのリファレンスマニュアルでは、API の簡単な説明が必須である。名前だけでは不十分な場合に、API で何ができるかを理解できる。コンタクト情報は必須でないが、さらに情報を得る手段を常に提供すべきである。

### 12.1.5 実装に基づく文書化の長所と短所

- ドキュメントは、実装コードのみ、あるいはコードとアノテーションに基づいて生成できる。Swagger フレームワークの当初の狙いはそこにあった。
- 実装とドキュメントの同期が保たれる利点はあるが、次の欠点もある。

| 欠点                 | 内容                                                                                                                                                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 不完全               | 純粋にコードのみに基づいて生成したドキュメントは完全とは言い難く、推奨されない                                                                                                                                                                                     |
| 柔軟性がない         | 既存のアノテーションフレームワーク（少なくとも著者が使ってきたもの）では、記述フォーマットを直接扱うときのような柔軟性は得られない。API 全体で共有する汎用的なデータ構造を定義する場合、コンテキストに合わせた例を提供できない                                     |
| コードの変更が必要   | ドキュメントを直すために実質的にコードを変えることになる。誰が何（ドキュメントかコードか）を担当しているかや、コードを直すときの組織と自分の信頼度によっては問題になりうる。すべての組織が、コミットしたアプリを迷いなく本番環境に自動でプッシュできるわけではない |
| 早すぎるコーディング | ドキュメントを生成するために早い段階からコードを書く必要がある。本書の最初のほうで述べたとおり、プロバイダの視点が露呈することがある                                                                                                                               |

- ドキュメントをコードの外に置くことにも、主にドキュメントとコードの同期という問題がある。どちらがよい悪いではなく、設計者と組織にとってうまくいく方法を選ぶ。
- どの方法でも、設計者はそれほど苦労せずによいリファレンスマニュアルを作れる。ヒューマン／マシンリーダブルな詳細な説明と（複数の）例のために少し時間を割けば、なおさらである。
- 設計と同じく、よいドキュメントを書くには練習が必要で、リファレンスマニュアルはよい出発点になる。パートナー API やパブリック API では、経験豊富なテクニカルライターの協力が必要になる場合がある。

## 12.2 ユーザーガイドを作成する

- 各コンポーネントと説明を含む完全なリファレンスマニュアルはマストアイテムだが、材料だけが載ったレシピでは食べられるものを作るのに苦労しうる。
- API のユーザーガイド（図12-13）は、API の実際の使い方を説明するためのものである。API 全体の使い方に加え、その原理とアクセス方法（登録やアクセストークンの取得など）を説明する。API がパブリックなら、かなり動的なものになる場合もある。

### 12.2.1 ユースケースを文書化する

- 図12-13 の左のパネルの Use cases メニューには、2つのオプションがあり、1つ目が選ばれている。
  - Transferring money to an account or preexisting beneficiary（指定口座または事前登録した受取人への振替）
  - Cancelling a delayed or recurring money transfer（期日指定振替または自動振替のキャンセル）
- 各オプションの目的はユースケースの説明で、API のさまざまなゴールを組み合わせて何かを達成する方法を示す。
- 右のパネルには振替のユースケースが表示される。振替とは何か、依頼人口座と受取人口座の概念、適切な値を選ぶために使うべきゴールを説明する文章があり、その下に振替の手順を示す図がある。
- 文章では、list sources と list source's destinations の利用を推奨している。list accounts と list beneficiaries は使わない。

```mermaid
flowchart TB
    S1(["I want to transfer money"]) --> G1["List sources<br/>GET /sources"]
    G1 --> S2(["I select a source account"])
    S2 --> G2["List source's destinations<br/>GET /sources/{selected source account number}/destinations"]
    G2 --> S3(["I select a destination"])
    S3 --> S4(["I choose an amount"])
    S4 --> G3["Transfer money<br/>POST /transfers"]
```

1. 「List sources（依頼人のリストを取得する）」を呼ぶ。
2. 返されたリストから依頼人口座を選ぶ。
3. 「list source's destinations（選んだ依頼人の有効な受取人のリストを取得する）」を呼ぶ。
4. 返されたリストから受取人口座を選ぶ。
5. 金額を決める。
6. 選んだ依頼人口座・受取人口座・金額を使って「Transfer money（振替）」を呼ぶ。

`POST /transfers` のボディは次のとおりです。

```json
{
  "source": "{selected source account id}",
  "destination": "{selected destination id}",
  "amount": "{chosen amount}"
}
```

#### ゴールキャンバスの再利用（図12-14）

この手順は、第2章 2.3 節でゴールキャンバスを埋めたときの情報に似ています。

| 誰が | 何を | どのように                       | 入力（ソース）                                                                                                                                       | 出力（用途）                                                                   | ゴール                                 |
| ---- | ---- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------- |
| 顧客 | 振替 | 依頼人口座を選択                 | 顧客 ID（セキュリティデータ）                                                                                                                        | 振替に使える依頼人口座（依頼人の有効な受取人のリストを取得、振替）             | 依頼人のリストを取得する               |
| 顧客 | 振替 | 振替先口座または受取人口座を選択 | 依頼人口座（依頼人口座をリストアップ）                                                                                                               | 選択された依頼人口座に対して有効な振替先口座または登録済みの受取人口座（振替） | 依頼人の有効な受取人のリストを取得する |
| 顧客 | 振替 | 振替をリクエスト                 | 依頼人口座（依頼人口座をリストアップ）、振替先口座または登録済みの受取人口座（依頼人の有効な受取人をリストアップ）、金額（顧客／コンシューマの入力） | 振替 ID                                                                        | 振替                                   |

- ゴールキャンバスは、さまざまなゴールを使って達成できるユースケースを説明する。この場合も設計時の作業を文書化に再利用できる。
- プライベート API ではゴールキャンバスをほぼそのまま、パートナー API やパブリック API では生の情報として再利用できる。

#### ユーザーガイドの書き方（リスト12-10）

- ユーザーガイドのユースケースは、さまざまなツールを使い、さまざまな方法で記述できる。基本的なものなら、定型のテキストを書き、図表や画像をいくつか加えるだけでよい。
- 簡単な CMS（Content Management System）や開発者ポータル（通常 CMS の機能を含む）を使うか、カスタム Web サイトを作ってもよい。具体例として、ここでも ReDoc と OAS ファイルを使う。

```yaml
info:
  title: Banking API
  version: "1.0.0"
  # API の説明
  description: |
    The Banking API provides access to the
    [Banking Company](http://www.bankingcompany.com) services, which include
    bank account information, beneficiaries, and money transfer management.

    # Use cases

    ## Transferring money to an account or preexisting beneficiary

    The _transfer money_ operation allows one to transfer an `amount` of money
    from a `source` account to a `destination` account or beneficiary.
    In order to use an appropriate `source` and `destination`, we recommend to
    use _list sources_ and _list source's destinations_ as shown in the figure
    below (instead of using _list accounts_ and _list beneficiaries_).

    ![Diagram](http://developer.bankingcompany.com/diagrams/transfer.svg)

    ## Canceling a delayed or recurring money transfer

    - List money transfers: To list existing money transfers and select the
      one to delete
    - Cancel a money transfer: To cancel the selected money transfer
```

- Markdown を使って、info.description にテキストと画像を加えている。`# Use cases` は Markdown のレベル1、`## Transferring money ...` はレベル2の見出しである。
- 説明にレベル1とレベル2の見出しがあれば、ReDoc はそれらをメニューアイテムとサブメニューとして左のパネルに自動で加える。
- 説明に画像（`![Diagram](URL)`）があれば表示する。ただし、ReDoc ドキュメントを開いているブラウザからその URL にアクセスできることが前提である。
- 「百聞は一見に如かず」で、画像はコンシューマの大きな助けになる。ただし、2つ目の「Canceling a delayed or recurring money transfer」のように、テキストだけの説明でもかまわない。

> [!TIP]
> **コードを使って図を作成する**
>
> 図12-13 の画像は、PlantUML（PUML）というツールで作ったものです。描画ツールが苦手でも図を作りたい場合は、PUML の Web サイト（<http://plantuml.com>）で使い方を調べてみましょう。

- ユースケースが多い大規模な API では、記述ファイルにユーザーガイドを加えると、長期的には管理が複雑になりうる。記述とユーザーガイドの管理者が同じとは限らず、2つのドキュメントのライフサイクルが同じでないこともある。
- まったく異なるツールやシステムでユーザーガイドを管理するなら、info.contact.url を指定するか、その場所へのリンクを加えることを忘れない。

### 12.2.2 セキュリティを文書化する

- ユーザーガイドでは、「API を実際に呼ぶためにコンシューマが何をする必要があるか」も重要なテーマである。どの API を呼べば振替を始められるかわかっても、セキュリティトークンの取得方法がわからなければ実際には呼べない。
- ユーザーガイドには、開発者として登録し、コンシューマアプリを登録し、トークンを取得する方法を含める。トークンは、利用可能な OAuth フローか、他のセキュリティシステム／フレームワークで取得する（第8章）。
- ここで設計フェーズから再利用できるものはほとんどない（スコープのリストはあまり役に立たない）。
- ただし、ユーザーガイドはどれも似たようなものになるので、既存のリソースは文字どおり山ほどある。コンシューマアプリの登録さえ済めば、OAuth フローでアクセストークンを取得する方法の説明のヒントとして使える。

### 12.2.3 共通の振る舞いや原則の概要を提供する

- ユーザーガイドには、API の共通の振る舞いや原則に関する情報もすべて盛り込める。セキュリティはその1つにすぎない。
- エラー処理の方法（第5章 5.2.3 項）、サポートするデータフォーマットや言語、ページングの処理方法（第6章 6.2.3 項）を説明できる。
- 要するに、ゴールに共通し、API を使いやすくするためにコンシューマへ知らせる価値があるものなら、何でも盛り込むべきである。

### 12.2.4 静的なドキュメント以外も検討する

- このテーマは本書の範囲を完全に超えるが、静的なドキュメント以外にも選択肢があることを知っておいて損はない。
- もっとも称賛される（パブリック）API は、たいてい質の高いリファレンスマニュアルとユーザーガイドを含むすばらしい開発者ポータルを提供しており、そのすべてが完全に動的に作られている。
- たとえば、リファレンスマニュアルに「Try It」（お試し）ボタンがあることもある。クリックすると、設定済みのリクエストで API を実際に呼び出せ、セキュリティ絡みの面倒な設定はすべて開発者ポータルが自動で処理してくれる。
- ユーザーガイドによっては、開発者ポータル内でユースケースを段階的にテストできることもある（例：<https://developer.paypal.com/docs/api/overview/>）。

## 12.3 実装者に適切な情報を提供する

- ここまではコンシューマのための文書化を見てきたが、コンシューマが API を実際に使うには、API が実装されている必要がある。
- 実装担当者には、インターフェイスコントラクトと（できれば）その使い方の詳細な情報が必要だが、それだけでは足りない。内部の仕組みの説明も必要である。

> [!NOTE]
> この後の出来事はフィクションです。実在の人物、故人、既存の組織や過去に存在した組織とはいっさい関係ありません。

### 期待どおりに実装されなかった Banking API

| 問題         | 内容                                                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 残高の表現   | 残高は、値の number と通貨の string を含むオブジェクトとして実装された。$123.45 は 12345（セント単位）、通貨は "C123"（$ を表す内部の通貨コード）だった |
| 残高の鮮度   | 返る残高はリアルタイムではなく、1日1回真夜中に更新される1日単位の残高だった                                                                             |
| エラーの数   | 「Transfer money（振替）」に受取人口座と金額の両方がないとき、エラーフィードバックが知らせるのは1つ目の問題だけだった                                   |
| エラータイプ | 残高不足のエラータイプが、内部エラーコード "0002" だった                                                                                                |
| アクセス制御 | 特定の顧客に紐付いたトークンで `GET /accounts/{accountNumber}` を送ると、その顧客の口座でなくても 404 Not Found ではなく 200 OK が返っていた            |

- 幸い、誰かがテストを思い付いたおかげで、これらの問題が見つかった（第13章）。
- 調査の結果、実装担当の開発者が十分な情報を得ていなかったことがわかった。API のコントラクト、コントラクトをシステムにマッピングする方法、期待されるセキュリティコントロールの情報が十分に提供されていなかった。さらに重要なことに、API のセキュリティ全般の知識も欠けていた。
- そこで、API の記述（OAS ファイル）を図12-15・リスト12-11 のように拡張し、トレーニングとガイダンスを提供したところ、問題はすべて解決した。

#### 実装の情報を拡張した記述（図12-15、リスト12-11）

RESPONSE SCHEMA（`application/json`）の balance は object（Amount）で、口座のデフォルト通貨での残高を表します。そのプロパティは次のように表示されます。

| プロパティ           | 型     | implementation                                                                                                               | 説明                                                                                         |
| -------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| value（required）    | number | `{"description": "The real time balance (not the daily one!)", "source": {"system": "Core Banking", "data": "ZBAL0.RTBAL"}}` | Balance's value using the number of decimal places defined by ISO 4217、Decimal places table |
| currency（required） | string | `{"source": {"system": "Core Banking", "data": "ZBAL0.RTCUR"}}`                                                              | An ISO 4217 code、<https://www.iso.org/iso-4217-currency-codes.html>                         |

OAS ファイルにカスタムプロパティを加えると、次のようになります。

```yaml
properties:
  value:
    description: |
      Balance's value using the number of decimal places as defined
      by ISO 4217
    # 外部ドキュメントへのリンク
    externalDocs:
      description: Decimal places table
      url: https://www.currency-iso.org/en/home/tables/table-a1.html
    type: number
    # 標準パーサーが無視するカスタムプロパティ
    x-implementation:
      description: The real time balance (not the daily one!)
      source:
        system: Core Banking
        data: ZBAL0.RTBAL
  currency:
    description: An ISO 4217 code
    # 説明のないリンク
    externalDocs:
      url: https://www.iso.org/iso-4217-currency-codes.html
    type: string
    example: USD
    x-implementation:
      source:
        system: Core Banking
        data: ZBAL0.RTCUR
```

- データフォーマットの問題は、金額のデータモデルが記述ファイルで十分に説明されていなかったために起きた。value の説明で、小数点以下の桁数が ISO 4217 で定義されたものだと明記していれば、フォーマットの手がかりになっていた。
- currency も同じで、ISO 4217 の3文字のコードであることを明記すべきだった。これらのプロパティには、ISO 4217 の外部ドキュメントへのリンク（externalDocs）を加えている。小数点以下の桁数の表への1つ目のリンクには、ReDoc がリンクのレンダリングに使う説明がある。
- 残高は一般のコンシューマが使うものなので、リアルタイムの残高であることを説明に書く必要はなかった。この情報は、プロバイダ側だけが見られる別の場所に記載する必要がある。
- そこでチーム（設計者と開発者を含む）は、カスタム（ベンダー）拡張 x-implementation でこの情報を OAS ファイルに定義した。データのソース（どのデータがどのシステムにあるか）の詳細も加えた。
- 標準の OAS パーサーは `x-` で始まるプロパティをすべて無視する。x-implementation の名前とフォーマットは完全にカスタムで、このチームが定義したものである。
- ReDoc などのツールはこうしたプロパティのデータを、図12-15 のように JSON オブジェクトとしてレンダリングする。よりヒューマンフレンドリにするには、ツールのカスタマイズが必要である。

この OAS ファイルは、セキュリティコントロールの情報も加えるよう拡張されています（リスト12-12）。

```yaml
paths:
  /accounts/{id}:
    get:
      summary: Get an account
      # 省略
      x-implementation:
        security:
          description: |
            Only accounts belonging to user referenced in security data;
            return a 404 if this is not the case
          source:
            system: security
            location: jwt.sub
          fail: 404
```

- x-implementation には、実行すべきセキュリティコントロール、そのとき使うセキュリティデータ、失敗時に返す HTTP ステータスの説明が含まれる。
- 開発者はこの詳細な実装ドキュメントに加え、セキュリティ対策を理解するためのトレーニングとガイダンスを受けている（第8章）。
- エラーの問題は、コンシューマ向けドキュメントにさらに詳しい情報を加え、エラー処理の指針を説明することで解決した（第5章 5.2 節）。

> [!CAUTION]
> コンシューマ向けのドキュメントで x-implementation の情報を提供してはなりません。この情報は、開発者ポータルに公開する前に OAS ファイルから取り除く必要があります。

#### 実装者に必要な情報

- 実装者に適切なドキュメントを提供する第一歩は、コンシューマ向けの詳細なドキュメント（リファレンスマニュアルとユーザーガイド）を提供することである。人目を引く派手なものでなくてよいが、包括的でなければならない。ただし、それだけでは不十分である。
- 実装者には、**プロバイダの視点に立った**ドキュメント、つまり内部で実際に行われる処理のドキュメントも必要である。

| 情報             | 内容                                                     |
| ---------------- | -------------------------------------------------------- |
| データマッピング | どのデータがどのシステムにあるか                         |
| エラーマッピング | 内部エラーをコンシューマ向けのエラーにどう変換するか     |
| セキュリティ     | セキュリティデータとセキュリティコントロール             |
| 振る舞い         | ビジネス的・技術的な内部規定に基づいて想定された振る舞い |

- この情報は記述ファイルの中で文書化できるが、それは選択肢の1つにすぎない。どう提供するかを決めるのは、設計者と一緒に働く人々である。実装者のドキュメントは、API ドキュメントに加え、一般的なガイダンスとトレーニングで構成される。

## 12.4 進化と終了を文書化する

- 破壊的変更を抑えるための設計と進化の扱い方は第9章 9.1 節のとおりだが、破壊的かどうかにかかわらず、変更は避けて通れない。変更は文書化する必要がある。

### 変更ログ（図12-16）

| 日付       | 内容                                       |
| ---------- | ------------------------------------------ |
| 2018-06-01 | Initial version：List account、Get account |
| 2018-08-14 | Added: Transfer money                      |
| 2019-03-25 | （メニューのみ表示）                       |

- 左のメニューでは、Authentication・Use cases の後に Change log があり、その下に日付ごとのサブメニューが並ぶ。
- 変更ログがあれば、コンシューマは常に新機能を把握できる。何かが非推奨（最悪の場合は廃止）になったとき、コードを書き換える必要があるかもわかる。プロジェクトの他のメンバー全員に、次のバージョンで予定されている変更の概要を提供するのにも役立つ。
- 変更をすべて文書化する（少なくともリストアップする）のに最適なのは誰か。変更をもっともよく知っている、設計した本人である。図12-16 は、Banking API の最近の変更点を説明するごく基本的な**変更ログ**である。
- 変更ログでは、追加・変更・非推奨・廃止された要素を明記する。要素には、データモデル・プロパティ・パラメータ・レスポンス・セキュリティスコープが含まれる。
- この例では、ユースケースと同じく OAS ファイルの info.description を使い、レベル1の「Change log」見出しを加え、バージョンごとにレベル2のセクションを加えている。
- 少なくとも執筆時点では、記述フォーマットは変更ログの記述方法を提案していないが、非推奨の要素を示す手段は提供できる（図12-17）。

### 非推奨の要素を知らせる（図12-17）

- 左のメニューの「List money transfers for admins（管理者の振替リストを取得する）」には取り消し線が引かれている。
- 右のパネルの「List money transfers（振替リストを取得する）」では、QUERY PARAMETERS の t（string）が Deprecated と表示される。t は type（string、transfer type）に置き換えられた。
- AUTHORIZATIONS は BankingAPIScopes（transfer:read、transfer:admin）である。
- 説明によると、セキュリティデータに紐付いたユーザーがアクセスできる振替をリストアップする。顧客は自分が作った振替だけを、管理者ユーザーはすべての振替を見られる。
- OAS ファイルでは、どちらの要素も deprecated フラグが true になっている（リスト12-13、12-14）。

「List money transfers for admins」ゴールの非推奨化は次のとおりです（リスト12-13）。

```yaml
/admin-transfers:
  get:
    summary: List money transfers for admins
    tags:
      - Transfers
    description: Redirects to GET /transfers
    deprecated: true # deprecated フラグ
    responses:
      "200":
        description: Transfers list
        content:
          "application/json":
            schema:
              $ref: "#/components/schemas/TransferList"
```

クエリパラメータ t の非推奨化は次のとおりです（リスト12-14）。

```yaml
/transfers:
  get:
    summary: List money transfers
    # 省略
    parameters:
      - name: t
        in: query
        description: replaced by type
        deprecated: true # パラメータの deprecated フラグ
        schema:
          type: string
      - name: type
        in: query
        description: transfer type
        schema:
          type: string
```

- OAS によれば、deprecated フラグはデータモデルのパラメータ・ゴール・プロパティに適用できる。
- この例では、非推奨の要素の説明で、代わりに使うべき要素を示している。廃止がわかっているなら、いつ廃止されるかも示せる。テキストの代わりに、`x-` カスタムプロパティで非推奨に関する構造化情報を加えてもよい。

#### Sunset ヘッダー（リスト12-15）

- 非推奨の要素は、API レスポンスでメタデータを提供して動的に文書化できることもある。RFC 8594 で定義された Sunset ヘッダーで、特定の時点でリソースが応答しなくなる予定であることをサーバーから告知できる。
- Banking Company が 2019 年8月4日に Banking API のバージョン2をリリースし、すべてのコンシューマに半年以内のコード更新を呼びかけるとする。バージョン1のリソースへの呼び出し（`GET /v1/accounts` など）に次のレスポンスを返せば、2020 年2月5日以降そのリソースが使えなくなることを告知できる。

```http
200 OK
Sunset: Tue, 4 Feb 2020 23:59:59 GMT

{ "items": [] }
```

- 最終章では、API の設計を取り巻くコンテキストをさらに広げる。実際に設計していないものも含め、さまざまな API に設計者として長期的に取り組めるようになる。

## 12.5 まとめ

- API の設計者は、さまざまな種類の API ドキュメントの作成に参加する必要がある。
- 詳細なリファレンスマニュアルの作成はよいことだが、それだけでは不十分で、ユーザーガイドも作る必要がある。
- ユーザーガイドでは、クレデンシャルやトークンの取得方法を含め、API 全体を使うのに必要な情報をすべて提供する。
- ドキュメントの作成時に、OAS などの記述フォーマットを活用すると大きな助けになることがある。
- ユーザーに変更を知らせるには、変更を記録することが重要である。
- ドキュメントの作成は、API の設計をテストするのに役立つ。

### 第12章の参考リンクと補足

| 内容                                    | URL・補足                                                                                                                  |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| スクリーンショットの日本語（訳注）      | 日本語部分は、原書のサンプルコードの OAS ファイルの summary に日本語を加えたもの                                           |
| ReDoc の date と frequency の例（訳注） | 原書のサンプルコードでは、requestBody の example で 2019-03-19 の日付や MONTHLY の値が定義されているので、これらが使われる |
| 優れたドキュメントの例                  | Twilio（<https://www.twilio.com/>）、Stripe（<https://stripe.com/>）                                                       |
| 実装のテスト                            | 第13章 13.3.5 項で改めて説明する                                                                                           |
| RFC 8594（Sunset ヘッダー）             | <https://tools.ietf.org/html/rfc8594>                                                                                      |
