# エージェント向けHTMLスライド形式

このエディターで編集する資料は、全ページを1つのHTMLファイルにまとめて生成してください。

## 必須ルール

1. HTML文書に `<main data-slide-deck>` を1つ置き、その直下に各ページを `<section data-slide="page-id">` として並べます。`page-id` はファイル内で一意にします。
2. 各ページはCSSで `width: 1280px; height: 720px` にします。比率は16:9です。
3. 編集可能な表示文字の最小単位に `data-editable="text-id"` を付けます。`text-id` はページをまたいで一意にします。この要素の中は文字列、または部分書式用の直下の `<span style="...">` だけにしてください。span の子は文字列のみ、属性は `style` のみで、許可CSSは `font-family`（Arial・Georgia・Times New Roman・Verdana・Tahoma・Courier New・sans-serif・serif・monospace）、`font-size`（1〜300px）、`color`（#RRGGBB）、`font-weight`（normal/bold）、`font-style`（normal/italic）、`text-decoration`（none/underline）です。任意のタグ、入れ子span、その他の属性・CSSは読み込みを拒否します。従来の文字だけの形式はそのまま有効です。`<style>` などの設定要素には付けません。
4. 差し替え可能にしたい画像は `<img data-editable-image="image-id" ...>` とし、`image-id` を画像間でファイル全体で一意にします。前後に空白を入れず、スライド内に置いてください。画像の表示枠にはCSSで幅と高さを指定してください。IDのない既存画像も表示できますが、エディターでは差し替えられません。
5. 画像の `src` はPNG・JPEG・GIF・WebP・AVIFのbase64データURIにしてください。元画像も差し替え画像も1枚5 MiB以下です。SVGや外部URLは画像ソースに使えません。差し替え時は表示枠の幅・高さを維持し、`object-fit: contain` で縦横比を保ちます。元画像へ戻すと元のCSS設定に戻ります。
6. CSSはHTML内の `<style>` に書きます。フォントを使う場合はデータURIで埋め込みます。外部ファイルへの参照、JavaScript、イベント属性は使いません。

JavaScriptを含む資料は通常の「読み込む」では受け付けません。R09の「JS資料を読み込む」を使うと、インラインの通常のJavaScriptとイベント属性を保持しつつ、静的コピーで文字などを編集できます。コードは「再生モードを開く」を選んだ時だけ実行します。外部スクリプト・モジュールは非対応です。資料自身の外部ページ移動による通信は完全には防げないため、信頼できる資料だけ再生してください。詳しくは [R09の再生境界](r09-playback-security.md) を参照してください。
7. 改行したい文字には実際の改行を入れ、CSSで `white-space: pre-wrap` などを指定します。
8. 画像・図形・装飾など文字以外の要素をコメント対象にする場合は、その要素へ `data-element-id="element-id"` を付けます。IDは資料全体で一意、空でなく前後に空白を入れない形式にします。既に `data-editable-image` を持つ画像は画像IDでコメントできます。`data-editable`・`data-editable-image` と `data-element-id` は同じ要素に重ねません。
9. 文字・画像・その他のID付き要素へリンクを付ける場合は、対象要素を `<a href="...">` で囲みます。文字要素の中に `<a>` を入れないでください。リンク先は `https://` で始まるURLか、`#` と参照先のHTML `id` を続けたページ内リンクにします。外部リンクは書き出し時に `target="_blank" rel="noopener noreferrer"` が付きます。
10. 位置・大きさをエディターで変更する要素は、スライド直下に1つだけ置く `<div data-editable-layer>` の子にします。対象は `data-editable`、`data-editable-image`、`data-element-id` のいずれかのID付き要素です。レイヤー直下に対象を置くか、リンクが必要なら `<a>` で対象1つだけを包んでください。対象自身に `data-layout-x`、`data-layout-y`、`data-layout-width`、`data-layout-height` をすべて指定します。値は1280×720のスライド内のpx数値（小数点以下2桁まで）です。X/Yは0以上、幅/高さは1以上で、右端・下端がスライドを越えないようにします。子要素を含む図形も `data-element-id` を付けた外側の要素を対象にできます。レイヤー内の各要素は4属性が必須です。
11. エディターで色を調整する図形は、レイヤー内の子要素を持たない `<div data-element-id="...">` に `data-shape="rectangle|ellipse|line"`、`data-shape-fill="#RRGGBB"`、`data-shape-stroke="#RRGGBB"`、`data-shape-stroke-width="0〜40"` をすべて付けます。線の太さは1〜40です。線は左上から右下へ引かれ、色には `data-shape-stroke` を使います。位置と大きさにはルール10の4座標を使います。スライド背景色をエディターで調整する場合は `<section data-slide>` に `data-slide-background="#RRGGBB"` を付けます。
12. 編集可能な表・静的横棒グラフは、レイヤー直下の座標付き `<div data-element-id="..." data-editor-data-object="table|chart">` とします。表は直下の `<table><tbody>` に1〜20行、各行1〜20列の同じ数のセルを置き、先頭行は `<th>`、残りは `<td>` を使います。グラフは直下の `<h3>` と `<div data-chart-rows>` に1〜20個の行を置き、各行は `<div data-chart-value="数値">` と3つの `<span>`（項目名、棒、数値表示）で構成します。セル・項目名・タイトルは各200文字以内、値は0〜1,000,000で小数点以下2桁までです。データはHTML内に保存され、外部参照は含みません。任意の子要素やスクリプトを含む表・グラフは読み込みを拒否します。生成構造の詳細は `src/deck/dataObjects.ts` を参照してください。

