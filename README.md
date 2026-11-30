# CoS ボード

CoS の台帳・報告と Herdr の状態を読み、今どのタスクが何を待っているかを表示するローカルのボードです。

Node.js 24 以上が必要です。依存パッケージやビルドはなく、`npm install` は不要です。

## 起動

ふだんは裏で起動します。CoS を立ち上げる `cos-up` もこれを呼ぶので、`cos-up` を使っていれば手で起動する必要はありません。

```sh
bin/cos-board-up          # 裏で起動する。もう動いていれば何もしない
bin/cos-board-up --open   # 回答できるタブを開く
bin/cos-board-up --stop   # 裏で起動したボードを止める
bin/cos-board-up --restart -- --cos-root /path/to/cos # 引数を反映して再起動する
```

- `/api/board` がボードの応答を返せば起動済みとみなし、二重に起動しません。起動済みのときに `--` の後ろに引数を渡しても反映せず、その旨を表示します。変えるには `--restart` を使います
- `--restart` はこの script が起動したボードを止め、渡された引数で起動し、`/api/board` の応答を確認して「再起動しました」と表示します。停止中でも起動できます。他の方法で起動したボードは `--stop` と同じ理由で断ります
- ログと pid は `~/.local/state/cos-board/`（`board.log` と `board.pid`）に置きます。既存のファイルも含めて権限は所有者だけが読み書きできる `0600` にします。`COS_BOARD_STATE_DIR` で変えられます
- ポートは `COS_BOARD_PORT`（既定 `4270`）で変えます。そのほかの引数は `bin/cos-board-up -- --cos-root ...` のように `--` の後ろに書きます
- ポートを別のものが使っていると起動に失敗し、ログの末尾を表示します
- `--stop` で止められるのは `bin/cos-board-up` で起動したボードだけです。`npm start` で起動したものは、その端末で止めてください

端末の前面で動かすときは次のとおりです。

```sh
npm start
```

表示された `http://127.0.0.1:4270` をブラウザで開いてください。待ち受けは `127.0.0.1` だけです。ポートが使用中なら理由を表示して終了し、別ポートには自動移動しません。

```sh
npm start -- --port 4271 --cos-root ~/develop/.cos --herdr /path/to/herdr
```

| 引数 | 既定値 | 意味 |
| --- | --- | --- |
| `--port` | `4270` | 待ち受けポート。`0` ならOSが空きポートを割り当てる |
| `--cos-root` | `~/develop/.cos` | 台帳とタスクのディレクトリ |
| `--herdr` | `herdr` | Herdr CLI の実行ファイル。通常は PATH から探す |
| `--skill-path` | `~/.claude/skills/chief-of-staff/SKILL.md` | 判定表の更新を検出する読み取り専用の参照先 |
| `--answers` | `on` | ボードからの回答を許可。`off` で無効 |
| `--notify` | `herdr` | `herdr` は通知音あり、`herdr-silent` は音なし、`none` は通知しない |
| `--notify-permission` | `on` | 許可確認を通知する。`off` で対象から除外 |
| `--terminal-app` | 起動した端末のアプリ | 開いたあとに前面に出すアプリの bundle ID。`none` で前面に出さない |

| 列 | 意味 |
| --- | --- |
| あなたの番 | ユーザーの判断・入力待ち。台帳外でも blocked のセッションはここに表示 |
| 作業中 | 主担当か同じ workspace の担当が作業中 |
| 外部待ち | レビュー・CIなどを待つ報告がある |
| 完了 | 閉じる前の片付けの依頼まで終わったタスク、または workspace 消失後の片付け待ち |
| 迷子 | 台帳の記録に一致する主担当が見つからない |
| 台帳に無いセッション | 台帳・state.md が参照していない workspace |

下書きは上部に別表示します。要確認は状態を維持したまま列の先頭に寄せます。取得失敗は「なし」と区別して表示します。最新の報告は全依頼を通じた最後の状態報告ですが、状態判定に使うのは現在の依頼の報告だけです。

`done` の報告で完了列に出すのは、現在の依頼が片付けの依頼のときだけです。片付けの依頼かどうかは、state.md の依頼の表で、その行の「中身」が `閉じる前の片付け` で始まるかで見分けます。作業の依頼の `done` は、CoS が片付けの依頼を送るまで作業中の列に置きます。

表示中は取得完了から1秒後に次の取得を開始します。別タブに移ると止まり、戻ると再取得します。5秒で応答しなければ最後の表示を薄く残して接続失敗を知らせ、引き続き再試行します。時刻の解釈・表示は日本時間です。

台帳・state.md・report.log・lead・cos.state は読み取り専用で、変更しません。symlinkや通常ファイルでない対象は開きません。

Herdr への操作は、ユーザーがカードやボタンを押したときの次の3つと、後述する自動通知です。

- **開く**（`workspace focus <id>`）: カードを押したとき。IDの形式と現在の一覧を確認してから実行します。workspaceの記録が食い違うカードは開けません
- **pane を開く**（`agent focus <pane_id>`）: セッションの行を押したとき。pane ID の形式と、今の `agent list` でその workspace に居ることを確認してから実行します。見つからなければ開かず、workspace を開く動作にも切り替えません
- **閉じる**（`workspace close <id>`）: 台帳の状態が「完了」で、記録どおりの workspace が残っているタスクのカードにだけボタンを出します。「閉じる」を押すと「閉じる（確定）」と「やめる」に変わり、確定を押したときだけ実行します。実行の直前に台帳と Herdr の一覧を読み直し、条件を満たさなければ閉じません（409）。台帳に無いセッションや、完了以外のカードには出しません

カードは題（1行）・場所とID・状態の札・サマリー（最大2行）を表示します。サマリーは要確認（問いの読み取りエラーを含む）、最新の報告の本文、次の一手の順に1つだけ選び、改行や連続空白をまとめます。題とサマリーの全文はツールチップで確認できます。URLは文字として表示します。答え済み・列の理由・リポジトリ・PR・最新のメモ・更新時刻はカードに出しません。

セッションはpaneが2つ以上、またはblockedのpaneがあるときだけ表示します。各行は状態・名前・役割（主担当など）を1行で表示し、押すとそのpaneへ移動します。「主担当」はstate.mdの名前とpaneに一致する担当、「隣の担当」は名前が `<タスク ID>-` で始まり、続きが1文字以上あるpane（主担当を除く）です。cwd全文は行のツールチップで読めます。blockedは「許可待ち」と「画面」ボタンを表示し、許可の本文や選択肢は詳細で確認します。

### 本文の表示・選択・コピー

