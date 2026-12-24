import './scripts/header.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8')
writeFileSync(
  new URL('demo.html', import.meta.url),
  read('index.html')
    .replace(
      '<link rel="stylesheet" href="/style.css">',
      () => '<style>' + read('style.css') + '</style>',
    )
    .replace(
      '<script src="/ui.js"></script>',
      () => '<script>' + read('dist/ui.js').replaceAll('</script', '<\\/script') + '</script>',
    )
    .replace(
      '<script type="module" src="/login.js"></script>',
      () => '<script>window.KikakuUI.bootstrap(document.querySelector("#root"),false)</script>',
    ),
)