背景画像は `<section data-slide>` の `data-slide-background-image` にルール5と同じデータURIで保存します。元のスライドのインラインスタイルは `data-editor-background-original-style` に保持し、画像を削除すると復元します。レイアウトは `data-editor-layout="blank|title|title-body|two-columns"` と、編集可能レイヤー直下の生成テキスト枠 `data-editor-layout-slot="title|body|left|right"` を使います。レイアウト操作は空白スライドまたは生成枠だけのスライドに限定され、元HTMLの独自CSSには適用しません。

発表者ノートは `<section data-slide>` の `data-slide-notes` に最大5000文字のテキストとして保存します。切り替え効果は、**切り替え先**のスライドに `data-slide-transition="fade"` を付けます。属性がなければ効果なしです。値はエディターが検証し、再生時のフェードはエディターのCSSだけで行います。HTMLファイル自体に発表用スクリプトや外部参照は追加しません。動きを抑えるOS設定ではフェードを再生しません。

```html
<section data-slide="page-1" style="width:1280px;height:720px">
  <div data-editable-layer>
    <h1 data-editable="title-1" data-layout-x="92" data-layout-y="80" data-layout-width="900" data-layout-height="100">見出し</h1>
    <a href="https://example.com"><img data-editable-image="photo-1" data-layout-x="100" data-layout-y="250" data-layout-width="400" data-layout-height="240" src="data:image/png;base64,..." alt="写真"></a>
    <div data-element-id="shape-1" data-shape="rectangle" data-shape-fill="#e4a64f" data-shape-stroke="#263238" data-shape-stroke-width="2" data-layout-x="550" data-layout-y="250" data-layout-width="120" data-layout-height="80"></div>
  </div>
</section>
```

エディターと書き出しでは4属性を正本として、スライドを相対配置、レイヤーをスライド全面の絶対配置、対象要素を絶対配置にします。位置・サイズ・余白・transform の管理対象CSSはインラインの `!important` 指定で固定されます。図形の塗り・枠線・形とスライド背景色は上記の属性を正本とします。これらのCSSに依存する独自レイアウトやアニメーションをレイヤー内に併用しないでください。レイヤー外の任意CSS配置は表示・文字編集・コメント・リンクができますが、位置と大きさの操作には対応しません。エディターは選択時にその理由を表示します。レイヤー内の子要素がIDや座標を欠く場合、読み込み診断で拒否します。

`examples/sample-deck.html` は文字編集と、表紙タイトルの位置・大きさ変更、図形・線・背景色の動作例です。編集対象の文字と、文字サイズ・色・太さ・行揃えを変更できます。書式は対象要素の該当するインラインCSSプロパティだけを上書きし、元の `<style>` と他のインライン指定を維持します。元のCSSへ戻す操作は、書き出す前の上書きだけを解除します。ID付き画像はクリックしてローカル画像へ差し替えられます。画像の新規挿入もできます。編集可能レイヤー内のID付き画像は表示枠の位置・大きさも調整できます。

X1ではフォント、斜体、下線、行間、内余白、箇条書き、自動調整を追加しました。文字列の一部をスライド上で選択してフォント・サイズ・色・太字・斜体・下線を変更すると、上記の安全なspanを作り、保存後もその範囲を維持します。箇条書きは各改行の先頭へ `• ` または連番を付け、`data-text-list="bullet|number|none"` を保持します。内余白は0〜99px、行間は1〜2の倍率です。自動調整は `data-text-autofit="none|shrink|resize"` を使います。座標付きテキストで、縮小は文字サイズ、枠の拡大は高さを保存時に調整します。基準の大きさは `data-text-base-font-size` と `data-text-base-height` に保持します。HTML単体で再現するため文字幅を概算してサイズを固定し、ブラウザ内の実測組版と多少異なる場合があります。スライド外への拡大はしません。座標を持たない既存要素の自動調整は対象外です。