問いの詳細は、見出し（4段まで）、段落、2段までのリスト、表、引用、水平線、コード、太字、http/httpsリンクを表示します。HTML・画像・斜体・ほかのURLスキームは文字として扱い、外部コンテンツは読み込みません。リンクは新しいタブで開きます。`[文字](URL)` の文字がURLと違う場合は、リンクの後ろに行き先のホストを小さく表示します。64KB、10,000行、リスト2段、引用8段、表50列・500行の上限を超えると全体を原文のまま表示します。`## 全文` 以降と `diff` コードブロックは、後続の見出しも含め、改行・記号を変えず等幅表示します。

モーダルは画面幅の90%（最大1000px）で、本文が中央、回答欄が下部です。回答欄は必要な高さを確保して縮まず、本文側が縮んでスクロールします。上限は画面高の45%で、それを超える場合だけ回答欄も独立してスクロールし、続きのある側に影を表示します。本文先頭の `# ask/N 題` は省き、依頼・対象・前提は `依頼 1 · 対象 DEMO-101 · 前提 …` のような小さい1〜2行にまとめます。期限は副題に表示します。本文の長いURL・単語は折り返し、表とコードは横にスクロールできます。選択肢のボタンを出しているときだけ、本文の選択肢節を省きます。許可確認と画面の詳細は原文表示です。

取得内容が変わらなければ、取得時刻を除いてDOMを描き直しません。ボード・一覧・詳細の文字を選択している間は変更の反映を待ち、選択解除時または最長60秒で更新します。経過時間は文字だけ更新します。文字の選択中や5px以上のドラッグでは、カードから場所へ移動せず、モーダルの外側を押しても閉じません。

コードブロックと、`! `・`/`・`~/`・`herdr `・`git `・`npm `・`gh `で始まるインラインコードには「コピー」を表示します。該当部分だけをコピーし、1.5秒「コピーしました」と表示します。クリップボードが利用できなければ該当部分を選択します。先頭の `! ` もコピーに含みます。コードブロックと「全文」は明暗両テーマで背景・余白を付け、コピーは右上に重ねます。チケットのコピーはキーを含めずURLだけです。

一覧の問い・選択肢とカードの題・サマリーでは、`**` とバッククォートを表示用に取り除くか、太字・コードとして描画します。元の問い・選択肢・送る値は変更しません。


### チケットへのリンク

起動時に一度、`COS_BOARD_CONFIG` が指定するJSONファイルを読みます。未指定なら `${XDG_CONFIG_HOME:-~/.config}/cos-board/config.json` を使います。

```json
{"ticketBaseUrl":"https://tickets.example/browse/"}
```

基底URLは https で、ユーザー名・パスワード・クエリ・ハッシュがなく、末尾 `/` が必要です。ファイルが無い・読めない・形式が違うときは、内容を出さずに理由を1行記録し、チケット機能を表示しません。設定変更は再起動で反映します。

タスクの `brief.md` の先頭frontmatterにある `jira: DEMO-101` を使います。行末の `# コメント` は除外します。キーは `^[A-Z][A-Z0-9]{1,9}-[1-9]\d{0,6}$`、区画が「個人」なら読みません。サーバーはカードと一覧のデータに `ticket: {key,url} | null` を渡します。CoSの確認はヘッダーの `- 対象: <ID>` のチケットを使います。リンクとURLのコピーは詳細の題の下にだけ表示します。

`cos-answer open` の依頼番号と期限は、最初の `## ` 見出しより前だけで解釈します。判断の材料にある `- 依頼:` や `- 期限:` は契約の検査対象になりません。

### 「あなたの番」の自動通知

既定では、新しい「あなたの番」を `herdr notification show` で通知します。
台帳にあるタスクと CoS 自身の確認が対象です。台帳にないセッションは、CoS 自身の pane の許可確認だけを対象にします。
タスクや `cosAsks` の「答えが届いていない可能性」も要確認として通知します。ただし主担当が `leadWorking: true`、または `board.cos.status` が `working` の間は、この通知を抑えます。60秒経過で要確認を出す判定そのものは変えません。
同じ確認は繰り返しません。ボードから30秒間続けて消えたあとに再び現れたときや、同じ pane の許可確認が変わったときに通知します。一時的な欠落だけでは通知し直しません。台帳が読めない間は新しい通知も鍵の削除も行わず、その時間は連続した欠落として数えません。
問いは openId（旧方式はファイル時刻）、その他の用件は本文と報告・台帳の時刻で変更を見分けます。観測時刻が毎回変わるだけでは通知し直しません。本文はハッシュ化して通知の鍵へ反映し、ログに転載しません。
同じ回に複数件あれば、件数と先頭3件の題を1回にまとめます。

`--notify herdr-silent` は無音、`--notify none` は通知を停止します。
`--notify-permission off` は許可確認だけを除外します。`herdr` の通常の通知音は `request` ですが、その回の新しい対象が許可確認だけなら、Herdr 自身の blocked 音と重ならないよう `none` にします。

通知はボードの取得キャッシュを共有し、約1秒ごとに確認します。ブラウザが複数開いていても、このために読み取りを増やしません。
Herdr の応答が `shown: true` の場合だけ通知済みにし、`shown: false`（`rate_limited` を含む）や実行失敗は1秒・2秒・4秒…最大60秒の間隔で再試行します。起動直後の失敗も同様です。
同じ対象の集まりへの通知が5回連続で失敗したら、`notify … giveup` を1行記録し、その鍵を通知済みと同じ扱いにして打ち切ります。新しい鍵が増えれば、その鍵だけを再試行します。
Herdr の一覧が取得できない間は許可確認の通知を保留し、通知済みの印を保ちます。
SIGINT / SIGTERM で監視も停止します。通知から回答や pane 操作は行わず、CoS のファイルも書き換えません。

Herdr 0.9.5 に合わせ、引数は `notification show <題> --body <本文> --sound <音>` の空白区切りです。
題は「あなたの番」または「要確認」で始めます。制御文字は空白にし、題は80字、本文は200字までに切り詰めます。
ログには通知時刻・件数・先頭のキー・成功/失敗を残し、通知の題や本文は残しません。同じエラーも毎秒繰り返しません。
`GET /api/board` の `settings` とランチャーの「設定:」には `notify` と `notifyPermission`（on / off）が加わります。

### 開いたあとにターミナルのアプリを前面に出す

「開く」と「pane を開く」が成功したら、Herdr が動いているターミナルのアプリを `open -b <bundle ID>` で前面に出し、そのまま入力できるようにします（macOS だけ）。`open` はアプリを起動・前面化するだけなので、アクセシビリティや自動操作の許可は要りません。

前面に出すアプリは次の順で決めます。

1. `--terminal-app <bundle ID>`
2. 環境変数 `COS_BOARD_TERMINAL_APP`
3. ボードを起動した端末のアプリ。macOS がアプリから起動したプロセスに渡す `__CFBundleIdentifier` を使います。Herdr の中で `cos-up` や `bin/cos-board-up` を実行していれば、Herdr を表示しているアプリ（iTerm2 なら `com.googlecode.iterm2`）になります

