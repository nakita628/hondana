---
title: "第4章 API 記述フォーマットを使って API を記述する"
---

この章で扱うテーマは次の2つです。

- API 記述フォーマットとは何か
- OpenAPI Specification で REST API を記述する方法

## 導入：図と表から構造化された記述へ

- ここまでは、ゴールキャンバスの情報から、リソース・アクション・パラメータ・レスポンス・データを、ボックスと矢印の図と表で設計してきた。
- 図や表は、ブレインストーミングや全体像の把握に役立つ。
- しかし、プログラミングインターフェイスとデータを正確に記述するには、API 記述フォーマットのような構造化ツールのほうがシンプルで効率的である。

標準化されたコード形式で API を記述する利点は次のとおりです。

- プロジェクトの関係者全員が、設計を簡単に共有できる。
- フォーマットを知っている人なら簡単に理解でき、API 文書化ツールなど多くのツールでも解釈できる。

**OpenAPI Specification**（OAS）は、よく知られた REST API 記述フォーマットです。
本章では、OAS の基本を通じて、こうしたフォーマットを使うメリットを明らかにします。

## 4.1 API 記述フォーマットとは何か

**API 記述フォーマット**とは、API の記述を目的としたデータフォーマットです。
「商品をカタログに追加する」ゴールを、単純なテキストで記述すると次のようになります（図4-1 相当の例）。

```yaml
/products:
  description: Catalog
  post:
    description: Add product to catalog
    requestBody:
      description: Product
      content:
        application/json:
          schema:
            properties:
              name:
                type: string
                example: Kitchen timer
              price:
                type: number
                example: 12.5
```

```mermaid
flowchart LR
    Design["図と表での設計<br/>カタログ /products に<br/>POST で商品（name, price）を追加"]
    File["API 記述ファイル<br/>（テキストファイル、<br/>マシンリーダブルなデータフォーマット）"]
    Doc["さまざまな利用方法<br/>例：Shopping API の<br/>リファレンスマニュアル"]
    Design -- "API 記述フォーマットで書く" --> File
    File -- "プログラムで読み込んで変換" --> Doc
```

- このテキストファイルは、これまでの表や図と同じ内容をデータで表している。
- `/products` リソースはカタログを表し、商品を追加する POST 操作には name と price を含むリクエストボディ（requestBody）が必要である。
- プロパティのサンプル値など、追加情報も記述できる。
- 単純なテキストエディタですばやく書けるが、もっとも重要なのは**構造化データ**を含むことである。
- そのため、プログラムで読み込んで別の形式に変換できる。基本的な用途は、すべてのゴールを記述したリファレンスドキュメントの生成である。
- ドキュメントを関係者全員で共有すれば、設計の途中でも全体像を把握できる。
- この例は OAS に従って書かれており、これは氷山の一角にすぎない。

### 4.1.1 OAS

- OAS（OpenAPI Specification）は、プログラミング言語に依存しない REST API 記述フォーマットである。
- OpenAPI Initiative（OAI）が推進している。OAI は Linux Foundation の管理下にあるオープンガバナンス機構で、ベンダーに依存しない記述フォーマットの作成・拡張・促進に取り組んでいる。
- OAS はコミュニティ主導のフォーマットで、GitHub リポジトリで誰でもコントリビュートできる。

> [!TIP]
> **OAS と Swagger**
>
> - OAS は以前 **Swagger Specification** と呼ばれていた。2015 年 11 月に OAI に寄贈され、2016 年 1 月に OpenAPI Specification に改名された。
> - Swagger Specification 2.0 が OpenAPI Specification 2.0 になり、本書の執筆時点ではバージョン 3.0 がリリースされている。
> - Swagger Specification は、Tony Tam が Wordnik で API ドキュメントと SDK（Software Development Kit）の生成を自動化するために作ったものである。
> - もとは、コードアノテーション・コードジェネレータ・ドキュメント UI などからなる Swagger API というフレームワークの一部だった。
> - Swagger ブランドは現在も OAS 向けのツールを提供しているため、情報を探すと両方の名前が出てくることがある。

#### 基本的な OAS ドキュメント（図4-2）

「商品を検索する」ゴールを OAS 3.0 で記述すると、次のようになります（YAML 形式）。

```yaml
openapi: "3.0.0"
info:
  title: Shopping API
  version: "1.0"
paths:
  /products:
    description: The products catalog
    get:
      summary: Search for products
      parameters:
        - name: free-query
          description: free query
          in: query
          schema:
            type: string
      responses:
        "200":
          description: products matching free query
          content:
            application/json:
              schema:
                type: array
                items:
                  properties:
                    name:
                      type: string
                    price:
                      type: number
```