エディターではページを前後に移動し、選択中のページを複製または削除できます。複製は元ページの現在の文字・書式・画像を引き継ぎ、複製側の `data-slide`、`data-editable`、`data-editable-image` に資料全体で重複しない `-copy`（必要なら `-copy-2` 以降）を付けます。最後の1ページは削除できません。ページ操作後のHTMLもこの形式で書き出されます。

リンクは編集パネルで設定・変更・削除できます。編集画面内のクリックは対象の選択に使い、リンク先への移動を防ぎます。書き出したHTMLではリンクをクリックできます。ページ複製時は複製したHTML `id` と、そのIDを指すページ内リンクを一緒に変更します。

コメントはスライド全体、文字、ID付き画像、`data-element-id` を持つ要素へ各対象1件ずつ付けられます。表示内容とは別に、HTMLの `<head>` 内の `<meta name="slide-editor-comments" content="...">` にJSON配列で保存します。各項目は `slideId`、`kind`（`slide` / `text` / `image` / `element`）、スライド以外なら `targetId`、`text` を持ちます。任意の `replies` は返信文の文字列、または `{ "author": "user" | "ai", "text": "..." }` の配列です。既存の文字列形式も読み込めます。`resolved` は解決状態の真偽値です。名前・時刻・担当者は保存しません。コメントモードでは対象を選び、浮かぶカードからコメントと返信を投稿し、「解決する」でアーカイブできます。編集パネルからも全スライドの一覧、本文の編集・返信・解決・再開・削除を使えます。履歴の元に戻す・やり直すにも含まれます。「AIへの修正依頼をコピー」は未解決コメントと返信を対象ID付きで指示にします。HTML本文は別途AIに添付してください。ページと要素の複製では返信・解決状態を含むコメントも新しいIDへ複製し、削除では対象のコメントを削除します。対象要素をHTML上で削除する場合は、その要素のコメントも削除してください。参照先がないコメントや不正な返信を含むHTMLは読み込み時に拒否されます。

```html
<img data-editable-image="cover-photo" src="data:image/png;base64,..." alt="説明" style="width: 400px; height: 240px; object-fit: cover">
```

上の `...` は実際の画像データに置き換えてください。書き出したHTMLには差し替え画像が埋め込まれ、再読込後も表示されます。

## AIによる部分修正（R12）

編集画面で文字、画像、図形、または位置を変更できる要素を選び、「AIによる部分修正」に依頼内容を入力します。項目を選んで「選択対象の修正依頼を作成・コピー」を押すと、スライドID、対象ID、現在値、関連コメントを含む依頼文をコピーできます。画像は種類・データ長・代替テキストを記載し、画像データそのものは依頼文に含めません。必要な場合は元のHTMLを利用者自身がAIへ添付します。エディターからAIへの自動送信はありません。

AIの回答は依頼文で指定した単一のJSONオブジェクトを貼り付けます。`slideId`、`kind`、`targetId`、`field`、`value` 以外のキーは受け付けません。修正項目は文字列（`text`）、文字の書式（`format`）、5 MiB以下のPNG/JPEG/GIF/WebPデータURI（`image`）、図形属性（`shape`）、または座標（`geometry`）です。画面で現在値と変更案を比較し、明示的に「この変更案を採用」を押した場合のみ適用されます。対象や資料が依頼後に変わった場合は依頼を作り直してください。採用は履歴の1件として記録され、元に戻す・やり直す、HTML書き出し、再読み込みに対応します。JS資料では文字・書式・画像・座標の提案を利用でき、図形属性の変更はできません。JavaScriptコードを変更案に含めることはできません。

## 読み込み診断

形式が合わないHTMLは読み込まず、問題のある要素と元ファイルの行・列を表示します。ブラウザが補ったタグなど、元ファイル上の位置が確実に対応しない場合は行番号を表示しません。診断画面の「AIへの修正指示をコピー」は問題一覧と上記の必須形式をコピーします。元のHTML本文はコピーに含まれないため、AIにはファイルも渡してください。

`data-slide`、`data-editable`、`data-editable-image` のIDは前後に空白を含めないでください。前後の空白を除くだけで形式が有効になり、IDが重複しない場合に限り、エディターは修正案を表示します。修正案は利用者が選んだときだけ適用します。JavaScript、イベント属性、外部参照、不正な画像データなどの禁止事項は自動修正せず、読み込みを拒否します。

## 生成依頼の例

> 1280×720のHTMLスライドを3ページ、単一の自己完結したHTMLファイルで作ってください。各ページは `<main data-slide-deck>` 直下の `<section data-slide="一意のID">` とし、編集したい文字要素にはファイル全体で一意の `data-editable` を付けてください。各編集要素は文字のみを含めてください。差し替え可能な画像には一意の `data-editable-image` を付け、幅・高さを指定し、PNG・JPEG・GIF・WebP・AVIFのbase64データURI（各5 MiB以下）を使ってください。CSSは `<style>` に埋め込み、外部ファイルやJavaScriptを使わないでください。
