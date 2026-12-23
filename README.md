# PopTask

タスクをバブルで操作し、ボトルで整理する端末保存型のタスク管理アプリです。[公開版](https://synthyyy.github.io/PopTask/)と[バブルラボ](https://synthyyy.github.io/PopTask/physics.html)を GitHub Pages で配信しています。

**2026-12-23 時点の判断** — Windows で Web 部分を開発し、Codemagic の macOS 環境で Capacitor の iOS アプリをビルド・署名する構成は実現可能です。自分の Mac を所有せずに進められます。現在の成果物は PWA です。iOS プロジェクトの生成、署名、TestFlight 実機テスト、App Store 審査は未実施です。

- [別の Windows PC で開発を再開する](#windows)
- [現在の構成とデータ](#current)
- [GitHub と公開の安全対策](#github)
- [PWA を維持しながら iOS 版を作る計画](#ios)
- [Codemagic から TestFlight・App Store へ](#release)
- [互換性の確認項目](#checks)

<a id="windows"></a>
## 別の Windows PC で開発を再開する

### 初めての PC

1. [Git for Windows](https://git-scm.com/downloads/win)、[Python 3](https://www.python.org/downloads/windows/)、Edge または Chrome、任意のエディタを用意します。Python は `py` コマンドを使えるようにします。JavaScript の構文確認には [Node.js の LTS 版](https://nodejs.org/)も使えます。
2. PowerShell を開き、プロジェクトを置く親フォルダーで次を実行します。現在の PWA は依存パッケージのインストールやビルドが不要です。

```powershell
git --version
py -3 --version
git clone https://github.com/synthyyy/PopTask.git
Set-Location PopTask
git status -sb
git remote -v
py -3 -m http.server 8000 --bind 127.0.0.1
```

3. このウィンドウは開いたまま、[ローカル本体](http://127.0.0.1:8000/)と[ローカルのラボ](http://127.0.0.1:8000/physics.html)を開きます。終了は `Ctrl+C` です。HTML の直接起動では Service Worker を検証できません。ポートが使用中なら番号を変更し、URL も合わせます。
4. テスト用タスクの追加、編集、再読み込み、完了、Undo を試します。開発者ツールの Application で Service Worker が有効になった後、オフラインにして再読み込みします。終わったらオンラインに戻します。

公開版とローカル版、異なるホスト名・ポート、別のブラウザープロファイルでは保存領域が分かれます。**Git で引き継げるのはコミットしてプッシュしたファイルです。** 端末内のタスク、履歴、ラボのプリセット、未コミットの作業は移りません。開発には架空のタスクを使ってください。

### PC を切り替えるとき

旧 PC で `git status -sb` と `git diff` を確認し、必要な変更だけを作業ブランチにコミットして `git push -u origin HEAD` で保存します。未追跡ファイル、stash、ローカルだけのブランチは別途点検します。新 PC では初回の clone 後、または既存の PopTask フォルダーで以下を実行します。

```powershell
git status -sb
git fetch origin
git branch -a
git switch main
git pull --ff-only
git log -1 --oneline
```

作業中のブランチがある場合は `git switch ブランチ名` で切り替えます。新 PC にローカルブランチがなければ `git switch --track origin/ブランチ名` で作成します。旧 PC のコミット ID と照合し、同じ起動コマンドで再開します。変更が残っている場合は上書きせず、先に差分を確認してください。

<a id="current"></a>
## 現在の構成とデータ

| ファイル | 主な役割 |
| --- | --- |
| `index.html` | 画面、CSS、スクリプト読み込み、iPhone・iPad 向けの縦向き表示 |
| `app.js` | タスク、ボトル、Canvas 描画、操作、編集、リセット、リマインド、バッジ、更新処理 |
| `bubble-physics.js` | 浮遊、変形、衝突、詰まり解消。本体とラボで共有 |
| `ui.js`、`celebrations.js` | 日本語・英語表示、達成演出 |
| `calendar.js`、`calendar-history.js` | カレンダー表示、実績の集計・永続化 |
| `manifest.webmanifest`、`icon-*.png`、`sw.js` | PWA の起動設定、アイコン、オフラインキャッシュ、更新 |
| `physics.html`、`physics-lab.js` | バブルの比較・調整。ラボの保存は本体設定を変更しません |
| `AGENTS.md`、`.nojekyll` | 開発・公開の運用メモ、Pages での静的配信設定 |

本体は相対パスでローカルの HTML・CSS・JavaScript を読み込みます。タスクの保存用サーバーやアカウント同期はありません。保存形式を変更する前に、以下をまとめて確認します。

| 保存先 | 内容 |
| --- | --- |
| localStorage の `poptask.state.v1` | タスク、ボトル、設定、並び順、Undo、リセット関連の状態 |
| 同キー末尾の `:deck-position`、`:badge-declined` | ボトル列の位置、バッジ許可案内の状態 |
| IndexedDB の `poptask.calendar` | `totals`、`members`、`completed` に保存するカレンダー実績 |
| localStorage の `poptask.physics-lab.v1` | ラボの調整値とプリセット |
| Cache Storage | PWA 配信用ファイルとバッジ件数の予測。タスクのバックアップには使えません |

<a id="github"></a>
## GitHub と公開の安全対策

確認時点で [synthyyy/PopTask](https://github.com/synthyyy/PopTask) は **Public**、既定ブランチは `main`、Pages の配信元は `main` のルートです。`main` のブランチ保護と `.gitignore` は未設定です。README を含め、コミットした内容は公開され得ます。以下の保護策は導入案です。

### 日常の変更と確認

公開リポジトリの clone に認証は不要です。書き込みには自分の GitHub アカウントを使い、2 要素認証を有効化します。HTTPS なら Git Credential Manager のブラウザー認証を使い、トークンを URL に含めません。必要に応じて PC ごとに Git の名前と GitHub の非公開用メールアドレスを設定します。

以下は作業例です。新しい作業は最新の `main` から始めます。

```powershell
git switch -c feature/example
# 編集後に実行
git status --short
git diff
git ls-files '*.js' | ForEach-Object {
    node --check $_
    if ($LASTEXITCODE) { throw "JavaScript check failed in $_" }
}
git diff --check
# 例として本体とキャッシュ番号を変更した場合
git add -- app.js sw.js
git diff --cached
git commit -m "Describe the tested change"
git push -u origin HEAD
```

1. 変更対象だけをステージし、未追跡ファイルも確認します。PWA の配信資産を更新する場合は `sw.js` の `cacheName` の番号を上げ、追加・削除した資産に合わせて `shell` も更新します。README だけなら不要です。
2. Pull Request で差分と動作を確認し、`main` へマージすると Pages が更新されます。GitHub の Actions で公開結果を確認し、公開 URL とホーム画面から起動する既存 PWA の双方で確認します。古い画面が残る場合は入力を終えてアプリを閉じ、オンラインで再起動します。本番のサイトデータを削除するとタスクも失われるおそれがあります。
3. 公開前の安定版にはタグを付けます。障害時は対象コミットを `git revert` で打ち消す変更をレビューします。キャッシュ番号は新しい値に進め、保存データが旧コードでも読めるか確認します。

### iOS 作業を始める前に

- [ブランチ保護](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)で `main` の強制プッシュ・削除を制限し、PR とテストを必須にする案を検討します。個人開発では自分しか承認できない設定を避けます。GitHub と Codemagic のアクセス権は必要なリポジトリに限定します。
- `.gitignore` に `.env`、`.env.*`、`*.p8`、`*.p12`、`*.key`、`*.mobileprovision`、`*.ipa`、`*.xcarchive/`、`node_modules/`、`www/`、`DerivedData/`、`xcuserdata/` などを追加する計画です。Capacitor が生成する除外設定と照合します。追跡済みファイルや過去の履歴には効きません。
- Apple の秘密鍵、証明書のパスワード、トークン、実データの書き出し、個人情報入りの画像を Git、Web 資産、ログに置きません。署名鍵は Codemagic の連携・署名管理機能、その他の秘密は暗号化した環境変数に保管します。復旧用の鍵はアクセス制限した別の保管庫で管理します。配布する JavaScript に埋めた値は利用者から読めます。
- 外部 PR の検証に署名鍵を渡さず、配布処理は確認済みコミットの手動実行か保護されたリリースタグに限定します。漏えい時は[鍵の失効・再発行を優先](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)し、ログ、成果物、履歴への残存を調べます。
- **iOS ファイルを追加する前に Pages の配信対象を分離します。** [GitHub Pages の公開元設定](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)を参考に、GitHub Actions で PWA 用のファイルだけを配信する案が適しています。配信対象を絞っても Public リポジトリのソースは公開されます。非公開にしたい場合は iOS 用リポジトリを分け、共有 Web 資産を特定のコミットから取り込む方法もあります。

<a id="ios"></a>
## PWA を維持しながら iOS 版を作る計画

ここからは未実施の作業です。現在は `package.json`、Capacitor 設定、`ios/`、`codemagic.yaml` がありません。通常の PWA 開発では以下の作業は不要です。

### 共有できる部分と移行時の課題

Canvas 2D の描画、バブルの物理処理、タスク編集、カレンダー、日英表示は、まず [Capacitor の WKWebView](https://capacitorjs.com/docs/ios) で既存コードを再利用する方針です。フレームワーク移行は前提にしません。次の項目は試作段階で確認します。

| 優先度 | 現状と課題 | 対応案・完了条件 |
| --- | --- | --- |
| 最優先 | `index.html` に明示的な `<head>` がなく、iOS では本体を縦向き補正用の iframe に読み込む | [導入要件](https://capacitorjs.com/docs/getting-started)に従って head と body を明示。ネイティブでは向きを iOS 側で設定し、iframe を経由せずトップ画面で本体とプラグインを起動。PWA の縦向き処理は残す |
| 最優先 | PWA は Service Worker と HTTPS の配信 URL を使う | iOS は同梱資産から起動し、PWA 専用の登録、更新時の再読み込み、Cache Storage への依存を分岐。初回から機内モードで起動できることを確認 |
| 最優先 | PWA とアプリの保存領域が異なる | 移行手段を先に PWA へ提供し、両版で件数と履歴を照合。移行完了まで元データを残す |
| 高 | ホーム画面バッジ、日付変更、リセット、リピートはブラウザーの実行状態に依存 | 起動・復帰時の再計算を維持。権限を得た端末で[ローカル通知とバッジ](https://capacitorjs.com/docs/apis/local-notifications)を検証。タスク変更時に予約を更新し、拒否時も利用可能にする |
| 高 | メモや編集シートが Visual Viewport、キーボード、セーフエリアに依存 | WKWebView のリサイズと既存の高さ補正が二重にならないようにし、日本語変換、長押し、スワイプ、復帰時の位置を実機確認 |
| 高 | Web 用アイコンと公開用メタデータしかない | iOS 用アイコン原稿、起動画面、権限の説明、サポート URL、プライバシーポリシーとストア掲載情報を準備 |

特に「アプリを閉じたまま、リセット時刻に通知を表示せずアイコン件数だけ変える」挙動は独立した検証項目です。iOS の[バックグラウンド実行](https://developer.apple.com/documentation/backgroundtasks/choosing-background-strategies-for-your-app)を正確な時刻のタイマーとして扱わず、予約したバッジだけの更新が対象端末で可能かを調べます。表示通知への切り替えは別途判断します。

### 保存データの移行

1. PWA の現行形式を読み取る版番号付きの書き出し・読み込み機能を設計します。タスク、メモ、ボトル ID、次の ID、順序、リピートとリセットの基準日、設定、Undo、IndexedDB の履歴を対象にします。ラボ設定は別扱いにし、通知の許可状態は端末ごとに確認します。
2. 読み込み前に形式、件数、ID の重複、参照先、日付を検証します。既存データのバックアップと上書き確認を設け、失敗時に部分的に置き換わらないようにします。再取り込みで完了履歴やリピートが重複しないことも確認します。
3. ネイティブでは [Preferences](https://capacitorjs.com/docs/apis/preferences) を小さな設定向けに検討し、履歴や大量のデータには SQLite などの永続ストレージを評価します。保存処理を共通の窓口にまとめ、PWA 側の既存キーと DB を維持します。書き出しファイルには個人情報が含まれるため Git に入れません。

### Web 資産を分ける手順案

1. 専用ブランチで Node.js、npm、Capacitor、Xcode の互換性を確認し、採用バージョンを固定します。初回は `npm init -y` で開始し、`@capacitor/core`、`@capacitor/ios`、開発用の `@capacitor/cli` を同じメジャーで導入します。`npx cap init` で表示名と固有の Bundle ID を設定します。
2. [Capacitor 設定](https://capacitorjs.com/docs/config)の `webDir` を専用の `www` にします。将来の `npm run build:ios` で本体 HTML、`ui.js`、`celebrations.js`、`calendar-history.js`、`calendar.js`、`bubble-physics.js`、`app.js`、必要な画像を出力します。プラグインの import を使う場合はバンドルします。リポジトリ全体をコピーせず、ラボ、CI 設定、開発資料、秘密情報は同梱しません。
3. PWA は現行の `/PopTask/`、相対パス、マニフェスト、Service Worker のスコープを維持します。ネイティブの本番設定に GitHub Pages の `server.url` を指定せず、Web 側の変更が審査済みアプリへ直接流れ込まないようにします。
4. 初回のみ `npx cap add ios` でプロジェクトを生成し、macOS 上で構成を確認します。Mac が手元になければ [Codemagic の一時 SSH/VNC 接続](https://docs.codemagic.io/troubleshooting/accessing-builder-machine-via-ssh/)を利用できます。初回の生成結果はビルド終了前に成果物として回収し、Windows で差分を確認してコミットします。
5. `package.json`、`package-lock.json`、Capacitor 設定、ビルドスクリプト、`ios/` のプロジェクト・ソース・必要な依存ロック、`codemagic.yaml` を追跡します。以後は新しい PC でも固定した Node.js と `npm ci` で依存を復元し、[Web 出力後に同期](https://capacitorjs.com/docs/basics/workflow)します。通常ビルドで `ios/` を毎回生成し直さないようにします。

<a id="release"></a>
## Codemagic から TestFlight・App Store へ

Windows では編集、ブラウザーテスト、Git 操作、各サービスの設定を行います。Xcode を使うビルド・署名は Codemagic の macOS 環境で行います。実際のキーボード、通知、データ保持、描画負荷の確認用に iPhone を用意します。

1. **Apple 側の準備** — [Apple Developer Program](https://developer.apple.com/programs/) に登録し、チーム、明示的な App ID、App Store Connect のアプリレコードを用意します。Bundle ID を Capacitor、Xcode、署名設定で一致させます。公開名や ID は登録前に確認します。
2. **CI の接続** — [Codemagic の Capacitor 手順](https://docs.codemagic.io/yaml-quick-start/building-an-ionic-app/)に沿って GitHub リポジトリを接続し、ルートに `codemagic.yaml` を作成します。[Apple の提出要件](https://developer.apple.com/support/upcoming-requirements/)と採用する Capacitor の両方に合う macOS・Xcode・SDK を選びます。まず署名なしのシミュレータービルドで起動を確認します。
3. **署名** — [App Store Connect 連携](https://docs.codemagic.io/yaml-publishing/app-store-connect/)に専用 API キーの Key ID、Issuer ID、秘密鍵を登録します。Apple Distribution 証明書と App Store 用プロビジョニングプロファイルを用意し、対象チームと Bundle ID を照合します。
4. **ビルド** — macOS 上で `npm ci` → 将来用意する `npm run build:ios` → `npx cap sync ios` → 署名設定の適用 → Xcode で Archive → IPA 出力の順に実行します。Swift Package Manager なら通常は `ios/App/App.xcodeproj`、CocoaPods なら `ios/App/App.xcworkspace` を使います。実際の scheme と依存管理方式を確認し、アップロードごとにビルド番号を更新します。
5. **配布と審査** — 署名済み IPA を App Store Connect に送信し、TestFlight で新規インストールと上書き更新を確認します。スクリーンショット、説明、対象年齢、輸出コンプライアンス、審査メモを整え、公開は手動承認から始めます。PWA の通常更新とストアへの提出は別の操作にします。

[App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) の 4.2 を踏まえ、バブル操作、オフライン利用、リマインド、履歴管理など、端末上で提供する価値を審査メモと実際の動作で示します。審査通過は保証されません。[App Privacy](https://developer.apple.com/app-store/app-privacy-details/) は導入 SDK も含めて実際の送信内容を確認し、アプリ内とストアからプライバシーポリシーを参照できるようにします。使用 API に応じて `PrivacyInfo.xcprivacy` と利用理由を確認します。

<a id="checks"></a>
## 互換性の確認項目

| 確認する環境 | 合格の目安 |
| --- | --- |
| Windows のローカル版 | JavaScript 構文エラーなし。追加・編集・削除・Undo、Bubble と List の同期、日英表示が動く |
| 公開 PWA と既存ホーム画面版 | 更新後もタスク・メモ・履歴・ボトル位置が残る。オフライン再起動、縦向き、ラボ、キャッシュ更新が動く |
| iOS 試作版 | 同梱資産だけで起動し、タップ完了・長押し編集・ドラッグ・ボトル出し入れ・メモシート・日本語入力・片手操作を確認できる |
| PWA から iOS への引き継ぎ | 件数・順序・ID・履歴が一致し、再起動や更新後も残る。破損したファイルを読み込んでも元データが残る |
| 日付変更・通知 | 深夜 0 時と設定したリセット時刻を分けて確認。複数日停止後、復帰時のリピート重複がなく、通知許可・拒否の両方で利用できる |

最初の到達点は、既存 PWA の URL と保存データを保ったまま、同じタスク操作ができる iOS 試作版を TestFlight で確認することです。