| OAS の要素                  | 記述内容                           | 例                                    |
| --------------------------- | ---------------------------------- | ------------------------------------- |
| `openapi`                   | OAS のバージョン                   | 3.0.0                                 |
| `info`                      | API の一般情報（名前・バージョン） | Shopping API、1.0                     |
| `paths`                     | リソース（URL）                    | /products（カタログ）                 |
| HTTP メソッド（`get` など） | 操作。前章のアクションにあたる     | 商品の検索                            |
| `parameters`                | 操作のパラメータ                   | free-query クエリパラメータ           |
| `responses`                 | 操作のレスポンス                   | マッチした商品のリスト（name, price） |

- OAS ドキュメントは YAML でも JSON でも書けるが、自分で書くなら読み書きしやすい YAML がよい。
- REST API 記述フォーマットには、OAS の他に RAML や Blueprint がある。
- 本書が OAS を選んだのは、コミュニティベースで広く使われているからである。
- OAS とそのエコシステムの機能は多く、本書ですべては扱えない。公式ドキュメントや、著者が作った OpenAPI Map を使って学ぶとよい。
- API はワードプロセッサやスプレッドシートでも記述できるが、本書ではお勧めしない。その理由を次に見ていく。

> [!TIP]
> **YAML**
>
> YAML（YAML Ain't Markup Language）は、ヒューマンフレンドリなデータシリアライズフォーマットです。
> JSON と同じく、キーと値のペアでデータを表します。

同じデータを YAML と JSON で書くと、次のようになります。

```yaml
title: Kitchen timer
maker:
  name: Acme
  country: JP
variants:
  - color: red
    stock: 3
  - color: blue
    stock: 0
# YAML ではコメントを書ける
```

```json
{
  "title": "Kitchen timer",
  "maker": {
    "name": "Acme",
    "country": "JP"
  },
  "variants": [
    { "color": "red", "stock": 3 },
    { "color": "blue", "stock": 0 }
  ]
}
```

| 観点             | YAML                       | JSON                       |
| ---------------- | -------------------------- | -------------------------- |
| 名前と値の引用符 | 二重引用符 `""` で囲まない | 囲む                       |
| オブジェクト     | 改行とインデントで表す     | 波かっこ `{}` とコンマ `,` |
| 配列             | ハイフン `-` と改行で表す  | 角かっこ `[]` とコンマ `,` |
| コメント         | ハッシュ記号 `#` で書ける  | 書けない                   |

- 相互の変換は比較的簡単だが、YAML を JSON に変換するとコメントが消える点に注意する。

### 4.1.2 なぜ API 記述フォーマットを使うのか

- ワードプロセッサやスプレッドシートでも API は記述でき、共有も簡単である。
- しかし、バージョン管理、マニュアルの生成、コードの生成、API ツールの設定などは難しい。
- API 記述フォーマットは API のライフサイクル全体で役立つが、特に恩恵が大きいのは設計フェーズである。
- プロバイダだけでなく、コンシューマも恩恵を受ける。

#### コードを書くように API をすらすら記述できる

- OAS ドキュメントはシンプルなテキストファイルなので、Git などのバージョン管理システムにコードと同じように格納できる。
- バージョニングが容易で、設計で繰り返し行う変更を簡単に追跡できる。
- OAS は、リソース・アクション・パラメータ・レスポンスを効率よく記述できる構造になっている。
- データモデルなどの再利用可能なコンポーネントを定義すれば、記述の一部を手間がかかり危険なコピー＆ペーストで複製せずに済む。

#### エディタとツール（図4-3）

| ツール                                    | 特徴                                                                                                                                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Swagger Editor                            | オンラインの OAS エディタ。オートコンプリートやドキュメントの検証ができ、右側のパネルに編集結果が表示される。Model ビューと Example Value ビューでデータ構造を見やすく表示できる。オープンソース |
| Visual Studio Code ＋ Swagger Viewer 拡張 | Swagger UI ベースのプレビューパネルを提供する                                                                                                                                                    |
| Visual Studio Code ＋ openapi-lint 拡張   | オートコンプリートと検証を提供する                                                                                                                                                               |

- オンラインエディタはブラウザだけで使えて便利だが、ファイルの保存や読み込みのたびにダウンロードやコピー＆ペーストが必要になる。
- 著者は VS Code に2つの拡張を入れ、オンラインエディタと同じ体験をファイルを直接操作しながら再現している。
- コードを書かずにプログラミングインターフェイスを記述できる API デザインツールもあり、コラボレーション機能などを持つものもある。
- そうしたツールを使う場合は、使用中の API 記述フォーマットにエクスポートできることを確認しておく。
- それでも OAS ドキュメントの書き方を知っておいて損はなく、いつかカスタムツールを作るときにも役立つ。

#### API ドキュメントの共有と記述は簡単

- OAS ドキュメントは、チームや企業の外の人とも簡単に共有でき、外部からのフィードバックももらえる。
- 一部の人しか知らない内部フォーマットとは違い、OAS は広く採用されており、Swagger Editor や多くの API ツールにインポートできる。
- OAS ドキュメントそのものを読ませたくなければ、API リファレンスマニュアルとしてレンダリングできる。
- レンダリングには Swagger UI や ReDoc（図4-4）などのオープンソースツールを使える。生成されたドキュメントには、すべてのリソースとアクションが含まれる。
- OAS を使ったドキュメント作成の高度な使い方は第12章で扱う。