Herdr と別のアプリからボードを起動するときは 1 か 2 で指定してください（例: `com.apple.Terminal`、`com.mitchellh.ghostty`）。`none` を指定すると前面に出しません。bundle ID は `osascript -e 'id of app "Terminal"'` で調べられます。前面に出せなくても Herdr の中では移れているので、画面には成功として返し、理由はログに残します。起動時のログに、前面に出すアプリを 1 行表示します。

閉じたことを CoS には知らせません。CoS が自分で workspace の消失に気付きます。ボードは CoS のディレクトリに書き込みません。

Herdr の `workspace list` と `agent list` は並列に呼び、それぞれ2秒で打ち切ります。同時の取得要求は共有し、取得完了から1秒間は結果を再利用します。Herdrが使える端末の環境で起動してください。利用できない場合も台帳の状態とエラーを表示します。

判定表の参照元は `~/.claude/skills/chief-of-staff/SKILL.md` の「1. 同期する」です。突き合わせた日は **2026-11-30**。規則0〜10gがこの節の判定表・報告から決める表に対応し、規則11〜14はボード独自の補正です。今回、判定表と報告から決める表は変わっておらず、1-1（見張り）と1-2（中継）の文言だけが変わったことを確認しています。

ハッシュの対象は `## 1. 同期する` の見出し先頭から、同じ節の `### 1-1.` 見出し直前まで（末尾の空行・改行を含む）のUTF-8です。1-1が無いときは次の `## ` 見出し直前、またはファイル末尾までを使います。SHA-256は `ac1ff0bfa9fad02ed012b21025ac2d02173750ce2fce75ee9e1c7f0539155b78` です。1-1と1-2の文言変更だけでは警告しません。HTTP取得ごとに確認し、本文はファイルの更新情報が変わったときだけ読み直します。一時的な読み取り失敗は次の取得で再試行します。

警告は次の2種類です。絶対パスや取得した本文は表示しません。

- 判定部分が変わったとき: 「CoS の判定表が変わりました（SKILL.md の『1. 同期する』）。cos-board の判定を突き合わせてください」
- 読めないとき: 「CoS のスキルを読めません（理由）」。理由は「ファイルが無い」「通常のファイルでない」「節が無い」「読み取りエラー」のいずれかです。

**SKILL.md が変わったら判定表と突き合わせ直してください。** 判定とテストを更新したうえで、以下のコマンドの出力を `src/contract.js` の `SYNC_SECTION_SHA256` とこのREADMEへ転記します。SKILL.mdには書き込みません。

```sh
node --input-type=module -e 'import {readFileSync} from "node:fs"; import {homedir} from "node:os"; import {hashSyncSection} from "./src/parse/skill-section.js"; const result = hashSyncSection(readFileSync(homedir()+"/.claude/skills/chief-of-staff/SKILL.md", "utf8")); if (result.errors.length) throw new Error("同期する節がありません"); console.log(result.value);'
```

同じ入力に対する状態判定を合わせています。CoSが行う送達の更新・画面を読む調査・台帳の更新は行いません。

テストは実物の CoS や Herdr を使いません。

```sh
npm test
```

フィクスチャだけで画面を確認できます。ここでのfocusとcloseは偽物のCLIにだけ届きます。

```sh
npm start -- --port 0 --cos-root test/fixtures/cos --herdr test/fixtures/fake-herdr.js --skill-path test/fixtures/chief-of-staff.md
```

表示されたURLの `/api/board` でJSONを確認できます。偽物のCLIは `FAKE_HERDR_FAIL=all` で失敗、`FAKE_HERDR_DELAY=2500` でタイムアウトを再現できます。

blocked の行を確認するときは次のように起動します。

```sh
FAKE_HERDR_AGENTS="$(node -e 'const j=JSON.parse(require("fs").readFileSync("test/fixtures/agents.json","utf8"));j.result.agents[3].agent_status="blocked";console.log(JSON.stringify(j))')" npm start -- --port 0 --cos-root test/fixtures/cos --herdr test/fixtures/fake-herdr.js --skill-path test/fixtures/chief-of-staff.md
```

手動確認: 明暗・狭い画面での横スクロール、文字選択中はfocusしないこと、非表示からの復帰、サーバー停止後の接続失敗表示と再起動後の復帰を確認してください。pane の行を押すとその pane を開く要求になり、blocked の行が明暗どちらでも読めることも確認します。Tab で pane の行や「場所 N を開く」に移り Enter を押して、送信中・成功後・1 秒後の再描画でもフォーカスがそのボタンに残ることを確認してください。`FAKE_HERDR_FOCUS_FAIL=1` を付けて起動したときも、失敗の表示のあとにフォーカスが残ることを確かめます。フィクスチャでは実物の pane へは移動しません。

## あなたの番と問いの表示

警告の下の「あなたの番」には、未回答の問い、`blocked` の許可の確認、
台帳の次の一手が「ユーザー:」「あなた:」（全角コロンも可）の作業、
全依頼を通じた最新の状態報告が `need-user` の作業を、待ちはじめの古い順に並べます。
一覧の題の下には問いと選択肢を表示し、推奨の選択肢を強調します。カードでは未回答の問いを「【札】題」の1行にまとめ、行を押すと全文を開きます。答えられる場合だけ「答える」を表示します。期限は1行で表示し、問いの本文・選択肢・待ち時間・答えられない理由はカードに出しません。
`## 問い` がない ask は冒頭の本文段落を問いとして表示します。
次の一手・報告・台帳の「あなた待ち」は1タスクにつき最大1行です。
既存の問いを参照する文面は重ねて出しません。現在の依頼より番号が小さい `need-user` 報告からは行を作りません。「答える」がある問いはボードから回答できます。それ以外は CoS の画面で回答してください。
問いには workspace ID の先頭の `w` を除いた文字列と問い番号の札（例 `【1C8-2】`）を、タスクの許可の確認には pane 番号の札（例 `【1C8-p1】`）を付けます。workspace が無い行や台帳に無いセッションには札を付けません。一覧とカードの問いの枠に札を表示します。CoS の画面で札と選択肢の番号を書いて答えます（例: `1C8-2 1`）。
台帳に無いセッションの確認は、その pane で直接答えます。

問いは `tasks/<ID>/ask/` 直下の数字1〜4桁の `.md` だけを対象にします。
新しい番号から30件、各64KBまで、回答確認用の `brief.md` は1MBまで読みます。
省略・容量超過・読み取り失敗はカードの要確認サマリーで知らせます。
`brief.md` 全文と `state.md` の依頼の「中身」にある
`ask/1 への答え`、`ask/1.md への答え`、`ask/1・ask/2 への答え` を回答済みの印とします。
見出しまたは行頭（箇条書きとかぎ括弧を除く）だけを数え、文章途中の言及は数えません。
送達が `取り消し` または `取り消し（理由）` の行も読めます。取り消し理由は保持し、「回答済み」を含む理由（`pane で回答済み`、`pane で直接回答済み。送らない` など）の行だけを答え済みの印として使います。`不要になった` や理由なしの取り消しは答え済みに数えません。取り消しは現在の依頼や未送信の判定に含めません。

