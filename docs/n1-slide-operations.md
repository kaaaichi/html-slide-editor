# N1: 新しいスライドと「スライド」操作

## Googleスライドで確認した操作

- 上部には「Slide」メニューがあり、フィルムストリップで対象を選んで操作する。出典: [Google公式ヘルプ「Use Google Slides with a screen reader」](https://support.google.com/docs/answer/1634140?hl=en) の「Learn about top area」「Add, delete & organize slides」。
- 選択スライドの後へ追加し、Windows/ChromeOSではCtrl+M、macOSでは⌘+Mを使える。複製はCtrl/⌘+D、フィルムストリップでの削除はDelete。右クリックに相当するコンテキストメニューはShift+F10で開ける。出典: [同ヘルプ](https://support.google.com/docs/answer/1634140?hl=en) の「Add a blank slide」「Duplicate a slide」「Delete slides」「Skip a slide」。
- フィルムストリップでスライドを選び、Ctrl/⌘+上下矢印で移動できる。出典: [同ヘルプ](https://support.google.com/docs/answer/1634140?hl=en) の「Change the order of slides」。

## このエディターの対応と差分

上部の「スライド」、フィルムストリップの右クリックとShift+F10、ツールバー、⌘/Ctrl+M・Dとフィルムストリップ上のDeleteから操作できる。追加した白紙を選択し、履歴、ローカル復元、HTML保存に含める。移動は上下1枚ずつと既存のドラッグ・⌘/Ctrl+上下矢印を使う。

Googleスライドでは新規スライドが前のレイアウトを引き継ぐ。このエディターではN1の範囲でレイアウトを扱わないため、1280×720の白紙と空の編集可能レイヤーを追加する。HTMLの既存CSSが白紙の大きさや背景を変えないよう、このスライド自身に固定サイズと白背景を設定する。N2でレイヤーへのテキスト・画像の新規配置を扱う。

JS資料ではページ順やスライド数の変更を元のスクリプトと安全に同期できないため、追加・複製・削除・移動を無効化し、その理由を画面に表示する。静的資料では既存のセキュリティ検証とID重複検証を通したHTMLのみ履歴へ記録する。

ロードマップが着手前に求める実資料3件の操作時間は、利用者の実資料がこのリポジトリにないため計測していない。操作仕様は上記のGoogle公式ヘルプで確認した。