#### コードの生成などにも利用できる

- API 記述から、実装のスケルトンコードを部分的に生成でき、実際に動くモックアップにも使える。
- コンシューマも、マシンリーダブルな API ドキュメントから、API を呼び出すコードを生成できる。
- テストツールやセキュリティツールなど、多くの API 関連ツールでも使える。
- たとえば、ほとんどの **API ゲートウェイソリューション**（API の公開と保護を担うプロキシ）は、OAS ドキュメントなどの API 記述ファイルで設定できる。

> [!TIP]
> OAS ベースのさまざまなツールは、OpenAPI.Tools の Web サイト（<https://openapi.tools/>）で探せます。

- これらの例だけでも、API 記述フォーマットがワードプロセッサやスプレッドシートよりはるかに効率的なことがわかる。OAS ドキュメントには他にもさまざまな用途がある。

### 4.1.3 API 記述フォーマットはどのようなときに使うのか

API 記述フォーマットは、適切なタイミングで使う必要があります（図4-5）。

| 設計の段階                         | API 記述フォーマットを使うか | 理由                                                                                         |
| ---------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------- |
| ゴールの特定                       | 確実に今ではない             | API が何をするかを明確にしないまま、プログラミングインターフェイスの設計に進むのは無謀である |
| リソース（コンセプト）の特定       | まだ                         | リソースの特定は第一歩だが、まだ実際のプログラミングインターフェイスは扱っていない           |
| プログラム可能な表現とデータの設計 | このタイミング               | パス・HTTP メソッド・パラメータ・レスポンス・データ構造を記述する                            |

- REST API なら、リソースのパスを設計し、HTTP メソッドを選ぶときに OAS を使い始められる。
- まずはそれだけを含む最小限のドキュメントを作り、その後でデータを記述して完成させる。
- 表や矢印やボックスを描くより、はるかに単純で効率がよい。
- ただし、関係者全員が OAS のようなコード形式に慣れているとは限らないため、ヒューマンフレンドリに表現する方法を常に用意しておく。

## 4.2 API のリソースとアクションを OAS で記述する

第3章で特定したリソースとアクション、パスと HTTP メソッドを、OAS ドキュメントで記述します（図4-6）。

```mermaid
flowchart LR
    Goals["API のゴール<br/>・商品を追加する<br/>・フリークエリを使って<br/>カタログ内の商品を検索する"]
    Design["リソースとアクション、<br/>パス（URL）と HTTP メソッド<br/>・追加：POST /products<br/>・検索：GET /products"]
    Oas["OAS ドキュメント<br/>（標準化・構造化された API の記述）"]
    Goals --> Design --> Oas
```

- 第3章ではボックスと矢印で表したが、OAS ならより構造化された形で表現できる。
- 完成したドキュメントは元の図とまったく同じ情報を、構造化データとして含む。

### 4.2.1 OAS ドキュメントを作成する

最小限ながら有効な OAS ドキュメントは次のとおりです（リスト4-1 相当）。

```yaml
# 使用する OAS のバージョン
openapi: "3.0.0"
# API の名前とバージョン
info:
  title: Shopping API
  version: "1.0"
# まだリソースはない
paths: {}
```

- OAS の構造はバージョンごとに異なりうるため、パーサーは `openapi` のバージョンに合わせて解析する。
- `openapi` と `info.version` は、どちらも引用符で囲む必要がある。囲まないと数値と見なされ、文字列を期待する検証が失敗する。
- `paths` はこの API のリソースを指定するプロパティで、ないとパーサーエラーになる。
- ここでは値を `{}`（YAML の空のオブジェクト）にしている。`info` のように中身がある場合、波かっこは不要である。

### 4.2.2 リソースを記述する

- 「商品を検索する」「商品をカタログに追加する」では、カタログリソースを `/products` で表すことにした（図4-7）。
- `paths` に `/products` を追加し、空の波かっこは削除する。
- `description` で、リソースが何であるかも記述する（リスト4-2 相当）。

```yaml
openapi: "3.0.0"
info:
  title: Shopping API
  version: "1.0"
paths:
  # リソースのパス
  /products:
    # リソースの説明
    description: The products catalog
```

- `description` は必須でないものの、リソースの説明があれば API のライフサイクル全体で役立つ。
- コードに JavaDoc・PHPDoc・JSDoc などのコメントがあると読む人に歓迎されるのと同じである。
- API は他の人が使うものなので、ドキュメントとしての可能性を引き出すことが非常に重要である。
- ゴールキャンバスやリソースの特定といった以前の作業と、プログラム可能な表現との結び付きを保つと、設計を共有する人の理解にも役立つ（`/products` がカタログだと誰にでも明白とは限らない）。
- OAS ドキュメントのリソースは、アクションを含んでいないと有効にならない。