依頼表の途中にある `|` で始まらないメモ行は、依頼を壊した扱いにせず警告として数えます。この緩和は依頼表だけに適用し、台帳などの表は従来どおり検査します。`|` で始まる列不足や不正な番号・送達は従来の規則で扱います。

依頼表の読めない送達でも、番号が一意な正の整数で、送信済み・受領済みの最大番号より小さければ警告だけにします。件数を `requestWarnings` に記録し、「依頼の表に読めない行あり」のバッジを付けます。番号不明・重複・最大番号以上・列不足などの破損は引き続き表を不信頼とし、停止中の判定は規則10aになります。

回答番号には `ask/1〜6`、`ask/1~6`、`ask/1-6`、`ask/1 から ask/6` の範囲と、`ask/1、ask/2`、`ask/1, 2` の列挙も使えます。範囲の端は1〜99で昇順、1つの記法で展開する番号は100件までです。逆順や上限超過など、壊れた記法の一部だけを回答済みにはしません。「への答え」より前の番号だけを対象にします。

カードは `diagnostics` があれば「読めない行あり」の札を表示し、ツールチップに全文を載せます。診断の対象は、依頼表の警告・解析エラー、報告の解析エラー、番号を読めないbrief.mdの回答行です。brief.mdの診断は、行頭または見出し・箇条書きの直後に `ask/` が来る回答行だけが対象です。文中で回答記法を説明している行には出しません。行番号と固定文言だけを使い、本文や絶対パスは出しません。診断は最大5件と、残りの「ほか N 件」をまとめてツールチップに載せます。

どちらも読めない場合は全件を未回答に倒します。問いの待ちはじめはファイルの更新時刻です。

規則11は、既存の規則0〜10gの結果が作業中・外部待ちで未回答の問いがあるとき、
カードを「あなたの番」に移します。要確認とバッジは保持し、
下書き・完了・迷子の列は動かしません。これはボード独自の規則です。
台帳の状態と異なれば「台帳は 作業中」などのバッジを表示します。

`currentRequest` は送信中・送信済み・受領済みの最大番号です。state が無い、依頼表が不信頼、該当する依頼が無い場合は `null` です。規則10b〜10gで使う送信済み・受領済みの最大番号とは区別します。

列の補正は規則0〜10gの判定後、次の表を上から1回だけ適用します。規則11〜13は要確認・バッジ・場所を開けるかどうかを元の判定から保持します。規則13では、未送信または送信中の依頼があれば「未送信の依頼あり」のバッジを追加します。規則14だけは報告の経過時間に応じて要確認を変えます。

| 条件 | 補正 |
| --- | --- |
| 元の列が作業中・外部待ちで未回答の問いがある | 規則11: あなた待ち（問いが根拠） |
| 元の規則が9で、生きている need-user がある | 規則12: あなた待ち（報告が根拠） |
| 元の規則が10bで、未回答の問いも生きている need-user もない | 規則13: 作業中（問いが根拠） |
| 元の規則が10fで、現在の依頼の最新の状態報告がworking | 規則14: 作業中（報告が根拠）。30分以内なら要確認を外し、それを過ぎたら元の要確認を保持 |
| いずれでもない | 元の判定を保持 |

生きている `need-user` は、信頼できる依頼表と壊れていない報告から `currentRequest` の最後の状態報告（noteを除く）を選び、その状態が `need-user` で、本文が問いを指していないか、指す問いのうち1つでも未回答・未取得の場合です。指す問いが全部答え済みなら規則9へ戻り、全pane停止中なら規則13になります。次の依頼を送信中の場合も古い `need-user` を規則13で解消します。

問いの依頼番号は、行頭が `- 依頼: N` または `* 依頼番号: N` の形の最初の行から読みます（空白と全角のコロンも可）。題や本文中の「依頼 N」は拾わず、該当する行がなければ `null` です。

問いに記された依頼番号が現在の依頼より小さく、現在の依頼の最新の状態報告が `working`・`need-external`・`done` で、その問いを参照せず、同じ依頼番号の問いに答え済みのものが1つもない場合は `Ask.stale: true` とします。同じ依頼の問いに1つでも回答していれば、残りは規則11と「あなたの番」の一覧に数え続けます。「ask/N への答え: 見送り」も従来どおり答え済みです。別の依頼の問いへの回答や、依頼番号を読めない問いへの回答では、古い問いの判定は変えません。古い問いは規則11と一覧の待ちに数えず、カードには「古い問いの可能性」と控えめな表示で残します。「あなたの番」の一覧の下にも、未回答の古い問いだけを「古い問いの可能性 N 件（数えていません）: 札、札」の1行で表示し、札から全文を開けます。一覧が0件でも表示し、古い問いが0件なら補助表示は出しません。見出しの件数や列の判定には加えません。台帳・報告の問いへの参照による一覧の重複抑止も、未回答で古くない問いがすべて一覧に出ている場合だけです。依頼番号が読めない問いや、現在の報告が参照している問いは古い扱いにしません。

規則14は、paneが止まっていても現在の依頼の報告が `working` なら、裏の処理待ちの可能性として作業中に置くボード独自の補正です。報告から30分以内は要確認なし、30分超では元の規則10fの要確認を残します。現在の依頼の報告を特定できない場合や、報告に解析エラーがある場合には適用しません。

Herdr の `agent list` に `blocked` がある場合だけ、
`herdr agent read <pane_id> --source visible --lines 40 --format text` を自動で実行します。
ボタンを押さなくても読み取りが増えます。1回につき最大8件、各1.5秒までで、
サーバーの1秒キャッシュを共有します。さらに pane ID と `state_change_seq` が同じなら、成功した画面を取得から5秒未満だけ再利用します。参照しても期限は延びず、5秒経過またはseq変更で読み直します。期限内はサーバーキャッシュ切れをまたいでも `agent read` は増えません。blockedでなくなったpaneの結果は破棄します。失敗とseq不明の結果は保存しません。1回の最大8件は実際のCLI呼び出しだけを数えます。IDを検査し、上限超過や失敗も一覧に残します。
確認文・最後の連番選択肢・直前8行を取り出し、画面は末尾40行、各300字までです。
許可の待ち時間は、同じ pane と `state_change_seq` をボードが最初に観測してからの下限で、
プロセス再起動でリセットされます。

