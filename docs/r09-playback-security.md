# R09: JavaScript資料の再生境界

## 使い方と対応範囲

「JS資料を読み込む」で指定形式の単一HTMLを開くと、まずJavaScriptとイベント属性を取り除いた静的コピーが編集画面に入る。元のHTMLは再生・書き出し用に別に保持する。「再生モードを開く」を選んだ時だけコードを実行する。文字、書式、画像、リンク、座標、コメントの変更は元のHTMLに反映して再生・書き出しできる。JS資料のページ操作と図形・背景変更は、元コード内のページ参照を安全に書き換えられないため初版では無効にする。再生中のDOMは編集データに取り込まない。

対応するコードはインラインの通常のJavaScriptとCSSアニメーション。外部スクリプト、モジュール、外部画像・CSS、入れ子のフレーム、フォーム、自動転送、危険なURLは読み込みを拒否する。HTTPSのリンクは編集・書き出しに残すが、再生iframe内では無効化する。自己完結した[サンプル](../examples/animated-deck.html)を同梱した。

## 隔離と通信

編集用パーサーの既存ルールは変更しない。編集iframeも従来どおりスクリプトを実行しない。再生iframeだけに `sandbox="allow-scripts"` を指定し、`allow-same-origin`、top navigation、popups、forms、downloads を許可しない。これにより再生資料は不透明オリジンとして扱われ、親のDOM・cookie・localStorageには同一オリジンアクセスできない。親アプリは再生資料からの `postMessage` を受信・処理しない。[HTML Standard の sandbox 定義](https://html.spec.whatwg.org/multipage/iframe-embed-object.html)、[MDN iframe](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)。

再生文書の先頭に CSP を置き、`connect-src 'none'` で fetch、XHR、WebSocket、Beacon 等を禁止し、`default-src 'none'` を基本に画像・フォント・メディアの data URI とインラインのスクリプト・CSS だけを許可する。`frame-src`、`worker-src`、`object-src`、`form-action`、`base-uri` も禁止する。静的な外部参照は取り込み時に拒否し、HTTPSリンクは再生文書から href を外す。[MDN connect-src](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src)、[MDN CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy)。

**残る制約:** 任意のJavaScriptはiframe自身の `location` を外部URLへ変えられる。ブラウザがその遷移リクエストを送った後で iframe の再読み込みを検出して閉じても、送信自体は取り消せない。`navigate-to` は有効な遮断策として扱わない。したがって、再生資料内の文字などをURLに含めた外部送信までは保証して防げない。信頼できない資料を機密情報とともに再生しない。無条件の無通信保証には、アプリ外でのネットワーク隔離が別途必要。親画面へのアクセス防止と外部送信防止は別の性質として扱う。

## 検証

- パーサーはJS資料を編集用として拒否し、静的コピーだけが編集可能になる。
- インラインJS、CSSアニメーションを含むサンプルについて、文字変更後の再生・書き出しHTMLにコードが残ることをテストする。
- 外部スクリプト・画像、`javascript:` URL、入れ子フレーム、自動転送を拒否し、再生iframeの sandbox 属性とCSPをテストする。
- 実ブラウザでサンプルを再生し、スクリプトによる表示回数の変化を確認した。Chromeを使う自動テストでは、再生iframeから親DOMと親のlocalStorageを読めないこと、CSPによりfetchがサーバーへ届かないことを確認する。Chromeがない環境ではこのテストをスキップする。iframe自身の外部遷移のブラウザ実測は未実施であり、上記の残る制約を前提に扱う。

要件の一次資料: Issue #1（開発用の非公開リポジトリ）。