### 4.2.3 リソースのアクションを記述する

- 第3章 3.2 節で特定した各ゴールの HTTP メソッドと、テキストで書いた入力・出力を、OAS ドキュメントに記述する（図4-8）。
- まず、検索アクション（GET）を `/products` に追加する。

```yaml
paths:
  /products:
    description: The products catalog
    get:
```

#### 検索アクションに説明とレスポンスを付ける

- 検索アクションは、`/products` に GET を使い、free-query パラメータを受け取って、マッチした商品を返す。
- `summary` にアクションの短い説明、`description` に詳しい説明を書く。
- `summary` には、ゴールキャンバスで定義したゴールをそのまま使えることが多い。
- `description` を複数行にするときは、YAML の機能で先頭にパイプ記号 `|` を付ける。
- OAS では、`responses` にレスポンスを1つ以上記述しなければならない。
- ここではまず、HTTP ステータス 200 OK を表す `"200"` レスポンスだけを簡単に記述する。

#### カタログへの追加アクションを加える（図4-9）

- 商品の追加は POST で表し、商品情報を受け取って、カタログに追加された商品を返す。
- 追加の方法は検索のときとまったく同じで、`post` を `/products` の中に追加する。

ここまでの OAS ドキュメントは次のとおりです（リスト4-3〜4-5 相当）。

```yaml
openapi: "3.0.0"
info:
  title: Shopping API
  version: "1.0"
paths:
  /products:
    description: The products catalog
    # 検索アクション
    get:
      summary: Search for products
      description: |
        Search for products in catalog
        using a free query parameter
      responses:
        # 200 OK のレスポンス
        "200":
          description: |
            Products matching free query parameter
    # 追加アクション
    post:
      summary: Add product
      description: |
        Add product (described in product info
        parameter) to catalog
      responses:
        "200":
          description: |
            Product added to catalog
```

| プロパティ                 | 役割                                                                      |
| -------------------------- | ------------------------------------------------------------------------- |
| `get`／`post`              | アクションの HTTP メソッド                                                |
| `summary`                  | アクションの短い説明                                                      |
| `description`              | アクションの長い説明                                                      |
| `responses`                | アクションのレスポンスのリスト（1つ以上が必須）                           |
| `"200"`                    | HTTP ステータス 200 OK のレスポンス。すべて問題なく処理されたことを伝える |
| レスポンスの `description` | レスポンスの説明（必須）                                                  |

- 各レスポンスは HTTP ステータスコードで識別され、`description` を含む必要がある。
- `"200"` を引用符で囲むのは、YAML のプロパティ名を文字列にする必要があり、200 のままでは数値になるためである。
- 有効なレスポンスとステータスコードは、第5章で詳しく扱う。
- `/products` にアクションを追加した時点で、OAS ドキュメントは有効になる。
- summary・description・responses を読めば、各アクションが何をするかを誰でも理解できる。
- このドキュメントの情報は、第3章 3.2 節で特定した情報と同じである（図4-10）。

| 元の図の要素         | OAS ドキュメントでの位置                     |
| -------------------- | -------------------------------------------- |
| カタログ `/products` | `paths` の `/products` と `description`      |
| 検索 GET             | `get`                                        |
| フリークエリ         | `get` の `description`                       |
| マッチした商品       | `get` の `"200"` レスポンスの `description`  |
| 追加 POST            | `post`                                       |
| 商品情報             | `post` の `description`                      |
| 追加された商品       | `post` の `"200"` レスポンスの `description` |

- まだ完成していないが、リソースのパスと HTTP メソッドが形式的かつ構造的に記述されている。
- `description` のおかげで、どのゴールがどのアクションに対応し、どう機能するかも判断できる。
- ただし、入力と出力は大まかに説明しているだけなので、前章で詳細に設計した入力と出力を記述して完成させる。

## 4.3 OAS と JSON Schema を使って API データを記述する

- 第3章 3.3 節では、パラメータとレスポンスを、データの構成とプロパティの定義まで含めて完全に定義した。
- これらの図と表を、詳細な OAS ドキュメントに変換する（図4-11）。

```mermaid
flowchart LR
    Design["パラメータ・レスポンス・データの説明<br/>（free-query、商品の配列、<br/>プロパティの表）"]
    subgraph Oas["OAS ドキュメント（API の詳細な記述）"]
        Schema["JSON スキーマ<br/>（JSON Schema 仕様に基づくデータの記述）"]
    end
    Design --> Oas
```

- OAS では、クエリパラメータ・ボディパラメータ・レスポンスボディなど、すべてのデータを **JSON Schema** 仕様に従って記述する。
- JSON Schema の目的は、人と機械が明確に理解できる方法でデータフォーマットを記述することである。
- JSON **スキーマ**（JSON Schema に基づくデータ表現）に対して、JSON ドキュメントを検証もできる。
- JSON Schema は、OAS とは無関係に、あらゆる JSON データの記述と検証に使える。