「全文」「画面」は更新の外側にあるダイアログで開きます。
表示内容は開いた時点の写しです。待ちが解消しても閉じずにその旨を表示します。
問いを含むサンプルは次で起動できます（元の fixture とは別です）。

```sh
FAKE_HERDR_SET=turns npm start -- --port 0 --cos-root test/fixtures/cos-turns --herdr test/fixtures/fake-herdr.js --skill-path test/fixtures/chief-of-staff.md
```

## 問いの公開・回答・受領（protocol 2）

従来の `ask/N.md` と `brief.md` / 依頼表の回答印は protocol 1 として引き続き読めます。
主担当が `cos-answer open` で公開した問いは protocol 2 です。ボードは公開済みで待ち受け、または同じ主担当への最近の配達中の答えがある問いに回答できます。書き込み先は `N.answer.json` とその作成用の一時ファイルだけです。

```sh
bin/cos-answer --cos-root /tmp/demo-cos open DEMO-101 1 --request 2
bin/cos-answer --cos-root /tmp/demo-cos wait DEMO-101
# CoS または主担当のセッションで回答する
bin/cos-answer --cos-root /tmp/demo-cos put DEMO-101 1 --choice 1 --note '補足'
# 主担当が受領する。終了コード 0 のときだけ次へ進む
bin/cos-answer --cos-root /tmp/demo-cos ack DEMO-101 1
# 未回答の問いが残っていれば、適用を始める前に待ち受けを裏で走らせ直す
bin/cos-answer --cos-root /tmp/demo-cos wait DEMO-101 &
# 答えを適用してから印を付ける
bin/cos-answer --cos-root /tmp/demo-cos applied DEMO-101 1
bin/cos-answer --cos-root /tmp/demo-cos pending --all
```

`--cos-root` の既定は `~/develop/.cos` です。呼び出し元の `CLAUDE_CODE_SESSION_ID` を
`tasks/<ID>/lead` の1行目と `cos.state` の `session=` に照合します。open・ack・applied・wait・withdraw・abandon は主担当、put は主担当または CoS、cleanup は CoS、pending は誰でも実行できます。
主担当の再開時はまず `pending <ID>` を確認してください。

問いの番号は先頭ゼロなしの1〜9999です。公開には題（200字まで）、`## 問い` の全文（2000字まで）、
`## 選択肢` の2〜8個（各500字まで）が必要です。選択肢は1から連番の番号リスト、または箇条書きで統一します。
`**` は除去し、「推奨」を含むものを推奨として記録します。`- 依頼: N` と `- 期限: YYYY-MM-DD HH:MM` は省略可能です。
依頼番号には `- 依頼: 1（全 2 問のうち 1 問目）` のように説明を続けられます。先頭の整数を使い、整数に英字や小数点が直結する表記は拒否します。
期限は日本時間からUTCへ変換します。表示用の題・問い・選択肢は従来どおり省略しますが、公開した `choices` は全文を保持します。

記録はすべて `tasks/<ID>/ask/` 内に置きます（各64KBまで）。

| ファイル | 内容 |
| --- | --- |
| `N.open.json` | version:1, kind:open, task, ask, openId, askSha256, session, request, title, question, options, deadline, at |
| `N.answer.json` | version:1, kind:answer, task, ask, openId, answerId, by, session, at, choice, choiceText, note, withdrawn |
| `N.ack.json` | version:1, kind:ack, task, ask, openId, answerId, session, at |
| `N.applied.json` | version:1, kind:applied, task, ask, openId, answerId, session, at, abandoned, reason |
| `wait.json` | version:1, task, session, owner, pid, startedAt, at |

openId・answerId・owner は UUID、日時はUTCのISO形式です。session・request・deadline は null 可です。
選択肢は `{id,text,recommended}`、自由記述では choice が null、choiceText が空文字です。
by は board / cos / pane / lead（主担当の通常回答は pane、取り下げは lead）。
note は CRLF を LF にし、LF以外の制御文字を空白にして前後を除去し、2000字までにします。
choice と note が両方空の回答は拒否します。

4つの記録は、一時ファイルを0600で最後まで書いて fsync し、ハードリンクで一度だけ公開します。
すでに記録があれば書き換えず、先の記録を返します。公開後の問いのSHA-256が変わればputを拒否します。
ackは現在の主担当だけが作れます。再度のackは先の回答と適用済みかを返すので、再適用を避けてください。
読む順序は applied → ack → answer → open で、読み取り中に記録が追加されても参照不整合にしません。
通常のappliedは `abandoned:false, reason:''` です。

- `withdraw <ID> <N> <理由>`: 未回答の問いを取り下げ、answer・ack・appliedを記録します。先の答えがあれば何も追加しません。
- `abandon <ID> <N> <理由>`: 主担当が受領済み・適用未完了の問いを打ち切り、appliedに `abandoned:true, reason:<理由>` を記録します。
- `cleanup <ID>`: answered・acked・errorが残れば拒否します。wait.jsonと1時間より古い `.tmp-*` だけを消し、4つの記録は消しません。

状態は waiting → answered → acked → applied。取り下げは withdrawn、壊れた記録・参照の不一致・ゼロ付きの別名は error です。
旧方式の答え済みは legacy-answered です。Ask.answered は waiting / error のときfalse、それ以外はtrueです。
旧方式では、brief.md・依頼表の回答印に加えて、report.log の `working` または `done` の報告本文が `ask/N.md の答えを pane で直接受けた` で始まる場合も答え済みに数えます。`.md` は省略でき、`ask/1.md・ask/2.md` の並びや `ask/1〜3` の範囲は既存の回答印と同じ書き方で指定できます。本文の途中の言及、`note`・`need-user`・`need-external`、読めない報告行は数えません。ボード・`cos-events`・`cos-answer open` は同じ判定を使います。
open のある問いは記録だけで状態を決め、この報告によって答え済みや旧方式との混在にはしません。
open時点で旧方式の回答印があれば公開を拒否します。公開後に旧方式の印だけが届いた場合は waiting のまま、
`ask/N: 依頼の形で届いた答えがある（主担当の put 待ち）` をdiagnosticsに出します。
主担当がputしてanswerを作れば、旧方式の印が残っていても混在エラーにしません。

