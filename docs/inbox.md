# ジョブの受け箱

日本側 Unity の取り込み（`tools/sync.py`）など、CoS の外で動くジョブが Markdown の依頼を置きます。ジョブは `notify_command` に `bin/cos-inbox` の絶対パス、`put`、ジョブの key を指定し、最後に依頼ファイルの絶対パスを足して呼びます。

```sh
bin/cos-inbox put minigame-jp-sync /path/to/requests/pr-created.md
```

終了 0 なら表示されたパスに届いています。失敗時は終了 2 で、次回送り直せます。同じ key・元のファイル名・内容の未処理分があれば、その写しを再利用します。写しはローカルに残り、Slack や herdr に送信しません。

## CoS での処理

1. `cos-check` に `inbox-pending` が出たら、`bin/cos-inbox list minigame-jp-sync` で key・ファイル名・題・種類を確認します。key を省くと全件です。`unreadable` の ID が `inbox` なら、受け箱の権限やファイルを確認します。
2. `<cos-root>/inbox/<key>/` にある時刻付きの写しを読み、PR の確認や引き継ぎ、失敗への対応を行います。元の依頼は次の実行で上書きされることがあります。
3. 処理したら一覧のファイル名で次のように印を付けます。写しは同じ key の `done/` に移り、次の検査から行が消えます。それまでは毎回表示されます。

```sh
bin/cos-inbox done minigame-jp-sync 20261216T000000Z-pr-created.md
```

`done/` の写しは自動では削除されません。古い写しは必要に応じて手動で削除できます。

置き場の既定は `~/develop/.cos` です。変更する場合は両コマンドに `--cos-root PATH` を指定します（`cos-inbox` ではサブコマンドの前）。