> [!NOTE]
> OAS が採用しているのは JSON Schema のサブセットで、すべての機能を使うわけではありません。
> また、このサブセットには OAS 固有の機能が追加されています。

| 表記          | 指すもの                       |
| ------------- | ------------------------------ |
| JSON Schema   | JSON Schema 仕様               |
| JSON スキーマ | 実際のスキーマ（データの記述） |

### 4.3.1 クエリパラメータを記述する

- 商品を検索するには、商品を説明する free-query パラメータを指定する（図4-12）。
- コンシューマは `GET /products?free-query={freeQuery}`（例：`GET /products?free-query=book`）を送る。
- ボディ以外のパラメータは、アクションの `parameters` プロパティに記述する（リスト4-6、4-7 相当）。

```yaml
paths:
  /products:
    get:
      summary: Search for products
      description: |
        Search for products in catalog
        using a free query parameter
      # アクションのパラメータ（ボディ以外）
      parameters:
        - name: free-query # パスに現れる名前
          description: | # パラメータの説明
            A product's name, reference, or
            partial description
          in: query # パラメータの場所
          required: false # 必須かどうか
          schema: # データ構造の記述
            type: string # 型は文字列
      responses:
        "200":
          description: |
            Products matching free query parameter
```

| プロパティ    | 必須       | 内容                                                                               |
| ------------- | ---------- | ---------------------------------------------------------------------------------- |
| `name`        | 必須       | パスに表示される名前（`/products?free-query={freeQuery}`）                         |
| `in`          | 必須       | パラメータの場所。`query` ならパスの疑問符 `?` の後に配置される                    |
| `schema`      | 必須       | データ構造。ここでは型が string であることだけを指定                               |
| `required`    | オプション | 必須かどうか                                                                       |
| `description` | オプション | 追加情報。ここでは値が商品の名前・参照番号・部分的な説明のいずれかであることを示す |

- `parameters` はリスト（配列）で、YAML では各要素をマイナス記号 `-` で始める。
- 少なくとも `name`・`in`・`schema` の3つが必要で、この例ではオプションの `required` と `description` も含めている。
- `required` を指定しない場合のデフォルトは false（オプション）である。
- 必須でなくても `required: false` を明示すると、必須にすべきかを検討済みであることが明確になる。

> [!TIP]
> `description` はオプションですが、常に指定することをお勧めします。
> パラメータの名前だけでは、何が期待されるのかを説明するのに不十分です。

- `schema` に記述するデータ構造は JSON スキーマである。
- API のデータには、単純な string のクエリパラメータから、ボディパラメータやレスポンスの複雑な構造まで含まれる。

### 4.3.2 JSON Schema を使ってデータを記述する

第3章 3.3.1 項で設計した商品を、JSON Schema で段階的に記述していきます。

#### ステップ1：基本的なオブジェクト（図4-13、リスト4-8 相当）

| 名前      | 型     |
| --------- | ------ |
| reference | string |
| name      | string |
| price     | number |

```yaml
type: object # このスキーマはオブジェクトを表す
properties: # オブジェクトが持つプロパティ
  reference: # プロパティの名前
    type: string # プロパティの型
  name:
    type: string
  price:
    type: number
```

- クエリパラメータでは `type: string` だけだったが、商品は `object` 型で、プロパティを名前と型で列挙する。

#### ステップ2：必須プロパティ（図4-14、リスト4-9 相当）

| 名前        | 型     | 必須 |
| ----------- | ------ | ---- |
| reference   | string | yes  |
| name        | string | yes  |
| price       | number | yes  |
| description | string | no   |

```yaml
type: object
required: # 必須プロパティのリスト
  - reference
  - name
  - price
properties:
  reference:
    type: string
  name:
    type: string
  price:
    type: number
  description: # required にないのでオプション
    type: string
```

- `required` リストに名前があるプロパティは必須、ないプロパティはすべてオプションと見なされる。

#### ステップ3：説明と例（リスト4-10 相当）

- プロパティ名だけでは特性を十分に説明できないため、`description` と `example` を加える。
- JSON Schema にも、OAS と同様の便利な文書化機能がある。

```yaml
type: object
description: A product # オブジェクトの説明
required:
  - reference
  - name
  - price
properties:
  reference:
    type: string
    description: Product's unique identifier # プロパティの説明
    example: P-0042 # 値の例
  name:
    type: string
    example: Kitchen timer
  price:
    type: number
    example: 12.5
  description:
    type: string
    example: A simple timer for cooking
```

#### ステップ4：複合プロパティ（図4-15、リスト4-11 相当）

商品には、リテラル（文字列や数値）だけでなく、supplier という複合プロパティもありました。