待ち受けは `--interval-ms`（既定1000）間隔で、未受領のboard / cosの答えを通知して終了します。
答えの中身やackを作らず、何度起動しても同じ未受領の答えを通知できます。pane / leadの答えは通知しません。ackが成功した後は、適用を始める前に未回答の問いが残っているか確認し、残っていればwaitを裏で走らせ直してください。適用中も次の答えで起きられるようにします。
持ち主は `--owner-pid`、または祖先6段以内のclaudeです。見つからなければ終了コード6で失敗し、親シェルへ代替しません。
持ち主の消失・開始時刻の変化・タスクディレクトリの差し替えでも終了コード6になります。
待機中のpsの一時失敗は持ち主が生きていれば再点検し、連続5回の失敗で終了コード6になります。起動時の失敗は即座に終了します。
タスクディレクトリの検査と主担当・記録の読み取りも、一時的な入出力エラーでは再試行し、成功すると連続失敗数をリセットします。ディレクトリが消えた場合は即座に終了します。heartbeatの書き込みも連続5回まで再試行し、後始末の失敗はstderrの1行で知らせて終了コードを維持します。
heartbeatのsessionは起動時に読んだleadを保持し、待機中にleadが変わった場合も終了コード6で停止します。
wait.jsonは2秒ごとに更新し、新しい待ち受けが生きていれば古い方が終了コード3で終了します。
SIGTERM / SIGINT や終了時は、自分のownerのwait.jsonだけを消します。

終了コードは `0:作成・成功 / 2:不正な引数や状態 / 3:すでに存在 / 4:権限なし / 5:保存失敗 / 6:待ち受けの起動・継続失敗`。
stdoutはタブ区切りで、openはopenId、putはanswerId・作成有無・by・日時とwaiterのalive/none、
ackはanswerId・作成有無と回答JSON（再受領ならappliedのyes/no）、appliedはanswerId・作成有無を出します。
pendingとcleanupは一覧や記録の入出力エラー（ENOENT以外）を終了コード5とstderrの理由で返します。
ボードは一覧の読み取り失敗を問いのエラーとして表示します。
`--note=--から始まる文` と `--note '--から始まる文'` の両方を受け付けます。ほかのオプションでは次のオプションを値として消費しません。
pendingは waiting / ack / resume / error の行と次の操作、waitはanswerIdと次の操作を出し、回答本文はackだけが出します。
受領の報告文は **`ask/<N>.md の答えを受領（<answerId の先頭8桁>）`** に統一し、答えの本文を報告へ転載しません。

## ボードの状態と回答可否

APIのAskにはprotocol、state、openId、deadline、rewritten、choices、answer、canAnswer、answerBlockedを追加しています。
カードのwaiter.aliveは今の主担当と同じsessionでheartbeatが6秒以内、leadWorkingは記録に一致する主担当のpaneがworkingかを表します。
Turnにもdeadline、canAnswer、openId、answerBlocked（理由の文字列）を出します。

回答可否は順に、機能有効（disabled）、活動中のタスク（task_inactive）、記録に一致する主担当（lead_missing）、
公開済み（not_open）、現在の主担当が公開（open_stale）、記録の正常性（record_error）、旧方式だけの回答印がない（mixed_protocol）、
本文に改変がない（ask_changed）、未回答（already_answered）、6秒以内の待ち受け、または同じタスク・同じ主担当のsessionが公開した問いへの最近の配達中の答え（no_waiter）を検査します。配達中として認めるのはansweredまたはackedで、answer.atが未来でなく10分以内のものです。適用済み・取り下げ・エラー・別sessionの記録は含めません。
壊れたopenはセッション不一致より先にrecord_errorと判定します。
列・canFocus・依頼表の読めるかどうかには依存しません。`--answers on` ではこの判定を有効にします。`off` では従来どおり判定を呼ばず、すべての問いをcanAnswer:false / answerBlocked:nullにします。no_waiterの案内は「主担当が待ち受けていません。CoS の画面で答えてください」です。

answeredには「答えを配達中」、ackedには「答えを適用中」のバッジを付けます。
元の要確認がないときだけ、記録エラー、回答から60秒以上、公開後の書き換えの順に要確認を出します。
規則0〜14の条件は維持し、待ちの問いは未回答かエラーでstaleでないものです。
protocol 2のwaitingは古い問いと推測せず、待ちに残します。旧経路の回答印だけが付いた混在の場合のみ、従来の古い問いの推測を残します。
適用済み・取り下げの問いでは、公開後の書き換えによる要確認を出しません。

期限付きの一覧行を期限の早い順に先頭へ置きます。期限はカードと一覧に日本時間で表示し、60分未満はdue-soon、
期限後はoverdueとして「期限切れ」を併記します。色だけに頼らず、明暗両方で文字が読めるようにしています。
回答済み行は「誰が・選択肢または自由記述の先頭60字・配達中／適用中／適用済み／取り下げ」です。
画面への出力はtextContentを使います。

未解決のprotocol 2の問いは件数制限なく読みます。これに従来の新しい順30件を加えます。
解決済み（applied / withdrawn）のJSON記録はプロセス内でinode・mtime・sizeが変わるまで再利用し、
変更・置換・削除時は読み直します。CLIにはこのキャッシュを使いません。

### 脅威モデル

同じ利用者として動くプロセスは、もともとファイルを直接書けるため信頼します。
書く前にcos-root、tasks、対象タスク、askが自分の所有する通常のディレクトリで、シンボリックリンクでないこと、
askの実体のパスが一致することを検査します。検査と書き込みの間に同じ利用者が差し替える競合は防ぎません。
読み取りは通常ファイル・サイズ・経路を検査し、記録の型とtask / ask / openId / answerIdのつながりも確認します。
台帳、state.md、brief.md、report.log、lead、N.mdには書きません。テストは一時ディレクトリだけを使います。

待ち受け終了時は同じ `tasks` 内で名前を変えたディレクトリもinodeで照合して、自分のheartbeatだけを消します。
タスクをcos-rootの外へ移した場合は安全な探索範囲の外なので、移動先のwait.jsonが残ることがあります。
この場合も待ち受けは終了コード6で停止し、heartbeatは更新されず6秒で失効します。


## ボードから答える

`bin/cos-board-up --open` で開いたタブで、一覧またはカードの「答える」を押します。
選択肢は番号・全文・推奨の印を表示し、1 回押すとすぐ記録します。選択肢の上に
「押すとすぐ記録され、取り消せません」と表示します。補足を入力すると「押すと補足も一緒に記録され、取り消せません」に切り替わり、空にすると元に戻ります。主担当が動いている場合も上に注意を表示します。
モーダルを開いてから400msは送信ボタンが無効です。送信中はすべての入力を無効にして二重送信を防ぎます。
自由記述だけなら「文章で答える」を開き、2000字まで入力して「この答えを送る」を1回押します。
補足を入力してから選択肢を押すと一緒に送ります。空欄の自由記述には入力を促す理由を1行表示します。
Tab・Enterで操作でき、数字キー1〜8は選択肢へのフォーカス移動だけを行います（textarea入力中は移動しません）。
成功すると「記録しました。主担当が受け取ります」（CoS宛てなら「記録しました。CoS が受け取ります」）と表示し、1秒後に閉じます。
409などの失敗では閉じずに理由を表示します。回答済みの場合は再送できず、その他の失敗は再送できます。
モーダルの外側で押して外側で離すと閉じます。内側から外側へドラッグした場合と送信中は閉じません。全文だけのモーダルも同じ操作で閉じられます。
Escと「閉じる」も利用できます。閉じるだけでは記録しません。
書きかけの補足は問いのkeyと公開IDごとにタブ内のメモリに残し、開き直すと「文章で答える」を開いた状態で復元します。成功時に破棄し、別の問いには表示しません。
入力中の定期更新ではフォームを作り直しません。問いが消えた・回答不可になった・公開IDが変わった場合は送信を止めます。同じ公開IDの問いが再び回答可能になれば、書きかけの文章を保って操作を再開できます。送信中・送信済みのフォームは編集状態に戻しません。

