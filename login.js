const root = document.querySelector('#root')
if (window.KikakuUI?.bootstrap) window.KikakuUI.bootstrap(root, true)
else root.textContent = '企画ノートを開けません。サーバーを確認して再読み込みしてください。'