| 名前               | 型     | 必須 | 説明                         |
| ------------------ | ------ | ---- | ---------------------------- |
| reference          | string | yes  | Product's unique identifier  |
| name               | string | yes  | -                            |
| price              | number | yes  | -                            |
| description        | string | no   | -                            |
| supplier           | object | yes  | -                            |
| supplier.reference | string | yes  | Supplier's unique identifier |
| supplier.name      | string | yes  | -                            |

```yaml
type: object
description: A product
required:
  - reference
  - name
  - price
  - supplier # supplier は必須
properties:
  reference:
    type: string
    description: Product's unique identifier
    example: P-0042
  name:
    type: string
    example: Kitchen timer
  price:
    type: number
    example: 12.5
  description:
    type: string
    example: A simple timer for cooking
  supplier: # オブジェクト型のプロパティ
    type: object
    description: Product's supplier
    required: # supplier の必須プロパティ
      - reference
      - name
    properties: # supplier のプロパティ
      reference:
        type: string
        description: Supplier's unique identifier
        example: SUP-01
      name:
        type: string
        example: Acme Kitchenware
```

- `supplier` を `properties` に追加して `type: object` にし、説明と必須プロパティ（reference・name）を指定する。
- `supplier` 自身もスキーマの `required` リストに追加する。
- このように JSON Schema を使えば、どんなデータ構造でも簡単に記述できる。
- さらに詳しく知りたい場合は、OAS の Schema Object の説明と、JSON Schema Specification を読むとよい。
- 次は、商品を検索するアクションのレスポンスを記述する。

### 4.3.3 レスポンスを記述する

- `GET /products?free-query={freeQuery}` は 200 OK を返し、そのボディには商品の配列が含まれる（図4-16）。
- レスポンスのボディに配置されるデータは、`content` プロパティで定義する（リスト4-12 相当）。
- `content` には、ボディのドキュメントのメディアタイプ（MIME タイプ）を指定する。ここでは JSON を返すので `application/json` である。
- 商品の配列は `array` 型で記述し、配列の要素のスキーマは `items` で指定する（リスト4-13 相当）。

```yaml
paths:
  /products:
    get:
      summary: Search for products
      description: |
        Search for products in catalog
        using a free query parameter
      parameters:
        - name: free-query
          in: query
          schema:
            type: string
      responses:
        "200":
          description: Products matching free query parameter
          content: # レスポンスのボディ
            application/json: # ボディのメディアタイプ
              schema: # ボディの JSON スキーマ
                type: array # 配列を返す
                description: Array of products
                items: # 配列の要素のスキーマ
                  type: object
                  description: A product
                  required:
                    - reference
                    - name
                    - price
                    - supplier
                  properties:
                    reference:
                      description: unique ID identifying a product
                      type: string
                    name:
                      type: string
                    price:
                      description: in USD
                      type: number
                    description:
                      type: string
                    supplier:
                      type: object
                      description: Product's supplier
                      required:
                        - reference
                        - name
                      properties:
                        reference:
                          type: string
                        name:
                          type: string
```

このスキーマに対応するレスポンスのボディは、たとえば次のようになります（リスト4-14 相当）。

```json
[
  {
    "reference": "P-0042",
    "name": "Kitchen timer",
    "price": 12.5,
    "supplier": { "reference": "SUP-01", "name": "Acme Kitchenware" }
  },
  {
    "reference": "P-0043",
    "name": "Measuring cup",
    "price": 7.25,
    "supplier": { "reference": "SUP-02", "name": "Bright Home" }
  }
]
```

- レスポンスのデータの記述はとても簡単で、ボディパラメータも同じように記述できる。

### 4.3.4 ボディパラメータを記述する

- 商品をカタログに追加するには、リクエストのボディで商品情報を提供する（図4-17）。
- ボディパラメータは `requestBody` プロパティに記述する（リスト4-15、4-16 相当）。
- レスポンスと同じく、メディアタイプ（`application/json`）を持ち、内容を JSON Schema で記述する。

```yaml
paths:
  /products:
    post:
      summary: Add product
      description: Add product to catalog
      requestBody: # ボディパラメータの定義
        description: Product's information
        content:
          application/json: # ボディのメディアタイプ
            schema: # ボディのスキーマ
              required:
                - name
                - price
                - supplierReference
              properties:
                name:
                  type: string
                price:
                  type: number
                description:
                  type: string
                supplierReference:
                  type: string
      responses:
        "200":
          description: Product added to catalog
```

- 第3章で設計したとおり、カタログへの追加に必要不可欠なのは name・price・supplierReference の3つで、description はオプションである。

このスキーマに対応する商品情報は、たとえば次のようになります（リスト4-17 相当）。

```json
{
  "name": "Kitchen timer",
  "price": 12.5,
  "supplierReference": "SUP-01"
}
```

- リクエストとレスポンスのボディは同じ方法で記述できるので、簡単である。
- やり方が統一されていることは設計の基本原則であり、ドアから API 記述フォーマットまで、あらゆるものをユーザーフレンドリにする。この点は第6章で詳しく扱う。
- 追加アクションのレスポンスを記述すれば、カタログリソースの記述は完成する。
- ただし、検索と追加はどちらも商品を返すため、このままでは商品の JSON スキーマを複製することになる。