`--open` は停止中なら起動します。起動済みなら現在の設定で開きます。設定を変える場合は
`bin/cos-board-up --restart -- --answers off` のように再起動します。起動時には `設定: answers=on/off` を表示します。

トークンは起動ごとに更新し、状態ディレクトリの `token-<port>` に0600で保存します。`--port 0` でも実際に確保したポートを使い、別ポートのボードのトークンを上書きしません。
新規ディレクトリは0700です。ディレクトリがsymlink・通常のディレクトリでない・別所有者なら回答を無効にし、理由を1行出します。
状態ディレクトリは `COS_BOARD_STATE_DIR`、未指定なら `${XDG_STATE_HOME:-~/.local/state}/cos-board`。
`--state-dir` 引数はありません。`--open` は対象ポートのトークンを読み、0600の `open-<port>-<乱数>.html` をOSの `open` に渡し、5秒後に削除します。SIGINT・SIGTERMでも削除し、起動時には同じポートの1分より古い一時HTMLだけを掃除します。トークンは現在のボードに照合し、一致しなければブラウザに渡しません。
別の開き方が必要なら `COS_BOARD_OPEN_CMD` に実行ファイルのパスを指定できます。
回答を無効にしているときは普通のURLを開きます。

ブラウザではURLのフラグメントから読み、すぐURLから除去して **sessionStorage** に保存します。
別タブでは `--open` で開き直してください。サーバーの再起動後も同様です。
トークンはHTTP応答・ログ・標準出力・OSコマンドの引数には載せません。cookieは使いません。
ログとpidは既存ファイルも0600にし、起動時にログが5MiBを超えていれば `board.log.1` に回します（1世代）。
回答ログは時刻・タスクID・問い番号・answerId先頭8桁・boardだけで、回答本文は残しません。

### HTTPの回答入口

脅威モデルは、別サイト、127.0.0.1の別ポートのページやサービス、同じMacの別ユーザーです。
同じユーザーのプロセスは信頼します。`POST /api/answer` は次をすべて検査します。

- 回答機能が有効（無効なら404）。Hostは待受ポートの127.0.0.1またはlocalhost。
- Originが必須で、同じポートのHTTP originのみ。Sec-Fetch-Siteがあればsame-originのみ。
- Content-Typeはapplication/json、本文は16384バイトまで。
- X-CoS-Board-Tokenが同じ長さ・同じ値。比較はtimingSafeEqual。
- 本文は `{taskId, ask, openId, choice, note}`。taskIdは有効なID、askは1〜9999の整数、openId・noteは文字列、choiceは整数またはnull。
- キャッシュを読み直し、タスク・問い・回答可否・openIdを再検査する。同時の読み直しは共有する。
- putAnswerにactor `{role:'board', session:null}` とexpectOpenIdを必ず渡し、本文SHAも再検査する。

成功は201。既に回答済みなら409 `already_answered` と先の回答、待受不在や公開後の変更などは409 `not_answerable`。
不正な本文は400、保存先の問題は500。答えの変更・取消のHTTP入口はありません。
`GET /api/board` のsettings.answersとcanWriteは要求ごとに付け、キャッシュにトークン判定を混ぜません。

### 架空の問いで手動確認（bash）

実際のCoSディレクトリを使わず、フィクスチャのコピーで確認できます。
次のheartbeatは手動確認専用の疑似待ち受けです。主担当プロセスへ回答を適用しません。

```bash
sandbox_dir=$(mktemp -d)
cp -R test/fixtures/cos "$sandbox_dir/cos"
export COS_BOARD_STATE_DIR="$sandbox_dir/state"
export COS_BOARD_PORT=14270
export COS_BOARD_TERMINAL_APP=none
export CLAUDE_CODE_SESSION_ID=fixture-demo-session
mkdir -p "$sandbox_dir/cos/tasks/DEMO-101/ask"
cat > "$sandbox_dir/cos/tasks/DEMO-101/ask/1.md" <<'ASK'
# ask/1 表示方法を選ぶ
- 依頼: 1
## 問い
架空の画面をどちらの表示にしますか？
## 選択肢
1. 一覧（推奨）
2. カード
ASK
bin/cos-answer --cos-root "$sandbox_dir/cos" open DEMO-101 1
node --input-type=module - "$sandbox_dir/cos" <<'HEARTBEAT' &
import {writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const root=process.argv[2], startedAt=new Date().toISOString(), owner=randomUUID();
const beat=()=>writeFile(root+'/tasks/DEMO-101/ask/wait.json',JSON.stringify({version:1,task:'DEMO-101',session:'fixture-demo-session',owner,pid:process.pid,startedAt,at:new Date().toISOString()}));
await beat();setInterval(beat,2000);
HEARTBEAT
heartbeat_pid=$!
bin/cos-board-up --open -- --cos-root "$sandbox_dir/cos" --herdr "$PWD/test/fixtures/fake-herdr.js" --skill-path "$PWD/test/fixtures/chief-of-staff.md"
# ブラウザで「答える」→選択肢を1回押す。by:boardとopenIdを確認する
cat "$sandbox_dir/cos/tasks/DEMO-101/ask/1.answer.json"
bin/cos-board-up --stop
kill "$heartbeat_pid"
rm -rf "$sandbox_dir"
```

## CoS 自身の確認

`cos` は CoS の確認用に予約した ID です。台帳のタスクには使いません。
CoS は `<cos-root>/tasks/cos/lead` に `cos.state` の `session=` と同じセッション ID を書き、`ask/N.md` を作って `cos-answer open cos N` で公開します。
ボードと cos-answer は lead や問いの本文を作りません。state.md・brief.md・report.log も不要です。

API の必須項目 `cosAsks` は `{asks, error, needsCheck, waiter: {alive}}` です。
open の記録がある確認だけを読み、旧方式の回答印や古い問いの判定は使いません。ディレクトリが無ければ空です。
確認は「あなたの番」に `cos-N` の札と「CoS の確認」の題で出ます。列のカードは増やしません。
「答える」から送信すると、通常の回答と同じ `POST /api/answer` に `taskId: "cos"` を渡し、回答の記録には `by: "board"` が残ります。

