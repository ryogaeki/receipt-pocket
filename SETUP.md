# Receipt Pocket の設定

## Gemini APIキーを作る

1. [Google AI StudioのAPIキー画面](https://aistudio.google.com/apikey)をブラウザで開きます。
2. 自分のGoogleアカウントでログインし、初回は利用規約を確認します。
3. APIキーを作成します。初めてなら、デフォルトのプロジェクト・キーが作成される場合もあります。既存アカウントはプロジェクトの選択・インポートが必要な場合があります。
4. 無料で試す場合は、そのプロジェクトが無料枠を利用できるか確認してください。有料課金の有効化はアプリの必須手順ではありません。
5. 作成したキーをコピーします。他人やGitHub、チャットに貼り付ける必要はありません。
6. Receipt Pocketの「設定 → Gemini APIキー」に貼り付け、「設定を適用」を押します。

設定後、写真を選んで「この写真を読み取る」を押すと実際のAPI通信を行います。「設定を適用」だけでは通信しないため、利用できるキーかどうかは読み取り時に確認されます。

キーの作成画面の名称はGoogle側で変わる場合があります。[公式のAPIキー案内](https://ai.google.dev/gemini-api/docs/api-key)を参照してください。

## うまく読み取れないとき

- **キー・権限のエラー**：キーとプロジェクト、Generative Language APIの制限を確認します。
- **上限のエラー（429）**：回数・処理量・日次枠のいずれかに達しています。AI Studioの上限を確認し、時間をおいて試します。アプリは自動購入しません。
- **モデルのエラー（404）**：設定で利用可能な別モデルを選びます。無料枠の有無も確認してください。
- **写真を開けない**：JPEG/PNG/WebPに変換します。1枚30MB以下にしてください。
- **文字を読み違える**：影や折れを避け、レシート全体を正面から明るく撮ります。
- **総額が合わない**：数量を掛けた行金額、商品値引き、クーポン、外税を確認します。税込レシートの内税参考額を別に追加すると二重計上になります。
- **スマホのカメラが開かない**：HTTPSの公開URLから開き、カメラへのアクセスを許可します。「写真を選ぶ」から撮影済みの写真も使えます。

## GitHubで初めて公開する

公開設定はGitHubアカウントの所有者で行います。アプリ内の個人データとキーはリポジトリへpushされません。

1. GitHubで `receipt-pocket` という空のリポジトリを作成します。無料のGitHub Pagesを使う場合は公開リポジトリを選びます。
2. ローカルの `/home/wsl/projects/apps/receipt-pocket` をそのリポジトリへpushします。
3. GitHubのリポジトリで **Settings → Pages** を開きます。
4. **Build and deployment → Source** に **GitHub Actions** を指定します。
5. **Actions** タブで **Test and publish Receipt Pocket** を開き、必要なら **Run workflow** を押します。
6. ワークフローが成功したら、Pagesの画面に表示された公開URLを開きます。

作成先を `ryogaeki/receipt-pocket` とした場合の、SSH認証を使うpushの例です。

```bash
cd /home/wsl/projects/apps/receipt-pocket
git remote add origin git@github.com:ryogaeki/receipt-pocket.git
git push -u origin main
```

originが設定済みの場合、追加操作は不要です。すでに別のリポジトリがある場合は、URLを確認してから使用してください。

## ホーム画面へ追加

iPhoneのSafariで公開URLを開き、共有メニューから「ホーム画面に追加」を選択します。写真の読み取りにはインターネット接続が必要です。

## バックアップと移行

「設定・データ管理 → JSON保存」で明細をファイルに保存します。別の端末では「JSON復元」からそのファイルを選びます。JSON/CSVに写真・APIキーは含みません。写真の原本が必要な場合は、撮影した写真を端末側でも保存してください。