## 4.4 OAS を使って API を効率よく記述する

プログラミング言語と同じく、API 記述フォーマットも文書化機能を詳しく知っておくと役立ちます。
OAS ドキュメントを書くときに知っておくべき基本は、次の2つです。

- JSON スキーマ・パラメータ・レスポンスなどのコンポーネントを再利用する方法
- パスパラメータを効率よく定義する方法

### 4.4.1 コンポーネントを再利用する

- 同じことを2回記述するのは避けたい。
- OAS では、スキーマ・パラメータ・レスポンスなどを再利用可能なコンポーネントとして定義し、必要な場所で**参照**できる（図4-18）。

#### 再利用可能なスキーマを宣言する（リスト4-18 相当）

- 再利用可能なコンポーネントは、OAS ドキュメントのルートにある `components` セクションで記述する。
- 再利用可能なスキーマは、その中の `schemas` に、スキーマの名前をプロパティとして定義する。

```yaml
openapi: "3.0.0"
info:
  title: Shopping API
  version: "1.0"
components: # 再利用可能なコンポーネント
  schemas: # 再利用可能なスキーマ
    product: # スキーマの名前
      type: object # ここから先は JSON Schema
      description: A product
      required:
        - reference
        - name
        - price
        - supplier
      properties:
        reference:
          description: unique ID identifying a product
          type: string
        name:
          type: string
        price:
          description: in USD
          type: number
        description:
          type: string
        supplier:
          type: object
          description: Product's supplier
          required:
            - reference
            - name
          properties:
            reference:
              type: string
            name:
              type: string
paths:
  # 省略
```

#### JSON 参照で使う（図4-19）

- 定義済みのスキーマには、**JSON 参照**でアクセスする。JSON 参照は `$ref` という名前のプロパティで、値は URL である。
- URL は、同じドキュメント内のコンポーネントも、他のドキュメントのコンポーネントも指せる。
- ローカルのコンポーネントを参照する場合は、`#` から始まる部分的なパスだけのローカル URL を指定する。

| JSON 参照                              | 指す場所                  |
| -------------------------------------- | ------------------------- |
| `$ref: "#/components"`                 | `components`              |
| `$ref: "#/components/schemas"`         | `components` の `schemas` |
| `$ref: "#/components/schemas/product"` | `schemas` の `product`    |

追加と検索のレスポンスで参照を使うと、次のようになります（リスト4-19、4-20 相当）。

```yaml
paths:
  /products:
    get:
      summary: Search for products
      responses:
        "200":
          description: Products matching free query
          content:
            application/json:
              schema:
                type: array # 配列
                items: # 要素のスキーマ
                  $ref: "#/components/schemas/product"
    post:
      summary: Add product
      description: Add product to catalog
      responses:
        "200":
          description: Product added to catalog
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/product" # 定義済みのスキーマを参照
```

- 追加アクションは作成された商品を返すので、スキーマを `$ref` で置き換えるだけでよい。
- 検索アクションは商品の配列を返すので、`type: array` はそのままにし、`items` を `$ref` で置き換える。
- このように、インラインの定義と定義済みのコンポーネントを組み合わせられる。必要なら、複数のコンポーネントを参照してもよい。
- これで、`/products` とその2つのアクション（get・post）からなるカタログリソースが、完全かつ効率的に記述できた。
- 残る1つは、可変のパスでリソースを記述する方法である。

### 4.4.2 パスパラメータを記述する

商品リソースは、可変のパス `/products/{productId}` で識別されます（図4-20）。

```mermaid
flowchart LR
    Product["商品<br/>/products/{productId}"]
    Product --- Get{{"取得 GET<br/>→ 商品 ①"}}
    Product --- Delete{{"削除 DELETE"}}
    Product --- Patch{{"更新 PATCH<br/>商品情報 ② → 商品 ①"}}
    Product --- Put{{"置換 PUT<br/>商品情報 ② → 商品 ①"}}
```

- 取得・更新・置換は同じレスポンス（商品、①）を返し、更新と置換は同じパラメータ（商品情報のボディパラメータ、②）を使う。
- `/products/{productId}` の `productId` のような変数を**パスパラメータ**と呼ぶ。
- クエリパラメータと同じく、アクションレベルでパラメータを定義できる。商品の削除なら次のようになる（リスト4-21 相当）。

```yaml
paths:
  /products:
    # 省略
  /products/{productId}: # 商品リソースのパス（パラメータ付き）
    description: A product
    delete: # 商品を削除するアクション
      summary: Delete a product
      parameters:
        - name: productId # パスパラメータの名前
          in: path # パスに配置される
          required: true # 必須
          description: Product's reference
          schema:
            type: string
```