回答可否では台帳の状態を使わず、herdr が取得でき、名前が cos の claude がちょうど1つで、pane が cos.state と一致し、lead・cos.state の session・空でない agent_session が一致することを検査します。
次に公開済み・記録の正常性・公開時セッション・本文の改変・未回答・待ち受けの順に検査します。mixed_protocol は検査しません。
待ち受けがなくても同じセッションの answered / acked が10分以内なら続けて回答できます。
未受領の答えが60秒以上残った場合などは `cosAsks.needsCheck` と warn の alerts で知らせます。
台帳に cos の行がある場合、その行は普通のタスクとして扱い、cosAsks はエラーと空の一覧を返します。

`cos-answer open` が終了コード0または3で終わると、最後に `waiter\talive` または `waiter\tnone` を出します（どのタスク ID でも共通）。
alive なら、すでに待ち受けています。CoS のセッションが自分の確認へ put した場合は lead の役になるため `by: "pane"` となり、待ち受けは終了しません。続けて ack と applied（打ち切りなら ack と abandon）で閉じます。

## CoS向けの見張り `cos-events`

`bin/cos-events` は現在の台帳・問い・報告・回答記録・Herdrの一覧から、CoSが未確認の項目を毎回すべて計算します。
台帳が「下書き」の行と、workspaceが有効な英数字IDでない行（「（未作成）」など）からは、`closed` と `blocked` を出しません。問いや報告の通知は維持します。
読み取り位置や行数は記憶しません。変化がなければ待機を続け、項目があれば既定1秒のsettle後に読み直して出力し、終了します。
既存の `cos-watch` や主担当の回答待ち受けを置き換える設定変更は行いません。

```bash
bin/cos-events --cos-root /path/to/cos --herdr /path/to/herdr
# 出力を処理した次の起動で、末尾の batch ID を渡す（複数指定可能）
bin/cos-events --cos-root /path/to/cos --done a1b2c3d4 --done e5f60718
```

| 引数 | 既定値 | 意味 |
| --- | --- | --- |
| `--cos-root` | `~/develop/.cos` | 台帳とタスクの場所 |
| `--herdr` | `herdr` | 一覧取得に使う実行ファイル |
| `--interval-ms` | `1000` | 確認間隔 |
| `--settle-ms` | `1000` | 出力前に状態を読み直すまでの待ち |
| `--max-failures` | `300` | 起動後のHerdr連続取得失敗の上限 |
| `--done ID` | なし | 処理済みの控え。何回でも指定可能 |
| `--batch-cooldown-ms` | `30000` | 同じ未確認項目を再通知するまでの最短時間。試験用に短縮可能 |
| `--answer-repeat-ms` | `120000` | 未受領回答の初回再通知間隔。確認回数に応じて倍増し、最大30分。試験用に短縮可能 |

すべての時間と回数は正の整数です。`--state-dir` 引数はありません。
保存先はボードと同じ `COS_BOARD_STATE_DIR`、未指定なら `${XDG_STATE_HOME:-~/.local/state}/cos-board` です。
実際のCoSを使わず試す場合は台帳のフィクスチャを一時ディレクトリへコピーし、`--herdr "$PWD/test/fixtures/fake-herdr.js"` と一時的な `COS_BOARD_STATE_DIR` を指定してください。

出力はタブ区切りで、次の順です。

```text
ask       ID  問い番号  方式(1/2)  題
ask-error ID  問い番号  理由
report    ID  通し番号  依頼番号   状態  本文
blocked   ID  workspace  pane      state_change_seq
closed    ID  workspace
answer    ID  問い番号  answerId   alive/none
batch     控えのID
```

- `ask` は未回答、`ask-error` は記録エラーです。旧方式は本文のmtime、新方式はopenIdで区別します。
- `report` はnote以外の最後の完全な報告がneed-user・need-external・doneのときに出ます。need-userがaskを指していても抑止しません。末尾の不完全行は読みません。最後の完全行が壊れている場合は依頼番号 `-`、状態 `unreadable` で知らせます。
- `blocked` と `closed` はHerdrの両一覧が取得できた回だけ計算します。
- `answer` は未受領の回答が作られて45秒以上経過し、主担当のpaneがworkingでない場合です。本文は出さず、待ち受けの生存状態を添えます。ack後は対象から消えます。一覧が取得できない場合はworkingでないものとして判定します。
- CoS の確認も、答えが45秒以上未受領で CoS の pane が working でなければ `answer\tcos\t<N>\t<answerId>\t<alive|none>` を出します。CoS の ask・ask-error・report・blocked・closed は出しません。台帳が空でも cos の確認済みの印を保ち、`--done` 後は通常の answer と同じ間隔で再通知します。

`<state-dir>/events-<hash>/` を0700、各ファイルを0600で作ります。`<hash>` は `<cos-root>` の実体パスの SHA-256 の先頭8桁です。別の CoS とは印を分け、同じ実体への別名パスなら共有します。既定の `~/develop/.cos` で既存の `events/` がある場合だけ、その保存先を継続して使います。`batch-<id>.json` は出力した鍵の控えで、新しい100件を残します。
`--done` はその控えから独立した `done-<id>` を作り、控えを消します。確認済み時刻と鍵、回数の重複を防ぐための控えIDだけを保存し、題・報告本文・回答本文は保存しません。
複数のdoneを読むときに統合し、共有の `seen.json` は作りません。同じタスクを含むdoneが200件を超えると、元の控えID・鍵・確認時刻を独立した集約ファイルにまとめ、鍵と回数を保ちます。mtimeが変わらないファイルの内容は再読しません。台帳から消えたタスクの鍵だけを持つdoneは掃除します。
確認済みの項目は出しませんが、未受領のanswerは確認した回数に応じて2分・4分・8分・16分・最大30分の間隔で再通知します。`--done` を忘れた同じ項目も、直前の控えから既定30秒は再通知しません。

CoS側に書くファイルは `watch.pid` だけです。次の見張りがpidを書き換えると、先の見張りは引き継ぎを検出して終了します。
settle中にも確認し、引き継ぎ後に項目や控えを出さないようにします。

| 終了コード | 意味 |
| --- | --- |
| `0` | 項目を出力した（SIGINT/SIGTERMによる停止も0） |
| `1` | 起動時のHerdr取得失敗、または連続取得失敗の上限。後者は未確認項目があれば先に出力 |
| `2` | 引数不正、台帳なし、初期台帳不正、保存先などのエラー |
| `3` | 別の見張りへ引き継ぎ |

Herdrの一覧が取れない回もask・ask-error・report・answerは計算して出し、blockedとclosedだけ省きます。起動時の取得失敗や連続失敗上限に達した回は、出す項目があれば出してから終了コード1で終了します。
起動後に台帳が一時的に読めなくなった回は飛ばし、Herdrの連続失敗には数えません。
