# Claude のアカウントを替えるときの手順

仕事のアカウントと個人のアカウントを行き来するときの手順です（account-switch、2026-12-09）。

## 前提

- `/login` の認証情報は macOS の keychain の 1 件（`Claude Code-credentials`）で、マシン全体で共有しています。
- `~/.claude/settings.json` の `env` に `CLAUDE_CODE_DISABLE_ACCOUNT_DIALOG=1` を入れています。
  「This session belongs to another account」の確認の画面が出なくなり、会話は同じ ID のまま新しいアカウントで続きます。
  入れる前から走っているセッションには効きません。起動し直したセッションから効きます。
- 走っているほかのセッションが keychain を読み直すタイミングは、公式の資料に書かれていません。
  下の「初めての切り替えで確かめること」で確かめます。

## 切り替えの手順

1. どれか 1 つの pane（CoS の pane が楽）で `/login` し、替えたいアカウントでログインする
2. その pane で `/status` を打ち、アカウントと組織が替わったかを見る
3. ほかの pane はそのまま使う。1 つの pane で `/status` を打ち、同じアカウントになっているかを見る
4. Chrome を使うなら、下の「Chrome 拡張」の手順でブラウザを替える

## 初めての切り替えで確かめること

設定を入れてから初めて切り替えるときに、次を確かめて結果をこのファイルに書き足します。

- ほかの pane が `/login` なしで新しいアカウントに替わるか（`/status`）
- ほかの pane で確認の画面が出ないか
- Herdr の `agent list` の `agent_session` が、子の `lead` と同じままか

ほかの pane が替わらなかったときは、その pane だけ `/login` します。
確認の画面が出たときは、「Copy to … and continue」ではなく「Continue」を選びます（Copy は会話 ID を変えます）。

## 会話 ID がずれたとき

Copy で続けたなどで、Herdr の `agent_session` と `tasks/<ID>/lead` が違う値になったら、Herdr の値を `tasks/<ID>/lead.herdr` に 1 行で書きます。
`lead` は書き換えません（子の `cos-report` と `cos-answer` は `lead` で照らします）。
ボードは `lead` と `lead.herdr` のどちらでも主担当と認めます。

Herdr の取得に失敗したときや ID を打ち間違えたときに、今の `lead.herdr` を空にしないよう、値を確かめてから書きます。

```sh
id=<ID>; v=$(herdr agent list | jq -r --arg id "$id" '[.result.agents[] | select(.name==$id) | (.agent_session.value // .agent_session)] | if length==1 then .[0] else empty end') && [ -n "$v" ] && [ "$v" != null ] && printf '%s\n' "$v" > ~/develop/.cos/tasks/$id/lead.herdr || echo "書かなかった: $id の agent_session を 1 つに決められない"
```

## Chrome 拡張

Chrome 拡張は、Claude Code と同じアカウント・同じ組織でログインしている必要があります。
拡張からログアウトすると、拡張に保存したショートカットと定期のタスクが消えるので、ログインし直しは避けます。

- 仕事用と個人用の Chrome プロファイルを作り、それぞれに拡張を入れて、それぞれのアカウントでログインしておく
- アカウントを替えたら、Claude に「ブラウザを替えて」と頼む。Claude は接続中のブラウザの一覧（`list_connected_browsers`）から選ぶ
- プロファイルごとに拡張のログインが分かれるかは、まだ確かめていません。初めての切り替えで確かめて、結果をここに書き足します

### 確かめたこと

- 2026-12-09: 2 つめのプロファイルを作り、拡張をもう一方のアカウントでログインした。そのあと、個人のアカウントのセッションから接続中のブラウザの一覧を見ると、Browser 1 の 1 つだけが出た（一覧に出るのは今のアカウントにつながっているブラウザだけ）
- 次に仕事のアカウントへ替えたとき、一覧に新しいプロファイルのブラウザが出て、Browser 1 が消えるかを確かめる