- パスに `/products/{productId}` を追加する。パスパラメータは波かっこで囲む。
- `delete` の `parameters` に、他のパラメータと同じく `name`・`in`・`schema` を定義する。
- `name` は、波かっこで囲んだ名前（productId）と一致させる。`in` は `path`、型は string である。
- パスパラメータは、`required: true` で必須にしないとパーサーエラーになる。

#### 再利用可能なパラメータ（リスト4-22、4-23 相当）

- 更新（PATCH）と置換（PUT）でも同じパスパラメータを書くと、アクションごとに記述を繰り返すことになる。
- スキーマと同じく、パラメータも `components` の `parameters` に再利用可能なコンポーネントとして定義できる。

```yaml
components:
  parameters: # 再利用可能なパラメータ
    productId: # パラメータの名前
      name: productId
      in: path
      required: true
      description: Product's reference
      schema:
        type: string
paths:
  /products/{productId}:
    delete:
      parameters:
        - $ref: "#/components/parameters/productId" # 定義済みのパラメータを参照
    put:
      parameters:
        - $ref: "#/components/parameters/productId"
    patch:
      parameters:
        - $ref: "#/components/parameters/productId"
```

- 同じパラメータを3回定義する代わりに、1回だけ定義して `$ref` で3か所から参照できる。

#### リソースレベルのパラメータ（リスト4-24 相当）

- 厳密に言えば、productId はアクションのパラメータではなく、リソースのパラメータである。
- OAS では、パスの直下にも `parameters` を書け、構造はアクションレベルと同じである。
- リソースレベルで定義したパラメータは、そのリソースのすべてのアクションに適用される。

```yaml
components:
  parameters:
    productId:
      # 省略
paths:
  /products/{productId}:
    parameters: # リソースレベルのパラメータ
      - $ref: "#/components/parameters/productId"
    delete: # パスパラメータの定義は不要
      summary: Delete a product
    put: # パスパラメータの定義は不要
      summary: Replace a product
    patch: # パスパラメータの定義は不要
      summary: Update a product
```

| パラメータの定義方法                           | 記述量 | 特徴                                      |
| ---------------------------------------------- | ------ | ----------------------------------------- |
| アクションごとにインラインで定義               | 多い   | 同じ記述を繰り返す                        |
| `components` に定義してアクションごとに `$ref` | 中     | 定義は1回だが、参照をアクションごとに書く |
| `components` に定義してリソースレベルで `$ref` | 少ない | すべてのアクションに一度で適用される      |

- これで商品リソースのアクションも記述できるが、より重要なのは、基本的な REST API を形式的に記述し、関係者全員と共有できるようになったことである。
- OAS の公式ドキュメントや OpenAPI Map で、他の機能も試してみるとよい。

#### 第1部のまとめ

第1部を通じて、API の基本的な設計スキルとして次の知識を得ました。

- API とは何か
- コンシューマの視点に立って API のゴールを特定する方法
- API のゴールをプログラム可能な表現に置き換える方法
- そのプログラム可能な表現を OAS に従って形式的に記述する方法

## 4.5 まとめ

- API 記述フォーマットは、プログラミングインターフェイスを記述して共有するための、シンプルで構造化された手法である。
- API 記述ドキュメントはマシンリーダブルで、API リファレンスドキュメントの生成など、さまざまに利用できる。
- API 記述フォーマットを使うのは、プログラム可能な表現とデータを設計するときであり、それより前の段階では使わない。
- 文書化機能を常に活用し、できる限り再利用可能なコンポーネントを定義するなど、効率よく使えるよう機能を詳しく調べる。

### 第4章の参考リンク

| 内容                                              | URL                                                                        |
| ------------------------------------------------- | -------------------------------------------------------------------------- |
| OpenAPI Initiative                                | <https://www.openapis.org>                                                 |
| OAS の GitHub リポジトリ                          | <https://github.com/OAI/OpenAPI-Specification>                             |
| OAS の各バージョンの仕様                          | <https://github.com/OAI/OpenAPI-Specification/tree/master/versions>        |
| Wordnik（オンライン英語辞書を提供する非営利団体） | <https://www.wordnik.com/>                                                 |
| OpenAPI Map                                       | <https://openapi-map.apihandyman.io/>                                      |
| YAML                                              | <https://yaml.org/>                                                        |
| Swagger Editor                                    | <http://editor.swagger.io/>                                                |
| Swagger Editor のソースコード                     | <https://github.com/swagger-api/swagger-editor>                            |
| Swagger Viewer（VS Code 拡張）                    | <https://marketplace.visualstudio.com/items?itemName=Arjun.swagger-viewer> |
| Swagger UI                                        | <https://github.com/swagger-api/swagger-ui>                                |
| ReDoc                                             | <https://github.com/Rebilly/ReDoc>                                         |
| JSON Schema                                       | <http://json-schema.org/>                                                  |
| JSON Schema Specification                         | <http://json-schema.org/specification.html>                                |
| OpenAPI.Tools                                     | <https://openapi.tools/>                                                   |
